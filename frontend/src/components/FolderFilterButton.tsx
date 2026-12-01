import { useState } from "react";
import type { FolderCount } from "../lib/folderFilter";
import Icon from "./Icon";

interface Props {
  folders: FolderCount[];
  hidden: Set<string>;
  onChange: (hidden: Set<string>) => void;
}

/** "Folders" filter for the knowledge map: tick the folders you want to see. */
export default function FolderFilterButton({ folders, hidden, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const shown = folders.filter((f) => !hidden.has(f.name)).length;
  const list = folders.filter((f) => f.name.toLowerCase().includes(q.toLowerCase()));
  const toggle = (name: string) => {
    const next = new Set(hidden);
    next.has(name) ? next.delete(name) : next.add(name);
    onChange(next);
  };

  return (
    <>
      <button onClick={() => setOpen(true)} aria-label="Choose which folders to show"
        className={`h-8 px-3 rounded-[9px] border bg-paper flex items-center gap-1.5 text-[13px] font-medium shadow-card ${hidden.size ? "border-acc text-ink" : "border-line2 text-soft hover:text-ink"}`}>
        <Icon name="folder" className="w-4 h-4" />
        {hidden.size ? `Showing ${shown} of ${folders.length} folders` : "Filter folders"}
      </button>

      {open && (
        <div className="fixed inset-0 z-[70] bg-black/45 flex items-center justify-center p-4" onClick={() => setOpen(false)} role="dialog" aria-label="Filter folders">
          <div className="bg-paper border border-line rounded-2xl shadow-card w-full max-w-md max-h-[80vh] flex flex-col text-ink" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-5 pt-4 pb-2">
              <h3 className="font-semibold text-base m-0">Folders to show on the map</h3>
              <button onClick={() => setOpen(false)} aria-label="Close" className="w-8 h-8 rounded-md grid place-items-center text-soft hover:text-ink"><Icon name="x" className="w-4 h-4" /></button>
            </div>
            <div className="px-5 pb-2 flex items-center gap-2">
              <label className="flex-1 flex items-center gap-2 h-9 rounded-[10px] bg-wash border border-line px-3 text-dim">
                <Icon name="search" />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search folders" aria-label="Search folders" autoFocus
                  className="flex-1 min-w-0 border-0 bg-transparent outline-none text-[13.5px] text-ink" />
              </label>
              <button onClick={() => onChange(new Set())} className="h-9 px-3 rounded-[10px] border border-line2 text-[13px] font-semibold">All</button>
              <button onClick={() => onChange(new Set(folders.map((f) => f.name)))} className="h-9 px-3 rounded-[10px] border border-line2 text-[13px] font-semibold">None</button>
            </div>
            <div className="flex-1 overflow-auto px-2.5 pb-3">
              {list.length === 0 && <p className="px-3 py-4 text-sm text-dim">No folders match.</p>}
              {list.map((f) => (
                <div key={f.name} className="group flex items-center gap-2 rounded-[10px] px-2.5 py-1.5 hover:bg-wash">
                  <label className="flex-1 min-w-0 flex items-center gap-2.5 cursor-pointer">
                    <input type="checkbox" checked={!hidden.has(f.name)} onChange={() => toggle(f.name)} />
                    <span className="truncate text-[13.5px]" title={f.name}>{f.name}</span>
                    <span className="ml-auto text-xs text-soft tabular-nums">{f.count}</span>
                  </label>
                  <button onClick={() => onChange(new Set(folders.filter((x) => x.name !== f.name).map((x) => x.name)))}
                    className="text-xs font-semibold text-soft hover:text-ink px-2 py-1 rounded-md opacity-0 group-hover:opacity-100 focus:opacity-100">Only</button>
                </div>
              ))}
            </div>
            <div className="px-5 py-3 border-t border-line flex items-center justify-between text-xs text-soft">
              <span>{shown} of {folders.length} folders shown</span>
              <button onClick={() => setOpen(false)} className="h-8 px-4 rounded-[9px] bg-acc text-white text-[13px] font-semibold">Done</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
