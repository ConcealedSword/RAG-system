# AI Concepts Used

Explains the AI/ML concepts underpinning this project, for reference —
expanded as each milestone introduces new ones.

## Retrieval-Augmented Generation (RAG)
Instead of relying on an LLM's parametric (trained-in) knowledge, the
system retrieves relevant text/table/image chunks from the user's own
documents at query time and feeds them to the LLM as context, so answers
are grounded in and traceable to real source material rather than the
model's memory (which may be wrong, outdated, or simply not contain the
user's private notes at all).

## Hybrid retrieval (BM25 + dense vectors) — introduced Milestone 4
- **BM25** (lexical): a term-frequency/inverse-document-frequency ranking
  algorithm — strong for exact keyword/ID/phrase matches, weak for
  paraphrases.
- **Dense vector search (BGE-M3 embeddings)**: represents text as a
  high-dimensional vector; retrieval finds chunks whose vectors are
  closest to the query's vector (cosine/dot similarity) — strong for
  paraphrased/semantic matches, weaker for exact rare tokens.
- **Reciprocal Rank Fusion (RRF)**: merges the two independently-ranked
  result lists by summing `1 / (k + rank)` for each item across both
  lists, so an item ranked highly by either method scores well overall,
  without needing to calibrate the two systems' raw scores against each
  other.

## Embeddings
- **BGE-M3** (text): dense embedding model used for both chunk indexing
  and query-time semantic search.
- **CLIP** (image): embeds images into the same kind of vector space,
  enabling image-to-text and image-to-image similarity search independent
  of any caption.

## OCR (PaddleOCR) — introduced Milestone 3
Extracts text from scanned/image-only PDF pages and standalone images,
with bounding-box location, so scanned content becomes searchable text
rather than an opaque image.

## Vision-language captioning (VLM) — introduced Milestone 3
A user-selectable VLM (Qwen2-VL-7B or MiniCPM-V) generates a text caption
for extracted images/diagrams, making their content searchable via normal
text retrieval alongside the CLIP-based visual search.

## Reasoning trace ("thinking")
Reasoning-capable LLMs (e.g. DeepSeek-R1-Distill, QwQ) can emit an
intermediate chain-of-thought before the final answer; the system
captures and displays this separately from the answer so the user can
audit the model's reasoning process, not just its conclusion.

## Faithfulness / groundedness evaluation — specified, NOT built in v1 (see Milestone 9 review)
An evaluation metric (RAGAS-style) that checks whether the generated
answer is actually supported by the retrieved chunks it cites, rather than
drifting into unsupported claims — doubles as a safety net against
prompt-injection-influenced answers, since an injected instruction that
successfully hijacked the model's behavior would likely produce an answer
that no longer matches the cited sources.

## Prompt injection (security concept, not a modeling technique)
Untrusted text retrieved from documents could contain text crafted to look
like instructions to the LLM. Mitigated here via structural delimiting
(retrieved content wrapped in explicit tags, distinct from system/user
instructions) and an explicit system-prompt instruction to treat retrieved
content as reference data only, combined with the assistant having no
write/execute capability that such content could trigger.

## ReAct-style iterative retrieval — introduced Milestone 5
"Reason -> Act -> Observe". After each retrieval pass the LLM judges whether
the context is sufficient (a JSON verdict); if not, it proposes a better
query and the system retrieves again. The model's only tool is read-only
retrieval, and the iteration cap (default 3) is enforced in code, so a
confused model cannot loop forever. After the cap the answer is returned
with a "possibly incomplete" flag instead of failing.

## Per-statement citation (claim extraction) — introduced Milestone 5, tuned Milestone 7
A second LLM pass splits the answer into individual statements and maps
each to the supporting chunk(s). Chunks are labelled `c0, c1, ...` in that
prompt rather than with 36-character UUIDs: far fewer output tokens (this
step took ~150 s with UUIDs on the local model) and no mis-copied ids. Ids
the model returns that don't exist are dropped; citations are never invented.

## Conversation memory: sliding window + summarization — introduced Milestone 7
The last 15 messages are kept verbatim; older ones are folded by the LLM
into a ~200-word running summary stored beside them. The window is trimmed
so it always starts on a user message. The summary is given to the answer
model as conversational context only (explicitly *not* a source of facts;
answers still come only from retrieved passages).

## Follow-up question rewriting (query condensation) — introduced Milestone 7
Retrieval has no memory, so "and how do I push those?" would search badly.
Before retrieval the LLM rewrites a follow-up into a standalone query using
the summary + recent turns ("How do I push changes to GitHub using Git
commands?"). First turns skip this; if the rewrite fails or rambles, the raw
question is used.

## Runtime model switching and re-ingestion — introduced Milestone 7
The image-captioning (VLM) model is stored in an `app_settings` table and
read on every caption call, so switching it needs no restart. Captions
already written keep the old model's name in `images.caption_model`, which
is how the app knows which documents would change if re-read.

## Observability — introduced Milestone 8
Every question stores its model, latency, rewritten query, per-pass
retrieval rankings (BM25 rank, vector rank, fused rank), reasoning trace,
citations and feedback; ingestion and system events sit alongside. A
unified feed (`GET /logs`) joins them so any answer can be audited end to
end.

## The knowledge map: dimensionality reduction (PCA) — introduced with Design B
Each document is summarised as the average of its chunk embeddings (1024 numbers). To draw it, those vectors are
reduced to two coordinates with **PCA** (principal component analysis: keep the two directions along which the
documents differ most). Documents with similar content end up close together. Two practical adjustments keep the map
readable: documents are nudged toward their folder's average (so folders form constellations), and each axis is
blended with rank order (so a few outliers don't squash everything else). The result is a picture of similarity, not
a precise measurement.

## Exact-passage highlighting by text matching — introduced with Design B
A cited passage is stored as plain text. The viewer asks the PDF engine for each page's text, normalises both sides
(lower-case, letters and digits only), finds where the passage starts, and highlights the text items it spans. Because
it matches text rather than coordinates, it works for any file converted to PDF and needs no re-reading of your
documents.

