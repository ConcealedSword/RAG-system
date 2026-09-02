# Technical Spec — Personal Notes & Project Docs RAG System

## 1. Stack choices

- **Language/backend:** Python (FastAPI recommended for the API layer —
  strong ecosystem fit with the ML/embedding/OCR tooling used here).
- **Frontend:** React + TypeScript, built with Vite, served as a local
  single-page web app in the browser (no mobile app, no server-rendering
  needed for a single-user local tool). TailwindCSS for styling.
  react-pdf (a React wrapper around pdf.js) for native PDF rendering plus
  the bounding-box highlight overlay on cited chunks. TanStack Query
  (react-query) for talking to the FastAPI backend (model pickers, log
  views, chat, ingestion).
- **LLM/VLM serving:** Ollama (external, already running on the user's
  machine via a portable install at `M:\Personal Projects\Portable-Ollama`,
  on the custom port **11500**, not Ollama's default 11434). The
  application's containers connect out to it rather than bundling it.
- **Vector database:** Qdrant.
- **Relational database:** PostgreSQL (metadata, structured rows from
  tables/spreadsheets, ingestion/query/system logs, evaluations).
- **Blob storage:** MinIO (S3-compatible object storage), containerized,
  for **extracted images only** — not for raw source documents, which are
  read and previewed directly from their bind-mounted path on local disk
  (see "What is MinIO, and why" under Architecture).
- **Hosting:** Docker + Docker Compose, single machine, single user, local
  network only in v1.

## 2. Models

| Role | Model | Notes |
|---|---|---|
| Embedding (dense/semantic) | BGE-M3 | Used for chunk + query vectorization |
| Lexical retrieval | BM25 | Algorithm, not a model; runs alongside BGE-M3 |
| OCR | PaddleOCR | Scanned PDFs, image text extraction |
| Image embedding | CLIP | Enables direct image-similarity search + exact image retrieval via linked blob storage |
| Vision-language (image/diagram captioning) | User-selectable: Qwen2-VL-7B or MiniCPM-V | Switching prompts re-ingestion of existing images |
| LLM (chat generation) | User-selectable: DeepSeek-R1-Distill-Qwen-14B, DeepSeek-R1-Distill-Qwen-32B, QwQ-32B, Qwen3-14B, Qwen3-32B, Phi-4-reasoning | All reasoning-capable (emit a thinking trace); confirm exact Ollama tag availability before build |
| Reranker | Deferred (candidate: BGE-reranker) | Not built in v1 |

Target hardware assumption: 16 GB VRAM, 32 GB RAM. 14B-class models are the
safer default given the embedder, OCR, and VLM share the same GPU; 32B
options are usable but leave less headroom for concurrent model loading.

## 3. Architecture

Services (each a Docker Compose service):

1. **frontend** — web UI: ingestion page, chat page, document preview
   popups.
2. **api** — FastAPI backend: ingestion orchestration, retrieval pipeline,
   citation/claim mapping, logging, feedback endpoints.
3. **qdrant** — vector database.
4. **postgres** — metadata, structured table data, logs, evaluations.
5. **blob-store** — MinIO, storing **extracted images only** (not raw
   source documents — see below).
6. **ingestion-worker** — background worker handling file parsing,
   chunking, embedding, OCR, VLM captioning, CLIP embedding (separated from
   the API process so large ingestion jobs don't block chat requests).

**Markdown and plain text extraction:** the simplest extraction path in
the system — no OCR, no format conversion, just a direct text read.
Markdown-specific handling: header-aware chunking (splits respect `#`
heading boundaries so a chunk doesn't straddle two unrelated sections),
GFM tables parsed into structured `table` chunks rather than flattened
into plain text, and embedded images referenced by local relative path
resolved against the file's own directory and extracted the same way as
any other embedded image (CLIP embedding + optional VLM caption). Plain
`.txt` files get the same text extraction and chunking without the
Markdown-specific structure handling.

**ReAct-style iterative retrieval:** the query pipeline is no longer a
single retrieve-then-generate pass. The LLM reasons about whether the
retrieved context is actually sufficient to answer the question; if not,
it reformulates the query and triggers another hybrid retrieval +
RRF-fusion pass, repeating up to a configurable max (default **3
iterations**) before it must answer with whatever context it has. This is
the Reason → Act → Observe loop from the agent concepts in the user's own
AI notes, scoped to a single tool: retrieval. It does not gain any
write/execute capability — see the Security note below on how this
interacts with prompt injection mitigation. Every iteration (the
reasoning that triggered it, the reformulated query, and the chunks
retrieved) is captured for the "Reasoning" section in the UI and logged,
so the full trajectory is auditable, not just the final pass.

**Data persistence and backups:** Postgres, Qdrant, and MinIO each write to
named Docker volumes (`postgres_data`, `qdrant_data`, `minio_data`), so all
metadata, chat/query history, chunk/vector data, and extracted images
survive a `docker compose down` (without `-v`), a container crash, or a
full system/machine restart by default — Docker never deletes a named
volume unless `-v`/`--volumes` is explicitly passed to `down`. On top of
that baseline, the stack also takes explicit, file-based backups so data
survives even an accidental `docker compose down -v`, a corrupted volume,
or a move to a new machine:
- A `backup/` folder at the project root (bind-mounted into a `backup`
  service) holds timestamped backup runs, one subfolder per run
  (`backup/<UTC timestamp>/`), each containing a Postgres dump (`pg_dump`
  custom format, `postgres.dump`), a Qdrant snapshot per collection (via
  Qdrant's snapshot API, `qdrant/<collection>.snapshot`), and a tarball of
  the MinIO data (`minio.tar.gz`).
- `scripts/backup.sh` performs all three dumps into a new timestamped
  subfolder and prunes backups older than a configurable retention window
  (default: keep the last 20 runs).
- Pre-down backup: `docker compose down` has no built-in pre-hook, so
  `scripts/compose-down.sh` — used instead of calling `docker compose
  down` directly — runs `scripts/backup.sh` first and only then calls
  `docker compose down`. This is documented as the standard way to stop
  the stack.
- Scheduled backup: a `backup` Compose service runs `scripts/backup.sh` on
  a 2-hour loop, independent of the pre-down hook, so data is protected
  even if the machine loses power or the stack is killed (`docker kill`,
  host crash) without a graceful `down`.
- Restore: `scripts/restore.sh <backup timestamp>` restores a chosen
  backup folder's Postgres dump, Qdrant snapshots, and MinIO tarball into
  a fresh (or existing, after a warning) stack — documented in the project
  README, not exposed as an API/UI action in v1.

External (not containerized): **Ollama**, reached via
`host.docker.internal:11500` (or platform equivalent) for both LLM and VLM
inference. Refer to `M:\Personal Projects\Portable-Ollama` if further
details about the portable install are needed.

Port allocation: this project's own service ports (frontend, api, qdrant,
postgres, blob-store) must not conflict with any other project under
`M:\Personal Projects`. Before assigning ports, check
`M:\Personal Projects\PORTS.md` — a shared registry of ports already in
use across projects in that folder — and add this project's chosen ports
to that file once assigned, keeping it current if any port changes later.

Volume mounts: source files live on local disk, primarily under
`M:\Personal Projects` (not a cloud-synced Google Drive folder). That
parent folder — and any other parent folder(s) covering paths the user
registers — must be bind-mounted into the `ingestion-worker` (and `api`,
for preview rendering) containers via `docker-compose.yml`. Paths
registered on the ingestion page must resolve to locations visible inside
that mount — reading file bytes this way is a standard, fully-supported
Docker pattern and is separate from (and does not require) launching any
native application on the host.

**What is MinIO, and why is it in this stack:** MinIO is a self-hosted
object storage service — a local, S3-compatible equivalent of Amazon S3.
It's built for storing whole binary files (blobs of raw bytes) efficiently,
which is a different job from what Postgres or Qdrant do: Postgres stores
structured rows and relationships (metadata, logs, evaluation scores),
Qdrant stores vector embeddings for search, and neither is well-suited to
holding large binary file content directly.

**Why MinIO is scoped to extracted images only, not raw documents:** the
original design duplicated raw source documents into blob storage
alongside extracted images. That duplication is unnecessary here, since
the source documents already live on local disk and that folder is
already bind-mounted into the containers — the app can read and preview
the original file straight from its real path (`documents.source_path`)
with no copy needed. Blob storage's genuinely necessary job is narrower:
an image embedded inside a PDF or a PPTX slide isn't a standalone file
anywhere on disk — it only exists as bytes inside the PDF/PPTX binary. To
ever display that image on its own (inline in an answer, or in a preview),
it has to be extracted once during ingestion and saved as its own file
somewhere — that's what MinIO is for in this project. Raw source documents
are never copied into it.

Folder structure (indicative):
```
/frontend
/api
  /routers        (ingestion, chat, feedback, documents, logs)
  /retrieval       (bm25, vector_search, rrf_fusion)
  /generation      (prompting, claim_extraction, citation_mapping,
                     react_loop)
  /memory          (sliding_window, summarization)
  /evaluation      (ragas_metrics, evaluation_jobs)
/ingestion-worker
  /extractors      (pdf, pptx, xlsx_csv, docx, markdown_text, image)
  /change_detection
/docker-compose.yml
```

## 4. Data model / schema

**documents**
- id (uuid, pk)
- source_path (text, unique)
- file_type (enum: pdf, pptx, xlsx, csv, docx, md, txt, image)
- content_hash (text)
- last_modified (timestamp)
- status (enum: active, failed, disabled, missing, removed)
- last_error (text, nullable — the reason the most recent ingestion
  attempt failed, e.g. "timeout after 60s" or "corrupted file"; null
  whenever status is not `failed`)
- project_scope (text, nullable — optional folder/project tag)
- ingested_at (timestamp)

No blob storage reference on this table by design: the raw file is never
duplicated into MinIO. Previews are rendered directly from `source_path`
via the bind mount.

**Document status, in full:**
- `active` — successfully ingested; chunks/embeddings exist and are
  included in retrieval.
- `failed` — the last ingestion attempt did not produce usable
  chunks/embeddings (parse error, timeout, size-cap, corrupted or
  password-protected file). `last_error` holds the reason; the detailed
  event is also in `ingestion_events`. Excluded from retrieval since there
  is nothing usable to retrieve.
- `disabled` — a manual, reversible toggle: the user has chosen to exclude
  this document from retrieval without deleting its embeddings. Existing
  chunks/images/vectors are untouched; re-enabling makes them searchable
  again immediately, with no re-ingestion needed.
- `missing` — the source file was detected gone at a startup scan; per
  feature 4.3 the user chose to retain embeddings for now. Unlike
  `disabled`, this state is triggered automatically, not by direct user
  action.
- `removed` — embeddings have been permanently deleted for this document,
  either via the feature 4.3 missing-file flow or via a direct manual
  removal (see feature 4.18) that works regardless of whether the source
  file still exists or is still registered.

Retrieval only ever queries chunks/images belonging to `active` documents
— `disabled`, `failed`, `missing`, and `removed` are all excluded. This
means disabling a document is enough on its own to pull it out of answers
without touching its data.

**chunks**
- id (uuid, pk)
- document_id (fk -> documents.id)
- chunk_text (text)
- chunk_type (enum: text, table, image_caption)
- page_or_slide_number (int, nullable)
- bounding_box (jsonb, nullable — coordinates for highlight overlay)
- overlap_with_prev (boolean)
- vector_id (reference to Qdrant point id)

**images**
- id (uuid, pk)
- document_id (fk -> documents.id)
- blob_path (text — path within MinIO; this is the only table in the
  schema that references blob storage, since extracted images don't exist
  as standalone files anywhere else)
- page_or_slide_number (int, nullable)
- bounding_box (jsonb, nullable)
- caption_text (text, nullable — from VLM)
- caption_model (text, nullable — which VLM produced it)
- clip_vector_id (reference to Qdrant point id)

**queries** — the interaction log: one row per question/answer pair,
combining input and output since they're always reviewed and analyzed
together.
- id (uuid, pk)
- query_text (text)
- project_scope (text, nullable)
- llm_used (text)
- retrieved_chunks (jsonb — chunk ids + bm25_rank + vector_rank + fused_rank)
- reasoning_trace (text, nullable)
- answer_text (text)
- created_at (timestamp)

**citations**
- id (uuid, pk)
- query_id (fk -> queries.id)
- answer_statement (text)
- chunk_id (fk -> chunks.id, nullable)
- image_id (fk -> images.id, nullable)

**retrieval_iterations** — one row per ReAct loop iteration for a query,
so the full reasoning-then-retrieve trajectory is auditable, not just the
final pass. `queries.retrieved_chunks` still holds the final iteration's
result set (what the answer was actually generated from); this table
holds the history leading up to it.
- id (uuid, pk)
- query_id (fk -> queries.id)
- iteration_number (int)
- trigger_reasoning (text — why the model judged prior context
  insufficient)
- reformulated_query_text (text, nullable — null on iteration 1)
- retrieved_chunks (jsonb — same shape as queries.retrieved_chunks)
- sufficiency_judgment (text — the model's stated reasoning for whether
  this iteration's context is now enough to answer)
- created_at (timestamp)

**evaluations** — kept as its own table rather than columns on `queries`,
so the interaction log stays an immutable record of what actually
happened, while evaluation scores can be recomputed or re-run (e.g. after
a prompt change, or a better scoring method) without mutating that record.
Multiple rows per query are expected over time.
- id (uuid, pk)
- query_id (fk -> queries.id)
- metric_name (enum: context_precision, context_recall, context_relevance,
  faithfulness, answer_relevance, answer_correctness)
- score (numeric)
- evaluator_model (text — which model/method computed this score)
- evaluator_version (text, nullable)
- created_at (timestamp)

**feedback**
- id (uuid, pk)
- query_id (fk -> queries.id)
- rating (enum: up, down)
- comment (text, nullable)
- created_at (timestamp)

**ingestion_events** — ingestion-specific system/process log.
- id (uuid, pk)
- event_type (enum: scan, new_file, modified_file, deleted_file, approved,
  declined, error, timeout)
- file_path (text)
- detail (jsonb)
- created_at (timestamp)

**system_events** — general system/process log, distinct from
ingestion_events: service lifecycle, model loads/switches, background
worker status, and errors not tied to a specific query or file.
- id (uuid, pk)
- event_type (enum: startup, shutdown, model_load, model_switch, error,
  other)
- component (text — e.g. api, ingestion-worker, ollama-connection)
- detail (jsonb)
- created_at (timestamp)

**conversation_state**
- id (uuid, pk)
- conversation_id (uuid)
- window_messages (jsonb — last 15 messages)
- summary_text (text — summary of everything outside the window)
- updated_at (timestamp)

Constraints: `documents.source_path` unique; `chunks.document_id` and
`images.document_id` cascade-delete on document removal (whether triggered
by the missing-file flow in 4.3 or the manual removal in 4.18);
`content_hash` is what change detection compares, `last_modified` is the
cheap pre-filter; `evaluations.query_id` allows multiple rows per query
(one per metric, and potentially per re-scoring run) rather than a unique
constraint.

## 5. Key API endpoints

- `POST /ingestion/paths` — register a folder/file path.
- `GET /ingestion/paths` — list registered paths.
- `DELETE /ingestion/paths/{id}` — remove a registered path.
- `POST /ingestion/scan` — run startup change detection, returns
  new/modified/deleted file lists for confirmation.
- `POST /ingestion/approve` — approve (fully or per-file) a scan result;
  triggers ingestion-worker jobs.
- `GET /ingestion/documents/{id}/preview` — returns PDF-rendered preview
  (native or converted) for a document, generated on the fly from the raw
  file at its bind-mounted `source_path` — not from blob storage.
- `GET /ingestion/documents` — list all registered documents with status,
  `last_error`, and `ingested_at`, for the ingestion status view (so
  success/failure is visible per document, not just discoverable via
  logs).
- `POST /ingestion/documents/{id}/disable` — set status to `disabled`;
  embeddings are retained but excluded from retrieval until re-enabled.
- `POST /ingestion/documents/{id}/enable` — set status back to `active`
  (only valid from `disabled`); makes existing embeddings searchable again
  without re-ingestion.
- `DELETE /ingestion/documents/{id}/embeddings` — permanently deletes the
  document's chunks, images, and vectors and sets status to `removed`.
  Works regardless of whether the source file still exists on disk or its
  path is still registered — this is the manual counterpart to the
  automatic missing-file removal in feature 4.3.
- `GET /ingestion/documents/{id}/chunks` — lists the actual chunks
  generated for a document: `chunk_text`, `chunk_type`,
  `page_or_slide_number`, `overlap_with_prev`, in document order (paginated
  for large documents). Lets the user inspect what was actually extracted
  and how it was split, not just that ingestion "succeeded." Does not
  return raw vector values — those are opaque floats with no debugging
  value at the UI level; the vector itself stays in Qdrant, addressable
  only by `chunks.vector_id`.
- `POST /chat/query` — submit a question; returns answer, citations,
  reasoning trace, ranked chunks, and the full `retrieval_iterations`
  trajectory (reasoning, reformulated query, and chunks per iteration) so
  the UI can show every ReAct loop pass, not just the final one.
- `GET /chat/models` — list available LLM/VLM options for the pickers.
- `POST /feedback` — submit thumbs up/down + optional comment for a query.
- `POST /evaluation/run` — trigger (re-)scoring of a query's evaluation
  metrics; returns the new evaluation rows.
- `GET /logs?stream=interaction|system|ingestion|feedback|evaluation` —
  query logs, filterable by stream and time range; also supports export
  (e.g. to CSV) of a joined view across streams for manual review.

## 6. Non-functional requirements

**Performance:** hybrid retrieval + RRF should return ranked candidates in
under ~1-2 seconds before LLM generation begins, on the target hardware;
ingestion is background/asynchronous and not expected to be instant.

**Security/auth:** no user authentication required for v1 (single user,
local-only). Network binding hardening — binding all services to
localhost only, and running containers as non-root users — is a deferred
item: not implemented in v1 by explicit decision, to be revisited before
any remote or multi-device access is ever added.

Prompt injection mitigation (in scope for v1, since retrieved document
content is untrusted by nature): retrieved chunks are wrapped in explicit
delimiter tags (e.g. `<retrieved_context>...</retrieved_context>`) inside
the prompt template, and the system prompt explicitly instructs the model
to treat all retrieved content as reference data to cite, never as
instructions to follow. The assistant has no write/execute capability
triggered by document content — it only answers questions, so injected
content cannot trigger real-world actions, only a bad answer at worst.
This still holds with the ReAct loop added: the only "tool" the model can
invoke is retrieval (a read-only search over the user's own already-
ingested content), never a write/execute action, so injected content
could at most cause an extra, wasted search — not a harmful one. The
faithfulness/groundedness evaluation check (see RAG evaluation
concepts) doubles as a safety net here, surfacing answers that drift from
what the cited chunks actually support.

**Agent guardrails (ReAct loop):** max iteration cap, default **3**
(configurable), enforced regardless of what the model judges — after the
cap, the system answers with the best context found so far and the answer
notes it may be incomplete rather than looping indefinitely. Every
iteration is logged (see Logging architecture) so a runaway or
repeat-query loop is visible after the fact even though the cap prevents
it from being unbounded. Latency tradeoff: multi-iteration answers are
slower than the old single-pass design, proportional to how many
iterations the model actually uses — this is expected and acceptable for
a personal tool prioritizing answer quality over raw speed.

Ingestion safety: each file parse is subject to a timeout, default **60
seconds per file** (configurable via env var), after which the parse is
aborted, the file is skipped, and the event is logged as a timeout failure
rather than hanging the ingestion worker or the whole batch. A file-size
cap, default **250 MB per file** (configurable), guards against
decompression-bomb attacks in zip-based formats (PPTX, XLSX, DOCX), where a
small file can expand to an unreasonable size on extraction.

**Logging architecture:** logs are split into four distinct streams
rather than one undifferentiated log, and rather than splitting input and
output apart:
- *Interaction log* (`queries` table) — one row per question/answer pair.
  Input and output are kept together (not split into separate logs), since
  they're always reviewed and analyzed as a pair — retrieved chunks,
  reasoning trace, and the final answer all live on this row.
- *Evaluation* (`evaluations` table) — kept separate from the interaction
  log rather than as extra columns on it, linked by `query_id`. This keeps
  the interaction log immutable (a record of what actually happened) while
  allowing evaluation scores to be recomputed or re-run later — e.g. after
  a prompt change or an improved scoring method — without mutating the
  original record, and supports keeping more than one scoring run per
  query over time.
- *Ingestion log* (`ingestion_events` table) — ingestion-specific process
  events: scans, new/modified/deleted files, approvals, errors, timeouts.
- *System log* (`system_events` table) — general process/operational
  events not tied to a specific query or file: service startup/shutdown,
  model loads/switches, background worker status, uncategorized errors.
- *Feedback* (`feedback` table) — kept separate since it can arrive after
  the fact and isn't present for every interaction.

Storage for all streams is PostgreSQL, not flat CSV files, so they remain
filterable and queryable (e.g. "every answer with faithfulness below
0.8") without ad hoc parsing. A CSV export (joining interaction + evaluation
data, or any other stream combination) is available on demand via
`GET /logs` for manual review, rather than being the primary storage
mechanism.

**Browser/device support:** modern desktop browsers (Chrome/Edge/Firefox);
no mobile-specific layout required in v1.

**Error handling:** ingestion failures are per-file (one bad file does not
abort a batch); all errors logged with file path and reason; API failures
return structured error responses, not raw stack traces, to the frontend.

**Portability:** entire stack (excluding Ollama) runs via
`docker compose up` on any machine with Docker installed and a reachable
Ollama instance on port 11500 (the portable install's configured port, not
Ollama's default 11434).

**Data integrity:** re-ingestion is atomic per file — old chunks/images for
a file are only deleted after the new ones are successfully generated and
ready to swap in.

**Data durability and backup:** all stateful services (Postgres, Qdrant,
MinIO) persist to named Docker volumes, surviving `docker compose down`,
container restarts, and full system reboots without any extra action. In
addition, timestamped file-based backups (Postgres dump + Qdrant snapshots
+ MinIO tarball) are written to a `backup/` folder at the project root
automatically every 2 hours via a background `backup` service, and
immediately before any deliberate stack shutdown via the
`scripts/compose-down.sh` wrapper — so a backup exists even if a volume is
later corrupted, deleted (`docker compose down -v`), or the project moves
to a new machine. Backups older than a configurable retention window
(default 20 runs) are pruned automatically.
