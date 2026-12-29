@echo off
rem Starts Ohm Sweet Ohm on Windows, without Home Assistant (docs/standalone.md). Needs uv.
rem Uses goto, not blocks in brackets: a folder named "ohm (1)" would end a block early.
setlocal
title Ohm Sweet Ohm

if exist "%~dp0backend\app\launcher.py" goto find_uv
echo Some of Ohm Sweet Ohm's files are missing. If you opened this from inside the zip,
echo unpack the whole zip first, then start ohm.bat from the unpacked folder.
goto failed

:find_uv
rem uv may have been installed after this window's PATH was set, so look in its folders too.
set "OHM_UV=uv"
where uv >nul 2>nul
if not errorlevel 1 goto start
set "OHM_UV=%USERPROFILE%\.local\bin\uv.exe"
if exist "%OHM_UV%" goto start
set "OHM_UV=%LOCALAPPDATA%\Microsoft\WinGet\Links\uv.exe"
if exist "%OHM_UV%" goto start
echo Ohm Sweet Ohm needs uv, a small free tool that fetches Python for it.
echo Install it by pasting this into a terminal, then start Ohm Sweet Ohm again:
echo.
echo   winget install --id=astral-sh.uv -e
echo.
echo Other ways: https://docs.astral.sh/uv/getting-started/installation/
goto failed

:start
if not exist "%~dp0backend\.venv" echo First start: fetching what the app needs. This can take a few minutes.
pushd "%~dp0backend"
"%OHM_UV%" run --frozen --no-dev python -m app.launcher %*
set "OHM_STATUS=%ERRORLEVEL%"
popd
if "%OHM_STATUS%"=="0" exit /b 0
echo.
pause
exit /b %OHM_STATUS%

:failed
echo.
pause
exit /b 1
