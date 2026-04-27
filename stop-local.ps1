$ErrorActionPreference = 'SilentlyContinue'

$projectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $projectRoot

$runtimeDir = Join-Path $projectRoot '.runtime'
$pidsFile = Join-Path $runtimeDir 'pids.json'

if (Test-Path $pidsFile) {
  $pids = Get-Content $pidsFile | ConvertFrom-Json
  foreach ($name in 'api', 'web', 'ml') {
    $pidValue = $pids.$name
    if ($pidValue) {
      try { Stop-Process -Id $pidValue -Force } catch {}
    }
  }
  Remove-Item $pidsFile -Force
}

foreach ($port in 4000, 5173, 8000) {
  $conn = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
  if ($conn) {
    foreach ($row in $conn) {
      try { Stop-Process -Id $row.OwningProcess -Force } catch {}
    }
  }
}

Write-Host 'Stopped services on ports 4000, 5173, and 8000.'
