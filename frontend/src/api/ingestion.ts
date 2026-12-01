import { API_BASE_URL, apiFetch } from "./client";
import type {
  ApproveDecision,
  ApproveResponse,
  BrowseResult,
  ChunksPage,
  DeletedFileDecision,
  DocumentRecord,
  HighlightRegion,
  RegisteredPath,
  ScanResult,
} from "./types";

export function listPaths(): Promise<RegisteredPath[]> {
  return apiFetch("/ingestion/paths");
}

export function registerPath(path: string): Promise<RegisteredPath> {
  return apiFetch("/ingestion/paths", {
    method: "POST",
    body: JSON.stringify({ path }),
  });
}

export function removePath(id: string): Promise<{ deleted: boolean }> {
  return apiFetch(`/ingestion/paths/${id}`, { method: "DELETE" });
}

export function runScan(): Promise<ScanResult> {
  return apiFetch("/ingestion/scan", { method: "POST" });
}

export function approveScan(
  scanId: string,
  decisions: ApproveDecision[],
  deletedDecisions: DeletedFileDecision[] = [],
  approveAll = false
): Promise<ApproveResponse> {
  return apiFetch("/ingestion/approve", {
    method: "POST",
    body: JSON.stringify({ scan_id: scanId, decisions, deleted_decisions: deletedDecisions, approve_all: approveAll }),
  });
}

export function listDocuments(): Promise<DocumentRecord[]> {
  return apiFetch("/ingestion/documents");
}

export function disableDocument(id: string): Promise<{ id: string; status: string }> {
  return apiFetch(`/ingestion/documents/${id}/disable`, { method: "POST" });
}

export function enableDocument(id: string): Promise<{ id: string; status: string }> {
  return apiFetch(`/ingestion/documents/${id}/enable`, { method: "POST" });
}

export function removeDocumentEmbeddings(
  id: string
): Promise<{ removed: boolean; chunk_count: number }> {
  return apiFetch(`/ingestion/documents/${id}/embeddings`, { method: "DELETE" });
}

export function deleteDocument(id: string): Promise<{ deleted: boolean }> {
  return apiFetch(`/ingestion/documents/${id}`, { method: "DELETE" });
}

export function listDocumentChunks(
  id: string,
  page: number,
  pageSize: number = 20
): Promise<ChunksPage> {
  return apiFetch(`/ingestion/documents/${id}/chunks?page=${page}&page_size=${pageSize}`);
}

export function browsePath(path?: string): Promise<BrowseResult> {
  const query = path ? `?path=${encodeURIComponent(path)}` : "";
  return apiFetch(`/ingestion/browse${query}`);
}

export function documentPreviewUrl(id: string): string {
  return `${API_BASE_URL}/ingestion/documents/${id}/preview`;
}

export function documentRawUrl(id: string): string {
  return `${API_BASE_URL}/ingestion/documents/${id}/raw`;
}

export function getHighlightRegion(
  documentId: string,
  target: { chunkId?: string; imageId?: string }
): Promise<HighlightRegion> {
  const params = new URLSearchParams();
  if (target.chunkId) params.set("chunk_id", target.chunkId);
  if (target.imageId) params.set("image_id", target.imageId);
  return apiFetch(`/ingestion/documents/${documentId}/highlight?${params.toString()}`);
}

export function reingestDocuments(documentIds: string[]): Promise<{ queued: number }> {
  return apiFetch("/ingestion/reingest", { method: "POST", body: JSON.stringify({ document_ids: documentIds }) });
}

export interface IngestProgress {
  active: boolean;
  total: number;
  done: number;
  failed: number;
  queued: number;
  current: string | null;
  current_since: number | null;
  started_at: number | null;
  finished_at: number | null;
  now: number;
  failures: { source_path: string; status: string; message: string }[];
}

export function getIngestProgress(): Promise<IngestProgress> {
  return apiFetch("/ingestion/progress");
}

export interface DocumentText { text: string; file_type: string; truncated: boolean; chunk_text: string | null }
export const getDocumentText = (id: string, chunkId?: string) =>
  apiFetch<DocumentText>(`/ingestion/documents/${id}/text${chunkId ? `?chunk_id=${encodeURIComponent(chunkId)}` : ""}`);
