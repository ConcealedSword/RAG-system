import json
import os

from fastapi import FastAPI
from pydantic import BaseModel

from .db import get_connection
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


@app.post("/internal/ingest")
def ingest(body: IngestRequest):
    results = []
    with get_connection() as conn:
        for job in body.jobs:
            result = ingest_one(conn, job.model_dump())
            results.append(result)
    return {"results": results}


@app.get("/internal/health")
def health():
    return {"ok": True}
