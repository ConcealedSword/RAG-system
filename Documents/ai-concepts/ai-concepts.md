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

## Faithfulness / groundedness evaluation — introduced Milestone 8/9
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
