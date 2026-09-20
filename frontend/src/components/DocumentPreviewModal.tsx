import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Document, Page, pdfjs } from "react-pdf";
import "react-pdf/dist/Page/AnnotationLayer.css";
import "react-pdf/dist/Page/TextLayer.css";
import { documentPreviewUrl, documentRawUrl, getHighlightRegion } from "../api/ingestion";
import Modal from "./Modal";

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

  const highlightQuery = useQuery({
    queryKey: ["highlight", documentId, highlightTarget],
    queryFn: () => getHighlightRegion(documentId, highlightTarget!),
    enabled: !!highlightTarget,
  });

  const highlightPage = highlightQuery.data?.page_or_slide_number ?? null;
  const bbox = highlightQuery.data?.bounding_box ?? null;

  if (fileType === "image") {
    return (
      <Modal title={`Preview — ${sourcePath}`} onClose={onClose} widthClassName="max-w-3xl">
        <img src={documentRawUrl(documentId)} alt={sourcePath} className="max-w-full mx-auto" />
      </Modal>
    );
  }

  return (
    <Modal title={`Preview — ${sourcePath}`} onClose={onClose} widthClassName="max-w-4xl">
      {loadError && <p className="text-red-600 text-sm mb-3">{loadError}</p>}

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
              className={`relative mb-4 ${isHighlighted ? "ring-4 ring-yellow-400 rounded" : ""}`}
              id={isHighlighted ? "highlighted-page" : undefined}
              ref={(el) => {
                if (isHighlighted && el) el.scrollIntoView({ block: "center" });
              }}
            >
              <Page pageNumber={pageNumber} width={PAGE_WIDTH} />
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
