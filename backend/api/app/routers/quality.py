import json
import time

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from .. import ai_provider
from ..db import get_connection
from ..event_log import log_system_event
from ..quality_metrics import average, rank_items, score_question
from ..retrieval.pipeline import retrieve

router = APIRouter(prefix="/quality", tags=["quality"])

SETUP_HINT = "The Quality tables are missing. Run the SQL under 'Quality page tables' in Documents/DATABASE_CHANGES.md first."


def _tables_ok() -> bool:
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT to_regclass('eval_questions') AS a, to_regclass('eval_runs') AS b, to_regclass('eval_expected') AS c")
            r = cur.fetchone()
    return bool(r["a"] and r["b"] and r["c"])


def _need_tables() -> None:
    if not _tables_ok():
        raise HTTPException(status_code=409, detail=SETUP_HINT)


def _name(path: str) -> str:
    return path.replace("/", "\\").split("\\")[-1]


@router.get("/status")
def status():
    return {"tables_ready": _tables_ok(), "setup_hint": SETUP_HINT}


# ---- test set --------------------------------------------------------------------------------------
@router.get("/questions")
def list_questions():
    _need_tables()
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT id, question, note, match_level, created_at FROM eval_questions ORDER BY created_at DESC")
            qs = cur.fetchall()
            cur.execute(
                """
                SELECT e.question_id, e.document_id, e.chunk_id, d.source_path, d.file_type, c.page_or_slide_number
                FROM eval_expected e
                JOIN documents d ON d.id = e.document_id
                LEFT JOIN chunks c ON c.id = e.chunk_id
                """
            )
            exp = cur.fetchall()
    by_q: dict[str, list[dict]] = {}
    for e in exp:
        by_q.setdefault(str(e["question_id"]), []).append({
            "document_id": str(e["document_id"]),
            "chunk_id": str(e["chunk_id"]) if e["chunk_id"] else None,
            "source_path": e["source_path"],
            "name": _name(e["source_path"]),
            "file_type": e["file_type"],
            "page": e["page_or_slide_number"],
        })
    return [
        {"id": str(q["id"]), "question": q["question"], "note": q["note"], "match_level": q["match_level"],
         "created_at": q["created_at"].isoformat(), "expected": by_q.get(str(q["id"]), [])}
        for q in qs
    ]


class ExpectedItem(BaseModel):
    document_id: str
    chunk_id: str | None = None


class NewQuestion(BaseModel):
    question: str
    note: str | None = None
    match_level: str = "document"
    expected: list[ExpectedItem]
    source_query_id: str | None = None


@router.post("/questions")
def add_question(body: NewQuestion):
    _need_tables()
    text = body.question.strip()
    if not text:
        raise HTTPException(status_code=400, detail="Type the question first.")
    if body.match_level not in ("document", "passage"):
        raise HTTPException(status_code=400, detail="Match level must be document or passage.")
    if not body.expected:
        raise HTTPException(status_code=400, detail="Pick at least one file that holds the right answer.")
    if body.match_level == "passage" and any(not e.chunk_id for e in body.expected):
        raise HTTPException(status_code=400, detail="Passage matching needs a passage for every expected item.")
    with get_connection() as conn:
        with conn.transaction():
            with conn.cursor() as cur:
                cur.execute(
                    "INSERT INTO eval_questions (question, note, match_level, source_query_id) VALUES (%s, %s, %s, %s) RETURNING id",
                    (text, body.note, body.match_level, body.source_query_id),
                )
                qid = cur.fetchone()["id"]
                for e in body.expected:
                    cur.execute(
                        "INSERT INTO eval_expected (question_id, document_id, chunk_id) VALUES (%s, %s, %s)",
                        (qid, e.document_id, e.chunk_id),
                    )
    return {"id": str(qid)}


@router.delete("/questions/{question_id}")
def delete_question(question_id: str):
    _need_tables()
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute("DELETE FROM eval_questions WHERE id = %s", (question_id,))
    return {"ok": True}


@router.get("/documents")
def search_documents(q: str = ""):
    """Active documents matching a name fragment, for the 'right answer is in…' picker."""
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT id, source_path FROM documents WHERE status = 'active' AND source_path ILIKE %s ORDER BY source_path LIMIT 20",
                (f"%{q.strip()}%",),
            )
            rows = cur.fetchall()
    return [{"document_id": str(r["id"]), "source_path": r["source_path"], "name": _name(r["source_path"])} for r in rows]


@router.get("/suggestions")
def suggestions():
    """Questions you rated thumbs-up, with the files their answers cited: a first draft of the test set."""
    _need_tables()
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT q.id, COALESCE(q.standalone_query, q.query_text) AS question, q.created_at
                FROM queries q
                WHERE EXISTS (SELECT 1 FROM feedback f WHERE f.query_id = q.id AND f.rating = 'up')
                  AND NOT EXISTS (SELECT 1 FROM eval_questions e WHERE e.source_query_id = q.id)
                  AND EXISTS (SELECT 1 FROM citations c WHERE c.query_id = q.id AND c.chunk_id IS NOT NULL)
                ORDER BY q.created_at DESC LIMIT 50
                """
            )
            qs = cur.fetchall()
            out = []
            for q in qs:
                cur.execute(
                    """
                    SELECT DISTINCT d.id AS document_id, d.source_path
                    FROM citations c JOIN chunks ch ON ch.id = c.chunk_id JOIN documents d ON d.id = ch.document_id
                    WHERE c.query_id = %s AND d.status = 'active'
                    """,
                    (q["id"],),
                )
                docs = cur.fetchall()
                if docs:
                    out.append({
                        "query_id": str(q["id"]), "question": q["question"],
                        "expected": [{"document_id": str(d["document_id"]), "name": _name(d["source_path"]), "source_path": d["source_path"]} for d in docs],
                    })
    return out


# ---- runs ------------------------------------------------------------------------------------------
class RunRequest(BaseModel):
    k: int = 10


def _doc_info(ids: list[str]) -> dict[str, dict]:
    """document id -> name, path and type, so the results table can link to the files."""
    if not ids:
        return {}
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT id, source_path, file_type FROM documents WHERE id = ANY(%s)", (ids,))
            rows = cur.fetchall()
    return {str(r["id"]): {"document_id": str(r["id"]), "name": _name(r["source_path"]),
                           "source_path": r["source_path"], "file_type": r["file_type"]} for r in rows}


@router.post("/run")
def run(body: RunRequest):
    """Runs every test question through retrieval only (no answer writing) and scores it."""
    _need_tables()
    k = max(1, min(body.k, 30))
    questions = list_questions()
    if not questions:
        raise HTTPException(status_code=400, detail="Add at least one test question first.")

    started = time.monotonic()
    per_question, scored = [], []
    for q in questions:
        level = q["match_level"]
        expected = {e["chunk_id"] if level == "passage" else e["document_id"] for e in q["expected"]}
        try:
            retrieved = retrieve(q["question"], None, top_k=k)
        except Exception as exc:  # noqa: BLE001
            log_system_event("error", "api", {"where": "quality.run", "message": str(exc)})
            raise HTTPException(status_code=502, detail=f"Retrieval failed: {exc}") from exc
        ranked_docs = rank_items(retrieved, "document")
        s = score_question(rank_items(retrieved, level), expected, k)
        scored.append(s)
        info = _doc_info(ranked_docs[:3] + [e["document_id"] for e in q["expected"]])
        per_question.append({
            "question_id": q["id"], "question": q["question"], "level": level,
            "expected": [e["name"] for e in q["expected"]],
            "expected_files": [info[e["document_id"]] for e in q["expected"] if e["document_id"] in info],
            "top_results": [info[d] for d in ranked_docs[:3] if d in info],
            **s})

    metrics = average(scored)
    info = ai_provider.describe()
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "INSERT INTO eval_runs (provider, embedding_model, k, question_count, metrics, per_question) "
                "VALUES (%s, %s, %s, %s, %s, %s) RETURNING id, started_at",
                (info["label"], info["embedding_model"], k, len(questions), json.dumps(metrics), json.dumps(per_question)),
            )
            row = cur.fetchone()
    return {"id": str(row["id"]), "started_at": row["started_at"].isoformat(), "provider": info["label"],
            "embedding_model": info["embedding_model"], "k": k, "question_count": len(questions),
            "metrics": metrics, "per_question": per_question, "seconds": round(time.monotonic() - started, 1)}


@router.get("/runs")
def list_runs():
    _need_tables()
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT id, started_at, provider, embedding_model, k, question_count, metrics FROM eval_runs ORDER BY started_at DESC LIMIT 30")
            rows = cur.fetchall()
    return [{"id": str(r["id"]), "started_at": r["started_at"].isoformat(), "provider": r["provider"],
             "embedding_model": r["embedding_model"], "k": r["k"], "question_count": r["question_count"],
             "metrics": r["metrics"]} for r in rows]


@router.get("/runs/{run_id}")
def get_run(run_id: str):
    _need_tables()
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT * FROM eval_runs WHERE id = %s", (run_id,))
            r = cur.fetchone()
    if not r:
        raise HTTPException(status_code=404, detail="Run not found.")
    return {"id": str(r["id"]), "started_at": r["started_at"].isoformat(), "provider": r["provider"],
            "embedding_model": r["embedding_model"], "k": r["k"], "question_count": r["question_count"],
            "metrics": r["metrics"], "per_question": r["per_question"]}
