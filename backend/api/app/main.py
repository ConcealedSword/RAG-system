import os

import httpx
import psycopg
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from minio import Minio
from qdrant_client import QdrantClient

from . import health_monitor
from .event_log import log_system_event
from .routers import chat, images, ingestion, logs, map as map_router, retrieval, settings

app = FastAPI(title="RAG System API")
app.include_router(ingestion.router)
app.include_router(retrieval.router)
app.include_router(chat.router)
app.include_router(chat.feedback_router)
app.include_router(images.router)
app.include_router(settings.router)
app.include_router(logs.router)
app.include_router(map_router.router)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
def on_startup():
    log_system_event("startup", "api", {"version": "v1.0"})
    health_monitor.start()


def _postgres_dsn() -> str:
    return (
        f"host={os.environ['POSTGRES_HOST']} "
        f"port={os.environ['POSTGRES_PORT']} "
        f"user={os.environ['POSTGRES_USER']} "
        f"password={os.environ['POSTGRES_PASSWORD']} "
        f"dbname={os.environ['POSTGRES_DB']}"
    )


def check_postgres() -> dict:
    try:
        with psycopg.connect(_postgres_dsn(), connect_timeout=3) as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT count(*) FROM documents")
                cur.fetchone()
        return {"ok": True}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def check_qdrant() -> dict:
    try:
        client = QdrantClient(
            host=os.environ["QDRANT_HOST"],
            port=int(os.environ["QDRANT_PORT"]),
            timeout=3,
        )
        client.get_collections()
        return {"ok": True}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def check_blob_store() -> dict:
    try:
        client = Minio(
            os.environ["MINIO_ENDPOINT"],
            access_key=os.environ["MINIO_ROOT_USER"],
            secret_key=os.environ["MINIO_ROOT_PASSWORD"],
            secure=False,
        )
        bucket = os.environ["MINIO_BUCKET"]
        if not client.bucket_exists(bucket):
            client.make_bucket(bucket)
        return {"ok": True}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def check_ollama() -> dict:
    try:
        base_url = os.environ["OLLAMA_BASE_URL"]
        resp = httpx.get(f"{base_url}/api/tags", timeout=3)
        resp.raise_for_status()
        models = [m["name"] for m in resp.json().get("models", [])]
        return {"ok": True, "models": models}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def check_drive_mount() -> dict:
    target = os.environ.get("DRIVE_MOUNT_TARGET", "/mnt/drive")
    try:
        entries = os.listdir(target)
        return {"ok": True, "mount": target, "entry_count": len(entries)}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


@app.get("/health/history")
def health_history(limit: int = 40):
    return health_monitor.history(limit)


@app.get("/health")
def health():
    checks = {
        "postgres": check_postgres(),
        "qdrant": check_qdrant(),
        "blob_store": check_blob_store(),
        "ollama": check_ollama(),
        "drive_mount": check_drive_mount(),
    }
    checks["overall_ok"] = all(c["ok"] for c in checks.values())
    return checks
