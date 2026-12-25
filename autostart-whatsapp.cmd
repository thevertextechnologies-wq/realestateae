@echo off
rem Double-click once: the WhatsApp server then starts by itself, minimized, whenever you sign in to Windows.
rem To undo it, delete "Vertex Estate WhatsApp" from the folder that opens with Win+R, shell:startup
powershell -NoProfile -Command "$s = (New-Object -ComObject WScript.Shell).CreateShortcut([Environment]::GetFolderPath('Startup') + '\Vertex Estate WhatsApp.lnk'); $s.TargetPath = '%~dp0start-whatsapp.cmd'; $s.WorkingDirectory = '%~dp0'.TrimEnd('\'); $s.WindowStyle = 7; $s.Save()"
if errorlevel 1 (echo It did not work.) else (echo Done. The WhatsApp server now starts with Windows.)
pause
