#!/bin/sh
set -eu
cd "$(dirname "$0")"
compose() { docker compose -f docker-compose.yml "$@"; }
if command -v sha256sum >/dev/null 2>&1; then
    sha256sum -c SHA256SUMS
else
    shasum -a 256 -c SHA256SUMS
fi
if [ "$(docker info --format '{{.OSType}}')" != linux ]; then
    echo 'Use Linux containers.' >&2
    exit 1
fi
compose config -q
existing=$(compose ps -a -q)
if [ -n "$existing" ]; then
    echo 'This project already exists. Use docker compose start, then docker exec -it clauding clauding.' >&2
    exit 1
fi
docker image load --input images.tar
compose up --no-build --pull never --no-deps -d workspace
compose cp ./clauding-linux-x64.zip workspace:/tmp/clauding.zip
compose exec -T workspace python3 /tmp/clauding.zip
compose up --no-build --pull never --wait --wait-timeout 90 apibond
compose exec -T workspace python3 - < verify.py
echo 'docker exec -it clauding clauding'
