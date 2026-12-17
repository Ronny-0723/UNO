@echo off
setlocal
cd /d "%~dp0"

where node >nul 2>&1
if errorlevel 1 (
  echo Node.js 20 or newer is required to run UNO.
  pause
  exit /b 1
)

if not exist "node_modules\express" (
  echo Installing game dependencies...
  call npm install
  if errorlevel 1 (
    echo Dependency installation failed.
    pause
    exit /b 1
  )
)

curl.exe --silent --fail http://127.0.0.1:3000/health >nul 2>&1
if errorlevel 1 (
  start "UNO Game Server" /D "%~dp0" cmd /k "node server.js"
  for /L %%i in (1,1,30) do (
    curl.exe --silent --fail http://127.0.0.1:3000/health >nul 2>&1
    if not errorlevel 1 goto open_game
    timeout /t 1 /nobreak >nul
  )
  echo The local game server did not start. Check the UNO Game Server window.
  pause
  exit /b 1
)

:open_game
start "" http://localhost:3000/
