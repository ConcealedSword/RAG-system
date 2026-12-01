# Plan — switchable AI provider (Ollama / Portable Ollama / OpenAI)

Status: **built 2026-12-01** (phases 1-3 and the mocked tests). Live test with a real OpenAI key not done; run `python -m app.ai_selftest` once. Written 2026-11-20 after the user's decisions (below).

## Goal
Anyone can run the system without knowing about the author's "Portable Ollama". One setting in `.env` chooses where the AI runs:

| `AI_PROVIDER` | Meaning | Address |
|---|---|---|
| `ollama` | A normal Ollama install (**default**) | `OLLAMA_URL` (default `http://host.docker.internal:11434`) |
| `portable-ollama` | The author's portable Ollama | `PORTABLE_OLLAMA_URL` (default `http://host.docker.internal:11500`) |
| `openai` | OpenAI API (or any OpenAI-compatible service) | `OPENAI_BASE_URL` (default `https://api.openai.com/v1`) |

If `AI_PROVIDER` is unset, behaviour is exactly as today (`OLLAMA_BASE_URL`), so nothing breaks for existing setups.

## Decisions taken (user, 2026-11-20)
- One switch only (no per-task overrides).
- OpenAI defaults: chat and pictures `gpt-4o-mini`; embeddings `text-embedding-3-small` at **1024 dimensions**.
- Support OpenAI-compatible services (Azure OpenAI, LM Studio, ...) through the optional `OPENAI_BASE_URL`.
- **Mocked tests only** (no live tests with a real key). The OpenAI path is therefore unproven against the real service
  until the user runs the built-in self-test (below).
- The secret lives in a separate, git-ignored `.env.openai`.

## Configuration
- `.env` (committed example): `AI_PROVIDER`, `OLLAMA_URL`, `PORTABLE_OLLAMA_URL`, optional `CHAT_MODEL`, `EMBEDDING_MODEL`,
  `VLM_MODEL`, `EMBEDDING_DIMENSIONS=1024`. Legacy `OLLAMA_BASE_URL` still honoured as an explicit override.
- `.env.openai` (git-ignored; `.env.openai.example` committed): `OPENAI_API_KEY`, optional `OPENAI_BASE_URL`,
  optional `OPENAI_CHAT_MODELS` (comma list shown in the picker).
- `docker-compose.yml`: `api` and `ingestion-worker` get `env_file: [.env, {path: .env.openai, required: false}]`
  (Compose 5.1 supports optional env files). The frontend never receives the key.
- `.gitignore`: add `.env.openai`.
- Secrets handling: never logged, never returned by an endpoint; Health shows only "key accepted / rejected / missing".

## Code changes
**Provider layer** (small package in both `api` and `ingestion-worker`; Ollama code is moved, not rewritten):
- `chat(model, messages, think, max_tokens)` -> `{content, thinking}`. OpenAI: Chat Completions via httpx; JSON mode for the two
  steps that need JSON (sufficiency, citations); `max_completion_tokens`; no temperature for reasoning models; retries with
  back-off and `Retry-After`; plain-English errors (bad key, missing key, quota, rate limit, unknown model).
- `embed(texts)` -> vectors. OpenAI: `/embeddings` with `dimensions`, batches of <= 100.
- `caption(image_bytes)` -> text. OpenAI: vision via `image_url` data URI.
- `list_models()`, `vision_models()`, `describe()` (label, cloud yes/no) and `health()` per provider.
- Everything that currently calls Ollama directly (`llm_client.py`, `models.py`, both `embeddings.py`, `vlm_caption.py`,
  `settings.py`, `main.check_ollama`, error messages in `chat.py`) goes through it. No other code changes.
- Per-provider remembered choices: chat model in the browser (`rag-chat-model:<provider>`), picture model in
  `app_settings` as `vlm_model:<provider>`.
- `GET /ai/provider` -> `{provider, label, cloud, embedding: {model, dim, collection, ready, progress}}`.

**Search index when the embedding model changes**
- Collection name is derived from embedding model + size. The current bge-m3 @ 1024 keeps the name `chunks` (no migration).
  Others use `chunks__<model>_<dim>`.
- Switching `ollama` <-> `portable-ollama` needs **no** re-index (same embedding model, same collection).
- Switching to `openai` shows a "Re-index for this AI provider" banner (Files page + chat). One button re-embeds from the
  **stored chunk text** in Postgres (no re-reading, scanning or OCR) with a progress bar; estimate shown first
  (current data: 489 chunks, ~95k tokens, a fraction of a cent). Switching back is instant (old collection kept).
- Until the new collection is ready, chat explains why instead of giving poor answers.

**UI**
- Header badge for the active provider (e.g. "Portable Ollama" / "OpenAI · cloud"); one-time confirmation the first time
  OpenAI is used ("your questions and the passages used will be sent to OpenAI").
- Wording that claims "100% local" (Concepts page, ticker/footers, docs) becomes provider-aware.
- "The model's own thinking" will be empty on OpenAI (the API does not expose it); UI already handles that.
- Provider is chosen in `.env` only (as requested); the UI shows it read-only.

**Setup**
- `launch.bat` reads `AI_PROVIDER`: `ollama` checks 11434; `portable-ollama` checks 11500 and points at the optional
  `PORTABLE_OLLAMA_LAUNCHER`; `openai` checks `.env.openai` has a non-placeholder key and skips the Ollama check.
- README: new "Choose your AI provider" section; Ollama becomes one of three options; author-specific paths generalised.
- Manual, tech spec, Concepts page, `.env.example` updated.

## Testing (mocked only, by decision)
- Adapter tests with simulated HTTP responses: request shapes, JSON mode, batching, retry/back-off, each error message.
- Regression on the real running system with `AI_PROVIDER=portable-ollama`: a real question, an ingest and a picture caption
  behave as today.
- Index switch tested against a small fake set: new collection created, re-embed from stored text, progress, switch back.
- Browser test: badge, confirmation, banner states, model pickers per provider, health card.
- **Self-test for the user:** `docker compose exec api python -m app.providers.selftest` makes three tiny calls (list models,
  one embedding, one short chat), prints pass/fail per call without printing the key, costs well under a cent. Run it once
  after adding the key.

## Phases
1. Provider layer + config + compose/env files (behaviour unchanged by default).
2. Index management: collection naming, `/ai/provider`, re-embed job, banner.
3. UI badge/consent, wording, `launch.bat`, README and docs.
4. Mocked tests, regression run, browser test, documentation, push.

## Risks and limits
- OpenAI path unproven against the real service until the self-test is run (decision above).
- Cloud use sends document text and images to OpenAI; mitigated by badge + confirmation, not by design.
- Model behaviour differs (JSON reliability, answer style, no visible reasoning trace); citations and the "search again" loop
  should work but need watching on first real use.
- Rate limits / cost are the user's account; no spending cap is enforced by the app (token counts could be logged later).

## Out of scope
Per-task providers, switching provider from the UI, streaming answers, other cloud vendors' native APIs.
