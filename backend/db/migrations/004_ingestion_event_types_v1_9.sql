-- v1.9 follow-up: the manual disable/enable/remove-embeddings/delete-row
-- actions had no matching ingestion_event_type value, so they weren't
-- being logged at all — a real gap against the "every step is logged"
-- requirement (Product Spec 4.14).

ALTER TYPE ingestion_event_type ADD VALUE IF NOT EXISTS 'disabled';
ALTER TYPE ingestion_event_type ADD VALUE IF NOT EXISTS 'enabled';
ALTER TYPE ingestion_event_type ADD VALUE IF NOT EXISTS 'embeddings_removed';
ALTER TYPE ingestion_event_type ADD VALUE IF NOT EXISTS 'document_deleted';
