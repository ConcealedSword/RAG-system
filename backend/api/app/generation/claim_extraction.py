import json

from .llm_client import chat
from .prompting import build_claim_extraction_messages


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
    result = chat(model, build_claim_extraction_messages(answer_text, chunks), think=False)
    citations = _parse_citations_json(result["content"])

    valid_chunk_ids = {c["chunk_id"] for c in chunks}
    cleaned = []
    for c in citations:
        statement = c.get("statement")
        if not statement:
            continue
        chunk_ids = [cid for cid in c.get("chunk_ids", []) if cid in valid_chunk_ids]
        cleaned.append({"statement": statement, "chunk_ids": chunk_ids})
    return cleaned
