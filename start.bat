@echo off
title International Photo Locator
cd /d "%~dp0"
echo Starting International Photo Locator on http://127.0.0.1:3456 ...
start "" "http://127.0.0.1:3456"
node src/server.js
pause
