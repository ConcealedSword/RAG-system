"""Re-embed every stored chunk with the current AI provider's embedding model.

Used after switching AI provider: vectors from different embedding models cannot be mixed, so the
current provider gets its own Qdrant collection, filled from the chunk text already in Postgres
(no re-reading of files, no OCR). Progress is in memory and polled through the API.
"""
import threading
import time

from .ai_provider import chunks_collection
from .db import get_connection
from .embeddings import embed_texts
from .qdrant_store import ensure_chunks_collection, upsert_chunk_vectors

BATCH = 64
_lock = threading.Lock()
state = {"running": False, "total": 0, "done": 0, "error": None, "started_at": None, "finished_at": None}


def _run() -> None:
    try:
        ensure_chunks_collection()
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT count(*) AS n FROM chunks")
                state["total"] = int(cur.fetchone()["n"])
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT id, document_id, chunk_text, chunk_type, page_or_slide_number FROM chunks ORDER BY document_id, chunk_index"
                )
                while True:
                    rows = cur.fetchmany(BATCH)
                    if not rows:
                        break
                    vectors = embed_texts([r["chunk_text"] for r in rows])
                    upsert_chunk_vectors([
                        {
                            "id": str(r["id"]), "vector": v, "document_id": str(r["document_id"]),
                            "chunk_type": r["chunk_type"], "page_or_slide_number": r["page_or_slide_number"],
                        }
                        for r, v in zip(rows, vectors)
                    ])
                    state["done"] += len(rows)
    except Exception as exc:  # noqa: BLE001
        state["error"] = str(exc)
    finally:
        state["running"] = False
        state["finished_at"] = time.time()


def start() -> dict:
    with _lock:
        if state["running"]:
            return dict(state)
        state.update(running=True, total=0, done=0, error=None, started_at=time.time(), finished_at=None)
        threading.Thread(target=_run, daemon=True).start()
    return dict(state)


def status() -> dict:
    from .qdrant_store import get_client

    out = dict(state)
    out["collection"] = chunks_collection()
    try:
        out["points"] = get_client().count(chunks_collection(), exact=True).count
    except Exception:  # noqa: BLE001
        out["points"] = 0
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT count(*) AS n FROM chunks")
            out["chunks"] = int(cur.fetchone()["n"])
    out["ready"] = out["chunks"] == 0 or out["points"] >= out["chunks"]
    return out
