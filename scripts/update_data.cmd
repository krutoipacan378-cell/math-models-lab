@echo off
rem Update market data for the site (run daily by a Windows task or by double-click)
cd /d "%~dp0.."
set MML_PYTHON=C:\Users\arbit\AppData\Local\Python\bin\python.exe
"C:\Program Files\nodejs\node.exe" scripts\update_data.mjs
