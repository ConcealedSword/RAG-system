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
Question (+ optional scope/model) → BM25 search + BGE-M3 vector search
(independent) → RRF fusion → LLM generation (Ollama) with delimited
retrieved context → claim/citation extraction → answer with reasoning
trace + citations + inline images (fetched from blob store) rendered in
chat.

## Flow C — Preview
Citation or ingestion-page click → `/ingestion/documents/{id}/preview` →
preview generated on the fly from the raw file at its bind-mounted
`source_path` (native PDF render for PDFs, converted-to-PDF render for
other formats — never from blob store, which holds only extracted images)
→ bounding-box highlight at the cited chunk's location.

## Milestone → architecture mapping
| Milestone | Primary components touched |
|---|---|
| 1. Infrastructure skeleton | docker-compose, all services, Postgres schema |
| 2. Ingestion (text-first) | ingestion-worker extractors (pdf, docx), api ingestion routers |
| 3. Multi-modal ingestion | ingestion-worker extractors (pptx, xlsx/csv, OCR, images) |
| 4. Retrieval pipeline | api/retrieval (bm25, vector_search, rrf_fusion) |
| 5. Generation, citations, reasoning | api/generation, Ollama integration |
| 6. Document preview + highlighting | api preview endpoint, frontend viewer |
| 7. Chat UX polish | api/memory, frontend chat page, feedback |
| 8. Logging & observability | ingestion_events/system_events/queries tables, logs endpoint |
| 9. End-to-end review | full stack |

See [../architecture/system-architecture.md](../architecture/system-architecture.md)
for the service diagram.
