# Manual — Running the Stack (Milestone 1)

## Prerequisites
1. Docker Desktop installed and running.
2. Drive sharing enabled for `M:` in Docker Desktop → Settings → Resources
   → File sharing (required for the bind mount in `docker-compose.yml`).
   **`M:` is a VeraCrypt volume — unlock it before starting Docker Desktop.**
   If it was unlocked afterwards, containers see empty folders (symptoms:
   frontend "package.json not found", worker "No module named 'worker'"). Fix:
   quit Docker Desktop fully, make sure `M:` is unlocked, start Docker Desktop,
   run `launch.bat`. `launch.bat` now checks this up front.
3. Portable Ollama running at `http://localhost:11500` — see
   `M:\Personal Projects\Portable-Ollama\README.md` (`launch.bat`).

## Start
Double-click `launch.bat` (or run it from a terminal). It checks Docker is
running, warns (but continues) if the portable Ollama isn't reachable at
:11500, runs `docker compose up --build -d`, polls `/health` until ready,
opens the frontend, then shows a small menu (`[1]` tail logs, `[2]`
reopen the frontend, `[3]` stop, `[4]` exit leaving containers running).

Or run it manually:
```powershell
cd "M:\Personal Projects\RAG System"
docker compose up --build
```

## Verify (Milestone 1 checkpoint)
1. All six containers report healthy/running: `docker compose ps`.
2. API health check — should show `overall_ok: true` with all five checks
   (`postgres`, `qdrant`, `blob_store`, `ollama`, `drive_mount`) `ok: true`:
   ```powershell
   curl http://localhost:8100/health
   ```
   Or open http://localhost:3100 in a browser — the frontend calls the
   same endpoint and renders the result.
3. `drive_mount.entry_count` should be > 0, confirming the bind-mounted
   `M:\Personal Projects` folder is visible inside the `api`/
   `ingestion-worker` containers.
4. Confirm the ingestion-worker logged its startup event:
   ```powershell
   docker exec -it rag-postgres psql -U rag -d rag -c "select event_type, component, detail, created_at from system_events order by created_at desc limit 5;"
   ```

## Stop
Double-click `stop.bat`, or:
```powershell
docker compose down
```
Add `-v` to also drop the Postgres/Qdrant/MinIO volumes (destroys all
data — do not use casually).

## Ingestion (Milestone 2)

1. Register a path (folder or single file — must resolve under
   `M:\Personal Projects`, the bind-mount source):
   ```powershell
   curl -X POST http://localhost:8100/ingestion/paths -H "Content-Type: application/json" -d '{\"path\": \"M:/Personal Projects/AI Notes\"}'
   ```
2. Scan for changes (returns a `scan_id` plus new/modified/deleted lists):
   ```powershell
   curl -X POST http://localhost:8100/ingestion/scan
   ```
3. Approve (either `"approve_all": true`, or a per-file `decisions` list
   with `"action": "approve"|"decline"`):
   ```powershell
   curl -X POST http://localhost:8100/ingestion/approve -H "Content-Type: application/json" -d '{\"scan_id\": \"<id from step 2>\", \"approve_all\": true}'
   ```
   Approved files are parsed (PDF via pypdf, DOCX via python-docx — text
   only in Milestone 2; OCR/PPTX/XLSX/images land in Milestone 3), chunked,
   embedded via `bge-m3` on Ollama, and stored (Postgres `chunks` +
   Qdrant). A file over `PARSE_SIZE_CAP_BYTES` (default 250MB) or that
   takes longer than `PARSE_TIMEOUT_SECONDS` (default 60s) to parse is
   aborted and logged to `ingestion_events` (`event_type: timeout`,
   `detail.reason` = `size_cap_exceeded` or `parse_timeout`) rather than
   hanging the worker — the rest of the batch is unaffected.
4. Re-running scan/approve on a modified file fully replaces its old
   chunks (Postgres + Qdrant) only after the new ones are successfully
   generated — never before.

**Test fixtures:** anything under `RAG System/test-fixtures/` is
disposable test data (named with `_FAKE`/`TEST_FIXTURE`), never real
notes — safe to inspect, ingest, modify, or delete freely.

## Troubleshooting
- `ollama.ok: false` — confirm the portable Ollama container is running
  (`docker ps` on the host, separately from this stack) and reachable at
  `http://localhost:11500/api/tags` directly from the host.
- `drive_mount.ok: false` — re-check Docker Desktop's file-sharing setting
  for the `M:` drive; Windows bind mounts of drives other than `C:` must be
  explicitly shared.
- Postgres schema not applied — the init scripts in `db/migrations/` only
  run on a *fresh* volume. If you changed a migration after the first run,
  drop the volume (`docker compose down -v`) and start again.
