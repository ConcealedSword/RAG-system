"""Sliding-window conversation memory (Milestone 7).

The last WINDOW_SIZE messages are kept verbatim. Anything older is folded
into a running plain-text summary by the LLM, so long conversations keep
their context without the prompt growing forever. State lives in the
`conversation_state` table (one row per conversation).
"""
import json
import os
import uuid

from ..db import get_connection
from .llm_client import chat

WINDOW_SIZE = int(os.environ.get("CONVERSATION_WINDOW_SIZE", "15"))
MAX_HISTORY_CHARS_PER_MESSAGE = 1500

SUMMARY_SYSTEM_PROMPT = """You maintain a short running summary of a conversation between a user \
and a document-question-answering assistant. You will be given the \
existing summary (may be empty) and a batch of older messages that are \
about to leave the conversation window. Write an updated summary that \
keeps: what the user is trying to find out, key facts and names that were \
established, which documents/topics were discussed, and any open \
questions. Be concise (at most ~200 words). Output the summary text only."""

CONDENSE_SYSTEM_PROMPT = """You rewrite a follow-up question into a single standalone search query, \
using the conversation so far for context. Resolve pronouns and vague \
references ("it", "that one", "what about the cost?") into explicit \
terms. If the question is already standalone, return it unchanged. \
Output the rewritten question only, no explanation, no quotes."""


def new_conversation_id() -> str:
    return str(uuid.uuid4())


def load_state(conversation_id: str) -> dict:
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT window_messages, summary_text, title, summarized_message_count "
                "FROM conversation_state WHERE conversation_id = %s",
                (conversation_id,),
            )
            row = cur.fetchone()
    if row is None:
        return {"window_messages": [], "summary_text": None, "title": None, "summarized_message_count": 0}
    return dict(row)


def _clip(text: str) -> str:
    if len(text) <= MAX_HISTORY_CHARS_PER_MESSAGE:
        return text
    return text[:MAX_HISTORY_CHARS_PER_MESSAGE] + " …"


def history_for_prompt(state: dict) -> list[dict]:
    """Window messages as plain role/content pairs for the LLM."""
    return [
        {"role": m["role"], "content": _clip(m["content"])}
        for m in state["window_messages"]
        if m.get("role") in ("user", "assistant") and m.get("content")
    ]


def condense_question(model: str, query: str, state: dict) -> str:
    """Makes a follow-up question searchable on its own. First turns (no
    history) are returned untouched. Falls back to the raw question if the
    rewrite fails or comes back empty, so a flaky rewrite never blocks an
    answer."""
    history = history_for_prompt(state)
    if not history and not state.get("summary_text"):
        return query

    convo_lines = []
    if state.get("summary_text"):
        convo_lines.append(f"Summary of earlier conversation: {state['summary_text']}")
    for m in history[-6:]:
        convo_lines.append(f"{m['role']}: {m['content']}")
    user_content = "Conversation so far:\n" + "\n".join(convo_lines) + f"\n\nFollow-up question: {query}"

    try:
        result = chat(
            model,
            [
                {"role": "system", "content": CONDENSE_SYSTEM_PROMPT},
                {"role": "user", "content": user_content},
            ],
            think=False,
        )
        rewritten = (result["content"] or "").strip().strip('"')
        # A rewrite that is wildly longer than the question is the model
        # rambling, not a search query.
        if rewritten and len(rewritten) <= max(400, len(query) * 6):
            return rewritten
    except Exception:  # noqa: BLE001
        pass
    return query


def _summarize(model: str, existing_summary: str | None, overflow: list[dict]) -> str | None:
    lines = "\n".join(f"{m['role']}: {_clip(m['content'])}" for m in overflow)
    user_content = f"Existing summary:\n{existing_summary or '(none)'}\n\nOlder messages to fold in:\n{lines}"
    try:
        result = chat(
            model,
            [
                {"role": "system", "content": SUMMARY_SYSTEM_PROMPT},
                {"role": "user", "content": user_content},
            ],
            think=False,
        )
        text = (result["content"] or "").strip()
        return text or existing_summary
    except Exception:  # noqa: BLE001
        return existing_summary


def append_turn(
    conversation_id: str,
    model: str,
    user_text: str,
    assistant_text: str,
    query_id: str,
) -> dict:
    """Adds one user+assistant exchange, then enforces the window: messages
    beyond WINDOW_SIZE are summarized into summary_text and dropped from the
    verbatim window. Returns {"summarized": bool, "summarized_message_count": int}."""
    state = load_state(conversation_id)
    messages = list(state["window_messages"])
    messages.append({"role": "user", "content": user_text, "query_id": query_id})
    messages.append({"role": "assistant", "content": assistant_text, "query_id": query_id})

    summary_text = state["summary_text"]
    summarized_count = state["summarized_message_count"] or 0
    summarized = False
    if len(messages) > WINDOW_SIZE:
        cut = len(messages) - WINDOW_SIZE
        # Keep the kept window starting on a user message: a window that
        # opens with an orphaned assistant reply confuses chat models.
        if messages[cut].get("role") == "assistant":
            cut += 1
        overflow = messages[:cut]
        messages = messages[cut:]
        summary_text = _summarize(model, summary_text, overflow)
        summarized_count += len(overflow)
        summarized = True

    title = state["title"] or (user_text[:60] + ("…" if len(user_text) > 60 else ""))

    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO conversation_state
                    (conversation_id, window_messages, summary_text, title, summarized_message_count, updated_at)
                VALUES (%s, %s, %s, %s, %s, now())
                ON CONFLICT (conversation_id) DO UPDATE SET
                    window_messages = EXCLUDED.window_messages,
                    summary_text = EXCLUDED.summary_text,
                    title = EXCLUDED.title,
                    summarized_message_count = EXCLUDED.summarized_message_count,
                    updated_at = now()
                """,
                (conversation_id, json.dumps(messages), summary_text, title, summarized_count),
            )
    return {"summarized": summarized, "summarized_message_count": summarized_count}
