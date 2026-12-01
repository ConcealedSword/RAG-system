# RAG System — Personal Notes & Project Docs RAG

A local, self-hosted Retrieval-Augmented Generation system for querying
Aloysius's AI/ML notes and project documents (scattered across Google Drive
in mixed formats) with per-statement source citations, a visible reasoning
trace, and inline images.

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
- Portable Ollama running and reachable at `http://localhost:11500`
  (see `M:\Personal Projects\Portable-Ollama`).

Double-click `launch.bat` (checks Docker/Ollama, builds, starts, waits for
the API to report healthy, opens the frontend, then gives a small menu for
logs/stop), or run it manually:

```powershell
cd "M:\Personal Projects\RAG System"
docker compose up --build
```

Use `stop.bat` to stop everything — it runs
`backend/backup-service/backup_scripts/compose-down.sh` under the hood,
which takes a fresh backup before calling `docker compose down`. **Avoid
calling `docker compose down` directly**; use `stop.bat` or
`backend/backup-service/backup_scripts/compose-down.sh` so a backup
always exists before shutdown.

## Backups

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
`BACKUP_RETENTION` (default 20, in `.env`) are pruned automatically.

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
