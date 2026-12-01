import os

import httpx
from fastapi import APIRouter, HTTPException

from .. import ai_provider

router = APIRouter(prefix="/ai", tags=["ai"])

INGESTION_WORKER_URL = os.environ.get("INGESTION_WORKER_URL", "http://ingestion-worker:8000")


def _worker(method: str, timeout: float = 15) -> dict:
    try:
        resp = httpx.request(method, f"{INGESTION_WORKER_URL}/internal/reindex", timeout=timeout)
        resp.raise_for_status()
        return resp.json()
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail="Could not reach the ingestion worker.") from exc


@router.get("/provider")
def provider_info():
    """Which AI provider is active, and whether the search index matches its embedding model.
    Never returns the API key, only whether one is set."""
    info = ai_provider.describe()
    info["key_set"] = bool(ai_provider.OPENAI_API_KEY) if ai_provider.IS_OPENAI else None
    index = _worker("GET")
    info["index"] = {
        "ready": index["ready"], "points": index["points"], "chunks": index["chunks"],
        "reindex": {k: index[k] for k in ("running", "total", "done", "error")},
    }
    return info


@router.post("/reindex")
def reindex():
    """Re-embeds all stored passages with the current provider's embedding model."""
    return _worker("POST")
