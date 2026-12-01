import { useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getMap } from "../api/map";
import { approveScan, getIngestProgress, listDocuments, runScan } from "../api/ingestion";
import IngestProgress from "../components/IngestProgress";
import FolderFilterButton from "../components/FolderFilterButton";
import { useFolderFilter } from "../lib/folderFilter";
import DocumentPreviewModal from "../components/DocumentPreviewModal";
import DocumentStatusList from "../components/DocumentStatusList";
import Icon from "../components/Icon";
import PathRegistration from "../components/PathRegistration";
import ScanConfirmation from "../components/ScanConfirmation";
import StarMap, { StarMapHandle } from "../components/StarMap";
import VlmPicker from "../components/VlmPicker";

const PILL: Record<string, string> = {
  active: "bg-green-100 text-green-700",
  disabled: "bg-gray-200 text-gray-600",
  failed: "bg-red-100 text-red-700",
  missing: "bg-amber-100 text-amber-700",
  removed: "bg-gray-100 text-gray-400",
};

export default function IngestionPage() {
  const mapRef = useRef<StarMapHandle>(null);
  const reviewRef = useRef<HTMLDivElement>(null);
  const tableRef = useRef<HTMLDivElement>(null);
  const [forceFilter, setForceFilter] = useState<{ status: "failed"; nonce: number } | undefined>();
  const mapQ = useQuery({ queryKey: ["map"], queryFn: getMap, staleTime: 30_000 });
  const docsQ = useQuery({ queryKey: ["documents"], queryFn: listDocuments });
  const [selected, setSelected] = useState<string | null>(null);
  const [hulls, setHulls] = useState(true);
  const [preview, setPreview] = useState<{ id: string; path: string; type: string } | null>(null);
  const [filter, setFilter] = useState("");
  const qc = useQueryClient();
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const progQ = useQuery({ queryKey: ["ingest-progress"], queryFn: getIngestProgress, refetchInterval: (q) => (q.state.data?.active ? 2000 : 8000) });
  const ingesting = !!progQ.data?.active;

  // one click: scan, approve everything found, and let the progress bar take over
  const ingestAll = async () => {
    setStarting(true); setStartError(null);
    try {
      const scan = await runScan();
      await approveScan(scan.scan_id, [], [], true);
      qc.invalidateQueries({ queryKey: ["ingest-progress"] });
      qc.invalidateQueries({ queryKey: ["documents"] });
    } catch (e) {
      setStartError((e as Error).message);
    } finally {
      setStarting(false);
    }
  };

  const docs = mapQ.data?.documents ?? [];
  const mapFilter = useFolderFilter(docs, selected ? [selected] : []);
  const statusOf = useMemo(() => new Map((docsQ.data ?? []).map((d) => [d.id, d.status])), [docsQ.data]);
  const groups = useMemo(() => {
    const g = new Map<string, typeof docs>();
    docs.filter((d) => d.name.toLowerCase().includes(filter.toLowerCase())).forEach((d) => (g.get(d.folder) ?? g.set(d.folder, []).get(d.folder)!).push(d));
    return [...g.entries()].sort((a, b) => b[1].length - a[1].length);
  }, [docs, filter]);
  const sel = docs.find((d) => d.id === selected) ?? null;
  const pending = mapQ.data?.pending;
  const needsLook = (docsQ.data ?? []).filter((d) => d.status === "failed").length;

  return (
    <div>
      <h1 className="font-serif font-semibold text-[38px] leading-[1.1] tracking-tight mb-1.5">Files</h1>
      <p className="text-soft text-base max-w-[640px] mb-6">
        Everything you’ve shared, laid out by how similar the content is. Files that sit close together are about similar things.
      </p>

      <IngestProgress />
      {startError && <p className="text-sm text-red-600 mb-3">Couldn’t start: {startError}</p>}

      {pending && pending.count > 0 && !ingesting && (
        <div className="flex items-center gap-3.5 rounded-xl border border-[#f1c6d6] bg-[#fdf1f5] dark:bg-[rgba(255,143,176,.08)] dark:border-[rgba(255,143,176,.35)] px-[18px] py-3.5 mb-[18px]">
          <div>
            <b className="block">{pending.count} new files found</b>
            <span className="text-soft text-[13.5px]">
              {pending.folders.slice(0, 3).map((f) => `${f.folder} (${f.count})`).join(" · ")}{pending.folders.length > 3 ? " …" : ""} · waiting for your approval. “Ingest all” reads every one now; “Choose files…” lets you pick.
            </span>
          </div>
          <div className="ml-auto flex items-center gap-2.5 flex-wrap justify-end">
            <button onClick={() => reviewRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })} className="h-9 px-4 rounded-[10px] border border-line2 bg-paper font-semibold text-sm">Choose files…</button>
            <button onClick={ingestAll} disabled={starting} className="h-9 px-4 rounded-[10px] bg-ink text-paper font-semibold text-sm disabled:opacity-60">{starting ? "Starting…" : `Ingest all ${pending.count}`}</button>
          </div>
        </div>
      )}
      {needsLook > 0 && (
        <div className="rounded-xl border border-amber-300 bg-amber-100 text-amber-700 px-[18px] py-2.5 mb-[18px] text-sm flex items-center gap-3 flex-wrap">
          <span>{needsLook} {needsLook === 1 ? "file needs" : "files need"} a look — these files could not be read.</span>
          <button
            onClick={() => {
              setForceFilter({ status: "failed", nonce: Date.now() });
              tableRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
            }}
            className="ml-auto h-8 px-3.5 rounded-[9px] bg-amber-600 text-white font-semibold text-[13px] whitespace-nowrap"
          >
            Show
          </button>
        </div>
      )}

      <div className="grid gap-6 items-start lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="relative h-[600px] rounded-2xl border border-line bg-paper shadow-card overflow-hidden">
          {docs.length > 0 ? (
            <StarMap ref={mapRef} docs={mapFilter.visible} layout="normal" pendingCount={pending?.count ?? 0} hulls={hulls} onSelect={setSelected} />
          ) : (
            <div className="absolute inset-0 grid place-items-center text-soft text-sm">{mapQ.isLoading ? "Drawing your map…" : "No readable files yet. Add a folder below and approve some files."}</div>
          )}
          <div className="absolute left-4 top-3.5 z-[3] text-xs font-semibold tracking-[.1em] uppercase text-soft">Knowledge map · {docs.length} files in {groups.length} folders</div>
          <div className="absolute right-3.5 top-3 z-[3] flex gap-2">
            <FolderFilterButton folders={mapFilter.folders} hidden={mapFilter.hidden} onChange={mapFilter.setHidden} />
            <button onClick={() => setHulls((h) => !h)} className={`h-8 px-3 rounded-[9px] border border-line2 bg-paper flex items-center gap-1.5 text-[13px] font-medium shadow-card ${hulls ? "text-ink" : "text-soft"}`}><Icon name="layers" className="w-4 h-4" />Folders</button>
            <button onClick={() => mapRef.current?.zoomBy(1 / 1.3)} aria-label="Zoom in" className="w-8 h-8 rounded-[9px] border border-line2 bg-paper grid place-items-center text-soft hover:text-ink shadow-card"><Icon name="plus" className="w-4 h-4" /></button>
            <button onClick={() => mapRef.current?.zoomBy(1.3)} aria-label="Zoom out" className="w-8 h-8 rounded-[9px] border border-line2 bg-paper grid place-items-center text-soft hover:text-ink shadow-card"><Icon name="minus" className="w-4 h-4" /></button>
            <button onClick={() => mapRef.current?.reset()} aria-label="Reset view" className="w-8 h-8 rounded-[9px] border border-line2 bg-paper grid place-items-center text-soft hover:text-ink shadow-card"><Icon name="reset" className="w-4 h-4" /></button>
          </div>
          <div className="absolute left-4 bottom-3.5 z-[3] text-xs text-soft bg-paper border border-line rounded-[9px] px-3 py-1.5">Scroll to zoom · drag to pan · click a star</div>
        </div>

        <div className="bg-paper border border-line rounded-[14px] shadow-card overflow-hidden flex flex-col max-h-[600px]">
          <label className="flex items-center gap-2 h-10 px-3.5 border-b border-line text-dim">
            <Icon name="search" />
            <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Search files…" aria-label="Search files" className="flex-1 border-0 bg-transparent outline-none text-sm text-ink" />
          </label>
          {sel && (
            <div className="px-3.5 py-3 bg-accs border-b border-line">
              <b className="block text-sm truncate">{sel.name}</b>
              <span className="text-xs text-soft block truncate" title={sel.source_path}>{sel.source_path}</span>
              <button onClick={() => setPreview({ id: sel.id, path: sel.source_path, type: sel.type })} className="mt-2 h-8 px-3 rounded-lg bg-acc text-white text-[13px] font-semibold inline-flex items-center gap-1.5"><Icon name="ext" className="w-4 h-4" />Open</button>
            </div>
          )}
          <div className="overflow-auto">
            {groups.length === 0 && <p className="p-4 text-sm text-soft">No files match.</p>}
            {groups.map(([folder, ds]) => (
              <div key={folder}>
                <div className="px-[18px] py-2.5 bg-wash text-[11.5px] font-bold tracking-[.12em] uppercase text-soft border-t border-line flex justify-between"><span>{folder}</span><span>{ds.length}</span></div>
                {ds.map((d) => {
                  const st = statusOf.get(d.id) ?? d.status;
                  return (
                    <div key={d.id} role="button" tabIndex={0}
                      onClick={() => { mapRef.current?.select(d.id); mapRef.current?.focus(d.id); }}
                      onKeyDown={(e) => { if (e.key === "Enter") { mapRef.current?.select(d.id); mapRef.current?.focus(d.id); } }}
                      onMouseEnter={() => mapRef.current?.highlight(d.id, true)} onMouseLeave={() => mapRef.current?.highlight(d.id, false)}
                      className={`flex items-center gap-3 px-[18px] py-[9px] border-t border-line text-sm cursor-pointer ${selected === d.id ? "bg-wash" : "hover:bg-wash"}`}>
                      <Icon name={d.type === "image" ? "image" : "layers"} className="text-dim" />
                      <span className="flex-1 min-w-0 truncate">{d.name}</span>
                      <span className={`text-xs font-semibold px-2.5 py-0.5 rounded-full ${PILL[st] ?? PILL.active}`}>{st === "active" ? "Active" : st}</span>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>

      <div ref={reviewRef} className="mt-10 scroll-mt-24">
        <h2 className="font-serif font-semibold text-[26px] tracking-tight mb-1">Manage files</h2>
        <p className="text-soft mb-5">Choose which folders to read, approve what’s new, and fine-tune individual files.</p>
        <p className="text-[13.5px] text-soft mb-4 rounded-lg bg-wash border border-line px-3.5 py-2.5"><b className="text-ink">To add new files:</b> 1) press <b>Check for changes</b> in the “Scan for Changes” box below, 2) untick anything you don’t want, 3) press <b>Start ingestion</b>. Progress appears at the top of this page.</p>
        <div className="legacy space-y-4">
          <PathRegistration />
          <VlmPicker />
          <ScanConfirmation />
          <div ref={tableRef} className="scroll-mt-24"><DocumentStatusList forceFilter={forceFilter} /></div>
        </div>
      </div>

      {preview && <DocumentPreviewModal documentId={preview.id} sourcePath={preview.path} fileType={preview.type} onClose={() => setPreview(null)} />}
    </div>
  );
}
