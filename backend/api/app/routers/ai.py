import os

import httpx
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from .. import ai_provider
from ..event_log import log_system_event

router = APIRouter(prefix="/ai", tags=["ai"])

INGESTION_WORKER_URL = os.environ.get("INGESTION_WORKER_URL", "http://ingestion-worker:8000")
CHOICES = ("ollama", "portable-ollama", "openai")


def _worker(method: str, path: str, timeout: float = 15) -> dict:
    try:
        resp = httpx.request(method, f"{INGESTION_WORKER_URL}{path}", timeout=timeout)
        resp.raise_for_status()
        return resp.json()
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail="Could not reach the ingestion worker.") from exc


@router.get("/provider")
def provider_info():
    """Which AI provider is active, and whether the search index matches its embedding model.
    Never returns the API key, only whether one is set."""
    info = ai_provider.describe()
    info["key_set"] = bool(ai_provider.OPENAI_API_KEY) if ai_provider.is_openai() else None
    index = _worker("GET", "/internal/reindex")
    info["index"] = {
        "ready": index["ready"], "points": index["points"], "chunks": index["chunks"],
        "reindex": {k: index[k] for k in ("running", "total", "done", "error")},
    }
    return info


@router.get("/providers")
def list_providers():
    """Checks each choice right now (is Ollama running, how many models, is the key accepted).
    This is the 'rescan' behind the provider picker."""
    return {"active": ai_provider.provider(), "choices": [ai_provider.probe(n) for n in CHOICES]}


class SetProviderRequest(BaseModel):
    provider: str


@router.post("/provider")
def set_provider(req: SetProviderRequest):
    """Switches the AI provider. Refused while files are being ingested or re-indexed, so vectors
    from two embedding models are never mixed."""
    if req.provider not in CHOICES:
        raise HTTPException(status_code=400, detail="Choose ollama, portable-ollama or openai.")
    if req.provider == "openai" and not ai_provider.OPENAI_API_KEY:
        raise HTTPException(status_code=400, detail="No OpenAI key found. Put OPENAI_API_KEY in .env.openai and restart the stack.")

    previous = ai_provider.provider()
    if req.provider == previous or (previous == "legacy" and req.provider == "ollama"):
        return provider_info()

    progress = _worker("GET", "/internal/progress")
    if progress.get("active"):
        raise HTTPException(status_code=409, detail="Files are being ingested right now. Wait for that to finish, then switch.")
    if _worker("GET", "/internal/reindex").get("running"):
        raise HTTPException(status_code=409, detail="A re-index is running. Wait for it to finish, then switch.")

    ai_provider.set_provider(req.provider)
    log_system_event("model_switch", "api", {"kind": "ai_provider", "from": previous, "to": req.provider})
    return provider_info()


@router.post("/reindex")
def reindex():
    """Re-embeds all stored passages with the current provider's embedding model."""
    return _worker("POST", "/internal/reindex")
