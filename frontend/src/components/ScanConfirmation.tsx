import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { approveScan, runScan } from "../api/ingestion";
import type {
  ApproveResponse,
  DeletedFileChoice,
  ScanEntryNewOrModified,
  ScanResult,
} from "../api/types";
import { formatBytes } from "../utils";

export default function ScanConfirmation() {
  const queryClient = useQueryClient();
  const [scanResult, setScanResult] = useState<ScanResult | null>(null);
  const [approvals, setApprovals] = useState<Record<string, boolean>>({});
  const [deletedChoices, setDeletedChoices] = useState<Record<string, DeletedFileChoice>>({});
  const [approveResult, setApproveResult] = useState<ApproveResponse | null>(null);
  const [filter, setFilter] = useState("");

  const scanMutation = useMutation({
    mutationFn: runScan,
    onSuccess: (result) => {
      setScanResult(result);
      setApproveResult(null);
      const initial: Record<string, boolean> = {};
      [...result.new, ...result.modified].forEach((f) => {
        initial[f.source_path] = true; // default: approved
      });
      setApprovals(initial);
      const initialDeleted: Record<string, DeletedFileChoice> = {};
      result.deleted.forEach((f) => {
        initialDeleted[f.source_path] = "keep";
      });
      setDeletedChoices(initialDeleted);
    },
  });

  const approveMutation = useMutation({
    mutationFn: () => {
      if (!scanResult) throw new Error("No scan to approve");
      const decisions = [...scanResult.new, ...scanResult.modified].map((f) => ({
        source_path: f.source_path,
        action: (approvals[f.source_path] ? "approve" : "decline") as "approve" | "decline",
      }));
      const deletedDecisions = scanResult.deleted.map((f) => ({
        source_path: f.source_path,
        action: deletedChoices[f.source_path] ?? "keep",
      }));
      return approveScan(scanResult.scan_id, decisions, deletedDecisions);
    },
    onSuccess: (result) => {
      setApproveResult(result);
      queryClient.invalidateQueries({ queryKey: ["documents"] });
      queryClient.invalidateQueries({ queryKey: ["ingest-progress"] });
    },
  });

  const combined = useMemo(() => {
    if (!scanResult) return [];
    const withKind = (items: ScanEntryNewOrModified[], kind: "new" | "modified") =>
      items.map((f) => ({ ...f, kind }));
    return [...withKind(scanResult.new, "new"), ...withKind(scanResult.modified, "modified")];
  }, [scanResult]);

  const filtered = combined.filter((f) =>
    f.source_path.toLowerCase().includes(filter.toLowerCase())
  );

  return (
    <section className="bg-white rounded-lg shadow p-4">
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-lg font-semibold">Scan for Changes</h2>
        <button
          onClick={() => scanMutation.mutate()}
          disabled={scanMutation.isPending}
          className="bg-blue-600 text-white px-4 py-2 rounded text-sm font-medium disabled:opacity-50"
        >
          {scanMutation.isPending ? "Scanning..." : "Check for changes"}
        </button>
      </div>

      {scanMutation.isError && (
        <p className="text-red-600 text-sm mb-3">{(scanMutation.error as Error).message}</p>
      )}

      {scanResult && scanResult.warnings.length > 0 && (
        <div className="mb-3 bg-yellow-50 border border-yellow-200 rounded p-3 text-sm text-yellow-800">
          {scanResult.warnings.map((w, i) => (
            <div key={i}>{w.registered_path ? `${w.registered_path}: ` : ""}{w.error}</div>
          ))}
        </div>
      )}

      {scanResult && (
        <>
          <p className="text-sm text-gray-600 mb-3">
            {scanResult.new.length} new, {scanResult.modified.length} modified,{" "}
            {scanResult.deleted.length} deleted, {scanResult.unchanged_count} unchanged.
          </p>

          {combined.length > 0 && (
            <>
              <div className="flex items-center gap-2 mb-2">
                <input
                  className="border border-gray-300 rounded px-2 py-1 text-sm flex-1"
                  placeholder="Filter by path..."
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                />
                <button
                  className="text-xs text-blue-600 hover:underline"
                  onClick={() =>
                    setApprovals(
                      Object.fromEntries(combined.map((f) => [f.source_path, true]))
                    )
                  }
                >
                  Approve all
                </button>
                <button
                  className="text-xs text-gray-600 hover:underline"
                  onClick={() =>
                    setApprovals(
                      Object.fromEntries(combined.map((f) => [f.source_path, false]))
                    )
                  }
                >
                  Decline all
                </button>
              </div>

              <div className="max-h-64 overflow-y-auto border border-gray-200 rounded mb-3">
                <table className="w-full text-sm">
                  <tbody>
                    {filtered.map((f) => (
                      <tr key={f.source_path} className="border-b border-gray-100 last:border-0">
                        <td className="px-2 py-1.5 w-8">
                          <input
                            type="checkbox"
                            checked={!!approvals[f.source_path]}
                            onChange={(e) =>
                              setApprovals((prev) => ({
                                ...prev,
                                [f.source_path]: e.target.checked,
                              }))
                            }
                          />
                        </td>
                        <td className="px-2 py-1.5">
                          <span
                            className={`inline-block px-1.5 py-0.5 rounded text-xs font-medium mr-2 ${
                              f.kind === "new"
                                ? "bg-green-100 text-green-700"
                                : "bg-amber-100 text-amber-700"
                            }`}
                          >
                            {f.kind}
                          </span>
                          <span className="font-mono text-xs text-gray-800">{f.source_path}</span>
                        </td>
                        <td className="px-2 py-1.5 text-xs text-gray-500 whitespace-nowrap">
                          {f.file_type} · {formatBytes(f.size_bytes)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {scanResult.deleted.length > 0 && (
            <div className="mb-3">
              <h3 className="text-sm font-semibold text-gray-700 mb-2">
                Missing files (previously ingested, no longer found)
              </h3>
              <p className="text-xs text-gray-500 mb-2">
                Choose per file whether to permanently remove its embeddings, or keep them and
                mark the document as &quot;missing&quot; for later.
              </p>
              <div className="max-h-40 overflow-y-auto border border-gray-200 rounded">
                <table className="w-full text-sm">
                  <tbody>
                    {scanResult.deleted.map((f) => (
                      <tr key={f.source_path} className="border-b border-gray-100 last:border-0">
                        <td className="px-2 py-1.5 font-mono text-xs text-gray-800">
                          {f.source_path}
                        </td>
                        <td className="px-2 py-1.5 whitespace-nowrap">
                          <label className="text-xs mr-3">
                            <input
                              type="radio"
                              name={`deleted-${f.source_path}`}
                              checked={deletedChoices[f.source_path] === "remove"}
                              onChange={() =>
                                setDeletedChoices((prev) => ({
                                  ...prev,
                                  [f.source_path]: "remove",
                                }))
                              }
                            />{" "}
                            Remove embeddings
                          </label>
                          <label className="text-xs">
                            <input
                              type="radio"
                              name={`deleted-${f.source_path}`}
                              checked={deletedChoices[f.source_path] !== "remove"}
                              onChange={() =>
                                setDeletedChoices((prev) => ({
                                  ...prev,
                                  [f.source_path]: "keep",
                                }))
                              }
                            />{" "}
                            Keep
                          </label>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {(combined.length > 0 || scanResult.deleted.length > 0) && (
            <button
              onClick={() => approveMutation.mutate()}
              disabled={approveMutation.isPending}
              className="bg-green-600 text-white px-4 py-2 rounded text-sm font-medium disabled:opacity-50"
            >
              {approveMutation.isPending ? "Starting ingestion..." : "Start ingestion"}
            </button>
          )}
        </>
      )}

      {approveResult && (
        <div className="mt-4 border-t border-gray-100 pt-3">
          {approveResult.results.length > 0 && (
            <>
              <h3 className="text-sm font-semibold text-gray-700 mb-2">
                Ingestion results ({approveResult.jobs_submitted} submitted)
              </h3>
              <ul className="text-xs space-y-1 max-h-40 overflow-y-auto mb-3">
                {approveResult.results.map((r) => (
                  <li key={r.source_path} className="font-mono">
                    <span
                      className={
                        r.status === "success"
                          ? "text-green-700"
                          : r.status === "size_exceeded" || r.status === "timeout"
                          ? "text-amber-700"
                          : "text-red-700"
                      }
                    >
                      [{r.status}]
                    </span>{" "}
                    {r.source_path}
                    {r.chunk_count !== undefined ? ` (${r.chunk_count} chunks` : ""}
                    {r.image_count ? `, ${r.image_count} images)` : r.chunk_count !== undefined ? ")" : ""}
                    {r.message ? ` — ${r.message}` : ""}
                  </li>
                ))}
              </ul>
            </>
          )}
          {approveResult.deleted_results.length > 0 && (
            <>
              <h3 className="text-sm font-semibold text-gray-700 mb-2">
                Missing-file decisions ({approveResult.deleted_results.length})
              </h3>
              <ul className="text-xs space-y-1 max-h-40 overflow-y-auto">
                {approveResult.deleted_results.map((r) => (
                  <li key={r.source_path} className="font-mono">
                    <span className={r.action === "removed" ? "text-red-700" : "text-gray-600"}>
                      [{r.action}]
                    </span>{" "}
                    {r.source_path}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </section>
  );
}
