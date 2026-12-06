# Deploy Tangazo AI to the existing production Cloudflare account.
# Requires: wrangler login with access to account efb211...
$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$account = 'efb21159476c1c231515da2e19eff647'
$env:CLOUDFLARE_ACCOUNT_ID = $account

Push-Location $root
try {
  $who = npx wrangler whoami 2>&1 | Out-String
  if ($who -notmatch [regex]::Escape($account)) {
    throw "Wrangler haioni account $account. Login kwa Bossmweusi au ongeza Shafiiraja kwenye account, kisha: npx wrangler login"
  }

  Write-Host '1/4 Setting production secrets...'
  & powershell -ExecutionPolicy Bypass -File (Join-Path $root 'scripts\set-production-secrets.ps1')

  Write-Host '2/4 Deploying API Worker...'
  Push-Location (Join-Path $root 'apps\api')
  try { npx wrangler deploy } finally { Pop-Location }

  Write-Host '3/4 Deploying English site...'
  npx wrangler pages deploy (Join-Path $root 'apps\web\out') --project-name tangazo-web --branch main --commit-dirty=true

  Write-Host '4/4 Deploying Swahili site...'
  npx wrangler pages deploy (Join-Path $root 'apps\web\out-sw') --project-name tangazo-web-sw --branch main --commit-dirty=true

  Write-Host 'Done. Test: https://studio.sharuma.com and https://sw.studio.sharuma.com'
}
finally {
  Pop-Location
}
