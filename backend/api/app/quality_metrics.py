"""Retrieval-quality statistics against a known-right-answer test set.

Everything works on one ranked list of "items" (distinct documents, or passages, depending on the
question's match level). An item is relevant if it is in the expected set.
"""
import math


def rank_items(retrieved: list[dict], level: str) -> list[str]:
    """The ranked list to judge: passages as retrieved, or distinct documents in first-seen order."""
    if level == "passage":
        return [c["chunk_id"] for c in retrieved]
    seen: set[str] = set()
    out: list[str] = []
    for c in retrieved:
        d = c["document_id"]
        if d not in seen:
            seen.add(d)
            out.append(d)
    return out


def score_question(ranked: list[str], expected: set[str], k: int, any_expected: bool = False) -> dict:
    """Recall@k, Precision@k, MRR, nDCG@k and hit for one question (binary relevance)."""
    top = ranked[:k]
    rel = [1 if item in expected else 0 for item in top]
    found = sum(rel)
    first = next((i + 1 for i, r in enumerate(rel) if r), None)
    dcg = sum(r / math.log2(i + 2) for i, r in enumerate(rel))
    ideal = sum(1 / math.log2(i + 2) for i in range(min(len(expected), k)))
    if any_expected:
        # Equivalent sources are alternatives: finding any one is enough.
        dcg = 1 / math.log2(first + 1) if first else 0.0
        ideal = 1.0 if expected and k else 0.0
    return {
        "first_relevant_rank": first,
        "hit": 1.0 if found else 0.0,
        "recall": (1.0 if found else 0.0) if any_expected else (found / len(expected) if expected else 0.0),
        "precision": found / len(top) if top else 0.0,
        "mrr": 1.0 / first if first else 0.0,
        "ndcg": dcg / ideal if ideal else 0.0,
    }


def average(rows: list[dict]) -> dict:
    if not rows:
        return {"hit": 0.0, "recall": 0.0, "precision": 0.0, "mrr": 0.0, "ndcg": 0.0}
    return {m: sum(r[m] for r in rows) / len(rows) for m in ("hit", "recall", "precision", "mrr", "ndcg")}
