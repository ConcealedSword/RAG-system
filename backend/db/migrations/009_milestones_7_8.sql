-- Milestones 7 & 8: conversation memory, feedback upsert, runtime settings
-- (VLM picker), and richer query logging. Safe to re-run.

CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE queries ADD COLUMN IF NOT EXISTS conversation_id UUID;
ALTER TABLE queries ADD COLUMN IF NOT EXISTS latency_ms INTEGER;
ALTER TABLE queries ADD COLUMN IF NOT EXISTS possibly_incomplete BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE queries ADD COLUMN IF NOT EXISTS standalone_query TEXT;
CREATE INDEX IF NOT EXISTS idx_queries_conversation_id ON queries(conversation_id);
CREATE INDEX IF NOT EXISTS idx_queries_created_at ON queries(created_at);

ALTER TABLE conversation_state ADD COLUMN IF NOT EXISTS title TEXT;
ALTER TABLE conversation_state ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE conversation_state ADD COLUMN IF NOT EXISTS summarized_message_count INTEGER NOT NULL DEFAULT 0;
CREATE UNIQUE INDEX IF NOT EXISTS uq_conversation_state_conversation_id ON conversation_state(conversation_id);

-- One feedback row per answer; re-rating updates it.
CREATE UNIQUE INDEX IF NOT EXISTS uq_feedback_query_id ON feedback(query_id);
