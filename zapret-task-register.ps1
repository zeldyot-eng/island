# One-time registration of the elevated on-demand task used by the island
# "Zapret" toggle. Must run as Administrator (UAC).
$ErrorActionPreference = 'Stop'

$helper = Join-Path $PSScriptRoot 'zapret-toggle.ps1'
if (-not (Test-Path -LiteralPath $helper)) { throw ('helper missing: ' + $helper) }

$action = New-ScheduledTaskAction -Execute 'powershell.exe' `
  -Argument ('-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "' + $helper + '"')

$user = [Security.Principal.WindowsIdentity]::GetCurrent().Name
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Highest

$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
  -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero)

Register-ScheduledTask -TaskName 'IslandZapretToggle' -Action $action -Principal $principal `
  -Settings $settings -Force | Out-Null

Write-Output ('REGISTERED for ' + $user)
