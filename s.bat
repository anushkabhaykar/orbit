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

REM 1. Ensure Node.js is available
where node >nul 2>nul
if %errorlevel% neq 0 (
    echo   [ERROR] Node.js is not installed or not in PATH.
    echo   Download Node.js v20+ from https://nodejs.org/
    echo.
    pause
    exit /b 1
)

REM 2. Ensure psql is discoverable for this session (D:\postgre\bin fallback)
where psql >nul 2>nul
if %errorlevel% neq 0 (
    if exist "D:\postgre\bin\psql.exe" (
        set "PATH=%PATH%;D:\postgre\bin"
    )
)

REM 3. Check PostgreSQL readiness (if pg_isready is available)
where pg_isready >nul 2>nul
if %errorlevel% equ 0 (
    pg_isready -h 127.0.0.1 -p 5432 >nul 2>nul
    if %errorlevel% neq 0 (
        echo   [ERROR] PostgreSQL is not accepting connections on 127.0.0.1:5432.
        echo   Start the Windows service ^(e.g. postgresql-x64-19^) and re-run ./s.bat.
        echo.
        pause
        exit /b 1
    )
    echo   [OK] PostgreSQL is running on 127.0.0.1:5432
)

REM 4. Install Node.js dependencies (first run)
if not exist "node_modules\" (
    echo   [1/4] Installing Node.js dependencies ^(first run^)...
    call npm install
    if %errorlevel% neq 0 (
        echo.
        echo   [ERROR] npm install failed. Check your connection and try again.
        pause
        exit /b 1
    )
)

REM 5. Set up Python virtual environment & packages (first run)
if not exist "python_service\.venv\Scripts\python.exe" (
    echo   [2/4] Creating Python virtual environment ^(first run^)...
    where python >nul 2>nul
    if %errorlevel% neq 0 (
        echo   [ERROR] Python 3.12+ is not installed or not in PATH.
        pause
        exit /b 1
    )
    python -m venv python_service\.venv
    if %errorlevel% neq 0 (
        echo   [ERROR] Could not create python_service\.venv
        pause
        exit /b 1
    )
    echo   [2/4] Installing Python FastAPI dependencies...
    python_service\.venv\Scripts\python.exe -m pip install -r python_service\requirements.txt
    if %errorlevel% neq 0 (
        echo   [ERROR] Failed to install Python dependencies.
        pause
        exit /b 1
    )
)

REM 6. Ensure .env exists with a generated INTERNAL_API_KEY
if not exist ".env" (
    echo   [3/4] Generating .env with a random 256-bit INTERNAL_API_KEY...
    call npm run env:init
    if %errorlevel% neq 0 (
        echo   [ERROR] Could not generate .env file.
        pause
        exit /b 1
    )
)

REM 7. Verify DATABASE_URL password placeholder has been replaced
findstr /C:"CHANGE_ME_STRONG_PASSWORD" ".env" >nul 2>nul
if %errorlevel% equ 0 (
    echo.
    echo   [ACTION REQUIRED] Set your PostgreSQL password before starting:
    echo.
    echo   1. Create the least-privilege orbit_app role and orbit database:
    echo      psql -U postgres -h localhost -p 5432 -v orbit_app_password="YOUR_STRONG_PASSWORD" -f server/scripts/setup-db.sql
    echo.
    echo   2. Open .env and replace CHANGE_ME_STRONG_PASSWORD in DATABASE_URL
    echo      with that same password.
    echo.
    echo   3. Re-run ./s.bat
    echo.
    pause
    exit /b 1
)

REM 8. Run PostgreSQL schema migrations
echo   [4/4] Checking PostgreSQL migrations...
call npm run db:migrate
if %errorlevel% neq 0 (
    echo.
    echo   [ERROR] PostgreSQL migration failed.
    echo   Verify DATABASE_URL in .env matches the orbit_app role password
    echo   created by server/scripts/setup-db.sql, then re-run ./s.bat.
    echo.
    pause
    exit /b 1
)

REM 9. Launch Python FastAPI + Node.js API + Vite Frontend together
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
