import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  DocHit, FileRef, Metrics, RunDetail, addQuestion, deleteQuestion, getRun, listQuestions, listRuns,
  listSuggestions, qualityStatus, runTestSet, searchDocs,
} from "../api/quality";
import { useAiProvider } from "../components/AiProviderBanner";
import DocumentPreviewModal from "../components/DocumentPreviewModal";

const pct = (x: number) => `${Math.round(x * 100)}%`;
const card = "bg-paper border border-line rounded-2xl shadow-card p-5 mb-5";
const btn = "h-9 px-4 rounded-[10px] text-[13px] font-semibold";
const btnPrimary = `${btn} bg-acc text-white disabled:opacity-50`;
const btnGhost = `${btn} border border-line2 text-ink hover:bg-wash disabled:opacity-50`;

const METRICS: { key: keyof Metrics; label: string; help: string }[] = [
  { key: "hit", label: "Hit rate", help: "Questions where at least one right file was in the top results." },
  { key: "recall", label: "Recall@k", help: "Of the right files, how many were found in the top k." },
  { key: "precision", label: "Precision@k", help: "Of the top k results, how many were right." },
  { key: "mrr", label: "MRR", help: "How high the first right result ranks. 1.0 means always first, 0.5 means second." },
  { key: "ndcg", label: "nDCG@k", help: "Like MRR, but rewards having all the right results near the top." },
];

function MetricTiles({ m }: { m: Metrics }) {
  return (
    <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
      {METRICS.map((x) => (
        <div key={x.key} className="rounded-xl border border-line p-3" title={x.help}>
          <div className="text-xs text-soft">{x.label}</div>
          <div className="text-2xl font-semibold tabular-nums">{x.key === "mrr" || x.key === "ndcg" ? m[x.key].toFixed(2) : pct(m[x.key])}</div>
        </div>
      ))}
    </div>
  );
}

const folderOf = (p: string) => p.replace(/[\/][^\/]*$/, "");

function FileLink({ f, onOpen }: { f: FileRef; onOpen: (f: FileRef) => void }) {
  return (
    <button onClick={() => onOpen(f)} title={`Open ${f.source_path}`} className="block text-left max-w-full">
      <span className="text-acc font-semibold hover:underline">{f.name} ↗</span>
      <span className="block text-[11px] text-dim truncate max-w-[340px]">{folderOf(f.source_path)}</span>
    </button>
  );
}

function RunResult({ run }: { run: RunDetail }) {
  const [onlyMisses, setOnlyMisses] = useState(false);
  const [preview, setPreview] = useState<FileRef | null>(null);
  const rows = [...run.per_question]
    .sort((a, b) => (a.first_relevant_rank ?? 999) - (b.first_relevant_rank ?? 999)).reverse()
    .filter((r) => !onlyMisses || r.first_relevant_rank === null);
  const misses = run.per_question.filter((r) => r.first_relevant_rank === null).length;
  const badge = (rank: number | null) =>
    rank === null ? <span className="rounded-full bg-red-100 text-red-800 px-2.5 py-0.5 text-xs font-semibold">✗ not found</span>
    : rank === 1 ? <span className="rounded-full bg-green-100 text-green-800 px-2.5 py-0.5 text-xs font-semibold">✓ #1</span>
    : <span className="rounded-full bg-amber-100 text-amber-800 px-2.5 py-0.5 text-xs font-semibold">~ #{rank}</span>;
  return (
    <div>
      <MetricTiles m={run.metrics} />
      <div className="flex items-center gap-3 mt-4 text-sm">
        <span className="text-soft">{run.question_count - misses} of {run.question_count} questions found their file in the top {run.k}.</span>
        <label className="flex items-center gap-1.5 ml-auto cursor-pointer">
          <input type="checkbox" checked={onlyMisses} onChange={(e) => setOnlyMisses(e.target.checked)} /> Misses only
        </label>
      </div>
      <div className="overflow-x-auto mt-2">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-soft border-b border-line">
              <th className="py-2 pr-3">Question</th><th className="pr-3">Right file(s)</th><th className="pr-3">Result</th>
              <th className="pr-3" title="What the search put first">Search put first</th>
              <th className="pr-3">Recall</th><th className="pr-3">MRR</th><th className="pr-3">nDCG</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.question_id} className="border-b border-line align-top">
                <td className="py-2 pr-3 min-w-[240px]">{r.question}</td>
                <td className="pr-3 py-2">
                  {r.expected_files?.length ? r.expected_files.map((f) => <FileLink key={f.document_id} f={f} onOpen={setPreview} />)
                    : <span className="text-soft">{r.expected.join(", ")}</span>}
                </td>
                <td className="pr-3 py-2 whitespace-nowrap">{badge(r.first_relevant_rank)}</td>
                <td className="pr-3 py-2">
                  {r.first_relevant_rank === 1 ? <span className="text-dim text-xs">the right file</span>
                    : r.top_results?.[0] ? <FileLink f={r.top_results[0]} onOpen={setPreview} /> : <span className="text-dim">–</span>}
                </td>
                <td className="pr-3 py-2 tabular-nums">{pct(r.recall)}</td>
                <td className="pr-3 py-2 tabular-nums">{r.mrr.toFixed(2)}</td>
                <td className="pr-3 py-2 tabular-nums">{r.ndcg.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {run.per_question.some((r) => !r.expected_files) && <p className="text-xs text-dim mt-2">This run was saved before file links existed. Run the test again to get links.</p>}
      {preview && <DocumentPreviewModal documentId={preview.document_id} sourcePath={preview.source_path} fileType={preview.file_type} onClose={() => setPreview(null)} />}
    </div>
  );
}

function AddQuestion({ onDone }: { onDone: () => void }) {
  const [question, setQuestion] = useState("");
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<DocHit[]>([]);
  const [err, setErr] = useState("");
  const hits = useQuery({ queryKey: ["quality-docs", q], queryFn: () => searchDocs(q), enabled: q.trim().length >= 2 });
  const add = useMutation({
    mutationFn: () => addQuestion({ question, expected: picked.map((p) => ({ document_id: p.document_id })), match_level: "document" }),
    onSuccess: () => { setQuestion(""); setQ(""); setPicked([]); setErr(""); onDone(); },
    onError: (e) => setErr(e instanceof Error ? e.message : "Could not add."),
  });
  return (
    <div className="rounded-xl border border-line p-4">
      <div className="font-semibold text-sm mb-2">Add a question</div>
      <input value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="A question you know the answer to"
        className="w-full h-9 rounded-[10px] border border-line bg-wash px-3 text-[13.5px] mb-2" aria-label="Test question" />
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search for the file that holds the right answer"
        className="w-full h-9 rounded-[10px] border border-line bg-wash px-3 text-[13.5px]" aria-label="Search files" />
      {hits.data && q.trim().length >= 2 && (
        <div className="mt-2 max-h-44 overflow-auto rounded-lg border border-line">
          {hits.data.length === 0 && <div className="p-3 text-sm text-dim">No files match.</div>}
          {hits.data.map((h) => (
            <button key={h.document_id} onClick={() => setPicked((p) => (p.some((x) => x.document_id === h.document_id) ? p : [...p, h]))}
              className="block w-full text-left px-3 py-1.5 text-[13px] hover:bg-wash" title={h.source_path}>
              {h.name} <span className="text-dim">· {h.source_path}</span>
            </button>
          ))}
        </div>
      )}
      {picked.length > 0 && (
        <div className="flex flex-wrap gap-2 mt-2">
          {picked.map((p) => (
            <span key={p.document_id} className="text-xs rounded-full border border-line2 px-2.5 py-1 flex items-center gap-1.5">
              {p.name}
              <button onClick={() => setPicked((x) => x.filter((y) => y.document_id !== p.document_id))} aria-label={`Remove ${p.name}`}>✕</button>
            </span>
          ))}
        </div>
      )}
      <div className="mt-3 flex items-center gap-3">
        <button className={btnPrimary} disabled={!question.trim() || picked.length === 0 || add.isPending} onClick={() => add.mutate()}>Add to test set</button>
        {err && <span className="text-sm text-red-700">{err}</span>}
      </div>
    </div>
  );
}

export default function QualityPage() {
  const qc = useQueryClient();
  const status = useQuery({ queryKey: ["quality-status"], queryFn: qualityStatus });
  const ready = status.data?.tables_ready === true;
  const questions = useQuery({ queryKey: ["quality-questions"], queryFn: listQuestions, enabled: ready });
  const suggestions = useQuery({ queryKey: ["quality-suggestions"], queryFn: listSuggestions, enabled: ready });
  const runs = useQuery({ queryKey: ["quality-runs"], queryFn: listRuns, enabled: ready });
  const ai = useAiProvider().data;
  const [k, setK] = useState(10);
  const [latest, setLatest] = useState<RunDetail | null>(null);
  const [runErr, setRunErr] = useState("");

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["quality-questions"] });
    qc.invalidateQueries({ queryKey: ["quality-suggestions"] });
  };
  const del = useMutation({ mutationFn: deleteQuestion, onSuccess: refresh });
  const addSuggested = useMutation({
    mutationFn: (s: NonNullable<typeof suggestions.data>[number]) =>
      addQuestion({ question: s.question, match_level: "document", source_query_id: s.query_id, expected: s.expected.map((e) => ({ document_id: e.document_id })) }),
    onSuccess: refresh,
  });
  const run = useMutation({
    mutationFn: () => runTestSet(k),
    onSuccess: (r) => { setLatest(r); setRunErr(""); qc.invalidateQueries({ queryKey: ["quality-runs"] }); },
    onError: (e) => setRunErr(e instanceof Error ? e.message : "The run failed."),
  });
  const open = useMutation({ mutationFn: getRun, onSuccess: (r) => setLatest(r) });

  const start = () => {
    if (ai?.cloud && !window.confirm(`${ai.label} is a cloud service: the test questions are sent to it to be searched. Run anyway?`)) return;
    run.mutate();
  };

  return (
    <div>
      <h1 className="font-serif text-3xl font-semibold m-0 mb-1">Quality</h1>
      <p className="text-soft mt-0 mb-5 max-w-3xl">
        Does the search find the right files? You give the app questions and the file each answer lives in. It runs the search for every question and scores how well the right file ranked.
        Run it again after changing the AI provider or embedding model to see whether things got better or worse.
      </p>

      {status.data && !ready && (
        <div className="rounded-xl border border-amber-400 bg-amber-50 text-amber-900 px-4 py-3 text-sm mb-5">{status.data.setup_hint}</div>
      )}

      {ready && (
        <>
          <section className={card}>
            <h2 className="text-lg font-semibold m-0 mb-1">Test set <span className="text-soft font-normal">({questions.data?.length ?? 0} questions)</span></h2>
            <p className="text-sm text-soft mt-0 mb-3">Aim for 20 to 50 real questions. Each needs the file that holds the right answer.</p>
            {questions.data?.length === 0 && <p className="text-sm text-dim">No questions yet. Add one below, or use a suggestion from your past answers.</p>}
            <ul className="list-none p-0 m-0 mb-4">
              {questions.data?.map((x) => (
                <li key={x.id} className="flex items-start gap-3 py-2 border-b border-line">
                  <div className="flex-1 min-w-0">
                    <div className="text-sm">{x.question}</div>
                    <div className="text-xs text-soft">Right answer in: {x.expected.map((e) => e.name).join(", ")}</div>
                  </div>
                  <button className="text-xs text-soft hover:text-red-700" onClick={() => window.confirm("Remove this question from the test set?") && del.mutate(x.id)}>Remove</button>
                </li>
              ))}
            </ul>
            <AddQuestion onDone={refresh} />

            {(suggestions.data?.length ?? 0) > 0 && (
              <div className="mt-5">
                <div className="font-semibold text-sm mb-1">Suggested from answers you rated thumbs-up</div>
                <p className="text-xs text-soft mt-0 mb-2">The files are the ones each answer cited. Check that they really hold the answer before adding.</p>
                <ul className="list-none p-0 m-0 max-h-72 overflow-auto">
                  {suggestions.data!.map((s) => (
                    <li key={s.query_id} className="flex items-start gap-3 py-2 border-b border-line">
                      <div className="flex-1 min-w-0">
                        <div className="text-sm">{s.question}</div>
                        <div className="text-xs text-soft">{s.expected.map((e) => e.name).join(", ")}</div>
                      </div>
                      <button className={btnGhost} onClick={() => addSuggested.mutate(s)} disabled={addSuggested.isPending}>Add</button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          <section className={card}>
            <h2 className="text-lg font-semibold m-0 mb-1">Run the test</h2>
            <p className="text-sm text-soft mt-0 mb-3">
              Searches only, no answers are written, so it is quick. Currently using <b>{ai?.label ?? "…"}</b>{ai ? ` (${ai.embedding_model})` : ""}.
            </p>
            <div className="flex items-center gap-3 mb-4">
              <label className="text-sm text-soft">Look at the top
                <select value={k} onChange={(e) => setK(Number(e.target.value))} className="mx-2 h-9 rounded-[10px] border border-line2 bg-paper px-2 text-ink">
                  <option value={5}>5</option><option value={10}>10</option>
                </select>
                results
              </label>
              <button className={btnPrimary} onClick={start} disabled={run.isPending || (questions.data?.length ?? 0) === 0}>
                {run.isPending ? "Running…" : "Run test set"}
              </button>
            </div>
            {runErr && <p className="text-sm text-red-700">{runErr}</p>}
            {latest && <RunResult run={latest} />}
          </section>

          <section className={card}>
            <h2 className="text-lg font-semibold m-0 mb-3">Past runs</h2>
            {(runs.data?.length ?? 0) === 0 && <p className="text-sm text-dim m-0">No runs yet.</p>}
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-soft border-b border-line">
                    <th className="py-2 pr-3">When</th><th className="pr-3">AI</th><th className="pr-3">Qs</th><th className="pr-3">k</th>
                    {METRICS.map((m) => <th key={m.key} className="pr-3" title={m.help}>{m.label}</th>)}<th />
                  </tr>
                </thead>
                <tbody>
                  {runs.data?.map((r) => (
                    <tr key={r.id} className="border-b border-line">
                      <td className="py-2 pr-3 whitespace-nowrap">{new Date(r.started_at).toLocaleString()}</td>
                      <td className="pr-3">{r.provider} · {r.embedding_model}</td>
                      <td className="pr-3">{r.question_count}</td><td className="pr-3">{r.k}</td>
                      {METRICS.map((m) => <td key={m.key} className="pr-3 tabular-nums">{m.key === "mrr" || m.key === "ndcg" ? r.metrics[m.key].toFixed(2) : pct(r.metrics[m.key])}</td>)}
                      <td><button className="text-xs text-acc font-semibold" onClick={() => open.mutate(r.id)}>Details</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      <section className={card}>
        <h2 className="text-lg font-semibold m-0 mb-2">How to read this</h2>
        <ul className="text-sm text-soft m-0 pl-5 space-y-1.5">
          <li><b className="text-ink">Hit rate</b>: for what share of questions did a right file show up at all? Below 100% means some questions are simply not being found.</li>
          <li><b className="text-ink">Recall@k</b>: if a question has two right files, finding both scores 100% and one scores 50%.</li>
          <li><b className="text-ink">Precision@k</b>: how much of the top k is useful. It is naturally low when only one file is right, so compare runs with each other rather than against 100%.</li>
          <li><b className="text-ink">MRR</b> and <b className="text-ink">nDCG@k</b>: how close to the top the right files sit. The AI reads the top results first, so rank matters.</li>
          <li>The scores compare <i>runs of the same test set</i>. A change is only real if the same questions score better.</li>
          <li>This measures the search, not the written answer. Checking that answers match their sources is a separate, later feature.</li>
        </ul>
      </section>
    </div>
  );
}
