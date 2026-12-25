@echo off
rem Double-click to start the WhatsApp server. It starts again by itself after a problem. Close the window to stop it.
title Vertex Estate WhatsApp server - keep this window open
cd /d "%~dp0"
:again
call npm run whatsapp
echo Stopped. It starts again in 15 seconds. Close this window to stop it.
timeout /t 15 /nobreak >nul
goto again
