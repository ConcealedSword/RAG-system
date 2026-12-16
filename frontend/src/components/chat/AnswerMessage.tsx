import { useMemo, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { AnswerPayload, imageUrl, submitFeedback } from "../../api/chat";
import { Block, Seg, buildBlocks, citedDocOrder } from "../../lib/answerText";
import Icon from "../Icon";
import MathText from "../MathText";

export const baseName = (p: string) => p.split(/[\\/]/).pop() ?? p;
const shortFile = (n: string) => n.replace(/\.(docx|pdf|pptx|csv|xlsx|png|jpg|jpeg|md|txt)$/i, "");

interface Props {
  turn: AnswerPayload;
  current: boolean;
  isLast: boolean;
  onShowMap: () => void;
  onOpenDoc: (docId: string, chunkId?: string, imageId?: string) => void;
  onHover: (docId: string | null) => void;
  onRetry: () => void;
}

function Segs({ segs, docNo, onCite, onHover }: { segs: Seg[]; docNo: Record<string, number>; onCite: (d: string) => void; onHover: (d: string | null) => void }) {
  return (
    <>
      {segs.map((s, i) =>
        s.t === "text" ? <span key={i}>{s.v}</span>
        : s.t === "code" ? <code key={i}>{s.v}</code>
        : s.t === "bold" ? <strong key={i}>{s.v}</strong>
        : s.t === "italic" ? <em key={i}>{s.v}</em>
        : s.t === "math" ? <MathText key={i} tex={s.v} />
        : (
          <span key={i}>
            {s.docs.map((d) => (
              <button key={d} className="fn" data-doc={d} onClick={() => onCite(d)} onMouseEnter={() => onHover(d)} onMouseLeave={() => onHover(null)} aria-label={`Open source ${docNo[d]}`}>
                {docNo[d]}
              </button>
            ))}
          </span>
        )
      )}
    </>
  );
}

export default function AnswerMessage({ turn, current, isLast, onShowMap, onOpenDoc, onHover, onRetry }: Props) {
  const order = useMemo(() => citedDocOrder(turn), [turn]);
  const docNo = useMemo(() => Object.fromEntries(order.map((d, i) => [d, i + 1])) as Record<string, number>, [order]);
  const blocks = useMemo<Block[]>(() => buildBlocks(turn.answer_text, turn.citations, docNo), [turn, docNo]);

  const sourceFor = (docId: string) => turn.sources.find((s) => s.document_id === docId && s.cited) ?? turn.sources.find((s) => s.document_id === docId);
  const openDoc = (docId: string, chunkId?: string, imageId?: string) => onOpenDoc(docId, chunkId, imageId);

  const chips = order.length ? order : [...new Set(turn.sources.map((s) => s.document_id))].slice(0, 3);
  const looked = new Set(turn.sources.map((s) => s.document_id));
  order.forEach((d) => looked.delete(d));

  // feedback
  const [rating, setRating] = useState<"up" | "down" | null>(turn.feedback?.rating ?? null);
  const [comment, setComment] = useState(turn.feedback?.comment ?? "");
  const [savedComment, setSavedComment] = useState(turn.feedback?.comment ?? "");
  const [copied, setCopied] = useState(false);
  const fb = useMutation({
    mutationFn: (v: { rating: "up" | "down"; comment: string }) => submitFeedback({ query_id: turn.query_id, rating: v.rating, comment: v.comment }),
    onSuccess: (_d, v) => { setRating(v.rating); setSavedComment(v.comment); },
  });
  const secs = turn.latency_ms != null ? Math.round(turn.latency_ms / 1000) : null;
  const steps: string[] = [];
  if (turn.standalone_query) steps.push(`Understood your follow-up as “${turn.standalone_query}”`);
  turn.iterations.forEach((it) => {
    steps.push(`${it.iteration_number > 1 ? "Searched again" : "Searched your files"} for “${it.query_used}”: found ${it.chunk_count} passages${it.sufficiency_judgment ? `. ${it.sufficiency_judgment}` : ""}`);
  });
  steps.push(`Wrote the answer and linked ${turn.citations.length} ${turn.citations.length === 1 ? "statement" : "statements"} to a source`);

  return (
    <div className="flex gap-3 mb-6 rise" data-id={turn.query_id}>
      <div className="w-[34px] h-[34px] rounded-[10px] bg-acc grid place-items-center shrink-0 mt-0.5">
        <span className="w-3 h-3 rounded-full border-2 border-white" style={{ boxShadow: "7px -6px 0 -3px rgb(var(--c-paper))" }} />
      </div>
      <div className={`flex-1 min-w-0 border-l-[3px] pl-3 -ml-[15px] transition-colors ${current ? "border-acc" : "border-transparent"}`}>
        <div className="flex items-baseline gap-2.5 text-[13px] mb-1.5">
          <b className="font-bold">RAG System</b>
          <span className="text-dim text-[12.5px]">{turn.model}{secs != null ? ` · ${secs} s` : ""}</span>
          {current && (
            <span className="ml-auto text-xs font-semibold text-acc inline-flex items-center gap-1.5">
              <i className="w-[7px] h-[7px] rounded-full bg-[var(--m-cited)]" />Showing on map
            </span>
          )}
        </div>

        {turn.possibly_incomplete && (
          <div className="mb-3 rounded-lg px-3 py-2 text-sm bg-amber-100 text-amber-700">
            This answer may be incomplete: I couldn’t find everything needed in your files after several searches.
          </div>
        )}

        <div className="prose-ans">
          {blocks.map((b, i) =>
            b.k === "pre" ? <pre key={i}><code>{b.v}</code></pre>
            : b.k === "math" ? <MathText key={i} tex={b.v} display />
            : b.k === "ul" ? <ul key={i}>{b.items.map((it, j) => <li key={j}><Segs segs={it} docNo={docNo} onCite={(d) => openDoc(d)} onHover={onHover} /></li>)}</ul>
            : b.k === "ol" ? <ol key={i}>{b.items.map((it, j) => <li key={j}><Segs segs={it} docNo={docNo} onCite={(d) => openDoc(d)} onHover={onHover} /></li>)}</ol>
            : b.k === "heading" ? <h3 key={i}><Segs segs={b.segs} docNo={docNo} onCite={(d) => openDoc(d)} onHover={onHover} /></h3>
            : <p key={i}><Segs segs={b.segs} docNo={docNo} onCite={(d) => openDoc(d)} onHover={onHover} /></p>
          )}
        </div>

        {turn.images.length > 0 && (
          <div className="flex flex-wrap gap-3 mt-1 mb-1">
            {turn.images.map((img) => (
              <figure key={img.image_id} className="max-w-[420px] m-0 flex gap-4 items-center border border-line rounded-[14px] p-3 bg-paper">
                <img src={imageUrl(img.url)} alt={img.caption} className="w-[150px] rounded-[9px] cursor-pointer" onClick={() => openDoc(img.document_id, img.chunk_id, img.image_id)} />
                <figcaption className="text-[13.5px] text-soft leading-snug line-clamp-4">{img.caption}</figcaption>
              </figure>
            ))}
          </div>
        )}

        <div className="flex flex-wrap gap-2 items-center mt-3.5 mb-1">
          {chips.map((d) => {
            const s = sourceFor(d);
            if (!s) return null;
            const n = docNo[d];
            return (
              <button key={d} onClick={() => openDoc(d)} onMouseEnter={() => onHover(d)} onMouseLeave={() => onHover(null)}
                className="inline-flex items-center gap-2 h-[30px] pl-[5px] pr-3 rounded-full border border-line2 bg-paper text-[12.5px] font-medium hover:border-acc hover:bg-accs transition">
                <b className="w-5 h-5 rounded-full bg-accs text-acc grid place-items-center text-[11px]">{n ?? "·"}</b>
                {shortFile(baseName(s.source_path))}{s.page_or_slide_number != null ? ` · p.${s.page_or_slide_number}` : ""}
              </button>
            );
          })}
          {looked.size > 0 && <span className="text-[12.5px] text-soft">+ {looked.size} more looked at</span>}
        </div>

        <div className="flex gap-0.5 mt-1.5 items-center">
          <button className="w-8 h-8 rounded-lg grid place-items-center text-soft hover:bg-wash hover:text-ink" aria-label="Copy answer" title="Copy answer"
            onClick={() => { navigator.clipboard?.writeText(turn.answer_text); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>
            <Icon name={copied ? "check" : "copy"} className="w-[17px] h-[17px]" />
          </button>
          <button className={`w-8 h-8 rounded-lg grid place-items-center hover:bg-wash ${rating === "up" ? "text-acc bg-accs" : "text-soft hover:text-ink"}`} aria-label="Helpful" title="Helpful"
            onClick={() => fb.mutate({ rating: "up", comment })}><Icon name="up" className="w-[17px] h-[17px]" /></button>
          <button className={`w-8 h-8 rounded-lg grid place-items-center hover:bg-wash ${rating === "down" ? "text-acc bg-accs" : "text-soft hover:text-ink"}`} aria-label="Not helpful" title="Not helpful"
            onClick={() => fb.mutate({ rating: "down", comment })}><Icon name="down" className="w-[17px] h-[17px]" /></button>
          {isLast && (
            <button className="w-8 h-8 rounded-lg grid place-items-center text-soft hover:bg-wash hover:text-ink" aria-label="Ask again" title="Ask again" onClick={onRetry}>
              <Icon name="reset" className="w-[17px] h-[17px]" />
            </button>
          )}
          <button onClick={onShowMap}
            className={`ml-auto flex gap-1.5 items-center h-[30px] px-3 rounded-full border text-[12.5px] font-semibold ${current ? "text-acc border-acc bg-accs" : "text-soft border-line2 bg-paper hover:text-ink hover:bg-wash"}`}>
            <Icon name="map" className="w-4 h-4" />Show on map
          </button>
        </div>

        {rating && (
          <div className="flex gap-2 mt-2">
            <input value={comment} onChange={(e) => setComment(e.target.value)} maxLength={1000}
              placeholder={rating === "down" ? "What went wrong? (optional)" : "Anything to add? (optional)"}
              className="flex-1 border border-line2 rounded-lg px-3 py-1.5 text-sm bg-paper" />
            <button disabled={comment.trim() === savedComment.trim() || fb.isPending}
              onClick={() => fb.mutate({ rating, comment })}
              className="px-3 py-1.5 text-sm rounded-lg bg-acc text-white font-semibold disabled:opacity-40">
              {fb.isPending ? "Saving…" : comment.trim() === savedComment.trim() && savedComment ? "Saved" : "Save note"}
            </button>
          </div>
        )}

        <details className="mt-2.5 border-t border-line pt-2 text-[13.5px] group">
          <summary className="cursor-pointer text-soft font-semibold list-none flex items-center gap-1.5 [&::-webkit-details-marker]:hidden">
            <Icon name="chevron" className="w-3 h-3 transition-transform group-open:rotate-90" />How it searched · {steps.length} steps
          </summary>
          <ol className="mt-2 mb-1 pl-5 text-soft list-decimal space-y-1">{steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
          {turn.reasoning_trace && (
            <details className="mt-1 ml-5">
              <summary className="cursor-pointer text-dim">The model’s own thinking</summary>
              <pre className="mt-1.5 whitespace-pre-wrap text-xs bg-wash border border-line rounded-lg p-2.5 max-h-60 overflow-auto">{turn.reasoning_trace}</pre>
            </details>
          )}
        </details>

        <details className="mt-1 border-t border-line pt-2 text-[13.5px] group">
          <summary className="cursor-pointer text-soft font-semibold list-none flex items-center gap-1.5 [&::-webkit-details-marker]:hidden">
            <Icon name="chevron" className="w-3 h-3 transition-transform group-open:rotate-90" />All {turn.sources.length} passages found, best match first
          </summary>
          <ol className="mt-2 space-y-2">
            {turn.sources.map((s) => (
              <li key={s.chunk_id} className="rounded-lg border border-line p-2.5 bg-paper">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[13px] truncate">
                    #{s.fused_rank} {baseName(s.source_path)}
                    {s.page_or_slide_number != null && <span className="font-normal text-soft"> · page {s.page_or_slide_number}</span>}
                    {s.cited && <span className="ml-2 text-[11px] bg-accs text-acc rounded px-1.5 py-0.5 font-semibold">cited</span>}
                  </span>
                  <button className="text-acc text-xs font-semibold shrink-0 hover:underline" onClick={() => openDoc(s.document_id, s.chunk_id)}>Open ↗</button>
                </div>
                <p className="text-soft text-xs mt-1 leading-snug">{s.snippet}</p>
              </li>
            ))}
          </ol>
        </details>
      </div>
    </div>
  );
}
