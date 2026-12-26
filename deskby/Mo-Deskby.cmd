@echo off
chcp 65001 >nul
title Deskby
cd /d "%~dp0"
node --no-warnings --env-file-if-exists=.env tools/open.mjs
if errorlevel 1 pause
