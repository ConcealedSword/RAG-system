# RAG System — Database changes (run by the user, not by Claude)

## 2026-12-01 — Quality page tables (test set and runs)

**Why:** the new Quality page stores a test set of questions with their known-right files, and the
results of each scoring run. Three new tables; nothing existing is changed.

**Status: RUN on 2026-12-01 (after a backup). Verified: tables created, add/run/list/delete endpoints work; smoke-test rows removed.**

**Before running:** take a backup (`docker exec rag-backup /scripts/backup.sh`).

```sql
BEGIN;

CREATE TABLE IF NOT EXISTS eval_questions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    question TEXT NOT NULL,
    note TEXT,
    match_level TEXT NOT NULL DEFAULT 'document' CHECK (match_level IN ('document', 'passage')),
    source_query_id UUID REFERENCES queries(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS eval_expected (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    question_id UUID NOT NULL REFERENCES eval_questions(id) ON DELETE CASCADE,
    document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    chunk_id UUID REFERENCES chunks(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS eval_runs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    provider TEXT,
    embedding_model TEXT,
    k INT NOT NULL,
    question_count INT NOT NULL,
    metrics JSONB NOT NULL,
    per_question JSONB NOT NULL
);

CREATE INDEX IF NOT EXISTS eval_expected_question_idx ON eval_expected (question_id);

SELECT to_regclass('eval_questions'), to_regclass('eval_expected'), to_regclass('eval_runs');

COMMIT;
```

Run with: `docker exec -i rag-postgres psql -U rag -d rag < this-sql.sql`
(or paste into `docker exec -it rag-postgres psql -U rag -d rag`).

**Undo:** `DROP TABLE eval_runs, eval_expected, eval_questions;`

## 2026-11-30 — Fix paths of 2 moved documents

**Why:** the folder `M:\Personal Projects\Local Ollama Github` was moved to
`M:\Personal Projects\Insta Github Interesting Projects\Local Ollama Github`.
Two ingested documents therefore show status `missing`. Both files were found
at the new location and matched by SHA-256 content hash, so the existing
chunks and vectors are still valid. Qdrant payloads hold only `document_id`,
so nothing in Qdrant needs to change.

**Status: APPLIED 2026-11-30** at the user's request, after backup `20261130T064742Z`.
Both statements returned `UPDATE 1`, committed, and both documents are `active`.

**Before running:** take a backup (`docker compose run --rm backup /scripts/backup.sh`).

```sql
BEGIN;

UPDATE documents
SET source_path = 'M:\Personal Projects\Insta Github Interesting Projects\Local Ollama Github\local-hermes-portable\llama\CachyLLama\docs\development\llama-star\idea-arch.pdf',
    status = 'active'
WHERE source_path = 'M:\Personal Projects\Local Ollama Github\local-hermes-portable\llama\CachyLLama\docs\development\llama-star\idea-arch.pdf'
  AND status = 'missing';

UPDATE documents
SET source_path = 'M:\Personal Projects\Insta Github Interesting Projects\Local Ollama Github\local-hermes-portable\llama\CachyLLama\tools\ui\tests\stories\fixtures\assets\example.pdf',
    status = 'active'
WHERE source_path = 'M:\Personal Projects\Local Ollama Github\local-hermes-portable\llama\CachyLLama\tools\ui\tests\stories\fixtures\assets\example.pdf'
  AND status = 'missing';

-- Expect: UPDATE 1 twice. If not, ROLLBACK instead of COMMIT.
SELECT source_path, status FROM documents WHERE source_path LIKE '%Insta Github%';

COMMIT;
```

Run with:
`docker exec -i rag-postgres psql -U rag -d rag < this-sql.sql`
(or paste into `docker exec -it rag-postgres psql -U rag -d rag`).

**Not changed:** `ingestion_events.file_path` keeps the old path (it is history).
