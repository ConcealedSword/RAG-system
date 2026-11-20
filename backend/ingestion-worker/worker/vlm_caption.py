import base64
import os

import httpx

OLLAMA_BASE_URL = os.environ["OLLAMA_BASE_URL"]
DEFAULT_VLM_MODEL = os.environ.get("VLM_MODEL", "minicpm-v")


def get_vlm_model() -> str:
    """The captioning model chosen in the app's settings (app_settings table),
    read fresh on every call so a switch takes effect without a restart.
    Falls back to the VLM_MODEL env var if nothing has been chosen yet or the
    database can't be read."""
    try:
        from .db import get_connection

        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT value FROM app_settings WHERE key = 'vlm_model'")
                row = cur.fetchone()
        if row:
            value = row["value"] if isinstance(row, dict) else row[0]
            if isinstance(value, str) and value:
                return value
    except Exception:  # noqa: BLE001
        pass
    return DEFAULT_VLM_MODEL

CAPTION_PROMPT = (
    "Describe this image in 1-3 sentences, focused on any text, diagrams, "
    "charts, or technical content visible. Be factual and concise."
)


def caption_image(image_bytes: bytes) -> tuple[str | None, str]:
    """Returns (caption_text, model_name). caption_text is None if
    captioning failed — the image still gets a CLIP embedding regardless,
    per the product spec's edge case for images with no readable content."""
    model = get_vlm_model()
    b64 = base64.b64encode(image_bytes).decode("ascii")
    try:
        resp = httpx.post(
            f"{OLLAMA_BASE_URL}/api/generate",
            json={
                "model": model,
                "prompt": CAPTION_PROMPT,
                "images": [b64],
                "stream": False,
            },
            timeout=180,  # first call after a while can be slow: cold model load
        )
        resp.raise_for_status()
        caption = resp.json().get("response", "").strip()
        return (caption or None), model
    except Exception:  # noqa: BLE001
        return None, model
