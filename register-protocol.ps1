<#
Register a custom URL protocol `aisupplychain://` that launches the project's start script.
Run this once (PowerShell elevated is not required) to allow the browser to open the project starter.

Usage:
  .\register-protocol.ps1

This creates HKCU entries only and is reversible by removing the key `HKCU:\Software\Classes\aisupplychain`.
#>
param()

$projectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$startScript = Join-Path $projectRoot 'start-local.ps1'

if (-not (Test-Path $startScript)) {
  Write-Error "start-local.ps1 not found at $startScript"
  exit 1
}

$key = 'HKCU:\Software\Classes\aisupplychain'
New-Item -Path $key -Force | Out-Null
New-ItemProperty -Path $key -Name '(Default)' -Value 'URL:AI SupplyChain Protocol' -Force | Out-Null
New-ItemProperty -Path $key -Name 'URL Protocol' -Value '' -Force | Out-Null

$cmdKey = Join-Path $key 'shell\open\command'
New-Item -Path $cmdKey -Force | Out-Null

$exe = "powershell.exe"
$args = "-NoProfile -ExecutionPolicy Bypass -File `"$startScript`""
Set-ItemProperty -Path $cmdKey -Name '(Default)' -Value "`"$exe`" $args" -Force

Write-Host "Registered aisupplychain:// protocol. In the browser you can now use links like aisupplychain://start to run start-local.ps1"
Write-Host "To remove, delete HKCU:\Software\Classes\aisupplychain"
