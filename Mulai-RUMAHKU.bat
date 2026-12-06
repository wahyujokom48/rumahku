@echo off
title RUMAHKU - Rumah Dokumen & Keluarga
cd /d "%~dp0"
echo Menjalankan server lokal RUMAHKU di http://localhost:8765 ...
start "" http://localhost:8765
python server.py 8765
pause
