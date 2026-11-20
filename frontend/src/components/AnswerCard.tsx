import { ReactNode, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { AnswerPayload, imageUrl, submitFeedback } from "../api/chat";

export interface OpenSourceRequest {
  documentId: string;
  sourcePath: string;
  fileType: string;
  chunkId?: string;
  imageId?: string;
}

export function fileName(path: string | null | undefined): string {
  if (!path) return "unknown file";
  const parts = path.split(/[\\/]/);
  return parts[parts.length - 1] || path;
}

function Section({
  title,
  badge,
  children,
}: {
  title: string;
  badge?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="border-t border-gray-100">
      <button
        className="w-full flex items-center justify-between py-2 text-sm font-medium text-gray-600 hover:text-gray-800"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
      >
        <span>
          {open ? "▾" : "▸"} {title}
          {badge && <span className="ml-2 text-xs font-normal text-gray-400">{badge}</span>}
        </span>
      </button>
      {open && <div className="pb-3 text-sm text-gray-700">{children}</div>}
    </div>
  );
}

function FeedbackBar({ answer }: { answer: AnswerPayload }) {
  const [rating, setRating] = useState<"up" | "down" | null>(answer.feedback?.rating ?? null);
  const [comment, setComment] = useState(answer.feedback?.comment ?? "");
  const [savedComment, setSavedComment] = useState(answer.feedback?.comment ?? "");

  const save = useMutation({
    mutationFn: (vars: { rating: "up" | "down"; comment: string }) =>
      submitFeedback({ query_id: answer.query_id, rating: vars.rating, comment: vars.comment }),
    onSuccess: (_d, vars) => {
      setRating(vars.rating);
      setSavedComment(vars.comment);
    },
  });

  const pick = (r: "up" | "down") => save.mutate({ rating: r, comment });
  const commentChanged = comment.trim() !== savedComment.trim();

  return (
    <div className="border-t border-gray-100 pt-3 mt-1">
      <div className="flex items-center gap-2 text-sm text-gray-500">
        <span>Was this answer helpful?</span>
        <button
          onClick={() => pick("up")}
          disabled={save.isPending}
          aria-label="Helpful"
          className={`px-2 py-1 rounded border ${
            rating === "up"
              ? "bg-green-100 border-green-300 text-green-700"
              : "border-gray-300 hover:bg-green-50"
          }`}
        >
          👍
        </button>
        <button
          onClick={() => pick("down")}
          disabled={save.isPending}
          aria-label="Not helpful"
          className={`px-2 py-1 rounded border ${
            rating === "down"
              ? "bg-red-100 border-red-300 text-red-700"
              : "border-gray-300 hover:bg-red-50"
          }`}
        >
          👎
        </button>
        {save.isPending && <span className="text-xs">Saving…</span>}
        {save.isSuccess && !save.isPending && !commentChanged && (
          <span className="text-xs text-green-700">Thanks — saved</span>
        )}
        {save.isError && <span className="text-xs text-red-600">Could not save: {save.error.message}</span>}
      </div>
      {rating && (
        <div className="mt-2 flex gap-2">
          <input
            type="text"
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder={rating === "down" ? "What went wrong? (optional)" : "Anything to add? (optional)"}
            className="flex-1 border border-gray-300 rounded px-2 py-1 text-sm"
            maxLength={1000}
          />
          <button
            onClick={() => rating && save.mutate({ rating, comment })}
            disabled={!commentChanged || save.isPending}
            className="px-3 py-1 text-sm rounded bg-blue-600 text-white disabled:opacity-40"
          >
            Save comment
          </button>
        </div>
      )}
    </div>
  );
}

export default function AnswerCard({
  answer,
  onOpenSource,
  showFeedback = true,
}: {
  answer: AnswerPayload;
  onOpenSource: (req: OpenSourceRequest) => void;
  showFeedback?: boolean;
}) {
  const cited = answer.sources.filter((s) => s.cited);
  const seconds = answer.latency_ms != null ? Math.round(answer.latency_ms / 1000) : null;

  return (
    <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-4">
      {answer.possibly_incomplete && (
        <div className="mb-3 rounded bg-amber-100 text-amber-700 text-sm px-3 py-2">
          ⚠ This answer may be incomplete — I couldn't find everything needed in your documents after several searches.
        </div>
      )}

      <div className="text-gray-800 whitespace-pre-wrap leading-relaxed">{answer.answer_text}</div>

      {answer.images.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-3">
          {answer.images.map((img) => (
            <figure key={img.image_id} className="max-w-xs">
              <img
                src={imageUrl(img.url)}
                alt={img.caption}
                className="rounded border border-gray-200 max-h-56 cursor-pointer"
                onClick={() => {
                  const src = answer.sources.find((s) => s.chunk_id === img.chunk_id);
                  if (src)
                    onOpenSource({
                      documentId: src.document_id,
                      sourcePath: src.source_path,
                      fileType: src.file_type,
                      imageId: img.image_id,
                    });
                }}
              />
              <figcaption className="text-xs text-gray-500 mt-1 line-clamp-2">{img.caption}</figcaption>
            </figure>
          ))}
        </div>
      )}

      <div className="text-xs text-gray-400 mt-3 mb-1">
        {answer.model}
        {seconds != null && ` · answered in ${seconds}s`}
      </div>

      <Section title="Reasoning" badge={`${answer.iterations.length} search ${answer.iterations.length === 1 ? "pass" : "passes"}`}>
        {answer.standalone_query && (
          <p className="mb-3">
            <span className="text-gray-500">Your question was understood as: </span>
            <em>{answer.standalone_query}</em>
          </p>
        )}
        <ol className="space-y-3">
          {answer.iterations.map((it) => (
            <li key={it.iteration_number} className="border-l-2 border-gray-200 pl-3">
              <div className="font-medium">
                Search {it.iteration_number}: <span className="font-normal italic">{it.query_used}</span>
              </div>
              {it.trigger_reasoning && (
                <div className="text-gray-500 text-xs mt-0.5">
                  Searched again because: {it.trigger_reasoning}
                </div>
              )}
              <div className="text-gray-500 text-xs mt-0.5">
                Found {it.chunk_count} passages. {it.sufficiency_judgment}
              </div>
            </li>
          ))}
        </ol>
        {answer.reasoning_trace && (
          <details className="mt-3">
            <summary className="cursor-pointer text-gray-500">Model's own thinking</summary>
            <pre className="mt-2 whitespace-pre-wrap text-xs bg-gray-50 rounded p-2 max-h-64 overflow-auto">
              {answer.reasoning_trace}
            </pre>
          </details>
        )}
      </Section>

      <Section title="Sources used" badge={`${answer.sources.length} passages, ${cited.length} cited`}>
        {answer.citations.length > 0 && (
          <div className="mb-3">
            <div className="text-xs uppercase text-gray-400 mb-1">What each part of the answer is based on</div>
            <ul className="space-y-1">
              {answer.citations.map((c) => (
                <li key={c.id} className="flex items-start gap-2">
                  <span className="flex-1">“{c.statement}”</span>
                  {c.document_id && c.source_path && c.file_type ? (
                    <button
                      className="shrink-0 text-blue-600 hover:underline text-xs"
                      onClick={() =>
                        onOpenSource({
                          documentId: c.document_id!,
                          sourcePath: c.source_path!,
                          fileType: c.file_type!,
                          chunkId: c.chunk_id ?? undefined,
                          imageId: c.image_id ?? undefined,
                        })
                      }
                    >
                      {fileName(c.source_path)}
                      {c.page_or_slide_number != null && `, p.${c.page_or_slide_number}`} ↗
                    </button>
                  ) : (
                    <span className="shrink-0 text-xs text-gray-400">no source found</span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="text-xs uppercase text-gray-400 mb-1">All passages found, best match first</div>
        <ol className="space-y-2">
          {answer.sources.map((s) => (
            <li key={s.chunk_id} className="rounded border border-gray-200 p-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium">
                  #{s.fused_rank} {fileName(s.source_path)}
                  {s.page_or_slide_number != null && (
                    <span className="font-normal text-gray-500"> · page {s.page_or_slide_number}</span>
                  )}
                  {s.cited && <span className="ml-2 text-xs bg-green-100 text-green-700 rounded px-1.5 py-0.5">cited</span>}
                </span>
                <button
                  className="text-blue-600 hover:underline text-xs shrink-0"
                  onClick={() =>
                    onOpenSource({
                      documentId: s.document_id,
                      sourcePath: s.source_path,
                      fileType: s.file_type,
                      chunkId: s.chunk_id,
                    })
                  }
                >
                  Open ↗
                </button>
              </div>
              <p className="text-gray-500 text-xs mt-1">{s.snippet}</p>
            </li>
          ))}
        </ol>
      </Section>

      {showFeedback && <FeedbackBar answer={answer} />}
    </div>
  );
}
