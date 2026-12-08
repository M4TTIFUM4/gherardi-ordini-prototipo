@echo off
rem Avvia la demo Riordino magazzino in locale
cd /d "%~dp0"
start "" http://localhost:5174/
python -m http.server 5174 --bind 127.0.0.1
