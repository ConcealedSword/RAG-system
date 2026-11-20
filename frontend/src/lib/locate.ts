/* Finds a cited passage inside the text a PDF page reports, so the viewer can highlight the
   exact words that were used. Matching ignores case, spacing and punctuation because a
   converted document never reproduces the original text byte-for-byte. */

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/** Returns the indices of the page's text items that cover the passage, or null if not found. */
export function locatePassage(items: { str: string }[], passage: string): Set<number> | null {
  const needle = norm(passage);
  if (needle.length < 14) return null;
  let hay = "";
  const owner: number[] = [];
  items.forEach((it, i) => {
    const s = norm(it.str ?? "");
    hay += s;
    for (let k = 0; k < s.length; k++) owner.push(i);
  });
  if (!hay) return null;
  // try the start of the passage first, then a few later windows (the start may be a heading
  // or bullet that the converted page renders differently)
  const WIN = Math.min(40, needle.length);
  for (const off of [0, 30, 70, 120]) {
    if (off + WIN > needle.length) break;
    const idx = hay.indexOf(needle.slice(off, off + WIN));
    if (idx < 0) continue;
    const start = Math.max(0, idx - off);
    const end = Math.min(hay.length, start + needle.length);
    const set = new Set<number>();
    for (let k = start; k < end; k++) set.add(owner[k]);
    return set;
  }
  return null;
}

export const escapeHtml = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
