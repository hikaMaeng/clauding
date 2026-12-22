"""Assemble native ZIP files from the verified runtime cache."""
import hashlib
import json
import shutil
from pathlib import Path
import struct
import zipfile
from concurrent.futures import ThreadPoolExecutor
from fetch import targets, node, checksum

source = Path(__file__).resolve().parent
root = source.parents[1]
version = json.loads((root / 'package.json').read_text(encoding='utf-8'))['version']
modules = ('models','lifecycle','environment','endpoint','gateway','discover')
scripts = ('clauding.mjs','install.cmd','clauding.cmd','install.sh','clauding')


def prefix(claude):
    return f'clauding-{version}-cc-{claude}'


def zip_name(claude, target):
    name = target.replace('win32','windows').replace('darwin','macos')
    return f'{prefix(claude)}-{name}.zip'


def guide(claude):
    text = (source / 'README.ko.md').read_text(encoding='utf-8')
    for key, value in {'CLAUDING':version, 'NODE':node, 'CLAUDE':claude, 'PREFIX':prefix(claude)}.items():
        text = text.replace('{{' + key + '}}', value)
    return text.encode('utf-8')


def fingerprint(claude):
    h = hashlib.sha256(guide(claude))
    for file in [*(source / s for s in scripts), *(root / 'lib' / (m+'.js') for m in modules),
                 source / 'pack.py', source / 'fetch.py', source / 'update.py']:
        h.update(bytes.fromhex(checksum(file)))
    return h.hexdigest()


def verify_cpu(header, target):
    os_name, cpu = target.split('-')
    arm = cpu == 'arm64'
    if os_name == 'win32':
        offset = struct.unpack_from('<I',header,60)[0]
        valid = header.startswith(b'MZ') and header[offset:offset+4] == b'PE\0\0' and (
            struct.unpack_from('<H', header, offset+4)[0] == (0xaa64 if arm else 0x8664))
    elif os_name == 'linux':
        valid = header.startswith(b'\x7fELF\x02\x01') and struct.unpack_from('<H', header,18)[0] == (183 if arm else 62)
    else:
        valid = header.startswith(b'\xcf\xfa\xed\xfe') and struct.unpack_from('<I', header,4)[0] == (0x100000c if arm else 0x1000007)
    if not valid:
        raise ValueError('Wrong executable format: '+target)


def build(target, cache, out, claude):
    assets = cache / target
    win = target.startswith('win32')
    dest = out / zip_name(claude, target)
    ext = '.exe' if win else ''
    files = {f'runtime/{k}': assets / k for k in ('node'+ext, 'claude'+ext, 'LICENSE.md', 'README.md', 'NODE-LICENSE')}
    for part in modules:
        key = f'lib/{part}.js'
        files[key] = root / key
    for key in scripts:
        if not key.endswith('.mjs') and key.endswith('.cmd') != win:
            continue
        files[key] = source / key
    with zipfile.ZipFile(dest, 'x', zipfile.ZIP_DEFLATED, compresslevel=1) as archive:
        archive.writestr('README.ko.md', guide(claude))
        archive.writestr('package.json', json.dumps(dict(name='clauding',version=version,type='module',
            platform=target, node=node, claude=claude)))
        for filename, file in files.items():
            if filename in ('runtime/node','runtime/claude','runtime/node.exe','runtime/claude.exe'):
                info = zipfile.ZipInfo.from_file(file,filename)
                info.create_system = 3
                info.external_attr = 0o100755 << 16
                info.compress_type = zipfile.ZIP_DEFLATED
                info._compresslevel = 1
                with archive.open(info, 'w') as output, file.open('rb') as src:
                    shutil.copyfileobj(src, output, 1024*1024)
            else:
                data = file.read_bytes().replace(b'\r\n', b'\n')
                archive.writestr(filename, data.replace(b'\n', b'\r\n') if filename.endswith('.cmd') else data)
    with zipfile.ZipFile(dest) as check:
        if check.testzip() is not None:
            raise ValueError('Invalid ZIP: '+dest.name)
        for tool in ('node', 'claude'):
            with check.open('runtime/'+tool+ext) as stream:
                verify_cpu(stream.read(4096), target)
    result = checksum(dest)
    print(dest.name, dest.stat().st_size, result, flush=True)
    return dest.name, result


def assemble(cache, out, claude):
    out.mkdir()
    with ThreadPoolExecutor(3) as pool:
        hashes = dict(pool.map(lambda t: build(t, cache, out, claude), targets))
    (out / 'SHA256SUMS').write_bytes(''.join(f'{digest}  {name}\n' for name,digest in hashes.items()).encode('ascii'))
    (out / 'README.ko.md').write_bytes(guide(claude))
    return hashes
