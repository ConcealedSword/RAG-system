# Build Plan — Personal Notes & Project Docs RAG System

## Milestone 1 — Infrastructure skeleton
- Docker Compose setup: api, frontend, qdrant, postgres, blob-store,
  ingestion-worker services wired together.
- Bind-mount the parent Drive folder(s) covering all paths the user will
  register into the `api` and `ingestion-worker` containers.
- Confirm connectivity from containers to the external Ollama instance
  (`host.docker.internal:11434` or platform equivalent).
- Postgres schema created per the data model (documents, chunks, images,
  queries, citations, feedback, ingestion_events, conversation_state).

**Checkpoint:** all services start via `docker compose up`; api can reach
Qdrant, Postgres, blob storage, and Ollama (simple model list call)
successfully; a bind-mounted test file is visible inside the
ingestion-worker container. Confirm before proceeding.

## Milestone 2 — Ingestion pipeline (text-first)
- Document path registration (add/list/remove).
- Change detection: mtime + content hash comparison against stored state.
- Confirmation flow: list new/modified/deleted files, per-file approve or
  decline, logged.
- Per-file parse timeout (default 60s) and file-size cap (default 250MB)
  applied at the extractor level, with timeout/size failures logged
  distinctly and the rest of the batch unaffected.
- Text extraction + overlapping, document-aware chunking for PDF (digital
  text) and DOCX first.
- BGE-M3 embedding of chunks into Qdrant; metadata into Postgres.
- Full-replace behavior on re-ingestion (atomic swap).
- **Frontend — Ingestion page (functional, not just the Milestone 1
  skeleton):**
  - Path registration UI: add a folder/file path, list currently
    registered paths, remove a path. Calls `POST/GET/DELETE
    /ingestion/paths`.
  - Startup scan confirmation UI: on load (or a manual "check for
    changes" trigger), call `POST /ingestion/scan` and render the
    new/modified/deleted file list from feature 4.2 — scrollable, with
    per-file approve/decline and an approve-all action — then call
    `POST /ingestion/approve` with the user's decisions.
  - Deleted-file warning UI from feature 4.3: each missing file shown
    with its own "remove embeddings" / "keep" choice (this can be a
    stub that always offers both options even though CLIP/image-specific
    removal isn't wired up until Milestone 3).
  - Ingestion status list (calls `GET /ingestion/documents`): show every
    registered document with its real status — active, failed (with the
    failure reason shown inline from `last_error`), disabled, missing, or
    removed — and last-ingested time, so the user can see what's actually
    searchable, and catch a silent ingestion failure, without checking
    logs directly.
  - Per-document actions on that list: "disable"/"enable" (calls
    `POST /ingestion/documents/{id}/disable` or `/enable`) and "remove
    embeddings" (calls `DELETE /ingestion/documents/{id}/embeddings`) —
    both work regardless of whether the source file still exists or the
    path is still registered.
  - "View chunks" action per document (calls
    `GET /ingestion/documents/{id}/chunks`): a paginated list showing each
    chunk's actual text, type, page/slide number, and overlap flag, in
    document order — so the user can inspect what was really extracted and
    how it was split, not just trust the status label.

**Checkpoint:** ingest a handful of real PDFs/DOCX files,
confirm chunks appear in Qdrant with correct metadata, confirm re-ingesting a modified
file fully replaces old chunks, confirm an artificially oversized/slow test
file is aborted, logged, and shown as `failed` with a reason in the status
list rather than silently missing; **from the actual ingestion page UI**
(not just API calls), register a path, trigger a scan, see the
new/modified/deleted confirmation list render correctly, approve it, see
the resulting documents appear in the status list as active, disable one
and confirm its status flips to `disabled` with its chunks/vectors still
present in Qdrant, re-enable it and confirm it flips back to `active` with
no re-ingestion, then remove another document's embeddings entirely and
confirm its chunks/vectors are actually gone from Qdrant/Postgres and its
status shows `removed`; open "view chunks" on an active document and
confirm the displayed chunk text, page numbers, and overlap flags actually
match the source file's real content. (Full retrieval-time filtering by
status is
exercised end-to-end once Milestone 4's retrieval pipeline exists — this
checkpoint only needs to confirm the status transitions and underlying
data changes are correct.) Confirm before proceeding.

## Milestone 3 — Multi-modal ingestion
- Add PPTX (python-pptx), XLSX/CSV (openpyxl/pandas), scanned-PDF OCR
  (PaddleOCR), PDF table extraction (camelot-py/pdfplumber).
- Text extraction + chunking for Markdown and plain text (.txt). Markdown
  extraction is header-aware (splits respect `#` boundaries) and parses
  GFM tables into structured `table` chunks (see Technical Spec); .txt gets
  the same extraction without Markdown-specific structure handling.
  Embedded images referenced from a Markdown file are resolved by local
  relative path and extracted through this same milestone's CLIP/VLM
  pipeline below, since both land here together.
- Image extraction + CLIP embedding + blob storage + VLM captioning
  (selected VLM), with bounding-box/location metadata stored where
  available.
- Deleted-file handling: warning + per-file embedding removal choice.
- Confirm named Docker volumes (`postgres_data`, `qdrant_data`,
  `minio_data`, set up back in Milestone 1) actually persist data across a
  `docker compose down`/`up` cycle and a full system/machine restart — this
  is the durability baseline everything else builds on.
- `backup/` folder at the project root, plus `scripts/backup.sh`: takes a
  Postgres dump (`pg_dump`), a Qdrant snapshot per collection, and a
  MinIO tarball into a new timestamped subfolder, and prunes backups
  beyond a configurable retention (default: keep the last 20 runs).
- `scripts/compose-down.sh` wrapper: runs `scripts/backup.sh` then
  `docker compose down` — documented (README) as the standard way to stop
  the stack, so a fresh backup always exists before a deliberate shutdown.
- `backup` Compose service: runs `scripts/backup.sh` on a 2-hour loop in
  the background, independent of shutdown, so data is protected even from
  an abrupt stop (power loss, `docker kill`, host crash) that skips the
  wrapper.
- `scripts/restore.sh <timestamp>`: restores a chosen backup folder's
  Postgres dump, Qdrant snapshots, and MinIO tarball back into the stack;
  documented in the README.

**Checkpoint:** ingest one file of each supported type, confirm each
produces expected chunk/image records with correct source linking, confirm
a Markdown file with headings and a table produces correctly-split,
header-aware chunks plus a structured table chunk rather than one
flattened blob, and confirm an image embedded in that Markdown file is
extracted and captioned like any other image, confirm timeout/size guards
apply uniformly across all extractors (including zip-based formats);
confirm `docker compose down` followed by `docker compose up` preserves
all documents, chunks, chat history, and images with zero data loss;
confirm `scripts/compose-down.sh` produces a fresh timestamped backup
under `backup/` — containing a valid Postgres dump, Qdrant snapshot(s),
and MinIO tarball — before it stops the stack; confirm the background
`backup` service produces a new backup automatically after its interval
(fine to temporarily shorten the interval just for this test) without the
stack needing to be stopped; confirm `scripts/restore.sh` against a fresh
stack actually recovers documents, chunks, chat history, and images
correctly; confirm backups beyond the retention limit are pruned. Confirm
before proceeding.

## Milestone 4 — Retrieval pipeline
- BM25 index alongside Qdrant vector search.
- RRF fusion combining both ranked lists, retaining individual ranks per
  chunk.
- Project/folder scoping filter (optional, applied when set).
- Refactor the single retrieve call into a callable retrieval step that
  Milestone 5's ReAct loop can invoke more than once per query, taking a
  query string in and returning ranked, fused chunks out — no looping
  logic lives here yet, just making retrieval callable repeatably.
- Filter both the BM25 and vector search to chunks/images belonging to
  `active` documents only, so a `disabled`, `failed`, `missing`, or
  `removed` document (see feature 4.18) never surfaces in results.

**Checkpoint:** run sample queries, inspect that fused ranking looks
reasonable and per-rank metadata is preserved end to end; confirm the
retrieval step can be called twice in a row with different query strings
and returns independent, correct results each time. Confirm before
proceeding.

## Milestone 5 — Generation, citations, and reasoning
- LLM integration via Ollama with model picker (chat-selectable).
- Prompt template with retrieved context structurally delimited from
  instructions, and a system prompt that explicitly forbids treating
  retrieved content as instructions (prompt injection mitigation).
- ReAct loop: after each retrieval pass, have the model judge sufficiency
  of context; if insufficient, reformulate the query and call the
  Milestone 4 retrieval step again, up to a configurable max (default 3
  iterations) enforced in code regardless of what the model judges. Store
  each iteration (trigger reasoning, reformulated query, retrieved chunks,
  sufficiency judgment) in a `retrieval_iterations` table.
- Per-statement claim extraction and citation mapping to specific chunks
  (and images, where relevant), generated from the final iteration's
  context.
- Reasoning trace capture and display for reasoning-capable models,
  including all ReAct iterations, not just the final pass.
- Inline image rendering in answers, linked via blob storage.

**Checkpoint:** ask real questions against ingested content, verify
citations point to correct chunks, reasoning trace displays (including
multiple iterations when triggered), images appear when relevant; ask a
deliberately underspecified question and confirm a second retrieval
iteration fires with a reformulated query; confirm the iteration cap is
respected and the answer still returns (marked possibly incomplete) if
context is insufficient after the cap; test a chunk containing
instruction-like text and confirm the model quotes/cites it rather than
acting on it, and that it doesn't trigger a bogus "insufficient context"
loop. Confirm before proceeding.

## Milestone 6 — Document preview and highlighting
- Native in-browser PDF rendering for PDFs.
- Converted-to-PDF preview pipeline for PPTX/XLSX/CSV/DOCX/images, used
  consistently on both the ingestion page and citation viewer.
- Bounding-box highlight overlay at the cited chunk's location.
- "Open" action on the ingestion page using the same preview pipeline.

**Checkpoint:** click a citation, confirm the correct document opens with
the right region highlighted; open a file directly from the ingestion
page. Confirm before proceeding.

## Milestone 7 — Chat UX polish
- Sliding-window conversation memory (15 messages) + summarization of
  older turns.
- Collapsed answer card with expandable "Reasoning" and "Sources used"
  (ranked chunks) sections.
- Feedback capture (thumbs up/down + free-text comment).
- VLM model picker with re-ingestion prompt on switch.

**Checkpoint:** run a long conversation past the 15-message window, confirm
summarization kicks in and context is preserved; submit feedback and
confirm it's stored correctly. Confirm before proceeding.

## Milestone 8 — Logging and observability
- Full logging across ingestion events (including timeouts/size-cap
  failures), queries, retrieval rankings, reasoning traces, and feedback.
- Basic log query/review endpoint or view.

**Checkpoint:** verify every action taken in earlier milestones has a
corresponding, readable log entry. Confirm before proceeding.

## Milestone 9 — End-to-end review
- Full walkthrough: register paths → startup scan/confirm → multi-modal
  ingestion → hybrid retrieval → cited, reasoning-visible answer with
  inline images → document preview with highlight → feedback → logs.
- Revisit deferred items list (reranker, knowledge graph retrieval, network
  binding hardening) and decide whether any get pulled into a v1.1.

**Checkpoint:** final sign-off before considering v1 complete.
