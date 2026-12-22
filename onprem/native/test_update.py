import argparse
import io
from pathlib import Path
import tempfile
import unittest
import zipfile
from unittest.mock import patch

import fetch
import pack
import update


class ReleaseTests(unittest.TestCase):
    def test_incomplete_or_prerelease_is_rejected(self):
        for value in ['1.2.3', '1.2.3-rc.1', '../tmp']:
            data = dict(name='@anthropic-ai/claude-code', version=value, optionalDependencies={})
            with patch.object(fetch, 'metadata', return_value=data), self.assertRaises(ValueError):
                fetch.resolve()

    def test_integrity_mismatch_does_not_replace_download(self):
        with tempfile.TemporaryDirectory() as tmp:
            file = Path(tmp) / 'archive.tgz'
            file.write_bytes(b'old')
            with patch('urllib.request.urlopen', return_value=io.BytesIO(b'new')), self.assertRaises(ValueError):
                fetch.fetch(file.parent, 'https://example.invalid/archive.tgz', 'sha512', 'bad')
            self.assertEqual(file.read_bytes(), b'old')

    def test_wrong_architecture_is_rejected(self):
        with self.assertRaises(ValueError):
            pack.verify_cpu(b'\x7fELF\x02\x01' + bytes(12) + b'\x3e\0', 'linux-arm64')

    def test_actual_zip_builder_with_small_runtime(self):
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            assets = base / 'linux-x64'
            assets.mkdir()
            for name in ('node','claude'):
                (assets / name).write_bytes(b'\x7fELF\x02\x01' + bytes(12) + b'\x3e\0')
            for name in ('LICENSE.md','README.md','NODE-LICENSE'):
                (assets / name).write_text(name, encoding='utf-8')
            name, digest = pack.build('linux-x64', base, base, '1.2.3')
            self.assertEqual(fetch.checksum(base / name), digest)
            with zipfile.ZipFile(base / name) as archive:
                self.assertIn(name.encode(), archive.read('README.ko.md'))
                self.assertIn('install.sh', archive.namelist())
                self.assertNotIn('install.cmd', archive.namelist())
                self.assertNotIn(b'{{', archive.read('README.ko.md'))

    def test_publish_reuse_and_failed_upgrade(self):
        with tempfile.TemporaryDirectory() as tmp:
            directory = Path(tmp)
            release = directory / 'native'
            release.mkdir()
            args = argparse.Namespace(api='http://localhost:18180', model='qwen38-27b', check=False, rebuild=False)

            def build(stage, staged, version):
                staged.mkdir()
                hashes = {}
                for target in fetch.targets:
                    path = staged / pack.zip_name(version, target)
                    path.write_bytes(b'package')
                    hashes[path.name] = fetch.checksum(path)
                (staged / 'README.ko.md').write_bytes(pack.guide(version))
                (staged / 'SHA256SUMS').write_bytes(''.join(f'{h}  {n}\n' for n,h in hashes.items()).encode())
                return hashes

            with (patch.object(update, 'dist', directory), patch.object(update, 'release', release),
                  patch.object(fetch, 'resolve', return_value='1.0.0') as latest,
                  patch.object(fetch, 'download', return_value=[]) as download,
                  patch.object(pack, 'assemble', side_effect=build),
                  patch.object(update, 'smoke', return_value='linux-x64') as smoke):
                update.update(args)
                info = update.current(release)
                previous = release / info['folder']
                update.update(args)
                self.assertEqual(download.call_count, 1)
                latest.return_value = '1.0.1'
                smoke.side_effect = RuntimeError('mock API failure')
                with self.assertRaises(RuntimeError):
                    update.update(args)
                self.assertEqual(info, update.current(release))
                self.assertEqual(len(list(previous.glob('*.zip'))), 6)
                latest.return_value = '0.9.0'
                with self.assertRaises(ValueError):
                    update.update(args)
                latest.return_value = '1.0.0'
                next(previous.glob('*.zip')).write_bytes(b'corrupt')
                with self.assertRaises(RuntimeError):
                    update.update(args)
                self.assertEqual(download.call_count, 3)
