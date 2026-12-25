@echo off
rem LightDesk starten (Windows). Laeuft komplett aus diesem Ordner.
setlocal
cd /d "%~dp0"
title LightDesk

set "NODE=%~dp0runtime\win-x64\node.exe"
if exist "%NODE%" goto version
set "NODE=node"
where node >nul 2>nul
if not errorlevel 1 goto version
echo Node.js fehlt. LightDesk kann es nur fuer diesen Ordner laden (ca. 90 MB, keine Installation).
choice /c JN /m "Jetzt von nodejs.org laden"
if errorlevel 2 goto end
powershell -NoProfile -ExecutionPolicy Bypass -File "scripts\windows\get-node.ps1"
if errorlevel 1 goto end
set "NODE=%~dp0runtime\win-x64\node.exe"

:version
"%NODE%" -e "process.exit(+process.versions.node.split('.')[0] >= 22 ? 0 : 1)"
if errorlevel 1 (
  echo LightDesk braucht Node.js 22 oder neuer.
  goto end
)
if exist "node_modules\ws\package.json" goto run
echo Programmteile werden einmalig geladen ...
call npm ci --omit=dev --no-audit --no-fund
if errorlevel 1 (
  echo Laden fehlgeschlagen. Internetverbindung pruefen oder das fertige Release-Paket verwenden.
  goto end
)

:run
"%NODE%" server\index.js
set "CODE=%errorlevel%"
if "%CODE%"=="0" exit /b 0
if "%CODE%"=="2" goto end
echo LightDesk wurde unerwartet beendet (Code %CODE%). Neustart in 2 Sekunden ...
timeout /t 2 /nobreak >nul
goto run

:end
pause
exit /b 1
