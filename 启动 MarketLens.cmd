@echo off
rem Double-click to open MarketLens: starts it in the background if needed, then opens the page.
rem It keeps running after this window closes. Stop it with: powershell -File tools\autostart.ps1 stop
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\autostart.ps1" open
if errorlevel 1 pause
