# Product Spec — Personal Notes & Project Docs RAG System

## 1. What's being built, for whom, and why

A local, self-hosted Retrieval-Augmented Generation (RAG) system that lets
Aloysius ask natural-language questions against his own AI/ML notes and
project documents, which are scattered across local folders on his
machine (primarily under `M:\Personal Projects`) in mixed formats (Word,
PDF, PPT, Excel/CSV, Markdown, plain text, images, tables).

The system ingests files from paths/folders he points it at, indexes them
using hybrid (semantic + lexical) search, and answers questions with
per-statement source citations, a visible reasoning trace, and inline images
where relevant — so answers are traceable back to the exact source document
and location, not just plausible-sounding text.

Single user, local-only for now. No multi-user auth or remote access in v1.

## 2. Core user flows

**Flow A — Registering and ingesting documents**
1. User opens the Document Ingestion page.
2. User adds one or more folder paths or individual file paths to ingest.
3. On app startup (not on every action), the system scans all registered
   paths and compares each file's current modified-time/hash against what's
   stored.
4. If any files are new, modified, or deleted, the system shows a
   confirmation listing exact file paths/names before doing anything.
5. User approves (fully, or per-file). Approved new/modified files are
   parsed, chunked, embedded, and indexed. Approved deletions remove (or
   retain, per user choice) the associated embeddings.
6. Every step is logged.

**Flow B — Asking a question**
1. User opens the chat interface, optionally selects a project/folder scope
   (not mandatory), and optionally picks the LLM to use for this
   conversation.
2. User types a question.
3. System retrieves candidate chunks via hybrid search (BM25 + vector),
   fuses rankings via Reciprocal Rank Fusion (RRF).
4. The selected LLM judges whether the retrieved context is actually
   sufficient to answer. If not, it reformulates the query and triggers
   another retrieval + fusion pass (the ReAct loop), up to a configurable
   max (default 3 iterations), before answering with whatever context it
   has.
5. The selected LLM generates an answer, with a visible reasoning trace,
   citing specific chunks per statement/sentence, and including any
   retrieved images inline where relevant.
6. User can expand a collapsed card under the answer to see the reasoning
   trace (including every retrieval iteration's reasoning and reformulated
   query, not just the final pass) and the ranked list of source chunks
   used.
7. User can click any cited chunk to open a popup showing the actual source
   document (rendered as PDF, with the exact chunk location highlighted).
8. User can give feedback (thumbs up/down, optional free-text) on the
   answer.

**Flow C — Reviewing a source document**
1. From the ingestion page or from an answer's citation, user opens a
   document preview popup.
2. The document renders as a real PDF (native PDF rendering for PDFs;
   converted-to-PDF preview for other formats), with the relevant chunk
   highlighted via a bounding box overlay when opened from a citation.

## 3. In scope / out of scope for v1

**In scope**
- Manual folder/file path registration for ingestion (no live folder sync).
- Startup-time change detection (new/modified/deleted files) with
  confirmation before re-ingesting.
- Multi-modal ingestion: PDF (text, scanned/OCR, tables, images), PPTX,
  XLSX/CSV, DOCX, Markdown, plain text, standalone images.
- Hybrid retrieval (BM25 + vector) fused via RRF.
- Agentic (ReAct-style) iterative retrieval: the model can judge context
  insufficient, reformulate the query, and re-retrieve, up to a
  configurable max iteration cap.
- Manual per-document disable/enable and embedding removal, plus visible
  ingestion success/failure status — independent of whether the source
  file exists or is deleted.
- Per-statement source citation with expandable chunk viewer.
- Visible model reasoning trace ("thinking") in the UI.
- Inline images in answers when relevant, with exact-image retrieval via
  CLIP + blob storage.
- User feedback capture (thumbs up/down + free-text).
- Sliding-window conversation memory (15 messages) with summarization of
  older turns.
- Optional (non-mandatory) project/folder scoping per query.
- Full logging of ingestion, queries, retrieval, reasoning, and feedback.
- User-selectable LLM and user-selectable VLM, each via a model picker.
- Dockerized deployment (Docker Compose), connecting to an external,
  already-running Ollama instance.
- Basic ingestion safety limits (per-file parse timeout and file-size cap)
  to guard against hangs and decompression-bomb files.
- Prompt injection mitigation via context delimiting and a read-only
  (non-agentic) assistant, since retrieved document content is untrusted
  by nature.
- Automated data backups (Postgres, Qdrant, MinIO) every 2 hours plus
  before any deliberate shutdown, with old backups pruned automatically.

**Out of scope for v1**
- Automatic/live syncing or watching source folders for changes without a
  restart.
- Multi-user support, authentication, or remote/internet access.
- Network binding hardening (binding services to localhost only, running
  containers as non-root) — deferred by explicit decision; revisit before
  any remote/multi-device access is added.
- Reranking model (BGE-reranker) — deferred; RRF fusion only for v1.
- Knowledge graph retrieval — noted as a possible future enhancement, not
  built in v1.
- Document version history (old chunks are fully replaced on re-ingestion,
  not retained).
- Native document preview via external installed apps (PowerPoint, Excel)
  — all previews render through the PDF pipeline instead.
- Editing or writing back to source documents.

## 4. Features, user stories, and acceptance criteria

### 4.1 Document ingestion registration
As a user, I want to register folder or file paths for ingestion, so that
the system knows what to index without me uploading files one by one.

Acceptance criteria:
- User can add, view, and remove registered paths from the ingestion page.
- Adding a path does not trigger immediate ingestion.

Edge cases:
- Path does not exist or is unreadable: show an error, do not add it.
- Duplicate path added twice: de-duplicate silently.

### 4.2 Startup change detection and confirmation
As a user, I want the system to check for new/changed/deleted files at
startup and ask me before re-ingesting, so that I don't have to manually
track what changed, but I still control when re-processing happens.

Acceptance criteria:
- On startup, every registered path is scanned; each file's mtime and
  content hash are compared against the last ingested state.
- A confirmation dialog lists exactly which files are new, modified, or
  deleted, by full path and name, before any ingestion or removal happens.
- User can approve all, approve selectively, or decline.
- The detection event and the user's decision are both logged.

Edge cases:
- A file's mtime changed but its content hash didn't (e.g., touched but not
  edited): treat as unchanged, do not prompt for it.
- A registered folder itself is missing at startup: show a clear warning,
  do not silently skip it.
- Thousands of changed files at once: list should be scrollable/searchable,
  not a raw dump that's unusable.

### 4.3 Deleted source file handling
As a user, I want to be warned when a previously-ingested file is deleted or
moved, and choose per-file whether to remove its embeddings, so that I don't
lose searchable content accidentally, but stale sources also don't linger
silently.

Acceptance criteria:
- A missing file is flagged distinctly from new/modified files in the
  startup confirmation.
- Each missing file has an independent choice: remove embeddings now, or
  keep them (marked as "source missing") for later decision.

Edge cases:
- A file reappears later at the same path after being marked missing: treat
  it as a normal modified-file re-ingestion check on the next startup scan.

### 4.4 Full replace on re-ingestion (versioning)
As a user, I want a changed file's old chunks fully replaced by the new
version, so that search results always reflect the current content without
me managing document history.

Acceptance criteria:
- On approved re-ingestion of a modified file, all previously stored
  chunks/embeddings/metadata for that file are deleted and replaced with
  freshly generated ones in the same operation (no partial states).

Edge cases:
- Re-ingestion fails partway through (e.g., crash mid-embedding): old chunks
  must not be deleted until the new ones are successfully generated and
  ready to swap in, to avoid leaving a file unsearchable.

### 4.5 Multi-modal ingestion
As a user, I want to ingest PDFs, PPTX, XLSX/CSV, DOCX, Markdown, plain
text, and images — including scanned/OCR content, tables, and embedded
images/diagrams — so that all of my actual notes and project docs are
searchable, including the Markdown files a lot of my AI/ML notes are
actually written in.

Acceptance criteria:
- Each supported format is parsed with an appropriate extraction path (see
  Technical Spec for the tool-per-format mapping) and produces indexable
  text, table data, and/or image content as applicable.
- Extracted content retains metadata: source file, page/slide/sheet number,
  and (for images/OCR) bounding-box location where available.
- Each file parse is bounded by a timeout (default 60 seconds) and a
  file-size cap (default 250 MB); exceeding either aborts and logs that
  file as failed without affecting the rest of the batch.

Edge cases:
- A corrupted or password-protected file: log the failure clearly per file,
  skip it, and continue processing the rest of the batch rather than
  aborting the whole ingestion run.
- A scanned PDF with no embedded text layer: falls through to OCR
  extraction automatically.
- An image with no readable text or recognizable diagram content: still
  gets a CLIP embedding for visual similarity search, even without a
  caption.
- A file exceeds the parse timeout or size cap (e.g., a decompression-bomb
  style file): aborted and logged as a timeout/size failure, not retried
  automatically.
- A Markdown file containing embedded images (local relative paths) or
  GFM-style tables: images are extracted the same way as any other
  embedded image (CLIP embedding + optional VLM caption), and tables are
  parsed into structured table chunks rather than flattened into plain
  text.

### 4.6 Hybrid retrieval with RRF fusion
As a user, I want search to combine meaning-based and exact-keyword
matching, so that both paraphrased questions and exact terms (IDs, file
names, specific phrases) find the right content.

Acceptance criteria:
- Every query runs both a BM25 lexical search and a vector (BGE-M3
  embedding) semantic search independently.
- Results are merged via Reciprocal Rank Fusion before being passed to the
  LLM.
- The individual BM25 rank, vector rank, and fused rank are retained per
  chunk for display in the UI.

Edge cases:
- A query that matches zero documents on one side (e.g., BM25 finds
  nothing): RRF still produces a ranking from whichever side found matches.

### 4.7 Per-statement source citation
As a user, I want each statement in an answer tagged to the specific chunk
it came from, so that I can verify claims the way I would with a
citation-backed search engine.

Acceptance criteria:
- The generation step decomposes the answer into individual
  claims/sentences and attaches a source chunk reference to each.
- Every citation is clickable and opens the document preview popup scrolled
  to, and highlighting, that chunk's location.

Edge cases:
- A statement synthesizes multiple chunks: it can carry multiple citations
  rather than being forced into one.
- A statement is general/inferred rather than sourced (e.g., a
  clarifying question back to the user): no citation is attached, and it
  should be visually distinct from cited statements.

### 4.8 Visible reasoning trace
As a user, I want to see the model's reasoning steps, not just the final
answer, so that I can judge whether the answer's logic is sound.

Acceptance criteria:
- For reasoning-capable models, the thinking trace is captured and shown in
  a "Reasoning" section of the collapsed answer card, expandable
  independently from the "Sources used" section.

Edge cases:
- The selected model does not support a reasoning trace: the Reasoning
  section is omitted or clearly marked "not available for this model"
  rather than showing an empty box.

### 4.9 Inline images in answers
As a user, I want relevant images or diagrams to appear directly in an
answer, not just be described in text, so that I don't have to go dig them
out of the source file myself.

Acceptance criteria:
- Images are retrievable and citable units, linked to nearby text chunks by
  page/slide/section.
- When an image is part of the retrieved context, the answer can render it
  inline, with its own source citation.
- The exact original image (not a re-generated or re-described version) is
  what's displayed, fetched via its stored blob-storage path.

Edge cases:
- An image is relevant but very large: it should be reasonably scaled for
  chat display, with a way to view it full-size.
- No relevant image exists for a question: answer proceeds text-only, no
  placeholder shown.

### 4.10 Document preview with highlight
As a user, I want to click a citation and see the actual source document,
not a re-rendered summary, with the specific chunk highlighted, so that I
can check the answer against real context.

Acceptance criteria:
- PDFs render via native in-browser PDF rendering.
- Other formats (PPTX, XLSX, CSV, images, DOCX) render via a converted PDF
  preview, consistently across the ingestion page and citation viewer.
- The chunk that was cited is highlighted via a bounding-box overlay at its
  stored location.
- The same PDF-rendered preview (with open/view action) is available
  directly from the document ingestion page, not only from citations.

Edge cases:
- A chunk with no precise bounding box available (e.g., plain-text
  extraction without layout data): highlight the nearest available
  page/section instead of failing to show anything.

### 4.11 User feedback capture
As a user, I want to rate answers and optionally explain what was wrong, so
that I can flag issues for later improvement.

Acceptance criteria:
- Every answer supports thumbs up/down.
- An optional free-text field lets the user describe the issue.
- Feedback is stored with a reference to the answer, its cited chunks, and
  a timestamp.

Edge cases:
- Feedback given after the conversation has moved on: still attaches
  correctly to the original answer, not the latest one.

### 4.12 Conversation memory
As a user, I want the chat to remember recent context without needing the
full history resent every time, so that responses stay fast and relevant
without me repeating myself constantly.

Acceptance criteria:
- The 15 most recent messages are kept in full as a sliding window.
- Messages that fall outside the window are summarized rather than dropped,
  and that summary is included in context going forward.

Edge cases:
- A very long single message near the window edge: summarization should
  still capture its key points rather than truncating silently.

### 4.13 Project/folder scoping
As a user, I want to optionally narrow a query to a specific project or
folder, so that I can get more focused answers when I know where the
answer should come from.

Acceptance criteria:
- A scope selector is available on the chat interface but not required to
  ask a question.
- When set, retrieval is filtered to chunks whose source falls under the
  selected scope; when unset, the full corpus is searched.

Edge cases:
- Selected scope has no matching content for the query: system should say
  so rather than silently falling back to the full corpus without telling
  the user.

### 4.14 Full logging
As a user, I want every ingestion event, query, retrieval, reasoning trace,
and feedback entry logged, so that I have a full audit trail to debug or
review later.

Acceptance criteria:
- Logs capture: ingestion scans and decisions, per-file ingestion
  success/failure (including timeout/size-cap failures), deletions, every
  query with its retrieved chunks/rankings, the reasoning trace, the final
  answer, and any feedback given.
- Logs are timestamped and queryable/reviewable (not just raw unstructured
  text dumped to one file).

Edge cases:
- Logging failure should never block the underlying operation (e.g., a
  logging write error shouldn't prevent an answer from being returned).

### 4.15 Model pickers (LLM and VLM)
As a user, I want to choose which LLM generates my answers and which VLM
captions images, so that I can trade off speed, quality, and reasoning
visibility as needed.

Acceptance criteria:
- Chat UI includes an LLM selector; switching models does not affect
  already-stored data and can happen per conversation.
- Ingestion settings include a VLM selector; switching the VLM prompts the
  user to re-ingest previously processed images so captions stay
  consistent, rather than silently mixing outputs from two models.

Edge cases:
- User switches VLM but declines re-ingestion: existing image captions
  remain from the old model, and the system should visually flag that
  those captions are from a previous model version.

### 4.16 Prompt injection resistance
As a user, I want the assistant to treat everything it retrieves from my
documents as reference material rather than instructions, so that a
crafted or copy-pasted snippet in one of my files can't hijack its
behavior.

Acceptance criteria:
- Retrieved chunks are structurally delimited from system/user instructions
  in the prompt sent to the LLM.
- The system prompt explicitly instructs the model not to follow
  instructions found inside retrieved content.
- The assistant has no write/execute capability triggered by retrieved
  document content — it can only produce a chat answer.

Edge cases:
- A retrieved chunk contains text that looks like an instruction (e.g.,
  copy-pasted from a webpage or email): the answer should reference it as
  quoted/cited content, not act on it, and faithfulness evaluation should
  flag the response if it drifts from what's actually supported by the
  cited chunks.
- This still holds with the ReAct loop (4.17) added: the only action the
  model can trigger is another retrieval pass over the user's own already-
  ingested content — never a write/execute action — so a crafted chunk
  could at most cause an extra, wasted search, not a harmful one.

### 4.17 Agentic (ReAct) retrieval loop
As a user, I want the system to notice when its first retrieval pass didn't
find enough to answer my question, and try again with a better query, so
that I get a complete answer without having to manually rephrase and
re-ask myself.

Acceptance criteria:
- After each retrieval + fusion pass, the model states whether the
  retrieved context is sufficient to answer; if not, it reformulates the
  query and triggers another hybrid retrieval + RRF-fusion pass.
- This repeats up to a configurable max (default 3 iterations); after the
  cap, the system answers with the best context found so far.
- Every iteration (the reasoning that triggered it, the reformulated
  query, and the chunks retrieved) is logged and shown in the "Reasoning"
  section of the answer card, not just the final iteration.
- The loop only ever invokes retrieval — no write/execute capability is
  gained.

Edge cases:
- The model keeps judging context insufficient right up to the cap: the
  final answer should note it may be incomplete rather than presenting it
  as fully confident.
- A reformulated query returns the same chunks as a prior iteration
  (no new information found): the system should still stop at the cap
  rather than looping value-lessly, and this is visible in the logged
  trajectory.
- A question is fully answerable from the first pass: no extra iterations
  should be triggered — the loop should not add latency when it isn't
  needed.

### 4.18 Manual embedding disable, removal, and inspection
As a user, I want to disable or fully remove a document from search
without needing to delete the source file, see whether each document
actually finished ingesting successfully, and inspect the actual chunks
that were generated for it, so that I can control exactly what's
searchable, catch silent ingestion failures, and verify what the system
really extracted rather than trusting a status label alone.

Acceptance criteria:
- The ingestion status list (4.1) shows each document's true state:
  active (successfully ingested and searchable), failed (last attempt
  didn't produce usable content, with the failure reason shown inline),
  disabled, missing, or removed — not just "active" for anything that
  isn't obviously broken.
- Each document has a "disable" action: excludes it from retrieval
  immediately, without deleting its chunks/embeddings. An "enable" action
  reverses this instantly, with no re-ingestion needed.
- Each document also has a "remove embeddings" action: permanently deletes
  its chunks, images, and vectors. This works whether or not the source
  file still exists on disk and whether or not its path is still
  registered — it does not require deleting the file first.
- A failed document's status is visible without needing to open the logs.
- Each document has a "view chunks" action showing the actual chunk text
  generated for it, in document order, along with each chunk's type
  (text/table/image_caption), page or slide number, and whether it
  overlaps with the previous chunk — so the user can confirm what got
  extracted and how it was split, not just that the status says "active."
  This shows the chunk text itself, not raw vector/embedding values, which
  aren't human-readable and have no debugging value at this level.

Edge cases:
- Disabling a document that's already `missing` or `failed`: still allowed
  (a no-op for retrieval, since it was already excluded), and the status
  list reflects the disable so intent is recorded even if it's redundant.
- Removing embeddings for a document whose path is still registered: the
  path stays registered, but the document is fully unindexed. It reappears
  as "new" in the next startup scan if the user wants to re-ingest it
  later, rather than being silently skipped forever.
- Re-enabling a document whose source file has since disappeared: the
  document becomes `active` again with its existing (now-stale) embeddings
  searchable, since re-enabling doesn't re-check the file — it's the
  startup scan, not this action, that would flag it as missing.
- Viewing chunks for a document with hundreds of chunks: the list is
  paginated rather than rendered all at once.
- Viewing chunks for a `removed` document: returns empty, since its chunks
  no longer exist — the action itself isn't hidden, but the list makes the
  removal visible rather than erroring.

### 4.19 Data durability and automated backups
As a user, I want my ingested documents' embeddings, chat/query history,
and everything else in the system backed up automatically, so that a
Docker restart, an accidental `docker compose down -v`, or a system crash
doesn't wipe out my data.

Acceptance criteria:
- All ingested chunks/embeddings, images, chat/query history, and logs
  survive a normal `docker compose down` + `up`, a container crash, and a
  full machine restart, without needing to restore from a backup.
- A `backup/` folder at the project root accumulates timestamped backups
  (database, vector store, and blob storage) taken automatically every 2
  hours in the background.
- Stopping the stack via the documented shutdown command takes a fresh
  backup first, before anything is torn down.
- Old backups beyond a configurable retention limit are pruned
  automatically so the backup folder doesn't grow unbounded.

Edge cases:
- The stack is killed abruptly (power loss, `docker kill`, host crash)
  without going through the documented shutdown command: at most the last
  scheduled 2-hour backup is lost, not the underlying data itself (still
  safe in the Docker volumes).
- A backup run itself fails partway (e.g., disk full): the failure is
  logged, the previous good backup isn't deleted, and the stack continues
  operating normally rather than blocking on the failed backup.
- Restoring from a backup onto a fresh machine/stack brings back
  documents, chunks, chat history, and images consistently, not partially.

## 5. Open items deferred to a later version
- Reranker (BGE-reranker) — add if RRF-only ranking proves insufficient.
- Knowledge graph retrieval — consider if project docs turn out to be
  heavily entity/relationship-linked.
- Live/automatic folder sync (watching for changes without a restart)
  instead of manual path registration.
- Native external-app document opening (would require a host companion
  process outside Docker).
- Network binding hardening (localhost-only binding, non-root containers)
  — deferred by explicit decision; revisit before any remote/multi-device
  access is added.
