@echo off
setlocal
title ORBIT - First-Time Setup
set "ORBIT_ROOT=%~dp0"
pushd "%ORBIT_ROOT%" >nul 2>nul
if %errorlevel% neq 0 (
    echo   [ERROR] Could not switch to ORBIT project directory: %ORBIT_ROOT%
    pause
    exit /b 1
)

powershell -NoProfile -ExecutionPolicy Bypass -File "%ORBIT_ROOT%scripts\setup.ps1" %*
set "SETUP_EXIT=%errorlevel%"
popd >nul 2>nul

if %SETUP_EXIT% neq 0 (
    echo.
    echo   [ERROR] Setup did not finish cleanly (exit code %SETUP_EXIT%^).
    pause
)
exit /b %SETUP_EXIT%
