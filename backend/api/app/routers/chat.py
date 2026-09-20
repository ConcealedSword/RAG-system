import json

from fastapi import APIRouter
from pydantic import BaseModel

from ..db import get_connection
from ..generation.claim_extraction import extract_citations
from ..generation.image_linking import find_image_for_caption_chunk
from ..generation.llm_client import chat as llm_chat
from ..generation.models import DEFAULT_MODEL, list_available_models, supports_thinking
from ..generation.prompting import build_answer_messages
from ..generation.react_loop import run_react_retrieval

router = APIRouter(prefix="/chat", tags=["chat"])


@router.get("/models")
def get_models():
    return list_available_models()


class ChatQueryRequest(BaseModel):
    query: str
    project_scope: str | None = None
    model: str | None = None
    top_k: int = 10


def _to_jsonable_chunks(chunks: list[dict]) -> list[dict]:
    return [
        {
            "chunk_id": c["chunk_id"],
            "bm25_rank": c.get("bm25_rank"),
            "vector_rank": c.get("vector_rank"),
            "fused_rank": c.get("fused_rank"),
        }
        for c in chunks
    ]


@router.post("/query")
def query(req: ChatQueryRequest):
    """Ask a question: runs the ReAct retrieval loop, generates an answer
    grounded in the final iteration's context, extracts per-statement
    citations, and persists the full trajectory (queries, citations,
    retrieval_iterations) for audit/review."""
    model = req.model or DEFAULT_MODEL

    react_result = run_react_retrieval(req.query, model=model, project_scope=req.project_scope, top_k=req.top_k)
    final_chunks = react_result["final_chunks"]
    iterations = react_result["iterations"]

    answer_messages = build_answer_messages(req.query, final_chunks)
    generation = llm_chat(model, answer_messages, think=supports_thinking(model))
    answer_text = generation["content"]
    reasoning_trace = generation["thinking"]

    citations = extract_citations(model, answer_text, final_chunks)

    chunks_by_id = {c["chunk_id"]: c for c in final_chunks}
    images_payload = []
    for c in final_chunks:
        image = find_image_for_caption_chunk(c)
        if image:
            images_payload.append(
                {
                    "chunk_id": c["chunk_id"],
                    "image_id": str(image["id"]),
                    "blob_path": image["blob_path"],
                    "url": f"/images/{image['blob_path']}",
                }
            )

    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO queries (query_text, project_scope, llm_used, retrieved_chunks, reasoning_trace, answer_text)
                VALUES (%s, %s, %s, %s, %s, %s)
                RETURNING id, created_at
                """,
                (
                    req.query,
                    req.project_scope,
                    model,
                    json.dumps(_to_jsonable_chunks(final_chunks)),
                    reasoning_trace,
                    answer_text,
                ),
            )
            query_row = cur.fetchone()
            query_id = query_row["id"]

            citation_rows = []
            for c in citations:
                chunk_id = c["chunk_ids"][0] if c["chunk_ids"] else None
                image_id = None
                if chunk_id and chunks_by_id.get(chunk_id, {}).get("chunk_type") == "image_caption":
                    linked = find_image_for_caption_chunk(chunks_by_id[chunk_id])
                    image_id = str(linked["id"]) if linked else None
                cur.execute(
                    """
                    INSERT INTO citations (query_id, answer_statement, chunk_id, image_id)
                    VALUES (%s, %s, %s, %s)
                    RETURNING id
                    """,
                    (query_id, c["statement"], chunk_id, image_id),
                )
                citation_rows.append(
                    {
                        "id": str(cur.fetchone()["id"]),
                        "statement": c["statement"],
                        "chunk_id": chunk_id,
                        "image_id": image_id,
                    }
                )

            for it in iterations:
                cur.execute(
                    """
                    INSERT INTO retrieval_iterations
                        (query_id, iteration_number, trigger_reasoning, reformulated_query_text, retrieved_chunks, sufficiency_judgment)
                    VALUES (%s, %s, %s, %s, %s, %s)
                    """,
                    (
                        query_id,
                        it["iteration_number"],
                        it["trigger_reasoning"],
                        it["reformulated_query_text"],
                        json.dumps(_to_jsonable_chunks(it["retrieved_chunks"])),
                        it["sufficiency_judgment"],
                    ),
                )

    return {
        "query_id": str(query_id),
        "query_text": req.query,
        "model": model,
        "answer_text": answer_text,
        "reasoning_trace": reasoning_trace,
        "citations": citation_rows,
        "images": images_payload,
        "retrieved_chunks": final_chunks,
        "retrieval_iterations": iterations,
    }
