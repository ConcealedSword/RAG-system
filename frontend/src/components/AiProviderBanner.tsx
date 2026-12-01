import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getAiProvider, startReindex } from "../api/ai";

export const useAiProvider = () =>
  useQuery({
    queryKey: ["ai-provider"],
    queryFn: getAiProvider,
    // poll quickly while re-indexing, slowly otherwise
    refetchInterval: (q) => (q.state.data?.index.reindex.running ? 2000 : 60000),
  });

/** Small badge for the header: which AI is in use, and whether it is a cloud service. */
export function AiBadge() {
  const { data } = useAiProvider();
  if (!data) return null;
  return (
    <span
      className={`max-md:hidden text-xs font-semibold px-2.5 py-1 rounded-full border ${data.cloud ? "border-amber-500 text-amber-700" : "border-line2 text-soft"}`}
      title={data.cloud ? "Your questions and the passages used are sent to this cloud service" : "The AI runs on your own computer"}
    >
      {data.label}{data.cloud ? " · cloud" : ""}
    </span>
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
