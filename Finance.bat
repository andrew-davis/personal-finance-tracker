@echo off
rem Starts the finance app. Double-click this file, or use a shortcut to it.
rem Close the console window (X) to stop the servers.
title Finance
cd /d "%~dp0"
call npm run app
rem Only reached if the app exits on its own (for example an error): keep the window open.
echo.
echo Finance stopped. Press any key to close.
pause >nul
