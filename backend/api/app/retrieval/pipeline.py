from ..db import get_connection
from .bm25 import bm25_search
from .rrf_fusion import rrf_fusion
from .vector_search import vector_search
from .mmr import select_mmr
from ..ai_provider import chunks_collection
from ..qdrant_store import get_client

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


def retrieve(query: str, project_scope: str | None = None, top_k: int = DEFAULT_TOP_K, use_mmr: bool = False) -> list[dict]:
    """Callable retrieval step: query in, ranked+fused chunks out.

    Runs BM25 and Qdrant vector search (each scoped to `active` documents,
    and optionally to `project_scope`), fuses their rankings with RRF, and
    hydrates the result with chunk text/metadata. Stateless and safe to call
    repeatedly with different queries (e.g. across ReAct loop iterations).
    """
    bm25_results = bm25_search(query, project_scope, CANDIDATE_K)
    vector_results = vector_search(query, project_scope, CANDIDATE_K)
    fused = rrf_fusion(bm25_results, vector_results, max(top_k, CANDIDATE_K) if use_mmr else top_k)
    chunks = _hydrate_chunks(fused)
    if use_mmr and chunks:
        points = get_client().retrieve(collection_name=chunks_collection(), ids=[c["chunk_id"] for c in chunks], with_vectors=True, with_payload=False)
        vectors = {str(point.id): point.vector for point in points}
        if any(not isinstance(vectors.get(c["chunk_id"]), list) for c in chunks):
            raise RuntimeError("MMR requires an indexed embedding for every candidate.")
        return select_mmr(chunks, [vectors[c["chunk_id"]] for c in chunks], top_k)
    return chunks
