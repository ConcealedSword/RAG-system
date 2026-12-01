import { useEffect, useMemo, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import "katex/dist/katex.min.css";
import { getDocumentText } from "../api/ingestion";

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
const BLOCKS = "p, li, td, th, h1, h2, h3, h4, h5, h6, pre, blockquote";

/** Draws a .md file as a formatted page, or a .txt file as readable wrapped text, and highlights
 *  the cited passage. Blocks are matched by their words, ignoring case, spacing and punctuation. */
export default function TextDocView({
  documentId, fileType, chunkId, chunkText, highlight = true,
}: { documentId: string; fileType: string; chunkId?: string; chunkText?: string; highlight?: boolean }) {
  const q = useQuery({ queryKey: ["doc-text", documentId, chunkId ?? ""], queryFn: () => getDocumentText(documentId, chunkId), staleTime: 60000 });
  const root = useRef<HTMLDivElement>(null);
  const passage = chunkText ?? q.data?.chunk_text ?? "";
  const paragraphs = useMemo(() => (q.data && fileType !== "md" ? q.data.text.split(/\n\s*\n/) : []), [q.data, fileType]);

  useEffect(() => {
    const el = root.current;
    if (!el || !q.data) return;
    el.querySelectorAll(".text-hl").forEach((n) => n.classList.remove("text-hl"));
    const need = norm(passage);
    if (!highlight || need.length < 14) return;
    const hits: Element[] = [];
    el.querySelectorAll(BLOCKS).forEach((b) => {
      if (b.querySelector(BLOCKS) && b.tagName !== "LI") return; // only the innermost blocks
      const t = norm(b.textContent ?? "");
      if (t.length >= 12 && (need.includes(t) || t.includes(need.slice(0, 40)))) hits.push(b);
    });
    hits.forEach((b) => b.classList.add("text-hl"));
    hits[0]?.scrollIntoView({ block: "center" });
  }, [q.data, passage, highlight]);

  if (q.isLoading) return <p className="text-soft text-sm text-center py-10">Loading…</p>;
  if (q.isError || !q.data) return <p className="text-sm text-center py-10 text-red-600">Couldn’t read this file. Use “Open original” instead.</p>;

  return (
    <div ref={root} className="paperpage p-6 text-ink">
      {q.data.truncated && <p className="text-xs text-amber-700 mb-3">This file is large, so only the first 2 MB is shown.</p>}
      {fileType === "md" ? (
        <div className="mdview">
          <ReactMarkdown remarkPlugins={[remarkGfm, remarkMath]} rehypePlugins={[rehypeKatex]}
            components={{ a: ({ node: _n, ...p }) => <a {...p} target="_blank" rel="noreferrer" /> }}>
            {q.data.text}
          </ReactMarkdown>
        </div>
      ) : (
        <div className="txtview">{paragraphs.map((p, i) => <p key={i}>{p}</p>)}</div>
      )}
    </div>
  );
}
