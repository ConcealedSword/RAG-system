import { useState } from "react";
import IngestionPage from "./pages/IngestionPage";
import HealthPage from "./pages/HealthPage";

type Tab = "ingestion" | "health";

const NAV_ITEMS: { id: Tab; label: string }[] = [
  { id: "ingestion", label: "Ingestion" },
  { id: "health", label: "Health" },
];

export default function App() {
  const [tab, setTab] = useState<Tab>("ingestion");

  return (
    <div className="min-h-screen bg-gray-100 flex">
      <aside className="w-56 shrink-0 bg-gray-900 text-white flex flex-col">
        <div className="px-5 py-5">
          <h1 className="text-lg font-semibold">RAG System</h1>
          <p className="text-gray-400 text-xs mt-1">Personal Notes &amp; Project Docs</p>
        </div>
        <nav className="flex-1 px-2 space-y-1">
          {NAV_ITEMS.map((item) => (
            <button
              key={item.id}
              onClick={() => setTab(item.id)}
              className={`w-full text-left px-3 py-2 rounded text-sm font-medium ${
                tab === item.id
                  ? "bg-gray-800 text-white"
                  : "text-gray-400 hover:bg-gray-800 hover:text-white"
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>
      </aside>

      <main className="flex-1 px-6 py-6 max-w-6xl min-w-0">
        {tab === "ingestion" && <IngestionPage />}
        {tab === "health" && <HealthPage />}
      </main>
    </div>
  );
}
