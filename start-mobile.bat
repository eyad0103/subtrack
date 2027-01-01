@echo off
setlocal EnableExtensions
cd /d "%~dp0"

set "WEB_PORT=4173"
set "API_PORT=8787"
if defined SUBTRACK_WEB_PORT set "WEB_PORT=%SUBTRACK_WEB_PORT%"
if defined SUBTRACK_API_PORT set "API_PORT=%SUBTRACK_API_PORT%"

echo.
echo  SubTrack - Mobile / LAN launcher
echo  ================================
echo  Stopping any previous SubTrack processes and freeing ports %WEB_PORT% and %API_PORT%...

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\kill-old.ps1" -WebPort %WEB_PORT% -ApiPort %API_PORT%

set /a tries=0
:wait_free
for /f "delims=" %%R in ('powershell -NoProfile -Command "if (@(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue ^| Where-Object { $_.LocalPort -in @(%WEB_PORT%, %API_PORT%) }).Count -gt 0) { '1' } else { '0' }"') do set "PORTS_BUSY=%%R"
if "%PORTS_BUSY%"=="0" goto ports_free
set /a tries+=1
if %tries% GEQ 20 (
  echo  WARNING: ports %WEB_PORT% / %API_PORT% are still in use. Trying anyway...
  goto start_app
)
timeout /t 1 /nobreak >nul
goto wait_free

:ports_free
echo  Ports %WEB_PORT% and %API_PORT% are free.

:start_app
set "LAN_IP="
for /f "usebackq delims=" %%I in (`powershell -NoProfile -Command "(Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue).Where({$_.IPAddress -notlike '127.*' -and $_.PrefixOrigin -ne 'WellKnown'})[0].IPAddress"`) do set "LAN_IP=%%I"

if not defined LAN_IP (
  for /f "tokens=2 delims=:" %%I in ('ipconfig ^| findstr /r /c:"IPv4 Address"') do (
    for /f "tokens=* delims= " %%J in ("%%I") do if not defined LAN_IP set "LAN_IP=%%J"
  )
)

if not defined LAN_IP set "LAN_IP=localhost"
if defined SUBTRACK_HOST set "LAN_IP=%SUBTRACK_HOST%"

set "SUBTRACK_API_PORT=%API_PORT%"
set "PORT=%API_PORT%"
set "COOKIE_SECURE=0"
set "SUBTRACK_STATIC_DIR="
set "SUBTRACK_APP_URL=http://%LAN_IP%:%WEB_PORT%"

echo.
echo  Phone URL (same Wi-Fi):  http://%LAN_IP%:%WEB_PORT%
echo  This PC:                 http://localhost:%WEB_PORT%
echo  API (local only):        http://127.0.0.1:%API_PORT%
echo  Database:                %~dp0data\subtrack.db
echo  Set SUBTRACK_HOST to a reserved LAN IP to keep the URL fixed.
echo  Allow Node.js through Windows Firewall if your phone cannot connect.
echo.
echo|set /p="http://%LAN_IP%:%WEB_PORT%" | clip >nul 2>&1

call npm run dev -- --host 0.0.0.0 --port %WEB_PORT% --strictPort
echo.
echo  SubTrack stopped. Press any key to close...
pause >nul
