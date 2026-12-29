@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Quan ly dang bai bao
where py >nul 2>nul
if %errorlevel%==0 (
  py -3 app.py %*
  goto :done
)
where python >nul 2>nul
if %errorlevel%==0 (
  python app.py %*
  goto :done
)
echo Chua tim thay Python tren may. Hay cai Python 3 tu https://www.python.org/downloads/
echo (nho tick "Add python.exe to PATH" khi cai), roi mo lai tep nay.
start "" https://www.python.org/downloads/
:done
pause
