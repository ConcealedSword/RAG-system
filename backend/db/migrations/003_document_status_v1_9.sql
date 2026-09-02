-- v1.9: extend documents.status with failed/disabled, add last_error.
-- See Technical Spec section 4 ("Document status, in full") for the
-- meaning of each state.

ALTER TYPE document_status ADD VALUE IF NOT EXISTS 'failed';
ALTER TYPE document_status ADD VALUE IF NOT EXISTS 'disabled';

ALTER TABLE documents ADD COLUMN IF NOT EXISTS last_error TEXT;
