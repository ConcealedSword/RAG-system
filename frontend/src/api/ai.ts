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

export interface ProviderChoice { id: "ollama" | "portable-ollama" | "openai"; label: string; ok: boolean; models: number; detail: string }
export interface ProviderChoices { active: string; choices: ProviderChoice[] }

/** Checks each choice right now (also the "Rescan" behind the picker). */
export const listProviders = () => apiFetch<ProviderChoices>("/ai/providers");
export const setProvider = (provider: string) =>
  apiFetch<AiProviderInfo>("/ai/provider", { method: "POST", body: JSON.stringify({ provider }) });
