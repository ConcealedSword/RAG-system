import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { listDocumentChunks } from "../api/ingestion";
import Modal from "./Modal";

const PAGE_SIZE = 20;

export default function ChunkViewerModal({
  documentId,
  sourcePath,
  onClose,
}: {
  documentId: string;
  sourcePath: string;
  onClose: () => void;
}) {
  const [page, setPage] = useState(1);

  const chunksQuery = useQuery({
    queryKey: ["document-chunks", documentId, page],
    queryFn: () => listDocumentChunks(documentId, page, PAGE_SIZE),
  });

  const totalPages = chunksQuery.data ? Math.max(1, Math.ceil(chunksQuery.data.total / PAGE_SIZE)) : 1;

  return (
    <Modal title={`Chunks — ${sourcePath}`} onClose={onClose} widthClassName="max-w-3xl">
      {chunksQuery.isLoading && <p className="text-gray-500 text-sm">Loading...</p>}
      {chunksQuery.isError && (
        <p className="text-red-600 text-sm">{(chunksQuery.error as Error).message}</p>
      )}

      {chunksQuery.data && (
        <>
          <p className="text-xs text-gray-500 mb-3">
            {chunksQuery.data.total} chunk{chunksQuery.data.total === 1 ? "" : "s"} total, in
            document order.
          </p>

          <div className="space-y-3">
            {chunksQuery.data.chunks.map((chunk) => (
              <div key={chunk.id} className="border border-gray-200 rounded p-3">
                <div className="flex items-center gap-2 mb-2 text-xs text-gray-500">
                  <span className="font-mono bg-gray-100 px-1.5 py-0.5 rounded">
                    #{chunk.chunk_index}
                  </span>
                  <span className="bg-blue-100 text-blue-700 px-1.5 py-0.5 rounded font-medium">
                    {chunk.chunk_type}
                  </span>
                  {chunk.page_or_slide_number !== null && (
                    <span>page {chunk.page_or_slide_number}</span>
                  )}
                  {chunk.overlap_with_prev && (
                    <span className="bg-amber-100 text-amber-700 px-1.5 py-0.5 rounded">
                      overlaps previous
                    </span>
                  )}
                </div>
                <pre className="whitespace-pre-wrap font-sans text-sm text-gray-800">
                  {chunk.chunk_text}
                </pre>
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between mt-4 text-sm">
            <button
              className="px-3 py-1.5 rounded border border-gray-300 disabled:opacity-40"
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
            >
              Previous
            </button>
            <span className="text-gray-500">
              Page {page} of {totalPages}
            </span>
            <button
              className="px-3 py-1.5 rounded border border-gray-300 disabled:opacity-40"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}
