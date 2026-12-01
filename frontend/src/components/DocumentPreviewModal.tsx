import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Document, Page, pdfjs } from "react-pdf";
import "react-pdf/dist/Page/AnnotationLayer.css";
import "react-pdf/dist/Page/TextLayer.css";
import { documentPreviewUrl, documentRawUrl, getHighlightRegion } from "../api/ingestion";
import Modal from "./Modal";
import TextDocView from "./TextDocView";

pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url
).toString();

const PAGE_WIDTH = 700;

export default function DocumentPreviewModal({
  documentId,
  sourcePath,
  fileType,
  highlightTarget,
  onClose,
}: {
  documentId: string;
  sourcePath: string;
  fileType: string;
  highlightTarget?: { chunkId?: string; imageId?: string };
  onClose: () => void;
}) {
  const [numPages, setNumPages] = useState<number | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  // Pages render asynchronously and change height as they do, so scrolling to
  // the highlighted page must wait until every page above it has rendered —
  // otherwise the view lands in the wrong place.
  const [renderedPages, setRenderedPages] = useState<Set<number>>(new Set());
  const hasScrolled = useRef(false);

  const highlightQuery = useQuery({
    queryKey: ["highlight", documentId, highlightTarget],
    queryFn: () => getHighlightRegion(documentId, highlightTarget!),
    enabled: !!highlightTarget,
  });

  const highlightPage = highlightQuery.data?.page_or_slide_number ?? null;
  const bbox = highlightQuery.data?.bounding_box ?? null;

  useEffect(() => {
    if (hasScrolled.current || highlightPage == null) return;
    for (let p = 1; p <= highlightPage; p++) if (!renderedPages.has(p)) return;
    hasScrolled.current = true;
    document.getElementById("highlighted-page")?.scrollIntoView({ block: "center" });
  }, [renderedPages, highlightPage]);

  if (fileType === "image") {
    return (
      <Modal title={`Preview — ${sourcePath}`} onClose={onClose} widthClassName="max-w-3xl">
        <img src={documentRawUrl(documentId)} alt={sourcePath} className="max-w-full mx-auto" />
      </Modal>
    );
  }

  const original = (
    <a href={documentRawUrl(documentId)} target="_blank" rel="noreferrer" className="inline-block text-xs text-blue-600 hover:underline mb-2">
      Open original ↗
    </a>
  );

  if (fileType === "md" || fileType === "txt") {
    return (
      <Modal title={`Preview — ${sourcePath}`} onClose={onClose} widthClassName="max-w-4xl">
        {original}
        <TextDocView documentId={documentId} fileType={fileType} chunkId={highlightTarget?.chunkId} highlight={!!highlightTarget?.chunkId} />
      </Modal>
    );
  }

  return (
    <Modal title={`Preview — ${sourcePath}`} onClose={onClose} widthClassName="max-w-4xl">
      {original}
      {loadError && <p className="text-red-600 text-sm mb-3">Couldn’t show this file here ({loadError}). Use “Open original” instead.</p>}

      <Document
        file={documentPreviewUrl(documentId)}
        onLoadSuccess={({ numPages: n }) => {
          setNumPages(n);
          setLoadError(null);
        }}
        onLoadError={(err) => setLoadError(err.message)}
        loading={<p className="text-gray-500 text-sm">Loading preview...</p>}
      >
        {Array.from({ length: numPages ?? 0 }, (_, i) => i + 1).map((pageNumber) => {
          const isHighlighted = highlightPage === pageNumber;
          return (
            <div
              key={pageNumber}
              // Exactly page-width, so the overlay's percentage coordinates map onto the page itself.
              style={{ width: PAGE_WIDTH }}
              className={`relative mb-4 mx-auto ${isHighlighted ? "ring-4 ring-yellow-400 rounded" : ""}`}
              id={isHighlighted ? "highlighted-page" : undefined}
            >
              <Page
                pageNumber={pageNumber}
                width={PAGE_WIDTH}
                onRenderSuccess={() =>
                  setRenderedPages((prev) => (prev.has(pageNumber) ? prev : new Set(prev).add(pageNumber)))
                }
              />
              {isHighlighted && bbox && (
                <div
                  className="absolute border-2 border-red-500 bg-red-500/20 pointer-events-none"
                  style={{
                    left: `${bbox.x * 100}%`,
                    top: `${bbox.y * 100}%`,
                    width: `${bbox.width * 100}%`,
                    height: `${bbox.height * 100}%`,
                  }}
                />
              )}
              <div className="text-xs text-gray-400 text-center mt-1">Page {pageNumber}</div>
            </div>
          );
        })}
      </Document>
    </Modal>
  );
}
