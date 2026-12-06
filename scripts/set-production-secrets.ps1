# Reads `.env.production` and uploads each non-empty value as a Cloudflare
# Worker secret. Run from the repository root:
#   powershell -ExecutionPolicy Bypass -File scripts/set-production-secrets.ps1
#
# Never paste these values into chat or commit them.

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$file = Join-Path $root '.env.production'

if (-not (Test-Path $file)) {
  Write-Error "Missing $file. Copy .env.production.example to .env.production and fill it in."
}

$allowed = @(
  'GROQ_API_KEY',
  'RUNPOD_API_KEY',
  'RUNPOD_ENDPOINT_ID',
  'RUNPOD_WEBHOOK_SECRET',
  'POSTPEER_API_KEY',
  'POSTPEER_WEBHOOK_SECRET',
  'SETTLO_SECRET_KEY',
  'SETTLO_WEBHOOK_SECRET',
  'R2_ACCESS_KEY_ID',
  'R2_SECRET_ACCESS_KEY'
)

$values = @{}
foreach ($line in Get-Content $file) {
  if ($line -match '^\s*([A-Z0-9_]+)\s*=\s*(.*)$') {
    $name = $matches[1]
    $value = $matches[2].Trim().Trim('"')
    if ($allowed -contains $name -and $value.Length -gt 0) {
      $values[$name] = $value
    }
  }
}

if ($values.Count -eq 0) {
  Write-Error 'No non-empty secrets found in .env.production.'
}

Push-Location (Join-Path $root 'apps/api')
try {
  foreach ($name in $values.Keys) {
    Write-Host "Setting $name..."
    $values[$name] | npx wrangler secret put $name
  }
  Write-Host 'Done. Redeploy with: cd apps/api; npx wrangler deploy'
}
finally {
  Pop-Location
}
