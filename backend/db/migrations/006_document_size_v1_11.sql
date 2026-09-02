-- Ingestion status list now shows file size per document.
ALTER TABLE documents ADD COLUMN IF NOT EXISTS size_bytes BIGINT;
