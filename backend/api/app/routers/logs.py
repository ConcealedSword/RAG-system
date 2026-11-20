from fastapi import APIRouter, HTTPException

from ..db import get_connection
from .chat import build_query_payload

router = APIRouter(prefix="/logs", tags=["logs"])

# One unified, time-ordered feed over every place the system records
# something: ingestion events, system events, questions asked, per-iteration
# retrieval rankings, and feedback. (Reasoning traces and answers live on the
# question rows and are shown in the per-question trace endpoint.)
FEED_SQL = """
SELECT created_at, kind, action, subject, detail, ref FROM (
    SELECT created_at, 'ingestion' AS kind, event_type::text AS action,
           file_path AS subject, COALESCE(detail, '{}'::jsonb) AS detail, id::text AS ref
    FROM ingestion_events
  UNION ALL
    SELECT created_at, 'system', COALESCE(detail->>'action', event_type::text), component, COALESCE(detail, '{}'::jsonb), id::text
    FROM system_events
  UNION ALL
    SELECT created_at, 'question', 'asked', query_text,
           jsonb_build_object(
               'model', llm_used, 'latency_ms', latency_ms,
               'possibly_incomplete', possibly_incomplete,
               'standalone_query', standalone_query,
               'conversation_id', conversation_id,
               'has_reasoning_trace', reasoning_trace IS NOT NULL,
               'answer_length', length(COALESCE(answer_text, '')),
               'retrieved_chunk_ranks', COALESCE(retrieved_chunks, '[]'::jsonb)
           ), id::text
    FROM queries
  UNION ALL
    SELECT ri.created_at, 'retrieval', 'pass ' || ri.iteration_number, COALESCE(ri.reformulated_query_text, q.query_text),
           jsonb_build_object(
               'query_id', ri.query_id, 'iteration_number', ri.iteration_number,
               'trigger_reasoning', ri.trigger_reasoning,
               'sufficiency_judgment', ri.sufficiency_judgment,
               'chunk_count', jsonb_array_length(COALESCE(ri.retrieved_chunks, '[]'::jsonb)),
               'rankings', COALESCE(ri.retrieved_chunks, '[]'::jsonb)
           ), ri.id::text
    FROM retrieval_iterations ri JOIN queries q ON q.id = ri.query_id
  UNION ALL
    SELECT f.created_at, 'feedback', f.rating::text, f.comment,
           jsonb_build_object('query_id', f.query_id, 'question', q.query_text), f.id::text
    FROM feedback f JOIN queries q ON q.id = f.query_id
) feed
"""

KINDS = ("ingestion", "system", "question", "retrieval", "feedback")


@router.get("")
def get_logs(kind: str | None = None, search: str | None = None, limit: int = 100, offset: int = 0):
    if kind and kind not in KINDS:
        raise HTTPException(status_code=400, detail=f"kind must be one of {KINDS}")
    limit = max(1, min(limit, 500))

    where, params = [], []
    if kind:
        where.append("kind = %s")
        params.append(kind)
    if search:
        where.append("(subject ILIKE %s OR action ILIKE %s OR detail::text ILIKE %s)")
        like = f"%{search}%"
        params += [like, like, like]
    where_sql = ("WHERE " + " AND ".join(where)) if where else ""

    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(f"SELECT count(*) AS n FROM ({FEED_SQL}) f {where_sql}", params)
            total = cur.fetchone()["n"]
            cur.execute(
                f"SELECT * FROM ({FEED_SQL}) f {where_sql} ORDER BY created_at DESC LIMIT %s OFFSET %s",
                [*params, limit, offset],
            )
            rows = cur.fetchall()
            cur.execute(f"SELECT kind, count(*) AS n FROM ({FEED_SQL}) f GROUP BY kind")
            counts = {r["kind"]: r["n"] for r in cur.fetchall()}

    return {
        "total": total,
        "limit": limit,
        "offset": offset,
        "counts_by_kind": {k: counts.get(k, 0) for k in KINDS},
        "entries": [dict(r) for r in rows],
    }


@router.get("/export")
def export_logs_csv(kind: str | None = None):
    """CSV export of the unified feed (all rows, newest first) for manual
    review in a spreadsheet."""
    import csv
    import io
    import json

    from fastapi.responses import Response

    if kind and kind not in KINDS:
        raise HTTPException(status_code=400, detail=f"kind must be one of {KINDS}")
    where, params = ("WHERE kind = %s", [kind]) if kind else ("", [])
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(f"SELECT * FROM ({FEED_SQL}) f {where} ORDER BY created_at DESC", params)
            rows = cur.fetchall()
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["time_utc", "kind", "action", "subject", "detail_json", "ref"])
    for r in rows:
        writer.writerow([r["created_at"].isoformat(), r["kind"], r["action"], r["subject"] or "", json.dumps(r["detail"], default=str), r["ref"]])
    return Response(
        content=buf.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="rag-activity-log.csv"'},
    )


@router.get("/questions/{query_id}")
def get_question_trace(query_id: str):
    """Full trace for one asked question: answer, reasoning trace, every
    retrieval pass with its rankings, citations, and feedback."""
    payload = build_query_payload(query_id)
    if payload is None:
        raise HTTPException(status_code=404, detail="Unknown query_id")
    return payload
