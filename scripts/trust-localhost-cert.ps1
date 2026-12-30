# Makes https://localhost:8443 trusted on this machine (no certificate warning, also in the VS Code browser).
# Uses mkcert: it creates a local certificate authority, adds it to the Windows trust store (Windows asks
# for confirmation once) and issues a certificate for localhost that nginx then uses.
#
#   powershell -ExecutionPolicy Bypass -File scripts/trust-localhost-cert.ps1

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot

$mkcert = Get-Command mkcert -ErrorAction SilentlyContinue
if (-not $mkcert) {
  winget install -e --id FiloSottile.mkcert --accept-package-agreements --accept-source-agreements
  $env:Path = (Join-Path $env:LOCALAPPDATA 'Microsoft\WinGet\Links') + ';' + $env:Path
  $mkcert = Get-Command mkcert
}

# Only the Windows store matters for browsers (skips Java's keystore, which needs admin rights).
$env:TRUST_STORES = 'system'
& $mkcert.Source -install

$certs = Join-Path $root 'nginx\certs'
New-Item -ItemType Directory -Force -Path $certs | Out-Null
& $mkcert.Source -cert-file (Join-Path $certs 'localhost.crt') -key-file (Join-Path $certs 'localhost.key') localhost 127.0.0.1 ::1

docker compose -f (Join-Path $root 'docker-compose.yml') up -d --build --force-recreate nginx
Write-Host 'Done: open https://localhost:8443 (restart the browser if it still shows a warning).'
