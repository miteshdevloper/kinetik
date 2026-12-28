@echo off
cd /d "%~dp0"
python tools\boxing_audio.py --voice
if not errorlevel 1 call npm run build
pause
