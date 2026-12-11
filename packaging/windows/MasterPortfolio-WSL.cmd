@echo off
rem MasterPortfolio WSL launcher (Windows).
rem Starts the WSL MasterPortfolio server (uses WSL Claude Code login) and opens the Windows browser.
setlocal
title MasterPortfolio (WSL)
wsl.exe -- bash -lc "if command -v mp >/dev/null 2>&1; then exec mp start; else cd ~/projects/MasterPortfolio && exec node dist/cli.js start; fi"
if errorlevel 1 (
  echo.
  pause
)
endlocal
