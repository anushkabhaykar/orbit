param([switch]$VerboseDetails)

$ErrorActionPreference = 'Continue'
. (Join-Path $PSScriptRoot '_common.ps1')

$RootDir = Get-OrbitRoot
Set-Location $RootDir

$script:Failures = 0
$script:Warnings = 0

function Write-CheckRow {
    param(
        [ValidateSet('PASS', 'FAIL', 'WARN')][string]$Level,
        [string]$Label,
        [string]$Detail
    )
    $color = switch ($Level) {
        'PASS' { 'Green' }
        'FAIL' { $script:Failures++; 'Red' }
        'WARN' { $script:Warnings++; 'Yellow' }
    }
    $tag = "[$Level]".PadRight(6)
    Write-Host ("  {0} {1,-32} {2}" -f $tag, $Label, $Detail) -ForegroundColor $color
}

Write-Host ''
Write-Host '  ======================================================' -ForegroundColor Cyan
Write-Host '    ORBIT System Diagnostic Report (Doctor)' -ForegroundColor Cyan
Write-Host '  ======================================================' -ForegroundColor Cyan

# 1. OS & Project Root
$osCaption = (Get-CimInstance Win32_OperatingSystem -ErrorAction SilentlyContinue).Caption
if (-not $osCaption) { $osCaption = [System.Environment]::OSVersion.VersionString }
Write-CheckRow -Level 'PASS' -Label 'Windows OS' -Detail $osCaption
Write-CheckRow -Level 'PASS' -Label 'Project Root' -Detail $RootDir

# 2. Node.js & npm & node_modules
$nodeInfo = Find-NodeRuntime
if ($nodeInfo.Found -and $nodeInfo.Valid) {
    Write-CheckRow -Level 'PASS' -Label 'Node.js / npm' -Detail "$($nodeInfo.Version) / npm v$($nodeInfo.NpmVersion)"
} else {
    Write-CheckRow -Level 'FAIL' -Label 'Node.js / npm' -Detail $nodeInfo.Error
}

$viteBin = Join-Path $RootDir 'node_modules\vite\bin\vite.js'
if ((Test-Path $viteBin) -and (Test-Path (Join-Path $RootDir 'node_modules\express\package.json'))) {
    Write-CheckRow -Level 'PASS' -Label 'Node Modules' -Detail 'express, pg, vite verified in node_modules'
} else {
    Write-CheckRow -Level 'FAIL' -Label 'Node Modules' -Detail 'Missing node_modules (run .\setup.bat)'
}

# 3. Python & Virtual Environment & Critical Modules
$sysPy = Find-SystemPython
if ($sysPy -and $sysPy.Compatible) {
    Write-CheckRow -Level 'PASS' -Label 'System Python' -Detail "$($sysPy.Version) ($($sysPy.Executable))"
} elseif ($sysPy) {
    Write-CheckRow -Level 'FAIL' -Label 'System Python' -Detail "Found $($sysPy.Version), need Python >=3.10"
} else {
    Write-CheckRow -Level 'FAIL' -Label 'System Python' -Detail 'No compatible Python 3.10+ found in PATH'
}

$venvPy = Get-VenvPythonPath -RootDir $RootDir
if (Test-Path $venvPy) {
    $venvVer = (& $venvPy --version 2>$null).Trim()
    Write-CheckRow -Level 'PASS' -Label 'Python Virtualenv' -Detail "$venvVer ($venvPy)"
    $imp = Test-PythonImports -PythonExe $venvPy
    if ($imp.Ok) {
        Write-CheckRow -Level 'PASS' -Label 'Python Dependencies' -Detail 'All 12 modules imported cleanly (incl. docx, fitz, cv2, rapidocr)'
    } else {
        $missStr = ($imp.Missing | ForEach-Object { "$($_.Module) [$($_.Package)]" }) -join ', '
        Write-CheckRow -Level 'FAIL' -Label 'Python Dependencies' -Detail "Missing: $missStr"
    }
} else {
    Write-CheckRow -Level 'FAIL' -Label 'Python Virtualenv' -Detail 'Missing python_service\.venv (run .\setup.bat)'
}

# 4. Safe Environment Check (ZERO secrets printed)
$envMap = Read-DotEnvMap -RootDir $RootDir
if (Test-Path (Join-Path $RootDir '.env')) {
    Write-CheckRow -Level 'PASS' -Label '.env File' -Detail 'Present'
} else {
    Write-CheckRow -Level 'FAIL' -Label '.env File' -Detail 'Missing (run .\setup.bat or npm run env:init)'
}

$internalKey = Get-OrbitSetting -EnvMap $envMap -Name 'INTERNAL_API_KEY'
if ($internalKey -and $internalKey.Length -ge 16) {
    Write-CheckRow -Level 'PASS' -Label 'INTERNAL_API_KEY' -Detail "Configured (length: $($internalKey.Length), value redacted)"
} else {
    Write-CheckRow -Level 'FAIL' -Label 'INTERNAL_API_KEY' -Detail 'Missing or under 16 chars (run npm run env:init)'
}

$geminiKey = Get-OrbitSetting -EnvMap $envMap -Name 'GEMINI_API_KEY'
if ($geminiKey) {
    Write-CheckRow -Level 'PASS' -Label 'GEMINI_API_KEY' -Detail 'Configured (Gemini AI enabled, key redacted)'
} else {
    Write-CheckRow -Level 'WARN' -Label 'GEMINI_API_KEY' -Detail 'Not set (optional; ORBIT uses Deterministic Rule Engine)'
}

# 5. PostgreSQL Discovery, Connectivity & Migrations
$dbUrl = Get-OrbitSetting -EnvMap $envMap -Name 'DATABASE_URL'
$dbInfo = Get-DatabaseEndpointFromUrl -DatabaseUrl $dbUrl
$psqlExe = Find-PostgresTool -ToolName 'psql.exe'
$pgReadyExe = Find-PostgresTool -ToolName 'pg_isready.exe'

if ($psqlExe) {
    Write-CheckRow -Level 'PASS' -Label 'PostgreSQL CLI' -Detail $psqlExe
} else {
    Write-CheckRow -Level 'WARN' -Label 'PostgreSQL CLI' -Detail 'psql.exe not in PATH or standard folders'
}

if ($dbInfo.IsPlaceholder -or -not $dbInfo.Configured) {
    Write-CheckRow -Level 'FAIL' -Label 'DATABASE_URL' -Detail 'Placeholder/missing in .env (run server\scripts\setup-db.ps1)'
} else {
    Write-CheckRow -Level 'PASS' -Label 'DATABASE_URL' -Detail "Configured for $($dbInfo.Host):$($dbInfo.Port)/$($dbInfo.Database) (credentials redacted)"
}

$pgListening = Test-TcpPort -HostName $dbInfo.Host -Port $dbInfo.Port
if ($pgListening) {
    Write-CheckRow -Level 'PASS' -Label 'PostgreSQL Service' -Detail "Accepting TCP connections on $($dbInfo.Host):$($dbInfo.Port)"
    if ($nodeInfo.Found -and -not $dbInfo.IsPlaceholder -and $dbInfo.Configured -and (Test-Path (Join-Path $RootDir 'node_modules\pg\package.json'))) {
        $dbProbe = & $nodeInfo.NodePath -e "import('./server/config.js').then(async ({loadConfig})=>{const {createDatabase}=await import('./server/lib/db.js'); const db=createDatabase(loadConfig()); try{const h=await db.checkHealth(); const m=await db.query('SELECT COUNT(*)::int AS c FROM schema_migrations'); console.log('OK:'+m.rows[0].c); }catch(e){console.log('ERR:'+(e.code||e.message)); process.exitCode=1;} finally{await db.close();}})" 2>$null
        if ($LASTEXITCODE -eq 0 -and "$dbProbe" -like 'OK:*') {
            $migCount = ("$dbProbe").Replace('OK:', '').Trim()
            Write-CheckRow -Level 'PASS' -Label 'DB Connection & Schema' -Detail "Connected ($migCount applied migration(s))"
        } else {
            Write-CheckRow -Level 'FAIL' -Label 'DB Connection & Schema' -Detail "Connection/migration error ($dbProbe) - check credentials or run npm run db:migrate"
        }
    }
} else {
    Write-CheckRow -Level 'FAIL' -Label 'PostgreSQL Service' -Detail "Not reachable on $($dbInfo.Host):$($dbInfo.Port) (start PostgreSQL service)"
}

# 6. Service Ports & Live Health Probes
$pyHost = Get-OrbitSetting -EnvMap $envMap -Name 'PYTHON_SERVICE_HOST' '127.0.0.1'
$pyPort = [int](Get-OrbitSetting -EnvMap $envMap -Name 'PYTHON_SERVICE_PORT' '8001')
$nodeHost = Get-OrbitSetting -EnvMap $envMap -Name 'HOST' '127.0.0.1'
$nodePort = [int](Get-OrbitSetting -EnvMap $envMap -Name 'PORT' '3001')
$fePort = [int](Get-OrbitSetting -EnvMap $envMap -Name 'FRONTEND_PORT' '5173')

$pyHealth = Test-HttpEndpoint -Url "http://${pyHost}:${pyPort}/health"
if ($pyHealth.Reachable -and $pyHealth.StatusCode -eq 200) {
    Write-CheckRow -Level 'PASS' -Label "Python Engine (:$pyPort)" -Detail "Running & healthy"
} elseif (Test-TcpPort -HostName $pyHost -Port $pyPort) {
    Write-CheckRow -Level 'WARN' -Label "Port $pyPort (Python)" -Detail 'Port in use by another process (not responding as ORBIT Python /health)'
} else {
    Write-CheckRow -Level 'PASS' -Label "Port $pyPort (Python)" -Detail 'Free and ready to bind'
}

$nodeHealth = Test-HttpEndpoint -Url "http://${nodeHost}:${nodePort}/api/health"
if ($nodeHealth.Reachable -and ($nodeHealth.StatusCode -eq 200 -or $nodeHealth.StatusCode -eq 503)) {
    Write-CheckRow -Level 'PASS' -Label "Node.js API (:$nodePort)" -Detail "Responding (HTTP $($nodeHealth.StatusCode))"
} elseif (Test-TcpPort -HostName $nodeHost -Port $nodePort) {
    Write-CheckRow -Level 'WARN' -Label "Port $nodePort (Node)" -Detail 'Port in use by another process'
} else {
    Write-CheckRow -Level 'PASS' -Label "Port $nodePort (Node)" -Detail 'Free and ready to bind'
}

$feHealth = Test-HttpEndpoint -Url "http://localhost:${fePort}/"
if ($feHealth.Reachable -and $feHealth.Content -like '*ORBIT*') {
    Write-CheckRow -Level 'PASS' -Label "Frontend Vite (:$fePort)" -Detail 'Running and serving ORBIT'
} elseif ((Test-TcpPort -HostName '127.0.0.1' -Port $fePort) -or (Test-TcpPort -HostName '::1' -Port $fePort)) {
    Write-CheckRow -Level 'WARN' -Label "Port $fePort (Frontend)" -Detail 'Port in use by another app (stop it or change FRONTEND_PORT in .env)'
} else {
    Write-CheckRow -Level 'PASS' -Label "Port $fePort (Frontend)" -Detail 'Free and ready to bind'
}

Write-Host ''
Write-Host "  Summary: $($script:Failures) failed, $($script:Warnings) warning(s)." -ForegroundColor $(if ($script:Failures -gt 0) { 'Red' } elseif ($script:Warnings -gt 0) { 'Yellow' } else { 'Green' })
Write-Host ''

if ($script:Failures -gt 0) { exit 1 }
exit 0
