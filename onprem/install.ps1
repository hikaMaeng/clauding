$ErrorActionPreference = 'Stop'
function Invoke-OfflineDocker {
    & docker @args
    if ($LASTEXITCODE -ne 0) { throw "Docker failed ($LASTEXITCODE)" }
}
Push-Location -LiteralPath $PSScriptRoot
try {
    foreach ($line in Get-Content -LiteralPath './SHA256SUMS' -Encoding UTF8) {
        if ($line -notmatch '^([0-9a-f]{64})  ([a-z0-9_.-]+)$') { throw 'Invalid SHA256SUMS' }
        $file = $Matches[2]
        if ((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash -ne $Matches[1]) {
            throw "Checksum failed for $file"
        }
    }
    if ((Invoke-OfflineDocker info --format '{{.OSType}}') -ne 'linux') { throw 'Use Linux containers.' }
    $compose = @('compose', '-f', 'docker-compose.yml')
    Invoke-OfflineDocker @compose config -q
    if (Invoke-OfflineDocker @compose ps -a -q) {
        throw 'This project already exists. Use docker compose start, then docker exec -it clauding clauding.'
    }
    Invoke-OfflineDocker image load --input images.tar
    Invoke-OfflineDocker @compose up --no-build --pull never --no-deps -d workspace
    Invoke-OfflineDocker @compose cp ./clauding-linux-x64.zip workspace:/tmp/clauding.zip
    Invoke-OfflineDocker @compose exec -T workspace python3 /tmp/clauding.zip
    Invoke-OfflineDocker @compose up --no-build --pull never --wait --wait-timeout 90 apibond
    Get-Content -LiteralPath './verify.py' -Encoding UTF8 -Raw | & docker @compose exec -T workspace python3 -
    if ($LASTEXITCODE -ne 0) { throw 'Verification failed. See README.ko.md.' }
    Write-Host 'docker exec -it clauding clauding'
} finally {
    Pop-Location
}
