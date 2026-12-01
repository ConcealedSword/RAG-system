import { API_BASE_URL, apiFetch } from "./client";

export interface ModelsResponse {
  recommended_reasoning_models: string[];
  other_installed_models: string[];
  default: string | null;
}

export interface Citation {
  id: string;
  statement: string;
  chunk_id: string | null;
  image_id: string | null;
  document_id: string | null;
  source_path: string | null;
  file_type: string | null;
  page_or_slide_number: number | null;
}

export interface SourceChunk {
  chunk_id: string;
  document_id: string;
  source_path: string;
  file_type: string;
  page_or_slide_number: number | null;
  chunk_type: string;
  snippet: string;
  text: string;
  bm25_rank: number | null;
  vector_rank: number | null;
  fused_rank: number | null;
  bm25_score?: number | null;
  vector_score?: number | null;
  fused_score?: number | null;
  cited: boolean;
}

export interface AnswerImage {
  chunk_id: string;
  image_id: string;
  document_id: string;
  url: string;
  caption: string;
}

export interface RetrievalIteration {
  iteration_number: number;
  query_used: string;
  trigger_reasoning: string | null;
  sufficiency_judgment: string | null;
  chunk_count: number;
  top_sources: { source_path: string; page_or_slide_number: number | null; snippet: string }[];
}

export interface FeedbackState {
  rating: "up" | "down";
  comment: string | null;
}

export interface AnswerPayload {
  query_id: string;
  conversation_id: string | null;
  query_text: string;
  standalone_query: string | null;
  model: string;
  answer_text: string;
  reasoning_trace: string | null;
  possibly_incomplete: boolean;
  latency_ms: number | null;
  created_at: string;
  citations: Citation[];
  sources: SourceChunk[];
  images: AnswerImage[];
  iterations: RetrievalIteration[];
  feedback: FeedbackState | null;
  memory?: { summarized: boolean; summarized_message_count: number };
}

export interface ConversationSummary {
  conversation_id: string;
  title: string;
  updated_at: string;
  turn_count: number;
}

export interface ConversationDetail {
  conversation_id: string;
  title: string | null;
  summary_text: string | null;
  summarized_message_count: number;
  window_size: number;
  turns: AnswerPayload[];
}

export const imageUrl = (path: string) => `${API_BASE_URL}${path}`;

export function listModels(): Promise<ModelsResponse> {
  return apiFetch("/chat/models");
}

export function askQuestion(body: {
  query: string;
  conversation_id: string;
  model?: string;
}): Promise<AnswerPayload> {
  return apiFetch("/chat/query", { method: "POST", body: JSON.stringify(body) });
}

export function listConversations(): Promise<ConversationSummary[]> {
  return apiFetch("/chat/conversations");
}

export function getConversation(id: string): Promise<ConversationDetail> {
  return apiFetch(`/chat/conversations/${id}`);
}

export function deleteConversation(id: string): Promise<{ deleted: boolean }> {
  return apiFetch(`/chat/conversations/${id}`, { method: "DELETE" });
}

export function submitFeedback(body: {
  query_id: string;
  rating: "up" | "down";
  comment?: string;
}): Promise<unknown> {
  return apiFetch("/chat/feedback", { method: "POST", body: JSON.stringify(body) });
}

// ---- VLM (image-captioning model) settings ----

export interface VlmSettings {
  current_model: string;
  available_models: string[];
  ollama_error: string | null;
  stale_document_count: number;
  stale_documents: string[];
  reingest: { running: boolean; total: number; done: number; last_error: string | null };
}

export function getVlmSettings(): Promise<VlmSettings> {
  return apiFetch("/settings/vlm");
}

export function setVlmModel(model: string): Promise<VlmSettings> {
  return apiFetch("/settings/vlm", { method: "POST", body: JSON.stringify({ model }) });
}

export function startVlmReingest(): Promise<{ started: number }> {
  return apiFetch("/settings/vlm/reingest", { method: "POST" });
}

// ---- Logs ----

export type LogKind = "ingestion" | "system" | "question" | "retrieval" | "feedback";

export interface LogEntry {
  created_at: string;
  kind: LogKind;
  action: string;
  subject: string | null;
  detail: Record<string, unknown>;
  ref: string;
}

export interface LogsResponse {
  total: number;
  limit: number;
  offset: number;
  counts_by_kind: Record<LogKind, number>;
  entries: LogEntry[];
}

export function getLogs(params: {
  kind?: LogKind | "";
  search?: string;
  limit?: number;
  offset?: number;
}): Promise<LogsResponse> {
  const q = new URLSearchParams();
  if (params.kind) q.set("kind", params.kind);
  if (params.search) q.set("search", params.search);
  q.set("limit", String(params.limit ?? 50));
  q.set("offset", String(params.offset ?? 0));
  return apiFetch(`/logs?${q.toString()}`);
}

export function getQuestionTrace(queryId: string): Promise<AnswerPayload> {
  return apiFetch(`/logs/questions/${queryId}`);
}
