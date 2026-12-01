RRF_K = 60


def rrf_fusion(
    bm25_results: list[tuple[str, float]],
    vector_results: list[tuple[str, float]],
    top_k: int,
) -> list[dict]:
    """Reciprocal Rank Fusion of two ranked (chunk_id, score) lists.

    Returns chunks ranked best-first as:
    {chunk_id, bm25_rank, vector_rank, bm25_score, vector_score, fused_score, fused_rank}
    bm25_rank/vector_rank are 1-based, or None if absent from that list.
    """
    bm25_rank_of = {chunk_id: i + 1 for i, (chunk_id, _) in enumerate(bm25_results)}
    bm25_score_of = dict(bm25_results)
    vector_score_of = dict(vector_results)
    vector_rank_of = {chunk_id: i + 1 for i, (chunk_id, _) in enumerate(vector_results)}

    all_ids = set(bm25_rank_of) | set(vector_rank_of)

    fused = []
    for chunk_id in all_ids:
        bm25_rank = bm25_rank_of.get(chunk_id)
        vector_rank = vector_rank_of.get(chunk_id)
        score = 0.0
        if bm25_rank is not None:
            score += 1.0 / (RRF_K + bm25_rank)
        if vector_rank is not None:
            score += 1.0 / (RRF_K + vector_rank)
        fused.append(
            {
                "chunk_id": chunk_id,
                "bm25_rank": bm25_rank,
                "vector_rank": vector_rank,
                "bm25_score": bm25_score_of.get(chunk_id),
                "vector_score": vector_score_of.get(chunk_id),
                "fused_score": score,
            }
        )

    fused.sort(key=lambda r: r["fused_score"], reverse=True)
    for i, r in enumerate(fused[:top_k]):
        r["fused_rank"] = i + 1

    return fused[:top_k]
