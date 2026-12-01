import json
import os

import httpx
from fastapi import APIRouter, BackgroundTasks, HTTPException
from pydantic import BaseModel

from ..db import get_connection
from ..event_log import log_system_event

router = APIRouter(prefix="/settings", tags=["settings"])

from .. import ai_provider

INGESTION_WORKER_URL = os.environ.get("INGESTION_WORKER_URL", "http://ingestion-worker:8000")
DEFAULT_VLM = ai_provider.DEFAULT_VLM

# Used only when Ollama doesn't report capabilities for a model.
VISION_NAME_HINTS = ("minicpm-v", "llava", "bakllava", "moondream", "vision", "-vl", "vl:", "gemma3", "granite3.2-vision")
EMBEDDING_ONLY_PREFIXES = ("bge-m3", "nomic-embed-text")

_reingest_state = {"running": False, "total": 0, "done": 0, "last_error": None}


def _norm(name: str) -> str:
    """'minicpm-v:latest' and 'minicpm-v' are the same model."""
    return name[: -len(":latest")] if name.endswith(":latest") else name


def get_current_vlm() -> str:
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT value FROM app_settings WHERE key = %s", (ai_provider.VLM_SETTING_KEY,))
            row = cur.fetchone()
    if row and isinstance(row["value"], str) and row["value"]:
        return _norm(row["value"])
    return _norm(DEFAULT_VLM)


def _is_vision_model(name: str) -> bool:
    if ai_provider.IS_OPENAI:
        return True  # the OpenAI model list is already limited to chat models, which read pictures
    if name.startswith(EMBEDDING_ONLY_PREFIXES):
        return False
    try:
        resp = httpx.post(f"{ai_provider.OLLAMA_URL}/api/show", json={"model": name}, timeout=5)
        resp.raise_for_status()
        caps = resp.json().get("capabilities")
        if isinstance(caps, list):
            return "vision" in caps
    except Exception:  # noqa: BLE001
        pass
    lowered = name.lower()
    return any(h in lowered for h in VISION_NAME_HINTS)


def _vision_models() -> list[str]:
    names = ai_provider.openai_chat_models() if ai_provider.IS_OPENAI else ai_provider.ollama_model_names()
    seen, result = set(), []
    for n in names:
        if _is_vision_model(n) and _norm(n) not in seen:
            seen.add(_norm(n))
            result.append(_norm(n))
    return result


def _stale_documents(current_model: str) -> list[dict]:
    """Active documents that have at least one image captioned by a model
    other than the current one (or never captioned successfully)."""
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT DISTINCT d.id, d.source_path, d.file_type
                FROM documents d JOIN images i ON i.document_id = d.id
                WHERE d.status = 'active'
                  AND (regexp_replace(COALESCE(i.caption_model, ''), ':latest$', '') IS DISTINCT FROM %s)
                ORDER BY d.source_path
                """,
                (current_model,),
            )
            return [dict(r) for r in cur.fetchall()]


def _status_payload() -> dict:
    current = get_current_vlm()
    try:
        available = _vision_models()
        ollama_error = None
    except Exception as exc:  # noqa: BLE001
        available, ollama_error = [], str(exc)
    if current not in available:
        available = [current, *available]
    stale = _stale_documents(current)
    return {
        "current_model": current,
        "available_models": available,
        "ollama_error": ollama_error,
        "stale_document_count": len(stale),
        "stale_documents": [s["source_path"] for s in stale[:20]],
        "reingest": dict(_reingest_state),
    }


@router.get("/vlm")
def get_vlm_settings():
    return _status_payload()


class SetVlmRequest(BaseModel):
    model: str


@router.post("/vlm")
def set_vlm_model(req: SetVlmRequest):
    """Switches the image-captioning model used for FUTURE ingestion. Images
    already captioned keep their old captions until their documents are
    re-ingested; the response says how many documents that affects so the UI
    can offer the re-ingestion prompt."""
    previous = get_current_vlm()
    try:
        allowed = _vision_models()
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=502, detail="Could not reach the AI provider to check the model list.") from exc
    req.model = _norm(req.model)
    if req.model not in allowed:
        raise HTTPException(status_code=400, detail=f"'{req.model}' is not an installed image-capable model.")

    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO app_settings (key, value) VALUES (%s, %s)
                ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()
                """,
                (ai_provider.VLM_SETTING_KEY, json.dumps(req.model)),
            )
    if previous != req.model:
        log_system_event("model_switch", "api", {"kind": "vlm", "from": previous, "to": req.model})
    return _status_payload()


def _run_reingest(jobs: list[dict]) -> None:
    _reingest_state.update(running=True, total=len(jobs), done=0, last_error=None)
    try:
        for job in jobs:
            try:
                resp = httpx.post(f"{INGESTION_WORKER_URL}/internal/ingest", json={"jobs": [job]}, timeout=900)
                resp.raise_for_status()
            except Exception as exc:  # noqa: BLE001
                _reingest_state["last_error"] = f"{job['source_path']}: {exc}"
                log_system_event("error", "api", {"where": "vlm_reingest", "file": job["source_path"], "message": str(exc)})
            _reingest_state["done"] += 1
    finally:
        _reingest_state["running"] = False
        log_system_event("other", "api", {"action": "vlm_reingest_finished", "total": len(jobs), "done": _reingest_state["done"]})


@router.post("/vlm/reingest")
def reingest_for_new_vlm(background: BackgroundTasks):
    """Re-ingests every active document whose images were captioned by a
    different model, so they get fresh captions from the current one. Runs in
    the background; poll GET /settings/vlm for progress."""
    if _reingest_state["running"]:
        raise HTTPException(status_code=409, detail="A re-ingestion is already running.")
    stale = _stale_documents(get_current_vlm())
    jobs = [
        {"source_path": s["source_path"], "file_type": s["file_type"], "document_id": str(s["id"])}
        for s in stale
    ]
    if not jobs:
        return {"started": 0}
    log_system_event("other", "api", {"action": "vlm_reingest_started", "count": len(jobs), "model": get_current_vlm()})
    background.add_task(_run_reingest, jobs)
    return {"started": len(jobs)}
