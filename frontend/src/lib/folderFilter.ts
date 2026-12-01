import { useEffect, useMemo, useState } from "react";
import type { MapDoc } from "./starmap";

const KEY = "map.hiddenFolders";

function load(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(KEY) || "[]") as string[]);
  } catch {
    return new Set();
  }
}

export interface FolderCount { name: string; count: number }

/** Which folders the knowledge map shows. The choice is remembered in the browser.
 *  We store the HIDDEN folders, so folders that appear later are visible by default.
 *  `keepIds` (e.g. the files an answer cited) are always shown, so an answer never loses its stars. */
export function useFolderFilter(docs: MapDoc[], keepIds: string[] = []) {
  const [hidden, setHidden] = useState<Set<string>>(load);

  useEffect(() => {
    try { localStorage.setItem(KEY, JSON.stringify([...hidden])); } catch { /* storage may be blocked */ }
  }, [hidden]);

  const folders = useMemo<FolderCount[]>(() => {
    const m = new Map<string, number>();
    docs.forEach((d) => m.set(d.folder, (m.get(d.folder) ?? 0) + 1));
    return [...m.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }, [docs]);

  const keepKey = keepIds.join(",");
  const visible = useMemo(() => {
    if (hidden.size === 0) return docs;
    const keep = new Set(keepKey ? keepKey.split(",") : []);
    const vis = docs.filter((d) => !hidden.has(d.folder) || keep.has(d.id));
    if (vis.length === 0) return vis;
    // spread what is left across the whole map, so a small folder fills the view instead of a corner
    const xs = vis.map((d) => d.nx), ys = vis.map((d) => d.ny);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const sx = x1 - x0 > 1e-6 ? 1 / (x1 - x0) : 0, sy = y1 - y0 > 1e-6 ? 1 / (y1 - y0) : 0;
    return vis.map((d) => ({ ...d, nx: sx ? (d.nx - x0) * sx : 0.5, ny: sy ? (d.ny - y0) * sy : 0.5 }));
  }, [docs, hidden, keepKey]);

  const hiddenFolders = [...hidden].filter((h) => folders.some((f) => f.name === h));
  return { folders, hidden: new Set(hiddenFolders), setHidden, visible, filtered: hiddenFolders.length > 0 };
}
