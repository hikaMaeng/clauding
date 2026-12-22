"""On-demand release builder. No Internet access is required on the target PC."""
import argparse
from contextlib import contextmanager
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import platform
import subprocess
import sys
import tempfile
import zipfile

import fetch
import pack

dist = pack.source.parent / 'dist'
release = dist / 'native'


@contextmanager
def exclusive(directory):
    # OS locks are automatically released if a build is interrupted.
    directory.mkdir(parents=True, exist_ok=True)
    with (directory / 'update.lock').open('a+b') as lock:
        lock.seek(0)
        if os.name == 'nt':
            import msvcrt
            msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        yield


def host_target():
    cpu = {'amd64':'x64', 'x86_64':'x64', 'aarch64':'arm64', 'arm64':'arm64'}[platform.machine().lower()]
    target = sys.platform + '-' + cpu
    if target not in fetch.targets:
        raise ValueError(f'No native test package for {target}')
    return target


def smoke(folder, stage, claude, api, model):
    target = host_target()
    app = stage / 'installed'
    work = stage / 'work'
    work.mkdir()
    with zipfile.ZipFile(folder / pack.zip_name(claude, target)) as archive:
        archive.extractall(app)
    ext = '.exe' if os.name == 'nt' else ''
    node = app / 'runtime' / ('node'+ext)
    binary = app / 'runtime' / ('claude'+ext)
    if not ext:
        for executable in (binary, node, app / 'clauding'):
            executable.chmod(0o755)
    env = dict(os.environ, CLAUDING_NATIVE_HOME=str(stage / 'test-profile'),
               DISABLE_AUTOUPDATER='1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC='1')

    def run(*args, timeout=210):
        return subprocess.run(args, cwd=work, stdin=subprocess.DEVNULL, env=env, check=True,
                              stdout=subprocess.PIPE, encoding='utf-8', timeout=timeout).stdout

    print('Testing extracted ZIP on', target, flush=True)
    if run(binary, '--version', timeout=30).split()[0] != claude:
        raise ValueError('Wrong Claude Code binary version')
    if run(node, '--version', timeout=30).strip() != 'v'+fetch.node:
        raise ValueError('Wrong Node version')
    print(run(node, '--test', pack.root / 'test/gateway.test.js'))
    launcher = [node, app / 'clauding.mjs']
    print(run(*launcher, '--install', api, model), flush=True)
    print(run(*launcher, '--check'), flush=True)
    # Only allow a file write in the disposable test workspace. Do not execute generated code.
    output = run(*launcher, '--', '-p',
                 'Use Write to create result.txt in your current directory containing only the sum of 3, 5 and 8 in digits.',
                 '--tools', 'Write', '--allowedTools', 'Write', '--max-turns', '4',
                 '--output-format', 'json', '--no-session-persistence')
    response = json.loads(output)
    if (response.get('is_error') or not response.get('modelUsage', {}).get(model)
            or (work / 'result.txt').read_text(encoding='utf-8').strip() != '16'):
        raise ValueError(model+' file-writing test failed')
    print('PASS:', model, 'wrote 16', flush=True)
    return target


def current(directory):
    path = directory / 'current.json'
    return json.loads(path.read_text(encoding='utf-8')) if path.exists() else {}


def intact(directory, info, claude, fingerprint):
    if info.get('claude') != claude or info.get('fingerprint') != fingerprint:
        return False
    folder = directory / info['folder']
    names = {pack.zip_name(claude, target) for target in fetch.targets}
    if folder.resolve().parent != directory.resolve() or set(info['sha256']) != names:
        return False
    try:
        sums = ''.join(f'{digest}  {name}\n' for name, digest in info['sha256'].items())
        return ((folder / 'manifest.json').read_bytes() == (directory / 'current.json').read_bytes()
                and (folder / 'README.ko.md').read_bytes() == pack.guide(claude)
                and (folder / 'SHA256SUMS').read_bytes() == sums.encode('ascii')
                and all(fetch.checksum(folder / name) == digest for name, digest in info['sha256'].items()))
    except FileNotFoundError:
        return False


def publish(staged, directory, info):
    data = (json.dumps(info, indent=2)+'\n').encode()
    (staged / 'manifest.json').write_bytes(data)
    staged.rename(directory / info['folder'])
    pending = staged.parent / 'current.tmp'
    pending.write_bytes(data)
    pending.replace(directory / 'current.json')


def update(args):
    previous = current(release)
    claude = fetch.resolve()
    old = previous.get('claude')
    print('Claude Code: previous verified build =', old or 'none', '/ npm latest =', claude, flush=True)
    if old and tuple(map(int, claude.split('.'))) < tuple(map(int, old.split('.'))):
        raise ValueError('Refusing automatic downgrade')
    fingerprint = pack.fingerprint(claude)
    if not args.rebuild and intact(release, previous, claude, fingerprint):
        print('Already current:', release / previous['folder'])
        return
    if args.check:
        print('Update needed. Run npm run update')
        return
    release.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=dist, prefix='native-build-') as tmp:
        stage = Path(tmp)
        packages = fetch.download(dist / 'runtime-cache', stage, claude)
        staged = stage / 'release'
        hashes = pack.assemble(stage, staged, claude)
        host = smoke(staged, stage, claude, args.api, args.model)
        if pack.fingerprint(claude) != fingerprint:
            raise ValueError('Build inputs changed. Run again.')
        now = datetime.now(timezone.utc)
        folder = pack.prefix(claude)+'-'+now.strftime('%Y%m%dT%H%M%SZ')
        info = dict(folder=folder, claude=claude, clauding=pack.version, node=fetch.node,
                    previous=previous.get('folder'), created=now.isoformat(), fingerprint=fingerprint,
                    smokeTest=host, model=args.model, upstream=packages, sha256=hashes)
        publish(staged, release, info)
        print('Verified ZIPs:', release / folder)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--check', action='store_true')
    mode.add_argument('--rebuild', action='store_true')
    parser.add_argument('--api', default='http://127.0.0.1:18180')
    parser.add_argument('--model', default='qwen38-27b')
    args = parser.parse_args()
    if args.check:
        update(args)
    else:
        with exclusive(dist):
            update(args)
