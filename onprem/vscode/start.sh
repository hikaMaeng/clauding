#!/bin/sh
set -eu
export CODEX_HOME="$HOME/.onprem-code/codex" CLAUDE_CONFIG_DIR="$HOME/.onprem-code/claude"
exec code --user-data-dir "$HOME/.onprem-code/data" --extensions-dir "$HOME/.onprem-code/extensions" --new-window "${1:-$PWD}"
