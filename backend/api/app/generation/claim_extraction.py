import json

from .llm_client import chat
from .prompting import build_claim_extraction_messages, short_chunk_id


def _parse_citations_json(raw: str) -> list[dict]:
    text = raw.strip()
    start = text.find("{")
    end = text.rfind("}")
    if start != -1 and end != -1 and end > start:
        text = text[start : end + 1]
    try:
        parsed = json.loads(text)
    except (json.JSONDecodeError, ValueError):
        return []
    return parsed.get("citations", [])


def extract_citations(model: str, answer_text: str, chunks: list[dict]) -> list[dict]:
    """Per-statement claim extraction + citation mapping.

    Returns [{"statement": str, "chunk_ids": [str]}], generated from the
    final ReAct iteration's context. Silently returns [] if the model's
    response can't be parsed, rather than fabricating citations.
    """
    if not chunks:
        return []
    result = chat(model, build_claim_extraction_messages(answer_text, chunks), think=False, max_tokens=900, json_mode=True)
    citations = _parse_citations_json(result["content"])

    # Map the short ids the model saw ("c0", "c1", ...) back to real chunk ids.
    real_id_of = {short_chunk_id(i): c["chunk_id"] for i, c in enumerate(chunks)}
    cleaned = []
    for c in citations:
        statement = c.get("statement")
        if not statement:
            continue
        chunk_ids = []
        for cid in c.get("chunk_ids", []):
            real = real_id_of.get(str(cid).strip())
            if real and real not in chunk_ids:
                chunk_ids.append(real)
        cleaned.append({"statement": statement, "chunk_ids": chunk_ids})
    return cleaned
