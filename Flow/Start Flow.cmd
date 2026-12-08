@echo off
rem Starts Flow Pin (the floating bubble) and opens Flow. Running it again just brings Flow to the front.
start "" powershell.exe -NoProfile -STA -ExecutionPolicy Bypass -WindowStyle Hidden -File "%~dp0Flow Pin.ps1" %*
