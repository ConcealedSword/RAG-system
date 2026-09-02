-- v1.10: "view chunks" needs a stable, correct document-order sort.
-- chunks previously had no ordinal column — page_or_slide_number alone
-- doesn't work for DOCX (always NULL) and UUIDs aren't insertion-ordered.
-- Existing rows get chunk_index=0 (order not reconstructable after the
-- fact); re-ingesting a document backfills it correctly going forward.

ALTER TABLE chunks ADD COLUMN IF NOT EXISTS chunk_index INTEGER NOT NULL DEFAULT 0;
