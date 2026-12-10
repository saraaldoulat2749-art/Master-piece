$ErrorActionPreference='Stop'
$root=Split-Path (Split-Path $PSScriptRoot)
$env:ConnectionStrings__CarePlusDatabase='Server=localhost;Database=CarePlusSystemDB_Test;Integrated Security=True;TrustServerCertificate=True'
$env:ASPNETCORE_ENVIRONMENT='Testing'
$env:ASPNETCORE_URLS='http://127.0.0.1:5147'
$env:JoPacc__Enabled='false'
try {
    Set-Location $root
    $app=Start-Process dotnet -ArgumentList @('run','--no-build','--no-launch-profile','--project','CarePlus.Mvc.csproj') -PassThru -WindowStyle Hidden -RedirectStandardOutput "$PSScriptRoot/host.log" -RedirectStandardError "$PSScriptRoot/host-error.log"
    for($i=0;$i -lt 40;$i++){try {Invoke-WebRequest 'http://127.0.0.1:5147/api/auth/antiforgery' -UseBasicParsing | Out-Null;break}catch{Start-Sleep -Seconds 1}}
    node "$PSScriptRoot/live.mjs"
} finally {if($app -and !$app.HasExited){Stop-Process -Id $app.Id -Force};Remove-Item Env:ConnectionStrings__CarePlusDatabase,Env:ASPNETCORE_ENVIRONMENT,Env:ASPNETCORE_URLS,Env:JoPacc__Enabled -ErrorAction SilentlyContinue}

