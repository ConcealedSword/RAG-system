"""Periodic health checks, so the Health page can show a real history.

Every HEALTH_INTERVAL_SECONDS (default 60) each service is checked once and
the result (pass/fail + how long it took) is stored in `health_checks`. Rows
older than 3 days are pruned. Runs in a daemon thread started at API startup;
a failure here can never affect the API itself.
"""
import os
import threading
import time

from .db import get_connection

INTERVAL = int(os.environ.get("HEALTH_INTERVAL_SECONDS", "60"))
KEEP_DAYS = 3
SERVICES = ["postgres", "qdrant", "blob_store", "ollama", "drive_mount"]


def _run_checks() -> list[tuple[str, bool, int]]:
    # Imported lazily: main.py defines the checks and imports this module.
    from . import main

    checks = {
        "postgres": main.check_postgres,
        "qdrant": main.check_qdrant,
        "blob_store": main.check_blob_store,
        "ollama": main.check_ollama,
        "drive_mount": main.check_drive_mount,
    }
    out = []
    for name, fn in checks.items():
        started = time.monotonic()
        try:
            ok = bool(fn().get("ok"))
        except Exception:  # noqa: BLE001
            ok = False
        out.append((name, ok, int((time.monotonic() - started) * 1000)))
    return out


def record_once() -> None:
    rows = _run_checks()
    with get_connection() as conn:
        with conn.cursor() as cur:
            for name, ok, ms in rows:
                cur.execute(
                    "INSERT INTO health_checks (service, ok, latency_ms) VALUES (%s, %s, %s)",
                    (name, ok, ms),
                )
            cur.execute("DELETE FROM health_checks WHERE created_at < now() - interval '%s days'" % KEEP_DAYS)


def _loop() -> None:
    time.sleep(5)  # let the API finish starting
    while True:
        try:
            record_once()
        except Exception as exc:  # noqa: BLE001
            print(f"[health_monitor] check failed: {exc}")
        time.sleep(INTERVAL)


def start() -> None:
    threading.Thread(target=_loop, name="health-monitor", daemon=True).start()


def history(limit: int = 40) -> dict:
    limit = max(1, min(limit, 200))
    out = {}
    with get_connection() as conn:
        with conn.cursor() as cur:
            for svc in SERVICES:
                cur.execute(
                    "SELECT created_at, ok, latency_ms FROM health_checks WHERE service = %s "
                    "ORDER BY created_at DESC LIMIT %s",
                    (svc, limit),
                )
                rows = list(reversed(cur.fetchall()))
                out[svc] = [{"t": r["created_at"], "ok": r["ok"], "ms": r["latency_ms"]} for r in rows]
    return {"interval_seconds": INTERVAL, "services": out}
