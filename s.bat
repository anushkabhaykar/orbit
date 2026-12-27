@echo off
setlocal
title ORBIT - Full Stack Launcher
set "ORBIT_ROOT=%~dp0"
pushd "%ORBIT_ROOT%" >nul 2>nul
if %errorlevel% neq 0 (
    echo   [ERROR] Could not switch to ORBIT project directory: %ORBIT_ROOT%
    pause
    exit /b 1
)

echo.
echo       =============================================
echo         ORBIT - Brief Clarity Engine (Full Stack)
echo       =============================================
echo.

REM 1. Ensure Node.js and npm are available
where node >nul 2>nul
if %errorlevel% neq 0 (
    echo   [ERROR] Node.js v20+ is not installed or not in PATH.
    echo   Download Node.js LTS from https://nodejs.org/ and re-run s.bat.
    echo.
    pause
    exit /b 1
)

REM 2. Ensure Node.js dependencies exist (prefer npm ci when package-lock.json is present)
if not exist "node_modules\vite\bin\vite.js" (
    echo   [1/4] Installing Node.js dependencies...
    if exist "package-lock.json" (
        call npm ci
        if %errorlevel% neq 0 call npm install
    ) else (
        call npm install
    )
    if %errorlevel% neq 0 (
        echo   [ERROR] Node.js dependency installation failed.
        pause
        exit /b 1
    )
)

REM 3. Ensure Python virtualenv exists AND all required modules (incl. python-docx, pymupdf, cv2) import cleanly
call node "%ORBIT_ROOT%server\scripts\run-python.js" verify >nul 2>nul
if %errorlevel% neq 0 (
    echo   [2/4] Setting up or repairing Python environment ^& packages...
    powershell -NoProfile -ExecutionPolicy Bypass -File "%ORBIT_ROOT%scripts\setup.ps1" -NonInteractive -SkipMigrate
    if %errorlevel% neq 0 (
        echo.
        echo   [ERROR] Python environment setup failed. Run .\doctor.bat for details.
        pause
        exit /b 1
    )
)

REM 4. Ensure .env exists safely (never overwrites existing .env)
if not exist ".env" (
    echo   [3/4] Generating .env with a random 256-bit INTERNAL_API_KEY...
    call npm run env:init
    if %errorlevel% neq 0 (
        echo   [ERROR] Could not generate .env file.
        pause
        exit /b 1
    )
)

REM 5. Verify DATABASE_URL placeholder has been replaced
findstr /C:"CHANGE_ME_STRONG_PASSWORD" ".env" >nul 2>nul
if %errorlevel% equ 0 (
    echo.
    echo   [ACTION REQUIRED] Set your PostgreSQL credentials before starting:
    echo.
    echo   1. Run the guided PostgreSQL setup helper:
    echo      powershell -NoProfile -ExecutionPolicy Bypass -File .\server\scripts\setup-db.ps1
    echo.
    echo   2. Or manually create the orbit_app role and update DATABASE_URL in .env.
    echo   3. Re-run .\s.bat
    echo.
    pause
    exit /b 1
)

REM 6. Check PostgreSQL reachability portably (without hardcoded install paths)
powershell -NoProfile -ExecutionPolicy Bypass -Command ". '%ORBIT_ROOT%scripts\_common.ps1'; $m = Read-DotEnvMap -RootDir '%ORBIT_ROOT%'; $ep = Get-DatabaseEndpointFromUrl (Get-OrbitSetting $m 'DATABASE_URL'); if (-not (Test-TcpPort -HostName $ep.Host -Port $ep.Port)) { Write-Host ('  [ERROR] PostgreSQL is not accepting connections on ' + $ep.Host + ':' + $ep.Port) -ForegroundColor Red; Write-Host '  Start your PostgreSQL Windows service (e.g. Services -> postgresql-x64-*) and re-run s.bat.' -ForegroundColor Yellow; exit 1 } else { Write-Host ('  [OK] PostgreSQL is running on ' + $ep.Host + ':' + $ep.Port) -ForegroundColor Green }"
if %errorlevel% neq 0 (
    echo.
    pause
    exit /b 1
)

REM 7. Run PostgreSQL schema migrations
echo   [4/4] Checking PostgreSQL migrations...
call npm run db:migrate
if %errorlevel% neq 0 (
    echo.
    echo   [ERROR] PostgreSQL migration failed.
    echo   Run .\doctor.bat to diagnose database credentials and connectivity.
    echo.
    pause
    exit /b 1
)

REM 8. Launch Python FastAPI + Node.js API + Vite Frontend together
echo.
node "%ORBIT_ROOT%server\scripts\dev-all.js" %*
set "ORBIT_EXIT=%errorlevel%"
popd >nul 2>nul
if %ORBIT_EXIT% neq 0 (
    echo.
    echo   [ERROR] ORBIT stopped unexpectedly.
    pause
)
exit /b %ORBIT_EXIT%
