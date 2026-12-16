# RAG System app release history

App release numbers are separate from the specification revision numbers in `notes-rag-version-history.md`. The version displayed in the app is defined in `frontend/src/pages/UpdatesPage.tsx`. Update this log and the in-app version and release notes whenever an approved change is made. Record planned work separately and do not describe it as completed.

## 1.2.11 — 2026-12-08

- Render headings, italic text and numbered lists in chat answers while keeping statement-level source links.

## 1.2.10 — 2026-12-08

- Preserve the existing indexed document when a research export receives a topic-based filename.

## 1.2.9 — 2026-12-08

- Automatically queue new and changed Research Assistant exports in `AI Notes/Research`; retry when the RAG system is running, without automatically removing deleted documents.

## 1.2.8 — 2026-12-06

- Add headless startup for Jarvis Workspace and fix backup checksums under Git Bash. Verified safe stop, Docker restart, restore, and healthy startup.

## 1.2.7 — 2026-12-06

- Route standalone video commands to the renderer. Keep the last successful MP4 when a new render fails.
- Credit Explainroo and the reference reel in the README.

## 1.2.6 — 2026-12-05

- Add narrated mechanism scenes with timed process diagrams, worked formulas, or charts.

## 1.2.5 — 2026-12-05

- Introduce the base product once, then present successive problems and improvements. End with a narrated recap of each improvement and its benefit.

## 1.2.4 — 2026-12-05

- Render separate narration cues for the current solution, its problem, and the next solution. Add on-screen captions.

## 1.2.3 — 2026-12-05

- Added portrait Explainroo layouts for typed examples, animated flows, and problem-to-fix comparisons.

## 1.2.2 — 2026-12-05

- Explain how Explainroo turns chat answers into videos and what the progress indicator measures.

## 1.2.1 — 2026-12-05

- Show video generation stages, elapsed time, and frame progress in chat.

## 1.2.0 — 2026-12-05

- Added a Generate video action to sourced answers with local Explainroo rendering, captions, and MP4 download.
- Indexed the Instagram and GitHub project catalog in AI Notes.

## 1.1.4 — 2026-12-05

- Cold startup selects the newest complete backup on M: and restores it even after an unfinished handoff. The restore checks the archives before replacing local application data.
- Backups appear in the startup list only after archive verification completes.

## 1.1.3 — 2026-12-04

- Verified a guarded portable shutdown against isolated PostgreSQL, Qdrant and MinIO volumes, including a verified backup and clean handoff marker. Verified that a wrong PC cannot trigger a backup.
- Tested the portable-state checks for owner conflicts, failed restores, cancellation and corrupted backup content.
- Physical transfer and startup on a second computer remain untested. Temporary test Docker volumes were removed; test-data folders remain because the environment blocked their cleanup.

## 1.1.2 — 2026-12-04

- Scheduled and shutdown backups now require the active handoff owner; a simulated wrong-PC backup was refused before writing.
- The running backup service was recreated with the current PC identity and successfully wrote a verified backup.
- Added owner checks before shutdown, an uncertain-local-data confirmation, and a guarded retry after an interrupted restore.

## 1.1.1 — 2026-12-04

- Configured the experimental RAGAS worker to use portable Ollama and `nomic-embed-text:v1.5` on M:. A known-answer judge smoke test returned faithfulness 1.0 and answer relevancy approximately 0.945.
- Enabled the existing NVIDIA GPU configuration for portable Ollama on this PC. Actual acceleration on another PC depends on its hardware and Docker configuration.
- Added per-question persisted checkpoints, progress display, and retrieval failure reporting for Quality runs.
- The full 28-question answer-quality comparison is running; a run interrupted by a restart is preserved up to its last checkpoint but does not automatically resume.

## 1.1.0 — 2026-12-04

- Added a portable handoff state machine, checksum verification, safe shutdown, automatic restore, and a prompt when existing local volumes have unknown freshness. An interrupted handoff blocks another computer.
- Tested the state machine, corrupt-backup rejection, and an isolated handoff between separate Docker environments. The restored database had 417 documents, the search index had 4,170 points, and 23 image data parts matched backup hashes. A physical second PC has not been tested.
- Added per-question Quality run checkpoints and progress display, so completed results survive interruption. In-progress runs do not currently resume automatically.
- Copied `gpt-oss:20b` to portable Ollama with verified SHA-256 blobs; its first portable inference test is pending.
- Compared retrieval on 28 questions: both approaches had 26 hits, while standard search had MRR 0.844 and MMR 0.838. The full answer-quality comparison is pending.

## 1.0.9 — 2026-12-04

- Added 12 AI Notes questions to the existing Quality test set. Four questions accept any one of multiple equivalent documents.
- Added alternative-source scoring and unit tests without altering the database schema.
- MMR now reads existing candidate vectors from Qdrant rather than re-embedding them; a two-question smoke test took 1.7 seconds.
- Portable handoff and comprehensive answer-quality comparison remain unfinished.

## 1.0.8 — 2026-12-04

- Saved and displayed the passages used in new answer-quality runs.
- Exercised the restore script on isolated test volumes: PostgreSQL restored 417 documents and Qdrant restored the chunks and images collections; the chunk point count matched the live count of 4,170. MinIO restarted, but its contents have not been fully compared.
- Fixed Git Bash piped-confirmation and path-conversion issues discovered during that isolated test. Test containers were stopped; their separate volumes remain for inspection.
- Cross-PC conflict detection, automatic handoff, full MinIO content verification, and a full RAGAS/MMR comparison remain unfinished.

## 1.0.7 — 2026-12-04

- Added archive readability checks before restore overwrites data, and disabled Git Bash path conversion for container paths. The non-destructive preflight was checked; full restore testing and cross-PC conflict detection remain unfinished.

## 1.0.6 — 2026-12-04

- Added experimental RAGAS faithfulness and answer relevancy to Quality runs, with isolated dependencies and explicit unscored errors. A two-question end-to-end test completed; relevancy scored twice, while faithfulness scored once and the other question failed output parsing. The run took about 464 seconds.
- A two-question retrieval comparison had hit rate and MRR of 1.0 for both approaches; precision was 0.35 without MMR and 0.292 with MMR. MMR took 83.1 seconds versus 4.3 seconds. This sample is too small to determine which is better.
- Portable handoff remains unfinished.

## 1.0.5 — 2026-12-04

- Connected MMR as an optional setting for Quality retrieval runs, preserving standard chat behavior and labeling new runs.
- Frontend type checking and the MMR unit tests pass. A live comparison has not yet been performed.

## 1.0.4 — 2026-12-04

- Added an MMR selection component and three unit tests. It is not connected to retrieval and has not been compared on live questions.
- RAGAS and portable handoff remain unfinished.

## 1.0.3 — 2026-12-04

- Reduced the automatic backup retention setting to 10 runs. Existing backup-keep archives are separate and are not pruned by this setting.

## 1.0.2 — 2026-12-04

- Routed the launcher's stop action through the backup-before-shutdown script; refuse shutdown if Git Bash is missing or the backup fails.
- Refuse a backup if the document count cannot be checked or is zero, preventing a skipped backup from being reported as successful.
- Portable cross-PC synchronization is not yet complete or tested.

## 1.0.1 — 2026-12-04

- Explained RAGAS, MMR, and the current hybrid retrieval process on the Concepts page, correcting outdated Quality-page descriptions.
- Added an app version footer and Updates page.
- Added a PostgreSQL relationship diagram based on the live schema.
- RAGAS and MMR remain planned; neither has been implemented or tested.

## 1.0.0 — baseline

- Version 1 was signed off on 2026-11-30, according to `version-stage-report.md`.
- The baseline also includes later work through commit `1204afd`, including the Quality page, provider selection and document-preview improvements. This retrospective baseline does not imply those later additions existed on the sign-off date.
