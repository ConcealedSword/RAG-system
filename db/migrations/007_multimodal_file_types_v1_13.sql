-- Milestone 3: extend documents.file_type for the new formats.
ALTER TYPE file_type ADD VALUE IF NOT EXISTS 'pptx';
ALTER TYPE file_type ADD VALUE IF NOT EXISTS 'xlsx';
ALTER TYPE file_type ADD VALUE IF NOT EXISTS 'csv';
ALTER TYPE file_type ADD VALUE IF NOT EXISTS 'md';
ALTER TYPE file_type ADD VALUE IF NOT EXISTS 'txt';
