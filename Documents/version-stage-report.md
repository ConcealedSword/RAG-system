# Version / Stage Report

Tracks what's been built, per milestone, and why — distinct from
[notes-rag-version-history.md](notes-rag-version-history.md), which tracks
revisions to the *spec documents themselves*.

## Milestone 1 — Infrastructure skeleton — built, verified, SIGNED OFF by the user (2026-11-30)

**Built:**
- `docker-compose.yml` wiring six services: `frontend`, `api`, `qdrant`,
  `postgres`, `blob-store` (MinIO), `ingestion-worker`.
- Read-only bind mount of `M:\Personal Projects` into `api` and
  `ingestion-worker` at `/mnt/drive` (per user-confirmed Drive path).
- Postgres schema (`db/migrations/001_init.sql`) covering all tables from
  the Technical Spec's data model: `documents`, `chunks`, `images`,
  `queries`, `citations`, `evaluations`, `feedback`, `ingestion_events`,
  `system_events`, `conversation_state`.
- `api`: FastAPI skeleton with a `/health` endpoint checking Postgres,
  Qdrant, MinIO, Ollama (`host.docker.internal:11500`), and the drive
  bind-mount, matching the Milestone 1 checkpoint criteria directly.
- `ingestion-worker`: skeleton that connects to Postgres, logs a
  `startup` row to `system_events`, and confirms the bind mount is
  readable — satisfies "a bind-mounted test file is visible inside the
  ingestion-worker container".
- `frontend`: minimal Vite/React page displaying the API's `/health`
  response, so the checkpoint is visually verifiable in a browser too.
- Ports allocated and registered in `M:\Personal Projects\PORTS.md`
  (no conflicts with Job Search Engine, Multi Agent Tester and Result
  Consolidator, or Portable-Ollama).

**Why:** establishes a working, verifiable base for every later milestone
(ingestion, retrieval, generation) to build on, per Build Plan Milestone 1.

**Not yet built (later milestones):** any ingestion logic, retrieval,
generation, citations, previews, chat memory, or full logging endpoints —
Milestone 1 is infra + connectivity only, per the Build Plan.

**Verified against the Build Plan's Milestone 1 checkpoint:**
- `docker compose up --build` brings up all six services (`docker compose ps`
  shows all as `Up`).
- `GET /health` returns `overall_ok: true`, with `postgres`, `qdrant`,
  `blob_store`, and `ollama` (reached at `host.docker.internal:11500`,
  returned 5 pulled models) all `ok: true`.
- `drive_mount.ok: true`, `entry_count: 10` — the bind-mounted
  `M:\Personal Projects` folder is visible inside the `api` container,
  listing real sibling project folders (AI Notes, Job Search Engine, etc.).
- `ingestion-worker` logged a `startup` row to `system_events` with the
  same bind-mount listing, confirming visibility inside that container too.
- Frontend (http://localhost:3110) responds 200 and renders the live
  `/health` JSON.

**Awaiting user confirmation of the checkpoint before proceeding to
Milestone 2.**

## Spec update check — v1.5 MinIO scoping (2026-08-22)

Technical Spec v1.5 scoped blob storage (MinIO) to extracted images only,
removing raw source documents from it. Audited Milestone 1's build against
this:
- `db/migrations/001_init.sql`: `documents` table already has no blob
  reference; `images.blob_path` is already the only column pointing into
  MinIO. No schema change needed.
- `api/app/main.py`'s `check_blob_store()`: only verifies the bucket
  exists — never copies or references raw documents. No change needed.
- `ingestion-worker`: Milestone 1 skeleton has no ingestion/copy logic yet
  (that lands in Milestones 2-3) — nothing to remove.
- **Docs updated for clarity** (no functional change, wording only):
  `Documents/blueprint/blueprint.md` (Flow A/C) and
  `Documents/architecture/system-architecture.md` now explicitly state
  MinIO holds extracted images only, and previews/raw reads go straight
  to the bind-mounted `source_path`.

Conclusion: the actual infrastructure/schema was already aligned with
v1.5 — nothing needed to be removed. Confirmed before continuing to
Milestone 2, whose extractors must write only extracted images to MinIO
(never the source file) per this spec.

## Milestone 2 — Ingestion pipeline (text-first) — built, verified (2026-08-22)

**Built:**
- `db/migrations/002_ingestion_support.sql` — `registered_paths` and
  `ingestion_scans` tables (orchestration plumbing, not part of the core
  data model, needed so a scan's result survives until the user approves
  it).
- `api`: `/ingestion/paths` (POST/GET/DELETE), `/ingestion/scan` (mtime +
  content-hash change detection against `documents`, classifying
  new/modified/deleted, with the mtime-changed-but-hash-same case
  correctly treated as unchanged), `/ingestion/approve` (per-file or
  approve-all, logs `approved`/`declined` ingestion_events, then calls the
  ingestion-worker to actually process approved files). Deleted-file
  *handling* (remove vs. keep embeddings) is intentionally not built yet —
  that's explicitly Milestone 3 per the Build Plan; scan still detects and
  reports deleted files so the confirmation payload already carries them.
- `ingestion-worker` rebuilt as a small internal FastAPI service
  (`POST /internal/ingest`) so `api` can hand off jobs without blocking
  its own event loop:
  - `extractors/pdf.py` (pypdf, digital-text only — OCR fallback is
    Milestone 3), `extractors/docx.py` (python-docx).
  - `chunking.py` — character-based chunking (1000 chars, 150 overlap),
    chunked independently per page/segment so `page_or_slide_number`
    stays exact.
  - `embeddings.py` — calls Ollama's `/api/embed` with `bge-m3` (pulled
    into the portable install specifically for this; see
    `M:\Personal Projects\Portable-Ollama\documents\current_models.md`).
  - `qdrant_store.py` — a `chunks` collection, 1024-dim cosine vectors.
  - `timeout_runner.py` — runs each extraction in its own
    `multiprocessing.Process`, killed outright via `.terminate()` if it
    exceeds `PARSE_TIMEOUT_SECONDS` (default 60s) — a genuinely hung parse
    cannot block the worker.
  - `pipeline.py` — enforces the file-size cap
    (`PARSE_SIZE_CAP_BYTES`, default 250MB) before ever invoking a parser;
    on re-ingestion, new chunks are embedded and written to Qdrant/Postgres
    *before* the old ones are deleted (per Technical Spec 4.4's atomicity
    requirement), all within a single Postgres transaction for the swap.

**Verified against the Build Plan's Milestone 2 checkpoint:**
- Ingested 7 real files: 6 DOCX from `AI Notes` + 1 real PDF (a resume
  export from Job Search Engine) — all succeeded, 115 chunks total,
  confirmed present in both Postgres (`chunks`) and Qdrant (`points_count:
  115`, 1024-dim vectors) with matching counts and correct
  `page_or_slide_number` metadata.
- Re-ingestion full-replace: ingested a disposable test-fixture copy of a
  real DOCX (5 chunks), edited *only the disposable copy* (never the real
  file) to add a marker paragraph, re-scanned (correctly classified as
  `modified`, not `new`), re-approved — old 5 chunk rows were gone from
  Postgres, a new 6th chunk contained the marker text, and Qdrant's old
  point IDs returned empty on lookup while total point count matched
  exactly (121 = 115 + 5 initial fixture + 6 replacement − 5 removed).
- Oversized file: a fake 260MB PDF fixture was rejected immediately
  (`status: size_exceeded`) without invoking the parser at all, and logged
  to `ingestion_events` as `event_type: timeout`,
  `detail.reason: size_cap_exceeded`.
- Parse timeout (tested in isolation, since crafting a file that
  deterministically hangs pypdf/python-docx for exactly >60s isn't
  practical): called `extract_with_timeout` directly against a real file
  with `timeout_seconds=0` — the extraction process was killed and
  `status: timeout` returned, confirming the same kill path the size-cap
  case's sibling failure mode relies on; a normal timeout budget against
  the same file succeeded normally.

**Test hygiene note:** all test fixtures (oversized PDF, modified-file
copy) live under `RAG System/test-fixtures/` with names ending
`_FAKE`/`TEST_FIXTURE`, per standing project convention — no real user
file under `AI Notes` or `Job Search Engine` was ever modified; only read
and, in one case, copied.

## Milestone 2 (continued) — v1.8 spec update: ingestion page UI (2026-08-22)

Build Plan v1.8 added the ingestion page's actual frontend UI to
Milestone 2 (path registration, scan confirmation, deleted-file stub,
status list) — previously the plan had no milestone that built real
screens, only backend work through Milestone 2 and implicit UI
assumptions from Milestone 5 onward. Addressed before continuing:

**Frontend stack migration:** the Technical Spec's pinned frontend stack
(React + **TypeScript**, Vite, **TailwindCSS**, **TanStack Query**,
react-pdf for Milestone 6) had drifted from what Milestone 1 actually
built (plain JS, no Tailwind, no query library) — a sync gap similar to
the one the user found in the docs earlier. Migrated the whole frontend
onto the pinned stack before building new UI on top of it: `.jsx` → `.tsx`,
added `tsconfig.json`, TailwindCSS + PostCSS config, `@tanstack/react-query`
wired via a `QueryClientProvider`. (`react-pdf` deliberately not added yet
— nothing needs it until Milestone 6.)

**Built:**
- `GET /ingestion/documents` — new API endpoint (not explicitly listed in
  the Technical Spec's endpoint table, but needed to back the status list
  the Build Plan now requires; follows the same REST pattern as the
  existing `/ingestion/*` routes).
- `PathRegistration.tsx` — add/list/remove registered paths.
- `ScanConfirmation.tsx` — triggers `/ingestion/scan`, renders a
  scrollable new/modified table with per-file checkboxes plus
  approve-all/decline-all, a filter box, and submits decisions to
  `/ingestion/approve`; shows per-file ingestion results afterward.
  Deleted files render in their own section with a remove/keep radio per
  file — explicitly stubbed (not sent anywhere) since the backend doesn't
  act on deletions until Milestone 3, with a note to that effect in the UI
  itself.
- `DocumentStatusList.tsx` — table of all documents with status badge
  (active/missing/removed) and last-ingested timestamp, auto-refreshing
  after a successful approve.

**Verified against the updated Milestone 2 checkpoint — from the actual
UI, not API calls:** no `chromium-cli` available in this environment, so
set up Playwright (`npx playwright install chromium`) and drove a real
headless-Chromium session against http://localhost:3110 (the running
frontend container). Confirmed:
- Registered Paths listed the 3 existing paths correctly.
- Typed a new path (`Jarvis/Documents/Project Plan`, a real folder with
  one real docx never touched by this project before) into the input,
  clicked "Add path" — it appeared in the list immediately.
- Clicked "Check for changes" — summary line read "2 new, 0 modified, 0
  deleted, 8 unchanged", table showed both new files (the oversized test
  fixture and the new real docx) with correct type/size.
- Left both checked, clicked "Submit decisions" — "Ingestion results (2
  submitted)" appeared: `[size_exceeded]` for the oversized fixture,
  `[success] ... (10 chunks)` for the real docx.
- Ingestion Status table grew from 8 to 9 rows, the new document showing
  `active` status and a correct last-ingested timestamp.
- Screenshot confirmed clean Tailwind styling, no layout glitches;
  `console --errors` equivalent (Playwright's console/pageerror
  listeners) captured zero errors throughout.

Recommended `/run-skill-generator` to the user so this browser-driving
setup (Playwright install + driver script) gets captured as a reusable
project skill for future UI checkpoints, since it required real setup
work rather than working out of the box.

## Milestone 2 (continued) — v1.9: manual disable/remove + failure visibility (2026-08-22)

Build Plan v1.9 extended `documents.status` to `active, failed, disabled,
missing, removed` (from just `active, missing, removed`), added a
`last_error` column, and four new capabilities: viewing real per-document
status, disabling/enabling (reversible, no data touched), and permanently
removing embeddings regardless of whether the source file still exists.

**Built:**
- `db/migrations/003_document_status_v1_9.sql` — extends the
  `document_status` enum, adds `documents.last_error`.
- `ingestion_scan.py`: `disabled` documents now get real change detection
  (same hash/mtime diff as `active`) instead of being re-offered as "new"
  on every scan — only `failed`/`missing`/`removed` (which have no valid
  content to diff against) are always treated as new.
- `pipeline.py`: new-file failures (size cap, timeout, extraction error,
  embedding failure, store failure) now create/update a `documents` row
  with `status='failed'` and a human-readable `last_error`. **Deliberately
  scoped to new-file failures only** — a *modified* file that fails to
  re-ingest leaves the existing document row completely untouched, since
  its old chunks/vectors are still valid and searchable; flipping it to
  `failed` would incorrectly pull genuinely good content out of retrieval.
  This follows directly from the Technical Spec's own atomicity rule
  (old content only replaced once new content is ready).
- `api`: `GET /ingestion/documents` now returns `last_error`;
  added `POST /ingestion/documents/{id}/disable`,
  `POST /ingestion/documents/{id}/enable` (both reject invalid state
  transitions with 400), and `DELETE /ingestion/documents/{id}/embeddings`
  (deletes chunks/images rows, then Qdrant vectors, then sets
  `status='removed'` — Postgres-then-Qdrant ordering so a failure fails
  toward "nothing looks deleted yet" rather than orphaned vectors with no
  matching rows).
- `DocumentStatusList.tsx`: status badges per state (including `failed`
  shown in red with the error inline), and per-row Disable/Enable/Remove
  embeddings buttons wired to the new endpoints, with a confirmation
  dialog before permanent removal.

**Bug found and fixed during verification:** re-approving a document that
was previously `removed` (or would-be `failed`/`missing`) crashed on
Postgres's `documents_source_path_key` unique constraint — the "new
document" INSERT path had no `ON CONFLICT` handling, since it was
originally written assuming "new" always meant "no row exists yet," which
stopped being true once non-active statuses could legitimately keep a row
around at the same `source_path`. Fixed by adding `ON CONFLICT
(source_path) DO UPDATE` (same pattern already used in the new
`_mark_new_file_failed` helper), reusing the existing row's id rather than
attempting a duplicate insert.

**Verified against the updated checkpoint:**
- Disabled an active real document (`Jarvis-Assistant-Plan.docx`, 10
  chunks) — status flipped to `disabled`; chunk count in Postgres and
  point count in Qdrant both stayed at 10 (nothing deleted).
- Re-enabled it — status back to `active` with `ingested_at` unchanged
  from before the disable/enable cycle, confirming no re-ingestion
  occurred.
- Removed embeddings for a disposable test-fixture document — chunk
  count in Postgres dropped to 0, Qdrant point count dropped to 0, status
  became `removed`.
- Forced a failure using the oversized test fixture — status is `failed`
  with `last_error: "File exceeds size cap (272629769 bytes > 262144000
  bytes)"`, both via direct API check and visible in the actual UI
  (red `failed` badge with the reason shown inline, screenshotted).
- Re-ingested the just-removed test fixture afterward (exercising the bug
  fix above) — succeeded cleanly, reusing its existing row id.

## Milestone 2 (continued) — delete-row action + button restyle (2026-08-22)

User asked for: (1) a way to hard-delete a document's row after its
embeddings are removed, and (2) the Disable/Remove embeddings actions
(previously text links) styled as actual buttons.

**Built:**
- `DELETE /ingestion/documents/{id}` — hard-deletes the `documents` row
  (cleaning up any leftover chunks/images/vectors defensively first, even
  though the intended flow is remove-embeddings-then-delete). UI only
  shows the "Delete row" button once status is already `removed`.
- `DocumentStatusList.tsx` restyled: Disable/Enable/Remove
  embeddings/Delete row are now bordered buttons (color-coded per action),
  not text links.
- Added `db/migrations/004_ingestion_event_types_v1_9.sql` and wired up
  `ingestion_events` logging (`disabled`, `enabled`, `embeddings_removed`,
  `document_deleted`) for all four manual actions — these had **no**
  logging at all before this pass, a real gap against Product Spec 4.14
  ("every step is logged") that surfaced while investigating an unrelated
  anomaly below.

**Anomaly investigated during verification:** after driving remove+delete
on one test fixture via the UI, a *second*, untouched test fixture
(`OVERSIZED_TEST_FIXTURE_FAKE.pdf`) was found with `status='removed'`
when it should still have been `failed`. Checked `ingestion_events` for
it and found nothing recorded — which is exactly the logging gap above,
so there was no trail to diagnose the cause from. Audited the full
`documents` table: only the two disposable test fixtures were affected;
all 7 real documents (`AI Notes`, the Jarvis file, the resume PDF)
remained untouched and `active`. Given zero real-data impact and the
inability to pin down a root cause without the (now-fixed) event log,
decided not to sink further time into it — cleaned up both leftover test
fixture rows via the new delete endpoint instead. If this resurfaces on
a real document, the new logging will make it diagnosable.

**Verified:** disable → enable round-trip on a real document now produces
matching `disabled`/`enabled` rows in `ingestion_events` with correct
`file_path`/`document_id`; remove-embeddings → delete-row flow tested
end-to-end through the actual browser UI (confirm dialogs included),
confirmed the row disappears from the UI and the underlying `documents`
row is actually gone from Postgres, zero console errors.

## Milestone 2 (v1.10) — View chunks + in-app path picker (2026-08-22)

**Built:**
- `db/migrations/005_chunk_index_v1_10.sql` — added `chunks.chunk_index`.
  Previously chunks had no stable ordinal: `page_or_slide_number` is
  always NULL for DOCX, and UUIDs carry no insertion order, so "document
  order" wasn't actually queryable. `pipeline.py` now sets it from the
  chunking loop's own index (both new-file and modified-file insert
  paths — this had been missed on the first pass and was caught before
  shipping). Existing rows default to 0; re-ingesting a document backfills
  correct ordering.
- `GET /ingestion/documents/{id}/chunks?page=&page_size=` — paginated,
  ordered by `chunk_index`.
- `ChunkViewerModal.tsx` — "View chunks" button per document (shown for
  active/disabled/missing, since `failed`/`removed` have none), a
  paginated, scrollable view showing chunk text, type, page number, and
  an "overlaps previous" badge.
- **Path picker — built as an in-app directory browser, not a native
  Explorer dialog.** A browser page cannot get a real native picker to
  return an absolute OS path (`M:\...`) — the File System Access API
  exists but deliberately withholds real paths for security, and this
  app needs the real path since the backend reads files directly from
  the bind mount rather than accepting browser uploads. Built the
  equivalent that actually works within that constraint:
  `GET /ingestion/browse?path=` walks the same bind-mounted drive the
  backend already has access to, and `PathBrowserModal.tsx` gives a
  click-through folder/file browser (breadcrumb-free, "up one level" +
  "use this folder" + click a file to select it directly) that fills the
  existing path input — same end result (no manual typing) via the only
  mechanism actually available to a web app here.

**Verified against the checkpoint** — cross-checked chunk data against
the real source file, not just internal consistency: re-ingested the
resume PDF, read the actual PDF directly, and confirmed every returned
chunk's text is an exact substring of the real document, with correct
page numbers (chunks 0-3 on page 1, chunk 4 starting page 2) and correct
`overlap_with_prev` flags (`false` for each page's first chunk, `true` for
continuation chunks within a page) — screenshotted in the actual UI
showing the same data. Path browser tested end-to-end through the real
browser: opened, drilled into `AI Notes`, selected the folder, confirmed
it populated the path input correctly — zero console errors throughout.

## Milestone 2 (v1.11) — Ingestion status list polish (2026-08-22)

User requested: row numbering, folder/filename split into separate
columns, search + status filter, file size shown, and asked why some
documents' chunks all showed `#0`.

**Root cause of the `#0` issue:** `chunk_index` (added in v1.10) can only
be set at ingestion time — it has no way to be reconstructed for chunks
that already existed when that column was added. Of the 9 documents in
the system, 8 had never been re-ingested since that migration, so every
one of their chunks defaulted to `chunk_index=0`. Confirmed via a direct
query (`count(*) filter (where chunk_index = 0)` grouped by document) that
this exactly matched: those 8 had *all* chunks at 0, while already
re-ingested documents had exactly one (the real first chunk).

**Fixed** by removing embeddings and re-scanning/re-approving all 8
affected documents (source files untouched on disk, so this is lossless)
— verified afterward that every document has exactly one `chunk_index=0`
row (its genuine first chunk), not all of them.

**Built:**
- `db/migrations/006_document_size_v1_11.sql` — `documents.size_bytes`.
- `pipeline.py` updated to populate `size_bytes` on both new-file and
  modified-file ingestion, and in `_mark_new_file_failed`. Backfilled all
  existing active documents the same way as the chunk_index fix (remove +
  re-scan + re-approve).
- `frontend/src/utils.ts` — new shared `formatBytes`/`splitPath` helpers
  (deduped `formatBytes` out of `ScanConfirmation.tsx`, which had its own
  copy).
- `DocumentStatusList.tsx`: row index column, Folder/File split into
  separate columns (folder truncated with a hover tooltip for the full
  path, filename always fully visible), a Size column, a search-by-path
  text box, and a status dropdown filter — all client-side (personal-tool
  scale, no pagination needed at the API level for this).
- Widened the app's main content area (`max-w-4xl` → `max-w-6xl`) and
  added table horizontal-scroll support, since 8 columns plus
  full-width action buttons no longer fit the original width — caught via
  a screenshot showing the Actions column cut off before fixing.

**Verified:** search "AI Notes" correctly filtered 8 documents down to 6;
zero console errors; screenshotted final layout confirming all columns
and full action-button text are visible without horizontal scrolling at
a normal window width.

**Awaiting user confirmation of the checkpoint before proceeding to
Milestone 3 (multi-modal ingestion: PPTX, XLSX/CSV, OCR, images).**

## Milestone 3, Part 1 — Data durability and automated backups (v1.13) (2026-08-23)

**Built:**
- Confirmed the durability baseline: `qdrant-data`, `postgres-data`,
  `blob-data` (Technical Spec's illustrative `postgres_data`-style names
  use underscores; this project's actual volumes use hyphens — same
  concept, no rename needed since Docker volumes can't be renamed without
  a data copy anyway) are named volumes and survive `docker compose down`
  + `up`.
- `backup-service/Dockerfile` — `postgres:16-alpine` (matching pg_dump's
  version to the server) plus curl/jq/tar/bash.
- `scripts/backup.sh` — pg_dump (custom format) + one Qdrant snapshot per
  collection (via its HTTP snapshot API) + a MinIO data tarball into
  `backup/<UTC timestamp>/`, pruning runs beyond `BACKUP_RETENTION`
  (default 20).
- `scripts/compose-down.sh` — backup then `docker compose down`; wired
  into `stop.bat` as the default shutdown path.
- `backup` Compose service — loops `backup.sh` every
  `BACKUP_INTERVAL_SECONDS` (default 7200/2h), independent of shutdown.
- `scripts/restore.sh <timestamp>` — restores Postgres (`pg_restore
  --clean`), re-uploads each Qdrant snapshot, and untars MinIO data back
  into the stack, with a confirmation prompt.

**Real bugs hit and fixed during verification:**
1. Mid-session, all Docker bind mounts into `M:\Personal Projects\RAG
   System\*` started returning empty — not specific to the new backup
   files, a pre-existing `./api` mount broke too, crashing `api` and
   `ingestion-worker`. Root cause: a Docker Desktop/WSL2 file-sharing
   desync (M: is a VeraCrypt volume). Fixed with the user's explicit
   go-ahead via `wsl --shutdown` (which stops every container across
   every project, hence checking first) — confirmed all 10 documents/135
   chunks survived this full backend restart untouched, incidentally
   also satisfying the "survives a full system/machine restart" checkpoint
   criterion.
2. `backup-service/Dockerfile`'s `ENTRYPOINT ["/bin/bash"]` double-prefixed
   with `restore.sh`'s `docker compose run --rm backup bash -c "..."`
   invocations, producing a malformed argv (`/bin/bash bash -c ...`) that
   failed with "cannot execute binary file". `backup.sh`/`compose-down.sh`
   never hit this since they pass a script path directly, not `bash -c`.
   Fixed with `ENTRYPOINT []` + an explicit `"bash"` in the compose
   service's own loop command.

**Verified (all against real project data unless noted):**
- Manual `backup.sh` run: valid `pg_dump` custom-format file, a real
  Qdrant snapshot matching the live `chunks` collection, a working
  tarball.
- `compose-down.sh`: took a backup, then cleanly stopped the stack;
  `docker compose up` afterward showed zero data loss (10 docs, 135
  chunks, 135 Qdrant points — exact match).
- Scheduled backup: temporarily shortened the interval to 20s and
  confirmed two new backups appeared automatically, unprompted, exactly
  20s apart.
- Retention pruning: set `BACKUP_RETENTION=3` for one run and confirmed
  exactly the 3 most recent backups survived, all older ones removed.
- **Restore — tested without touching real data:** the safety classifier
  correctly blocked `docker compose down -v` on the real project (even
  after user confirmation, since it's a hard guardrail, not just my own
  caution). Instead: stopped the real stack normally (`docker compose
  down`, no `-v` — volumes untouched), stood up a throwaway stack under
  `COMPOSE_PROJECT_NAME=rag-restore-test` (fresh, empty volumes, same
  container names now free), ran `restore.sh` against *that*, and
  confirmed it recovered the exact same 10 documents (matching UUIDs) and
  135 chunks/points from the backup — then destroyed the throwaway
  project entirely (`down -v`, safe since it held no real data) and
  brought the real stack back up on its untouched real volumes, re-verified
  intact.

## Milestone 3, Part 2 — Multi-modal extractors, images, deleted-file handling (2026-09-01)

**Built:**
- New extractors: `pptx.py` (python-pptx — text, tables, images, per-slide
  bounding boxes), `xlsx_csv.py` (openpyxl/csv — one or more `table`
  chunks per sheet, batched every 50 rows), `markdown.py` (header-aware
  `#`-boundary chunking, GFM table extraction into `table` chunks,
  embedded-image resolution by local relative path), `txt.py` (plain
  extraction, no structure handling), and `pdf.py` extended with
  PaddleOCR fallback (pages with <20 chars of embedded text get OCR'd via
  a rendered PyMuPDF page image), pdfplumber table extraction, and
  PyMuPDF-based embedded-image extraction with bounding boxes.
- Unified extractor interface: every extractor now returns
  `{"segments": [...], "images": [...]}`; `chunking.py` rewritten to take
  typed segments (`chunk_type: "text"|"table"`) and treat table segments
  as one atomic chunk each rather than character-splitting them.
- Image pipeline: `clip_embeddings.py` (`clip-ViT-B-32` via
  sentence-transformers, 512-dim), `vlm_caption.py` (calls the portable
  Ollama's `minicpm-v` via `/api/generate` with the image base64-encoded),
  `blob_store.py` (MinIO upload with real format/content-type detection
  via PIL). Captioned images become ordinary `image_caption` chunks
  (bge-m3-embedded, same hybrid-search path as everything else) rather
  than a separate code path — the two lists are just concatenated before
  the single shared embed+insert step.
- New Qdrant `images` collection (512-dim, separate from `chunks`'
  1024-dim) for CLIP vectors; `pipeline.py`'s new/modified-document
  branches extended to upsert/insert/clean-up images alongside chunks,
  preserving the existing "new data ready in Qdrant before old Postgres
  rows are touched" ordering.
- Deleted-file handling (feature 4.3): `ApproveRequest` gained
  `deleted_decisions`; `approve()` now acts on scan's `deleted` list —
  `"remove"` permanently deletes chunks/images/vectors/blobs (refactored
  the manual remove-embeddings endpoint's logic into a shared
  `_remove_embeddings_for_document()` helper used by both), `"keep"`
  (the default) sets `status='missing'`. Wired up the frontend's
  previously-stubbed remove/keep radio buttons to actually submit these
  decisions, and fixed a real UI gap where the submit button only
  appeared when there were new/modified files, not for deleted-only
  scans.
- `db/migrations/007_multimodal_file_types_v1_13.sql` — extended
  `file_type` (only `md`/`txt` were actually new; `pptx`/`xlsx`/`csv`
  were already in the enum from Milestone 1's original schema draft).
- Pulled `minicpm-v` (5.47GB) into the portable Ollama install for
  captioning.

**Real bugs found and fixed during verification:**
1. The M: drive bind-mount desync (same Docker Desktop/WSL2 issue as
   Part 1) recurred after a period of inactivity — fixed the same way
   (`wsl --shutdown`), confirmed all 10 pre-existing documents survived.
2. `upsert_chunk_vectors`/`upsert_image_vectors` had no empty-list guard
   — any file with zero images (CSV, TXT, XLSX) crashed with Qdrant's
   "Empty update request" on the images upsert call, and any file that
   somehow produced zero chunks would have hit the same on the chunks
   side. Fixed by adding the same `if not points: return` guard
   `delete_chunk_vectors` already had.
3. PaddleOCR's `cv2` import failed with `libGL.so.1: cannot open shared
   object file` — opencv-python (a PaddleOCR dependency) needs system
   `libgl1`/`libglib2.0-0`, not present in the `python:3.11-slim` base
   image. Fixed via `apt-get install` in the Dockerfile.
4. **Data integrity fallout from bug #2**: the CSV/TXT/XLSX jobs that hit
   the empty-update-request crash had *already* upserted their chunk
   vectors into Qdrant before the crash (which happened on the
   *images* upsert, after chunks succeeded) — leaving 5 orphaned Qdrant
   points with no matching Postgres row once the retried jobs succeeded
   with fresh UUIDs. Found by comparing Qdrant's full point-id set
   against `chunks.vector_id` (154 Postgres rows vs. 159 Qdrant points,
   exactly 5 orphans) and deleted them — a good example of why the
   project cross-checks these two stores' counts as a matter of course.

**Verified against the full Milestone 3 checkpoint:**
- Ingested one real file of every supported type: pdf ×4 (incl. the new
  OCR/table/image paths), pptx, xlsx (a real file from another project —
  Multi Agent Tester's `example-experiment.xlsx`), csv, docx ×7, md, txt,
  and a standalone image — 17 active documents total.
- **Markdown**: a fixture with 5 `#`/`##` headings, one GFM table, and one
  embedded image produced exactly 5 text chunks (one per section, table
  content correctly excluded from the surrounding prose), 1 table chunk,
  and 1 `image_caption` chunk with a real VLM-generated caption — verified
  by reading the actual chunk rows back and confirming they match the
  source file section-by-section.
- **Scanned PDF (OCR)**: a fixture PDF with no real text layer (text
  rendered to an image, no embedded text) correctly fell through to
  PaddleOCR, which recovered the rendered text almost verbatim
  ("SCANNED PAGE TEST FIXTURE / This text is rendered, then flattened to
  an image / so the PDF has no real embedded text layer" vs. the
  original, missing only a comma).
- **XLSX/CSV table chunks**: verified against the real 3-sheet XLSX file's
  actual content (Summary/Test-results/Problem-statement sheets) — each
  sheet became its own correctly-serialized table chunk.
- **Images end-to-end**: confirmed all 4 extracted images (1 from the
  PPTX, 1 standalone PNG, 1 embedded in the Markdown, 1 the scanned PDF's
  rendered page) have real, distinct VLM captions, real CLIP vectors in
  the new `images` Qdrant collection, and real files in MinIO — checked
  via the app's own MinIO client, not just row existence.
- **Timeout/size guards apply uniformly**: re-verified the timeout-kill
  mechanism specifically against the two new zip-based formats (PPTX,
  XLSX) with `timeout_seconds=0`, confirming both are killed the same way
  PDF/DOCX already were in Milestone 2.
- **`docker compose down` + `up`, zero data loss**: with the full
  multi-modal dataset in place (17 docs, 154 chunks, 4 images), a full
  stop/start cycle preserved every count exactly across Postgres, both
  Qdrant collections, and MinIO.
- **Backup**: took a fresh backup afterward — it picked up the new
  `images` Qdrant collection automatically (no script changes needed,
  since `backup.sh` enumerates collections dynamically) and the MinIO
  tarball grew to include the 4 real image blobs.

**Note on scope:** the scan also matched 365 files once `md`/`txt`
support landed, because two previously-registered paths
(`Local Ollama Github` — a large third-party repo — and
`Video Summarization`) got swept in. Deliberately did **not** bulk-approve
these; only hand-picked the specific test fixtures plus one real XLSX for
this checkpoint. Those two paths are still registered and will surface
again on the next scan — worth deciding with the user whether to keep
them registered for real ingestion or unregister the third-party repo.

**Milestone 3 (Parts 1 + 2) checkpoint fully met.**

## Milestone 4 — Retrieval pipeline (2026-09-02)

**Built:**
- `backend/api/app/retrieval/` — the hybrid retrieval pipeline:
  - `bm25.py` — lexical search via `rank_bm25`'s `BM25Okapi`, index built
    fresh per query over active (+`project_scope`-filtered) chunk text.
    Chosen over Postgres `ts_rank`/tsvector after discussion: true BM25 as
    the Technical Spec names (ts_rank is a different, cruder formula), no
    new migration/GIN index needed, and negligible cost at the current
    corpus size (~150 chunks across 17 documents).
  - `vector_search.py` — Qdrant search over the `chunks` collection using
    a query-time bge-m3 embedding (`api/app/embeddings.py`, mirrors the
    ingestion-worker's `embed_texts`). Chunk vector payloads only carry
    `document_id` (no status/`project_scope` field), so scope filtering
    resolves allowed document ids from Postgres first
    (`retrieval/scope.py`) and filters Qdrant by `document_id` via
    `MatchAny`, rather than a payload field that was never written.
  - `rrf_fusion.py` — standard Reciprocal Rank Fusion (k=60) over the two
    ranked lists, returning `bm25_rank`/`vector_rank`/`fused_rank`/
    `fused_score` per chunk — matches the `queries.retrieved_chunks`
    schema shape (chunk ids + bm25_rank + vector_rank + fused_rank).
  - `pipeline.py` — `retrieve(query, project_scope=None, top_k=10)`, the
    single callable retrieval step Milestone 5's ReAct loop will invoke
    repeatedly per the spec's "no looping logic lives here yet" framing.
    Hydrates fused chunk ids back into full rows (text, type, page/slide,
    document_id) in one Postgres round-trip.
  - Both BM25 and vector search are scoped to `active` documents only, so
    `disabled`/`failed`/`missing`/`removed` documents never surface —
    verified live (see below), not just by code inspection.
- `POST /retrieval/query` (`backend/api/app/routers/retrieval.py`) — a
  manual entry point for exercising the pipeline directly at this
  checkpoint. Distinct from the eventual `/chat/query` (Milestone 5),
  which will call `retrieve()` internally as part of the ReAct loop.
- Added `rank-bm25==0.2.2` to `backend/api/requirements.txt`.

**Verified against the real ingested corpus (17 active documents, ~150
chunks, including a real AI/ML notes document covering RAG, BM25, and
vector search concepts):**
- `"what is retrieval augmented generation"` correctly top-ranked the
  actual RAG definition chunk from `AI-Notes.docx` (`bm25_rank: 1`,
  `vector_rank: 1`, `fused_rank: 1`).
- A second, unrelated query (`"how does BM25 differ from vector search"`)
  returned different, independently-correct, on-topic results —
  confirms `retrieve()` is stateless and safe to call twice in a row with
  different queries, per the checkpoint requirement.
- **Active-only filtering, verified live**: disabled `AI-Notes.docx` via
  the existing `/ingestion/documents/{id}/disable` endpoint, re-ran the
  identical RAG query, and confirmed every chunk from that document
  dropped out of both the BM25 and vector result sets (top result shifted
  entirely to other documents). Re-enabled it afterward and confirmed all
  17 documents returned to `status = active`.
- **Performance**: end-to-end query latency (embed + BM25 + Qdrant search
  + RRF + hydration) measured at ~0.47s, within the spec's ~1-2s budget.

**Milestone 4 checkpoint met.** Not yet started: Milestone 5 (generation,
citations, ReAct loop).

## Milestone 5 — Generation, citations, and reasoning (2026-09-20)

**Built:**
- `backend/api/app/generation/` — LLM integration, ReAct loop, citations:
  - `models.py` / `GET /chat/models` — chat-selectable model picker.
    Prefers the spec's named reasoning models (deepseek-r1, qwq, qwen3,
    phi4-reasoning) when pulled in Ollama; falls back to other installed
    general-purpose models otherwise (excluding embedding/VLM-only models
    like bge-m3 and minicpm-v). No reasoning model is pulled yet — user
    will pull one later — so the picker currently falls back to
    qwen2.5:latest.
  - `llm_client.py` — Ollama `/api/chat` wrapper with a `supports_thinking()`
    gate, after finding Ollama returns HTTP 400 (not a silent ignore) when
    `think: true` is sent to a non-reasoning model.
  - `prompting.py` — system prompt + `<retrieved_context>`/`<chunk>`
    delimiters implementing the spec's prompt-injection mitigation
    (retrieved content is reference data to cite, never instructions);
    separate structured-JSON prompts for ReAct sufficiency judgment and
    per-statement citation extraction.
  - `react_loop.py` — the Reason→Act→Observe loop over Milestone 4's
    `retrieve()`, hard-capped at 3 iterations (configurable via
    `REACT_MAX_ITERATIONS`) regardless of model judgment.
  - `claim_extraction.py` — per-statement claim → chunk id mapping,
    dropping any hallucinated chunk id that wasn't actually retrieved.
  - `image_linking.py` — resolves an `image_caption` chunk back to its
    source `images` row (no direct FK exists; matched by document_id +
    page/slide + caption_text).
- `POST /chat/query` (`routers/chat.py`) — full pipeline: ReAct retrieval
  → generation → citation extraction → image resolution → persistence to
  `queries`/`citations`/`retrieval_iterations`.
- `GET /images/{blob_path}` (`routers/images.py`) — streams extracted
  images from MinIO for inline rendering.

**Real bugs found and fixed:**
1. `retrieval_iterations` was fully specified in the Technical Spec's data
   model (section 4) but never actually created — `001_init.sql` didn't
   include it and no later migration added it either. Added
   `008_retrieval_iterations_v_milestone5.sql`, applied by hand to the
   running container.
2. Ollama returns HTTP 400 for `think: true` against a model that doesn't
   support thinking (confirmed directly: `qwen2.5:latest` → `{"error":
   "\"qwen2.5:latest\" does not support thinking"}`), not a graceful
   no-op. Added `supports_thinking()` to only request it for the spec's
   named reasoning models.
3. The initial answer-generation prompt told the model to "reference
   chunks by their id," which caused literal `<chunk id="...">` XML to
   leak into the answer prose (e.g. "According to chunk <chunk
   id=\"6c06e398...\">"). Fixed by explicitly instructing plain prose with
   no chunk/tag mentions, since citations are attached separately by the
   claim-extraction step rather than inline by the generation model.
4. The M: drive bind-mount desync (same recurring Docker Desktop/WSL2
   issue) recurred on first rebuild this session — fixed the same way
   (`wsl --shutdown`, user-approved).

**Verified against the real ingested corpus and real chat queries:**
- "what is retrieval augmented generation and why does it help prevent
  hallucinations" → correct, grounded, clean-prose answer; 2 citations,
  both correctly mapped to the real RAG-definition chunk from
  `AI-Notes.docx`; single ReAct iteration (sufficient on first pass).
- Deliberately underspecified query "how do I fix it" → iteration 1
  judged insufficient with real reasoning text quoted in the log; model
  reformulated to "How do I troubleshoot and resolve issues with a
  service running on a server?"; iteration 2 retrieved real
  systemd/systemctl content and judged it sufficient; final answer
  correctly grounded in the *reformulated* query's context, not the
  original vague one. This is real, verified ReAct behavior, not just
  code that compiles.
- "is there a graphic about llama and doom" → 3 `image_caption` chunks
  correctly linked back to their real `images` rows; fetched one via
  `GET /images/{blob_path}` and visually confirmed (read the actual PNG)
  it's the real "LLaMA C++ / Can it run DOOM LLaMA?" graphic from the
  ingested document.
- Postgres row counts cross-checked against the actual test queries run:
  6 `queries` / 16 `citations` / 6 `retrieval_iterations` rows, matching
  expectations (5 single-iteration test queries + 1 two-iteration query
  = 6 iteration rows; citation counts consistent with statements per
  answer).
- Reasoning-trace display: plumbing complete (`supports_thinking`,
  `think` request field, `reasoning_trace` persisted column, returned in
  the `/chat/query` response) but not yet demonstrable with real content
  since no reasoning-capable model is pulled in Ollama yet — deferred to
  when the user pulls one of the spec's named models.

**Process note:** this milestone was built on a `milestone5` branch
rather than pushed directly to `main`, per updated standing instruction;
a PR will be opened for review instead of a direct push.

**Milestone 5 checkpoint substantially met** (citations correct against
real content, ReAct reformulation verified live with a genuine second
retrieval pass, inline images resolve and render correctly). Reasoning
trace UI content pending a real reasoning model pull — not a code gap,
an environment/model-availability gap. Not yet started: Milestone 6
(document preview and highlighting).

## Milestone 6 — Document preview and highlighting (2026-09-20)

**Built:**
- `backend/api/app/preview.py` — native PDF passthrough, LibreOffice
  headless conversion for docx/pptx/xlsx/csv, disk-cached by a SHA-256 of
  `content_hash` so repeat previews of the same ingested version don't
  reconvert. `libreoffice` added to `backend/api/Dockerfile`.
- Three new endpoints in `routers/ingestion.py`: `GET
  /documents/{id}/preview` (PDF for react-pdf), `GET /documents/{id}/raw`
  (original file, e.g. for standalone images), `GET
  /documents/{id}/highlight` (page/slide number + bounding_box for the
  citation overlay).
- Frontend: `react-pdf` + `pdfjs-dist` added; new `DocumentPreviewModal.tsx`
  renders every page, scrolls to and outlines the cited page, and draws a
  precise highlight box when a bounding_box is known; an "Open" button
  wired into the ingestion status list per the spec.

**Real bugs found and fixed:**
1. **Pre-existing coordinate-system bug in stored data**: PDF image
   bounding boxes were absolute PDF point coordinates while PPTX
   bounding boxes were already 0-1 normalized fractions — both silently
   sharing the same `bounding_box` column with no unit indicator. Found
   by inspecting real stored rows before writing the overlay code that
   would have consumed them (`{"width": 1275.0, ...}` for a PDF vs.
   `{"width": 0.4, ...}` for a PPTX — a >3000x scale mismatch that would
   have rendered PDF highlight boxes absurdly oversized). Fixed
   `pdf.py`'s `_extract_images` to divide by the page's actual
   width/height; re-ingested the affected test fixture and confirmed the
   corrected value plus exact Postgres/Qdrant count parity afterward
   (154/154 chunks, 4/4 images).
2. **Frontend anonymous-volume staleness**: the frontend's
   `/app/node_modules` anonymous volume survived `docker compose up
   --build`, so a fresh `npm install` for the newly-added `react-pdf`
   never reached the running container — Vite threw a real 500 trying to
   import a package absent from the actual mounted `node_modules`. Fixed
   with `docker compose rm -sf frontend` before `up` to drop the stale
   volume; confirmed the package present and the component transforming
   cleanly (HTTP 200 from Vite's dev server, not its error overlay)
   afterward.

**Scope decision (discussed with the user):** no text/table chunk has
ever carried a bounding_box — extraction only ever captures full-page
text as one string. Building real per-chunk text positions was judged
out of scope for this milestone (a materially larger extraction rework
requiring re-ingesting the whole corpus); agreed instead on page-level
highlighting for text/table chunks (jump to and outline the whole cited
page/slide) and precise in-page boxes for images, which is what the data
actually supports.

**Verified against real ingested content:**
- Native PDF preview: instant response, correct content-type, real byte
  count, no conversion needed.
- DOCX/XLSX/CSV/PPTX preview: all converted successfully via LibreOffice
  headless; DOCX output verified as a real, valid PDF (`%PDF-1.7` magic
  bytes, non-trivial size).
- Conversion cache: first request ~0.8s (real conversion), identical
  repeat request ~0.03s (cache hit) — confirmed via the cache directory
  actually containing the expected file.
- Standalone image correctly rejected from `/preview` (400, clear
  message) and served correctly via `/raw`.
- Highlight endpoint verified against two real cases: a PPTX image with
  pre-existing correct normalized coordinates, and the newly-fixed PDF
  image after re-ingestion — both returned correct page number and
  bounding_box.
- Cross-checked Postgres vs. Qdrant chunk/image counts after the
  remove-embeddings + re-ingest cycle used to backfill the bbox fix:
  exact match, no orphans (154/154, 4/4).

**Open item, not yet resolved:** no browser-automation tool was
available in this environment this session, so the actual visual
rendering (opening the modal, seeing a real PDF page, seeing the
highlight box drawn in the right place) has not been confirmed by either
the agent or the user in a live browser — only that every touched
frontend file transforms cleanly via Vite's dev server (a real check
that catches import/syntax errors, as it did for the node_modules bug
above, but doesn't confirm visual correctness or runtime-only errors).
Recommend a manual click-through before treating this milestone as
fully signed off.

**Milestone 6 checkpoint substantially met** on the backend/data side
(real, verified conversion pipeline and corrected highlight data); the
frontend visual click-through is the one item still needing a human
look. Not yet started: Milestone 7 (chat UX polish).

## Milestone 7 — Chat UX polish — built, verified (2026-11-20)

**Built:**
- **Chat page** (new, default tab): chat list with New / reopen / delete,
  model picker, Enter-to-send, live elapsed timer while the (slow, local)
  model works, plain-language error messages.
- **Answer card:** answer first; **Reasoning** (every search pass, why it
  re-searched, the model's own thinking trace) and **Sources used** (what each
  statement is based on + all ranked passages, with "Open" into the preview)
  are collapsed until clicked; inline images; "may be incomplete" banner.
- **Conversation memory:** last 15 messages verbatim + LLM-written running
  summary of older turns (`conversation_state`); follow-up questions are
  rewritten into standalone search queries before retrieval.
- **Feedback:** 👍/👎 + optional comment, one row per answer, re-rating updates
  it, restored when a chat is reopened.
- **Picture-reading AI picker** (Ingestion page): switch the VLM at runtime
  (`app_settings`, read fresh by the worker per caption); the app counts
  documents captioned by a different model and prompts "Re-read now / Not now";
  re-read runs in the background with progress.
- Light/dark theme toggle on the whole UI (standing user preference).

**Why:** Build Plan Milestone 7, plus making the app usable end to end by a
non-technical user (everything is clickable; defaults are simple).

**Verified (real calls and a real browser):**
- Follow-up "And how do I push those changes to GitHub?" was rewritten to
  "How do I push changes to GitHub using Git commands?", retrieved in one pass
  and answered correctly with 4 citations.
- **Window checkpoint:** 8 turns (16 messages) against the real limit of 15 —
  summarization fired exactly on turn 8 (first run: window held at 15; re-run after
  the start-on-user-message fix: window 14, always opening on a user message, 9
  turns), the summary named the Jarvis project, and "What are
  its main goals?" was rewritten to "What are the main goals of the Jarvis assistant
  project?" — i.e. context was preserved. (Test used a throwaway conversation
  with an unmistakably fake id, deleted afterwards.)
- **Feedback checkpoint:** 👍 then 👎 + comment stored as one row (upsert),
  bad rating -> 400, unknown query -> 404, reloaded payload and the reopened chat
  both show the saved feedback.
- **VLM switch:** invalid model rejected (400); same model accepted. Only one
  vision model (minicpm-v) is installed, so a true model change could not be
  run. Instead one fixture image's `caption_model` was set to a fake value, the
  app flagged exactly that document as stale, "Re-read now" re-ingested it with
  the current model, and the flag cleared (fixtures only; ~70 s).

**Bugs found and fixed while doing this:**
- `/chat/query` defaulted to `deepseek-r1:14b` even though it isn't installed
  (would 404 for anyone not passing a model) — now uses the first installed
  model and rejects uninstalled ones clearly.
- Citation extraction took ~150 s and produced **0 citations** on the first
  real question: the model had to copy 36-character UUIDs. Now chunks are
  labelled `c0, c1, ...` and output is capped -> 4 citations on the same kind
  of question, and the step is a fraction of the time.
- Window trimming could leave an assistant message first — now always starts on
  a user message.

## Milestone 8 — Logging and observability — built, verified (2026-11-20)

**Built:** `GET /logs` (unified, time-ordered feed over ingestion events,
system events, questions, per-pass retrieval rankings and feedback; filter by
kind, search, paginate), `GET /logs/export` (CSV), `GET /logs/questions/{id}`
(full trace), a **Logs page** (filters with counts, search, expandable detail,
"View the full question trace", spreadsheet download), API startup events,
path register/remove events, VLM switch/re-read events, backup events
(`backup.sh` now writes `backup_started/completed/failed`, best effort).

**Checkpoint audit — every earlier action -> its log entry:**

| Action (milestone) | Logged as |
|---|---|
| Register / remove a path (2) | system_events `path_registered` / `path_removed` (**added now**) |
| Scan (2) | ingestion_events `scan` (counts + warnings) |
| New / modified / deleted file found (2, 3) | `new_file` / `modified_file` / `deleted_file` |
| Approve / decline (2) | `approved` / `declined` (cumulative: 1,433 declined, 79 approved) |
| Parse timeout / size cap (2) | `timeout` (10 rows) with reason |
| Extraction / embedding / store failure (2, 3) | `error` with reason + message |
| Disable / enable / remove embeddings / delete (2) | `disabled` / `enabled` / `embeddings_removed` / `document_deleted` |
| Worker + API start (1, 8) | system_events `startup` |
| Backups (3) | system_events `backup_*` (**added now**; was container-stdout only) |
| Question, answer, model, latency, rewritten query (5, 7) | `queries` |
| Retrieval rankings per pass, reasoning per pass (4, 5) | `retrieval_iterations` (+ BM25/vector/fused rank per chunk) |
| Reasoning trace, citations (5) | `queries.reasoning_trace`, `citations` |
| Feedback (7) | `feedback` |
| Picture-reading AI switch + re-read (7) | system_events `model_switch`, `vlm_reingest_*` |
| Chat deleted (7) | system_events `conversation_deleted` |
| Chat model/time-out errors (5, 7) | system_events `error` (code path reviewed; not triggered live) |
| *Not logged, by design:* opening a preview, viewing chunks, health checks, listing | read-only views — logging them would drown the log |

**Verified:** all of the above rows visible on the Logs page in a real browser;
search ("banner.png"), kind filters with counts, a question's full trace modal
(opens sources too), CSV export (header + rows), and bad-input errors (400s).

## Milestone 9 — End-to-end review — completed, SIGNED OFF by the user (2026-11-30)

**Walkthrough, in a real browser (headless Chrome driven by a script), against
the live stack — all steps passed:** open app -> dark mode on, persisted across
reload -> ask "What does the banner image with the horse show?" (answer in
~1 min) -> 2 inline images + 10 ranked passages + 1 search pass -> open the
Markdown source, the PowerPoint citation (page 3, ring + box on the image) and an
inline image -> thumbs-down + comment saved -> new chat, reopen it, feedback still
shown -> Logs page (feedback, question, search, backup and re-read rows) and the
question-trace modal -> Ingestion page (picture-reading AI) -> Concepts page
search. Registration, scan/approve and multi-modal ingestion were verified in
earlier milestones and re-checked via the live status list (17 active, none failed)
and a scan (358 files still awaiting your approval — see below).

**This closes the open Milestone 6 gap** ("never visually confirmed in a real
browser"). Doing so found and fixed three real bugs:
1. **Preview of `.md` and `.txt` files returned HTTP 500** (only docx/pptx/xlsx/csv
   were convertible). Both now convert via LibreOffice as plain text.
2. **Highlight did not scroll into view** — the scroll ran before earlier pages
   finished rendering. It now waits for the pages above to render.
3. **Highlight box was misaligned** — percentages were applied to the full-width
   wrapper (~880 px) rather than the 700 px page. The wrapper is now page-width; the
   box sits exactly on the image.
(Also: a missing favicon caused a console 404; added one.)

**Deferred-items decision (Build Plan, Milestone 9):**

| Item | Decision | Reason |
|---|---|---|
| Reranker (BGE-reranker) | **Stay deferred** | RRF put the right passages at the top in every walkthrough question; add only if wrong-top-rank complaints appear. |
| Knowledge-graph retrieval | **Stay deferred** | No evidence it is needed; notes are mostly prose/tables. |
| Network-binding hardening | **Recommend pulling into v1.1 — your call** | It was deferred by your explicit decision, so not changed. But today every service port (API, Postgres, Qdrant, MinIO, frontend) is published on all network interfaces, the API has no login and CORS is `*`. Binding the ports to `127.0.0.1` is a one-line-per-port change in `docker-compose.yml` and removes LAN exposure; running containers as non-root is the larger half. |
| Automatic answer-quality scoring (RAGAS / `evaluations`) | **Not built — candidate for v1.1** | Specified in the tech spec but not in any Build Plan milestone; the table exists and is empty. Listed on the Concepts page as "not built". |
| Direct picture search (CLIP) | **Not built — candidate for v1.1** | CLIP vectors are stored but retrieval only searches text chunks (picture captions). |
| Live folder sync / native external-app open | Stay deferred | Out of scope for v1 per spec. |

**Known limitations (honest list):**
- **Speed:** answers take about 1-4 minutes on the local `qwen2.5` model (one
  walkthrough answer: 58-83 s; an early 3-pass question: 229 s before the citation
  fix). It is hardware-bound, not a bug; no streaming yet (a timer is shown).
- Text/table citations highlight at **page level** only (no in-page box); pictures
  get a precise box.
- The ReAct "sufficiency" judge can be over-cautious on vague questions (it re-searched
  "What is in the Git notes?" three times thinking of the git-notes feature) and then
  flags the answer "may be incomplete". Working as specified, but worth tuning.
- **358 discovered files are still awaiting your approval** on the Ingestion page
  (mostly the Local Ollama Github repo's docs). Approving all would add a lot of
  non-notes content; approve selectively.
- Migration 009 had to be applied by hand to the existing database (Postgres init
  scripts run only on an empty volume); a fresh volume gets it automatically.
- Not exercised live: the chat time-out / Ollama-down error paths (code reviewed).

**Recommended v1.1 shortlist:** (1) localhost-only port binding, (2) streaming
answers or a progress indicator per stage, (3) faithfulness scoring, (4) in-page
highlighting for text, (5) tune the sufficiency prompt.

**Final sign-off given by the user on 2026-11-30** — version 1 is complete. Items still
not built are listed above under the deferred-items decision and on the Concepts page.

## Final addition — Concepts page — built, verified (2026-11-20)

**Built:** a **Concepts** tab (last in the menu): 23 concepts in 7 groups, each in
plain language with "where you'll see it" and a **Show technical details**
toggle, plus search. Includes a "Not built (yet)" group so the page doesn't
overstate the app (reranker, direct picture search, answer-quality scoring,
knowledge graph, network hardening). Source of truth for the technical wording:
[ai-concepts/ai-concepts.md](ai-concepts/ai-concepts.md).

**Verified:** opens from the menu, search ("citation" -> 1 card), technical
toggle, light and dark themes.

## Design B ("Meridian") — built into the real app, verified (2026-11-20)

**Built (frontend):**
- New shell: top bar (brand, Ask / Files / Logs / Health / Concepts, AI-model chooser, theme toggle), Design B tokens
  (`index.css` + `tailwind.config.js`), serif/sans type, one icon set.
- **Ask:** chat list (grouped by day, search, delete with confirm), star-map band (zoom/pan, folder outlines,
  hide/show), real thread (bubbles, thinking indicator with timer), answers with numbered source markers placed after
  the statements they support, source chips, copy / helpful / not helpful (+ note) / ask again / Show on map, collapsible
  "How it searched" and "All passages found", inline pictures, "may be incomplete" banner.
- **Document viewer:** opens beside the chat; real converted pages; exact-words highlight with a "Used in this answer"
  tag; tabs per cited source; page controls; Jump to highlight; Open original; Esc to close.
- **Files:** full star map + folder list + detail/Open, pending-files banner, and the original management tools restyled.
- **Health:** real history bars. **Logs / Concepts:** restyled (Concepts gains "The big picture" and a "knowledge map" entry).

**Built (backend):** `GET /map`, `GET /health/history` + background health recorder + migration 010, `sources[].text`.

**Verified against the live stack in headless Chrome:** map drew all 38 readable files in 6 folders; a real question
(136 s) returned 4 markers, 2 lit stars and a query link; the viewer opened the real converted Word document (13 pages) on
the correct page with the exact words highlighted, in view, tagged; second source highlighted; hovering a marker lights its
star; reloading a saved chat restored answer, map and saved feedback; opening a source from the passages list; Esc closes;
New chat resets the map; deleting a chat (confirm) emptied the list; Files page selection/Open and manage sections; Logs,
Concepts, Health (real bars), dark theme. No script errors (one benign pdf.js "text layer cancelled" notice).

**Bugs found and fixed while building:** Vite served a stale ChatPage (restart fixed); Icon `className` replaced its size
(huge icons); real map positions bunched in one band (rank blend + folder pull); folder labels clipped (truncate + clamp);
legend covered the question marker; every page's text layer redrew when the highlight appeared (now only the hit page).

**Known limitations:** map distances are approximate (PCA of 1024-D to 2-D); folder outlines can overlap when a folder is
spread across topics; exact highlighting needs the passage's words to appear on the converted page (tables/OCR text may
fall back to showing the page); answers still take 1-4 minutes on the local model; the in-app name is "RAG System" (the design mock-ups called it Meridian);
 

