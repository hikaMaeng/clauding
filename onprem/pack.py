"""Build the transfer kit on the connected Windows machine."""
import argparse
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import zipfile

root = Path(__file__).resolve().parent
dist = root / "dist"
kit = dist / "kit"
release = dist / "release"
archive_name = "clauding-onprem-0.5.0-linux-amd64.zip"
scripts = ("docker-compose.yml", "workspace.env", "install.ps1", "install.sh", "verify.py", "README.ko.md")
artifacts = ("images.tar", "clauding-linux-x64.zip")
native_sha = "7c9da03e96071b6ae1e235cd284e38ac88560270ad0edc3aeaf53eeb2e124511"


def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def assemble(cache):
    kit.mkdir(parents=True, exist_ok=True)
    packages = {"claude.tgz": cache / "anthropic-ai-claude-code-linux-x64-2.1.334.tgz",
                "clauding.tgz": cache / "clauding-0.5.0.tgz"}
    checksums = {name: digest(path) for name, path in packages.items()}
    if checksums["claude.tgz"] != native_sha:
        raise ValueError("Unexpected Claude Code archive")
    with zipfile.ZipFile(kit / "clauding-linux-x64.zip", "w") as z:
        for name, path in packages.items():
            z.write(path, name)
        z.writestr("sha256.json", json.dumps(checksums))
        z.write(root / "install.py", "__main__.py")
    shutil.copyfile(cache / "images.tar", kit / "images.tar")
    publish(kit)


def publish(source):
    release.mkdir(parents=True, exist_ok=True)
    kit.mkdir(parents=True, exist_ok=True)
    for name in artifacts:
        if source.resolve() != kit.resolve():
            shutil.copyfile(source / name, kit / name)
    for name in scripts:
        source_file = root / ("DOCKER-TEST.ko.md" if name == "README.ko.md" else name)
        (kit / name).write_bytes(source_file.read_bytes().replace(b"\r\n", b"\n"))
    manifest = "".join(f"{digest(kit / name)}  {name}\n" for name in (*artifacts, *scripts))
    (kit / "SHA256SUMS").write_bytes(manifest.encode("ascii"))
    bundle = release / archive_name
    temp = bundle.with_suffix(".zip.tmp")
    with zipfile.ZipFile(temp, "w", zipfile.ZIP_DEFLATED, compresslevel=1) as z:
        for name in ("README.ko.md", "SHA256SUMS", *[s for s in scripts if s != "README.ko.md"], *artifacts):
            z.write(kit / name, name, zipfile.ZIP_STORED if name.endswith(".zip") else zipfile.ZIP_DEFLATED)
    temp.replace(bundle)
    checksum = digest(bundle)
    bundle.with_suffix(".zip.sha256").write_bytes(f"{checksum}  {bundle.name}\n".encode("ascii"))
    shutil.copyfile(kit / "README.ko.md", release / "README.ko.md")
    print(bundle, checksum)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--reuse", type=Path, help="Use images.tar and the tested installer ZIP from this folder")
    args = parser.parse_args()
    if args.reuse:
        publish(args.reuse)
        raise SystemExit(0)
    with tempfile.TemporaryDirectory() as tmp:
        cache = Path(tmp)
        for spec in (str(root.parent), "@anthropic-ai/claude-code-linux-x64@2.1.334"):
            subprocess.run(["npm.cmd", "pack", "--ignore-scripts", "--pack-destination", tmp, spec],
                           cwd=root, check=True)
        subprocess.run(["docker", "compose", "build"], cwd=root, check=True)
        subprocess.run(["docker", "image", "save", "--output", cache / "images.tar",
                        "clauding-onprem/workspace:0.5.0", "clauding-onprem/apibond:0.5.0"], check=True)
        assemble(cache)
