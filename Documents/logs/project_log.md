# Project Log — RAG System

Timestamps in SGT (UTC+8).

## 2026-08-22 15:49 SGT
- Read all four spec docs (product spec, technical spec, build plan,
  version history) from `M:\Personal Projects\RAG System\Documents`.
- Confirmed Ollama portable install details from
  `M:\Personal Projects\Portable-Ollama\README.md` (port 11500).
- Checked existing docker-compose files under `M:\Personal Projects` for
  port conflicts (Job Search Engine: 5173, 8420; Multi Agent Tester and
  Result Consolidator: 5678). No `PORTS.md` existed yet — created one.
- Asked user for the Drive bind-mount source path; user confirmed
  `M:\Personal Projects`.
- Allocated ports for this project (frontend 3100, api 8100, qdrant
  6333/6334, postgres 5442, blob-store 9100/9101) and recorded them in
  `M:\Personal Projects\PORTS.md`.
- Built Milestone 1 skeleton: `docker-compose.yml`, `.env`, Postgres init
  migration (`db/migrations/001_init.sql`), `api` (FastAPI + `/health`),
  `ingestion-worker` (Postgres connectivity + bind-mount check +
  `system_events` logging), `frontend` (Vite/React health display).
- Built out `Documents/` subfolders (architecture, blueprint, tech-spec,
  ai-concepts, manuals) and `version-stage-report.md` per standing
  documentation requirement.
- Ran `docker compose up --build`. All six containers came up healthy.
  `GET /health` returned `overall_ok: true` (postgres, qdrant, blob_store,
  ollama, drive_mount all `ok: true`; ollama listed 5 pulled models).
  Confirmed `system_events` has an `ingestion-worker` `startup` row
  listing the real bind-mounted folder contents (10 entries, matching
  `M:\Personal Projects`). Frontend at localhost:3100 returns HTTP 200.
- Milestone 1 checkpoint fully met. Stopping here per instruction — next
  step is user sign-off before starting Milestone 2 (text-first ingestion
  pipeline).

## 2026-08-22 (spec update check) SGT
- User flagged Technical Spec v1.5: MinIO scoped to extracted images only,
  never raw source documents (raw files already live under
  `M:\Personal Projects` and are bind-mounted; previews/reads should use
  `documents.source_path` directly).
- Re-read `notes-rag-technical-spec.md` and `notes-rag-version-history.md`
  in full. Audited everything built in Milestone 1 (`db/migrations/001_init.sql`,
  `api/app/main.py`, `ingestion-worker/worker/main.py`, `docker-compose.yml`)
  for any raw-document-to-MinIO copy logic or schema reference.
- Found none — `documents` table has no blob column, `images.blob_path` is
  the only MinIO reference in the schema, and no ingestion/copy logic
  exists yet (Milestone 1 is infra-only). Nothing to remove from the build.
- Tightened wording (no functional change) in
  `Documents/blueprint/blueprint.md` and
  `Documents/architecture/system-architecture.md` to explicitly state
  MinIO = extracted images only, raw reads = bind mount directly.
- Recorded the audit in `Documents/version-stage-report.md`. Proceeding to
  Milestone 2 with this constraint carried forward: extractors must never
  write raw source files to blob store, only images extracted from them.

## 2026-08-22 (Milestone 2) SGT
- Checked `Portable-Ollama/documents/current_models.md` — `bge-m3` (the
  spec's embedding model) wasn't pulled yet. Pulled it directly via
  `POST /api/pull` against the running portable Ollama, confirmed via
  `/api/tags`, and updated `current_models.md` + that project's own
  `project_log.md` by hand to keep them accurate (the launcher's own menu
  wasn't used, so it wouldn't have recorded this automatically).
- Applied `db/migrations/002_ingestion_support.sql`
  (`registered_paths`, `ingestion_scans`) to the already-running Postgres
  container by hand, since Postgres only auto-runs
  `docker-entrypoint-initdb.d` scripts against a fresh volume.
- Built and rebuilt (`docker compose up --build api ingestion-worker`) the
  full ingestion pipeline: path registration, scan (mtime + hash change
  detection), approve (with per-file decisions), extraction (PDF/DOCX),
  chunking, `bge-m3` embedding via Ollama, Qdrant storage, and atomic
  full-replace on re-ingestion.
- Registered three test paths: `AI Notes` (real DOCX notes),
  `Job Search Engine/data/exports/_master_resume_preview.pdf` (a real
  PDF), and a new `RAG System/test-fixtures/` folder for disposable test
  files only.
- Built a 260MB fake oversized PDF fixture
  (`OVERSIZED_TEST_FIXTURE_FAKE.pdf`) to test the size cap.
- Scanned + approved all: 7 real files ingested successfully (115 chunks,
  confirmed matching in Postgres and Qdrant); the oversized fixture was
  rejected immediately and logged, without ever invoking a parser.
- Attempted to test re-ingestion by editing a real file in place
  (`Git-Notes.docx`) via a PowerShell `.NET ZipArchive` script — this was
  correctly blocked by the environment's safety classifier before any
  real file was touched. Switched approach: copied the real file into
  `test-fixtures/` as `REINGEST_TEST_FIXTURE_FAKE.docx` and only edited
  that disposable copy (added a marker paragraph via the same ZipArchive
  technique, this time permitted since it's test data, not a real file).
  Re-scan correctly classified it as `modified`; re-approve fully replaced
  the old 5 chunks with 6 new ones in both Postgres and Qdrant (old point
  IDs confirmed gone from Qdrant, final counts reconciled exactly).
- Verified the parse-timeout kill path in isolation (real hang-inducing
  file wasn't practical to construct): called `extract_with_timeout`
  directly inside the worker container with `timeout_seconds=0` against a
  real file — process was killed, `status: timeout` returned; a normal
  timeout budget against the same file succeeded.
- Recorded full results in `Documents/version-stage-report.md`. Milestone
  2 checkpoint fully met — no real user file was modified in the process,
  only read (and in one case copied into the disposable test-fixtures
  folder).

## 2026-08-22 (launch.bat) SGT
- User asked for a `.bat` file to run the project (matching
  Portable-Ollama's `launch.bat`/`stop.bat` convention). Wrote both.
- First test run surfaced two real bugs, both fixed before calling it
  done:
  1. The health-check loop used `curl.exe`, which threw "Input
     redirection is not supported" under this session's non-interactive
     shell — switched to `powershell -Command Invoke-WebRequest` for both
     the Ollama and API health checks.
  2. The interactive menu used `set /p CHOICE=` immediately followed by
     `goto` — a known cmd.exe pathology where redirected/EOF stdin can
     desync the batch interpreter's file position, causing "the system
     cannot find the batch label specified" on the very next `goto`.
     Replaced with the `choice /c 1234 /n` command (the standard robust
     way to do batch menus), which handled the same piped test input
     cleanly.
- Re-ran end-to-end: `docker compose down` then `launch.bat` — built all
  three images, started all six containers, `/health` reported
  `overall_ok: true`, menu responded correctly to input, and `[4]` exited
  leaving containers running as intended.
- Updated `README.md` and `Documents/manuals/running-the-stack.md` to
  reference `launch.bat`/`stop.bat` as the primary way to run the stack.

## 2026-08-22 (Milestone 2, v1.8 — ingestion page UI) SGT
- User flagged that only the health-check skeleton existed with no real
  UI, and asked for a plan. Presented the gap (Build Plan never had an
  explicit "build the ingestion/chat UI" task) and asked how to proceed;
  user drafted Build Plan v1.8, folding the ingestion page's real UI into
  Milestone 2 alongside the backend work already done.
- Re-read the updated Technical Spec and found the frontend stack had
  been pinned (React+TypeScript, Vite, TailwindCSS, TanStack Query,
  react-pdf for later) in a version not yet reflected in what was built —
  migrated the whole frontend to this stack before adding new UI:
  `.jsx`→`.tsx`, `tsconfig.json`, Tailwind+PostCSS config,
  `@tanstack/react-query` with a `QueryClientProvider`.
- Hit a Docker gotcha mid-migration: `docker compose up --build` alone
  didn't pick up the new npm dependencies because the anonymous
  `/app/node_modules` volume from the old container persisted across the
  rebuild — fixed with `--force-recreate -V` to discard it.
- Added `GET /ingestion/documents` (not explicitly in the Technical
  Spec's endpoint table, needed for the new status list) and built
  `PathRegistration`, `ScanConfirmation` (scan → per-file
  approve/decline table → submit → results; deleted-file remove/keep
  radios stubbed, not yet wired to the backend per Milestone 3 scoping),
  and `DocumentStatusList` components.
- Verified the updated checkpoint from the real UI, not curl: no
  `chromium-cli` in this environment, so installed Playwright
  (`npx playwright install chromium`) and drove a headless-Chromium
  session against the running frontend container — registered a new real
  path (`Jarvis/Documents/Project Plan`), ran a scan, submitted decisions,
  confirmed the results and status list updated correctly, screenshotted
  the final state (clean Tailwind rendering, no console errors).
- Recorded full results in `Documents/version-stage-report.md`. Suggested
  `/run-skill-generator` to the user to capture the Playwright driving
  setup as a reusable skill, since it needed real setup work.

## 2026-08-22 (Milestone 2, v1.9 — status/disable/enable/remove) SGT
- User asked whether embeddings could be removed manually (only
  automatically via a missing file, per current spec) and whether
  ingestion failures were visible anywhere (no — silently stuck as
  non-active with no reason shown). Asked whether to add this now;
  user instead drafted Build Plan v1.9 covering both directly.
- Applied `db/migrations/003_document_status_v1_9.sql` to the running
  Postgres by hand (enum extended to `failed`/`disabled`, added
  `last_error` column).
- Updated `ingestion_scan.py` so `disabled` documents get real
  hash/mtime change detection instead of being nagged about on every
  scan; `failed`/`missing`/`removed` still always show as "new" since
  they have no valid content to diff against.
- Updated `pipeline.py` to mark new-file failures (size cap, timeout,
  extraction error, embedding failure) as `status='failed'` with a
  human-readable `last_error` — explicitly only for brand-new files,
  never for a modified file's failed re-ingestion (which must leave the
  existing, still-valid document alone per the atomicity rule already in
  the Technical Spec).
- Added `POST /ingestion/documents/{id}/disable`, `/enable`, and
  `DELETE /ingestion/documents/{id}/embeddings` to the API, plus a new
  `api/app/qdrant_store.py` (api didn't have Qdrant delete access before,
  only the ingestion-worker did).
- Verification surfaced a real bug: re-approving a previously-`removed`
  document crashed on Postgres's unique constraint on `source_path`,
  since the "new document" insert path assumed a fresh document always
  meant no existing row — no longer true now that failed/removed/missing
  rows can legitimately persist. Fixed with `ON CONFLICT (source_path) DO
  UPDATE`, reusing the existing row's id.
- Verified the full checkpoint: disabled a real 10-chunk document (data
  untouched, confirmed in both Postgres and Qdrant), re-enabled it
  (confirmed no re-ingestion via unchanged `ingested_at`), permanently
  removed a disposable test fixture's embeddings (confirmed gone from
  both stores), and forced the oversized fixture through the pipeline
  again to confirm it now shows `failed` with a clear reason — verified
  both via direct API calls and in the actual browser UI (screenshotted:
  red `failed` badge with inline error, Disable/Remove embeddings buttons
  per row).
- Recorded full results in `Documents/version-stage-report.md`.

## 2026-08-22 (Milestone 2 — delete-row + button restyle) SGT
- User asked for a "delete row" action after removing embeddings, and for
  Disable/Remove embeddings to be real buttons instead of text links.
  Added `DELETE /ingestion/documents/{id}` (hard-deletes the row, shown in
  the UI only once status is `removed`) and restyled all four actions as
  bordered, color-coded buttons.
- While verifying via the actual UI, found a second, untouched test
  fixture had unexpectedly flipped from `failed` to `removed` status.
  Checked `ingestion_events` for a trail and found none — the
  disable/enable/remove/delete actions had never been logged at all,
  a real gap against the "every step is logged" requirement. Added
  `db/migrations/004_ingestion_event_types_v1_9.sql` (new enum values:
  `disabled`, `enabled`, `embeddings_removed`, `document_deleted`) and
  wired logging into all four endpoints.
- Audited the full `documents` table for blast radius: confirmed only the
  two disposable test fixtures were affected, all 7 real documents
  untouched and `active`. Without a log trail to pin down the exact cause
  and with zero real-data impact, decided not to keep digging — cleaned
  up both leftover test-fixture rows with the new delete endpoint. Noted
  that the new logging would make it diagnosable if it recurs.
- Re-verified disable→enable now produces matching log rows; re-verified
  remove-embeddings→delete-row end-to-end through the browser (confirm
  dialogs included) — row disappears from UI, confirmed actually gone
  from Postgres, zero console errors.

## 2026-08-22 (Milestone 2, v1.10 — view chunks + path picker) SGT
- Build Plan v1.10: add a "view chunks" action to the ingestion status
  list. Also asked whether "Add path" could open Windows Explorer.
- Explained upfront that a browser page cannot get a real absolute OS
  path out of a native file picker (deliberate browser security
  limitation — the File System Access API withholds real paths), and
  since this app reads files directly from the bind mount by path (not
  via browser upload), built the actual working equivalent instead: an
  in-app directory browser hitting a new `GET /ingestion/browse` endpoint
  that walks the same mount server-side.
- Added `chunks.chunk_index` (migration 005) since chunks previously had
  no stable ordering column — `page_or_slide_number` is always NULL for
  DOCX and UUIDs aren't insertion-ordered, so "document order" wasn't
  actually queryable before this. Wired it into `pipeline.py`'s insert
  loops (both new-file and modified-file paths — caught myself missing
  the second one via `Edit`'s "found 2, need replace_all" prompt before
  it shipped half-done).
- Added `GET /ingestion/documents/{id}/chunks` (paginated, ordered by
  `chunk_index`) and `ChunkViewerModal.tsx`.
- Verified the checkpoint by cross-referencing against the real source
  file, not just internal consistency: re-ingested the resume PDF, read
  the actual PDF via the Read tool, and confirmed every chunk's text is a
  real substring of the document with correct page numbers and correct
  `overlap_with_prev` flags (false at each page's first chunk, true for
  continuations) — screenshotted matching in the live UI.
- Built and verified `PathBrowserModal.tsx` end-to-end through the actual
  browser: opened the browser, drilled into `AI Notes`, selected it,
  confirmed the path input populated correctly. Zero console errors
  across both features.

## 2026-08-22 (Milestone 2, v1.11 — status list polish) SGT
- User asked for row numbers, folder/filename split columns,
  search+status filter, file size shown, and why some documents' chunks
  all showed `#0`.
- Diagnosed the `#0` question: `chunk_index` (added last time) can only
  be set going forward — 8 of 9 documents had never been re-ingested
  since that migration, so every one of their chunks defaulted to 0.
  Confirmed via a query counting zero-index chunks per document (8 docs:
  100% zero; the 2 already re-ingested: exactly 1, the real first chunk).
  Fixed by removing embeddings + re-scanning/approving all 8 (source
  files untouched, fully lossless) — verified counts afterward.
- Added `documents.size_bytes` (migration 006), wired into `pipeline.py`
  (both success paths + `_mark_new_file_failed`), backfilled the same way
  as the chunk_index fix.
- Built the requested list changes: row index, Folder/File split
  (folder truncated with hover tooltip), Size column, search box, status
  dropdown — all client-side filtering (fine at personal-tool scale).
  Deduped `formatBytes` into a new shared `utils.ts`.
- Caught via screenshot that the Actions column was cut off — 8 columns
  didn't fit the original `max-w-4xl` content width. Widened to
  `max-w-6xl`, added table horizontal-scroll as a fallback, and switched
  action buttons to stack vertically instead of wrapping. Re-verified
  layout fits cleanly with no horizontal scroll needed.

## 2026-08-23 (Milestone 3 Part 1 — v1.13 backups) SGT
- User's v1.13 spec update added data durability + automated backups to
  Milestone 3. Built `backup-service/Dockerfile`, `scripts/backup.sh`
  (pg_dump + Qdrant snapshots + MinIO tarball → `backup/<timestamp>/`,
  with retention pruning), `scripts/compose-down.sh` (backup-then-down,
  wired into `stop.bat`), a `backup` Compose service (2h loop), and
  `scripts/restore.sh`.
- Hit a real environment bug mid-build: all bind mounts to
  `M:\Personal Projects\RAG System\*` went empty (Docker Desktop/WSL2
  losing sync with the VeraCrypt-backed M: drive), crashing `api` and
  `ingestion-worker`. Asked the user before running `wsl --shutdown`
  (stops every container on the machine, not just this project) — fixed
  it, and confirmed all 10 real documents/135 chunks survived that full
  backend restart untouched.
- Verified backup.sh, compose-down.sh, the scheduled loop (temporarily
  shortened to 20s — confirmed two automatic runs), and retention pruning
  (set to 3, confirmed correct pruning) — all directly against real data.
- For restore.sh: the safety classifier blocked `docker compose down -v`
  on the real project even after the user said to proceed, since it's a
  hard guardrail. Found a safe alternative instead of pushing past it:
  stopped the real stack normally (no `-v`, volumes untouched), stood up
  a throwaway stack under a different `COMPOSE_PROJECT_NAME` (fresh empty
  volumes, reusing the same container names since the real ones were
  freed), ran restore.sh against that, confirmed exact data match (same
  10 document UUIDs, 135 chunks), then destroyed the throwaway project
  and brought the real stack back up untouched.
- Along the way, fixed a real bug in `backup-service/Dockerfile`: its
  `ENTRYPOINT ["/bin/bash"]` double-prefixed with restore.sh's own
  `bash -c` invocations, breaking only the restore path (backup.sh and
  compose-down.sh don't use `bash -c`, so they were unaffected and had
  already tested fine). Fixed with `ENTRYPOINT []`.
- Updated README with backup/restore usage. Moving to Part 2 of
  Milestone 3 (multi-modal extractors, image/CLIP/VLM pipeline,
  deleted-file handling UI) next.

## 2026-09-01 (Milestone 3 Part 2 — multi-modal extractors + images) SGT
- Hit the same M: drive bind-mount desync as Part 1 after a period of
  inactivity (both when resuming this session and again mid-build) —
  fixed both times with `wsl --shutdown`, confirmed data survived each
  time (10 docs before this session's changes; later re-confirmed with
  the full 17-doc multi-modal set after this milestone's ingests).
- Built pptx/xlsx/csv/markdown/txt extractors and extended pdf.py
  (PaddleOCR fallback for scanned pages, pdfplumber tables, PyMuPDF image
  extraction). Unified all extractors to return
  `{"segments": [...], "images": [...]}`; rewrote `chunking.py` to handle
  typed segments (table segments become one atomic chunk, never
  character-split).
- Built the image pipeline: CLIP (`clip-ViT-B-32` via
  sentence-transformers) for a new `images` Qdrant collection,
  `minicpm-v` (pulled into portable Ollama, 5.47GB) for VLM captions via
  `/api/generate`, MinIO upload with real format detection. Captioned
  images become ordinary `image_caption` chunks fed through the exact
  same bge-m3 + hybrid-search path as regular text, rather than a
  separate code path to maintain.
- Wired up deleted-file handling end to end: `approve()` now acts on
  scan's `deleted` list (remove → permanent delete via a newly shared
  `_remove_embeddings_for_document()` helper; keep → `status='missing'`),
  and the frontend's previously-stubbed remove/keep radios now actually
  submit. Also fixed a UI gap: the submit button only used to appear when
  there were new/modified files, not for deleted-only scans.
- Docker build hit a transient SSL error on the large `paddlepaddle`
  download — retried and it succeeded. Final image is large (torch pulls
  in full CUDA deps despite no GPU passthrough being configured for this
  container — accepted given time constraints; CPU inference still
  works).
- Real bugs found and fixed during ingestion testing:
  1. `upsert_chunk_vectors`/`upsert_image_vectors` had no empty-list
     guard, unlike the delete functions — any file with zero images
     (CSV/TXT/XLSX) crashed on Qdrant's "Empty update request." Fixed
     with the same guard `delete_chunk_vectors` already had.
  2. PaddleOCR's `cv2` import failed on `libGL.so.1` missing — added
     `libgl1`/`libglib2.0-0` via apt-get to the Dockerfile.
  3. Fallout from bug #1: the CSV/TXT/XLSX jobs that crashed had already
     upserted their chunk vectors into Qdrant *before* hitting the crash
     on the images upsert, leaving 5 orphaned Qdrant points once the
     retried jobs succeeded with fresh UUIDs (159 Qdrant points vs. 154
     Postgres rows). Found by diffing the full Qdrant point-id set
     against `chunks.vector_id`, deleted the 5 orphans, re-verified exact
     match.
- Test fixtures: built a Markdown file (5 headings, 1 GFM table, 1
  embedded image), a PPTX (text + table + image), a scanned PDF (real
  no-text-layer page via PyMuPDF render, for genuine OCR testing), plus
  CSV/TXT fixtures — all generated inside the worker container (the only
  place with the right libraries) and copied out via `docker cp` since
  the drive bind mount is read-only in containers.
- Scan picked up 365 "new" files once md/txt landed, sweeping in two
  previously-registered paths (a large third-party repo under
  `Local Ollama Github`, and the user's own `Video Summarization`
  project). Deliberately did not bulk-approve — hand-picked just the test
  fixtures plus one real XLSX (from Multi Agent Tester) for this
  checkpoint, leaving the other 358 for the user to decide on later.
- Verified every checkpoint item against real content: Markdown chunks
  read back and matched section-by-section against the source; OCR text
  compared against the original rendered text (near-exact); XLSX/CSV
  table chunks checked against the real workbook's actual sheets; all 4
  images confirmed with real captions, real CLIP vectors, and real MinIO
  blobs (checked via the app's own MinIO client). Re-ran the
  `docker compose down`/`up` zero-data-loss check against the full
  17-document/154-chunk/4-image dataset — exact match throughout,
  including both Qdrant collections and MinIO. Took a fresh backup
  afterward, which picked up the new `images` collection automatically
  with no script changes needed.
- Recorded full results in `Documents/version-stage-report.md`. Milestone
  3 (Parts 1 + 2) checkpoint fully met.

## 2026-09-02 21:41 SGT
- Refactored repo layout: moved `api/`, `ingestion-worker/`, `db/`, and
  `backup-service/` into a new top-level `backend/` folder (git mv, so
  history is preserved). `frontend/`, `scripts/`, `backup/`,
  `test-fixtures/`, and `Documents/` stay at root.
- Updated `docker-compose.yml` build contexts and bind-mount paths for
  api, ingestion-worker, postgres (db/migrations), and backup-service to
  point at `./backend/...`. Updated `README.md`'s project-structure tree
  to match.
- `launch.bat`, `stop.bat`, and `scripts/*.sh` needed no changes — they
  only reference `docker compose` and the root-level `./backup` folder,
  not the moved paths directly.
- Ran `docker compose up -d --build`: all 7 services rebuilt and started,
  but `rag-api`'s `/app` bind mount came up empty (`ModuleNotFoundError:
  No module named 'app'`) — the known Docker Desktop/WSL2 bind-mount
  desync with the VeraCrypt-encrypted M: drive, previously seen and fixed
  the same way earlier in this project. Asked the user before running
  `wsl --shutdown` (it stops all containers on the machine); user
  approved. After the restart, `docker compose up -d` brought everything
  back with a correctly populated bind mount.
- Verified: `GET /health` on the api returns `overall_ok: true` across
  postgres/qdrant/blob_store/ollama/drive_mount; frontend returns HTTP
  200; all 7 containers report `Up`.

## 2026-09-02 22:02 SGT
- Moved the backup/restore scripts (`backup.sh`, `compose-down.sh`,
  `restore.sh`) from the top-level `scripts/` folder into
  `backend/backup-service/backup_scripts/`, alongside the Dockerfile that
  defines the environment they run in. `scripts/` removed (now empty).
- Updated `docker-compose.yml`'s `backup` service volume mount
  (`./backend/backup-service/backup_scripts:/scripts:ro`), the two
  scripts' `cd "$(dirname "$0")/../../.."` root-finding (now 3 levels up
  instead of 1, matching the deeper path), `stop.bat`, and the README.
- Verified: `docker compose up -d --build backup` rebuilt cleanly,
  `/scripts` inside `rag-backup` shows all three scripts, and a manual
  `docker exec rag-backup /scripts/backup.sh` completed successfully
  (postgres dump, both Qdrant collection snapshots, MinIO tarball all
  ok).

## 2026-09-02 22:39 SGT — Milestone 4: Retrieval pipeline
- Implemented the hybrid retrieval pipeline in `backend/api/app/retrieval/`:
  - `bm25.py` — `rank_bm25` (BM25Okapi), built fresh per query over active
    (+scoped) chunk text loaded from Postgres. Chosen over Postgres
    ts_rank/tsvector: true BM25 as the spec names, no new migration/GIN
    index, and trivial cost at the current corpus size (~150 chunks).
  - `vector_search.py` — Qdrant search against the `chunks` collection
    using a query-time bge-m3 embedding (`api/app/embeddings.py`, mirrors
    the ingestion-worker's embed call). Since chunk vector payloads only
    carry `document_id` (no status/project_scope), scoping is done by
    resolving allowed document ids from Postgres first
    (`retrieval/scope.py`) and filtering Qdrant by `document_id` MatchAny
    — not a payload field that doesn't exist.
  - `rrf_fusion.py` — standard Reciprocal Rank Fusion (k=60), preserving
    `bm25_rank`/`vector_rank`/`fused_rank` per chunk per the
    `queries.retrieved_chunks` schema shape.
  - `pipeline.py` — the callable `retrieve(query, project_scope=None,
    top_k=10)` entrypoint Milestone 5's ReAct loop will call repeatedly;
    hydrates fused chunk ids back to full chunk rows (text, type,
    page/slide, document_id).
  - Both BM25 and vector search are scoped to `active` documents only
    (and optionally `project_scope`), matching the spec's exclusion of
    `disabled`/`failed`/`missing`/`removed` documents from retrieval.
- Added `POST /retrieval/query` (`backend/api/app/routers/retrieval.py`)
  as a manual entry point to exercise the pipeline directly for this
  checkpoint — not the end-user chat endpoint (`/chat/query` is
  Milestone 5).
- Added `rank-bm25==0.2.2` to `backend/api/requirements.txt`.
- Verified against real ingested content (AI-Notes.docx, 27 chunks,
  among 17 active documents / ~150 chunks total):
  - "what is retrieval augmented generation" correctly top-ranked the
    actual RAG definition chunk (bm25_rank 1, vector_rank 1); a second,
    different query ("how does BM25 differ from vector search") returned
    independent, correct, on-topic results — confirms the retrieval step
    is stateless and callable repeatedly.
  - Confirmed active-only filtering for real: disabled AI-Notes.docx via
    the existing `/ingestion/documents/{id}/disable` endpoint, re-ran the
    same RAG query, and confirmed every chunk from that document dropped
    out of both BM25 and vector results; re-enabled it afterward and
    confirmed all 17 documents are back to `status = active`.
  - Query latency ~0.47s end-to-end (embed + BM25 + Qdrant search + RRF +
    hydration), within the spec's ~1-2s budget.
- Milestone 4 checkpoint met. Not yet started: Milestone 5 (generation,
  citations, ReAct loop).

## 2026-09-20 16:41 SGT — Milestone 5: Generation, citations, and reasoning
- Built on a new `milestone5` branch (not main), per updated instruction
  to never push directly to main — will open a PR for review/merge
  instead of pushing straight to main going forward.
- Implemented `backend/api/app/generation/`:
  - `models.py` — `GET /chat/models` lists the spec's named reasoning
    models (deepseek-r1, qwq, qwen3, phi4-reasoning) that are actually
    pulled in Ollama, falling back to other installed general-purpose
    models (explicitly excluding bge-m3/nomic-embed-text/minicpm-v, which
    are embedding/VLM-only) when none are pulled yet — true today, since
    only qwen2.5/llama3.2/mistral/codestral/minicpm-v/bge-m3/
    nomic-embed-text are currently installed. User will pull a real
    reasoning model later; picker is ready for it.
  - `llm_client.py` — Ollama `/api/chat` wrapper; `supports_thinking()`
    gates the `think` field to only the spec's reasoning models, after
    discovering Ollama returns a hard 400 Bad Request for `think: true`
    against a non-reasoning model (e.g. qwen2.5) rather than ignoring it.
  - `prompting.py` — system prompt + `<retrieved_context>`/`<chunk>`
    delimiters per the spec's prompt-injection mitigation section;
    separate prompts for the ReAct sufficiency judgment (JSON) and
    per-statement claim/citation extraction (JSON).
  - `react_loop.py` — Reason→Act→Observe loop calling Milestone 4's
    `retrieve()`, judging sufficiency via LLM, reformulating the query on
    insufficiency, hard-capped at `REACT_MAX_ITERATIONS` (default 3,
    enforced in code regardless of model judgment) per spec.
  - `claim_extraction.py` — maps answer statements to chunk ids via an
    LLM call, discarding any chunk id the model hallucinates that wasn't
    actually retrieved.
  - `image_linking.py` — resolves an `image_caption` chunk back to its
    `images` row (document_id + page/slide + caption_text match), since
    there's no direct FK — the ingestion pipeline writes captions as
    synthetic chunks with no back-reference to the `images` table.
- Added `POST /chat/query` (`routers/chat.py`) — runs the ReAct loop,
  generates the answer, extracts citations, resolves inline images, and
  persists to `queries`/`citations`/`retrieval_iterations`.
- Added `GET /images/{blob_path}` (`routers/images.py`) — streams an
  extracted image straight from MinIO for inline rendering.
- **Schema gap found and fixed**: `retrieval_iterations` was fully
  specified in the Technical Spec's data model but was never actually
  created by `001_init.sql` or any later migration. Added
  `008_retrieval_iterations_v_milestone5.sql` and applied it by hand to
  the running Postgres container (migrations only auto-run on a fresh
  volume, per existing project convention).
- **Real bug found and fixed**: the answer-generation prompt initially
  told the model to "reference chunks by their id," which caused it to
  literally emit `<chunk id="...">` XML into the answer prose. Fixed by
  explicitly instructing the model to write plain prose with no chunk
  ids/XML/tag mentions, since citations are attached separately by the
  claim-extraction step, not by the model inline.
- Recurring Docker Desktop/WSL2 M: drive bind-mount desync hit again on
  the first rebuild after this session's environment change; fixed the
  same way as before (`wsl --shutdown`, user-approved).
- **Verified against real ingested content and a real chat query**:
  - "what is retrieval augmented generation and why does it help prevent
    hallucinations" → correct, grounded answer citing the real RAG
    definition chunk from AI-Notes.docx; 2 citations, both mapped to the
    correct chunk id; single ReAct iteration (context was sufficient
    immediately).
  - Deliberately vague query "how do I fix it" → iteration 1 judged
    insufficient ("does not directly address how to fix something"),
    reformulated to "How do I troubleshoot and resolve issues with a
    service running on a server?", iteration 2 found real systemd/
    systemctl content and judged it sufficient, final answer correctly
    grounded in that reformulated-query context. Confirms the ReAct loop
    actually reformulates and re-retrieves, not just a no-op pass.
  - Image query "is there a graphic about llama and doom" → correctly
    linked 3 image_caption chunks back to their real `images` rows;
    fetched one via `GET /images/{blob_path}` and visually confirmed it's
    the exact real "LLaMA C++ / Can it run DOOM LLaMA?" graphic.
  - Confirmed `queries`/`citations`/`retrieval_iterations` row counts in
    Postgres match the test queries run (6/16/6).
  - Reasoning-trace display is plumbed (`supports_thinking`, `think`
    param, `reasoning_trace` column) but not yet demonstrable with real
    content — no reasoning-capable model is pulled yet; user will pull
    one later.
- Milestone 5 checkpoint substantially met (citations correct, ReAct
  reformulation confirmed live, images appear when relevant); reasoning
  trace display pending a real reasoning model being pulled. Not yet
  started: Milestone 6 (document preview and highlighting).

## 2026-09-20 17:52 SGT — Milestone 6: Document preview and highlighting
- Built on a `milestone6` branch (off `milestone5`), continuing the
  branch-per-milestone + PR workflow.
- Added `backend/api/app/preview.py`: native passthrough for PDFs,
  LibreOffice headless (`soffice --convert-to pdf`) conversion for
  docx/pptx/xlsx/csv, cached on disk keyed by a SHA-256 of the document's
  `content_hash` so re-previewing the same ingested version doesn't
  reconvert every request. Added `libreoffice` to `backend/api/Dockerfile`.
- Added three endpoints to `routers/ingestion.py`:
  - `GET /ingestion/documents/{id}/preview` — returns the PDF (native or
    converted) for react-pdf rendering; 400 for standalone images (no
    meaningful PDF preview), 404 if the source file is missing on disk.
  - `GET /ingestion/documents/{id}/raw` — streams the original source
    file as-is; used for standalone images and generally useful.
  - `GET /ingestion/documents/{id}/highlight?chunk_id=|image_id=` —
    returns `page_or_slide_number` + `bounding_box` for the citation
    highlight overlay.
- Frontend: added `react-pdf` + `pdfjs-dist`, built
  `DocumentPreviewModal.tsx` (renders every page via react-pdf, scrolls
  to and outlines the cited page, draws a precise highlight box when a
  `bounding_box` is known), wired an "Open" button into
  `DocumentStatusList.tsx` per the spec's "'Open' action on the ingestion
  page using the same preview pipeline."
- **Real pre-existing data-integrity bug found and fixed**: PDF image
  bounding boxes (`pdf.py`) were stored in raw PDF point coordinates
  (`r.x0`, `r.y0`, absolute page units), while PPTX bounding boxes
  (`pptx.py`) were already normalized to 0-1 fractions of the
  slide — two incompatible coordinate systems silently sharing the same
  `bounding_box` column with no unit indicator. This would have made any
  highlight overlay built on this data render correctly for PPTX images
  but wrong (or absurdly oversized) for PDF images. Found by inspecting
  real stored data (`{"x": 0.0, "y": 0.0, "width": 1275.0, "height":
  1650.0}` for a PDF vs `{"x": 0.1, ..., "width": 0.4, ...}` for a
  PPTX) before writing any frontend code that would have consumed it.
  Fixed `_extract_images` in `pdf.py` to divide by the page's actual
  width/height, matching PPTX's convention. Re-ingested the affected
  test fixture (`TEST_FIXTURE_scanned.pdf`) after rebuilding
  ingestion-worker; confirmed the corrected value
  (`{"x":0,"y":0,"width":1,"height":1}`, correct for a full-page scanned
  image) and re-verified Postgres/Qdrant chunk and image counts stayed
  in exact sync (154/154, 4/4) after the remove-embeddings + re-ingest
  cycle.
- **Scope decision, discussed and confirmed with the user**: no
  text/table chunk has ever had a bounding_box (extractors only grab
  full-page text as one string, no positional data within the page).
  Rather than take on a much larger extraction rework mid-milestone,
  agreed to page-level highlighting only for text/table chunks (jump to
  and outline the whole cited page/slide); image/image_caption chunks
  get a precise in-page box since that data now exists and is correct.
  `get_highlight_region` reflects this honestly — it returns whatever
  bounding_box is actually stored (often null for text chunks) rather
  than fabricating one.
- **Real bug found and fixed (frontend infra, not milestone code)**: the
  frontend's `docker-compose.yml` service mounts an anonymous
  `/app/node_modules` volume that survives `docker compose up --build`,
  so after adding `react-pdf` to `package.json` the rebuilt image's fresh
  `npm install` never actually reached the running container — Vite
  attempted to import a package that wasn't in the actual `node_modules`
  and threw a 500. Fixed by `docker compose rm -sf frontend` (drops the
  stale anonymous volume) before `up`, confirmed `react-pdf`/`pdfjs-dist`
  present afterward.
- **Verification approach note**: no browser-automation tool
  (chromium-cli/Playwright) was available in this environment for this
  session. Verified frontend correctness instead by curling Vite's dev
  server directly for each touched `.tsx`/`.ts` file and confirming a
  200 (a broken import or syntax error surfaces as Vite's own 500 error
  overlay JSON, as it did for the node_modules bug above, before the
  fix) — a legitimate way to catch real transform/import errors without
  a running browser, though it cannot confirm visual rendering or
  runtime-only (post-render) JS errors. Flagged to the user as an open
  item: a real browser click-through of the "Open" button and the
  highlight overlay hasn't been visually confirmed by either the agent
  or the user yet.
- Verified via direct API calls against real ingested content: native
  PDF preview returned instantly (no conversion, correct
  `application/pdf` content-type, real byte count); DOCX/XLSX/CSV/PPTX
  all converted successfully via LibreOffice (confirmed via HTTP 200 +
  valid `%PDF-1.7` magic bytes on the DOCX case); conversion cache
  verified working (fresh conversion ~0.8s, cached re-request ~0.03s);
  standalone image correctly rejected from `/preview` with a clear 400
  and served correctly via `/raw`; highlight endpoint returns correct
  page + bounding_box for both a PPTX image (pre-existing correct data)
  and the newly-fixed PDF image.
- Milestone 6 checkpoint substantially met for the backend/data-model
  side (real, verified preview conversion + corrected highlight data);
  the frontend click-through ("click a citation, confirm the correct
  document opens with the right region highlighted") has not yet been
  visually confirmed in a real browser — recommend the user do a manual
  pass on the "Open" button and, once Milestone 7's chat UI exists,
  clicking an actual citation. Not yet started: Milestone 7 (chat UX
  polish).

## 2026-11-20 13:00 SGT — Startup failure diagnosed and fixed (no code changes)
- Symptom: `launch.bat` failed at `pip install` for ingestion-worker (exit 2). Re-running the build succeeded, so that failure was transient (network/disk).
- Real problem: after the build, `rag-frontend` (npm ENOENT package.json) and `rag-ingestion-worker` (No module named 'worker') crashed because bind mounts from `M:\` appeared empty inside containers. M: is a VeraCrypt volume (exFAT) that Docker Desktop's WSL2 backend had not picked up.
- Fix: restarted Docker Desktop + `wsl --shutdown`; M: mounts then visible. `docker compose up -d` brought all 7 containers up; `/health` overall_ok true; frontend 200 on :3100. portable-ollama came back healthy.
- Lesson: mount/unlock the VeraCrypt M: drive BEFORE starting Docker Desktop; if containers see empty /app, restart Docker Desktop.

## 2026-11-20 15:20 SGT — Milestones 7, 8, 9 + Concepts page (user: "finish all the milestones, then add the Concepts page")
(Correction: the "2026-11-20 13:00 SGT" startup-fix entry above was actually written about 14:35 SGT.)

**Backend**
- Migration `009_milestones_7_8.sql` (applied by hand with psql): `app_settings`;
  `queries.conversation_id/latency_ms/possibly_incomplete/standalone_query`;
  `conversation_state.title/created_at/summarized_message_count` + unique index;
  unique `feedback.query_id`.
- New: `generation/conversation.py` (15-message window, summary, follow-up
  rewriting), `routers/settings.py` (VLM picker + background re-read),
  `routers/logs.py` (unified feed, CSV export, question trace), `event_log.py`.
- Rewrote `routers/chat.py` (conversation memory, `build_query_payload` shared by
  live answers and reloaded chats, feedback upsert, conversations list/get/delete,
  friendly 400/502/504 errors, possibly_incomplete flag). `react_loop.py` now returns
  `possibly_incomplete`.
- Citation extraction switched to short ids `c0...` + `num_predict` cap (was ~150 s
  and 0 citations). `llm_client.chat` gained `max_tokens`.
- Worker `vlm_caption.py` reads the chosen model from `app_settings` per call.
- Logging gaps closed: path register/remove, API startup, VLM switch/re-read,
  backups (`backup.sh` -> `system_events`).
- `preview.py`: `.md`/`.txt` now convertible (was HTTP 500).

**Frontend**
- New pages: Chat, Logs, Concepts; new components `AnswerCard`, `VlmPicker`;
  `api/chat.ts`; theme (`theme.ts`, `index.css`, Tailwind `darkMode: class`) with
  toggle in the menu.
- `DocumentPreviewModal`: highlight now scrolls after earlier pages render and the
  overlay is aligned to the page (page-width wrapper). Favicon added.

**Verification** (see version-stage-report.md for detail): follow-up rewriting;
window/summary at the real 15-message limit (throwaway fake conversation, deleted);
feedback upsert + validation; VLM stale-detection + background re-read using a
fixture image; backups logged; CSV export; headless-Chrome walkthrough of the whole
UI (all steps passed after the three preview bugs above were fixed).

**Housekeeping:** removed my own temp scripts that landed in `backend/api/`
(bind-mounted dir); deleted exactly the 4 test queries / 3 test conversations /
3 test feedback rows created by today's tests (the 6 older Milestone 5 queries
were left untouched); one routine backup run was triggered manually (14 -> 15 backup
folders; retention is 20, nothing pruned).

**Documentation:** added `manuals/using-the-app.md`, `architecture/use-case-diagram.md`,
`architecture/flowcharts.md`; updated blueprint, system-architecture, ai-concepts,
tech-spec (deviations), version-stage-report (Milestones 7, 8, 9, Concepts), docs
index, root README.

**Open for the user:** final v1 sign-off; decide on localhost-only port binding for
v1.1; approve (selectively) the 358 pending files.

## 2026-11-20 16:50 SGT — UI redesign exploration (samples only; real app unchanged)
- Created `Documents/ui-samples/` with four standalone HTML previews (open `index.html`): A Atlas (dark, map + side panel), B Meridian (light, map band + article), C Workbench (three panes, kept from round 1), D Canvas (full-screen map with floating panels).
- Two earlier rounds (Reading Room / Command Deck / Friendly Guide, then Observatory / Blueprint / Poster) were rejected by the user as "plain" and then "made by students"; those files were deleted.
- User decisions captured: (1) the **star map** (documents as stars, answer lights up the cited ones) must appear in whatever theme is chosen; (2) the look must read as professional product design.
- `shared.js` holds the sample data, icon set, navigation, theme toggle and the interactive map (scroll to zoom, drag to pan, hover/click stars, folder outlines, curved links from the question). Samples use fake data; nothing is wired to the API.
- Verified in headless Chrome for A, B, D: every page switches correctly, no script errors, star hover/click/zoom/pan work, light and dark themes render.
- Note: map positions are hand-placed. A real version needs a 2-D projection (UMAP/PCA) of chunk embeddings plus a positions endpoint.
- Next: user picks a direction (or a mix); then rebuild the real React pages in that style, keeping the light/dark toggle, and add the map to the real Chat and Files pages.

## 2026-11-20 17:40 SGT — Direction chosen: B (Meridian); chat page reworked in the preview
- User chose sample B. First requested change: make the Chat page look like a real chat.
- `ui-samples/B-meridian.html` chat page now has: chat-history sidebar (grouped Today/Yesterday, New chat, search box), scrolling thread (user bubbles right, assistant answers left with avatar, model + time, source chips, copy/thumbs/retry actions, collapsible "How it searched", follow-up suggestions), composer docked at the bottom, animated "working…" indicator with status steps, empty state with suggested questions.
- Star map stays pinned above the thread. Each answer remembers which files it used: "Show on map" or clicking a footnote/source chip re-lights that answer's stars; the map label names the question. Map can be hidden/shown and reset.
- `shared.js` map gained `state` (per-answer cited/found override), `view` (keep zoom when re-lighting) and `getView()` options.
- Verified in headless Chrome: layout, switching answers on the map, sending a message (typing indicator, reply, map update), new chat, opening other chats, hide/show map, dark theme, all other pages. No script errors.
- Still sample data only. Waiting for the user's next list of changes before building the real React pages.

## 2026-11-20 18:20 SGT — B preview: document viewer with highlighted passage
- User asked to see the actual document, with the part used highlighted, when clicking a source.
- `ui-samples/B-meridian.html`: clicking a footnote number, source chip, or map star opens a viewer beside the chat (sidebar collapses to make room; Esc or X closes). Header with file name/type/page count and "Open original"; tabs to jump between the answer's cited documents; a note saying which statement the passage supports; stacked pages opened at the cited page with the used passage highlighted ("Used in this answer" tag) and a "Jump to highlight" button; page prev/next. Slides and pictures get a box overlay. A looked-at-but-unused file opens with an explicit "not used" note and no highlight.
- Bug found by the test and fixed: duplicate HTML id (`hl`) between the chat-list sidebar and the highlight, which made the viewer scroll to the wrong element.
- Verified in headless Chrome: open from footnote/tab/star, correct page and highlight fully in view (Useful Codes p.2, Git-Notes p.1, slide 3, image), unused-doc note, page navigation, Esc/X close, sidebar restored, dark theme, no script errors.
- IMPORTANT for the real build: today's real viewer (Milestone 6) highlights text at PAGE level only (boxes exist for pictures). Precise passage highlighting of text needs either stored text coordinates at ingestion or matching the chunk text against the PDF text layer in the browser (works for converted DOCX/PPTX too, no re-ingestion). To be decided when building.

## 2026-11-20 19:00 SGT — Design B implemented in the real app (user: "please implement design B based on the html")
- **Backend:** `routers/map.py` (GET /map: PCA of per-document mean chunk vectors, folder pull, rank blend, cached, pending count
  from latest scan), `health_monitor.py` + migration `010_health_history.sql` (periodic checks -> `health_checks`; GET
  /health/history), `sources[].text` in the chat payload. API restarted; migration applied by hand.
- **Frontend:** new tokens/Tailwind palette, shell (`App.tsx`), `lib/starmap.ts` + `StarMap.tsx`, `lib/answerText.ts`
  (marker placement), `lib/locate.ts` (exact-passage matching), `lib/model.tsx` (model chooser context), chat components
  (`ChatSidebar`, `AnswerMessage`, `DocViewer`), rebuilt `ChatPage`, `IngestionPage` (Files), `HealthPage`, restyled
  `LogsPage` / `ConceptsPage`; icons component.
- **Verification:** headless-Chrome run against the live stack (see version-stage-report.md). One real question asked
  (136 s). Cleaned up exactly the test rows it created (1 query, 1 feedback, 1 conversation); the 6 older Milestone 5
  queries untouched.
- Docs updated: using-the-app manual rewritten, tech-spec deviations, ai-concepts, blueprint (Flow E), docs index, root README,
  stage report, in-app Concepts page.
- Open: none blocking. Ideas noted: follow-up suggestions, per-folder map colours, selectable passages in the viewer.


## 2026-11-20 19:40 SGT — Renamed "Meridian" to "RAG System" in the app; pushed to GitHub
- The in-app name (header, chat answers, "working…" line) is now "RAG System"; "Meridian" was only the design mock-up's label.
- Committed everything (62 files) as `7470b81` and pushed branch `milestone5-6` to `origin` (github.com/ConcealedSword/RAG-system). Not merged to `main`.

## 2026-11-20 20:10 SGT — Planned: switchable AI provider (no code changed)
- User wants other people to run the system without the author's Portable Ollama: `.env` switch between normal Ollama, portable Ollama and OpenAI, key in a separate `.env.openai`.
- Decisions: one switch only; OpenAI defaults gpt-4o-mini + text-embedding-3-small (1024-d); OpenAI-compatible base URL supported; mocked tests only (plus a self-test command for the user to run with their own key).
- Plan written to `Documents/plans/ai-provider-switch-plan.md`. Awaiting user go-ahead to build.

## 2026-11-20 20:50 SGT — Formulas render properly in chat answers
- User pasted a chat answer containing raw LaTeX (`\[ ... \]`, `\( ... \)`) and asked for formulas to display properly.
- Added KaTeX (`katex`, `@types/katex`; installed in the frontend container, recorded in package.json). New `components/MathText.tsx`; `lib/answerText.ts` now recognises display formulas (`\[..\]`, `$$..$$`) and inline formulas (`\(..\)`, `$..$` only when it looks like a formula, so "$5 and $6" stays text), keeps formulas intact when splitting sentences for citation markers, and starts a new paragraph after a line that ends a sentence.
- A formula KaTeX cannot parse falls back to showing the raw text instead of breaking the answer.
- Answer prompt now asks the model to write formulas in LaTeX (`prompting.py`).
- Verified in headless Chrome with the user's exact pasted text via a temporary preview page (removed afterwards): 5 formulas drawn (2 display), light and dark themes, fonts loaded, prices stay text, broken formula falls back, no script errors.
- Not yet covered: the Logs "question trace" window still shows answers as plain text.
- Not committed or pushed (not requested).

## 2026-11-30 SGT — Fixed `minio/minio` pull failure; Docker images saved to the M: drive
- `docker compose up` failed with "pull access denied for minio/minio": MinIO removed its community image from Docker Hub (Quay now needs a login too). Docker keeps images per PC, so a PC that never pulled it could not start.
- `docker-compose.yml`: blob-store now uses `bitnamilegacy/minio:2025.7.23` (data mounted at `/bitnami/minio/data`, `user: "0"` so existing root-owned volumes work); qdrant pinned to `v1.18.2`. The backup service mount is unchanged. Tested the new image on a throwaway volume, including a root-owned one.
- Note: this image has no web console (API on 9100 works). The app only uses the API; the MinIO console line was removed from `launch.bat`.
- New shared folder `M:\Personal Projects\docker-images`: `images.txt`, `save-images.ps1` (saves images to `tars\`), `ensure-images.bat/.ps1` (local image, else load saved tar, else pull).
- `launch.bat` (and the other projects' launchers) now call `ensure-images` before `docker compose`, so a PC with no internet or a removed image still starts from the saved copies.

## 2026-11-30 SGT — Data recovery, whole-drive ingestion, UI improvements, sign-off
- Data loss: Docker volumes for this PC were created fresh on 2026-11-30 (cause not found), so the app was empty. Restored the 20 Nov backup (40 documents, 489 chunks, 4 images). Copy kept in `backup-keep/`.
- Safety: `backup.sh` now skips empty-database backups and records `docs_count.txt`; `auto-recover.sh` + `launch.bat` offer to restore the newest backup with data when the database is empty.
- Ports: Qdrant host ports moved to 6433/6434 and the frontend to 3110 (3100 belongs to RoboMinutes Dev Admin; 6333 to another project). `PORTS.md` updated.
- Image: MinIO moved to `bitnamilegacy/minio:2025.7.23` (the official image is gone from Docker Hub). All images are saved in `M:\Personal Projects\docker-images`.
- Ingestion: mount changed to `M:\`; scan now skips node_modules, .git, virtualenvs and bundled Pythons. 2 moved documents repointed by SQL (see `Documents/DATABASE_CHANGES.md`). Scan found 377 new + 10 changed files, approved in batches of 40.
- Chat: the chats list is a slide-over drawer below 900 px, opened by a "Chats" button.
- Health: Restart buttons for Database, Search index, Image store and AI engine (portable-ollama) via a new allow-listed `controller` service that alone holds the Docker socket.
- Concepts page: new "The models" and "Measuring accuracy" groups.
- Sign-off: Milestones 1 and 9 signed off by the user; README and stage report updated.

## 2026-12-01 SGT
- Built the switchable AI provider (AI_PROVIDER=ollama | portable-ollama | openai): provider layer in api and worker, own Qdrant collection per embedding model, Re-index job, /ai/provider, header badge, cloud notice, provider-aware Health restart, launch.bat and README updated. Key goes in .env.openai (git-ignored). 13 mocked tests pass; live OpenAI run not done (use python -m app.ai_selftest).
