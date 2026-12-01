import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  deleteDocument,
  disableDocument,
  enableDocument,
  listDocuments,
  reingestDocuments,
  removeDocumentEmbeddings,
} from "../api/ingestion";
import type { DocumentStatus } from "../api/types";
import { formatBytes, splitPath } from "../utils";
import ChunkViewerModal from "./ChunkViewerModal";
import DocumentPreviewModal from "./DocumentPreviewModal";

const statusStyles: Record<DocumentStatus, string> = {
  active: "bg-green-100 text-green-700",
  failed: "bg-red-100 text-red-700",
  disabled: "bg-gray-200 text-gray-600",
  missing: "bg-amber-100 text-amber-700",
  removed: "bg-gray-100 text-gray-400",
};

const STATUS_FILTERS: (DocumentStatus | "all")[] = [
  "all",
  "active",
  "failed",
  "disabled",
  "missing",
  "removed",
];

const actionButtonBase =
  "px-2 py-1 rounded text-xs font-medium border disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap";

export default function DocumentStatusList({ forceFilter }: { forceFilter?: { status: DocumentStatus | "all"; nonce: number } }) {
  const queryClient = useQueryClient();
  const documentsQuery = useQuery({ queryKey: ["documents"], queryFn: listDocuments });
  const [actionError, setActionError] = useState<string | null>(null);
  const [viewingChunksFor, setViewingChunksFor] = useState<{ id: string; sourcePath: string } | null>(
    null
  );
  const [previewingDoc, setPreviewingDoc] = useState<{
    id: string;
    sourcePath: string;
    fileType: string;
  } | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<DocumentStatus | "all">("all");
  // the page can ask for a filter (e.g. the "N files need a look" button -> failed only)
  useEffect(() => {
    if (forceFilter) { setStatusFilter(forceFilter.status); setSearch(""); }
  }, [forceFilter?.nonce]);
  // full paths are shown by default (wrapped); "Compact" shortens them with an ellipsis
  const [expandedCols, setExpandedCols] = useState<{ folder: boolean; file: boolean }>({
    folder: true,
    file: true,
  });
  const compact = !expandedCols.folder && !expandedCols.file;
  const toggleCol = (key: "folder" | "file") =>
    setExpandedCols((prev) => ({ ...prev, [key]: !prev[key] }));

  const refetch = () => queryClient.invalidateQueries({ queryKey: ["documents"] });

  const invalidate = () => {
    setActionError(null);
    refetch();
  };

  // A 404 here means the row is already gone server-side (e.g. someone
  // else already deleted/removed it, or the list was just stale) — the
  // fix in either case is the same: refetch so the UI catches up, rather
  // than leaving a dead row the user can click again. Refetch alone would
  // silently swap the row away with no explanation, so the error stays
  // visible until dismissed or another action succeeds.
  const handleError = (err: Error) => {
    setActionError(err.message);
    refetch();
  };

  const disableMutation = useMutation({
    mutationFn: disableDocument,
    onSuccess: invalidate,
    onError: handleError,
  });
  const enableMutation = useMutation({
    mutationFn: enableDocument,
    onSuccess: invalidate,
    onError: handleError,
  });
  const removeMutation = useMutation({
    mutationFn: removeDocumentEmbeddings,
    onSuccess: invalidate,
    onError: handleError,
  });
  const [queuedMsg, setQueuedMsg] = useState<string | null>(null);
  const reingestMutation = useMutation({
    mutationFn: reingestDocuments,
    onSuccess: (r) => {
      setActionError(null);
      setQueuedMsg(`${r.queued} file${r.queued === 1 ? "" : "s"} queued. Progress is shown at the top of the page.`);
      queryClient.invalidateQueries({ queryKey: ["ingest-progress"] });
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
    onError: handleError,
  });
  const deleteMutation = useMutation({
    mutationFn: deleteDocument,
    onSuccess: invalidate,
    onError: handleError,
  });

  const pendingId =
    disableMutation.variables ??
    enableMutation.variables ??
    removeMutation.variables ??
    deleteMutation.variables;
  const isPending =
    disableMutation.isPending ||
    enableMutation.isPending ||
    removeMutation.isPending ||
    deleteMutation.isPending;

  const filtered = useMemo(() => {
    if (!documentsQuery.data) return [];
    const needle = search.trim().toLowerCase();
    return documentsQuery.data.filter((doc) => {
      if (statusFilter !== "all" && doc.status !== statusFilter) return false;
      if (needle && !doc.source_path.toLowerCase().includes(needle)) return false;
      return true;
    });
  }, [documentsQuery.data, search, statusFilter]);

  return (
    <section className="bg-white rounded-lg shadow p-4">
      <h2 className="text-lg font-semibold mb-3">Ingestion Status</h2>

      {actionError && (
        <div className="mb-3 flex items-start justify-between gap-2 bg-red-50 border border-red-200 rounded p-2 text-sm text-red-700">
          <span>{actionError}</span>
          <button
            className="text-red-400 hover:text-red-600 text-xs shrink-0"
            onClick={() => setActionError(null)}
          >
            Dismiss
          </button>
        </div>
      )}

      {documentsQuery.data && documentsQuery.data.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 mb-3">
          <input
            className="flex-1 min-w-[200px] border border-gray-300 rounded px-3 py-1.5 text-sm"
            placeholder="Search by path..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select
            className="border border-gray-300 rounded px-2 py-1.5 text-sm"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as DocumentStatus | "all")}
          >
            {STATUS_FILTERS.map((s) => (
              <option key={s} value={s}>
                {s === "all" ? "All statuses" : s}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setExpandedCols({ folder: compact, file: compact })}
            className="text-xs px-2.5 py-1.5 rounded border border-gray-300 whitespace-nowrap"
            title={compact ? "Show full folder paths and file names" : "Shorten long paths"}
          >
            {compact ? "Show full paths" : "Compact"}
          </button>
          {statusFilter === "failed" && filtered.length > 0 && (
            <button
              type="button"
              disabled={reingestMutation.isPending}
              onClick={() => reingestMutation.mutate(filtered.map((d) => d.id))}
              className="text-xs px-2.5 py-1.5 rounded bg-amber-600 text-white font-semibold whitespace-nowrap disabled:opacity-50"
            >
              Re-ingest all failed ({filtered.length})
            </button>
          )}
          <span className="text-xs text-gray-500 whitespace-nowrap">
            {filtered.length} of {documentsQuery.data.length}
          </span>
        </div>
      )}

      {documentsQuery.isLoading && <p className="text-gray-500 text-sm">Loading...</p>}
      {documentsQuery.data && documentsQuery.data.length === 0 && (
        <p className="text-gray-500 text-sm">No documents ingested yet.</p>
      )}
      {queuedMsg && <p className="text-sm text-green-700 mb-2">{queuedMsg}</p>}

      {documentsQuery.data && documentsQuery.data.length > 0 && filtered.length === 0 && (
        <p className="text-gray-500 text-sm">No documents match this search/filter.</p>
      )}

      {filtered.length > 0 && (
        <div className="max-h-96 overflow-auto border border-gray-200 rounded">
          <table className="w-full text-sm min-w-[900px]">
            <thead className="bg-gray-50 sticky top-0">
              <tr className="text-left text-xs text-gray-500">
                <th className="px-2 py-1.5 w-10">#</th>
                <th className="px-2 py-1.5 relative select-none">
                  Folder
                  <span
                    className="absolute right-0 top-0 h-full w-2 cursor-col-resize hover:bg-blue-200"
                    onDoubleClick={() => toggleCol("folder")}
                    title="Double-click to expand/collapse this column"
                  />
                </th>
                <th className="px-2 py-1.5 relative select-none">
                  File
                  <span
                    className="absolute right-0 top-0 h-full w-2 cursor-col-resize hover:bg-blue-200"
                    onDoubleClick={() => toggleCol("file")}
                    title="Double-click to expand/collapse this column"
                  />
                </th>
                <th className="px-2 py-1.5">Type</th>
                <th className="px-2 py-1.5">Size</th>
                <th className="px-2 py-1.5">Status</th>
                <th className="px-2 py-1.5">Last ingested</th>
                <th className="px-2 py-1.5 min-w-[160px]">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((doc, index) => {
                const disabledForRow = isPending && pendingId === doc.id;
                const { folder, name } = splitPath(doc.source_path);
                return (
                  <tr key={doc.id} className="border-t border-gray-100 align-top">
                    <td className="px-2 py-1.5 text-xs text-gray-400">{index + 1}</td>
                    <td
                      className={`px-2 py-1.5 font-mono text-xs text-gray-500 ${
                        expandedCols.folder ? "whitespace-normal break-all" : "whitespace-nowrap overflow-hidden text-ellipsis"
                      }`}
                      style={expandedCols.folder ? { minWidth: 220, maxWidth: 340 } : { maxWidth: 180 }}
                      title={folder}
                    >
                      {folder}
                    </td>
                    <td
                      className={`px-2 py-1.5 font-mono text-xs text-gray-800 ${
                        expandedCols.file ? "whitespace-normal break-all" : "whitespace-nowrap overflow-hidden text-ellipsis"
                      }`}
                      style={expandedCols.file ? { minWidth: 200, maxWidth: 320 } : { maxWidth: 200 }}
                      title={name}
                    >
                      {name}
                    </td>
                    <td className="px-2 py-1.5 text-xs text-gray-500">{doc.file_type}</td>
                    <td className="px-2 py-1.5 text-xs text-gray-500 whitespace-nowrap">
                      {doc.size_bytes !== null ? formatBytes(doc.size_bytes) : "—"}
                    </td>
                    <td className="px-2 py-1.5">
                      <span
                        className={`inline-block px-1.5 py-0.5 rounded text-xs font-medium ${statusStyles[doc.status]}`}
                      >
                        {doc.status}
                      </span>
                      {doc.status === "failed" && doc.last_error && (
                        <div className="text-xs text-red-600 mt-1 max-w-xs">{doc.last_error}</div>
                      )}
                    </td>
                    <td className="px-2 py-1.5 text-xs text-gray-500 whitespace-nowrap">
                      {new Date(doc.ingested_at).toLocaleString()}
                    </td>
                    <td className="px-2 py-1.5">
                      <div className="flex flex-col items-start gap-1">
                        {(doc.status === "active" ||
                          doc.status === "disabled" ||
                          doc.status === "missing") && (
                          <>
                            <button
                              className={`${actionButtonBase} border-blue-300 text-blue-700 hover:bg-blue-50`}
                              onClick={() =>
                                setViewingChunksFor({ id: doc.id, sourcePath: doc.source_path })
                              }
                            >
                              View chunks
                            </button>
                            <button
                              className={`${actionButtonBase} border-indigo-300 text-indigo-700 hover:bg-indigo-50`}
                              onClick={() =>
                                setPreviewingDoc({
                                  id: doc.id,
                                  sourcePath: doc.source_path,
                                  fileType: doc.file_type,
                                })
                              }
                            >
                              Open
                            </button>
                          </>
                        )}
                        {doc.status === "active" && (
                          <button
                            className={`${actionButtonBase} border-amber-300 text-amber-700 hover:bg-amber-50`}
                            disabled={disabledForRow}
                            onClick={() => disableMutation.mutate(doc.id)}
                          >
                            Disable
                          </button>
                        )}
                        {doc.status === "disabled" && (
                          <button
                            className={`${actionButtonBase} border-green-300 text-green-700 hover:bg-green-50`}
                            disabled={disabledForRow}
                            onClick={() => enableMutation.mutate(doc.id)}
                          >
                            Enable
                          </button>
                        )}
                        {(doc.status === "failed" || doc.status === "active" || doc.status === "disabled") && (
                          <button
                            className={`${actionButtonBase} border-teal-400 text-teal-700 hover:bg-teal-50`}
                            disabled={disabledForRow || reingestMutation.isPending}
                            title={doc.status === "failed" ? "Try reading this file again" : "Read this file again and replace its stored passages"}
                            onClick={() => reingestMutation.mutate([doc.id])}
                          >
                            {doc.status === "failed" ? "Re-ingest" : "Re-read"}
                          </button>
                        )}
                        {doc.status !== "removed" && (
                          <button
                            className={`${actionButtonBase} border-red-300 text-red-700 hover:bg-red-50`}
                            disabled={disabledForRow}
                            onClick={() => {
                              if (
                                window.confirm(
                                  `Permanently remove embeddings for ${doc.source_path}? This cannot be undone — re-ingesting will be needed to search it again.`
                                )
                              ) {
                                removeMutation.mutate(doc.id);
                              }
                            }}
                          >
                            Remove embeddings
                          </button>
                        )}
                        {doc.status === "removed" && (
                          <button
                            className={`${actionButtonBase} border-gray-400 text-gray-700 hover:bg-gray-100`}
                            disabled={disabledForRow}
                            onClick={() => {
                              if (
                                window.confirm(
                                  `Delete the record for ${doc.source_path} entirely? It will disappear from this list — re-registering and re-scanning the path would be needed to bring it back.`
                                )
                              ) {
                                deleteMutation.mutate(doc.id);
                              }
                            }}
                          >
                            Delete row
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {viewingChunksFor && (
        <ChunkViewerModal
          documentId={viewingChunksFor.id}
          sourcePath={viewingChunksFor.sourcePath}
          onClose={() => setViewingChunksFor(null)}
        />
      )}

      {previewingDoc && (
        <DocumentPreviewModal
          documentId={previewingDoc.id}
          sourcePath={previewingDoc.sourcePath}
          fileType={previewingDoc.fileType}
          onClose={() => setPreviewingDoc(null)}
        />
      )}
    </section>
  );
}
