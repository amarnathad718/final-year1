$ErrorActionPreference = 'Stop'

$projectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $projectRoot

$runtimeDir = Join-Path $projectRoot '.runtime'
$logsDir = Join-Path $runtimeDir 'logs'
$pidsFile = Join-Path $runtimeDir 'pids.json'

New-Item -ItemType Directory -Path $logsDir -Force | Out-Null

function Get-ChromePath {
  $chromeCandidates = @(
    'C:\Program Files\Google\Chrome\Application\chrome.exe',
    'C:\Program Files (x86)\Google\Chrome\Application\chrome.exe',
    (Join-Path $env:LOCALAPPDATA 'Google\Chrome\Application\chrome.exe')
  )
  return $chromeCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1
}

function Test-EndpointWithRetry {
  param(
    [Parameter(Mandatory = $true)]
    [string]$Url,
    [int]$Attempts = 20,
    [int]$DelaySeconds = 2,
    [switch]$ExpectJsonStatusOk
  )

  for ($i = 1; $i -le $Attempts; $i++) {
    try {
      if ($ExpectJsonStatusOk) {
        $resp = Invoke-RestMethod -Uri $Url -TimeoutSec 5
        if ($resp.status -eq 'ok') { return $true }
      } else {
        $resp = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 5
        if ($resp.StatusCode -ge 200 -and $resp.StatusCode -lt 500) { return $true }
      }
    } catch {
      # retry until attempts exhausted
    }
    Start-Sleep -Seconds $DelaySeconds
  }

  return $false
}

$nodeCandidates = @(
  'C:\Program Files\nodejs\npm.cmd',
  'C:\Program Files (x86)\nodejs\npm.cmd',
  (Join-Path $env:LOCALAPPDATA 'Programs\nodejs\npm.cmd')
)

$npmCmd = $nodeCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $npmCmd) {
  throw 'npm.cmd not found. Install Node.js from https://nodejs.org and retry.'
}

$pythonExe = Join-Path $projectRoot '.venv\Scripts\python.exe'
if (-not (Test-Path $pythonExe)) {
  throw '.venv Python was not found. Run: npm run setup:ml'
}

$env:Path = "C:\Windows\System32;$(Split-Path $npmCmd -Parent);$env:Path"

if (-not $env:DATABASE_URL) {
  $env:DATABASE_URL = 'postgresql://postgres:postgres@localhost:5432/supplychain'
}

function Stop-ServicePorts {
  foreach ($port in 4000, 5173, 8000) {
    # Prefer PowerShell NetTCP cmdlet when available
    if (Get-Command -Name Get-NetTCPConnection -ErrorAction SilentlyContinue) {
      $conn = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
      if ($conn) {
        foreach ($row in $conn) {
          try { Stop-Process -Id $row.OwningProcess -Force -ErrorAction SilentlyContinue } catch {}
        }
      }
    } else {
      # Fallback to netstat parsing
      try {
        $lines = & netstat -ano | Select-String ":$port " -SimpleMatch
        foreach ($l in $lines) {
          $parts = ($l -split '\s+') | Where-Object { $_ -ne '' }
          $pid = $parts[-1]
          if ($pid -and ($pid -as [int] -gt 0)) {
            try { Stop-Process -Id $pid -Force -ErrorAction SilentlyContinue } catch {}
          }
        }
      } catch {
        # ignore failures
      }
    }
  }
}

function Start-StackProcesses {
  param(
    [Parameter(Mandatory = $true)]
    [string]$NpmPath,
    [Parameter(Mandatory = $true)]
    [string]$PythonPath,
    [Parameter(Mandatory = $true)]
    [string]$RootPath,
    [Parameter(Mandatory = $true)]
    [string]$ApiOut,
    [Parameter(Mandatory = $true)]
    [string]$ApiErr,
    [Parameter(Mandatory = $true)]
    [string]$WebOut,
    [Parameter(Mandatory = $true)]
    [string]$WebErr,
    [Parameter(Mandatory = $true)]
    [string]$MlOut,
    [Parameter(Mandatory = $true)]
    [string]$MlErr
  )

  $apiProc = Start-Process -FilePath $NpmPath -ArgumentList '--prefix','apps/api','run','dev' -WorkingDirectory $RootPath -WindowStyle Minimized -RedirectStandardOutput $ApiOut -RedirectStandardError $ApiErr -PassThru
  $webProc = Start-Process -FilePath $NpmPath -ArgumentList '--prefix','apps/web','run','dev','--','--host','0.0.0.0','--port','5173' -WorkingDirectory $RootPath -WindowStyle Minimized -RedirectStandardOutput $WebOut -RedirectStandardError $WebErr -PassThru
  $mlProc = Start-Process -FilePath $PythonPath -ArgumentList '-m','uvicorn','app.main:app','--reload','--host','0.0.0.0','--port','8000','--app-dir','services/ml-service' -WorkingDirectory $RootPath -WindowStyle Minimized -RedirectStandardOutput $MlOut -RedirectStandardError $MlErr -PassThru

  return @{
    api = $apiProc
    web = $webProc
    ml = $mlProc
  }
}

function Test-StackHealth {
  $webHealthy = Test-EndpointWithRetry -Url 'http://localhost:5173' -Attempts 25 -DelaySeconds 2
  $apiHealthy = Test-EndpointWithRetry -Url 'http://localhost:4000/health' -Attempts 25 -DelaySeconds 2 -ExpectJsonStatusOk
  $mlHealthy = Test-EndpointWithRetry -Url 'http://localhost:8000/health' -Attempts 25 -DelaySeconds 2 -ExpectJsonStatusOk

  return @{
    web = $webHealthy
    api = $apiHealthy
    ml = $mlHealthy
  }
}

Stop-ServicePorts

$apiLogOut = Join-Path $logsDir 'api.out.log'
$apiLogErr = Join-Path $logsDir 'api.err.log'
$webLogOut = Join-Path $logsDir 'web.out.log'
$webLogErr = Join-Path $logsDir 'web.err.log'
$mlLogOut = Join-Path $logsDir 'ml.out.log'
$mlLogErr = Join-Path $logsDir 'ml.err.log'

$processes = Start-StackProcesses -NpmPath $npmCmd -PythonPath $pythonExe -RootPath $projectRoot -ApiOut $apiLogOut -ApiErr $apiLogErr -WebOut $webLogOut -WebErr $webLogErr -MlOut $mlLogOut -MlErr $mlLogErr
$status = Test-StackHealth

if (-not ($status.web -and $status.api -and $status.ml)) {
  Write-Host 'Initial startup failed. Retrying once after cleanup...'
  Stop-ServicePorts
  $processes = Start-StackProcesses -NpmPath $npmCmd -PythonPath $pythonExe -RootPath $projectRoot -ApiOut $apiLogOut -ApiErr $apiLogErr -WebOut $webLogOut -WebErr $webLogErr -MlOut $mlLogOut -MlErr $mlLogErr
  $status = Test-StackHealth
}

$webUp = [bool]$status.web
$apiUp = [bool]$status.api
$mlUp = [bool]$status.ml

$pids = @{
  api = $processes.api.Id
  web = $processes.web.Id
  ml = $processes.ml.Id
  startedAt = (Get-Date).ToString('s')
}
$pids | ConvertTo-Json | Set-Content -Path $pidsFile -Encoding UTF8

Write-Host "Web  (5173): $webUp"
Write-Host "API  (4000): $apiUp"
Write-Host "ML   (8000): $mlUp"
Write-Host 'Open: http://localhost:5173'
Write-Host "Logs: $logsDir"

if ($webUp) {
  Write-Host 'Browser auto-open is disabled. Open http://localhost:5173 in Chrome manually when you want to use it.'
}

if (-not ($webUp -and $apiUp -and $mlUp)) {
  Write-Host 'One or more services did not start. Check log files in .runtime/logs.'
}
