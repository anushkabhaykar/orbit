@echo off
title ORBIT - Brief Clarity Engine
cd /d "%~dp0"

if "%~1"=="--open-chrome" goto :open_chrome

echo.
echo       =============================================
echo         ORBIT - Turning Vision into Reality
echo       =============================================
echo.

where node >nul 2>nul
if %errorlevel% neq 0 (
    echo   [ERROR] Node.js is not installed or not in PATH.
    echo   Download Node.js v20+ from https://nodejs.org/
    echo.
    pause
    exit /b 1
)

if not exist "node_modules\" (
    echo   [1/2] Installing dependencies ^(first run^)...
    call npm install
    if %errorlevel% neq 0 (
        echo.
        echo   [ERROR] npm install failed. Check your connection and try again.
        pause
        exit /b 1
    )
    echo.
)

if exist ".env" (
    echo   Loaded local .env configuration.
) else (
    echo   No .env found - running with built-in Zero-Assumption Rule Engine.
    echo   ^(Copy .env.example to .env anytime to enable Gemini AI / MongoDB.^)
)

echo.
echo       Frontend : http://localhost:5173 ^(opening in Chrome^)
echo       API      : http://localhost:3001
echo       Press Ctrl+C in this window to stop both servers.
echo.

start "" /b cmd /c ""%~f0" --open-chrome"

call npm run dev
if %errorlevel% neq 0 (
    echo.
    echo   [ERROR] Server stopped unexpectedly.
    pause
)
exit /b %errorlevel%

:open_chrome
ping -n 5 127.0.0.1 >nul
if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" goto :launch_pf
if exist "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" goto :launch_pf86
if exist "%LocalAppData%\Google\Chrome\Application\chrome.exe" goto :launch_local

start "" chrome "http://localhost:5173"
if errorlevel 1 start "" "http://localhost:5173"
exit /b 0

:launch_pf
start "" "%ProgramFiles%\Google\Chrome\Application\chrome.exe" "http://localhost:5173"
exit /b 0

:launch_pf86
start "" "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" "http://localhost:5173"
exit /b 0

:launch_local
start "" "%LocalAppData%\Google\Chrome\Application\chrome.exe" "http://localhost:5173"
exit /b 0