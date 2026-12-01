import json
import time

import httpx
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from ..db import get_connection
from ..event_log import log_system_event
from ..generation.claim_extraction import extract_citations
from ..generation.conversation import (
    append_turn,
    condense_question,
    history_for_prompt,
    load_state,
    new_conversation_id,
)
from ..generation.image_linking import find_image_for_caption_chunk
from ..ai_provider import ProviderError
from ..generation.llm_client import chat as llm_chat
from ..generation.models import list_available_models, supports_thinking
from ..generation.prompting import build_answer_messages
from ..generation.react_loop import run_react_retrieval

router = APIRouter(prefix="/chat", tags=["chat"])
# Tech spec lists feedback at the top level (POST /feedback); /chat/feedback is the same handler.
feedback_router = APIRouter(tags=["chat"])

SNIPPET_CHARS = 280
TOP_RANKED_IMAGES_ALWAYS_SHOWN = 3


@router.get("/models")
def get_models():
    return list_available_models()


class ChatQueryRequest(BaseModel):
    query: str
    conversation_id: str | None = None
    project_scope: str | None = None
    model: str | None = None
    top_k: int = 10


class FeedbackRequest(BaseModel):
    query_id: str
    rating: str  # "up" | "down"
    comment: str | None = None


def _r(x, nd: int = 4):
    return round(float(x), nd) if x is not None else None


def _to_jsonable_chunks(chunks: list[dict]) -> list[dict]:
    return [
        {
            "chunk_id": c["chunk_id"],
            "bm25_rank": c.get("bm25_rank"),
            "vector_rank": c.get("vector_rank"),
            "fused_rank": c.get("fused_rank"),
            # the raw numbers behind the ranks (keyword score, meaning similarity, merged score)
            "bm25_score": _r(c.get("bm25_score")),
            "vector_score": _r(c.get("vector_score")),
            "fused_score": _r(c.get("fused_score"), 6),
        }
        for c in chunks
    ]


def _chunk_rows(chunk_ids: list[str]) -> dict[str, dict]:
    """chunk id -> chunk row joined with its document, for display."""
    if not chunk_ids:
        return {}
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT c.id, c.document_id, c.chunk_text, c.chunk_type, c.page_or_slide_number,
                       d.source_path, d.file_type
                FROM chunks c JOIN documents d ON d.id = c.document_id
                WHERE c.id = ANY(%s)
                """,
                (chunk_ids,),
            )
            return {str(r["id"]): dict(r) for r in cur.fetchall()}


def _snippet(text: str) -> str:
    text = " ".join((text or "").split())
    return text if len(text) <= SNIPPET_CHARS else text[:SNIPPET_CHARS] + "…"


def build_query_payload(query_id: str) -> dict | None:
    """Everything the chat UI needs to render one answer card, rebuilt from
    the database so a freshly-asked answer and a reloaded conversation look
    identical."""
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT * FROM queries WHERE id = %s", (query_id,))
            q = cur.fetchone()
            if q is None:
                return None
            cur.execute("SELECT id, answer_statement, chunk_id, image_id FROM citations WHERE query_id = %s", (query_id,))
            citation_rows = cur.fetchall()
            cur.execute(
                "SELECT iteration_number, trigger_reasoning, reformulated_query_text, retrieved_chunks, sufficiency_judgment "
                "FROM retrieval_iterations WHERE query_id = %s ORDER BY iteration_number",
                (query_id,),
            )
            iteration_rows = cur.fetchall()
            cur.execute("SELECT rating, comment FROM feedback WHERE query_id = %s", (query_id,))
            fb = cur.fetchone()

    final_ranked = q["retrieved_chunks"] or []
    all_ids = {c["chunk_id"] for c in final_ranked}
    for it in iteration_rows:
        all_ids |= {c["chunk_id"] for c in (it["retrieved_chunks"] or [])}
    for c in citation_rows:
        if c["chunk_id"]:
            all_ids.add(str(c["chunk_id"]))
    rows = _chunk_rows(list(all_ids))

    cited_chunk_ids = {str(c["chunk_id"]) for c in citation_rows if c["chunk_id"]}

    sources = []
    for c in final_ranked:
        row = rows.get(c["chunk_id"])
        if row is None:
            continue  # chunk was re-ingested/removed since this answer
        sources.append(
            {
                "chunk_id": c["chunk_id"],
                "document_id": str(row["document_id"]),
                "source_path": row["source_path"],
                "file_type": row["file_type"],
                "page_or_slide_number": row["page_or_slide_number"],
                "chunk_type": row["chunk_type"],
                "snippet": _snippet(row["chunk_text"]),
                "text": (row["chunk_text"] or "")[:4000],
                "bm25_rank": c.get("bm25_rank"),
                "vector_rank": c.get("vector_rank"),
                "fused_rank": c.get("fused_rank"),
                "bm25_score": c.get("bm25_score"),      # None for answers logged before scores were kept
                "vector_score": c.get("vector_score"),
                "fused_score": c.get("fused_score"),
                "cited": c["chunk_id"] in cited_chunk_ids,
            }
        )

    citations = []
    for c in citation_rows:
        row = rows.get(str(c["chunk_id"])) if c["chunk_id"] else None
        citations.append(
            {
                "id": str(c["id"]),
                "statement": c["answer_statement"],
                "chunk_id": str(c["chunk_id"]) if c["chunk_id"] else None,
                "image_id": str(c["image_id"]) if c["image_id"] else None,
                "document_id": str(row["document_id"]) if row else None,
                "source_path": row["source_path"] if row else None,
                "file_type": row["file_type"] if row else None,
                "page_or_slide_number": row["page_or_slide_number"] if row else None,
            }
        )

    # Inline images: cited image-caption chunks, plus any in the top few ranks.
    images = []
    seen_images = set()
    for s in sources:
        if s["chunk_type"] != "image_caption":
            continue
        if not (s["cited"] or (s["fused_rank"] or 99) <= TOP_RANKED_IMAGES_ALWAYS_SHOWN):
            continue
        row = rows[s["chunk_id"]]
        image = find_image_for_caption_chunk(
            {
                "chunk_type": "image_caption",
                "document_id": str(row["document_id"]),
                "chunk_text": row["chunk_text"],
                "page_or_slide_number": row["page_or_slide_number"],
            }
        )
        if image and str(image["id"]) not in seen_images:
            seen_images.add(str(image["id"]))
            images.append(
                {
                    "chunk_id": s["chunk_id"],
                    "image_id": str(image["id"]),
                    "document_id": s["document_id"],
                    "url": f"/images/{image['blob_path']}",
                    "caption": row["chunk_text"],
                }
            )

    first_query = q["standalone_query"] or q["query_text"]
    iterations = []
    for it in iteration_rows:
        top = []
        for c in (it["retrieved_chunks"] or [])[:3]:
            row = rows.get(c["chunk_id"])
            if row:
                top.append(
                    {
                        "source_path": row["source_path"],
                        "page_or_slide_number": row["page_or_slide_number"],
                        "snippet": _snippet(row["chunk_text"]),
                    }
                )
        iterations.append(
            {
                "iteration_number": it["iteration_number"],
                "query_used": it["reformulated_query_text"] or first_query,
                "trigger_reasoning": it["trigger_reasoning"],
                "sufficiency_judgment": it["sufficiency_judgment"],
                "chunk_count": len(it["retrieved_chunks"] or []),
                "top_sources": top,
            }
        )

    return {
        "query_id": str(q["id"]),
        "conversation_id": str(q["conversation_id"]) if q["conversation_id"] else None,
        "query_text": q["query_text"],
        "standalone_query": q["standalone_query"],
        "model": q["llm_used"],
        "answer_text": q["answer_text"],
        "reasoning_trace": q["reasoning_trace"],
        "possibly_incomplete": q["possibly_incomplete"],
        "latency_ms": q["latency_ms"],
        "created_at": q["created_at"],
        "citations": citations,
        "sources": sources,
        "images": images,
        "iterations": iterations,
        "feedback": {"rating": fb["rating"], "comment": fb["comment"]} if fb else None,
    }


@router.post("/query")
def query(req: ChatQueryRequest):
    """Ask a question: condenses follow-ups using conversation memory, runs
    the ReAct retrieval loop, generates an answer grounded in the final
    iteration's context, extracts per-statement citations, persists the full
    trajectory, then updates the conversation window/summary."""
    started = time.monotonic()
    question = (req.query or "").strip()
    if not question:
        raise HTTPException(status_code=400, detail="Please type a question first.")

    try:
        available = list_available_models()
    except Exception as exc:  # noqa: BLE001
        log_system_event("error", "api", {"where": "chat.list_models", "message": str(exc)})
        raise HTTPException(status_code=502, detail="Could not reach the AI provider to pick a model. Is it running, and is the key valid?") from exc

    installed = set(available["recommended_reasoning_models"]) | set(available["other_installed_models"])
    model = req.model or available["default"]
    if not model or model not in installed:
        raise HTTPException(status_code=400, detail=f"Model '{model}' is not available from the current AI provider.")

    conversation_id = req.conversation_id or new_conversation_id()

    try:
        state = load_state(conversation_id)
        standalone = condense_question(model, question, state)

        react_result = run_react_retrieval(standalone, model=model, project_scope=req.project_scope, top_k=req.top_k)
        final_chunks = react_result["final_chunks"]
        iterations = react_result["iterations"]
        possibly_incomplete = react_result["possibly_incomplete"] or not final_chunks

        answer_messages = build_answer_messages(
            question,
            final_chunks,
            history=history_for_prompt(state),
            summary=state["summary_text"],
        )
        generation = llm_chat(model, answer_messages, think=supports_thinking(model))
        answer_text = generation["content"]
        reasoning_trace = generation["thinking"]

        citations = extract_citations(model, answer_text, final_chunks)
    except httpx.TimeoutException as exc:
        log_system_event("error", "api", {"where": "chat.query", "message": "model timeout", "model": model, "query": question})
        raise HTTPException(status_code=504, detail="The AI model took too long to answer. Try again, or pick a smaller model.") from exc
    except ProviderError as exc:
        log_system_event("error", "api", {"where": "chat.query", "message": str(exc), "model": model, "query": question})
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    except Exception as exc:  # noqa: BLE001
        log_system_event("error", "api", {"where": "chat.query", "message": str(exc), "model": model, "query": question})
        raise HTTPException(status_code=502, detail=f"Something went wrong while answering: {exc}") from exc

    chunks_by_id = {c["chunk_id"]: c for c in final_chunks}
    latency_ms = int((time.monotonic() - started) * 1000)

    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO queries (query_text, project_scope, llm_used, retrieved_chunks, reasoning_trace,
                                     answer_text, conversation_id, latency_ms, possibly_incomplete, standalone_query)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                RETURNING id
                """,
                (
                    question,
                    req.project_scope,
                    model,
                    json.dumps(_to_jsonable_chunks(final_chunks)),
                    reasoning_trace,
                    answer_text,
                    conversation_id,
                    latency_ms,
                    possibly_incomplete,
                    standalone if standalone != question else None,
                ),
            )
            query_id = cur.fetchone()["id"]

            for c in citations:
                chunk_id = c["chunk_ids"][0] if c["chunk_ids"] else None
                image_id = None
                if chunk_id and chunks_by_id.get(chunk_id, {}).get("chunk_type") == "image_caption":
                    linked = find_image_for_caption_chunk(chunks_by_id[chunk_id])
                    image_id = str(linked["id"]) if linked else None
                cur.execute(
                    "INSERT INTO citations (query_id, answer_statement, chunk_id, image_id) VALUES (%s, %s, %s, %s)",
                    (query_id, c["statement"], chunk_id, image_id),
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

    memory = append_turn(conversation_id, model, question, answer_text, str(query_id))
    payload = build_query_payload(str(query_id))
    payload["memory"] = memory
    return payload


@router.get("/queries/{query_id}")
def get_query(query_id: str):
    payload = build_query_payload(query_id)
    if payload is None:
        raise HTTPException(status_code=404, detail="Unknown query_id")
    return payload


@router.get("/conversations")
def list_conversations():
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT cs.conversation_id, cs.title, cs.updated_at,
                       (SELECT count(*) FROM queries q WHERE q.conversation_id = cs.conversation_id) AS turn_count
                FROM conversation_state cs
                ORDER BY cs.updated_at DESC
                LIMIT 100
                """
            )
            rows = cur.fetchall()
    return [
        {
            "conversation_id": str(r["conversation_id"]),
            "title": r["title"] or "Untitled chat",
            "updated_at": r["updated_at"],
            "turn_count": r["turn_count"],
        }
        for r in rows
    ]


@router.get("/conversations/{conversation_id}")
def get_conversation(conversation_id: str):
    state = load_state(conversation_id)
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT id FROM queries WHERE conversation_id = %s ORDER BY created_at",
                (conversation_id,),
            )
            query_ids = [str(r["id"]) for r in cur.fetchall()]
    return {
        "conversation_id": conversation_id,
        "title": state["title"],
        "summary_text": state["summary_text"],
        "summarized_message_count": state["summarized_message_count"],
        "window_size": len(state["window_messages"]),
        "turns": [build_query_payload(qid) for qid in query_ids],
    }


@router.delete("/conversations/{conversation_id}")
def delete_conversation(conversation_id: str):
    """Removes the conversation's memory (window + summary) and its sidebar
    entry. The underlying queries/feedback stay in the logs on purpose."""
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute("DELETE FROM conversation_state WHERE conversation_id = %s", (conversation_id,))
            deleted = cur.rowcount
    log_system_event("other", "api", {"action": "conversation_deleted", "conversation_id": conversation_id})
    return {"deleted": deleted > 0}


@router.post("/feedback")
@feedback_router.post("/feedback")
def submit_feedback(req: FeedbackRequest):
    if req.rating not in ("up", "down"):
        raise HTTPException(status_code=400, detail="rating must be 'up' or 'down'")
    comment = (req.comment or "").strip() or None
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT 1 FROM queries WHERE id = %s", (req.query_id,))
            if cur.fetchone() is None:
                raise HTTPException(status_code=404, detail="Unknown query_id")
            cur.execute(
                """
                INSERT INTO feedback (query_id, rating, comment) VALUES (%s, %s, %s)
                ON CONFLICT (query_id) DO UPDATE SET rating = EXCLUDED.rating, comment = EXCLUDED.comment, created_at = now()
                RETURNING id, created_at
                """,
                (req.query_id, req.rating, comment),
            )
            row = cur.fetchone()
    return {"id": str(row["id"]), "query_id": req.query_id, "rating": req.rating, "comment": comment}
