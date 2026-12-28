@echo off
setlocal
cd /d "%~dp0"
title KINETIK - Local game server
where node >nul 2>nul
if errorlevel 1 (
  echo Install Node.js 22.12 or newer, then run this file again.
  pause
  exit /b 1
)
if not exist node_modules\ws\package.json (
  call npm ci
  if errorlevel 1 goto failed
)
if not exist dist\index.html (
  call npm run build
  if errorlevel 1 goto failed
)
node launch.mjs
if errorlevel 1 goto failed
exit /b 0
:failed
echo KINETIK could not start. Check the message above.
pause
exit /b 1
