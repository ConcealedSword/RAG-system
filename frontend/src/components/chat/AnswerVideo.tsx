import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { API_BASE_URL, apiFetch } from "../../api/client";

type VideoJob = {
  status: "idle" | "planning" | "queued" | "rendering" | "complete" | "failed";
  title?: string;
  message?: string;
  started_at?: number;
  updated_at?: number;
  stage?: "preparing" | "narration" | "frames" | "export";
  percent?: number;
};

const stageText = {
  preparing: "Preparing scenes",
  narration: "Recording narration and timing scenes",
  frames: "Rendering video frames",
  export: "Exporting MP4 and captions",
};

function VideoProgress({ job, requestedAt }: { job?: VideoJob; requestedAt: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const startedAt = job?.started_at ?? job?.updated_at;
  const seconds = Math.max(0, Math.floor((now - (startedAt ? startedAt * 1000 : requestedAt)) / 1000));
  const elapsed = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  let label = "Starting video";
  if (job?.status === "planning") label = "Writing the storyboard";
  if (job?.status === "queued") label = "Waiting for the renderer";
  if (job?.status === "rendering") label = job.stage ? stageText[job.stage] : "Rendering video";
  const percent = job?.stage === "frames" ? job.percent : undefined;

  return (
    <div className="max-w-xl rounded-xl border border-line bg-paper px-4 py-3">
      <div className="flex items-center gap-2 text-soft">
        <span className="dots inline-flex shrink-0 gap-[5px] motion-reduce:hidden" aria-hidden="true"><i /><i /><i /></span>
        <span role="status">{label}?</span>
        <span className="ml-auto whitespace-nowrap text-xs tabular-nums text-dim" aria-hidden="true">{elapsed} elapsed</span>
      </div>
      {percent !== undefined && (
        <div className="mt-2 flex items-center gap-2">
          <progress className="h-2 min-w-0 flex-1 accent-acc" max={100} value={percent} aria-label="Video frames rendered" />
          <span className="text-xs tabular-nums text-dim" aria-hidden="true">{percent}%</span>
        </div>
      )}
    </div>
  );
}

function isActive(status?: VideoJob["status"]) {
  return status === "planning" || status === "queued" || status === "rendering";
}

export default function AnswerVideo({ queryId }: { queryId: string }) {
  const client = useQueryClient();
  const route = `/videos/${queryId}`;
  const key = ["answer-video", queryId];
  const job = useQuery({
    queryKey: key,
    queryFn: () => apiFetch<VideoJob>(route),
    refetchInterval: (query) => isActive(query.state.data?.status) ? 2500 : false,
  });
  const generate = useMutation({
    mutationFn: () => apiFetch<VideoJob>(route, { method: "POST" }),
    onSuccess: (result) => client.setQueryData(key, result),
  });
  const current = generate.isPending ? undefined : job.data;
  const active = generate.isPending || isActive(current?.status);
  const video = `${API_BASE_URL}${route}/video.mp4`;

  return (
    <div className="mb-7 ml-[46px] text-sm">
      {current?.status === "complete" ? (
        <div className="max-w-xl space-y-2">
          {current.title && <div className="font-semibold text-ink">{current.title}</div>}
          <video className="max-h-[70vh] w-full rounded-xl bg-black object-contain" controls preload="metadata" crossOrigin="anonymous" src={video}>
            <track label="English" kind="captions" srcLang="en" src={`${API_BASE_URL}${route}/video.vtt`} />
          </video>
          <a className="font-semibold text-acc hover:underline" href={`${video}?attachment=true`}>Download MP4</a>
        </div>
      ) : active ? (
        <VideoProgress job={current} requestedAt={generate.submittedAt || Date.now()} />
      ) : (
        <>
          <button type="button" onClick={() => generate.mutate()}
            className="rounded-lg border border-line2 bg-paper px-3 py-1.5 font-semibold hover:border-acc">
            {current?.status === "failed" ? "Retry video" : "Generate video"}
          </button>
          {(generate.error || current?.message) &&
            <p role="status" className="mt-1.5 text-red-700">{generate.error?.message ?? current?.message}</p>}
        </>
      )}
    </div>
  );
}
