@echo off
setlocal
cd /d "%~dp0"
title KINETIK - Gemini commentary
echo Paste a NEW Gemini API key at the hidden prompt. Close this window to end the session.
echo Opening Cricket with commentary enabled can make 1 text request and up to 10 speech requests per session.
echo Open http://127.0.0.1:4174/#cricket after the server starts.
powershell.exe -NoProfile -Command "$k=Read-Host 'Gemini key' -AsSecureString; $env:GEMINI_API_KEY=[Net.NetworkCredential]::new('', $k).Password; $env:PORT='4174'; node server.mjs"
pause
