@echo off
rem LightDesk im Vollbild oeffnen und dem Browser den Audio-Eingang erlauben.
rem Aufruf: kiosk.bat http://192.168.200.10:8090
setlocal
set "URL=%~1"
if "%URL%"=="" set "URL=http://localhost:8090"
set "BROWSER="
for %%P in (
  "%ProgramFiles%\Google\Chrome\Application\chrome.exe"
  "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"
  "%LocalAppData%\Google\Chrome\Application\chrome.exe"
  "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
  "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"
) do if not defined BROWSER if exist %%P set "BROWSER=%%~P"
if not defined BROWSER (
  echo Weder Chrome noch Edge gefunden.
  pause
  exit /b 1
)
rem Eigenes Profil im LightDesk-Ordner: der normale Browser bleibt unveraendert.
for %%D in ("%~dp0..\..\data\kiosk-profile") do set "PROFILE=%%~fD"
start "" "%BROWSER%" --kiosk --no-first-run --no-default-browser-check --disable-pinch --overscroll-history-navigation=0 ^
  --user-data-dir="%PROFILE%" --unsafely-treat-insecure-origin-as-secure=%URL% --use-fake-ui-for-media-stream ^
  --autoplay-policy=no-user-gesture-required "%URL%"
