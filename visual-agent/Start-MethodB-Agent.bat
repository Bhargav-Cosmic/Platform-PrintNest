@echo off
cd /d "%~dp0"
python -c "import pywinauto, socketio, requests" 2>nul
if errorlevel 1 (
  echo Installing Method B dependencies...
  python -m pip install -r requirements.txt
)
start "" pythonw -m visual_agent
if errorlevel 1 python -m visual_agent
