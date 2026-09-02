# Tech Spec (build-facing notes)

The authoritative technical spec is
[../notes-rag-technical-spec.md](../notes-rag-technical-spec.md) — this
folder holds build-time notes/deviations discovered while implementing it,
kept separate so the original spec stays untouched as a reference.

## Confirmed at build time
- `bge-m3` (the spec's embedding model) was not pulled in the portable
  Ollama install as of Milestone 2 — pulled directly via `POST /api/pull`
  and confirmed at `http://localhost:11500/api/embed` (1024-dim vectors,
  matches `EMBEDDING_DIM` in `ingestion-worker/worker/embeddings.py`).
  `current_models.md` updated accordingly.
- LLM/VLM tag availability for the chat/caption pickers (Technical Spec
  §2) is still to be confirmed against
  `M:\Personal Projects\Portable-Ollama\documents\current_models.md` —
  tracked for Milestone 5, not yet needed.
- Drive bind-mount source path resolved to `M:\Personal Projects` (per user
  instruction), mounted read-only at `/mnt/drive` in `api` and
  `ingestion-worker`.
- Ports allocated (see `M:\Personal Projects\PORTS.md`): frontend 3100, api
  8100, qdrant 6333/6334, postgres 5442, blob-store 9100/9101.
