import json
import os

from ..retrieval import retrieve
from .llm_client import chat
from .prompting import build_sufficiency_messages

MAX_ITERATIONS = int(os.environ.get("REACT_MAX_ITERATIONS", "3"))


def _parse_sufficiency_json(raw: str) -> dict:
    """Best-effort JSON parse of the model's sufficiency judgment; models
    sometimes wrap JSON in prose or code fences despite instructions."""
    text = raw.strip()
    start = text.find("{")
    end = text.rfind("}")
    if start != -1 and end != -1 and end > start:
        text = text[start : end + 1]
    try:
        parsed = json.loads(text)
    except (json.JSONDecodeError, ValueError):
        return {"sufficient": True, "reasoning": f"Could not parse judgment: {raw!r}", "reformulated_query": None}
    return parsed


def run_react_retrieval(query: str, model: str, project_scope: str | None = None, top_k: int = 10, use_mmr: bool = False) -> dict:
    """Reason -> Act -> Observe loop, scoped to a single tool: retrieval.

    Repeatedly calls the Milestone 4 retrieve() step, having the LLM judge
    context sufficiency after each pass and reformulate the query if not,
    up to MAX_ITERATIONS (hard cap enforced here regardless of what the
    model judges). Returns:
    {
        "final_chunks": [...],           # chunks from the last iteration
        "iterations": [                  # one entry per pass, in order
            {
                "iteration_number": int,
                "query_used": str,
                "trigger_reasoning": str | None,   # why a prior pass was judged insufficient (None for iteration 1)
                "reformulated_query_text": str | None,
                "retrieved_chunks": [...],
                "sufficiency_judgment": str,
            },
            ...
        ],
    }
    """
    iterations = []
    current_query = query
    trigger_reasoning = None
    final_chunks: list[dict] = []
    possibly_incomplete = False

    for i in range(1, MAX_ITERATIONS + 1):
        chunks = retrieve(current_query, project_scope=project_scope, top_k=top_k, use_mmr=use_mmr)
        final_chunks = chunks

        is_last_allowed_iteration = i == MAX_ITERATIONS
        if is_last_allowed_iteration:
            possibly_incomplete = i > 1
            sufficiency_judgment = "Max iterations reached; answering with best context found so far."
            iterations.append(
                {
                    "iteration_number": i,
                    "query_used": current_query,
                    "trigger_reasoning": trigger_reasoning,
                    "reformulated_query_text": current_query if i > 1 else None,
                    "retrieved_chunks": chunks,
                    "sufficiency_judgment": sufficiency_judgment,
                }
            )
            break

        judgment_raw = chat(model, build_sufficiency_messages(current_query, chunks), think=False, json_mode=True)
        judgment = _parse_sufficiency_json(judgment_raw["content"])
        sufficiency_judgment = judgment.get("reasoning", "")
        sufficient = bool(judgment.get("sufficient", True))

        iterations.append(
            {
                "iteration_number": i,
                "query_used": current_query,
                "trigger_reasoning": trigger_reasoning,
                "reformulated_query_text": current_query if i > 1 else None,
                "retrieved_chunks": chunks,
                "sufficiency_judgment": sufficiency_judgment,
            }
        )

        if sufficient:
            break

        reformulated = judgment.get("reformulated_query")
        if not reformulated:
            possibly_incomplete = True
            break

        trigger_reasoning = sufficiency_judgment
        current_query = reformulated

    return {"final_chunks": final_chunks, "iterations": iterations, "possibly_incomplete": possibly_incomplete}
