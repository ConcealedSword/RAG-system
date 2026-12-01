@echo off
setlocal enabledelayedexpansion

cd /d "%~dp0"

echo ============================================
echo  RAG System - launching Docker Compose stack
echo ============================================
echo.

docker info >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Docker does not appear to be running.
    echo Please start Docker Desktop and try again.
    pause
    exit /b 1
)

echo Making sure required Docker images are available ^(local, saved copy, or download^) ...
call "%~dp0..\docker-images\ensure-images.bat" python:3.11-slim node:20-slim postgres:16-alpine qdrant/qdrant:v1.18.2 bitnamilegacy/minio:2025.7.23
if errorlevel 1 (
    echo [ERROR] A required Docker image could not be loaded or downloaded.
    echo Check your internet connection, or run docker-images\save-images.ps1 on a PC that has the images.
    pause
    exit /b 1
)

echo Checking Docker can see the project files ^(M: drive^) ...
docker run --rm --entrypoint test -v "%~dp0frontend:/x" postgres:16-alpine -f /x/package.json >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Docker cannot see the project files on the M: drive.
    echo This usually means the VeraCrypt M: drive was unlocked AFTER Docker Desktop started.
    echo Fix: make sure M: is unlocked, then fully quit and restart Docker Desktop, then run this again.
    pause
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

echo Starting containers ^(docker compose up --build -d^) ...
docker compose up --build -d
if errorlevel 1 (
    echo [ERROR] docker compose failed to start. See output above.
    pause
    exit /b 1
)

echo.
echo Waiting for the API to become healthy...
set API_READY=0
for /l %%i in (1,1,30) do (
    if "!API_READY!"=="0" (
        powershell -NoProfile -Command "try { (Invoke-WebRequest -Uri 'http://localhost:8100/health' -UseBasicParsing -TimeoutSec 3).StatusCode } catch { exit 1 }" >nul 2>&1
        if not errorlevel 1 (
            set API_READY=1
        ) else (
            timeout /t 2 >nul
        )
    )
)

set "RESTORE_TS="
if not "%API_READY%"=="1" goto after_recover
if not exist "C:\Program Files\Git\bin\bash.exe" goto after_recover
for /f "tokens=2 delims==" %%t in ('"C:\Program Files\Git\bin\bash.exe" -lc "./backend/backup-service/backup_scripts/auto-recover.sh" 2^>nul') do set "RESTORE_TS=%%t"
if not defined RESTORE_TS goto after_recover
echo.
echo [WARNING] The database is EMPTY, but backup !RESTORE_TS! contains your data.
choice /c YN /m "Restore it now"
if errorlevel 2 goto after_recover
echo yes| "C:\Program Files\Git\bin\bash.exe" -lc "./backend/backup-service/backup_scripts/restore.sh !RESTORE_TS!"
docker compose restart api ingestion-worker
:after_recover

echo.
if "%API_READY%"=="1" (
    echo ============================================
    echo  RAG System is up.
    echo    Frontend : http://localhost:3110
    echo    API      : http://localhost:8100/health
    echo    Qdrant   : http://localhost:6433/dashboard
    echo ============================================
    start "" http://localhost:3110
) else (
    echo [WARNING] API did not report healthy within the wait window.
    echo Check status with: docker compose ps
    echo Check logs with:   docker compose logs -f api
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
docker compose down
echo Stack stopped.
pause
exit /b 0

:do_exit
exit /b 0
