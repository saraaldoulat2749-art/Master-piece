param([Parameter(Mandatory=$true)][string]$FixtureFile,[int]$TimeoutSeconds=120)
$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
$stamp=Get-Date -Format 'yyyyMMdd-HHmmss'
$out=Join-Path $root "tests/browser-appointment-$stamp.stdout.log"
$err=Join-Path $root "tests/browser-appointment-$stamp.stderr.log"
$result=Join-Path $root 'tests/browser-appointment-result.json'
$started=(Get-Date).ToString('o')
$env:CAREPLUS_BROWSER_FIXTURE_FILE=$FixtureFile
$script=Join-Path $root 'tests/browser-appointment.mjs'
$code=-2;$finished=$false
try {$process=Start-Process node -ArgumentList @($script) -WorkingDirectory $root -PassThru -RedirectStandardOutput $out -RedirectStandardError $err -WindowStyle Hidden;$finished=$process.WaitForExit($TimeoutSeconds*1000);if(-not $finished){Stop-Process -Id $process.Id -Force;$code=-1}else{$code=$process.ExitCode}} catch { $_|Out-String|Set-Content $err }
[pscustomobject]@{startedAt=$started;finishedAt=(Get-Date).ToString('o');exitCode=$code;timedOut=(-not $finished);stdout=$out;stderr=$err;loginStatus='Unknown';doctorSelection='Unknown';dateSelection='Unknown';slotSelection='Unknown';bookingSubmission='Unknown';appointmentId=$null;sqlPersistence='Unknown';myAppointmentsVisibility='Unknown';pendingPaymentStatus='Unknown';failureReason=(if($code -eq 0){$null}else{(Get-Content $err -Raw -ErrorAction SilentlyContinue)})}|ConvertTo-Json -Depth 4|Set-Content $result
Get-Content $result
exit $(if($code -eq 0){0}else{1})
