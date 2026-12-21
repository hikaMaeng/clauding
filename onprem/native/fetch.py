"""Fetch and verify the upstream runtimes on the connected build machine."""
import base64
import concurrent.futures
import hashlib
import json
from pathlib import Path
import shutil
import re
import tarfile
import urllib.request
import zipfile

targets = ['win32-x64', 'linux-x64', 'darwin-arm64', 'darwin-x64', 'linux-arm64', 'win32-arm64']
node = '24.24.0'
registry = 'https://registry.npmjs.org/@anthropic-ai/claude-code'


def metadata(url):
    with urllib.request.urlopen(url, timeout=30) as src:
        return json.load(src)


def resolve():
    package = metadata(registry + '/latest')
    version = package['version']
    if package['name'] != '@anthropic-ai/claude-code' or not re.fullmatch(r'[0-9]+\.[0-9]+\.[0-9]+', version):
        raise ValueError('Unexpected Claude Code release')
    for target in targets:
        if package['optionalDependencies'].get('@anthropic-ai/claude-code-' + target) != version:
            raise ValueError(f'Incomplete Claude Code release: {target} {version}')
    return version


def checksum(file, kind='sha256'):
    with file.open('rb') as f:
        return hashlib.file_digest(f, kind).hexdigest()


def fetch(directory, url, kind, expected):
    file = directory / url.split('/')[-1]
    if not file.exists() or checksum(file, kind) != expected:
        tmp = file.with_suffix(file.suffix + '.part')
        try:
            with urllib.request.urlopen(url, timeout=120) as src, tmp.open('wb') as out:
                shutil.copyfileobj(src, out)
            if checksum(tmp, kind) != expected:
                raise ValueError(f"Checksum mismatch: {file}")
            tmp.replace(file)
        finally:
            tmp.unlink(missing_ok=True)
    print(file.name, 'OK', flush=True)
    return file


def prepare(target, cache, staging, claude, url, sums):
    folder = staging / target
    folder.mkdir()
    win = target.startswith('win32')
    suffix = '.exe' if win else ''
    package = metadata(f'{registry}-{target}/{claude}')
    dist = package['dist']
    os_name, cpu = target.split('-')
    if (package['name'] != '@anthropic-ai/claude-code-' + target or package['version'] != claude
            or os_name not in package['os'] or cpu not in package['cpu']
            or dist['tarball'] != f'{registry}-{target}/-/claude-code-{target}-{claude}.tgz'):
        raise ValueError(f'Unexpected package for {target}')
    kind, digest = dist['integrity'].split('-', 1)
    if kind != 'sha512':
        raise ValueError('Expected npm SHA-512 integrity')
    cli = fetch(cache, dist['tarball'], kind, base64.b64decode(digest, validate=True).hex())
    with tarfile.open(cli, 'r:gz') as tar:
        for part in tar:
            if part.isfile() and part.name in ('package/claude'+suffix, 'package/LICENSE.md', 'package/README.md'):
                with tar.extractfile(part) as src, (folder / Path(part.name).name).open('wb') as out:
                    shutil.copyfileobj(src, out)
    name = f"node-v{node}-{target.replace('win32','win')}"
    filename = name + ('.zip' if win else '.tar.gz' if target.startswith('darwin') else '.tar.xz')
    runtime = fetch(cache, url+filename, 'sha256', sums[filename])
    with (zipfile.ZipFile(runtime) if win else tarfile.open(runtime)) as archive:
        for file, dest in [('node.exe' if win else 'bin/node', 'node'+suffix), ('LICENSE','NODE-LICENSE')]:
            key = name + '/' + file
            with (archive.open(key) if win else archive.extractfile(key)) as src, (folder / dest).open('wb') as out:
                shutil.copyfileobj(src, out)
    return {'target':target, 'npm':dist['integrity'], 'nodeSha256':sums[filename]}


def download(cache, staging, claude):
    cache.mkdir(parents=True, exist_ok=True)
    url = f'https://nodejs.org/dist/v{node}/'
    with urllib.request.urlopen(url+'SHASUMS256.txt', timeout=30) as data:
        sums = {line.split()[1]: line.split()[0] for line in data.read().decode().splitlines()}
    with concurrent.futures.ThreadPoolExecutor(4) as pool:
        return list(pool.map(lambda t: prepare(t, cache, staging, claude, url, sums), targets))
