import { ReactNode, createContext, useContext, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { listModels } from "../api/chat";

const KEY = "rag-chat-model";

interface Ctx {
  model: string;
  setModel: (m: string) => void;
  groups: { label: string; items: string[] }[];
  loading: boolean;
}
const ModelCtx = createContext<Ctx>({ model: "", setModel: () => {}, groups: [], loading: true });

/** Which AI answers your questions. Chosen in the header, remembered between visits. */
export function ModelProvider({ children }: { children: ReactNode }) {
  const q = useQuery({ queryKey: ["chat-models"], queryFn: listModels });
  const [saved, setSaved] = useState(() => localStorage.getItem(KEY) ?? "");
  const value = useMemo<Ctx>(() => {
    const rec = q.data?.recommended_reasoning_models ?? [];
    const other = q.data?.other_installed_models ?? [];
    const all = [...rec, ...other];
    const model = all.includes(saved) ? saved : q.data?.default ?? "";
    return {
      model,
      setModel: (m) => { localStorage.setItem(KEY, m); setSaved(m); },
      groups: [
        ...(rec.length ? [{ label: "Reasoning models (recommended)", items: rec }] : []),
        { label: "Other installed models", items: other },
      ],
      loading: q.isLoading,
    };
  }, [q.data, q.isLoading, saved]);
  return <ModelCtx.Provider value={value}>{children}</ModelCtx.Provider>;
}
export const useModel = () => useContext(ModelCtx);
