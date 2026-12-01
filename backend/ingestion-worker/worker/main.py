import json
import os
import queue
import threading
import time

from fastapi import FastAPI
from pydantic import BaseModel

from .db import get_connection
from . import reindex
from .pipeline import ingest_one
from .qdrant_store import ensure_collections

app = FastAPI(title="RAG System Ingestion Worker")


class IngestJob(BaseModel):
    source_path: str
    file_type: str
    document_id: str | None = None


class IngestRequest(BaseModel):
    jobs: list[IngestJob]


@app.on_event("startup")
def on_startup():
    ensure_collections()

    drive_target = os.environ.get("DRIVE_MOUNT_TARGET", "/mnt/drive")
    try:
        entries = os.listdir(drive_target)
        mount_detail = {"mount": drive_target, "entry_count": len(entries), "sample": entries[:10]}
    except Exception as exc:  # noqa: BLE001
        mount_detail = {"mount": drive_target, "error": str(exc)}

    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "INSERT INTO system_events (event_type, component, detail) VALUES ('startup', 'ingestion-worker', %s)",
                (json.dumps(mount_detail),),
            )
    print(f"[ingestion-worker] startup logged. drive mount check: {mount_detail}")


# ---------------------------------------------------------------------------
# Background queue + progress. The API's "approve" hands every job over here and
# returns immediately; the UI polls /internal/progress (via the API) for a bar.
# State is in memory: if this container restarts, queued jobs are dropped and the
# next scan simply offers those files again.
# ---------------------------------------------------------------------------
_jobs: "queue.Queue[dict]" = queue.Queue()
_lock = threading.Lock()
_progress = {
    "active": False, "total": 0, "done": 0, "failed": 0,
    "current": None, "current_since": None,
    "started_at": None, "finished_at": None, "failures": [],
}


def _runner() -> None:
    while True:
        job = _jobs.get()
        with _lock:
            _progress["current"] = job["source_path"]
            _progress["current_since"] = time.time()
        try:
            with get_connection() as conn:
                result = ingest_one(conn, job)
        except Exception as exc:  # noqa: BLE001 - one bad file must never stop the queue
            result = {"source_path": job["source_path"], "status": "error", "message": str(exc)}
        with _lock:
            _progress["done"] += 1
            if result.get("status") != "success":
                _progress["failed"] += 1
                if len(_progress["failures"]) < 200:
                    _progress["failures"].append(
                        {"source_path": job["source_path"], "status": result.get("status"),
                         "message": str(result.get("message", ""))[:300]}
                    )
            if _jobs.empty():
                _progress["active"] = False
                _progress["current"] = None
                _progress["current_since"] = None
                _progress["finished_at"] = time.time()
        _jobs.task_done()


threading.Thread(target=_runner, daemon=True, name="ingest-runner").start()


@app.post("/internal/ingest_async")
def ingest_async(body: IngestRequest):
    """Queue jobs and return at once. Starting a new run resets the counters."""
    with _lock:
        if not _progress["active"]:
            _progress.update(total=0, done=0, failed=0, failures=[], finished_at=None,
                             started_at=time.time())
        _progress["total"] += len(body.jobs)
        _progress["active"] = True
    for job in body.jobs:
        _jobs.put(job.model_dump())
    return {"queued": len(body.jobs)}


@app.get("/internal/progress")
def progress():
    with _lock:
        snap = dict(_progress)
        snap["failures"] = list(_progress["failures"])
    snap["queued"] = _jobs.qsize()
    snap["now"] = time.time()
    return snap


@app.post("/internal/ingest")
def ingest(body: IngestRequest):
    results = []
    with get_connection() as conn:
        for job in body.jobs:
            result = ingest_one(conn, job.model_dump())
            results.append(result)
    return {"results": results}


@app.post("/internal/reindex")
def reindex_start():
    return reindex.start()


@app.get("/internal/reindex")
def reindex_status():
    return reindex.status()


@app.get("/internal/health")
def health():
    return {"ok": True}
