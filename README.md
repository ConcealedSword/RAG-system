# RAG System — Personal Notes & Project Docs RAG

A self-hosted Retrieval-Augmented Generation system for querying your notes and
project documents (mixed formats) with per-statement source citations, a visible
reasoning trace, and inline images. The AI can run fully on your own computer
(Ollama) or through the OpenAI API.

Full specs live in [Documents/](Documents/) (product spec, technical spec,
build plan, version history). Build proceeds milestone-by-milestone per
[Documents/notes-rag-build-plan.md](Documents/notes-rag-build-plan.md), with
a checkpoint review after each one.

See [Documents/README.md](Documents/README.md) for the full documentation
index (architecture, manuals, blueprint, AI concepts, version/stage report).

## Status

**Version 1: all nine Build Plan milestones are built** and have been exercised
against the live stack, including a real-browser walkthrough (see
[Documents/version-stage-report.md](Documents/version-stage-report.md)). Final
signed off on 2026-11-30. Open **http://localhost:3110**:

| Page | What it does |
|---|---|
| Ask | Chat with your documents. A star map above the conversation shows which files each answer used; click any source to open the real document with the exact passage highlighted |
| Files | The full star map of everything you've shared, plus choosing folders, approving new files and managing individual files |
| Logs | Everything the system has done, searchable, with CSV export |
| Health | One card per service with a real history of recent checks |
| Concepts | Plain-English explanation of every idea behind the app |

Light/dark mode and the choice of AI model are in the top bar. Plain-English usage guide:
[Documents/manuals/using-the-app.md](Documents/manuals/using-the-app.md).

## Quickstart

Prerequisites:
- Docker Desktop, with drive sharing enabled for the `M:` drive
  (Settings → Resources → File sharing). **`M:` is a VeraCrypt volume: unlock it
  BEFORE starting Docker Desktop**, otherwise containers see empty folders and
  crash (`launch.bat` now detects this and tells you).
- An AI provider: your own [Ollama](https://ollama.com), or an OpenAI API key.
  Nothing else is needed. See [Choose your AI provider](#choose-your-ai-provider).

Copy `.env.example` to `.env` and set `DRIVE_MOUNT_SOURCE` to the folder holding
your documents. Then double-click `launch.bat` (checks Docker and the AI provider, builds, starts, waits for
the API to report healthy, opens the frontend, then gives a small menu for
logs/stop), or run it manually:

```powershell
cd "M:\Personal Projects\RAG System"
docker compose up --build
```

## Choose your AI provider

The optional RAGAS answer-quality test uses the **portable Ollama** service
at port 11500 for its `gpt-oss:20b` judge and `nomic-embed-text:v1.5`
embeddings, independently of the app's answer provider. These models must be
available in portable Ollama on every PC. Large evaluation runs can take a
long time; completed questions are checkpointed in Quality. A stopped run
does not automatically resume. MMR is opt-in for Quality comparisons and
does not change normal chat retrieval.

You choose where the AI runs, in the app: click the provider badge in the top bar and pick your own Ollama, portable Ollama or OpenAI. The app checks which ones are available and lists the models each one has installed. `AI_PROVIDER` in `.env` is only the starting choice. No portable Ollama is required.

| `AI_PROVIDER` | What it uses | Needs |
|---|---|---|
| `ollama` (default) | Your own Ollama install at `http://localhost:11434` | Ollama running, and the models pulled (below) |
| `portable-ollama` | The author's portable Ollama at `http://localhost:11500` | Only for the author's setup |
| `openai` | The OpenAI API, or any OpenAI-compatible service | An API key in `.env.openai` |

**Your own Ollama.** Install Ollama, then pull the embedding model and at least one chat model:

```
ollama pull bge-m3
ollama pull qwen2.5
ollama pull minicpm-v      # optional: reads pictures
```

Leave `AI_PROVIDER=ollama` in `.env`. Use `OLLAMA_URL` if Ollama is on another address.

**OpenAI (or a compatible service).**

1. Copy `.env.openai.example` to `.env.openai` and put your key in `OPENAI_API_KEY`.
   This file is git-ignored. The key is read only by the backend and is never shown in the app, the logs or any API response.
2. Restart with `launch.bat`, open the app, click the provider badge and choose OpenAI (or set `AI_PROVIDER=openai` in `.env` to start with it).
3. The first time, click **Re-index now** on the banner: it re-embeds the text the app already stored with OpenAI's embedding model. It does not re-read your files, and at typical sizes costs a fraction of a cent.
4. Optionally check the connection: `docker compose exec api python -m app.ai_selftest` (three tiny calls, no key printed).

Defaults: `gpt-4o-mini` for chat and pictures, `text-embedding-3-small` at 1024 dimensions for embeddings.
Other services (Azure OpenAI, LM Studio, ...) work through `OPENAI_BASE_URL`. `OPENAI_CHAT_MODELS` sets the list shown in the model picker.

**Things to know about OpenAI.**
- It is a cloud service: your questions, the passages the app finds and any pictures it reads are sent to it. The top bar shows an "OpenAI · cloud" badge, and the app asks you to confirm once.
- The model's own "thinking" is not available, so that panel stays empty.
- Switching is refused while files are being ingested, so vectors from two models are never mixed.
- Switching provider never deletes anything. The search index for each embedding model is kept separately, so switching back is instant. Switching between `ollama` and `portable-ollama` needs no re-index.
- The OpenAI path is tested with simulated responses only. Run the self-test above once with your real key.
- The Health page can restart the services this app owns (database, search index, image store, and portable Ollama). It never restarts your own Ollama or OpenAI.

Use `stop.bat` to stop everything — it runs
`backend/backup-service/backup_scripts/compose-down.sh` under the hood,
which takes a fresh backup before calling `docker compose down`. **Avoid
calling `docker compose down` directly**; use `stop.bat` or
`backend/backup-service/backup_scripts/compose-down.sh` so a backup
always exists before shutdown.

## Explainroo videos

Click **Generate video** under a sourced answer. To make another version, click **Generate video again** or type “generate the video again” in the same chat. A storyboard is
written from the question and passages, and a local Windows worker creates a narrated instructional
video. The finished answer includes an inline player, optional English captions, and MP4 download.

`launch.bat` starts the worker with the stack. It expects Node and FFmpeg on PATH,
Chrome, and the sibling `../Insta Github Interesting Projects/Explainroo` checkout
with local npm dependencies installed. The worker keeps models and caches under that
checkout's `.cache/` folder and generated files under this project's `video-jobs/` on M:.
If a render fails, its `render.log` is in that answer's job folder.

**Credits**

[Explainroo by Vincent Schmalbach](https://github.com/vincentsch/explainroo)
provides the rendering engine. The vertical animation and storytelling reference is
[CoreSpear's “Why AI Coding Agents Trade RAG for Agentic Search”](https://www.instagram.com/reel/DgiDCLOhXUa/).

## Backups

### Moving the drive between PCs

Use the launcher menu's **Stop** option (or `stop.bat`) before disconnecting
the drive. It stops application writers, creates and checks a fresh backup,
and writes a handoff marker on M:. Move the drive only after it says
**Safe handoff complete**. On the next PC, unlock the drive before starting
Docker and use `launch.bat`; the launcher verifies the backup and restores it
before starting the app. Docker Desktop and its prerequisites are still
needed on each PC.

When starting from a stopped stack, the launcher restores the newest complete
backup in `backup/` on M:, even after an unfinished handoff. It checks the
archives before replacing local application data. Changes made after the
selected backup are lost from the restored stack. Use `stop.bat` before
moving the drive so the newest backup includes your latest changes. Keep the
drive connected while the stack is running.

All service data (Postgres, Qdrant, MinIO) lives in named Docker volumes,
so it survives a normal `docker compose down`/`up` cycle, a container
crash, or a full machine restart on its own — no backup needed for that.
On top of that baseline, timestamped file-based backups protect against
an accidental `docker compose down -v`, volume corruption, or moving to a
new machine:

- **Automatic, every 2 hours:** the `backup` Compose service runs
  `backend/backup-service/backup_scripts/backup.sh` (mounted into the
  container as `/scripts/backup.sh`) on a loop in the background
  (configurable via `BACKUP_INTERVAL_SECONDS` in `.env`), independent of
  shutdown — so even an abrupt stop (power loss, `docker kill`) leaves a
  recent backup.
- **Before every deliberate shutdown:** `stop.bat` /
  `backend/backup-service/backup_scripts/compose-down.sh` take a fresh
  backup first, then call `docker compose down`.
- **Manual, on demand:** `docker exec rag-backup /scripts/backup.sh`.

Backups land in `backup/<UTC timestamp>/` at the project root, each
containing `postgres.dump` (pg_dump custom format), one `.snapshot` file
per Qdrant collection under `qdrant/`, and `minio.tar.gz`. Runs beyond
`BACKUP_RETENTION` (default 10, in `.env`) are pruned automatically.

**To restore** a backup (stack's `postgres`/`qdrant`/`blob-store`
containers must already be up):
```bash
# from Git Bash — lists available backups if you omit the timestamp
backend/backup-service/backup_scripts/restore.sh 20260823T120555Z
```
This overwrites current data with the chosen backup — it prompts for
confirmation (`yes`) before doing anything. It restores Postgres via
`pg_restore --clean`, re-uploads each Qdrant collection snapshot, and
untars the MinIO data back into the `blob-data` volume (briefly stopping
`blob-store` while it does).

Services (see `M:\Personal Projects\PORTS.md` for the full port registry):
- Frontend: http://localhost:3110
- API health check: http://localhost:8100/health
- Qdrant: http://localhost:6333
- Postgres: localhost:5442
- MinIO console: http://localhost:9101

## Project structure

```
/frontend                  React (Vite) — ingestion page, chat page, previews
/backend/api               FastAPI — retrieval, generation, citations, logging
/backend/ingestion-worker  background worker — parsing, chunking, embedding
/backend/db/migrations     Postgres schema (applied on first container start)
/backend/backup-service    Dockerfile + backup_scripts/ (backup.sh, compose-down.sh, restore.sh) for the `backup` compose service
/backup                    timestamped backup runs (backup/<UTC timestamp>/)
/Documents                 specs + generated docs (architecture, manuals, etc.)
```
