import { apiFetch } from "./client";

export interface AiProviderInfo {
  provider: "legacy" | "ollama" | "portable-ollama" | "openai";
  label: string;
  /** true when questions and passages leave this PC (OpenAI) */
  cloud: boolean;
  /** true only for the author's portable Ollama, which the app can restart */
  restartable: boolean;
  embedding_model: string;
  embedding_dim: number;
  collection: string;
  key_set: boolean | null;
  index: {
    ready: boolean;
    points: number;
    chunks: number;
    reindex: { running: boolean; total: number; done: number; error: string | null };
  };
}

export const getAiProvider = () => apiFetch<AiProviderInfo>("/ai/provider");
export const startReindex = () => apiFetch<unknown>("/ai/reindex", { method: "POST" });
