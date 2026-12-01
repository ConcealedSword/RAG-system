from . import ai_provider

DEFAULT_VLM_MODEL = ai_provider.DEFAULT_VLM


def get_vlm_model() -> str:
    """The captioning model chosen in the app's settings (app_settings table),
    read fresh on every call so a switch takes effect without a restart.
    Falls back to the VLM_MODEL env var if nothing has been chosen yet or the
    database can't be read."""
    try:
        from .db import get_connection

        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT value FROM app_settings WHERE key = %s", (ai_provider.VLM_SETTING_KEY,))
                row = cur.fetchone()
        if row:
            value = row["value"] if isinstance(row, dict) else row[0]
            if isinstance(value, str) and value:
                return value
    except Exception:  # noqa: BLE001
        pass
    return DEFAULT_VLM_MODEL

def caption_image(image_bytes: bytes) -> tuple[str | None, str]:
    """Returns (caption_text, model_name). caption_text is None if
    captioning failed — the image still gets a CLIP embedding regardless,
    per the product spec's edge case for images with no readable content."""
    model = get_vlm_model()
    try:
        caption = ai_provider.caption(image_bytes, model)
        return (caption or None), model
    except Exception:  # noqa: BLE001
        return None, model
