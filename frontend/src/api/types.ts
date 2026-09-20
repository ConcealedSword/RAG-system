export interface RegisteredPath {
  id: string;
  host_path: string;
  created_at: string;
}

export interface ScanEntryNewOrModified {
  source_path: string;
  file_type: string;
  size_bytes: number;
  document_id?: string;
}

export interface ScanEntryDeleted {
  source_path: string;
  document_id: string;
}

export interface ScanWarning {
  registered_path?: string;
  error: string;
}

export interface ScanResult {
  scan_id: string;
  created_at: string;
  new: ScanEntryNewOrModified[];
  modified: ScanEntryNewOrModified[];
  deleted: ScanEntryDeleted[];
  unchanged_count: number;
  warnings: ScanWarning[];
}

export type ApproveAction = "approve" | "decline";
export type DeletedFileChoice = "remove" | "keep";

export interface ApproveDecision {
  source_path: string;
  action: ApproveAction;
}

export interface DeletedFileDecision {
  source_path: string;
  action: DeletedFileChoice;
}

export interface ApproveResultItem {
  source_path: string;
  status: "success" | "error" | "timeout" | "size_exceeded";
  chunk_count?: number;
  image_count?: number;
  document_id?: string;
  message?: string;
  size_bytes?: number;
}

export interface DeletedResultItem {
  source_path: string;
  action: "removed" | "kept_as_missing";
  chunk_count?: number;
  image_count?: number;
}

export interface ApproveResponse {
  jobs_submitted: number;
  results: ApproveResultItem[];
  deleted_results: DeletedResultItem[];
}

export interface Chunk {
  id: string;
  chunk_text: string;
  chunk_type: string;
  page_or_slide_number: number | null;
  overlap_with_prev: boolean;
  chunk_index: number;
}

export interface ChunksPage {
  total: number;
  page: number;
  page_size: number;
  chunks: Chunk[];
}

export interface BrowseEntry {
  name: string;
  host_path: string;
  is_dir: boolean;
  supported: boolean;
}

export interface BrowseResult {
  path: string;
  parent: string | null;
  entries: BrowseEntry[];
}

export type DocumentStatus = "active" | "failed" | "disabled" | "missing" | "removed";

export interface DocumentRecord {
  id: string;
  source_path: string;
  file_type: string;
  status: DocumentStatus;
  last_error: string | null;
  content_hash: string;
  size_bytes: number | null;
  last_modified: string;
  ingested_at: string;
}

export interface BoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface HighlightRegion {
  page_or_slide_number: number | null;
  bounding_box: BoundingBox | null;
}
