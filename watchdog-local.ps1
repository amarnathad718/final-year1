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
    [int]$TimeoutSec = 2,
    [switch]$ExpectJsonStatusOk
  )

  try {
    if ($ExpectJsonStatusOk) {
      $resp = Invoke-RestMethod -Uri $Url -TimeoutSec $TimeoutSec
      return $resp.status -eq 'ok'
    }

    $resp = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec $TimeoutSec
    return $resp.StatusCode -ge 200 -and $resp.StatusCode -lt 500
  } catch {
    return $false
  }
}

# Prevent duplicate watchdog instances.
if (Test-Path $watchdogPidFile) {
  $existingPid = Get-Content $watchdogPidFile -ErrorAction SilentlyContinue
  if ($existingPid) {
    $proc = Get-CimInstance Win32_Process -Filter "ProcessId=$existingPid" -ErrorAction SilentlyContinue
    if ($proc -and $proc.CommandLine -and ($proc.CommandLine -match 'watchdog-local.ps1')) {
      Write-WatchdogLog "Existing watchdog PID $existingPid detected (active). Exiting duplicate instance."
      exit 0
    } else {
      Write-WatchdogLog "Stale PID file found ($existingPid). Overwriting with current PID $PID."
    }
  }
}

$PID | Set-Content -Path $watchdogPidFile -Encoding ASCII
Write-WatchdogLog "Watchdog started with PID $PID"

$lastRestartAt = [DateTime]::MinValue
$cooldownSeconds = 15
$webUrl = 'http://localhost:5173'
$apiHealth = 'http://localhost:4000/health'
$mlHealth = 'http://localhost:8000/health'

# variables for quick failure detection
$webFailStart = $null
$failureThresholdSeconds = 2

while ($true) {
  $webUp = Test-Endpoint -Url $webUrl -TimeoutSec 1
  $apiUp = Test-Endpoint -Url $apiHealth -TimeoutSec 2 -ExpectJsonStatusOk
  $mlUp = Test-Endpoint -Url $mlHealth -TimeoutSec 2 -ExpectJsonStatusOk

  if ($webUp) {
    $webFailStart = $null
  } else {
    if (-not $webFailStart) { $webFailStart = Get-Date }
    $failDur = ([DateTime]::UtcNow - $webFailStart.ToUniversalTime()).TotalSeconds
    if ($failDur -ge $failureThresholdSeconds) {
      $secondsSinceLastRestart = ([DateTime]::UtcNow - $lastRestartAt.ToUniversalTime()).TotalSeconds
      if ($secondsSinceLastRestart -lt $cooldownSeconds) {
        Write-WatchdogLog "Web down for $([int]$failDur)s but in cooldown ($([int]$secondsSinceLastRestart)s since last restart)."
        Start-Sleep -Milliseconds 800
        continue
      }

      Write-WatchdogLog "Web endpoint down for $([int]$failDur)s. Triggering restart (web=$webUp api=$apiUp ml=$mlUp)."
      $lastRestartAt = Get-Date

      if (Test-Path $startScript) {
        Write-WatchdogLog 'Invoking start-local.ps1 to recover stack.'
        & $psExe -ExecutionPolicy Bypass -File $startScript | Out-Null
        Write-WatchdogLog 'Restart invocation finished. Waiting for health...'

        # Wait for health with timeout
        $waitStart = Get-Date
        $waitTimeout = 120 # seconds
        $openedBrowser = $false
        while (([DateTime]::UtcNow - $waitStart.ToUniversalTime()).TotalSeconds -lt $waitTimeout) {
          $webUp = Test-Endpoint -Url $webUrl -TimeoutSec 1
          $apiUp = Test-Endpoint -Url $apiHealth -TimeoutSec 1 -ExpectJsonStatusOk
          $mlUp = Test-Endpoint -Url $mlHealth -TimeoutSec 1 -ExpectJsonStatusOk
          if ($webUp -and $apiUp -and $mlUp) { break }
          Start-Sleep -Seconds 1
        }

        if ($webUp) {
          Write-WatchdogLog 'Stack recovered: web is up.'
          try {
            $url = $webUrl
            Start-Process -FilePath cmd.exe -ArgumentList '/c','start','chrome',$url -WindowStyle Hidden -ErrorAction Stop
            Write-WatchdogLog "Opened Chrome to $url"
            $openedBrowser = $true
          } catch {
            Write-WatchdogLog 'Failed to open Chrome directly; falling back to system default browser.'
            Start-Process -FilePath cmd.exe -ArgumentList '/c','start',$webUrl -WindowStyle Hidden
            $openedBrowser = $true
          }
        } else {
          Write-WatchdogLog "Stack did not recover within $waitTimeout seconds (web=$webUp api=$apiUp ml=$mlUp)."
        }
      } else {
        Write-WatchdogLog "start-local.ps1 not found at $startScript"
      }

      # small pause before resuming monitoring
      Start-Sleep -Seconds 2
      $webFailStart = $null
      continue
    }
  }

  # If all healthy, sleep a bit longer
  if ($webUp -and $apiUp -and $mlUp) {
    Start-Sleep -Seconds 4
  } else {
    # quick loop to detect flapping
    Start-Sleep -Milliseconds 800
  }
}
