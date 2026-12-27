param(
    [switch]$NoBrowser,
    [switch]$SkipSetup
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot '_common.ps1')

$RootDir = Get-OrbitRoot
Set-Location $RootDir

if (-not $SkipSetup) {
    & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'setup.ps1') -NonInteractive
    if ($LASTEXITCODE -ne 0) {
        exit $LASTEXITCODE
    }
}

$envMap = Read-DotEnvMap -RootDir $RootDir
$nodeInfo = Find-NodeRuntime
$venvPy = Get-VenvPythonPath -RootDir $RootDir
$pyHost = Get-OrbitSetting -EnvMap $envMap -Name 'PYTHON_SERVICE_HOST' '127.0.0.1'
$pyPort = [int](Get-OrbitSetting -EnvMap $envMap -Name 'PYTHON_SERVICE_PORT' '8001')
$nodeHost = Get-OrbitSetting -EnvMap $envMap -Name 'HOST' '127.0.0.1'
$nodePort = [int](Get-OrbitSetting -EnvMap $envMap -Name 'PORT' '3001')
$fePort = [int](Get-OrbitSetting -EnvMap $envMap -Name 'FRONTEND_PORT' '5173')
$viteBin = Join-Path $RootDir 'node_modules\vite\bin\vite.js'

# Port conflict detection before starting anything
foreach ($chk in @(
    @{ Name = 'Python FastAPI'; Host = $pyHost; Port = $pyPort },
    @{ Name = 'Node.js API'; Host = $nodeHost; Port = $nodePort },
    @{ Name = 'Frontend Vite'; Host = '127.0.0.1'; Port = $fePort }
)) {
    if (Test-TcpPort -HostName $chk.Host -Port $chk.Port) {
        Write-Host "  [ERROR] $($chk.Name) port $($chk.Port) is already in use." -ForegroundColor Red
        Write-Host '  Run .\scripts\stop.ps1 if an earlier ORBIT instance is still running.' -ForegroundColor Yellow
        exit 1
    }
}

$orbitMetaDir = Join-Path $RootDir '.orbit'
if (-not (Test-Path $orbitMetaDir)) { New-Item -ItemType Directory -Path $orbitMetaDir -Force | Out-Null }
$pidsFile = Join-Path $orbitMetaDir 'pids.json'

$startedProcs = @()
function Stop-LaunchedChildren {
    foreach ($p in $startedProcs) {
        try {
            if ($p -and -not $p.HasExited) {
                & taskkill /PID $p.Id /T /F 2>$null | Out-Null
            }
        } catch {
            # Ignore cleanup error
        }
    }
    Remove-Item $pidsFile -Force -ErrorAction SilentlyContinue
}

try {
    Write-Host ''
    Write-Host "  [START] Starting Python FastAPI on http://${pyHost}:${pyPort}..." -ForegroundColor Cyan
    $pyProc = Start-Process -FilePath $venvPy -ArgumentList @('-m', 'uvicorn', 'app.main:app', '--app-dir', 'python_service', '--host', $pyHost, '--port', "$pyPort") -WorkingDirectory $RootDir -PassThru -WindowStyle Hidden
    $startedProcs += $pyProc

    $pyReady = $false
    for ($i = 0; $i -lt 45; $i++) {
        if ($pyProc.HasExited) {
            throw "Python FastAPI exited unexpectedly with code $($pyProc.ExitCode)."
        }
        $res = Test-HttpEndpoint -Url "http://${pyHost}:${pyPort}/health"
        if ($res.Reachable -and $res.StatusCode -eq 200) { $pyReady = $true; break }
        Start-Sleep -Milliseconds 500
    }
    if (-not $pyReady) { throw 'Python FastAPI health check timed out.' }
    Write-Host '  [READY] Python FastAPI is healthy.' -ForegroundColor Green

    Write-Host "  [START] Starting Node.js Express API on http://${nodeHost}:${nodePort}..." -ForegroundColor Cyan
    $nodeProc = Start-Process -FilePath $nodeInfo.NodePath -ArgumentList @('server/index.js') -WorkingDirectory $RootDir -PassThru -WindowStyle Hidden
    $startedProcs += $nodeProc

    $nodeReady = $false
    for ($i = 0; $i -lt 35; $i++) {
        if ($nodeProc.HasExited) {
            throw "Node.js API exited unexpectedly with code $($nodeProc.ExitCode). Run .\scripts\check.ps1 to inspect database/env errors."
        }
        $res = Test-HttpEndpoint -Url "http://${nodeHost}:${nodePort}/api/health"
        if ($res.Reachable -and ($res.StatusCode -eq 200 -or $res.StatusCode -eq 503)) { $nodeReady = $true; break }
        Start-Sleep -Milliseconds 500
    }
    if (-not $nodeReady) { throw 'Node.js API health check timed out.' }
    Write-Host '  [READY] Node.js Express API is healthy.' -ForegroundColor Green

    Write-Host "  [START] Starting Vite Frontend on http://localhost:${fePort}..." -ForegroundColor Cyan
    $viteProc = Start-Process -FilePath $nodeInfo.NodePath -ArgumentList @($viteBin, '--port', "$fePort", '--strictPort') -WorkingDirectory $RootDir -PassThru -WindowStyle Hidden
    $startedProcs += $viteProc

    $feUrl = "http://localhost:${fePort}/"
    $viteReady = $false
    for ($i = 0; $i -lt 35; $i++) {
        if ($viteProc.HasExited) {
            throw "Vite frontend exited unexpectedly with code $($viteProc.ExitCode)."
        }
        $res = Test-HttpEndpoint -Url $feUrl
        if ($res.Reachable -and $res.StatusCode -eq 200 -and $res.Content -like '*ORBIT*') {
            $viteReady = $true
            break
        }
        Start-Sleep -Milliseconds 500
    }
    if (-not $viteReady) { throw 'Vite frontend failed ORBIT verification check.' }
    Write-Host "  [READY] ORBIT UI is live at $feUrl" -ForegroundColor Green

    @{
        rootDir   = $RootDir
        startedAt = (Get-Date).ToString('o')
        pids      = @($pyProc.Id, $nodeProc.Id, $viteProc.Id)
        ports     = @($pyPort, $nodePort, $fePort)
    } | ConvertTo-Json | Set-Content -Path $pidsFile -Encoding UTF8

    if (-not $NoBrowser) {
        $chromeCandidates = @(
            (Join-Path $env:ProgramFiles 'Google\Chrome\Application\chrome.exe'),
            (Join-Path ${env:ProgramFiles(x86)} 'Google\Chrome\Application\chrome.exe'),
            (Join-Path $env:LocalAppData 'Google\Chrome\Application\chrome.exe')
        )
        $chromeExe = $chromeCandidates | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
        if ($chromeExe) {
            Start-Process -FilePath $chromeExe -ArgumentList @($feUrl) | Out-Null
        } else {
            Start-Process $feUrl | Out-Null
        }
    }

    Write-Host ''
    Write-Host '  ======================================================' -ForegroundColor Green
    Write-Host "    ORBIT Running: $feUrl" -ForegroundColor Green
    Write-Host '    Keep this window open (Ctrl+C to stop) or run .\scripts\stop.ps1.' -ForegroundColor Green
    Write-Host '  ======================================================' -ForegroundColor Green

    while (-not $pyProc.HasExited -and -not $nodeProc.HasExited -and -not $viteProc.HasExited) {
        Start-Sleep -Seconds 1
    }
    throw 'One of the ORBIT services stopped unexpectedly.'
} catch {
    Write-Host "`n  [ERROR] $($_.Exception.Message)" -ForegroundColor Red
    exit 1
} finally {
    Stop-LaunchedChildren
}
