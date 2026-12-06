@echo off
cd /d "%~dp0"

set BASH_EXE=C:\Program Files\Git\bin\bash.exe
set "RAG_HOST_ID="
for /f "delims=" %%h in ('powershell -NoProfile -Command "(Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Cryptography').MachineGuid"') do set "RAG_HOST_ID=%%h"
if not defined RAG_HOST_ID (
    echo [ERROR] Could not determine this computer identity. Handoff stopped.
    exit /b 1
)

if exist "%BASH_EXE%" (
    echo Stopping RAG System ^(backup first via backend\backup-service\backup_scripts\compose-down.sh^)...
    "%BASH_EXE%" -lc "./backend/backup-service/backup_scripts/compose-down.sh"
    if errorlevel 1 exit /b 1
) else (
    echo [ERROR] Git Bash not found at "%BASH_EXE%". The stack was not stopped because a backup could not be made.
    echo Install Git for Windows, then run stop.bat again.
    exit /b 1
)
exit /b 0
