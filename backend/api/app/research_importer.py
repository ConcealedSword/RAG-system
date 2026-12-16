"""Automatically queue only Research Assistant exports, without changing other paths."""
import os
import re
import threading
import time
from pathlib import Path

import httpx

from .db import get_connection
from .ingestion_scan import compute_content_hash
from .path_utils import DRIVE_MOUNT_SOURCE, host_to_container_path

INTERVAL = 60
RETRY_SECONDS = 300
WORKER_URL = os.environ.get("INGESTION_WORKER_URL", "http://ingestion-worker:8000")
_source = DRIVE_MOUNT_SOURCE.replace("/", "\\").rstrip("\\")
_projects = _source if _source.lower().endswith("\\personal projects") else _source + "\\Personal Projects"
HOST_FOLDER = _projects + "\\AI Notes\\Research"
_last_queued = {}


def import_once():
    folder = Path(host_to_container_path(HOST_FOLDER))
    if not folder.is_dir():
        return 0
    progress = httpx.get(f"{WORKER_URL}/internal/progress", timeout=10)
    progress.raise_for_status()
    if progress.json().get("active"):
        return 0
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute("INSERT INTO registered_paths (host_path) VALUES (%s) ON CONFLICT (host_path) DO NOTHING", (HOST_FOLDER,))
            cur.execute("SELECT id, source_path, content_hash, status FROM documents")
            existing = {row["source_path"].replace('/', '\\').lower(): row for row in cur.fetchall()}
    jobs = []
    now = time.monotonic()
    for file in sorted(folder.glob("*.md")):
        if file.is_symlink() or not file.is_file():
            continue
        source = HOST_FOLDER + "\\" + file.name
        old = existing.get(source.lower())
        # Preserve the existing indexed document when a legacy export receives
        # its topic-based name. Match the unique history id and content hash.
        match = re.search(r" -- (\d{8}-\d{6}-[0-9a-f]{8})\.md$", file.name)
        legacy_source = HOST_FOLDER + "\\" + match.group(1) + ".md" if match else None
        legacy = existing.get(legacy_source.lower()) if legacy_source else None
        if (old is None and legacy and legacy["status"] == "active" and
                not (folder / (match.group(1) + ".md")).exists() and
                legacy["content_hash"] == compute_content_hash(str(file))):
            with get_connection() as conn:
                with conn.cursor() as cur:
                    cur.execute("UPDATE documents SET source_path = %s WHERE id = %s AND source_path = %s AND content_hash = %s",
                                (source, legacy["id"], legacy["source_path"], legacy["content_hash"]))
                    if cur.rowcount:
                        old = legacy
        if old and (old["status"] in ("disabled", "removed") or
                    (old["status"] == "active" and old["content_hash"] == compute_content_hash(str(file)))):
            continue
        if now - _last_queued.get(source, -RETRY_SECONDS) < RETRY_SECONDS:
            continue
        jobs.append({"source_path": source, "file_type": "md",
                     "document_id": str(old["id"]) if old and old["status"] == "active" else None})
        if len(jobs) >= 20:
            break
    if not jobs:
        return 0
    response = httpx.post(f"{WORKER_URL}/internal/ingest_async", json={"jobs": jobs}, timeout=30)
    response.raise_for_status()
    for job in jobs:
        _last_queued[job["source_path"]] = now
    return len(jobs)


def _loop():
    while True:
        try:
            import_once()
        except Exception as exc:
            print(f"[research_importer] {exc}", flush=True)
        time.sleep(INTERVAL)


def start():
    threading.Thread(target=_loop, name="research-importer", daemon=True).start()
