-- Milestone 5: ReAct loop needs to persist its per-iteration trajectory.
-- Named in the Technical Spec's data model (section 4) but never actually
-- created by 001_init.sql.

CREATE TABLE IF NOT EXISTS retrieval_iterations (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    query_id UUID NOT NULL REFERENCES queries(id) ON DELETE CASCADE,
    iteration_number INT NOT NULL,
    trigger_reasoning TEXT,
    reformulated_query_text TEXT,
    retrieved_chunks JSONB,
    sufficiency_judgment TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_retrieval_iterations_query_id ON retrieval_iterations(query_id);
