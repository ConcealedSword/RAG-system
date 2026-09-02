import re

from rank_bm25 import BM25Okapi

from ..db import get_connection
from .scope import active_document_ids

_TOKEN_RE = re.compile(r"[a-z0-9]+")


def _tokenize(text: str) -> list[str]:
    return _TOKEN_RE.findall(text.lower())


def _fetch_chunks(doc_ids: list[str]) -> list[dict]:
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT id, chunk_text FROM chunks WHERE document_id = ANY(%s)",
                (doc_ids,),
            )
            return cur.fetchall()


def bm25_search(query: str, project_scope: str | None, top_k: int) -> list[tuple[str, float]]:
    """Returns [(chunk_id, score), ...] ranked best-first, over active (+scoped) chunks."""
    doc_ids = active_document_ids(project_scope)
    if not doc_ids:
        return []

    rows = _fetch_chunks(doc_ids)
    if not rows:
        return []

    corpus_ids = [str(r["id"]) for r in rows]
    corpus_tokens = [_tokenize(r["chunk_text"]) for r in rows]

    bm25 = BM25Okapi(corpus_tokens)
    scores = bm25.get_scores(_tokenize(query))

    ranked = sorted(zip(corpus_ids, scores), key=lambda pair: pair[1], reverse=True)
    return [(chunk_id, score) for chunk_id, score in ranked[:top_k] if score > 0]
