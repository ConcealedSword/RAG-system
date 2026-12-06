import { apiFetch } from "./client";

export interface ExpectedDoc { file_type?: string; document_id: string; chunk_id: string | null; source_path: string; name: string; page: number | null }
export interface EvalQuestion { id: string; question: string; note: string | null; match_level: "document" | "passage"; created_at: string; expected: ExpectedDoc[] }
export interface Suggestion { query_id: string; question: string; expected: { document_id: string; name: string; source_path: string }[] }
export interface DocHit { document_id: string; source_path: string; name: string }

export interface Metrics { hit: number; recall: number; precision: number; mrr: number; ndcg: number; use_mmr?: boolean; status?: string; completed?: number; retrieval_scored?: number; answer_model?: string; judge_model?: string; faithfulness?: number | null; answer_relevancy?: number | null; faithfulness_count?: number; answer_relevancy_count?: number }
export interface FileRef { document_id: string; name: string; source_path: string; file_type: string }
export interface QuestionResult extends Metrics {
  question_id: string; question: string; level: string; expected: string[]; first_relevant_rank: number | null;
  expected_files?: FileRef[]; top_results?: FileRef[];  // missing on runs saved before file links existed
  answer?: string; answer_quality?: { faithfulness?: number | null; answer_relevancy?: number | null; error?: string; faithfulness_error?: string; answer_relevancy_error?: string };
  contexts?: { document_id: string; chunk_id: string; text: string }[];
  retrieval_error?: string;
}
export interface RunSummary { id: string; started_at: string; provider: string; embedding_model: string; k: number; question_count: number; metrics: Metrics }
export interface RunDetail extends RunSummary { per_question: QuestionResult[]; seconds?: number }

export const qualityStatus = () => apiFetch<{ tables_ready: boolean; setup_hint: string }>("/quality/status");
export const listQuestions = () => apiFetch<EvalQuestion[]>("/quality/questions");
export const addQuestion = (body: { question: string; note?: string; match_level?: string; expected: { document_id: string; chunk_id?: string | null }[]; source_query_id?: string }) =>
  apiFetch<{ id: string }>("/quality/questions", { method: "POST", body: JSON.stringify(body) });
export const deleteQuestion = (id: string) => apiFetch<unknown>(`/quality/questions/${id}`, { method: "DELETE" });
export const searchDocs = (q: string) => apiFetch<DocHit[]>(`/quality/documents?q=${encodeURIComponent(q)}`);
export const listSuggestions = () => apiFetch<Suggestion[]>("/quality/suggestions");
export const runTestSet = (k: number, useMmr = false, answerQuality = false, answerModel?: string, limit?: number) => apiFetch<RunDetail>("/quality/run", { method: "POST", body: JSON.stringify({ k, use_mmr: useMmr, answer_quality: answerQuality, answer_model: answerModel, limit }) });
export const listRuns = () => apiFetch<RunSummary[]>("/quality/runs");
export const getRun = (id: string) => apiFetch<RunDetail>(`/quality/runs/${id}`);
