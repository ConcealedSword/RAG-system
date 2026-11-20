import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { LogEntry, LogKind, getLogs, getQuestionTrace } from "../api/chat";
import { API_BASE_URL } from "../api/client";
import AnswerCard, { OpenSourceRequest, fileName } from "../components/AnswerCard";
import DocumentPreviewModal from "../components/DocumentPreviewModal";
import Modal from "../components/Modal";

const PAGE_SIZE = 50;

const KIND_LABELS: Record<LogKind, string> = {
  ingestion: "Files",
  system: "System",
  question: "Questions",
  retrieval: "Searches",
  feedback: "Feedback",
};

const KIND_BADGE: Record<LogKind, string> = {
  ingestion: "bg-blue-100 text-blue-700",
  system: "bg-gray-200 text-gray-700",
  question: "bg-green-100 text-green-700",
  retrieval: "bg-amber-100 text-amber-700",
  feedback: "bg-indigo-100 text-indigo-700",
};

function str(v: unknown): string {
  return v == null ? "" : typeof v === "string" ? v : JSON.stringify(v);
}

/** One plain-language line describing what a log entry means. */
function summarize(e: LogEntry): string {
  const d = e.detail ?? {};
  switch (e.kind) {
    case "ingestion": {
      const bits = [d.reason, d.message, d.kind, d.action].filter(Boolean).map(str);
      if (e.action === "scan") {
        return `Scan found ${d.new_count ?? 0} new, ${d.modified_count ?? 0} changed, ${d.deleted_count ?? 0} missing files`;
      }
      return bits.join(" · ");
    }
    case "question": {
      const secs = typeof d.latency_ms === "number" ? ` · ${Math.round(d.latency_ms / 1000)}s` : "";
      return `${str(d.model)}${secs}${d.possibly_incomplete ? " · possibly incomplete" : ""}`;
    }
    case "retrieval":
      return `${d.chunk_count ?? 0} passages found${d.trigger_reasoning ? ` · searched again because: ${str(d.trigger_reasoning)}` : ""}`;
    case "feedback":
      return e.action === "up" ? "Helpful" : "Not helpful";
    case "system":
      return [d.kind && `${d.kind}: ${str(d.from)} → ${str(d.to)}`, d.where, d.message, d.host_path, d.file]
        .filter(Boolean)
        .map(str)
        .join(" · ");
  }
}

function subjectText(e: LogEntry): string {
  if (!e.subject) return "";
  if (e.kind === "ingestion") return fileName(e.subject);
  return e.subject;
}

function questionIdOf(e: LogEntry): string | null {
  if (e.kind === "question") return e.ref;
  const q = e.detail?.query_id;
  return typeof q === "string" ? q : null;
}

export default function LogsPage() {
  const [kind, setKind] = useState<LogKind | "">("");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [traceId, setTraceId] = useState<string | null>(null);
  const [preview, setPreview] = useState<OpenSourceRequest | null>(null);

  const logs = useQuery({
    queryKey: ["logs", kind, search, page],
    queryFn: () => getLogs({ kind, search, limit: PAGE_SIZE, offset: page * PAGE_SIZE }),
    refetchInterval: 15000,
  });

  const trace = useQuery({
    queryKey: ["trace", traceId],
    queryFn: () => getQuestionTrace(traceId!),
    enabled: !!traceId,
  });

  const data = logs.data;
  const totalPages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-serif font-semibold text-[38px] leading-[1.1] tracking-tight mb-1.5">Logs</h1>
        <p className="text-soft text-base max-w-[640px]">
          Everything the system has done, newest first: files read, questions asked, searches run, feedback given, and
          any problems.
        </p>
      </div>

      <div className="flex flex-wrap gap-2 items-center">
        <button
          onClick={() => {
            setKind("");
            setPage(0);
          }}
          className={`px-3.5 py-1 rounded-full text-[13px] font-medium border ${kind === "" ? "bg-ink text-paper border-ink" : "border-line2 text-soft hover:text-ink bg-paper"}`}
        >
          All{data ? ` (${Object.values(data.counts_by_kind).reduce((a, b) => a + b, 0)})` : ""}
        </button>
        {(Object.keys(KIND_LABELS) as LogKind[]).map((k) => (
          <button
            key={k}
            onClick={() => {
              setKind(k);
              setPage(0);
            }}
            className={`px-3.5 py-1 rounded-full text-[13px] font-medium border ${kind === k ? "bg-ink text-paper border-ink" : "border-line2 text-soft hover:text-ink bg-paper"}`}
          >
            {KIND_LABELS[k]}
            {data ? ` (${data.counts_by_kind[k]})` : ""}
          </button>
        ))}
        <form
          className="ml-auto flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setSearch(searchInput.trim());
            setPage(0);
          }}
        >
          <input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search the log…"
            className="border border-gray-300 rounded px-2 py-1 text-sm w-56"
          />
          <button className="px-3 py-1 text-sm rounded bg-blue-600 text-white">Search</button>
          <a
            href={`${API_BASE_URL}/logs/export${kind ? `?kind=${kind}` : ""}`}
            className="px-3 py-1 text-sm rounded border border-gray-300 text-gray-600"
            download
          >
            Download as spreadsheet
          </a>
          {search && (
            <button
              type="button"
              className="px-3 py-1 text-sm rounded border border-gray-300 text-gray-600"
              onClick={() => {
                setSearch("");
                setSearchInput("");
                setPage(0);
              }}
            >
              Clear
            </button>
          )}
        </form>
      </div>

      {logs.isError && <p className="text-red-600 text-sm">Could not load the log: {(logs.error as Error).message}</p>}

      <div className="bg-paper rounded-[14px] border border-line shadow-card divide-y divide-line overflow-hidden">
        {data?.entries.length === 0 && <p className="p-4 text-sm text-gray-400">Nothing matches.</p>}
        {data?.entries.map((e) => {
          const qid = questionIdOf(e);
          const isOpen = expanded === `${e.kind}-${e.ref}`;
          return (
            <div key={`${e.kind}-${e.ref}`} className="px-3 py-2">
              <div
                className="flex items-start gap-3 cursor-pointer"
                onClick={() => setExpanded(isOpen ? null : `${e.kind}-${e.ref}`)}
              >
                <span className="text-xs text-gray-400 w-36 shrink-0 pt-0.5">{new Date(e.created_at).toLocaleString()}</span>
                <span className={`text-xs rounded px-2 py-0.5 shrink-0 ${KIND_BADGE[e.kind]}`}>{KIND_LABELS[e.kind]}</span>
                <div className="min-w-0 flex-1 text-sm">
                  <span className="font-medium text-gray-800">{e.action}</span>
                  {subjectText(e) && (
                    <span className="text-gray-600" title={e.subject ?? undefined}>
                      {" "}
                      — {subjectText(e).length > 140 ? subjectText(e).slice(0, 140) + "…" : subjectText(e)}
                    </span>
                  )}
                  {summarize(e) && <div className="text-xs text-gray-500">{summarize(e)}</div>}
                </div>
                <span className="text-gray-400 text-xs">{isOpen ? "▾" : "▸"}</span>
              </div>
              {isOpen && (
                <div className="mt-2 ml-[calc(9rem+0.75rem)]">
                  {qid && (
                    <button
                      className="text-sm text-blue-600 hover:underline mb-2"
                      onClick={() => setTraceId(qid)}
                    >
                      View the full question trace (answer, reasoning, rankings, sources) ↗
                    </button>
                  )}
                  <pre className="text-xs bg-gray-50 rounded p-2 overflow-auto max-h-72 whitespace-pre-wrap">
                    {JSON.stringify({ full_path: e.subject, ...e.detail }, null, 2)}
                  </pre>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="flex items-center justify-between text-sm text-gray-500">
        <span>
          {data ? `${data.total} entries` : ""} {logs.isFetching && "· refreshing…"}
        </span>
        <div className="flex items-center gap-2">
          <button
            className="px-3 py-1 rounded border border-gray-300 disabled:opacity-40"
            disabled={page === 0}
            onClick={() => setPage((p) => p - 1)}
          >
            ← Newer
          </button>
          <span>
            Page {page + 1} of {totalPages}
          </span>
          <button
            className="px-3 py-1 rounded border border-gray-300 disabled:opacity-40"
            disabled={page + 1 >= totalPages}
            onClick={() => setPage((p) => p + 1)}
          >
            Older →
          </button>
        </div>
      </div>

      {traceId && (
        <Modal title="Question trace" onClose={() => setTraceId(null)} widthClassName="max-w-3xl">
          {trace.isLoading && <p className="text-gray-500 text-sm">Loading…</p>}
          {trace.isError && <p className="text-red-600 text-sm">{(trace.error as Error).message}</p>}
          {trace.data && (
            <div className="space-y-3">
              <p className="text-sm">
                <span className="text-gray-500">Question: </span>
                <strong>{trace.data.query_text}</strong>
              </p>
              {trace.data.feedback && (
                <p className="text-sm text-gray-600">
                  Feedback: {trace.data.feedback.rating === "up" ? "Helpful" : "Not helpful"} {trace.data.feedback.comment}
                </p>
              )}
              <AnswerCard answer={trace.data} onOpenSource={setPreview} showFeedback={false} />
            </div>
          )}
        </Modal>
      )}

      {preview && (
        <DocumentPreviewModal
          documentId={preview.documentId}
          sourcePath={preview.sourcePath}
          fileType={preview.fileType}
          highlightTarget={
            preview.chunkId || preview.imageId ? { chunkId: preview.chunkId, imageId: preview.imageId } : undefined
          }
          onClose={() => setPreview(null)}
        />
      )}
    </div>
  );
}
