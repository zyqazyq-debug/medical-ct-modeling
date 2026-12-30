@echo off
setlocal
chcp 65001 >nul
set "PYTHONUTF8=1"
"%LOCALAPPDATA%\MedicalCT\venv310\Scripts\python.exe" "%~dp0scripts\demo.py" --open
if not defined CT_BATCH pause
