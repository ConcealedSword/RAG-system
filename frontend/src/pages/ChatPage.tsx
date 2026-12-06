import { Fragment, KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AnswerPayload, askQuestion, deleteConversation, getConversation, listConversations } from "../api/chat";
import { getMap } from "../api/map";
import AnswerMessage, { baseName } from "../components/chat/AnswerMessage";
import AnswerVideo, { requestVideo, videoKey, type VideoJob } from "../components/chat/AnswerVideo";
import ChatSidebar from "../components/chat/ChatSidebar";
import FolderFilterButton from "../components/FolderFilterButton";
import { useFolderFilter } from "../lib/folderFilter";
import DocViewer, { ViewerTab, ViewerTarget } from "../components/chat/DocViewer";
import Icon from "../components/Icon";
import StarMap, { StarMapHandle } from "../components/StarMap";
import { citedDocOrder, mapStateOf } from "../lib/answerText";
import { useModel } from "../lib/model";

// Standalone commands only. Questions about video generation still go to RAG.
const videoCommand = /^(?:(?:can|could|would|will) you )?(?:please )?(?:re[- ]?(?:generate|render)|generate|make|create|render) (?:me )?(?:(?:a|the|this|that|another|new) )?video(?: (?:again|please))*[.!?]*$/i;
const repeatVideo = /\bagain\b|\bre[- ]?(?:generate|render)\b|\banother\b/i;

const newId = () => crypto.randomUUID();
const timeOf = (iso?: string) => (iso ? new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "Just now");

function Thinking({ since }: { since: number }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const s = Math.floor((now - since) / 1000);
  const step = s < 4 ? "Understanding your question…" : s < 25 ? "Searching your files…" : "Writing the answer…";
  return (
    <div className="flex gap-3 mb-6 rise">
      <div className="w-[34px] h-[34px] rounded-[10px] bg-acc grid place-items-center shrink-0 mt-0.5">
        <span className="w-3 h-3 rounded-full border-2 border-white" style={{ boxShadow: "7px -6px 0 -3px rgb(var(--c-paper))" }} />
      </div>
      <div className="flex-1 pl-3 -ml-[15px]">
        <div className="flex items-baseline gap-2.5 text-[13px] mb-1.5"><b>RAG System</b><span className="text-dim text-[12.5px]">working…</span></div>
        <div className="text-soft text-[14.5px] pt-1.5 flex items-center">
          <span className="dots inline-flex gap-[5px] mr-2.5"><i /><i /><i /></span>
          {step}
          <span className="ml-3 text-dim text-[12.5px] tabular-nums">{Math.floor(s / 60)}:{String(s % 60).padStart(2, "0")}</span>
        </div>
        {s > 20 && <div className="text-xs text-dim mt-1.5">A local model can take a minute or two. You can keep this tab open.</div>}
      </div>
    </div>
  );
}

export default function ChatPage() {
  const qc = useQueryClient();
  const { model } = useModel();
  const [conversationId, setConversationId] = useState<string>(newId);
  const [turns, setTurns] = useState<AnswerPayload[]>([]);
  const [curId, setCurId] = useState<string | null>(null);
  const [pending, setPending] = useState<{ text: string; since: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [viewer, setViewer] = useState<{ target: ViewerTarget; queryId: string } | null>(null);
  const [mapHidden, setMapHidden] = useState(false);
  const [chatsOpen, setChatsOpen] = useState(false);
  const [hulls, setHulls] = useState(true);
  const [input, setInput] = useState("");
  const mapRef = useRef<StarMapHandle>(null);
  const threadRef = useRef<HTMLDivElement>(null);
  const lastHot = useRef<string | null>(null);

  const mapQ = useQuery({ queryKey: ["map"], queryFn: getMap, staleTime: 60_000 });
  const convsQ = useQuery({ queryKey: ["conversations"], queryFn: listConversations });
  const docs = mapQ.data?.documents ?? [];
  const docById = useMemo(() => new Map(docs.map((d) => [d.id, d])), [docs]);

  const curTurn = turns.find((t) => t.query_id === curId) ?? null;
  const mapState = useMemo(() => (curTurn ? mapStateOf(curTurn) : {}), [curTurn]);
  // folder filter for the map; files the current answer used always stay visible
  const mapFilter = useFolderFilter(docs, Object.keys(mapState));

  useEffect(() => { threadRef.current?.scrollTo({ top: threadRef.current.scrollHeight }); }, [turns.length, pending]);
  useEffect(() => {
    if (!chatsOpen) return;
    const onKey = (e: globalThis.KeyboardEvent) => { if (e.key === "Escape") setChatsOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [chatsOpen]);
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => { if (e.key === "Escape") setViewer(null); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  /* ---------- asking ---------- */
  const ask = useMutation({
    mutationFn: (text: string) => askQuestion({ query: text, conversation_id: conversationId, model: model || undefined }),
    onSuccess: (answer) => {
      setTurns((t) => [...t, answer]);
      setCurId(answer.query_id);
      setError(null);
      qc.invalidateQueries({ queryKey: ["conversations"] });
    },
    onError: (err: Error, text) => { setError(err.message); setInput((cur) => cur || text); },
    onSettled: () => setPending(null),
  });
  const videoRequest = useMutation({
    mutationFn: ({ id, regenerate }: { id: string; regenerate: boolean }) => requestVideo(id, regenerate),
    onSuccess: async (result, { id }) => {
      await qc.cancelQueries({ queryKey: videoKey(id) });
      qc.setQueryData(videoKey(id), result);
    },
  });
  const startVideo = (id: string, regenerate: boolean) => {
    if (videoRequest.isPending) return;
    setCurId(id);
    videoRequest.mutate({ id, regenerate });
    requestAnimationFrame(() => document.getElementById(`answer-video-${id}`)?.scrollIntoView({ block: "nearest" }));
  };
  const send = (text: string) => {
    const t = text.trim();
    if (!t || ask.isPending) return;
    setInput("");
    setError(null);
    if (videoCommand.test(t.replace(/\s+/g, " "))) {
      const candidates = turns.filter((turn) => turn.sources.length > 0);
      const repeat = repeatVideo.test(t);
      const previous = repeat ? [...candidates].reverse().find((turn) => {
        const state = qc.getQueryData<VideoJob>(videoKey(turn.query_id));
        return state && state.status !== "idle";
      }) : undefined;
      const target = previous ?? candidates[candidates.length - 1];
      if (!target) {
        setError("Ask a question with sources before generating a video.");
      } else {
        startVideo(target.query_id, repeat);
      }
      return;
    }
    setPending({ text: t, since: Date.now() });
    ask.mutate(t);
  };

  /* ---------- chats ---------- */
  const newChat = () => {
    if (ask.isPending) return;
    setConversationId(newId()); setTurns([]); setCurId(null); setViewer(null); setError(null);
  };
  const openConversation = async (id: string) => {
    if (ask.isPending || id === conversationId) return;
    try {
      const d = await getConversation(id);
      setConversationId(id); setTurns(d.turns); setCurId(d.turns.length ? d.turns[d.turns.length - 1].query_id : null); setViewer(null); setError(null);
    } catch (e) { setError((e as Error).message); }
  };
  const removeConversation = async (id: string) => {
    await deleteConversation(id);
    qc.invalidateQueries({ queryKey: ["conversations"] });
    if (id === conversationId) newChat();
  };

  /* ---------- opening a source in the viewer ---------- */
  const requestFor = (turn: AnswerPayload, docId: string, chunkId?: string, imageId?: string): ViewerTarget | null => {
    const cit = turn.citations.find((c) => c.document_id === docId && (!chunkId || c.chunk_id === chunkId)) ?? turn.citations.find((c) => c.document_id === docId);
    const src = (chunkId ? turn.sources.find((s) => s.chunk_id === chunkId) : undefined) ??
      (cit?.chunk_id ? turn.sources.find((s) => s.chunk_id === cit.chunk_id) : undefined) ??
      turn.sources.find((s) => s.document_id === docId && s.cited) ?? turn.sources.find((s) => s.document_id === docId);
    if (src) {
      return {
        docId, name: baseName(src.source_path), folder: docById.get(docId)?.folder ?? "", fileType: src.file_type,
        used: chunkId ? src.cited : citedDocOrder(turn).includes(docId),
        chunkText: src.text, page: src.page_or_slide_number, chunkId: src.chunk_id, imageId: imageId ?? cit?.image_id ?? undefined, statement: cit?.statement,
      };
    }
    const d = docById.get(docId);   // a file this answer never looked at
    return d ? { docId, name: d.name, folder: d.folder, fileType: d.type, used: false } : null;
  };
  const openDoc = (turn: AnswerPayload, docId: string, chunkId?: string, imageId?: string) => {
    const target = requestFor(turn, docId, chunkId, imageId);
    if (!target) return;
    setViewer({ target, queryId: turn.query_id });
    if (turn.query_id !== curId) setCurId(turn.query_id);
    setTimeout(() => mapRef.current?.focus(docId), 90);
  };
  const viewerTurn = viewer ? turns.find((t) => t.query_id === viewer.queryId) ?? null : null;
  const tabs: ViewerTab[] = viewerTurn
    ? citedDocOrder(viewerTurn).map((d, i) => ({ docId: d, no: i + 1, name: (docById.get(d)?.name ?? viewerTurn.sources.find((s) => s.document_id === d)?.source_path.split(/[\\/]/).pop() ?? "").replace(/\.[a-z0-9]+$/i, "") }))
    : [];
  const onMapSelect = (id: string | null) => {
    if (!id) return;
    const turn = viewerTurn ?? curTurn;
    if (turn) openDoc(turn, id);
    else { const d = docById.get(id); if (d) setViewer({ target: { docId: id, name: d.name, folder: d.folder, fileType: d.type, used: false }, queryId: "" }); }
  };
  const hover = (turnId: string, docId: string | null) => {
    if (turnId !== curId) return;
    if (lastHot.current) mapRef.current?.highlight(lastHot.current, false);
    lastHot.current = docId;
    if (docId) mapRef.current?.highlight(docId, true);
  };

  const starters = [
    "What topics do my notes cover?",
    ...docs.filter((d) => /\.(docx|pdf|md)$/i.test(d.name)).slice(0, 2).map((d) => `What is in ${d.name.replace(/\.[a-z0-9]+$/i, "")}?`),
  ];
  const resize = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(input); }
  };
  const lastTurn = turns[turns.length - 1];

  return (
    <div className={`fixed left-0 right-0 top-[61px] bottom-0 bg-bg z-[5] chatgrid ${viewer ? "vo" : ""}`}>
      {chatsOpen && <div className="chat-backdrop" onClick={() => setChatsOpen(false)} aria-hidden="true" />}
      <ChatSidebar open={chatsOpen} items={convsQ.data ?? []} activeId={turns.length ? conversationId : null} disabled={ask.isPending}
        onNew={() => { newChat(); setChatsOpen(false); }} onOpen={(id) => { openConversation(id); setChatsOpen(false); }} onDelete={removeConversation} />

      <div className="chat-main flex flex-col min-w-0 min-h-0 relative">
        {/* small screens only: the chats list lives in a drawer */}
        <div className="chats-toggle flex-none px-5 pt-3">
          <button onClick={() => setChatsOpen((o) => !o)} aria-expanded={chatsOpen} aria-label="Show chats"
            className="h-9 px-3.5 rounded-[10px] border border-line2 bg-paper flex items-center gap-2 text-[13.5px] font-semibold shadow-card">
            <Icon name="list" className="w-4 h-4" />Chats
          </button>
        </div>
        {/* ---------- map band ---------- */}
        <div className={`relative flex-none rounded-2xl border border-line bg-paper shadow-card overflow-hidden transition-[height,margin,border-width] duration-300 ${viewer ? "mx-3.5" : "mx-5"} ${mapHidden ? "h-0 mt-0 border-0 shadow-none" : "h-[240px] mt-3.5"}`}>
          {docs.length > 0 ? (
            <StarMap ref={mapRef} docs={mapFilter.visible} state={mapState} layout="wide" showQuery={!!curTurn} pendingCount={mapQ.data?.pending.count ?? 0} hulls={hulls} onSelect={onMapSelect} />
          ) : (
            <div className="absolute inset-0 grid place-items-center text-sm text-soft">{mapQ.isLoading ? "Drawing your map…" : "Add and approve some files to see them on the map."}</div>
          )}
          <div className="absolute left-1/2 -translate-x-1/2 top-3 z-[3]">
            <span className="inline-flex items-center gap-2 max-w-[560px] text-[12.5px] text-soft bg-paper border border-line rounded-full px-3.5 py-1 shadow-card whitespace-nowrap overflow-hidden text-ellipsis">
              {curTurn ? (<><i className="w-[7px] h-[7px] rounded-full bg-[var(--m-cited)] shrink-0" />Sources for <b className="text-ink font-semibold truncate">“{curTurn.query_text}”</b></>) : "Ask a question to see which files it uses"}
            </span>
          </div>
          <div className={`absolute left-4 top-3 z-[3] gap-4 text-xs text-soft bg-paper border border-line rounded-[9px] px-3 py-1.5 ${viewer ? "hidden" : "flex"}`}>
            <span><i className="inline-block w-2 h-2 rounded-full mr-1.5" style={{ background: "var(--m-cited)" }} />Used in answer</span>
            <span><i className="inline-block w-2 h-2 rounded-full mr-1.5" style={{ background: "var(--m-found)" }} />Looked at</span>
            <span><i className="inline-block w-2 h-2 rounded-full mr-1.5" style={{ background: "var(--m-idle)" }} />Other files</span>
          </div>
          <div className="absolute right-4 bottom-3.5 z-[3] flex gap-2 items-center">
            <FolderFilterButton folders={mapFilter.folders} hidden={mapFilter.hidden} onChange={mapFilter.setHidden} />
            <button onClick={() => setHulls((h) => !h)} className={`h-8 px-3 rounded-[9px] border border-line2 bg-paper flex items-center gap-1.5 text-[13px] font-medium shadow-card ${hulls ? "text-ink" : "text-soft"}`}><Icon name="layers" className="w-4 h-4" />Folders</button>
            <button onClick={() => mapRef.current?.zoomBy(1 / 1.3)} aria-label="Zoom in" className="w-8 h-8 rounded-[9px] border border-line2 bg-paper grid place-items-center text-soft hover:text-ink shadow-card"><Icon name="plus" className="w-4 h-4" /></button>
            <button onClick={() => mapRef.current?.zoomBy(1.3)} aria-label="Zoom out" className="w-8 h-8 rounded-[9px] border border-line2 bg-paper grid place-items-center text-soft hover:text-ink shadow-card"><Icon name="minus" className="w-4 h-4" /></button>
            <button onClick={() => mapRef.current?.reset()} aria-label="Reset view" className="w-8 h-8 rounded-[9px] border border-line2 bg-paper grid place-items-center text-soft hover:text-ink shadow-card"><Icon name="reset" className="w-4 h-4" /></button>
            <button onClick={() => setMapHidden(true)} className="h-8 px-3 rounded-[9px] border border-line2 bg-paper flex items-center gap-1.5 text-[13px] font-medium text-soft hover:text-ink shadow-card"><Icon name="expand" className="w-4 h-4" />Hide map</button>
          </div>
        </div>
        {mapHidden && (
          <button onClick={() => setMapHidden(false)} className="absolute right-7 top-2 z-[6] h-8 px-3 rounded-[9px] border border-line2 bg-paper flex items-center gap-1.5 text-[13px] font-medium text-soft hover:text-ink shadow-card">
            <Icon name="map" className="w-4 h-4" />Show map
          </button>
        )}

        {/* ---------- thread ---------- */}
        <div ref={threadRef} className={`flex-1 overflow-auto pt-5 pb-2.5 scroll-smooth ${viewer ? "px-3.5" : "px-5"}`} aria-live="polite">
          <div className="max-w-[800px] mx-auto">
            {turns.length === 0 && !pending ? (
              <div className="max-w-[640px] mx-auto mt-[5vh] text-center">
                <h2 className="font-serif font-semibold text-[34px] leading-tight tracking-tight mb-2">Ask your documents</h2>
                <p className="text-soft mb-6">Answers come only from the files you’ve shared, and every one shows where it came from.</p>
                <div className="grid gap-2.5 text-left">
                  {starters.map((q, i) => (
                    <button key={q} onClick={() => send(q)} className="border border-line2 bg-paper rounded-[14px] px-[18px] py-3.5 text-[15px] shadow-card flex items-center gap-3 hover:border-acc">
                      <Icon name={i === 0 ? "sparkle" : "layers"} className="text-acc" />{q}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <>
                <div className="text-center text-dim text-xs font-semibold tracking-wide mb-[18px] flex items-center gap-3 before:content-[''] before:flex-1 before:h-px before:bg-line after:content-[''] after:flex-1 after:h-px after:bg-line">
                  {turns.length ? new Date(turns[0].created_at).toLocaleDateString([], { weekday: "long", day: "numeric", month: "short" }) : "Today"}
                </div>
                {turns.map((t) => (
                  <Fragment key={t.query_id}>
                    <div className="flex justify-end mb-5 rise">
                      <div className="max-w-[72%]">
                        <div className="inline-block bg-acc text-white px-4 py-[11px] rounded-[18px_18px_4px_18px] text-[15px] leading-normal whitespace-pre-wrap">{t.query_text}</div>
                        <div className="text-[11.5px] text-dim text-right mt-1">{timeOf(t.created_at)}</div>
                      </div>
                    </div>
                    <AnswerMessage turn={t} current={t.query_id === curId} isLast={t === lastTurn}
                      onShowMap={() => { setCurId(t.query_id); if (mapHidden) setMapHidden(false); }}
                      onOpenDoc={(d, c, i) => openDoc(t, d, c, i)} onHover={(d) => hover(t.query_id, d)} onRetry={() => send(t.query_text)} />
                    {t.sources.length > 0 && (
                      <AnswerVideo queryId={t.query_id}
                        onGenerate={(regenerate) => startVideo(t.query_id, regenerate)}
                        requestedAt={videoRequest.isPending && videoRequest.variables.id === t.query_id ? videoRequest.submittedAt : undefined}
                        error={videoRequest.variables?.id === t.query_id ? videoRequest.error?.message : undefined} />
                    )}
                  </Fragment>
                ))}
                {pending && (
                  <>
                    <div className="flex justify-end mb-5 rise"><div className="max-w-[72%]"><div className="inline-block bg-acc text-white px-4 py-[11px] rounded-[18px_18px_4px_18px] text-[15px] whitespace-pre-wrap">{pending.text}</div><div className="text-[11.5px] text-dim text-right mt-1">Just now</div></div></div>
                    <Thinking since={pending.since} />
                  </>
                )}
              </>
            )}
            {error && <div role="alert" className="mb-5 rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700">{error}</div>}
          </div>
        </div>

        {/* ---------- composer ---------- */}
        <div className="flex-none px-5 pt-1.5 pb-3.5">
          <form className="max-w-[800px] mx-auto flex items-end gap-2.5 bg-paper border border-line2 rounded-2xl pl-5 pr-[7px] py-[7px] shadow-[0_14px_34px_-18px_rgba(16,24,40,.3)] focus-within:border-acc focus-within:shadow-[0_0_0_4px_rgb(var(--c-accs))]"
            onSubmit={(e) => { e.preventDefault(); send(input); }}>
            <textarea value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={resize} rows={1} disabled={ask.isPending}
              placeholder={turns.length ? "Ask a follow-up…" : "Ask your documents anything…"} aria-label="Question"
              className="flex-1 min-w-0 border-0 bg-transparent outline-none resize-none text-[15.5px] text-ink py-[10px] max-h-32 leading-snug placeholder:text-dim" />
            <button type="submit" disabled={!input.trim() || ask.isPending} aria-label="Send"
              className="w-[42px] h-[42px] rounded-xl border-0 bg-acc text-white grid place-items-center disabled:opacity-40"><Icon name="send" /></button>
          </form>
          <div className="max-w-[800px] mx-auto mt-2 text-center text-xs text-dim">Answers come only from your files · {model || "no model"} · Enter to send, Shift+Enter for a new line</div>
        </div>
      </div>

      {/* ---------- viewer column ---------- */}
      {viewer ? (
        <DocViewer key={viewer.target.docId + (viewer.target.chunkId ?? "") + (viewer.target.imageId ?? "")} target={viewer.target} tabs={tabs}
          onTab={(d) => viewerTurn && openDoc(viewerTurn, d)} onClose={() => { setViewer(null); mapRef.current?.select(null); }} />
      ) : (
        <div className="min-w-0 overflow-hidden" />
      )}
    </div>
  );
}
