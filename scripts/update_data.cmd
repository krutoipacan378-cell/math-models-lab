@echo off
rem Update market data for the site (run daily by a Windows task or by double-click)
title Math Models Lab - data update, please do not close (about 4 min)
echo Updating market data. The window closes by itself in about 4 minutes.
cd /d "%~dp0.."
set MML_PYTHON=C:\Users\arbit\AppData\Local\Python\bin\python.exe
"C:\Program Files\nodejs\node.exe" scripts\update_data.mjs
