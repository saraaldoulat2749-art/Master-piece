[CmdletBinding()]
param([switch]$SecretOnly)
$ErrorActionPreference = 'Stop'
$project = Join-Path (Split-Path -Parent $PSScriptRoot) 'CarePlus.Mvc.csproj'
if (-not (Test-Path -LiteralPath $project)) { throw 'CarePlus.Mvc.csproj was not found.' }
if (-not (Get-Command dotnet -ErrorAction SilentlyContinue)) { throw 'The .NET SDK is required.' }

Write-Host 'Enter the OAuth Web application credentials from Google Cloud.'
if ($SecretOnly) {
    $saved = & dotnet user-secrets list --project $project 2>&1
    if ($LASTEXITCODE -ne 0) { throw 'Could not read User Secrets.' }
    $entry = $saved | Where-Object { $_ -is [string] -and $_.StartsWith('Authentication:Google:ClientId = ') } | Select-Object -First 1
    if (-not $entry) { throw 'Save the Google Client ID first or run without -SecretOnly.' }
    $clientId = $entry.Substring('Authentication:Google:ClientId = '.Length).Trim()
    Remove-Variable saved,entry -ErrorAction SilentlyContinue
} else {
    $clientId = (Read-Host 'Google Client ID').Trim()
}
if ($clientId -notmatch '^[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$') {
    throw 'Enter a valid Google OAuth Client ID ending in .apps.googleusercontent.com.'
}
$secret = Read-Host 'Google Client Secret (hidden)' -AsSecureString
$credential = $null
$payload = $null
try {
    $credential = [System.Net.NetworkCredential]::new('', $secret)
    if ([string]::IsNullOrWhiteSpace($credential.Password)) { throw 'Client Secret is required.' }
    # Send credentials through stdin, keeping the secret out of process arguments and shell history.
    $settings = @{ 'Authentication:Google:ClientSecret' = $credential.Password }
    if (-not $SecretOnly) { $settings['Authentication:Google:ClientId'] = $clientId }
    $payload = $settings | ConvertTo-Json -Compress
    $null = $payload | & dotnet user-secrets set --project $project 2>&1
    if ($LASTEXITCODE -ne 0) { throw 'Could not save User Secrets. Check the .NET SDK and project configuration.' }
    Write-Host 'Google settings saved to User Secrets for this Windows account.'
    Write-Host 'Restart CarePlus in Development and open /Auth/Login.'
} finally {
    $secret.Dispose()
    Remove-Variable secret,credential,payload,settings -ErrorAction SilentlyContinue
}
