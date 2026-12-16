export const APP_VERSION = "1.2.11";

const completed = [
  { version: "1.2.11", date: "2026-12-08", changes: ["Render headings, emphasis and numbered lists in chat answers while preserving source citations."] },
  { version: "1.2.10", date: "2026-12-08", changes: ["Preserve indexed research when exported files receive descriptive names."] },
  { version: "1.2.9", date: "2026-12-08", changes: ["Automatically ingest completed Research Assistant exports from AI Notes/Research."] },
  { version: "1.2.8", date: "2026-12-06", changes: ["Start RAG inside Jarvis Workspace and verify backups during Git Bash shutdown."] },
  { version: "1.2.7", date: "2026-12-06", changes: ["Route video commands in chat to the renderer and let users regenerate an existing video."] },
  { version: "1.2.6", date: "2026-12-05", changes: ["Explain how each improvement works with timed diagrams, worked formulas, or charts."] },
  { version: "1.2.5", date: "2026-12-05", changes: ["Explain one base product through successive improvements and end with a recap of their benefits."] },
  { version: "1.2.4", date: "2026-12-05", changes: ["Show the current solution, its problem, and the next solution in sync with narrated cues.", "Add on-screen captions to rendered explainer videos."] },
  { version: "1.2.3", date: "2026-12-05", changes: ["Render vertical Explainroo walkthroughs with typed examples, animated flow diagrams, and problem-to-fix comparisons."] },
  { version: "1.2.2", date: "2026-12-05", changes: ["Explain the Explainroo video pipeline and progress indicator on the Concepts page."] },
  { version: "1.2.1", date: "2026-12-05", changes: ["Show video generation stages, elapsed time, and frame progress in chat."] },
  { version: "1.2.0", date: "2026-12-05", changes: ["Generate narrated Explainroo videos from sourced chat answers.", "Indexed the Instagram and GitHub project catalog in AI Notes."] },
  { version: "1.1.4", date: "2026-12-05", changes: ["Startup restores the latest complete backup on M: even after an unfinished handoff."] },
  { version: "1.1.3", date: "2026-12-04", changes: ["Verified the guarded portable shutdown with isolated Docker data and blocked backups from the wrong PC."] },
  { version: "1.1.2", date: "2026-12-04", changes: ["Protected scheduled backups against unregistered or stale computers."] },
  { version: "1.1.1", date: "2026-12-04", changes: ["Made the judge use the portable Ollama models on M: and enabled GPU support on this PC.", "Added checkpointed evaluation progress and protected equivalent source scoring."] },
  { version: "1.1.0", date: "2026-12-04", changes: ["Added portable-drive handoff checks, verified backup before shutdown, and conflict warnings.", "Quality runs now save progress after each question.", "Copied and verified the local RAGAS judge model to portable Ollama."] },
  { version: "1.0.9", date: "2026-12-04", changes: ["Added 12 AI Notes test questions and alternative-source scoring.", "MMR now reuses indexed vectors instead of recalculating embeddings."] },
  { version: "1.0.8", date: "2026-12-04", changes: ["Tested a backup restore in isolated Docker volumes; automatic cross-PC handoff remains unfinished.", "Preserved the passages used in new answer-quality runs for inspection."] },
  { version: "1.0.7", date: "2026-12-04", changes: ["Added archive checks before an existing backup can overwrite data during restore; portable handoff is not yet complete."] },
  { version: "1.0.6", date: "2026-12-04", changes: ["Added an experimental RAGAS answer-quality option with a local judge; end-to-end validation is pending."] },
  { version: "1.0.5", date: "2026-12-04", changes: ["Added an optional MMR setting for Quality retrieval tests. Normal chat retrieval remains unchanged."] },
  { version: "1.0.4", date: "2026-12-04", changes: ["Added a tested MMR selection component; it is not connected to retrieval yet."] },
  { version: "1.0.3", date: "2026-12-04", changes: ["Reduced automatic backup retention to 10 runs."] },
  { version: "1.0.2", date: "2026-12-04", changes: ["Made the launcher use backup-before-shutdown and refuse a shutdown when Git Bash is missing.", "Made backup fail when the document count cannot be verified or is zero."] },
  { version: "1.0.1", date: "2026-12-04", changes: ["Added version information and an updates page.", "Documented RAGAS, MMR, and the current hybrid retrieval process.", "Added a database relationship diagram."] },
  { version: "1.0.0", date: "2026-11-30", changes: ["Version 1 signed off; established as the app release baseline.", "Later additions include the Quality page, AI provider selection, health controls, and document preview improvements."] },
];

const planned = [
  "Complete end-to-end validation of RAGAS answer-quality scoring with the local judge.",
  "Complete the full answer-quality comparison with and without MMR.",
  "Verify the OpenAI provider, interrupted ingestion recovery, and Health restart controls.",
];

export default function UpdatesPage() {
  return (
    <div className="space-y-8 max-w-4xl">
      <div><h1 className="font-serif font-semibold text-[38px] tracking-tight">Version updates</h1><p className="text-soft">Current app version: {APP_VERSION}. Completed changes and future ideas are kept separate.</p></div>
      <section className="space-y-4" aria-labelledby="completed-updates">
        <h2 id="completed-updates" className="font-serif text-2xl font-semibold">Completed</h2>
        {completed.map((entry) => <article key={entry.version} className="bg-paper border border-line rounded-[14px] p-5">
          <h3 className="font-semibold">Version {entry.version}</h3><p className="text-sm text-soft">{entry.date}</p>
          <ul className="list-disc pl-5 mt-3 space-y-1 text-sm">{entry.changes.map((change) => <li key={change}>{change}</li>)}</ul>
        </article>)}
      </section>
      <section className="space-y-3" aria-labelledby="planned-updates">
        <h2 id="planned-updates" className="font-serif text-2xl font-semibold">Planned and under consideration</h2>
        <p className="text-sm text-soft">These are proposals, not completed features or guaranteed releases.</p>
        <ul className="list-disc pl-5 space-y-1 text-sm">{planned.map((item) => <li key={item}>{item}</li>)}</ul>
      </section>
    </div>
  );
}
