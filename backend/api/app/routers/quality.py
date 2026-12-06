import json
import subprocess
import time

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from .. import ai_provider
from ..db import get_connection
from ..event_log import log_system_event
from ..quality_metrics import average, rank_items, score_question
from ..retrieval.pipeline import retrieve
from ..generation.react_loop import run_react_retrieval
from ..generation.prompting import build_answer_messages
from ..generation.llm_client import chat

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
    use_mmr: bool = False
    answer_quality: bool = False
    answer_model: str | None = None
    limit: int | None = None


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
    """Score retrieval and, optionally, generated answers; checkpoint every question."""
    _need_tables()
    k = max(1, min(body.k, 30))
    questions = list_questions()
    if body.limit is not None:
        if not 1 <= body.limit <= 50:
            raise HTTPException(status_code=400, detail="Question limit must be between 1 and 50.")
        questions = questions[:body.limit]
    if body.answer_quality and not body.answer_model:
        raise HTTPException(status_code=400, detail="Select an answer model first.")
    if not questions:
        raise HTTPException(status_code=400, detail="Add at least one test question first.")

    started = time.monotonic()
    per_question, scored = [], []
    provider_info = ai_provider.describe()
    def summary(status: str) -> dict:
        metrics = average(scored)
        metrics.update(use_mmr=body.use_mmr, status=status, completed=len(per_question), retrieval_scored=len(scored))
        if body.answer_quality:
            metrics.update(answer_model=body.answer_model, judge_model="gpt-oss:20b")
            for metric in ("faithfulness", "answer_relevancy"):
                values = [r["answer_quality"].get(metric) for r in per_question if isinstance(r.get("answer_quality", {}).get(metric), (int, float))]
                metrics[metric] = sum(values) / len(values) if values else None
                metrics[metric + "_count"] = len(values)
        return metrics
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "INSERT INTO eval_runs (provider, embedding_model, k, question_count, metrics, per_question) VALUES (%s, %s, %s, %s, %s, %s) RETURNING id, started_at",
                (provider_info["label"], provider_info["embedding_model"], k, len(questions), json.dumps(summary("running")), "[]"),
            )
            row = cur.fetchone()
    def checkpoint(status: str) -> dict:
        metrics = summary(status)
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute("UPDATE eval_runs SET metrics = %s, per_question = %s WHERE id = %s", (json.dumps(metrics), json.dumps(per_question), row["id"]))
        return metrics
    for q in questions:
        level = q["match_level"]
        expected = {e["chunk_id"] if level == "passage" else e["document_id"] for e in q["expected"]}
        try:
            if body.answer_quality:
                retrieved = run_react_retrieval(q["question"], body.answer_model, top_k=k, use_mmr=body.use_mmr)["final_chunks"]
            else:
                retrieved = retrieve(q["question"], None, top_k=k, use_mmr=body.use_mmr)
        except Exception as exc:  # noqa: BLE001
            log_system_event("error", "api", {"where": "quality.run", "message": str(exc)})
            per_question.append({"question_id": q["id"], "question": q["question"], "level": level,
                                 "expected": [e["name"] for e in q["expected"]], "expected_files": [], "top_results": [],
                                 "first_relevant_rank": None, "hit": 0.0, "recall": 0.0, "precision": 0.0, "mrr": 0.0, "ndcg": 0.0,
                                 "retrieval_error": str(exc)})
            checkpoint("running")
            continue
        ranked_docs = rank_items(retrieved, "document")
        any_expected = q.get("note") == "expected:any"
        s = score_question(rank_items(retrieved, level), expected, k, any_expected=any_expected)
        scored.append(s)
        info = _doc_info(ranked_docs[:3] + [e["document_id"] for e in q["expected"]])
        result = {
            "question_id": q["id"], "question": q["question"], "level": level, "expected_mode": "any" if any_expected else "all",
            "expected": [e["name"] for e in q["expected"]],
            "expected_files": [info[e["document_id"]] for e in q["expected"] if e["document_id"] in info],
            "top_results": [info[d] for d in ranked_docs[:3] if d in info],
            **s}
        if body.answer_quality:
            try:
                result["contexts"] = [{"document_id": c["document_id"], "chunk_id": c["chunk_id"], "text": c["chunk_text"]} for c in retrieved]
                answer = chat(body.answer_model, build_answer_messages(q["question"], retrieved), think=False)["content"]
                worker = subprocess.run(
                    ["/opt/ragas/bin/python", "-m", "app.ragas_worker"],
                    input=json.dumps({"question": q["question"], "answer": answer, "contexts": [c["chunk_text"] for c in retrieved]}),
                    text=True, capture_output=True, timeout=600, check=True,
                )
                result["answer"] = answer
                result["answer_quality"] = json.loads(worker.stdout)
            except Exception as exc:
                result["answer_quality"] = {"error": str(exc)}
        per_question.append(result)
        checkpoint("running")

    metrics = checkpoint("complete")
    return {"id": str(row["id"]), "started_at": row["started_at"].isoformat(), "provider": provider_info["label"],
            "embedding_model": provider_info["embedding_model"], "k": k, "question_count": len(questions),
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
