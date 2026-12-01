import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Document, Page, pdfjs } from "react-pdf";
import "react-pdf/dist/Page/TextLayer.css";
import { documentPreviewUrl, documentRawUrl, getHighlightRegion } from "../../api/ingestion";
import { escapeHtml, locatePassage } from "../../lib/locate";
import Icon from "../Icon";
import TextDocView from "../TextDocView";

pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();

const PAGE_WIDTH = 500;

export interface ViewerTarget {
  docId: string;
  name: string;
  folder: string;
  fileType: string;
  used: boolean; // was this document actually cited by the answer on screen?
  chunkText?: string;
  page?: number | null;
  chunkId?: string;
  imageId?: string;
  statement?: string; // the sentence of the answer this passage supports
}
export interface ViewerTab { docId: string; no: number; name: string }

interface Props {
  target: ViewerTarget;
  tabs: ViewerTab[];
  onTab: (docId: string) => void;
  onClose: () => void;
}

type Item = { str: string };

export default function DocViewer({ target, tabs, onTab, onClose }: Props) {
  const bodyRef = useRef<HTMLDivElement>(null);
  const [numPages, setNumPages] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pageItems, setPageItems] = useState<Record<number, Item[]>>({});
  const [hit, setHit] = useState<{ page: number; set: Set<number> } | null>(null);
  const [curPage, setCurPage] = useState(1);

  const isImage = target.fileType === "image";
  const isText = target.fileType === "md" || target.fileType === "txt";
  const region = useQuery({
    queryKey: ["viewer-region", target.docId, target.chunkId, target.imageId],
    queryFn: () => getHighlightRegion(target.docId, { chunkId: target.chunkId, imageId: target.imageId }),
    enabled: target.used && !!(target.chunkId || target.imageId),
  });
  const pageHint = region.data?.page_or_slide_number ?? target.page ?? null;
  const bbox = target.imageId ? region.data?.bounding_box ?? null : null;

  // find the exact words once the pages' text has arrived
  useEffect(() => {
    if (!target.used || !target.chunkText || hit || target.imageId) return;
    const pages = Object.keys(pageItems).map(Number).sort((a, b) => a - b);
    const order = pageHint ? [pageHint, ...pages.filter((p) => p !== pageHint)] : pages;
    for (const p of order) {
      const items = pageItems[p];
      if (!items) continue;
      const set = locatePassage(items, target.chunkText);
      if (set) { setHit({ page: p, set }); return; }
    }
  }, [pageItems, hit, pageHint, target.used, target.chunkText, target.imageId]);

  const searchDone = numPages > 0 && Object.keys(pageItems).length >= numPages;
  const notLocated = target.used && !!target.chunkText && !target.imageId && searchDone && !hit;

  const scrollToEl = useCallback((el: Element | null, offset = 70) => {
    const b = bodyRef.current;
    if (!b || !el) return;
    b.scrollTop = el.getBoundingClientRect().top - b.getBoundingClientRect().top + b.scrollTop - offset;
  }, []);
  const goPage = useCallback((n: number) => {
    const el = bodyRef.current?.querySelector(`[data-p="${Math.min(Math.max(n, 1), Math.max(numPages, 1))}"]`);
    scrollToEl(el ?? null, 14);
  }, [numPages, scrollToEl]);

  const jump = useCallback(() => {
    const mark = bodyRef.current?.querySelector(".pdf-hl, .hlbox");
    if (mark) scrollToEl(mark);
    else if (pageHint) goPage(pageHint);
  }, [goPage, pageHint, scrollToEl]);

  // after the highlight appears, scroll to it
  useEffect(() => {
    if (!hit) return;
    let tries = 0;
    const t = setInterval(() => {
      const mark = bodyRef.current?.querySelector(".pdf-hl");
      tries++;
      if (mark) {
        clearInterval(t);
        scrollToEl(mark);
      } else if (tries > 20) clearInterval(t);
    }, 150);
    return () => clearInterval(t);
  }, [hit, scrollToEl]);

  // image box / cited page with nothing more precise: bring it into view
  useEffect(() => {
    if (hit || numPages === 0) return;
    if (bbox && pageHint) setTimeout(() => jump(), 350);
    else if (pageHint && (searchDone || !target.chunkText)) setTimeout(() => goPage(pageHint), 350);
  }, [numPages, bbox, pageHint, searchDone, hit, jump, goPage, target.chunkText]);

  // Only the page that holds the highlight gets a new renderer, so the other pages' text
  // layers are not redrawn when the highlight appears.
  const plain = useCallback(({ str }: { str: string }) => escapeHtml(str), []);
  const hitRenderer = useMemo(
    () => ({ str, itemIndex }: { str: string; itemIndex: number }) =>
      hit && hit.set.has(itemIndex) ? `<mark class="pdf-hl">${escapeHtml(str)}</mark>` : escapeHtml(str),
    [hit]
  );
  const rendererFor = (n: number) => (hit && hit.page === n ? hitRenderer : plain);

  const onScroll = () => {
    const b = bodyRef.current;
    if (!b) return;
    const top = b.getBoundingClientRect().top;
    let cur = 1;
    b.querySelectorAll("[data-p]").forEach((p) => {
      if (p.getBoundingClientRect().top - top < b.clientHeight * 0.4) cur = Number((p as HTMLElement).dataset.p);
    });
    setCurPage(cur);
  };

  const ext = (target.name.split(".").pop() ?? "").toUpperCase().slice(0, 4);
  const shortStmt = target.statement && target.statement.length > 100 ? target.statement.slice(0, 99) + "…" : target.statement;

  return (
    <aside className="flex flex-col min-w-0 min-h-0 overflow-hidden bg-wash border-l border-line" aria-label="Document viewer">
      <div className="flex items-center justify-between gap-3 px-4 py-3 bg-paper border-b border-line">
        <div className="flex items-center gap-3 min-w-0">
          <span className="w-9 h-9 rounded-[9px] bg-accs text-acc grid place-items-center text-[10.5px] font-bold tracking-wide shrink-0">{ext || "DOC"}</span>
          <div className="min-w-0">
            <b className="block text-[14.5px] truncate">{target.name}</b>
            <span className="text-[12.5px] text-soft">
              {target.folder}{numPages > 0 ? ` · ${numPages} ${numPages === 1 ? "page" : "pages"}` : ""}
            </span>
          </div>
        </div>
        <div className="flex gap-2 shrink-0">
          <a href={documentRawUrl(target.docId)} target="_blank" rel="noreferrer" className="h-8 px-3 rounded-[9px] border border-line2 bg-paper flex items-center gap-2 text-[13px] font-medium text-soft hover:text-ink">
            <Icon name="ext" className="w-4 h-4" />Open original
          </a>
          <button onClick={onClose} aria-label="Close document" className="w-8 h-8 rounded-[9px] border border-line2 bg-paper grid place-items-center text-soft hover:text-ink">
            <Icon name="x" className="w-4 h-4" />
          </button>
        </div>
      </div>

      {tabs.length > 0 && (
        <div className="flex gap-1.5 px-4 pt-2.5 bg-paper border-b border-line overflow-auto">
          {tabs.map((t) => (
            <button
              key={t.docId}
              onClick={() => onTab(t.docId)}
              className={`flex items-center gap-2 px-3 py-2 rounded-t-[9px] text-[13px] font-semibold whitespace-nowrap border-b-2 -mb-px ${t.docId === target.docId ? "text-ink border-acc" : "text-soft border-transparent hover:text-ink"}`}
            >
              <b className="w-[19px] h-[19px] rounded-full bg-accs text-acc grid place-items-center text-[10.5px]">{t.no}</b>
              {t.name}
            </button>
          ))}
        </div>
      )}

      <div className="px-4 py-2.5 text-[13px] text-soft bg-paper border-b border-line flex gap-2.5 leading-snug">
        <i className={`w-[9px] h-[9px] rounded-full mt-[6px] shrink-0 ${target.used ? "bg-[var(--m-cited)]" : "bg-[var(--m-idle)]"}`} />
        <div>
          {target.used ? (
            <>
              <b className="text-ink">Used in this answer</b>
              {shortStmt && <> — it supports “{shortStmt}”</>}
              {notLocated && <div className="mt-1 text-dim">The exact words couldn’t be matched on the page, so the cited page is shown.</div>}
            </>
          ) : (
            <><b className="text-ink">Not used in this answer.</b> It was looked at, but another file was a better match.</>
          )}
        </div>
      </div>

      <div ref={bodyRef} onScroll={onScroll} className="flex-1 overflow-auto px-5 pt-5 pb-8">
        {isText ? (
          <TextDocView documentId={target.docId} fileType={target.fileType} chunkId={target.chunkId} chunkText={target.chunkText} highlight={target.used} />
        ) : isImage ? (
          <div className="paperpage p-4" data-p="1">
            <img src={documentRawUrl(target.docId)} alt={target.name} className="max-w-full block" />
          </div>
        ) : (
          <Document
            file={documentPreviewUrl(target.docId)}
            onLoadSuccess={({ numPages: n }) => { setNumPages(n); setLoadError(null); }}
            onLoadError={(e) => setLoadError(e.message)}
            loading={<p className="text-soft text-sm text-center py-10">Preparing preview… the first time can take a few seconds.</p>}
            error={<p className="text-sm text-center py-10 text-red-600">Couldn’t show this file. Use “Open original” instead.</p>}
          >
            {Array.from({ length: numPages }, (_, i) => i + 1).map((n) => (
              <div key={n} className="paperpage" data-p={n}>
                <Page
                  pageNumber={n}
                  width={PAGE_WIDTH}
                  customTextRenderer={rendererFor(n)}
                  onGetTextSuccess={(tc) => setPageItems((prev) => (prev[n] ? prev : { ...prev, [n]: (tc.items as Item[]) ?? [] }))}
                />
                {target.used && !hit && !bbox && pageHint === n && !target.chunkText && (
                  <div className="absolute inset-0 rounded ring-4 ring-[#e89a00]/60 pointer-events-none" />
                )}
                {bbox && pageHint === n && (
                  <div className="hlbox" style={{ left: `${bbox.x * 100}%`, top: `${bbox.y * 100}%`, width: `${bbox.width * 100}%`, height: `${bbox.height * 100}%` }} />
                )}
              </div>
            ))}
          </Document>
        )}
        {loadError && <p className="text-xs text-dim text-center">{loadError}</p>}
      </div>

      {!isText && <div className="flex items-center gap-2.5 px-4 py-2.5 bg-paper border-t border-line text-[13px] text-soft">
        <button onClick={() => goPage(curPage - 1)} aria-label="Previous page" className="w-8 h-8 rounded-[9px] border border-line2 grid place-items-center hover:text-ink">
          <Icon name="send" className="w-4 h-4 rotate-180" />
        </button>
        <span className="min-w-[92px] text-center font-semibold text-ink">Page {curPage} of {Math.max(numPages, 1)}</span>
        <button onClick={() => goPage(curPage + 1)} aria-label="Next page" className="w-8 h-8 rounded-[9px] border border-line2 grid place-items-center hover:text-ink">
          <Icon name="send" className="w-4 h-4" />
        </button>
        <span className="flex-1" />
        {target.used && (hit || bbox) && (
          <button onClick={jump} className="h-8 px-3 rounded-[9px] border border-line2 flex items-center gap-2 text-[13px] font-medium hover:text-ink">
            <Icon name="sparkle" className="w-4 h-4" />Jump to highlight
          </button>
        )}
      </div>}
    </aside>
  );
}
