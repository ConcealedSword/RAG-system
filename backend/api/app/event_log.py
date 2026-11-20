import json

from .db import get_connection


def log_system_event(event_type: str, component: str, detail: dict | None = None) -> None:
    """Writes one row to system_events. Never raises: logging must not be
    able to break the action being logged."""
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    "INSERT INTO system_events (event_type, component, detail) VALUES (%s, %s, %s)",
                    (event_type, component, json.dumps(detail or {}, default=str)),
                )
    except Exception as exc:  # noqa: BLE001
        print(f"[event_log] failed to write system event: {exc}")
