import base64
import os

import httpx

OLLAMA_BASE_URL = os.environ["OLLAMA_BASE_URL"]
VLM_MODEL = os.environ.get("VLM_MODEL", "minicpm-v")

CAPTION_PROMPT = (
    "Describe this image in 1-3 sentences, focused on any text, diagrams, "
    "charts, or technical content visible. Be factual and concise."
)


def caption_image(image_bytes: bytes) -> tuple[str | None, str]:
    """Returns (caption_text, model_name). caption_text is None if
    captioning failed — the image still gets a CLIP embedding regardless,
    per the product spec's edge case for images with no readable content."""
    b64 = base64.b64encode(image_bytes).decode("ascii")
    try:
        resp = httpx.post(
            f"{OLLAMA_BASE_URL}/api/generate",
            json={
                "model": VLM_MODEL,
                "prompt": CAPTION_PROMPT,
                "images": [b64],
                "stream": False,
            },
            timeout=180,  # first call after a while can be slow: cold model load
        )
        resp.raise_for_status()
        caption = resp.json().get("response", "").strip()
        return (caption or None), VLM_MODEL
    except Exception:  # noqa: BLE001
        return None, VLM_MODEL
