-- Initial schema per Technical Spec section 4 (data model)

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

CREATE TYPE file_type AS ENUM ('pdf', 'pptx', 'xlsx', 'csv', 'docx', 'image');
CREATE TYPE document_status AS ENUM ('active', 'missing', 'removed');
CREATE TYPE chunk_type AS ENUM ('text', 'table', 'image_caption');
CREATE TYPE feedback_rating AS ENUM ('up', 'down');
CREATE TYPE ingestion_event_type AS ENUM (
  'scan', 'new_file', 'modified_file', 'deleted_file',
  'approved', 'declined', 'error', 'timeout'
);
CREATE TYPE system_event_type AS ENUM (
  'startup', 'shutdown', 'model_load', 'model_switch', 'error', 'other'
);
CREATE TYPE evaluation_metric AS ENUM (
  'context_precision', 'context_recall', 'context_relevance',
  'faithfulness', 'answer_relevance', 'answer_correctness'
);

CREATE TABLE documents (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    source_path TEXT NOT NULL UNIQUE,
    file_type file_type NOT NULL,
    content_hash TEXT NOT NULL,
    last_modified TIMESTAMPTZ NOT NULL,
    status document_status NOT NULL DEFAULT 'active',
    project_scope TEXT,
    ingested_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE chunks (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    chunk_text TEXT NOT NULL,
    chunk_type chunk_type NOT NULL DEFAULT 'text',
    page_or_slide_number INT,
    bounding_box JSONB,
    overlap_with_prev BOOLEAN NOT NULL DEFAULT false,
    vector_id TEXT
);

CREATE TABLE images (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    blob_path TEXT NOT NULL,
    page_or_slide_number INT,
    bounding_box JSONB,
    caption_text TEXT,
    caption_model TEXT,
    clip_vector_id TEXT
);

CREATE TABLE queries (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    query_text TEXT NOT NULL,
    project_scope TEXT,
    llm_used TEXT,
    retrieved_chunks JSONB,
    reasoning_trace TEXT,
    answer_text TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE citations (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    query_id UUID NOT NULL REFERENCES queries(id) ON DELETE CASCADE,
    answer_statement TEXT NOT NULL,
    chunk_id UUID REFERENCES chunks(id),
    image_id UUID REFERENCES images(id)
);

CREATE TABLE evaluations (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    query_id UUID NOT NULL REFERENCES queries(id) ON DELETE CASCADE,
    metric_name evaluation_metric NOT NULL,
    score NUMERIC NOT NULL,
    evaluator_model TEXT NOT NULL,
    evaluator_version TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE feedback (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    query_id UUID NOT NULL REFERENCES queries(id) ON DELETE CASCADE,
    rating feedback_rating NOT NULL,
    comment TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE ingestion_events (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    event_type ingestion_event_type NOT NULL,
    file_path TEXT,
    detail JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE system_events (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    event_type system_event_type NOT NULL,
    component TEXT NOT NULL,
    detail JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE conversation_state (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    conversation_id UUID NOT NULL,
    window_messages JSONB NOT NULL DEFAULT '[]'::jsonb,
    summary_text TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_chunks_document_id ON chunks(document_id);
CREATE INDEX idx_images_document_id ON images(document_id);
CREATE INDEX idx_citations_query_id ON citations(query_id);
CREATE INDEX idx_evaluations_query_id ON evaluations(query_id);
CREATE INDEX idx_feedback_query_id ON feedback(query_id);
CREATE INDEX idx_ingestion_events_created_at ON ingestion_events(created_at);
CREATE INDEX idx_system_events_created_at ON system_events(created_at);
CREATE INDEX idx_conversation_state_conversation_id ON conversation_state(conversation_id);
