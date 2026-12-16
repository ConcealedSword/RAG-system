@echo off
setlocal enabledelayedexpansion
set "JARVIS_HEADLESS="
if /i "%~1"=="--headless" set "JARVIS_HEADLESS=1"

cd /d "%~dp0"

echo ============================================
echo  RAG System - launching Docker Compose stack
echo ============================================
echo.

docker info >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Docker does not appear to be running.
    echo Please start Docker Desktop and try again.
    if not defined JARVIS_HEADLESS pause
    exit /b 1
)

echo Making sure required Docker images are available ^(local, saved copy, or download^) ...
call "%~dp0..\docker-images\ensure-images.bat" python:3.11-slim node:20-slim postgres:16-alpine qdrant/qdrant:v1.18.2 bitnamilegacy/minio:2025.7.23
if errorlevel 1 (
    echo [ERROR] A required Docker image could not be loaded or downloaded.
    echo Check your internet connection, or run docker-images\save-images.ps1 on a PC that has the images.
    if not defined JARVIS_HEADLESS pause
    exit /b 1
)

echo Checking Docker can see the project files ^(M: drive^) ...
docker run --rm --entrypoint test -v "%~dp0frontend:/x" postgres:16-alpine -f /x/package.json >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Docker cannot see the project files on the M: drive.
    echo This usually means the VeraCrypt M: drive was unlocked AFTER Docker Desktop started.
    echo Fix: make sure M: is unlocked, then fully quit and restart Docker Desktop, then run this again.
    if not defined JARVIS_HEADLESS pause
    exit /b 1
)

set "AI_PROVIDER="
for /f "usebackq tokens=1,* delims==" %%a in (`findstr /b /c:"AI_PROVIDER=" .env`) do set "AI_PROVIDER=%%b"
if "%AI_PROVIDER%"=="" set "AI_PROVIDER=ollama"
echo AI provider: %AI_PROVIDER%

if /i "%AI_PROVIDER%"=="openai" (
    findstr /b /c:"OPENAI_API_KEY=sk-" .env.openai >nul 2>&1
    if errorlevel 1 (
        echo [WARNING] No OpenAI key found. Copy .env.openai.example to .env.openai and put your key in it.
        echo Continuing anyway - the Health page will show the problem.
        echo.
    )
    goto after_ai_check
)

set "OLLAMA_CHECK_URL=http://localhost:11434"
if /i "%AI_PROVIDER%"=="portable-ollama" set "OLLAMA_CHECK_URL=http://localhost:11500"
echo Checking Ollama at %OLLAMA_CHECK_URL% ...
powershell -NoProfile -Command "try { (Invoke-WebRequest -Uri '%OLLAMA_CHECK_URL%/api/tags' -UseBasicParsing -TimeoutSec 3).StatusCode } catch { exit 1 }" >nul 2>&1
if errorlevel 1 (
    echo [WARNING] Ollama does not seem to be reachable at %OLLAMA_CHECK_URL%.
    if /i "%AI_PROVIDER%"=="portable-ollama" (
        echo Start it first via M:\Personal Projects\Portable-Ollama\launch.bat
    ) else (
        echo Install and start Ollama ^(https://ollama.com^), then pull the models:  ollama pull bge-m3  and a chat model.
        echo Or set AI_PROVIDER=openai in .env to use the OpenAI API instead.
    )
    echo Continuing anyway - the api health check below will show this.
    echo.
)
:after_ai_check

if not exist "C:\Program Files\Git\bin\bash.exe" (
    echo [ERROR] Git Bash is required for safe portable handoff. Startup stopped.
    if not defined JARVIS_HEADLESS pause
    exit /b 1
)
for /f "delims=" %%c in ('docker compose ps --status running -q api') do (
    powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0backend\backup-service\backup_scripts\portable-state.ps1" -Mode CheckOwner >nul 2>&1
    if not errorlevel 1 goto start_app
)

echo Selecting the latest complete backup on M:...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0backend\backup-service\backup_scripts\portable-state.ps1" -Mode Prepare -UseLatestBackup
if errorlevel 1 (
    echo [ERROR] Backup selection failed. The app was not started.
    if not defined JARVIS_HEADLESS pause
    exit /b 1
)
set "PORTABLE_TS="
set /p PORTABLE_TS=<"%~dp0portable-handoff-action.txt"
if not defined PORTABLE_TS exit /b 1

echo Stopping application writers before restoring %PORTABLE_TS%...
docker compose stop frontend api ingestion-worker backup
if errorlevel 1 exit /b 1
docker compose build backup
if errorlevel 1 exit /b 1
docker compose up -d --no-deps postgres qdrant blob-store
if errorlevel 1 exit /b 1
set STORAGE_READY=0
for /l %%i in (1,1,30) do (
    if "!STORAGE_READY!"=="0" (
        docker compose exec -T postgres pg_isready -h 127.0.0.1 >nul 2>&1
        if not errorlevel 1 (
            docker compose run --rm --no-deps -T backup curl -sf http://qdrant:6333/readyz >nul 2>&1
            if not errorlevel 1 set STORAGE_READY=1
        )
        if "!STORAGE_READY!"=="0" powershell -NoProfile -Command "Start-Sleep -Seconds 2"
    )
)
if not "%STORAGE_READY%"=="1" (
    echo [ERROR] Storage services were not ready. Startup stopped.
    if not defined JARVIS_HEADLESS pause
    exit /b 1
)

:do_restore
echo yes| "C:\Program Files\Git\bin\bash.exe" -lc "./backend/backup-service/backup_scripts/restore.sh %PORTABLE_TS%"
if errorlevel 1 (
    echo [ERROR] Restore failed. Startup stopped to protect your data.
    if not defined JARVIS_HEADLESS pause
    exit /b 1
)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0backend\backup-service\backup_scripts\portable-state.ps1" -Mode Activate
if errorlevel 1 exit /b 1

:start_app

set "RAG_HOST_ID="
for /f "delims=" %%h in ('powershell -NoProfile -Command "(Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Cryptography').MachineGuid"') do set "RAG_HOST_ID=%%h"
if not defined RAG_HOST_ID (
    echo [ERROR] Could not determine this computer identity. Startup stopped.
    exit /b 1
)

echo Starting containers ^(docker compose up --build -d --renew-anon-volumes^) ...
docker compose up --build -d --renew-anon-volumes
if errorlevel 1 (
    echo [ERROR] docker compose failed to start. See output above.
    if not defined JARVIS_HEADLESS pause
    exit /b 1
)

echo.
powershell -NoProfile -Command "Start-Process -FilePath node.exe -ArgumentList 'backend/video-worker/worker.mjs' -WorkingDirectory (Get-Location).Path -WindowStyle Hidden"
echo Waiting for the API to become healthy...
set API_READY=0
for /l %%i in (1,1,30) do (
    if "!API_READY!"=="0" (
        powershell -NoProfile -Command "try { if (-not (Invoke-RestMethod -Uri 'http://localhost:8100/health' -TimeoutSec 3).overall_ok) { exit 1 } } catch { exit 1 }" >nul 2>&1
        if not errorlevel 1 (
            set API_READY=1
        ) else (
            powershell -NoProfile -Command "Start-Sleep -Seconds 2"
        )
    )
)

echo.
if "%API_READY%"=="1" (
    echo ============================================
    echo  RAG System is up.
    echo    Frontend : http://localhost:3110
    echo    API      : http://localhost:8100/health
    echo    Qdrant   : http://localhost:6433/dashboard
    echo ============================================
    if not defined JARVIS_HEADLESS start "" http://localhost:3110
) else (
    echo [WARNING] API did not report healthy within the wait window.
    echo Check status with: docker compose ps
    echo Check logs with:   docker compose logs -f api
)

if defined JARVIS_HEADLESS (
    if "%API_READY%"=="1" exit /b 0
    exit /b 1
)

:menu
echo.
echo   [1] View logs (docker compose logs -f)
echo   [2] Open frontend in browser
echo   [3] Stop the stack (docker compose down)
echo   [4] Exit (leave containers running)
echo.
choice /c 1234 /n /m "Choose an option: "

if errorlevel 4 goto do_exit
if errorlevel 3 goto do_stop
if errorlevel 2 goto do_open
if errorlevel 1 goto do_logs
goto menu

:do_logs
docker compose logs -f
goto menu

:do_open
start "" http://localhost:3110
goto menu

:do_stop
call "%~dp0stop.bat"
if errorlevel 1 (
    echo [ERROR] Safe shutdown failed. The stack may still be running; check the messages above.
    if not defined JARVIS_HEADLESS pause
    exit /b 1
)
echo Stack stopped after backup.
if not defined JARVIS_HEADLESS pause
exit /b 0

:do_exit
exit /b 0
