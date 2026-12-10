[CmdletBinding()]
param([string]$Recipient, [switch]$ValidateOnly)
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
[xml]$project = Get-Content (Join-Path $projectRoot 'CarePlus.Mvc.csproj') -Raw
$secretsId = [string]($project.Project.PropertyGroup.UserSecretsId | Where-Object { $_ } | Select-Object -First 1)
if (-not $secretsId) { throw 'UserSecretsId is missing.' }
$secretsPath = Join-Path ([Environment]::GetFolderPath('ApplicationData')) ('Microsoft\UserSecrets\' + $secretsId + '\secrets.json')
$settings = $null; $client = $null; $message = $null
try {
    if (-not (Test-Path -LiteralPath $secretsPath)) { throw 'SMTP user-secrets are missing. Run scripts/setup-smtp.ps1 first.' }
    $settings = Get-Content -LiteralPath $secretsPath -Raw | ConvertFrom-Json
    foreach ($key in @('Smtp:Host','Smtp:Port','Smtp:Username','Smtp:Password','Smtp:FromAddress')) {
        if ([string]::IsNullOrWhiteSpace([string]$settings.$key)) { throw "Missing setting: $key. Run scripts/setup-smtp.ps1." }
    }
    if ([int]$settings.'Smtp:Port' -ne 587) { throw 'This Gmail STARTTLS test requires SMTP port 587.' }
    if ($settings.'Smtp:Host' -eq 'smtp.gmail.com' -and [string]$settings.'Smtp:Password' -notmatch '^[a-zA-Z]{16}$') { throw 'Saved Gmail password is not a 16-letter Google App Password. Create one at myaccount.google.com/apppasswords, then rerun scripts/setup-smtp.ps1.' }
    $launch = Get-Content (Join-Path $projectRoot 'Properties/launchSettings.json') -Raw | ConvertFrom-Json
    $profile = $launch.profiles.PSObject.Properties | Where-Object { $_.Value.commandName -eq 'Project' -and $_.Value.applicationUrl } | Select-Object -First 1
    $launchUri = [uri](($profile.Value.applicationUrl -split ';')[0])
    $recoveryUri = [uri]$settings.RecoveryBaseUrl
    if (-not $recoveryUri.IsAbsoluteUri -or $recoveryUri.Scheme -notin @('http','https')) { throw 'RecoveryBaseUrl is invalid.' }
    if ($recoveryUri.IsLoopback -and $recoveryUri.Port -ne $launchUri.Port) { throw 'RecoveryBaseUrl port does not match launchSettings.json. Run setup-smtp.ps1 again.' }
    if ($ValidateOnly) { Write-Host 'PASS: SMTP settings exist and RecoveryBaseUrl matches the configured local launch port. No email sent.'; return }
    if (-not $Recipient) { $Recipient = Read-Host 'Test recipient email address' }
    $target = [System.Net.Mail.MailAddress]::new($Recipient.Trim())
    $message = [System.Net.Mail.MailMessage]::new()
    $message.From = [System.Net.Mail.MailAddress]::new($settings.'Smtp:FromAddress', [string]$settings.'Smtp:FromName')
    $message.To.Add($target)
    $message.Subject = 'CarePlus SMTP test'
    $message.Body = 'CarePlus SMTP delivery test. This message contains no password reset token and changes no account data.'
    $client = [System.Net.Mail.SmtpClient]::new($settings.'Smtp:Host', [int]$settings.'Smtp:Port')
    $client.EnableSsl = $true; $client.UseDefaultCredentials = $false; $client.Timeout = 15000
    $client.Credentials = [System.Net.NetworkCredential]::new($settings.'Smtp:Username', $settings.'Smtp:Password')
    # Visual Studio Developer PowerShell may use .NET Framework defaults that
    # negotiate obsolete TLS versions. Gmail requires a modern TLS connection.
    [System.Net.ServicePointManager]::SecurityProtocol = [System.Net.SecurityProtocolType]::Tls12
    $client.Send($message)
    Write-Host 'PASS: Gmail SMTP accepted the message. Check Inbox and Spam to confirm delivery.'
} catch {
    $smtpError = $null
    $currentError = $_.Exception
    while ($currentError) { if ($currentError -is [System.Net.Mail.SmtpException]) { $smtpError = $currentError }; $currentError = $currentError.InnerException }
    $cause = $_.Exception
    while ($cause.InnerException) { $cause = $cause.InnerException }
    if ($cause -is [System.Net.Mail.SmtpException]) {
        Write-Host ('FAIL: SMTP rejected delivery. Status: ' + $cause.StatusCode + '. Check Gmail App Password, 2-Step Verification and sender settings.')
    } elseif ($cause -is [System.Net.Sockets.SocketException]) {
        Write-Host ('FAIL: SMTP network connection failed. Socket status: ' + $cause.SocketErrorCode + '. Check network, DNS and firewall.')
    } elseif ($cause -is [System.IO.IOException] -or $cause -is [System.Security.Authentication.AuthenticationException]) {
        Write-Host ('FAIL: SMTP TLS connection was interrupted. TLS 1.2 is enabled. Check antivirus email scanning, proxy/VPN and firewall. Error type: ' + $cause.GetType().Name)
        if ($smtpError) { Write-Host ('SMTP status: ' + $smtpError.StatusCode) }
        $safeReason = $cause.Message
        foreach ($privateValue in @($settings.'Smtp:Password', $settings.'Smtp:Username', $Recipient)) {
            if (-not [string]::IsNullOrWhiteSpace($privateValue)) { $safeReason = $safeReason.Replace($privateValue, '[redacted]') }
        }
        Write-Host ('Transport reason: ' + $safeReason)
        Write-Host 'Try running this script in PowerShell 7 (pwsh) instead of Visual Studio Developer PowerShell.'
    } elseif ($cause -is [System.FormatException]) {
        Write-Host 'FAIL: Invalid sender, recipient or URL format.'
    } else {
        # Print only our own validation errors. Never print SMTP server responses or secrets.
        if ($_.Exception -is [System.Management.Automation.RuntimeException] -and $_.CategoryInfo.Category -eq 'OperationStopped') { Write-Host ('FAIL: ' + $_.Exception.Message) }
        else { Write-Host ('FAIL: ' + $cause.GetType().Name + '. Check settings, TLS and network connectivity.') }
    }
    exit 1
} finally {
    if ($message) { $message.Dispose() }; if ($client) { $client.Dispose() }
    Remove-Variable settings -ErrorAction SilentlyContinue
}
