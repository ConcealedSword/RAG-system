import { useEffect, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getIngestProgress } from "../api/ingestion";

function fmt(sec: number): string {
  sec = Math.max(0, Math.round(sec));
  const m = Math.floor(sec / 60), s = sec % 60;
  return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : m ? `${m}m ${s}s` : `${s}s`;
}
const baseName = (p: string) => p.split(/[\/]/).pop() ?? p;

/** Live progress bar for the ingestion queue. Shows itself only while a run is
 *  going (or just finished), so it can sit at the top of the page. */
export default function IngestProgress() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["ingest-progress"],
    queryFn: getIngestProgress,
    refetchInterval: (query) => (query.state.data?.active ? 2000 : 8000),
  });
  const p = q.data;
  const wasActive = useRef(false);

  // when a run finishes, refresh the file list and the map
  useEffect(() => {
    if (!p) return;
    if (wasActive.current && !p.active) {
      qc.invalidateQueries({ queryKey: ["documents"] });
      qc.invalidateQueries({ queryKey: ["map"] });
    }
    wasActive.current = p.active;
  }, [p?.active]);

  if (!p || p.total === 0) return null;
  // after a finished run, keep the summary visible for an hour
  if (!p.active && p.finished_at && p.now - p.finished_at > 3600) return null;

  const pct = Math.min(100, Math.round((p.done / p.total) * 100));
  const elapsed = (p.active ? p.now : p.finished_at ?? p.now) - (p.started_at ?? p.now);
  const perFile = p.done > 0 ? elapsed / p.done : 0;
  const eta = p.active && perFile ? perFile * (p.total - p.done) : 0;
  const stuckFor = p.active && p.current_since ? p.now - p.current_since : 0;

  return (
    <div className="bg-paper border border-line rounded-[14px] shadow-card px-5 py-4 mb-5" role="status" aria-live="polite">
      <div className="flex items-baseline justify-between gap-3 mb-2">
        <h3 className="m-0 text-base font-semibold">{p.active ? "Reading your files…" : p.failed ? "Finished, with some problems" : "Finished reading your files"}</h3>
        <span className="text-sm text-soft tabular-nums">{p.done} of {p.total} files · {pct}%</span>
      </div>
      <div className="h-2.5 rounded-full bg-wash overflow-hidden border border-line" aria-hidden="true">
        <div className={`h-full rounded-full transition-[width] duration-500 ${p.active ? "bg-acc" : p.failed ? "bg-amber-500" : "bg-green-600"}`} style={{ width: `${pct}%` }} />
      </div>
      <div className="flex flex-wrap justify-between gap-x-4 text-[12.5px] text-soft mt-2">
        <span>
          {p.active
            ? <>Now: <b className="text-ink font-semibold break-all">{p.current ? baseName(p.current) : "starting…"}</b></>
            : <>Took {fmt(elapsed)}</>}
        </span>
        <span className="tabular-nums">
          {p.failed > 0 && <span className="text-red-600 mr-3">{p.failed} had problems</span>}
          {p.active && <>Elapsed {fmt(elapsed)}{eta ? ` · about ${fmt(eta)} left` : ""}</>}
        </span>
      </div>
      {stuckFor > 180 && (
        <p className="text-xs text-amber-700 mt-2">This file has been processing for {fmt(stuckFor)}. Large files and pictures can take a while; if it never moves on, restart “AI engine” on the Health page.</p>
      )}
      {!p.active && p.failures.length > 0 && (
        <details className="mt-3 text-[13px]">
          <summary className="cursor-pointer text-soft font-semibold">Show the {p.failures.length} file{p.failures.length === 1 ? "" : "s"} with problems</summary>
          <ul className="mt-2 space-y-1 max-h-48 overflow-auto">
            {p.failures.map((f) => (
              <li key={f.source_path} className="break-all"><b className="font-semibold">{baseName(f.source_path)}</b> <span className="text-dim">· {f.status}{f.message ? ` · ${f.message.split("\n")[0]}` : ""}</span></li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
