import { useEffect, useState } from "react";
import ChatPage from "./pages/ChatPage";
import ConceptsPage from "./pages/ConceptsPage";
import HealthPage from "./pages/HealthPage";
import IngestionPage from "./pages/IngestionPage";
import LogsPage from "./pages/LogsPage";
import QualityPage from "./pages/QualityPage";
import UpdatesPage, { APP_VERSION } from "./pages/UpdatesPage";
import AiProviderBanner, { AiBadge } from "./components/AiProviderBanner";
import Icon from "./components/Icon";
import { useModel } from "./lib/model";
import { useTheme } from "./theme";

type Tab = "chat" | "ingestion" | "quality" | "logs" | "health" | "concepts" | "updates";

const NAV: { id: Tab; label: string; icon: string }[] = [
  { id: "chat", label: "Ask", icon: "chat" },
  { id: "ingestion", label: "Files", icon: "map" },
  { id: "quality", label: "Quality", icon: "check" },
  { id: "logs", label: "Logs", icon: "list" },
  { id: "health", label: "Health", icon: "pulse" },
  { id: "concepts", label: "Concepts", icon: "book" },
  { id: "updates", label: "Updates", icon: "layers" },
];

const fromHash = (): Tab => {
  const h = window.location.hash.replace("#", "") as Tab;
  return NAV.some((n) => n.id === h) ? h : "chat";
};

export default function App() {
  const [tab, setTab] = useState<Tab>(fromHash);
  const { theme, toggle } = useTheme();
  const { model, setModel, groups, loading } = useModel();

  useEffect(() => {
    const on = () => setTab(fromHash());
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  const go = (t: Tab) => { window.location.hash = t; setTab(t); };

  return (
    <div className="min-h-screen bg-bg text-ink">
      <header className="sticky top-0 z-20 bg-paper/90 backdrop-blur border-b border-line">
        <div className="max-w-[1180px] mx-auto h-[60px] px-7 flex items-center gap-[30px]">
          <div className="flex items-center gap-2.5 font-serif font-semibold text-[19px] tracking-tight">
            <span className="w-[26px] h-[26px] rounded-lg bg-acc grid place-items-center">
              <span className="w-[9px] h-[9px] rounded-full border-2 border-white" style={{ boxShadow: "6px -5px 0 -3px rgb(var(--c-paper))" }} />
            </span>
            RAG System
          </div>
          <nav className="flex h-full" aria-label="Main">
            {NAV.map((n) => (
              <button key={n.id} onClick={() => go(n.id)} aria-current={tab === n.id ? "page" : undefined}
                className={`relative flex items-center gap-2 px-3.5 text-sm font-medium transition-colors ${tab === n.id ? "text-ink" : "text-soft hover:text-ink"}`}>
                <Icon name={n.icon} />
                <span className="max-md:hidden">{n.label}</span>
                {tab === n.id && <span className="absolute left-3 right-3 -bottom-px h-0.5 bg-acc" />}
              </button>
            ))}
          </nav>
          <div className="flex-1" />
          <AiBadge />
          <label className="flex items-center gap-2 border border-line2 rounded-[9px] pl-3 pr-1.5 py-1.5 text-[13px] font-medium bg-paper" title="Which AI answers your questions">
            <i className={`w-[7px] h-[7px] rounded-full ${model ? "bg-green-600" : "bg-dim"}`} />
            <select value={model} onChange={(e) => setModel(e.target.value)} disabled={loading} aria-label="AI model"
              className="bg-transparent border-0 outline-none text-[13px] font-medium max-w-[170px] text-ink cursor-pointer">
              {!model && <option value="">{loading ? "Loading…" : "No model found"}</option>}
              {groups.map((g) => (
                <optgroup key={g.label} label={g.label}>
                  {g.items.map((m) => <option key={m} value={m}>{m}</option>)}
                </optgroup>
              ))}
            </select>
          </label>
          <button onClick={toggle} aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"} title={theme === "dark" ? "Light theme" : "Dark theme"}
            className="w-9 h-9 rounded-[9px] border border-line2 bg-paper grid place-items-center text-soft hover:text-ink hover:bg-wash">
            <Icon name={theme === "dark" ? "sun" : "moon"} />
          </button>
        </div>
      </header>

      {(tab === "chat" || tab === "ingestion") && <AiProviderBanner />}

      {tab === "chat" ? (
        <ChatPage />
      ) : (
        <main className="max-w-[1180px] mx-auto px-7 pt-8 pb-16">
          {tab === "ingestion" && <IngestionPage />}
          {tab === "quality" && <QualityPage />}
          {tab === "logs" && <LogsPage />}
          {tab === "health" && <HealthPage />}
          {tab === "concepts" && <ConceptsPage />}
          {tab === "updates" && <UpdatesPage />}
        </main>
      )}
      <footer className="border-t border-line px-7 py-4 text-center text-xs text-soft">
        RAG System · <button className="underline hover:text-ink" onClick={() => go("updates")}>v{APP_VERSION} · Version updates</button>
      </footer>
    </div>
  );
}
