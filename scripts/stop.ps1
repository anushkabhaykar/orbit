$ErrorActionPreference = 'Continue'
. (Join-Path $PSScriptRoot '_common.ps1')

$RootDir = Get-OrbitRoot
Set-Location $RootDir

$envMap = Read-DotEnvMap -RootDir $RootDir
$pidsFile = Join-Path $RootDir '.orbit\pids.json'
$stoppedAny = $false

Write-Host ''
Write-Host '  Stopping ORBIT services safely...' -ForegroundColor Cyan

if (Test-Path $pidsFile) {
    try {
        $data = Get-Content $pidsFile -Raw -Encoding UTF8 | ConvertFrom-Json
        foreach ($procId in @($data.pids)) {
            $proc = Get-Process -Id $procId -ErrorAction SilentlyContinue
            if ($proc) {
                & taskkill /PID $procId /T /F 2>$null | Out-Null
                Write-Host "  [STOP] Stopped tracked ORBIT process PID $procId ($($proc.ProcessName))." -ForegroundColor Green
                $stoppedAny = $true
            }
        }
    } catch {
        # Ignore malformed pid file
    }
    Remove-Item $pidsFile -Force -ErrorAction SilentlyContinue
}

# Safely inspect configured ORBIT ports and stop only verified ORBIT node/python child processes
$ports = @(
    [int](Get-OrbitSetting -EnvMap $envMap -Name 'PYTHON_SERVICE_PORT' '8001'),
    [int](Get-OrbitSetting -EnvMap $envMap -Name 'PORT' '3001'),
    [int](Get-OrbitSetting -EnvMap $envMap -Name 'FRONTEND_PORT' '5173')
)

foreach ($port in $ports) {
    $conns = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
    foreach ($c in $conns) {
        $pidVal = [int]$c.OwningProcess
        if ($pidVal -le 0) { continue }
        $cim = Get-CimInstance Win32_Process -Filter "ProcessId = $pidVal" -ErrorAction SilentlyContinue
        $cmdLine = [string]$cim.CommandLine
        if ($cmdLine -and (
            $cmdLine -like '*uvicorn*app.main:app*' -or
            $cmdLine -like '*server/index.js*' -or
            $cmdLine -like '*server\index.js*' -or
            ($cmdLine -like '*vite*' -and $cmdLine -like "*$RootDir*")
        )) {
            & taskkill /PID $pidVal /T /F 2>$null | Out-Null
            Write-Host "  [STOP] Stopped ORBIT listener on port $port (PID $pidVal)." -ForegroundColor Green
            $stoppedAny = $true
        }
    }
}

if (-not $stoppedAny) {
    Write-Host '  [INFO] No running ORBIT services were found.' -ForegroundColor DarkGray
}
Write-Host ''
