-- Orchestration support tables for the ingestion pipeline (Milestone 2).
-- Not part of the Technical Spec's core data model — plumbing needed to
-- implement "register paths" (4.1) and "scan then approve" (4.2) as two
-- separate steps, since a scan's result must survive until the user
-- approves it.

CREATE TABLE registered_paths (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    host_path TEXT NOT NULL UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE ingestion_scans (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    result JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
