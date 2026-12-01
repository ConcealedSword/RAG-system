import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "../api/client";
import { HealthPoint, getHealthHistory } from "../api/map";
import { useAiProvider } from "../components/AiProviderBanner";

interface Check { ok: boolean; error?: string; [k: string]: unknown }
interface HealthResponse {
  overall_ok: boolean;
  postgres: Check; qdrant: Check; blob_store: Check; ollama: Check & { models?: string[] }; drive_mount: Check & { entry_count?: number };
}

const SERVICES: { key: keyof Omit<HealthResponse, "overall_ok">; name: string; detail: (h: HealthResponse) => string }[] = [
  { key: "postgres", name: "Database", detail: () => "PostgreSQL" },
  { key: "qdrant", name: "Search index", detail: () => "Qdrant vector search" },
  { key: "blob_store", name: "Image store", detail: () => "MinIO" },
  { key: "ollama", name: "AI engine", detail: (h) => `${PROVIDER_LABELS[String(h.ollama.provider)] ?? "AI"} · ${h.ollama.models?.length ?? 0} models` },
  { key: "drive_mount", name: "Documents drive", detail: (h) => `Shared folder · ${h.drive_mount.entry_count ?? 0} items` },
];
const PROVIDER_LABELS: Record<string, string> = { legacy: "Ollama", ollama: "Ollama", "portable-ollama": "Portable Ollama", openai: "OpenAI" };
const SLOTS = 40;
/** services the restart helper is allowed to restart (the drive is not a container) */
const RESTARTABLE = new Set(["postgres", "qdrant", "blob_store", "ollama"]);

function Bars({ points }: { points: HealthPoint[] }) {
  const max = Math.max(60, ...points.map((p) => p.ms ?? 0));
  const empty = Math.max(0, SLOTS - points.length);
  return (
    <div className="flex gap-[3px] h-[30px] items-end" aria-hidden="true">
      {Array.from({ length: empty }).map((_, i) => <i key={`e${i}`} className="flex-1 h-[18%] rounded-[3px] bg-line" />)}
      {points.map((p, i) => (
        <i key={i} title={`${new Date(p.t).toLocaleTimeString()} · ${p.ok ? "ok" : "failed"}${p.ms != null ? ` · ${p.ms} ms` : ""}`}
          className={`flex-1 rounded-[3px] ${p.ok ? "bg-green-600 opacity-80" : "bg-red-600"}`}
          style={{ height: `${p.ok ? Math.max(22, Math.min(100, 22 + (p.ms ?? 0) / max * 78)) : 100}%` }} />
      ))}
    </div>
  );
}

export default function HealthPage() {
  const health = useQuery({ queryKey: ["health"], queryFn: () => apiFetch<HealthResponse>("/health"), refetchInterval: 30000 });
  const hist = useQuery({ queryKey: ["health-history"], queryFn: () => getHealthHistory(SLOTS), refetchInterval: 30000 });
  const qc = useQueryClient();
  const [restarting, setRestarting] = useState<Record<string, boolean>>({});
  const [restartMsg, setRestartMsg] = useState<Record<string, string>>({});
  const h = health.data;
  const ai = useAiProvider().data;
  /** your own Ollama and OpenAI are not managed by this app, so only portable Ollama gets a restart button */
  const canRestart = (key: string) => RESTARTABLE.has(key) && (key !== "ollama" || ai?.restartable === true);

  const restart = async (key: string, name: string, running: boolean) => {
    if (running && !window.confirm(`${name} looks healthy. Restart it anyway?`)) return;
    setRestarting((r) => ({ ...r, [key]: true }));
    setRestartMsg((m) => ({ ...m, [key]: "" }));
    try {
      await apiFetch(`/health/restart/${key}`, { method: "POST" });
      // poll until it answers again (up to ~90 s), then refresh the cards
      for (let i = 0; i < 30; i++) {
        await new Promise((res) => setTimeout(res, 3000));
        try {
          const fresh = await apiFetch<HealthResponse>("/health");
          qc.setQueryData(["health"], fresh);
          if ((fresh[key as keyof HealthResponse] as Check).ok) break;
        } catch { /* API may be busy; keep waiting */ }
      }
      qc.invalidateQueries({ queryKey: ["health-history"] });
      setRestartMsg((m) => ({ ...m, [key]: "Restarted." }));
    } catch (e) {
      setRestartMsg((m) => ({ ...m, [key]: `Couldn’t restart: ${(e as Error).message}` }));
    } finally {
      setRestarting((r) => ({ ...r, [key]: false }));
    }
  };
  const interval = hist.data?.interval_seconds ?? 60;

  return (
    <div>
      <h1 className="font-serif font-semibold text-[38px] leading-[1.1] tracking-tight mb-1.5">Health</h1>
      <p className="text-soft text-base max-w-[640px] mb-6">
        {health.isError ? <span className="text-red-600">Couldn’t reach the API: {(health.error as Error).message}</span>
          : !h ? "Checking…" : h.overall_ok ? "All five services are running normally." : "Something needs attention. See the red items below."}
      </p>
      <div className="grid gap-[18px] grid-cols-[repeat(auto-fill,minmax(330px,1fr))]">
        {SERVICES.map((s) => {
          const c = h?.[s.key] as Check | undefined;
          const points = hist.data?.services?.[s.key] ?? [];
          const last = points[points.length - 1];
          const passed = points.filter((p) => p.ok).length;
          return (
            <div key={s.key} className="bg-paper border border-line rounded-[14px] shadow-card px-5 py-[18px]">
              <h3 className="m-0 text-base font-semibold flex justify-between items-center">
                {s.name}
                <span className={`text-xs font-semibold px-2.5 py-0.5 rounded-full ${!c ? "bg-gray-100 text-gray-500" : c.ok ? "bg-green-100 text-green-700" : "bg-red-100 text-red-700"}`}>
                  {!c ? "Checking" : c.ok ? "Running" : "Down"}
                </span>
              </h3>
              <p className="mt-0.5 mb-3.5 text-soft text-[13.5px]">{h ? s.detail(h) : "…"}{c && !c.ok && c.error ? ` · ${String(c.error).slice(0, 70)}` : ""}</p>
              {canRestart(s.key) && (
                <div className="mb-3 flex items-center gap-3">
                  <button onClick={() => restart(s.key, s.name, !!c?.ok)} disabled={!!restarting[s.key] || !c}
                    className={`h-8 px-3.5 rounded-[9px] text-[13px] font-semibold border disabled:opacity-60 ${c && !c.ok ? "bg-red-600 border-red-600 text-white" : "bg-paper border-line2 text-soft hover:text-ink"}`}>
                    {restarting[s.key] ? "Restarting…" : "Restart"}
                  </button>
                  {restartMsg[s.key] && <span className={`text-xs ${restartMsg[s.key].startsWith("Couldn") ? "text-red-600" : "text-soft"}`}>{restartMsg[s.key]}</span>}
                </div>
              )}
              <Bars points={points} />
              <div className="flex justify-between text-[12.5px] text-soft mt-2.5">
                <span>{points.length ? `Last ${points.length} checks · ${passed === points.length ? "all passed" : `${points.length - passed} failed`}` : "Collecting history…"}</span>
                <span className="tabular-nums">{last?.ms != null ? `${last.ms} ms` : ""}</span>
              </div>
            </div>
          );
        })}
      </div>
      <p className="text-xs text-dim mt-4">Each bar is one check, oldest on the left. Height shows how long the service took to answer; red means it failed. A check runs about every {interval} seconds, even when this page is closed.</p>
    </div>
  );
}
