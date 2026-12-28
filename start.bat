@echo off
title Meeting to BRD & Prototype Bot
echo ===================================================
echo   Meeting-to-BRD & Live Prototype Bot
echo ===================================================

if not exist ".env" (
    echo Creating .env from .env.example...
    copy .env.example .env >nul
)

cd backend
if not exist "node_modules" (
    echo Installing backend dependencies...
    call npm install
)

echo.
echo Starting server at http://localhost:4000 ...
echo Press Ctrl+C to stop.
echo.
call npm start
pause
