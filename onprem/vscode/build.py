"""Build two offline VS Code kits from pinned official VSIXs and shared gateways."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import tarfile
import tempfile
import zipfile
from datetime import datetime, timezone

source = Path(__file__).resolve().parent
root = source.parents[1]
dist = source.parent / 'dist'
versions = {'claude':'2.1.346','codex':'26.1212.42035','node':'24.24.0'}
identities = {'claude':('anthropic','claude-code'), 'codex':('openai','chatgpt')}
pins = {
    'linux': {
        'claude':'c7221d61d155b024be038131f753fb8df2ff606f1c4081bdd224e9978c4a6c03',
        'codex':'1fcbf3ed9e8e3399d26fecbab1c5809606851bc99f67da3c6114c30ae49c85f3',
        'node':'e18f625c59096773a08eabc889e41a9b44a265478ca3ad36441b66f8216dde17'},
    'win': {
        'claude':'a522743c1e2de9454d91829386a17d89af2c9fd25264cd3c5edd59dd0cea9964',
        'codex':'ce8841e029cafa025579570fa158a2a789c9a5531e492f63eecffe4b350cd5f9',
        'node':'97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc'}
}


def digest(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f,'sha256').hexdigest()


def verified(path,url,sha):
    if not path.exists():
        path.parent.mkdir(exist_ok=True,parents=True)
        with tempfile.TemporaryDirectory(dir=path.parent) as temp:
            download=Path(temp)/'download'
            subprocess.run(['curl.exe','-fsSL','--compressed','--retry','2','--max-time','300','-o',download,url],check=True)
            if digest(download)!=sha:
                raise ValueError('Unrecognized download: '+path.name)
            download.rename(path)
    if digest(path)!=sha:
        raise ValueError('Checksum mismatch: '+path.name)
    return path


def assets(system,cache):
    win=system=='win'
    for name,(publisher,item) in identities.items():
        platform='win32-x64' if win else 'linux-x64'
        version=versions[name]
        url=f'https://marketplace.visualstudio.com/_apis/public/gallery/publishers/{publisher}/vsextensions/{item}/{version}/vspackage?targetPlatform={platform}'
        path=verified(cache/(name+('-win' if win else '')+'.vsix'),url,pins[system][name])
        with zipfile.ZipFile(path) as archive:
            meta=json.loads(archive.read('extension/package.json'))
            if (meta['publisher'].lower(),meta['name'],meta['version'])!=(publisher,item,version):
                raise ValueError('Unexpected extension: '+str(path))
        yield name+'.vsix',path


def runtime(system,stage):
    win=system=='win'
    version=versions['node']
    stem=f'node-v{version}-{system}-x64'
    filename=stem+('.zip' if win else '.tar.xz')
    url=f'https://nodejs.org/dist/v{version}/{filename}'
    path=verified(dist/'runtime-cache'/filename,url,pins[system]['node'])
    with (zipfile.ZipFile(path) if win else tarfile.open(path)) as archive:
        for original,output in [('node.exe' if win else 'bin/node','node.exe' if win else 'node'),('LICENSE','NODE-LICENSE')]:
            key=stem+'/'+original
            with (archive.open(key) if win else archive.extractfile(key)) as f,(stage/output).open('wb') as dest:
                shutil.copyfileobj(f,dest)


def entrypoints(win,stage):
    for name,model in [('clauding-vscode','claude'),('codexing-vscode','codex')]:
        (stage/(name+'.mjs')).write_text(
            "import {launch} from './adapter.mjs'; await launch('"+model+"',process.argv.slice(2));\n",encoding='utf8')
        if win:
            # Compile once, resolve both paths relative to the installed executable.
            template=(root/'lib/vscode-wrapper.cs').read_text(encoding='utf8')
            for prop,filename in [('Node','node.exe'),('Entry',name+'.mjs')]:
                key='__CLAUDING_'+prop.upper()+'__'
                before='const string '+prop+' = @"'+key+'";'
                if before not in template:
                    raise ValueError('Native wrapper contract changed')
                template=template.replace(before,'static readonly string '+prop+
                    ' = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "'+filename+'");')
            cs=stage.parent/(name+'.cs')
            cs.write_text(template,encoding='utf8')
            csc=Path(os.environ['WINDIR'])/'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
            subprocess.run([csc,'/nologo','/optimize+','/out:'+str(stage/(name+'.exe')),cs],check=True)
        else:
            (stage/name).write_text('#!/bin/sh\nset -eu\nbase=$(CDPATH= cd -P "$(dirname "$0")" && pwd)\nexec "$base/node" "$base/'+name+'.mjs" "$@"\n',encoding='utf8',newline='\n')


def revision(repo):
    git=lambda *args: subprocess.run(['git','-C',repo,*args],check=True,stdout=subprocess.PIPE,encoding='utf8').stdout.strip()
    return dict(commit=git('rev-parse','HEAD'),modified=bool(git('status','--porcelain')),files={})


def build(system,cache,dest,codexing):
    win=system=='win'
    target='windows-x64' if win else 'linux-x64'
    path=dest/('vscode-onprem-'+target+'.zip')
    vsix=dict(assets(system,cache))
    with tempfile.TemporaryDirectory(dir=dist) as tmp:
        stage=Path(tmp)/'app'
        stage.mkdir()
        runtime(system,stage)
        entrypoints(win,stage)
        for name in ['adapter.mjs','profile.mjs','setup.mjs','README.ko.md',
                     *[cmd+('.cmd' if win else '.sh') for cmd in ['install','start']]]:
            data=(source/name).read_text(encoding='utf8')
            (stage/name).write_text(data,encoding='utf8',newline='\r\n' if name.endswith('.cmd') else '\n')
        # Record which source produced this kit; the files come from two repositories.
        sources={name:revision(repo) for name,repo in [('clauding',root),('codexing',codexing)]}
        for folder,files in {
            'clauding':[root/f'lib/{file}.js' for file in ['gateway','discover','models','environment','endpoint']],
            'codexing':[codexing/f'onprem/native/{file}.mjs' for file in ['gateway','patch']]+
                       [codexing/f'lib/{file}.js' for file in ['provider','config','lifecycle']]
        }.items():
            (stage/folder).mkdir()
            for file in files:
                shutil.copyfile(file,stage/folder/file.name)
                sources[folder]['files'][file.name]=digest(file)
        (stage/'package.json').write_text('{"type":"module"}',encoding='utf8')
        (stage/'versions.json').write_text(json.dumps(dict(**versions,target=target,sha256=pins[system],sources=sources),indent=2),encoding='utf8')
        with zipfile.ZipFile(path,'x',zipfile.ZIP_DEFLATED,compresslevel=2) as z:
            for file in sorted(stage.rglob('*')):
                if file.is_file():
                    z.write(file,file.relative_to(stage).as_posix())
            for filename,file in vsix.items():
                z.write(file,filename,compress_type=zipfile.ZIP_STORED)
    with zipfile.ZipFile(path) as z:
        if z.testzip() is not None:
            raise ValueError('Corrupt ZIP')
    print(path.name,path.stat().st_size,flush=True)
    return digest(path)+'  '+path.name+'\n'


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--cache',type=Path,default=dist/'vsix-cache')
    parser.add_argument('--codexing',type=Path,default=root.parent/'codexing')
    args=parser.parse_args()
    out=dist/'vscode'
    out.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(dir=dist) as temp:
        staging=Path(temp)/'release'
        staging.mkdir()
        sums=''.join(build(system,args.cache,staging,args.codexing) for system in pins)
        (staging/'SHA256SUMS').write_bytes(sums.encode('ascii'))
        shutil.copyfile(source/'README.ko.md',staging/'README.ko.md')
        folder=out/datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ')
        staging.rename(folder)
        print(folder)
