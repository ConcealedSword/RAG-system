import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getVlmSettings, setVlmModel, startVlmReingest } from "../api/chat";
import { fileName } from "./AnswerCard";

/** Picks the AI model that describes pictures inside documents. Switching
 *  only affects files read from now on, so when older pictures were described
 *  by a different model this offers to re-read those documents. */
export default function VlmPicker() {
  const queryClient = useQueryClient();
  const [dismissed, setDismissed] = useState(false);

  const settings = useQuery({
    queryKey: ["vlm-settings"],
    queryFn: getVlmSettings,
    // Poll quickly only while a re-read is running.
    refetchInterval: (q) => (q.state.data?.reingest.running ? 3000 : false),
  });

  const switchModel = useMutation({
    mutationFn: setVlmModel,
    onSuccess: (data) => {
      queryClient.setQueryData(["vlm-settings"], data);
      setDismissed(false);
    },
  });

  const reingest = useMutation({
    mutationFn: startVlmReingest,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["vlm-settings"] }),
  });

  const s = settings.data;
  if (settings.isLoading) return null;
  if (!s) {
    return (
      <div className="bg-white rounded-lg border border-gray-200 p-4 text-sm text-red-600">
        Could not load the picture-reading model setting: {(settings.error as Error)?.message}
      </div>
    );
  }

  const running = s.reingest.running;
  const showPrompt = s.stale_document_count > 0 && !dismissed && !running;

  return (
    <div className="bg-white rounded-lg border border-gray-200 p-4">
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h3 className="font-semibold text-gray-800">Picture-reading AI</h3>
          <p className="text-sm text-gray-500">
            Describes the pictures and diagrams inside your documents so they can be searched.
          </p>
        </div>
        <select
          value={s.current_model}
          onChange={(e) => switchModel.mutate(e.target.value)}
          disabled={switchModel.isPending || running}
          className="border border-gray-300 rounded px-2 py-1 text-sm bg-white text-gray-800"
        >
          {s.available_models.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
      </div>

      {s.ollama_error && (
        <p className="text-sm text-red-600 mt-2">Couldn't check installed models: {s.ollama_error}</p>
      )}
      {switchModel.isError && <p className="text-sm text-red-600 mt-2">{switchModel.error.message}</p>}

      {showPrompt && (
        <div className="mt-3 rounded bg-amber-100 text-amber-700 text-sm px-3 py-2">
          <p>
            <strong>{s.stale_document_count}</strong> {s.stale_document_count === 1 ? "document has" : "documents have"}{" "}
            pictures described by a different AI than <strong>{s.current_model}</strong>. Re-read{" "}
            {s.stale_document_count === 1 ? "it" : "them"} now so everything matches?
          </p>
          <ul className="text-xs mt-1 list-disc ml-5">
            {s.stale_documents.slice(0, 5).map((p) => (
              <li key={p}>{fileName(p)}</li>
            ))}
            {s.stale_document_count > 5 && <li>…and {s.stale_document_count - 5} more</li>}
          </ul>
          <div className="mt-2 flex gap-2">
            <button
              className="px-3 py-1 rounded bg-blue-600 text-white disabled:opacity-50"
              onClick={() => reingest.mutate()}
              disabled={reingest.isPending}
            >
              Re-read now
            </button>
            <button className="px-3 py-1 rounded border border-amber-300" onClick={() => setDismissed(true)}>
              Not now
            </button>
          </div>
          {reingest.isError && <p className="text-red-600 mt-1">{reingest.error.message}</p>}
        </div>
      )}

      {running && (
        <p className="mt-3 text-sm text-gray-600">
          Re-reading documents with {s.current_model}… {s.reingest.done} of {s.reingest.total} done. This can take a
          while; you can keep using the app.
        </p>
      )}
      {!running && s.reingest.last_error && (
        <p className="mt-2 text-sm text-red-600">Last re-read problem: {s.reingest.last_error}</p>
      )}
    </div>
  );
}
