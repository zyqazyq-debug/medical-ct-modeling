@echo off
setlocal
chcp 65001 >nul
set "PYTHONUTF8=1"
pushd "%~dp0"
py -3.10 -c "import sys; assert sys.maxsize>2**32" >nul 2>&1
if not errorlevel 1 (
  py -3.10 scripts\install.py %*
  goto finish
)
python -c "import sys; assert sys.version_info[:2]==(3,10) and sys.maxsize>2**32" >nul 2>&1
if not errorlevel 1 (
  python scripts\install.py %*
  goto finish
)
echo Please install Python 3.10 x64 and run Install.cmd again.
echo winget install -e --id Python.Python.3.10 --architecture x64
popd
if not defined CT_BATCH pause
exit /b 1
:finish
set "RC=%ERRORLEVEL%"
popd
if not defined CT_BATCH pause
exit /b %RC%
