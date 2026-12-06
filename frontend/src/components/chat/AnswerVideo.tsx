import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { API_BASE_URL, apiFetch } from "../../api/client";

export type VideoJob = {
  status: "idle" | "planning" | "queued" | "rendering" | "complete" | "failed";
  title?: string;
  message?: string;
  started_at?: number;
  updated_at?: number;
  stage?: "preparing" | "narration" | "frames" | "export";
  percent?: number;
  asset_run?: string;
  previous?: { title?: string; updated_at?: number; asset_run?: string };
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
        <span role="status">{label}…</span>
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

export function isVideoActive(status?: VideoJob["status"]) {
  return status === "planning" || status === "queued" || status === "rendering";
}

export const videoKey = (id: string) => ["answer-video", id];

export function requestVideo(id: string, regenerate: boolean) {
  return apiFetch<VideoJob>(`/videos/${id}?regenerate=${regenerate}`, { method: "POST" });
}

type Props = {
  queryId: string;
  onGenerate: (regenerate: boolean) => void;
  requestedAt?: number;
  error?: string;
};

export default function AnswerVideo({ queryId, onGenerate, requestedAt, error }: Props) {
  const route = `/videos/${queryId}`;
  const job = useQuery({
    queryKey: videoKey(queryId),
    queryFn: () => apiFetch<VideoJob>(route),
    refetchInterval: (query) => isVideoActive(query.state.data?.status) ? 2500 : false,
  });
  const current = requestedAt ? undefined : job.data;
  const active = Boolean(requestedAt) || isVideoActive(current?.status);
  const published = current?.status === "complete" ? current : current?.previous;
  const version = published?.asset_run ?? published?.updated_at ?? "original";
  const asset = (name: string) => `${API_BASE_URL}${route}/${name}?v=${version}`;
  const message = error ?? current?.message;
  const buttonClass = "rounded-lg border border-line2 bg-paper px-3 py-1.5 font-semibold hover:border-acc";

  return (
    <div id={`answer-video-${queryId}`} className="mb-7 ml-[46px] text-sm">
      {active ? (
        <VideoProgress job={current} requestedAt={requestedAt ?? Date.now()} />
      ) : (
        <>
          {published && (
            <div className="mb-2 max-w-xl space-y-2">
              {published.title && <div className="font-semibold text-ink">{published.title}</div>}
              <video key={version} className="max-h-[70vh] w-full rounded-xl bg-black object-contain" controls preload="metadata" crossOrigin="anonymous" src={asset("video.mp4")}>
                <track label="English" kind="captions" srcLang="en" src={asset("video.vtt")} />
              </video>
              <a className="font-semibold text-acc hover:underline" href={`${asset("video.mp4")}&attachment=true`}>Download MP4</a>
            </div>
          )}
          <button type="button" onClick={() => onGenerate(Boolean(published))} className={buttonClass}>
            {current?.status === "failed" ? "Retry video" : published ? "Generate video again" : "Generate video"}
          </button>
          {message && <p role="status" className="mt-1.5 text-red-700">{message}</p>}
        </>
      )}
    </div>
  );
}
