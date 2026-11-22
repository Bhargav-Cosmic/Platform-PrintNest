@echo off
title PrintOnlineQR Desktop Print Agent
echo ========================================================
echo   PrintOnlineQR - Smart Desktop Hardware Print Agent
echo ========================================================
echo.
cd /d "%~dp0"
if not exist node_modules (
    echo Installing agent dependencies...
    call npm install
)
echo Starting Print Agent...
node agent.js
pause
