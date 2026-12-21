#!/bin/sh
set -eu
base=$(CDPATH= cd -P "$(dirname "$0")" && pwd)
chmod +x "$base/runtime/node" "$base/runtime/claude" "$base/clauding"
exec "$base/clauding" --install "$@"
