@echo off
cd /d "%~dp0"

set BASH_EXE=C:\Program Files\Git\bin\bash.exe

if exist "%BASH_EXE%" (
    echo Stopping RAG System ^(backup first via backend\backup-service\backup_scripts\compose-down.sh^)...
    "%BASH_EXE%" -lc "./backend/backup-service/backup_scripts/compose-down.sh"
) else (
    echo [WARNING] Git Bash not found at "%BASH_EXE%" - skipping the pre-shutdown backup.
    echo Install Git for Windows, or run backend\backup-service\backup_scripts\compose-down.sh manually via Git Bash/WSL for a backup-then-down stop.
    echo Stopping RAG System containers without a backup...
    docker compose down
)
