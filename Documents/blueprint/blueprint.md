# Blueprint

Ties the Product Spec, Technical Spec, and Build Plan into one end-to-end
picture. Source of truth remains the three spec docs in `Documents/`; this
file is a navigational summary, updated as milestones land.

## Flow A — Ingestion
Register path → startup scan (mtime + hash) → confirmation dialog
(new/modified/deleted) → per-file approve/decline → extract (per format,
reading the raw file directly from its bind-mounted `source_path` — never
copied anywhere) → chunk → embed (BGE-M3) / caption (VLM) + CLIP (images)
→ write chunk text + metadata to Postgres, chunk vectors + CLIP vectors to
Qdrant, and **only extracted images** (never the raw source file) to
blob store — atomically replacing old chunks/images on re-ingestion.

## Flow B — Query
Question (+ chat model) -> load conversation memory (summary + last 15
messages) -> rewrite a follow-up as a standalone query -> ReAct loop: BM25
search + BGE-M3 vector search (independent) -> RRF fusion -> LLM sufficiency
check, reformulate and repeat up to 3 passes -> LLM generation (Ollama) with
delimited retrieved context + conversation context -> claim/citation
extraction -> persist query, citations, per-pass retrievals -> update memory
(summarize anything beyond 15 messages) -> answer card: answer, inline
images (from blob store), collapsed Reasoning and Sources used, feedback.

## Flow C — Preview
Citation or ingestion-page click → `/ingestion/documents/{id}/preview` →
preview generated on the fly from the raw file at its bind-mounted
`source_path` (native PDF render for PDFs, converted-to-PDF render for
other formats — never from blob store, which holds only extracted images)
→ bounding-box highlight at the cited chunk's location.

## Flow E — Map and viewer (Design B)
`GET /map` -> document positions (PCA of chunk vectors) -> star map above the chat and on the Files page. Each answer's
`sources`/`citations` decide which stars are lit and linked to the question. Clicking a marker, chip, passage or star ->
viewer: `/ingestion/documents/{id}/preview` (PDF, converting if needed) + the cited chunk's text -> highlight the matching
words (or the picture's bounding box).

## Flow D — Feedback, settings and logs
Thumbs + comment -> `feedback` (one row per answer). Picture-reading AI pick
-> `app_settings` (+ `model_switch` event) -> optional background re-ingest
of documents captioned by another model. Everything (ingestion events,
system events such as startup, paths, model switch, backups and errors,
questions, retrieval passes with rankings, feedback) is joined by
`GET /logs` for the Logs page, CSV export and per-question traces.

## Milestone → architecture mapping
| Milestone | Primary components touched |
|---|---|
| 1. Infrastructure skeleton | docker-compose, all services, Postgres schema |
| 2. Ingestion (text-first) | ingestion-worker extractors (pdf, docx), api ingestion routers |
| 3. Multi-modal ingestion | ingestion-worker extractors (pptx, xlsx/csv, OCR, images) |
| 4. Retrieval pipeline | api/retrieval (bm25, vector_search, rrf_fusion) |
| 5. Generation, citations, reasoning | api/generation, Ollama integration |
| 6. Document preview + highlighting | api preview endpoint, frontend viewer |
| 7. Chat UX polish | api/generation/conversation.py, routers/chat.py, routers/settings.py, frontend Chat page + AnswerCard + VlmPicker |
| 8. Logging & observability | routers/logs.py, event_log.py, backup.sh DB logging, frontend Logs page |
| 9. End-to-end review | full stack (see version-stage-report.md) |
| Final. Concepts page | frontend Concepts page (static, plain-English) |

See [../architecture/system-architecture.md](../architecture/system-architecture.md)
for the service diagram.
