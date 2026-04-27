$ErrorActionPreference = 'SilentlyContinue'

$projectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $projectRoot

$runtimeDir = Join-Path $projectRoot '.runtime'
$logsDir = Join-Path $runtimeDir 'logs'
$watchdogPidFile = Join-Path $runtimeDir 'watchdog.pid'
$watchdogLogFile = Join-Path $logsDir 'watchdog.log'
$startScript = Join-Path $projectRoot 'start-local.ps1'
$psExe = 'C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe'

New-Item -ItemType Directory -Path $logsDir -Force | Out-Null

function Write-WatchdogLog {
  param([string]$Message)
  $line = "$(Get-Date -Format s) [watchdog] $Message"
  Add-Content -Path $watchdogLogFile -Value $line -Encoding UTF8
}

function Test-Endpoint {
  param(
    [string]$Url,
    [switch]$ExpectJsonStatusOk
  )

  try {
    if ($ExpectJsonStatusOk) {
      $resp = Invoke-RestMethod -Uri $Url -TimeoutSec 4
      return $resp.status -eq 'ok'
    }

    $resp = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 4
    return $resp.StatusCode -ge 200 -and $resp.StatusCode -lt 500
  } catch {
    return $false
  }
}

# Prevent duplicate watchdog instances.
if (Test-Path $watchdogPidFile) {
  $existingPid = Get-Content $watchdogPidFile -ErrorAction SilentlyContinue
  if ($existingPid -and (Get-Process -Id $existingPid -ErrorAction SilentlyContinue)) {
    Write-WatchdogLog "Existing watchdog PID $existingPid detected. Exiting duplicate instance."
    exit 0
  }
}

$PID | Set-Content -Path $watchdogPidFile -Encoding ASCII
Write-WatchdogLog "Watchdog started with PID $PID"

$lastRestartAt = [DateTime]::MinValue
$cooldownSeconds = 35

while ($true) {
  $webUp = Test-Endpoint -Url 'http://localhost:5173'
  $apiUp = Test-Endpoint -Url 'http://localhost:4000/health' -ExpectJsonStatusOk
  $mlUp = Test-Endpoint -Url 'http://localhost:8000/health' -ExpectJsonStatusOk

  if ($webUp -and $apiUp -and $mlUp) {
    Start-Sleep -Seconds 8
    continue
  }

  $secondsSinceLastRestart = ([DateTime]::UtcNow - $lastRestartAt.ToUniversalTime()).TotalSeconds
  if ($secondsSinceLastRestart -lt $cooldownSeconds) {
    Start-Sleep -Seconds 6
    continue
  }

  Write-WatchdogLog "Healthcheck failed (web=$webUp api=$apiUp ml=$mlUp). Restarting stack..."
  $lastRestartAt = Get-Date

  if (Test-Path $startScript) {
    & $psExe -ExecutionPolicy Bypass -File $startScript | Out-Null
    Write-WatchdogLog 'Restart attempt finished.'
  } else {
    Write-WatchdogLog "start-local.ps1 not found at $startScript"
  }

  Start-Sleep -Seconds 10
}
