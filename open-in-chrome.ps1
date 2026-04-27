param()

$ErrorActionPreference = 'Stop'

$projectRoot = 'D:\final year1'
$chromeCandidates = @(
  'C:\Program Files\Google\Chrome\Application\chrome.exe',
  'C:\Program Files (x86)\Google\Chrome\Application\chrome.exe',
  (Join-Path $env:LOCALAPPDATA 'Google\Chrome\Application\chrome.exe')
)

$chromePath = $chromeCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $chromePath) {
  throw 'Chrome was not found on this PC.'
}

function Test-WebReady {
  try {
    $response = Invoke-WebRequest -UseBasicParsing -Uri 'http://localhost:5173' -TimeoutSec 3
    return $response.StatusCode -ge 200 -and $response.StatusCode -lt 500
  } catch {
    return $false
  }
}

if (-not (Test-WebReady)) {
  Start-Process -FilePath 'C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe' -ArgumentList '-ExecutionPolicy','Bypass','-WindowStyle','Hidden','-File',(Join-Path $projectRoot 'start-local.ps1') | Out-Null
  for ($i = 0; $i -lt 45; $i++) {
    Start-Sleep -Seconds 2
    if (Test-WebReady) { break }
  }
}

if (-not (Test-WebReady)) {
  throw 'Localhost is still not ready. Check .runtime\logs for details.'
}

Start-Process -FilePath $chromePath -ArgumentList 'http://localhost:5173'