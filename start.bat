@echo off
cd /d "%~dp0"
where py >nul 2>nul
if errorlevel 1 goto python
py -3 start.py
if errorlevel 1 pause
exit /b
:python
python start.py
if errorlevel 1 (
  echo Please install Python 3 from https://www.python.org/downloads/ and enable Add Python to PATH.
  pause
)
