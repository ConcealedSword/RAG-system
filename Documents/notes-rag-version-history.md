# Version History — Personal Notes & Project Docs RAG System

Tracks revisions to the project spec docs (Product Spec, Technical Spec,
Build Plan). Log a new entry here whenever any of those docs change after
the initial draft, noting what changed and why.

## v1.13 — 2026-08-23 — Data durability + automated backups (Milestone 3)

The user asked that no data (embeddings, chat history, everything) be lost
to a `docker compose down` or system restart, that a backup be taken
before any `docker compose down`, that backups land in a `backup/` folder
at the project root, and that a background process take a backup every 2
hours — all added to Milestone 3. Changes made:

- Technical Spec: added a "Data persistence and backups" note under
  Architecture, and a "Data durability and backup" bullet under
  Non-functional requirements. Clarifies the two-layer approach: named
  Docker volumes (`postgres_data`, `qdrant_data`, `minio_data`) already
  make data durable across `docker compose down`/restarts/reboots by
  default; explicit file-based backups (Postgres dump, per-collection
  Qdrant snapshots, MinIO tarball) into timestamped `backup/<UTC
  timestamp>/` subfolders add protection against `docker compose down -v`,
  volume corruption, or a machine move. Defines `scripts/backup.sh`,
  `scripts/compose-down.sh` (backup-then-down wrapper), a `backup`
  Compose service looping every 2 hours, `scripts/restore.sh`, and a
  default 20-run retention with automatic pruning.
- Product Spec: added feature 4.19 (Data durability and automated
  backups) with acceptance criteria and edge cases; added a bullet to the
  in-scope list.
- Build Plan: Milestone 3 gains tasks for confirming volume persistence,
  the backup script/folder, the compose-down wrapper, the 2-hour
  background backup service, and the restore script; its checkpoint now
  covers verifying no data loss across a down/up cycle, a valid pre-down
  backup, an automatic scheduled backup, and a successful restore.

## v1.12 — 2026-08-22 — Markdown/plain text extraction moved to Milestone 3

The user corrected the Milestone placement from v1.11: Markdown/text
extraction belongs in Milestone 3, not Milestone 2. Build Plan updated:

- Milestone 2: Markdown/txt extraction bullet removed; text extraction
  there is now PDF (digital text) and DOCX only. Checkpoint no longer
  mentions Markdown files.
- Milestone 3: added a Markdown/plain-text extraction bullet (header-aware
  chunking, GFM table parsing, .txt without the Markdown-specific
  structure handling). Since Markdown now lands in the same milestone as
  the CLIP/VLM image pipeline, the caveat about embedded Markdown images
  waiting for a later milestone no longer applies — they're extracted
  through this milestone's own image pipeline. Checkpoint updated to
  include ingesting a Markdown file with headings, a table, and an
  embedded image, and confirming correct chunking/table parsing/image
  extraction.
- Technical Spec and Product Spec are unchanged — the Markdown support
  decisions they describe are milestone-agnostic.

## v1.11 — 2026-08-22 — Markdown and plain text added as supported formats

The user pointed out Markdown (.md) was never in the supported ingestion
formats — a real gap, since a lot of the user's own AI/ML notes are
written in Markdown. Added .txt alongside it, since both need the same
simple text-read extraction with no OCR or format conversion. Changes
made:

- Technical Spec: `documents.file_type` enum extended to include `md` and
  `txt`. Added a "Markdown and plain text extraction" note under
  Architecture: no OCR/conversion needed; Markdown gets header-aware
  chunking (splits respect `#` boundaries), GFM tables parsed into
  structured `table` chunks, and embedded images resolved by local
  relative path and extracted the same as any other embedded image.
  `.txt` gets the same text extraction without the Markdown-specific
  structure handling.
- Product Spec: feature 4.5 and the in-scope list now name Markdown and
  plain text explicitly; added an edge case for Markdown files containing
  embedded images or GFM tables.
- Build Plan: Markdown/text extraction (including header-aware chunking
  and table parsing) moved into Milestone 2 alongside PDF/DOCX, since it
  needs no OCR or conversion and doesn't belong in Milestone 3's
  multi-modal work — except that embedded images referenced from a
  Markdown file still depend on Milestone 3's CLIP/VLM pipeline and aren't
  extracted until then. Milestone 2's checkpoint now includes ingesting a
  Markdown file with headings and a table and confirming correct chunking.

## v1.10 — 2026-08-22 — Chunk-content inspection ("view actual embeddings")

The user clarified that "check embeddings" (v1.9) meant more than a status
label — they want to see the actual content that got embedded for a
document, not just whether it succeeded. Confirmed scope: chunk text and
metadata, not raw vector values (a 1024-dim float array has no debugging
value at the UI level; the vector stays addressable in Qdrant via
`chunks.vector_id` if ever needed). Changes made:

- Technical Spec: added `GET /ingestion/documents/{id}/chunks` — paginated
  list of a document's chunks (`chunk_text`, `chunk_type`,
  `page_or_slide_number`, `overlap_with_prev`) in document order.
- Product Spec: feature 4.18 renamed to "Manual embedding disable,
  removal, and inspection" and extended with a "view chunks" acceptance
  criterion and two edge cases (pagination for large documents; empty
  result for a `removed` document).
- Build Plan: Milestone 2's ingestion status list gains a "view chunks"
  action, and its checkpoint now includes verifying the displayed chunk
  text/pages/overlap actually match the source file's real content.

## v1.9 — 2026-08-22 — Manual disable/remove embeddings + ingestion success visibility

The user asked whether embeddings could only be removed by deleting the
source file (yes, as designed — 4.3 only triggers on a file going missing)
and asked whether a document's ingestion success/failure was visible
anywhere (no — `documents.status` only had active/missing/removed, with no
`failed` state, so a parse timeout or corrupted file just silently never
became "active" with nothing telling the user why). Changes made:

- Technical Spec: `documents.status` enum extended to `active, failed,
  disabled, missing, removed`, with a new `last_error` field. Added a full
  explanation of each status and confirmed retrieval only ever queries
  `active` documents — so disabling one is sufficient on its own to pull
  it out of answers, no data deleted. Added four endpoints:
  `GET /ingestion/documents` (status list), `POST
  /ingestion/documents/{id}/disable` and `/enable` (reversible toggle,
  no re-ingestion needed to re-enable), and `DELETE
  /ingestion/documents/{id}/embeddings` (permanent removal, independent of
  whether the file exists or its path is still registered).
- Product Spec: added feature 4.18 (Manual embedding disable and removal)
  with acceptance criteria and edge cases; added a bullet to the in-scope
  list.
- Build Plan: Milestone 2's ingestion status list now shows real
  per-document status (including `failed` with an inline reason) and adds
  disable/enable/remove actions; its checkpoint verifies the status
  transitions and underlying Qdrant/Postgres changes directly, since
  retrieval doesn't exist until Milestone 4. Milestone 4 now explicitly
  filters retrieval to `active` documents only.

## v1.8 — 2026-08-22 — Ingestion page UI folded into Milestone 2

Same gap as the v1.6 frontend-scaffolding fix, one level deeper: Milestone
1 scaffolds the frontend shell, but no milestone actually specified
*building* the ingestion page's real UI — path registration, the startup
scan confirmation dialog, deleted-file handling, a status list — so it
would have been backend-only through Milestone 2 with nothing to click on.
The user was starting Milestone 2 and flagged this before it repeated.
Changes made to the Build Plan:

- Milestone 2 now includes explicit frontend tasks: path registration
  (add/list/remove) UI, the startup-scan confirmation UI (feature 4.2,
  scrollable list with per-file approve/decline), the deleted-file warning
  UI (feature 4.3, stubbed where it depends on Milestone 3 image handling),
  and a basic ingestion status list.
- Milestone 2's checkpoint now requires walking through the flow from the
  actual UI (register a path, trigger a scan, approve the confirmation
  list, see it land in the status list) rather than confirming via API
  calls alone.

## v1.7 — 2026-08-22 — ReAct agentic retrieval loop + frontend-stack sync fix

The user asked whether the system used ReAct — it didn't (single-shot
retrieve-then-generate) — and asked for it to be added, plus asked that
docs be edited directly on disk going forward instead of copy-pasted.
While doing this, found the on-disk Technical Spec was still missing the
v1.6 frontend-stack pin (the session's working copy had it, the on-disk
copy Claude Code was actually using did not) — fixed as part of this pass
so the two stop drifting. Changes made:

- Technical Spec: added a "ReAct-style iterative retrieval" paragraph to
  the architecture section — after each retrieval + RRF-fusion pass, the
  model judges whether context is sufficient; if not, it reformulates the
  query and retrieves again, up to a configurable max (default 3
  iterations) enforced in code. Added a `react_loop` submodule under
  `/generation`. Added a new `retrieval_iterations` table (one row per
  iteration: trigger reasoning, reformulated query, retrieved chunks,
  sufficiency judgment) — `queries.retrieved_chunks` still holds only the
  final iteration's result set. Updated `POST /chat/query` to return the
  full iteration trajectory. Added an "Agent guardrails" note (hard
  iteration cap regardless of model judgment, full logging of every
  iteration, expected latency tradeoff) and confirmed the existing prompt
  injection mitigation still holds — the only tool the model can invoke is
  read-only retrieval, so injected content could at most cause a wasted
  extra search, never a harmful action.
- Product Spec: added feature 4.17 (Agentic ReAct retrieval loop) with
  acceptance criteria and edge cases; updated Flow B to include the
  judge/reformulate/re-retrieve step; added a bullet to the in-scope list;
  added an edge case to 4.16 (Prompt injection resistance) confirming the
  ReAct loop doesn't weaken that mitigation.
- Build Plan: Milestone 4 now explicitly refactors retrieval into a
  repeatably-callable step; Milestone 5 adds the ReAct loop itself
  (sufficiency judgment, reformulation, iteration cap, `retrieval_iterations`
  logging) with an expanded checkpoint covering multi-iteration and
  cap-respecting behavior.
- Fixed the on-disk Technical Spec, which had not yet picked up the v1.6
  frontend-stack pin, to match — no new decision here, just closing a sync
  gap between the working session copy and the files on disk.

## v1.5 — 2026-08-22 — MinIO scoped to extracted images only

The user asked why raw documents needed to be duplicated into MinIO at
all, given the source files already live on local disk and are already
bind-mounted into the containers. Correct catch — the original design's
"blob storage for raw source files and extracted images" duplicated
documents unnecessarily. Changes made to the Technical Spec:

- Blob storage (MinIO) is now scoped to **extracted images only**. Raw
  source documents are read and previewed directly from their bind-mounted
  `source_path` on local disk — never copied into MinIO.
- Added a "What is MinIO, and why" explanation under Architecture: MinIO
  is a self-hosted, S3-compatible object storage service for whole binary
  files, distinct from Postgres (structured rows/metadata) and Qdrant
  (vector embeddings). Its one necessary job here is extracted images,
  which don't exist as standalone files anywhere else (they're embedded
  inside PDF/PPTX binaries) — everything else is read straight from disk.
- Clarified in the data model that `documents` has no blob storage
  reference (previews come from `source_path`), while `images.blob_path`
  is the only field in the schema pointing into MinIO.
- Clarified the `GET /ingestion/documents/{id}/preview` endpoint generates
  its preview on the fly from the raw file's bind-mounted path, not from
  blob storage.

## v1.4 — 2026-08-22 — Correction: source files are local disk, not Google Drive

Claude Code, while building Milestone 1, asked where the Drive mount
should point and surfaced that the Product Spec's "Google Drive" wording
was never actually confirmed by the user — it was an incorrect assumption
carried over from early discussion. Corrected:

- Product Spec: "scattered across his Google Drive" changed to "scattered
  across local folders on his machine (primarily under
  `M:\Personal Projects`)"; "live Drive sync" wording generalized to "live
  folder sync" in both the in-scope and deferred-items sections.
- Technical Spec: the architecture section's volume-mounts note updated
  to state source files live on local disk under `M:\Personal Projects`,
  not a cloud-synced Google Drive folder, and to bind-mount that root
  accordingly.

No functional/behavioral change to the system — this only corrects the
documented source-location assumption to match reality.

## v1.3 — 2026-08-22 — Ollama port + shared port registry

Changes made to the Technical Spec:

- Ollama connection updated from the default port 11434 to the user's
  actual portable install port, **11500** (install located at
  `M:\Personal Projects\Portable-Ollama`). Updated in stack choices,
  architecture, and the portability non-functional requirement.
- Added a port-allocation note to the architecture section: this
  project's own service ports (frontend, api, qdrant, postgres,
  blob-store) must not conflict with other projects under
  `M:\Personal Projects`, checked against a shared registry file at
  `M:\Personal Projects\PORTS.md` before assignment, which should be kept
  up to date with this project's chosen ports (this registry file itself
  lives outside this project's docs, at the `M:\Personal Projects` root,
  shared across all projects there).

## v1.2 — 2026-08-21 — Logging architecture

Follow-up discussion on how to structure logs. Changes made to the
Technical Spec:

- Defined four distinct log streams instead of one undifferentiated log:
  an interaction log (`queries` table — input and output kept together as
  one row per question/answer pair, since they're always reviewed as a
  pair), an ingestion log (`ingestion_events`), a general system/process
  log (`system_events` — new table, covering service lifecycle, model
  loads/switches, and errors not tied to a specific query or file), and
  feedback (`feedback`, kept separate since it can arrive after the fact).
- Added a new `evaluations` table, kept separate from the `queries` table
  rather than as extra columns on it, linked by `query_id`. Rationale: the
  interaction log should stay an immutable record of what happened, while
  evaluation scores (context precision/recall/relevance, faithfulness,
  answer relevance/correctness) may need to be recomputed or re-run later
  (e.g. after a prompt change) without mutating the original record, and
  more than one scoring run per query should be possible over time.
- Confirmed storage for all log streams is PostgreSQL, not flat CSV files,
  so they stay filterable/queryable; CSV is available as an on-demand
  export (joining any combination of streams) via `GET /logs`, not as the
  primary storage mechanism.
- Added `POST /evaluation/run` and updated `GET /logs` to support
  filtering by stream and exporting a joined view.

## v1.1 — 2026-08-21 — Security pass + ingestion open items

Follow-up discussion covering security and a couple of loose ends from the
initial draft. Changes made:

- Added prompt injection mitigation as an in-scope v1 feature: retrieved
  context is structurally delimited from instructions in the prompt
  template, the system prompt forbids treating retrieved content as
  instructions, and the assistant remains read-only/non-agentic (no
  write/execute capability triggered by document content). Added as a new
  feature (4.16) in the Product Spec and folded into Milestone 5 of the
  Build Plan.
- Added ingestion safety limits: a default 60-second per-file parse
  timeout and a default 250MB per-file size cap, both configurable, to
  guard against hangs and decompression-bomb-style files (relevant to
  zip-based formats like PPTX/XLSX/DOCX). Folded into the Technical Spec's
  non-functional requirements, the Product Spec's ingestion feature/edge
  cases, and Milestones 2-3 of the Build Plan.
- Explicitly deferred network binding hardening (binding all services to
  localhost only, running containers as non-root) — a conscious decision
  to not implement this yet, revisit before any remote/multi-device access
  is added. Reflected in the Product Spec's out-of-scope and deferred-items
  sections and the Technical Spec's security/auth section.
- Clarified the Docker bind-mount requirement for ingestion: reading files
  from scattered Drive locations requires the relevant parent folder(s) to
  be bind-mounted into the ingestion-worker/api containers, which is a
  standard Docker pattern distinct from (and unrelated to) launching a
  native app on the host. Added to the Technical Spec's architecture
  section and Milestone 1 of the Build Plan.
- Confirmed the "open actual document" requirement resolves to PDF
  rendering for every format (native for PDFs, converted-to-PDF for
  PPTX/XLSX/CSV/DOCX/images), used consistently on both the citation
  viewer and the document ingestion page.

## v1.0 — 2026-08-20 — Initial draft

Initial Product Spec, Technical Spec, and Build Plan created from
discussion. Key decisions locked in this version:

- Manual path registration for ingestion; startup-time change detection
  (mtime + content hash) with per-file confirmation before re-ingesting.
- Deleted files: warn + per-file choice to remove or retain embeddings.
- Re-ingestion fully replaces old chunks (no version history of document
  content itself).
- Multi-modal ingestion: PDF, PPTX, XLSX/CSV, DOCX, images — tool mapping
  per format as listed in the Technical Spec.
- Hybrid retrieval: BM25 + BGE-M3 vector search, fused via RRF. Reranker
  deferred to a later version.
- Per-statement source citation, visible reasoning trace, inline images in
  answers — modeled after Google AI Search-style citation UX.
- Document preview: native PDF rendering for PDFs, converted-to-PDF preview
  for other formats, with bounding-box highlight overlay on cited chunks.
- Sliding-window conversation memory (15 messages) with summarization of
  older turns.
- Optional (non-mandatory) project/folder scoping per query.
- Full logging across ingestion, queries, retrieval, reasoning, and
  feedback.
- User-selectable LLM (reasoning-capable candidates) and VLM (image
  captioning), each via a model picker; VLM switch prompts re-ingestion of
  existing images.
- Deployment via Docker Compose, single user, local-only, connecting to an
  external, already-running Ollama instance on the standard port.

Open items deferred: reranker (BGE-reranker), knowledge graph retrieval,
live Drive sync, native external-app document opening.
