from ..db import get_connection
from .bm25 import bm25_search
from .rrf_fusion import rrf_fusion
from .vector_search import vector_search

DEFAULT_TOP_K = 10
CANDIDATE_K = 30


def _hydrate_chunks(fused: list[dict]) -> list[dict]:
    """Attaches chunk_text/document_id/etc. to fused rank results, preserving fused order."""
    if not fused:
        return []

    chunk_ids = [r["chunk_id"] for r in fused]
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, document_id, chunk_text, chunk_type, page_or_slide_number
                FROM chunks
                WHERE id = ANY(%s)
                """,
                (chunk_ids,),
            )
            rows_by_id = {str(row["id"]): row for row in cur.fetchall()}

    hydrated = []
    for r in fused:
        row = rows_by_id.get(r["chunk_id"])
        if row is None:
            continue
        hydrated.append(
            {
                "chunk_id": r["chunk_id"],
                "document_id": str(row["document_id"]),
                "chunk_text": row["chunk_text"],
                "chunk_type": row["chunk_type"],
                "page_or_slide_number": row["page_or_slide_number"],
                "bm25_rank": r["bm25_rank"],
                "vector_rank": r["vector_rank"],
                "fused_rank": r["fused_rank"],
                "fused_score": r["fused_score"],
                "bm25_score": r.get("bm25_score"),
                "vector_score": r.get("vector_score"),
            }
        )
    return hydrated


def retrieve(query: str, project_scope: str | None = None, top_k: int = DEFAULT_TOP_K) -> list[dict]:
    """Callable retrieval step: query in, ranked+fused chunks out.

    Runs BM25 and Qdrant vector search (each scoped to `active` documents,
    and optionally to `project_scope`), fuses their rankings with RRF, and
    hydrates the result with chunk text/metadata. Stateless and safe to call
    repeatedly with different queries (e.g. across ReAct loop iterations).
    """
    bm25_results = bm25_search(query, project_scope, CANDIDATE_K)
    vector_results = vector_search(query, project_scope, CANDIDATE_K)
    fused = rrf_fusion(bm25_results, vector_results, top_k)
    return _hydrate_chunks(fused)
