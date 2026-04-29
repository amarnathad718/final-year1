param()

$ErrorActionPreference = 'Stop'

$projectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $projectRoot

function Get-ChromePath {
  $chromeCandidates = @(
    'C:\Program Files\Google\Chrome\Application\chrome.exe',
    'C:\Program Files (x86)\Google\Chrome\Application\chrome.exe',
    (Join-Path $env:LOCALAPPDATA 'Google\Chrome\Application\chrome.exe')
  )

  return $chromeCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1
}

function Test-LocalPortReady {
  param(
    [Parameter(Mandatory = $true)]
    [int]$Port,
    [int]$Attempts = 30,
    [int]$DelaySeconds = 2
  )

  for ($i = 1; $i -le $Attempts; $i++) {
    try {
      $resp = Invoke-WebRequest -Uri "http://localhost:$Port" -UseBasicParsing -TimeoutSec 4
      if ($resp.StatusCode -ge 200 -and $resp.StatusCode -lt 500) {
        return $true
      }
    } catch {
      # keep waiting until the web server is actually available
    }

    Start-Sleep -Seconds $DelaySeconds
  }

  return $false
}

Write-Host 'Starting local services...'
& "$projectRoot\start-local.ps1" | Out-Host

if (-not (Test-LocalPortReady -Port 5173)) {
  throw 'Web app did not become ready on port 5173.'
}

$chrome = Get-ChromePath
if ($chrome) {
  Start-Process -FilePath $chrome -ArgumentList 'http://localhost:5173'
  Write-Host 'Chrome opened to http://localhost:5173'
} else {
  Write-Host 'Chrome was not found. Open http://localhost:5173 manually.'
}
