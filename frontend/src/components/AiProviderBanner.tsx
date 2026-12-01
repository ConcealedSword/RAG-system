import { useState } from "react";
import { createPortal } from "react-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ProviderChoice, getAiProvider, listProviders, setProvider, startReindex } from "../api/ai";

export const useAiProvider = () =>
  useQuery({
    queryKey: ["ai-provider"],
    queryFn: getAiProvider,
    // poll quickly while re-indexing, slowly otherwise
    refetchInterval: (q) => (q.state.data?.index.reindex.running ? 2000 : 60000),
  });

/** Header badge: which AI is in use. Click it to choose another one. */
export function AiBadge() {
  const { data } = useAiProvider();
  const [open, setOpen] = useState(false);
  if (!data) return null;
  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className={`max-md:hidden text-xs font-semibold px-2.5 py-1 rounded-full border ${data.cloud ? "border-amber-500 text-amber-700" : "border-line2 text-soft hover:text-ink"}`}
        title="Click to choose where the AI runs"
      >
        {data.label}{data.cloud ? " · cloud" : ""} ▾
      </button>
      {/* portal: the header's blur effect would otherwise trap this fixed dialog inside the header */}
      {open && createPortal(<ProviderPicker active={data.provider} onClose={() => setOpen(false)} />, document.body)}
    </>
  );
}

const HELP: Record<string, string> = {
  ollama: "Your own Ollama on this computer. Nothing leaves your machine.",
  "portable-ollama": "The portable Ollama bundled with the author's drive. Nothing leaves your machine.",
  openai: "The OpenAI API. Questions and the passages used are sent to OpenAI. The key stays in .env.openai.",
};

function ProviderPicker({ active, onClose }: { active: string; onClose: () => void }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["ai-providers"], queryFn: listProviders, staleTime: 0, gcTime: 0 });
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const current = active === "legacy" ? "ollama" : active;

  const choose = async (c: ProviderChoice) => {
    if (c.id === current || !c.ok) return;
    if (c.id === "openai" && !window.confirm("OpenAI is a cloud service: your questions, the passages the app finds and any pictures it reads will be sent to it. Switch anyway?")) return;
    setBusy(c.id); setErr("");
    try {
      await setProvider(c.id);
      await qc.invalidateQueries();  // model lists, health, index status all depend on the provider
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not switch.");
    } finally {
      setBusy("");
    }
  };

  return (
    <div className="fixed inset-0 z-[70] bg-black/45 flex items-center justify-center p-4 overflow-auto" onClick={onClose} role="dialog" aria-label="Choose AI provider">
      <div className="bg-paper border border-line rounded-2xl shadow-card w-full max-w-lg max-h-[90vh] flex flex-col text-ink" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 pt-4 pb-1 shrink-0">
          <h3 className="font-semibold text-base m-0">Where should the AI run?</h3>
          <button onClick={onClose} aria-label="Close" className="w-8 h-8 rounded-md text-soft hover:text-ink">✕</button>
        </div>
        <p className="px-5 text-[13px] text-soft m-0 mb-2 shrink-0">The models you have installed are listed automatically. Switching to a different embedding model needs a one-time re-index.</p>
        <div className="px-3 pb-2 flex-1 min-h-0 overflow-auto">
          {q.isLoading && <p className="px-2 py-4 text-sm text-dim">Checking what is available…</p>}
          {q.data?.choices.map((c) => (
            <button key={c.id} onClick={() => choose(c)} disabled={!c.ok || !!busy}
              className={`w-full text-left rounded-xl border px-3.5 py-3 mb-2 flex items-start gap-3 ${c.id === current ? "border-acc bg-wash" : "border-line hover:bg-wash"} ${!c.ok ? "opacity-60 cursor-not-allowed" : ""}`}>
              <i className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${c.ok ? "bg-green-600" : "bg-red-500"}`} />
              <span className="flex-1 min-w-0">
                <span className="block font-semibold text-sm">{c.label}{c.id === current ? " · in use" : ""}{busy === c.id ? " · switching…" : ""}</span>
                <span className="block text-xs text-soft">{HELP[c.id]}</span>
                <span className={`block text-xs mt-0.5 ${c.ok ? "text-green-700" : "text-red-700"}`}>{c.detail}</span>
              </span>
            </button>
          ))}
          {err && <p className="px-2 pb-2 text-sm text-red-700">{err}</p>}
        </div>
        <div className="px-5 py-3 border-t border-line flex justify-between items-center shrink-0">
          <button onClick={() => q.refetch()} disabled={q.isFetching} className="h-8 px-3 rounded-[9px] border border-line2 text-[13px] font-semibold">
            {q.isFetching ? "Scanning…" : "Rescan models"}
          </button>
          <button onClick={onClose} className="h-8 px-4 rounded-[9px] bg-acc text-white text-[13px] font-semibold">Done</button>
        </div>
      </div>
    </div>
  );
}

/** Shown on Ask and Files: a one-time cloud notice, a missing-key warning, and the re-index prompt. */
export default function AiProviderBanner() {
  const { data } = useAiProvider();
  const qc = useQueryClient();
  const ackKey = data ? `ai.cloudAck:${data.provider}` : "";
  const [acked, setAcked] = useState(false);
  const [err, setErr] = useState("");
  if (!data) return null;

  const seen = acked || (ackKey !== "" && localStorage.getItem(ackKey) === "1");
  const { index } = data;
  const r = index.reindex;
  const box = "max-w-[1180px] mx-auto mt-3 px-7";
  const card = "rounded-xl border px-4 py-3 text-sm flex flex-wrap items-center gap-3";

  const reindex = async () => {
    setErr("");
    try {
      await startReindex();
      qc.invalidateQueries({ queryKey: ["ai-provider"] });
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not start the re-index.");
    }
  };

  return (
    <>
      {data.provider === "openai" && data.key_set === false && (
        <div className={box}>
          <div className={`${card} border-red-400 bg-red-50 text-red-800`}>
            No OpenAI key was found. Put <code>OPENAI_API_KEY</code> in the <code>.env.openai</code> file, then restart the stack.
          </div>
        </div>
      )}

      {data.cloud && !seen && (
        <div className={box}>
          <div className={`${card} border-amber-400 bg-amber-50 text-amber-900`}>
            <span className="flex-1 min-w-[240px]">
              <b>{data.label} is a cloud service.</b> Your questions, the passages the app finds and any pictures it reads are sent to it. Your files stay on this computer.
            </span>
            <button
              className="h-8 px-3 rounded-[9px] bg-acc text-white font-semibold"
              onClick={() => { localStorage.setItem(ackKey, "1"); setAcked(true); }}
            >
              I understand
            </button>
          </div>
        </div>
      )}

      {(!index.ready || r.running) && (
        <div className={box}>
          <div className={`${card} border-line2 bg-wash text-ink`}>
            {r.running ? (
              <span className="flex-1 min-w-[240px]">
                Re-indexing for {data.label}: {r.done} of {r.total} passages
                <span className="block h-1.5 mt-2 rounded bg-line overflow-hidden">
                  <span className="block h-full bg-acc" style={{ width: `${r.total ? Math.round((r.done / r.total) * 100) : 0}%` }} />
                </span>
              </span>
            ) : (
              <>
                <span className="flex-1 min-w-[240px]">
                  <b>The search index needs a one-time update for {data.label}.</b> Its embedding model ({data.embedding_model}) differs from the one your files were indexed with, so questions will not find anything until you re-index. This re-reads the stored text only ({index.chunks} passages), not your files.
                </span>
                <button className="h-8 px-3 rounded-[9px] bg-acc text-white font-semibold" onClick={reindex}>
                  Re-index now
                </button>
              </>
            )}
            {(err || r.error) && <span className="w-full text-red-700">{err || r.error}</span>}
          </div>
        </div>
      )}
    </>
  );
}
