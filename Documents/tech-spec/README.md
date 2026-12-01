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
- Ports allocated (see `M:\Personal Projects\PORTS.md`): frontend 3110, api
  8100, qdrant 6333/6334, postgres 5442, blob-store 9100/9101.

## Deviations and additions found while building Milestones 7-9
- **Endpoints:** the spec lists `POST /feedback` and `GET /logs?stream=...`.
  Built: `POST /chat/feedback` (with `POST /feedback` as an alias) and
  `GET /logs?kind=ingestion|system|question|retrieval|feedback` (+
  `search`, `limit`, `offset`), `GET /logs/export` (CSV),
  `GET /logs/questions/{id}` (full trace). The `evaluation` stream and
  `POST /evaluation/run` are **not built** (no build-plan milestone covers
  them; the `evaluations` table exists but is unused).
- **New endpoints:** `GET/DELETE /chat/conversations[/{id}]`,
  `GET /chat/queries/{id}`, `GET/POST /settings/vlm`,
  `POST /settings/vlm/reingest`.
- **Migration 009** (applied by hand with `psql` on the running stack, since
  Postgres init scripts only run on an empty volume): `app_settings` table;
  `queries.conversation_id / latency_ms / possibly_incomplete /
  standalone_query`; `conversation_state.title / created_at /
  summarized_message_count` + unique index on `conversation_id`; unique
  index on `feedback.query_id` (one row per answer, re-rating updates).
- **Default chat model:** the code previously defaulted to
  `deepseek-r1:14b` even when it wasn't installed; `/chat/query` now uses the
  first installed model from `GET /chat/models` (reasoning models first) and
  rejects an uninstalled one with a clear message.
- **Citation extraction** uses short ids (`c0...`) and `num_predict=900`.
- **Backups** now also write `backup_started/completed/failed` rows to
  `system_events` (best effort; logging can never fail a backup).
- **Frontend:** light/dark theme (Tailwind `darkMode: "class"` + CSS
  overrides in `index.css`, persisted in `localStorage`); pages Chat,
  Ingestion, Logs, Health, Concepts.
- **Drive requirement:** `M:` is a VeraCrypt volume; it must be mounted
  before Docker Desktop starts or bind mounts appear empty.

## Design B ("Meridian") implementation — added 2026-11-20
- **New endpoints:** `GET /map` (document positions for the star map, plus a pending-files count from the latest
  scan) and `GET /health/history?limit=` (recent health checks per service).
- **Migration 010** (`health_checks`; applied by hand to the running stack): one row per service per check
  (`ok`, `latency_ms`). A daemon thread in the API (`health_monitor.py`, every `HEALTH_INTERVAL_SECONDS`, default 60)
  records them and prunes rows older than 3 days. The Health page bars are this real history.
- **Map positions (`routers/map.py`):** mean chunk vector per document (read from Qdrant) pulled 45% toward its folder's
  mean, PCA to 2-D, each axis spread with a 50/50 blend of linear and rank scaling, tiny deterministic jitter; cached
  until the document set changes. Distances are approximate. Folder = first path component under the drive root.
- **Chat payload:** `sources[].text` now carries the full chunk text (max 4000 chars). The viewer needs it to locate
  the exact words.
- **Viewer highlighting:** the converted PDF's text layer is matched client-side against the chunk text
  (`lib/locate.ts`: case/space/punctuation-insensitive, tries the start then later windows). Works for DOCX/PPTX/PDF
  without re-ingestion. If no match, the cited page is shown and the viewer says so. Picture citations use the
  existing bounding-box endpoint.
- **Answer markers:** the API returns statement→chunk citations, not marker positions, so `lib/answerText.ts` places
  each numbered marker after the sentence with the highest word overlap (>= 50%) with the cited statement.
- **Frontend:** colours are CSS variables mapped into Tailwind (`tailwind.config.js` overrides `gray`, `blue`, `white`
  and adds `paper/ink/soft/line/acc`), so the original management screens restyle automatically and dark mode is one
  variable swap. Fonts (Newsreader, Plus Jakarta Sans) load from Google Fonts and fall back to system fonts offline.
- **Dev tip:** Vite's file watcher on the bind mount can miss newly added files; `docker compose restart frontend`
  fixes a stale page.

