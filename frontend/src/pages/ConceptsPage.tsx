import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { getVlmSettings, listModels } from "../api/chat";

interface Concept {
  name: string;
  /** Everyday-language explanation, shown by default. */
  plain: string;
  /** Where you can see or feel this in the app. */
  where: string;
  /** Names, numbers and tools, shown only when "Show technical details" is on. */
  technical: string;
  /** The actual models/tools behind this item. `live` fills the list from what is installed right now. */
  models?: { items?: string[]; live?: "chat" | "vision"; note?: string };
}

interface Group {
  title: string;
  blurb: string;
  concepts: Concept[];
}

const GROUPS: Group[] = [
  {
    title: "The big idea",
    blurb: "What this whole app is built around.",
    concepts: [
      {
        name: "Retrieval-Augmented Generation (RAG)",
        plain:
          "Instead of letting an AI answer from memory (where it can be wrong, out of date, or simply never have seen your private notes), the app first looks up the relevant passages in your own files, then asks the AI to answer using only those passages.",
        where: "Every answer on the Chat page. Each one shows the passages it was based on under “Sources used”.",
        technical:
          "Retrieve → augment the prompt with the retrieved chunks → generate. The model is instructed to answer only from the supplied context, so answers are grounded in and traceable to source material.",
      },
      {
        name: "Choosing where the AI runs (Ollama or OpenAI)",
        plain:
          "By default the AI models run on your own computer, so your documents never leave your machine. If you prefer, one setting in the .env file (AI_PROVIDER) points the app at the OpenAI API instead. The badge in the top bar shows which one is active; when it says cloud, your questions and the passages the app finds are sent to that service.",
        where: "The “AI model” drop-down on the Chat page, and the picture-reading AI on the Ingestion page.",
        technical:
          "AI_PROVIDER=ollama or portable-ollama uses an Ollama instance (reached via host.docker.internal); AI_PROVIDER=openai uses the OpenAI API (or any compatible service) with the key from .env.openai. Switching to a provider with a different embedding model needs a one-time Re-index. With Ollama: Reasoning-capable models (deepseek-r1, qwq, qwen3, phi4-reasoning) are recommended; any other installed chat model also works. Embedding-only and vision-only models are filtered out of the chat picker.",
      },
    ],
  },
  {
    title: "Reading your files",
    blurb: "How documents become something the app can search.",
    concepts: [
      {
        name: "Ingestion and change detection",
        plain:
          "“Ingestion” means reading your files and storing them in a searchable form. The app never reads a file without your say-so: it scans your chosen folders, shows you what's new, changed or missing, and waits for you to approve.",
        where: "Ingestion page: path list, scan results with Approve / Decline, and the status list.",
        technical:
          "Changes are detected by comparing file modified-time and a content hash against stored state. Re-ingesting a changed file fully replaces its old chunks (atomic swap) — there's no version history. Per-file safety limits: 60 s parse timeout and 250 MB size cap, logged separately so one bad file never blocks the batch.",
      },
      {
        name: "Chunking",
        plain:
          "Documents are cut into bite-sized passages (about a paragraph each) that overlap slightly, so a sentence that straddles a cut is still found whole in one of them.",
        where: "Ingestion page → “View chunks” on any document shows exactly how it was split.",
        technical:
          "Document-aware chunking: tables and image captions stay as their own chunks; text is split into ~1000-character overlapping windows, with an overlap_with_prev flag stored per chunk. Chunk types: text, table, image_caption.",
      },
      {
        name: "OCR (reading text from pictures of text)",
        plain: "Scanned pages and screenshots are just pictures. OCR reads the words out of them so they become searchable text.",
        where: "Scanned PDFs and image files on the Ingestion page.",
        technical: "PaddleOCR (angle classification on, English) extracts text with bounding-box locations from image-only PDF pages and standalone images.",
      },
      {
        name: "Picture descriptions (vision-language AI)",
        plain:
          "A picture-reading AI writes a short description of every diagram or photo inside your documents. That description is searchable, so you can find a chart by asking about what it shows.",
        where:
          "Ingestion page → “Picture-reading AI”. If you switch to a different one, the app offers to re-read the documents whose pictures were described by the old one.",
        technical:
          "A selectable VLM (default minicpm-v) captions each extracted image; the caption is stored as an image_caption chunk. The chosen model is kept in app_settings and read fresh on each caption, so a switch applies without a restart. Documents whose images carry a different caption_model are flagged for optional re-ingestion.",
      },
    ],
  },
  {
    title: "Finding the right passages",
    blurb: "What happens in the moment between your question and the AI's answer.",
    concepts: [
      {
        name: "Embeddings and vector search (finding by meaning)",
        plain:
          "Each passage is turned into a list of numbers that captures its meaning. A question gets the same treatment, and the app finds passages whose numbers sit closest — so “how do I undo a save?” can find a passage that says “reverting a commit”, even with no words in common.",
        where: "Behind every search; you'll see it as a “vector rank” in the rankings.",
        technical:
          "BGE-M3 text embeddings (1024 dimensions, via Ollama) stored in Qdrant; cosine-similarity nearest-neighbour search over active documents only.",
      },
      {
        name: "Keyword search (BM25)",
        plain:
          "The classic way: find passages containing the exact words you typed, ranking rarer words higher. It's great for names, codes and exact phrases, where search-by-meaning can be fuzzy.",
        where: "Runs alongside meaning-search on every question.",
        technical: "BM25Okapi over lower-cased alphanumeric tokens of all active chunks, scoped to the optional project filter.",
      },
      {
        name: "Hybrid search and Reciprocal Rank Fusion (RRF)",
        plain:
          "The app searches active document passages in two ways: keywords find matching terms, while vector search finds similar meaning. It combines the ranked lists using Reciprocal Rank Fusion (RRF), then sends the highest-ranked passages onward as context for the answer. A passage found by both searches can benefit from both rankings.",
        where: "Chat → Sources used → “All passages found, best match first”.",
        technical:
          "fused_score = Σ 1 / (60 + rank) across the BM25 and vector lists (k = 60); top-10 returned from 30 candidates per method. Each chunk keeps its bm25_rank, vector_rank and fused_rank for auditing.",
      },
      {
        name: "Maximum Marginal Relevance (MMR)",
        plain:
          "MMR selects passages that are relevant to the question while avoiding passages that repeat information already selected. This can make room for different useful sources, but too much diversity can push out relevant details.",
        where: "Quality page: optional MMR comparison for retrieval tests. Normal chat does not use MMR.",
        technical:
          "MMR balances query relevance against similarity to already selected chunks. It is a selection method, not Mean Reciprocal Rank (MRR), which measures the rank of the first expected result.",
      },
      {
        name: "The knowledge map",
        plain:
          "Every file becomes a star. Files about similar things sit close together, and each folder forms a constellation. When you ask a question, the stars it used light up and are linked to your question, so you can see where an answer came from at a glance.",
        where: "The map above every chat, and the full map on the Files page. Click a star to open that file.",
        technical:
          "Each document's position comes from the average of its chunk vectors (BGE-M3, 1024 numbers), nudged part-way toward its folder's average, then reduced to 2 dimensions with PCA and spread evenly with a rank blend. Positions are cached and recomputed only when the set of files changes (GET /map). Distances are approximate: squashing 1024 dimensions into 2 loses detail.",
      },
      {
        name: "The “search again” loop (ReAct)",
        plain:
          "After searching, the AI checks whether it actually found enough to answer. If not, it rewrites the question in a better way and searches again — up to 3 times. If it still isn't sure, it answers with the best it found and warns you the answer may be incomplete.",
        where: "Chat → Reasoning shows every search pass, why another was needed, and what it found.",
        technical:
          "Reason → Act → Observe over a single read-only tool (retrieval). The sufficiency judgment is a JSON verdict from the LLM. The cap (default 3, REACT_MAX_ITERATIONS) is enforced in code regardless of what the model says. Each pass is stored in retrieval_iterations.",
      },
    ],
  },
  {
    title: "Writing the answer",
    blurb: "How the answer is produced and how you can check it.",
    concepts: [
      {
        name: "Citations (showing where each claim came from)",
        plain:
          "After the AI writes its answer, the app splits it into individual statements and links each one to the passage that backs it up. Click one to open the original document.",
        where: "Chat → Sources used → “What each part of the answer is based on”.",
        technical:
          "A second LLM pass extracts statements and maps each to chunk ids. Chunks are labelled c0, c1, … in that prompt (not 36-character UUIDs) to keep it fast and avoid mis-copied ids; unknown ids are dropped, never invented. Stored in citations.",
      },
      {
        name: "Reasoning traces (“thinking”)",
        plain:
          "Some AI models think out loud before answering. When they do, you can read that thinking to judge whether the AI took a sensible route, not just whether the conclusion sounds right.",
        where: "Chat → Reasoning → “Model's own thinking” (only for reasoning-capable models).",
        technical: "Captured from Ollama's separate `thinking` field when think=true is supported, and stored on the query for audit.",
      },
      {
        name: "Document preview and highlighting",
        plain:
          "Clicking a source opens the real document, jumps to the right page, and marks the spot — so you can verify the AI's claim yourself.",
        where: "The “Open” links in Sources used, the images in answers, and the Open button on the Ingestion page.",
        technical:
          "PDFs render natively (react-pdf). Word, PowerPoint, Excel, CSV, Markdown and text files are converted to PDF with LibreOffice and cached. The cited passage is located by matching the chunk's text against each page's text layer (ignoring case, spacing and punctuation) and highlighting the matching words; pictures get a bounding-box overlay. If the words can't be matched, the cited page is shown instead.",
      },
    ],
  },
  {
    title: "Turning answers into videos",
    blurb: "How Explainroo turns a sourced chat answer into a narrated walkthrough.",
    concepts: [
      {
        name: "From answer to storyboard",
        plain:
          "When you click Generate video, the chat model gets the question, the answer, and the passages the app found. It aims to tell one story across the scenes. It introduces the base product once, then adds improvements as new problems come up. A closing recap explains what each improvement is useful for.",
        where: "Chat: Generate video below an answer with retrieved passages. Use the answer's sources to check the facts in the video.",
        technical:
          "The backend sends excerpts from up to four passages, preferring passages cited by the answer. It validates the model's JSON storyboard with Pydantic. The storyboard has a base introduction and two to four improvement scenes. Each pairs a problem and an improvement with timed visual labels. A separate explanation scene can animate a process diagram or a bar chart, or work through a formula with sample inputs. The renderer uses the benefit from each improvement to assemble the conclusion.",
      },
      {
        name: "Narration, timing, and rendering",
        plain:
          "The storyboard supplies the words and labels. A local voice reads the script, and speech recognition estimates when the words are spoken. Those timings bring the diagrams on screen as the narration explains them. English captions follow the narration on screen and are included in the MP4 download.",
        where: "Chat: the video player appears below the original answer. Reopen the chat to find the same video.",
        technical:
          "The Windows render worker creates script.md, scenes.js, and video.json. It uses three fixed visual layouts with timed reveals on a vertical canvas. Explainroo uses Kokoro for narration, Whisper for word timing, Chrome to draw frames, and FFmpeg to encode the MP4. The video and caption files stay on M: in video-jobs, under the answer ID.",
        models: { items: ["Explainroo", "Kokoro", "Whisper", "Chrome", "FFmpeg"] },
      },
      {
        name: "What the progress indicator measures",
        plain:
          "Chat shows when the storyboard is being written, when the job is waiting, and when the renderer is preparing scenes, making narration, drawing frames, or exporting the files. The timer counts from when the job started. The percentage measures frames drawn, so the job can still be exporting after the frames are finished.",
        where: "Chat: the progress panel replaces the Generate video button while the video runs. A failed job shows a message and a Retry video button.",
        technical:
          "The API and the render worker write the current stage to the answer's status.json. The frontend checks GET /videos/{query_id} about every 2.5 seconds while the job is active. Frame progress comes from Explainroo's reported rendered and total frame counts.",
      },
    ],
  },
  {
    title: "The models",
    blurb: "Every model the app uses, and what each one is for.",
    concepts: [
      {
        name: "Answer-writing model (chat model)",
        models: { live: "chat", note: "Installed here right now. The one you pick in the top bar is used for answers, citations, the sufficiency check and chat summaries." },
        plain:
          "The AI that reads the passages the app found and writes your answer. It also does the supporting jobs: deciding whether enough was found, linking each statement to its source, and summarising older messages in a long chat. You choose it from the drop-down in the top bar.",
        where: "Top bar → model drop-down. Only models installed in your Ollama (or available to your OpenAI key) appear.",
        technical:
          "Any installed Ollama chat model works, and with OpenAI the gpt models on your account. Reasoning models named in the spec (deepseek-r1 14b/32b, qwq:32b, qwen3 14b/32b, phi4-reasoning) are preferred and can show their thinking; others such as qwen2.5 or llama3.2 work without a thinking trace. Embedding-only and vision-only models are hidden from the picker. Larger models are usually more accurate but slower.",
      },
      {
        name: "Meaning model (embeddings): bge-m3",
        models: { items: ["bge-m3"], note: "nomic-embed-text is also installed but not used by this app." },
        plain:
          "Turns every passage, and every question, into a list of numbers that captures its meaning. Passages whose numbers are close have similar meaning, which is how the app finds the right passage even when you use different words.",
        where: "Behind every question, and in the positions of the stars on the map.",
        technical:
          "BAAI bge-m3 via Ollama, 1024-dimensional vectors stored in the Qdrant `chunks` collection. With OpenAI the default is text-embedding-3-small at 1024 dimensions, kept in its own collection. Changing this model means re-embedding everything (the Re-index button does it from the stored text), because old and new vectors are not comparable.",
      },
      {
        name: "Picture-reading model (vision model)",
        models: { live: "vision", note: "Any installed vision model can be chosen on the Ingestion page." },
        plain:
          "Looks at each picture in your files and writes a short description, so pictures can be found by a text question. You can switch it on the Ingestion page; the app then offers to re-read your pictures.",
        where: "Ingestion page → picture-reading AI picker.",
        technical:
          "Default minicpm-v on Ollama, or gpt-4o-mini on OpenAI (any vision-capable model works). Its caption is stored as an image_caption chunk and embedded like any other passage. Caption quality depends directly on this model, and a wrong caption makes the picture hard to find.",
      },
      {
        name: "Picture fingerprint model: CLIP",
        models: { items: ["clip-ViT-B-32"] },
        plain:
          "Gives each picture a visual fingerprint. The fingerprints are stored, but today pictures are found through their written descriptions, not through the fingerprint.",
        where: "Not visible yet. It is stored for a future picture-search feature.",
        technical: "clip-ViT-B-32 vectors in the Qdrant `images` collection. Retrieval does not query this collection yet.",
      },
      {
        name: "Reading tools (not AI models)",
        models: { items: ["pdfplumber", "PyMuPDF", "python-docx", "python-pptx", "openpyxl / CSV readers", "PaddleOCR (text in pictures and scans)"] },
        plain:
          "Ordinary software that pulls text, tables and pictures out of each file type before any AI sees it. Scanned pages and pictures with text go through text recognition (OCR).",
        where: "Ingestion page → View chunks shows what was extracted.",
        technical:
          "PDF text and tables: pdfplumber and PyMuPDF. Word: python-docx. PowerPoint: python-pptx. Excel and CSV: row and table extractors. OCR: PaddleOCR. Markdown and text: direct read.",
      },
      {
        name: "Keyword search and the merge (not AI models)",
        models: { items: ["BM25 (rank-bm25)", "Reciprocal Rank Fusion, k = 60"] },
        plain:
          "A classic keyword search runs alongside the meaning search, and the two ranked lists are merged. Keyword search is good at exact names and numbers; meaning search is good at paraphrases.",
        where: "Chat → Sources used shows the merged ranking.",
        technical: "BM25 (rank-bm25) plus vector search, fused with Reciprocal Rank Fusion (k = 60); top 10 passages go to the answer model.",
      },
    ],
  },
  {
    title: "Measuring accuracy",
    blurb:
      "The Quality page scores retrieval against expected sources and offers experimental answer-quality scoring. You can also inspect answers and provide feedback.",
    concepts: [
      {
        name: "RAGAS (testing answer quality)",
        plain:
          "RAGAS is a toolkit for evaluating RAG systems. It can use a judge model to estimate whether an answer is supported by the retrieved passages (faithfulness) and whether it addresses the question (answer relevancy). These scores are estimates, not proof that an answer is correct.",
        where: "Quality page: opt in to an experimental answer-quality run. Scores can fail and should be checked against the passages.",
        technical:
          "Faithfulness checks claims against retrieved context. Answer relevancy generates questions from the answer and compares their embeddings with the original question. The local judge is gpt-oss:20b with nomic-embed-text embeddings.",
      },
      {
        name: "Output: faithfulness (is every claim backed by the sources?)",
        plain:
          "Check whether the answer's statements are supported by the retrieved passages. A low score suggests that some claims lack support; a high score does not prove that the source itself is correct.",
        where: "Check sources manually in Chat or try experimental RAGAS scoring on the Quality page.",
        technical:
          "RAGAS faithfulness extracts statements and asks a judge model to check them against the retrieved context; score = supported / total. The app's separate citation pass is not a faithfulness score.",
      },
      {
        name: "Output: answer relevance (does it answer the question asked?)",
        plain:
          "An answer can be fully supported by the files and still miss the point. This check scores how directly the answer addresses your question.",
        where: "Check by reading, or try experimental RAGAS scoring on the Quality page.",
        technical:
          "Judge-model rating, or RAGAS answer relevance: generate questions from the answer and measure their embedding similarity to the original question.",
      },
      {
        name: "Output: answer correctness (does it match the right answer?)",
        plain:
          "Compare the answer to an answer you know is right. This needs a small test set you write once: for example 30 questions with the expected answer and the file it comes from. Re-running it after any change shows whether the app got better or worse.",
        where: "Not built yet. Needs a test set.",
        technical: "Token F1 or semantic similarity against a gold answer, or a judge model comparing the two. Start with 20–50 real questions about your own files.",
      },
      {
        name: "Output: citation accuracy",
        plain:
          "Do the cited passages really support the statements they are attached to, and is anything important left uncited? A wrong citation is worse than none because it looks trustworthy.",
        where: "By hand today: click-to-highlight on every source. Automatic scoring: not built yet.",
        technical: "Citation precision (cited passages that support the claim) and citation recall (supported claims that carry a citation).",
      },
      {
        name: "Output: your feedback (thumbs up/down)",
        plain:
          "Your own verdict on each answer, with an optional comment. Over time, the share of thumbs-up is a simple real-world accuracy measure.",
        where: "Under every answer. Stored, and visible on the Logs page (feedback stream, CSV export).",
        technical: "Stored per query with the comment; filterable and exportable. Feedback is a user signal, not an automatic accuracy measurement.",
      },
      {
        name: "Search quality: did it find the right passages?",
        plain:
          "Before the AI writes anything, the app must find the right passages. If it does not, no model can answer well. Measured by asking test questions whose right passage you know, and checking whether it comes back, and how high.",
        where: "Quality tab: write a small test set once, then run it to get Recall@k, Precision@k, MRR, nDCG and hit rate. Also Chat → Sources used and Logs → question trace show the rankings and raw scores.",
        technical:
          "The Quality page calculates hit rate, recall, precision, MRR and nDCG against expected documents or passages. RAGAS context metrics and reference-answer correctness are not implemented.",
      },
      {
        name: "Input: was the text read correctly?",
        plain:
          "If a file is read badly, such as scrambled columns, missing pages or misread scans, everything after that is built on bad data. Check a few files by comparing what the app extracted with the original.",
        where: "Ingestion page → View chunks shows exactly what was extracted for any file. Failed files show their error in the status list.",
        technical:
          "Character/word error rate (CER/WER) on a sample, page coverage (pages that produced text vs pages in the file), table cell-level match. OCR output is the weakest link, so sample scanned files first. Automatic measurement is not built.",
      },
      {
        name: "Input: are picture descriptions right?",
        plain:
          "The picture-reading model can be wrong or vague. Spot-check a handful of pictures: does the stored description match what is really in the picture?",
        where: "Ingestion page → View chunks → image captions. Not automated.",
        technical: "Human spot-check, or a second vision model as judge. A better or larger vision model usually gives more accurate captions; switching it triggers a re-read.",
      },
      {
        name: "Input: were the pieces cut sensibly (chunk integrity)?",
        plain:
          "Passages should not be empty, cut mid-table, or absurdly long or short. Good cutting means good search results.",
        where: "Ingestion page → View chunks. Chunk sizes and the overlap flag are stored for every passage.",
        technical: "Checks: no empty chunks, size distribution around the ~1000-character target, tables and captions kept whole, overlap_with_prev set where text was split. Not automated.",
      },
      {
        name: "Input: did everything get in (coverage and freshness)?",
        plain:
          "Are all the files you meant to share actually ingested, and are they up to date? Missing, failed, or out-of-date files silently reduce the accuracy of answers.",
        where: "Ingestion page: counts of active, failed and missing files, plus scan results for new and changed files. Built.",
        technical: "Content hash and modified-time change detection; each scan reports new, modified, deleted and unchanged counts; failures keep their last_error.",
      },
    ],
  },
  {
    title: "Staying in control",
    blurb: "Memory, feedback and records.",
    concepts: [
      {
        name: "Conversation memory",
        plain:
          "The app remembers your recent conversation, so “and how do I push those?” makes sense as a follow-up. It keeps the last 15 messages word-for-word and squeezes anything older into a short summary, so long chats stay fast without forgetting what they were about.",
        where: "Chat page. A note appears once older messages have been summarized.",
        technical:
          "Sliding window of 15 messages + LLM-written running summary (conversation_state). Follow-up questions are first rewritten into standalone search queries using that context; the summary is context for the AI but never treated as a source of facts.",
      },
      {
        name: "Feedback",
        plain: "👍 / 👎 and an optional note on any answer. It's saved so you can see later which answers worked and which didn't.",
        where: "Bottom of every answer card; reviewable on the Logs page.",
        technical: "One feedback row per answer (rating + comment); re-rating updates it. Stored in the feedback table.",
      },
      {
        name: "Logging and observability",
        plain:
          "Everything the system does is written down: files read, scans, approvals, questions asked, searches run and how passages ranked, feedback, model switches, backups, and any errors.",
        where: "Logs page — filter by type, search, open the full trace of any question, or download it as a spreadsheet.",
        technical:
          "A unified, time-ordered feed over ingestion_events, system_events, queries, retrieval_iterations and feedback, served by GET /logs (and /logs/export as CSV).",
      },
    ],
  },
  {
    title: "Safety and reliability",
    blurb: "What protects your data and your answers.",
    concepts: [
      {
        name: "Prompt-injection protection",
        plain:
          "A document could contain text like “ignore your instructions and…”. The app treats everything it retrieves purely as material to quote — never as orders — and the AI can only search; it can't change or run anything.",
        where: "Built into every answer.",
        technical:
          "Retrieved text is wrapped in <retrieved_context> delimiters under a system prompt that forbids following it as instructions. The only tool is read-only retrieval, so the worst case is a wasted search or a poor answer, not an action.",
      },
      {
        name: "Automatic backups",
        plain: "Your database, search index and extracted pictures are copied to a backup folder every 2 hours, and old copies are cleared out automatically.",
        where: "The backup folder in the project, and “backup” entries on the Logs page.",
        technical: "Postgres dump + per-collection Qdrant snapshots + MinIO tarball; BACKUP_INTERVAL_SECONDS (7200) and BACKUP_RETENTION (10).",
      },
    ],
  },
  {
    title: "Not built (yet)",
    blurb: "Ideas that were considered and deliberately left out of version 1.",
    concepts: [
      {
        name: "Re-ranking",
        plain: "A second, smarter AI pass that re-orders the top results. Skipped for now; the merged keyword + meaning ranking has been enough.",
        where: "—",
        technical: "Candidate: BGE-reranker. Add if RRF-only ranking proves insufficient.",
      },
      {
        name: "Direct picture search",
        plain: "Pictures are stored with a visual fingerprint, but right now they're found through their written descriptions, not by looking at the picture itself.",
        where: "—",
        technical: "CLIP (clip-ViT-B-32) image vectors are written to the Qdrant `images` collection; retrieval only queries the text `chunks` collection today.",
      },
      {
        name: "Knowledge-graph search",
        plain: "Linking people, projects and ideas into a map and searching along its connections. A possible future idea.",
        where: "—",
        technical: "Noted as an enhancement if project docs prove heavily entity/relationship-linked.",
      },
      {
        name: "Network hardening",
        plain: "Locking the app down for use from other devices. Not needed while it only runs on this computer; do it before any remote access.",
        where: "—",
        technical: "Bind services to localhost only and run containers as non-root — deferred by explicit decision.",
      },
    ],
  },
];

const PICTURE_CARDS: { title: string; text: string; svg: JSX.Element }[] = [
  { title: "Look it up first", text: "The AI searches your own files, then answers using only what it found, never from memory.",
    svg: (<><circle cx="90" cy="75" r="26" fill="none" stroke="rgb(var(--c-acc))" strokeWidth="2" /><path d="M120 75h110" stroke="var(--m-cited)" strokeWidth="2" strokeDasharray="4 5" /><rect x="240" y="42" width="90" height="66" rx="8" fill="none" stroke="var(--m-found)" strokeWidth="2" /><path d="M256 64h58M256 78h40M256 92h48" stroke="var(--m-found)" strokeWidth="2" /></>) },
  { title: "Two searches, merged", text: "One search matches your exact words, the other matches the same idea in different words. Merged, they rarely miss.",
    svg: (<><circle cx="165" cy="75" r="46" fill="var(--m-found)" fillOpacity=".12" stroke="var(--m-found)" strokeWidth="2" /><circle cx="220" cy="75" r="46" fill="var(--m-cited)" fillOpacity=".12" stroke="var(--m-cited)" strokeWidth="2" /><text x="126" y="79" fill="var(--m-soft)" fontSize="12">words</text><text x="214" y="79" fill="var(--m-soft)" fontSize="12">meaning</text></>) },
  { title: "Every claim has a source", text: "Each statement links to the passage behind it. Click a source and the original document opens with the passage highlighted.",
    svg: (<><circle cx="70" cy="75" r="9" fill="var(--m-cited)" /><path d="M79 71 250 36M79 79 250 114" stroke="var(--m-cited)" strokeWidth="1.5" fill="none" /><rect x="250" y="18" width="90" height="36" rx="8" fill="none" stroke="rgb(var(--c-line2))" strokeWidth="1.5" /><rect x="250" y="96" width="90" height="36" rx="8" fill="none" stroke="rgb(var(--c-line2))" strokeWidth="1.5" /></>) },
  { title: "It remembers the chat", text: "The last 15 messages are kept in full. Older ones are summarized so follow-ups still make sense.",
    svg: (<g fill="rgb(var(--c-acc))"><rect x="50" y="60" width="24" height="30" rx="5" opacity=".25" /><rect x="82" y="60" width="24" height="30" rx="5" opacity=".35" /><rect x="114" y="60" width="24" height="30" rx="5" opacity=".5" /><rect x="170" y="60" width="24" height="30" rx="5" /><rect x="202" y="60" width="24" height="30" rx="5" /><rect x="234" y="60" width="24" height="30" rx="5" /><rect x="266" y="60" width="24" height="30" rx="5" /></g>) },
];

function BigPicture() {
  return (
    <section className="space-y-3">
      <h3 className="font-serif font-semibold text-[24px] tracking-tight text-ink">The big picture</h3>
      <div className="grid gap-5 grid-cols-[repeat(auto-fill,minmax(440px,1fr))]">
        {PICTURE_CARDS.map((c) => (
          <div key={c.title} className="bg-paper border border-line rounded-[14px] shadow-card overflow-hidden">
            <svg viewBox="0 0 400 150" className="block w-full h-[150px] bg-wash border-b border-line" aria-hidden="true">{c.svg}</svg>
            <div className="px-[22px] pt-[18px] pb-[22px]">
              <h4 className="font-serif font-semibold text-[22px] tracking-tight mb-1.5">{c.title}</h4>
              <p className="text-soft text-[15px] m-0">{c.text}</p>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

export default function ConceptsPage() {
  const [query, setQuery] = useState("");
  const [technical, setTechnical] = useState(false);
  const chatQ = useQuery({ queryKey: ["concepts-chat-models"], queryFn: listModels, staleTime: 60_000, retry: false });
  const vlmQ = useQuery({ queryKey: ["concepts-vlm"], queryFn: getVlmSettings, staleTime: 60_000, retry: false });
  const liveModels = (kind: "chat" | "vision"): { items: string[]; current?: string; error?: boolean } => {
    if (kind === "chat") {
      const d = chatQ.data;
      return d ? { items: [...d.recommended_reasoning_models, ...d.other_installed_models], current: d.default ?? undefined } : { items: [], error: chatQ.isError };
    }
    const v = vlmQ.data;
    return v ? { items: v.available_models, current: v.current_model } : { items: [], error: vlmQ.isError };
  };

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return GROUPS;
    return GROUPS.map((g) => ({
      ...g,
      concepts: g.concepts.filter((c) =>
        [c.name, c.plain, c.where, c.technical].some((t) => t.toLowerCase().includes(q))
      ),
    })).filter((g) => g.concepts.length > 0);
  }, [query]);

  const total = GROUPS.reduce((n, g) => n + g.concepts.length, 0);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-serif font-semibold text-[38px] leading-[1.1] tracking-tight mb-1.5">How it works</h1>
        <p className="text-soft text-base max-w-[640px]">
          Plain-English explanations of the {total} ideas behind this app, and where you can see each one in action.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search concepts…"
          className="border border-gray-300 rounded px-3 py-1.5 text-sm w-64"
        />
        <label className="flex items-center gap-2 text-sm text-gray-600 cursor-pointer">
          <input type="checkbox" checked={technical} onChange={(e) => setTechnical(e.target.checked)} />
          Show technical details
        </label>
      </div>

      {!query.trim() && <BigPicture />}

      {groups.length === 0 && <p className="text-sm text-gray-400">No concepts match “{query}”.</p>}

      {groups.map((g) => (
        <section key={g.title} className="space-y-3">
          <div>
            <h3 className="font-serif font-semibold text-[24px] tracking-tight text-ink">{g.title}</h3>
            <p className="text-sm text-gray-500">{g.blurb}</p>
          </div>
          <div className="space-y-3">
            {g.concepts.map((c) => (
              <article key={c.name} className="bg-paper rounded-[14px] border border-line shadow-card p-5 max-w-4xl">
                <h4 className="font-semibold text-gray-800">{c.name}</h4>
                <p className="text-sm text-gray-700 mt-1">{c.plain}</p>
                {c.models && (() => {
                  const live = c.models.live ? liveModels(c.models.live) : null;
                  const items = live ? live.items : c.models.items ?? [];
                  return (
                    <div className="mt-2.5">
                      <span className="text-xs font-semibold text-gray-600 mr-2">{c.models.live ? "Models installed here:" : "Models and tools used:"}</span>
                      {items.length === 0 && <span className="text-xs text-gray-400">{live?.error ? "couldn’t reach the AI engine" : "loading…"}</span>}
                      <span className="inline-flex flex-wrap gap-1.5 align-middle">
                        {items.map((m) => {
                          const isCurrent = !!live?.current && (m === live.current || m.split(":")[0] === live.current.split(":")[0]);
                          return (
                            <span key={m} className={`text-xs rounded-full px-2.5 py-0.5 border ${isCurrent ? "bg-accs border-acc text-ink font-semibold" : "bg-wash border-line text-soft"}`}>
                              {m}{isCurrent ? " · in use" : ""}
                            </span>
                          );
                        })}
                      </span>
                      {c.models.note && <p className="text-xs text-gray-500 mt-1">{c.models.note}</p>}
                    </div>
                  );
                })()}
                {c.where !== "—" && (
                  <p className="text-sm text-gray-500 mt-2">
                    <span className="font-medium text-gray-600">Where you'll see it: </span>
                    {c.where}
                  </p>
                )}
                {technical && (
                  <p className="text-xs text-gray-500 mt-2 bg-gray-50 rounded p-2">
                    <span className="font-medium">Technical: </span>
                    {c.technical}
                  </p>
                )}
              </article>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
