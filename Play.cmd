@echo off
setlocal
if not exist "%~dp0scripts\launch.ps1" (
  echo Please extract the entire ZIP into a folder, then run Play.cmd.
  pause
  exit /b 1
)
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\launch.ps1" %*
if errorlevel 1 (
  echo.
  echo The game could not start. See the explanation above.
  pause
  exit /b 1
)
