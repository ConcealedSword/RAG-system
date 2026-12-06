"""Optional maximal marginal relevance selection for ranked retrieval candidates."""
import math


def _cosine(left: list[float], right: list[float]) -> float:
    if len(left) != len(right):
        raise ValueError("Embedding dimensions do not match")
    a = math.sqrt(sum(x * x for x in left))
    b = math.sqrt(sum(x * x for x in right))
    if not a or not b:
        raise ValueError("Cannot compare a zero-length embedding")
    return sum(x * y for x, y in zip(left, right)) / (a * b)


def select_mmr(candidates: list[dict], vectors: list[list[float]], k: int, diversity: float = 0.3) -> list[dict]:
    """Rerank RRF candidates using normalized relevance and cosine redundancy.

    The original RRF rank and scores remain unchanged for traceability.
    """
    if len(candidates) != len(vectors):
        raise ValueError("Each candidate needs an embedding")
    if not 0 <= diversity <= 1 or k < 0:
        raise ValueError("Invalid MMR parameters")
    if not candidates or not k:
        return []
    maximum = max(item["fused_score"] for item in candidates)
    if maximum <= 0:
        raise ValueError("Candidates must have positive relevance scores")
    remaining = list(range(len(candidates)))
    selected: list[int] = []
    while remaining and len(selected) < k:
        def score(index: int) -> float:
            relevance = candidates[index]["fused_score"] / maximum
            redundancy = max((_cosine(vectors[index], vectors[other]) for other in selected), default=0.0)
            return (1 - diversity) * relevance - diversity * redundancy
        best = max(remaining, key=score)
        remaining.remove(best)
        selected.append(best)
    return [candidates[index] for index in selected]
