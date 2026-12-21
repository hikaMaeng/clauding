"""Entry point of the offline ZIP, run by the unprivileged workspace user."""
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tarfile
import tempfile
import zipfile

home = Path.home()
prefix = home / ".local"
config = home / ".clauding/config.json"
model = "qwen38-27b"
url = "http://127.0.0.1:18180"
if config.exists():
    saved = json.loads(config.read_text())
    if saved.get("model") != model or saved.get("baseUrl") != url:
        sys.exit("Existing clauding configuration differs. No changes made.")

with zipfile.ZipFile(sys.argv[0]) as archive, tempfile.TemporaryDirectory() as tmp:
    hashes = json.loads(archive.read("sha256.json"))
    for name in ("clauding.tgz", "claude.tgz"):
        package = Path(archive.extract(name, tmp))
        with package.open("rb") as f:
            if hashlib.file_digest(f, "sha256").hexdigest() != hashes[name]:
                sys.exit(f"Invalid checksum for {name}")
    native = prefix / "share/claude-code"
    native.mkdir(parents=True, exist_ok=True)
    with tarfile.open(Path(tmp) / "claude.tgz", "r|gz") as tar:
        for entry in tar:
            if entry.isfile() and entry.name in (
                "package/claude", "package/LICENSE.md", "package/README.md", "package/package.json"
            ):
                dest = native / Path(entry.name).name
                with tar.extractfile(entry) as src, dest.open("wb") as out:
                    shutil.copyfileobj(src, out)
    (native / "claude").chmod(0o755)
    (prefix / "bin").mkdir(exist_ok=True)
    link = prefix / "bin/claude"
    if not link.exists():
        link.symlink_to(native / "claude")
    subprocess.run(["npm", "install", "--global", "--offline", "--ignore-scripts",
                    "--no-fund", "--no-audit", "--prefix", prefix, "--cache", Path(tmp) / "cache",
                    Path(tmp) / "clauding.tgz"], cwd=tmp, check=True)

subprocess.run(["clauding", "--init", url, model], check=True)
subprocess.run(["claude", "--version"], check=True)
prefs = home / ".claude.json"
if not prefs.exists():
    prefs.write_text(json.dumps({"hasCompletedOnboarding": True, "theme": "dark"}))
print(f"Installed clauding for {model} at {url}")
