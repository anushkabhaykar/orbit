param(
    [switch]$Force,
    [switch]$NonInteractive,
    [switch]$SkipMigrate
)

$ErrorActionPreference = 'Continue'
. (Join-Path $PSScriptRoot '_common.ps1')

$RootDir = Get-OrbitRoot
Set-Location $RootDir

Write-Host ''
Write-Host '  ======================================================' -ForegroundColor Cyan
Write-Host '    ORBIT - Portable First-Time Setup & Environment Sync' -ForegroundColor Cyan
Write-Host '  ======================================================' -ForegroundColor Cyan
Write-Host "  Project Root : $RootDir" -ForegroundColor DarkGray
Write-Host ''

# ------------------------------------------------------------------
# Step 1: Verify Node.js & npm
# ------------------------------------------------------------------
Write-Host '  [1/6] Checking Node.js (>=20.0.0) & npm...' -ForegroundColor Yellow
$nodeInfo = Find-NodeRuntime
if (-not $nodeInfo.Found -or -not $nodeInfo.Valid) {
    Write-Host "  [ERROR] $($nodeInfo.Error)" -ForegroundColor Red
    Write-Host '  Install Node.js LTS v20 or v22/v24 from https://nodejs.org/ and re-run.' -ForegroundColor Yellow
    exit 1
}
Write-Host "  [OK] Node.js $($nodeInfo.Version) / npm v$($nodeInfo.NpmVersion)" -ForegroundColor Green

# ------------------------------------------------------------------
# Step 2: Verify Python (prefer 3.12+, minimum 3.10+)
# ------------------------------------------------------------------
Write-Host '  [2/6] Detecting Python runtime...' -ForegroundColor Yellow
$sysPy = Find-SystemPython
if (-not $sysPy) {
    Write-Host '  [ERROR] Python 3.10+ (3.12 recommended) was not found.' -ForegroundColor Red
    Write-Host '  Install Python 3.12 from https://www.python.org/downloads/windows/' -ForegroundColor Yellow
    Write-Host '  IMPORTANT: Check "Add python.exe to PATH" during installation.' -ForegroundColor Yellow
    exit 1
}
if (-not $sysPy.Compatible) {
    Write-Host "  [ERROR] Found Python $($sysPy.Version) at $($sysPy.Executable), which is too old." -ForegroundColor Red
    Write-Host '  ORBIT requires Python 3.10+ (3.12 recommended).' -ForegroundColor Yellow
    exit 1
}
Write-Host "  [OK] Python $($sysPy.Version) ($($sysPy.Executable))" -ForegroundColor Green

# ------------------------------------------------------------------
# Step 3: Install Node.js dependencies cleanly
# ------------------------------------------------------------------
Write-Host '  [3/6] Checking Node.js dependencies...' -ForegroundColor Yellow
$orbitMetaDir = Join-Path $RootDir '.orbit'
if (-not (Test-Path $orbitMetaDir)) { New-Item -ItemType Directory -Path $orbitMetaDir -Force | Out-Null }

$viteBin = Join-Path $RootDir 'node_modules\vite\bin\vite.js'
$expressPkg = Join-Path $RootDir 'node_modules\express\package.json'
$pgPkg = Join-Path $RootDir 'node_modules\pg\package.json'
$lockPath = Join-Path $RootDir 'package-lock.json'
$nodeMarker = Join-Path $orbitMetaDir 'node-deps.sha256'
$currentLockHash = if (Test-Path $lockPath) { Get-FileSha256 $lockPath } else { Get-FileSha256 (Join-Path $RootDir 'package.json') }
$savedNodeHash = if (Test-Path $nodeMarker) { (Get-Content $nodeMarker -Raw -ErrorAction SilentlyContinue).Trim() } else { '' }

$needsNodeInstall = $Force -or -not (Test-Path $viteBin) -or -not (Test-Path $expressPkg) -or -not (Test-Path $pgPkg) -or ($savedNodeHash -ne $currentLockHash)
if ($needsNodeInstall) {
    if (Test-Path $lockPath) {
        Write-Host '        Installing exact Node packages with npm ci...' -ForegroundColor Gray
        & $nodeInfo.NpmPath ci
        if ($LASTEXITCODE -ne 0) {
            Write-Host '        npm ci reported an issue; falling back to npm install...' -ForegroundColor Yellow
            & $nodeInfo.NpmPath install
        }
    } else {
        Write-Host '        Installing Node packages with npm install...' -ForegroundColor Gray
        & $nodeInfo.NpmPath install
    }
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path $viteBin)) {
        Write-Host '  [ERROR] Node dependency installation failed.' -ForegroundColor Red
        exit 1
    }
    Set-Content -Path $nodeMarker -Value $currentLockHash -Encoding ASCII -NoNewline
    Write-Host '  [OK] Node.js dependencies installed and verified.' -ForegroundColor Green
} else {
    Write-Host '  [OK] Node.js dependencies already up to date.' -ForegroundColor Green
}

# ------------------------------------------------------------------
# Step 4: Create/repair python_service/.venv and verify ALL imports
# ------------------------------------------------------------------
Write-Host '  [4/6] Setting up Python virtual environment & packages...' -ForegroundColor Yellow
$venvDir = Join-Path $RootDir 'python_service\.venv'
$venvPython = Join-Path $venvDir 'Scripts\python.exe'
$reqFile = Join-Path $RootDir 'python_service\requirements.txt'
$pyMarker = Join-Path $venvDir '.orbit-reqs.sha256'

if (-not (Test-Path $venvPython)) {
    Write-Host "        Creating virtual environment at python_service\.venv..." -ForegroundColor Gray
    & $sysPy.Executable -m venv $venvDir
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path $venvPython)) {
        Write-Host '  [ERROR] Failed to create python_service\.venv.' -ForegroundColor Red
        exit 1
    }
}

$reqHash = Get-FileSha256 $reqFile
$savedPyHash = if (Test-Path $pyMarker) { (Get-Content $pyMarker -Raw -ErrorAction SilentlyContinue).Trim() } else { '' }
$importCheck = Test-PythonImports -PythonExe $venvPython

if ($Force -or -not $importCheck.Ok -or ($savedPyHash -ne $reqHash)) {
    if (-not $importCheck.Ok) {
        $missingNames = ($importCheck.Missing | ForEach-Object { "$($_.Module) ($($_.Package))" }) -join ', '
        Write-Host "        Repairing missing Python packages: $missingNames" -ForegroundColor Gray
    } else {
        Write-Host '        Synchronizing python_service\requirements.txt...' -ForegroundColor Gray
    }

    & $venvPython -m pip install --upgrade pip --quiet
    & $venvPython -m pip install -r $reqFile
    if ($LASTEXITCODE -ne 0) {
        Write-Host ''
        Write-Host '  [ERROR] pip install failed while installing python_service\requirements.txt.' -ForegroundColor Red
        Write-Host "  Verify internet access and run: $venvPython -m pip install -r python_service\requirements.txt" -ForegroundColor Yellow
        exit 1
    }

    $recheck = Test-PythonImports -PythonExe $venvPython
    if (-not $recheck.Ok) {
        Write-Host ''
        Write-Host '  [ERROR] Critical Python packages still failed to import after installation:' -ForegroundColor Red
        foreach ($item in $recheck.Missing) {
            Write-Host "    - import $($item.Module)  (package: $($item.Package))" -ForegroundColor Red
        }
        Write-Host "  Try running: $venvPython -m pip install --force-reinstall $($recheck.Missing[0].Package)" -ForegroundColor Yellow
        exit 1
    }
    Set-Content -Path $pyMarker -Value $reqHash -Encoding ASCII -NoNewline
    Write-Host '  [OK] Python virtual environment ready & all 8 critical imports verified.' -ForegroundColor Green
} else {
    Write-Host '  [OK] Python virtual environment & all 8 critical imports already verified.' -ForegroundColor Green
}

# ------------------------------------------------------------------
# Step 5: Safe .env initialization (NEVER overwrite existing .env)
# ------------------------------------------------------------------
Write-Host '  [5/6] Checking .env configuration...' -ForegroundColor Yellow
$envPath = Join-Path $RootDir '.env'
if (-not (Test-Path $envPath)) {
    & $nodeInfo.NpmPath run env:init
    if ($LASTEXITCODE -ne 0) {
        Write-Host '  [ERROR] Could not initialize .env from .env.example.' -ForegroundColor Red
        exit 1
    }
    Write-Host '  [OK] Created .env with unique 256-bit INTERNAL_API_KEY.' -ForegroundColor Green
} else {
    Write-Host '  [OK] Existing .env preserved untouched (no secrets overwritten).' -ForegroundColor Green
}

$envMap = Read-DotEnvMap -RootDir $RootDir
$internalKey = Get-OrbitSetting -EnvMap $envMap -Name 'INTERNAL_API_KEY'
if (-not $internalKey -or $internalKey.Length -lt 16) {
    $bytes = New-Object byte[] 32
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    $rng.GetBytes($bytes)
    $rng.Dispose()
    $newKey = -join ($bytes | ForEach-Object { '{0:x2}' -f $_ })
    $lines = Get-Content -Path $envPath -Encoding UTF8
    $replaced = $false
    $out = foreach ($ln in $lines) {
        if ($ln -match '^INTERNAL_API_KEY=') { $replaced = $true; "INTERNAL_API_KEY=$newKey" } else { $ln }
    }
    if (-not $replaced) { $out = @($out) + "INTERNAL_API_KEY=$newKey" }
    [System.IO.File]::WriteAllLines($envPath, [string[]]$out, (New-Object System.Text.UTF8Encoding($false)))
    $envMap['INTERNAL_API_KEY'] = $newKey
    Write-Host '  [OK] Generated missing INTERNAL_API_KEY inside .env.' -ForegroundColor Green
}

$geminiKey = Get-OrbitSetting -EnvMap $envMap -Name 'GEMINI_API_KEY'
if (-not $geminiKey) {
    Write-Host '  [INFO] GEMINI_API_KEY is optional and currently blank; ORBIT will run in Deterministic Rule Engine mode.' -ForegroundColor DarkGray
} else {
    Write-Host '  [OK] Optional GEMINI_API_KEY detected (value hidden).' -ForegroundColor Green
}

# ------------------------------------------------------------------
# Step 6: PostgreSQL discovery & migrations
# ------------------------------------------------------------------
Write-Host '  [6/6] Checking PostgreSQL & schema migrations...' -ForegroundColor Yellow
$dbUrl = Get-OrbitSetting -EnvMap $envMap -Name 'DATABASE_URL'
$dbInfo = Get-DatabaseEndpointFromUrl -DatabaseUrl $dbUrl
$psqlExe = Find-PostgresTool -ToolName 'psql.exe'
$pgRunning = Test-TcpPort -HostName $dbInfo.Host -Port $dbInfo.Port

if (-not $psqlExe -and -not $pgRunning) {
    Write-Host "  [WARN] PostgreSQL tools were not detected and $($dbInfo.Host):$($dbInfo.Port) is unreachable." -ForegroundColor Yellow
    Write-Host '         Install PostgreSQL 13+ (https://www.postgresql.org/download/windows/) or use Docker Compose.' -ForegroundColor Yellow
} elseif (-not $pgRunning) {
    Write-Host "  [WARN] PostgreSQL appears installed ($psqlExe) but is not accepting connections on $($dbInfo.Host):$($dbInfo.Port)." -ForegroundColor Yellow
    Write-Host '         Start the PostgreSQL Windows service (services.msc -> postgresql-x64-*), then re-run setup or .\s.bat.' -ForegroundColor Yellow
} else {
    Write-Host "  [OK] PostgreSQL is reachable at $($dbInfo.Host):$($dbInfo.Port)" -ForegroundColor Green
}

if ($dbInfo.IsPlaceholder -or -not $dbInfo.Configured) {
    Write-Host ''
    Write-Host '  [ACTION REQUIRED] DATABASE_URL in .env needs your local PostgreSQL credentials.' -ForegroundColor Yellow
    Write-Host '  Option A (Guided PowerShell helper):' -ForegroundColor White
    Write-Host '    powershell -NoProfile -ExecutionPolicy Bypass -File .\server\scripts\setup-db.ps1' -ForegroundColor Cyan
    Write-Host '  Option B (Manual psql):' -ForegroundColor White
    Write-Host '    psql -U postgres -h 127.0.0.1 -p 5432 -v orbit_app_password="YOUR_PASSWORD" -f server/scripts/setup-db.sql' -ForegroundColor Cyan
    Write-Host '    Then set DATABASE_URL in .env and run: npm run db:migrate' -ForegroundColor DarkGray
} elseif (-not $SkipMigrate -and $pgRunning) {
    & $nodeInfo.NpmPath run db:migrate
    if ($LASTEXITCODE -ne 0) {
        Write-Host '  [WARN] Database migration could not connect with current DATABASE_URL.' -ForegroundColor Yellow
        Write-Host '         Verify DATABASE_URL in .env or run .\server\scripts\setup-db.ps1.' -ForegroundColor Yellow
    } else {
        Write-Host '  [OK] PostgreSQL schema migrations are up to date.' -ForegroundColor Green
    }
}

Write-Host ''
Write-Host '  ======================================================' -ForegroundColor Green
Write-Host '    ORBIT Setup Complete!' -ForegroundColor Green
Write-Host '    Run .\doctor.bat (or .\scripts\check.ps1) to verify.' -ForegroundColor Green
Write-Host '    Run .\s.bat (or .\scripts\start.ps1) to start ORBIT.' -ForegroundColor Green
Write-Host '  ======================================================' -ForegroundColor Green
Write-Host ''
exit 0
