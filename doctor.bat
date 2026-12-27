@echo off
setlocal
title ORBIT - System Diagnostic Doctor
set "ORBIT_ROOT=%~dp0"
pushd "%ORBIT_ROOT%" >nul 2>nul
if %errorlevel% neq 0 (
    echo   [ERROR] Could not switch to ORBIT project directory: %ORBIT_ROOT%
    pause
    exit /b 1
)

powershell -NoProfile -ExecutionPolicy Bypass -File "%ORBIT_ROOT%scripts\check.ps1" %*
set "DOC_EXIT=%errorlevel%"
popd >nul 2>nul
exit /b %DOC_EXIT%
