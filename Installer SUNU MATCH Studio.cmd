@echo off
setlocal
cd /d "%~dp0"
powershell.exe -NoProfile -File "%~dp0scripts\installer-studio.ps1"
set "STUDIO_INSTALL_STATUS=%ERRORLEVEL%"
echo.
pause
exit /b %STUDIO_INSTALL_STATUS%
