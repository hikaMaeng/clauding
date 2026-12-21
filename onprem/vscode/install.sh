#!/bin/sh
set -eu
base=$(CDPATH= cd -P "$(dirname "$0")" && pwd)
cd "$base"
command -v code >/dev/null || { echo 'Install VS Code and add code to PATH.' >&2; exit 1; }
chmod +x "$base/node"
./node setup.mjs prepare "$@"
code --do-not-include-pack-dependencies --do-not-sync --user-data-dir "$HOME/.onprem-code/data" --extensions-dir "$HOME/.onprem-code/extensions" --install-extension "$base/claude.vsix" --install-extension "$base/codex.vsix"
./node setup.mjs check
