import json
import os

import httpx
from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel

from ..db import get_connection
from ..event_log import log_system_event
from ..ingestion_scan import SUPPORTED_EXTENSIONS, container_path_to_host, run_scan
from ..path_utils import DRIVE_MOUNT_SOURCE, DRIVE_MOUNT_TARGET, PathOutsideMountError, host_to_container_path
from ..blob_store import delete_images
from ..preview import PreviewConversionError, get_preview_pdf_path
from ..qdrant_store import delete_chunk_vectors, delete_image_vectors

router = APIRouter(prefix="/ingestion", tags=["ingestion"])

INGESTION_WORKER_URL = os.environ.get("INGESTION_WORKER_URL", "http://ingestion-worker:8000")


def _log_event(conn, event_type: str, file_path: str | None, detail: dict) -> None:
    with conn.cursor() as cur:
        cur.execute(
            "INSERT INTO ingestion_events (event_type, file_path, detail) VALUES (%s, %s, %s)",
            (event_type, file_path, json.dumps(detail, default=str)),
        )


class RegisterPathRequest(BaseModel):
    path: str


class ApproveDecision(BaseModel):
    source_path: str
    action: str  # "approve" | "decline"


class DeletedFileDecision(BaseModel):
    source_path: str
    action: str  # "remove" | "keep"


class ApproveRequest(BaseModel):
    scan_id: str
    approve_all: bool = False
    decisions: list[ApproveDecision] = []
    deleted_decisions: list[DeletedFileDecision] = []


@router.post("/paths")
def register_path(body: RegisterPathRequest):
    host_path = body.path.strip()
    try:
        container_path = host_to_container_path(host_path)
    except PathOutsideMountError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    if not os.path.exists(container_path):
        raise HTTPException(status_code=400, detail=f"Path does not exist or is unreadable: {host_path}")

    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO registered_paths (host_path)
                VALUES (%s)
                ON CONFLICT (host_path) DO NOTHING
                RETURNING id, host_path, created_at
                """,
                (host_path,),
            )
            row = cur.fetchone()
            newly_registered = row is not None
            if row is None:
                cur.execute(
                    "SELECT id, host_path, created_at FROM registered_paths WHERE host_path = %s",
                    (host_path,),
                )
                row = cur.fetchone()
    if newly_registered:
        log_system_event("other", "api", {"action": "path_registered", "host_path": host_path})
    return row


@router.get("/browse")
def browse(path: str | None = None):
    """Server-side directory listing for the in-app path picker. A real
    native file-picker can't be used here: browsers never expose absolute
    OS paths to JS for security reasons, but this app registers paths by
    their real host path (the ingestion-worker reads files directly from
    the bind mount, not from a browser upload) — so the picker instead
    walks the same mount the backend already has access to."""
    host_path = (path or DRIVE_MOUNT_SOURCE).strip()
    try:
        container_path = host_to_container_path(host_path)
    except PathOutsideMountError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    if not os.path.isdir(container_path):
        raise HTTPException(status_code=400, detail=f"Not a directory: {host_path}")

    entries = []
    try:
        with os.scandir(container_path) as it:
            for entry in it:
                if entry.is_dir(follow_symlinks=False):
                    entries.append({"name": entry.name, "host_path": container_path_to_host(
                        entry.path.replace("\\", "/"), DRIVE_MOUNT_TARGET, DRIVE_MOUNT_SOURCE
                    ), "is_dir": True, "supported": True})
                else:
                    ext = os.path.splitext(entry.name)[1].lower()
                    entries.append({"name": entry.name, "host_path": container_path_to_host(
                        entry.path.replace("\\", "/"), DRIVE_MOUNT_TARGET, DRIVE_MOUNT_SOURCE
                    ), "is_dir": False, "supported": ext in SUPPORTED_EXTENSIONS})
    except PermissionError as exc:
        raise HTTPException(status_code=400, detail=f"Cannot read directory: {exc}")

    entries.sort(key=lambda e: (not e["is_dir"], e["name"].lower()))

    normalized = host_path.replace("/", "\\").rstrip("\\")
    normalized_root = DRIVE_MOUNT_SOURCE.replace("/", "\\").rstrip("\\")
    parent = None
    if normalized.lower() != normalized_root.lower():
        parent = normalized.rsplit("\\", 1)[0] or normalized_root

    return {"path": normalized, "parent": parent, "entries": entries}


@router.get("/paths")
def list_paths():
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT id, host_path, created_at FROM registered_paths ORDER BY created_at")
            return cur.fetchall()


@router.delete("/paths/{path_id}")
def remove_path(path_id: str):
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute("DELETE FROM registered_paths WHERE id = %s RETURNING id, host_path", (path_id,))
            row = cur.fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Registered path not found")
    log_system_event("other", "api", {"action": "path_removed", "host_path": row["host_path"]})
    return {"deleted": True}


@router.get("/documents")
def list_documents():
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, source_path, file_type, status, last_error, content_hash, size_bytes, last_modified, ingested_at
                FROM documents
                ORDER BY ingested_at DESC
                """
            )
            return cur.fetchall()


@router.get("/documents/{document_id}/chunks")
def list_document_chunks(document_id: str, page: int = 1, page_size: int = 20):
    if page < 1:
        raise HTTPException(status_code=400, detail="page must be >= 1")
    if not (1 <= page_size <= 200):
        raise HTTPException(status_code=400, detail="page_size must be between 1 and 200")

    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT id FROM documents WHERE id = %s", (document_id,))
            if cur.fetchone() is None:
                raise HTTPException(status_code=404, detail="Document not found")

            cur.execute("SELECT count(*) AS total FROM chunks WHERE document_id = %s", (document_id,))
            total = cur.fetchone()["total"]

            cur.execute(
                """
                SELECT id, chunk_text, chunk_type, page_or_slide_number, overlap_with_prev, chunk_index
                FROM chunks
                WHERE document_id = %s
                ORDER BY chunk_index ASC, id ASC
                LIMIT %s OFFSET %s
                """,
                (document_id, page_size, (page - 1) * page_size),
            )
            chunks = cur.fetchall()

    return {
        "total": total,
        "page": page,
        "page_size": page_size,
        "chunks": chunks,
    }


@router.get("/documents/{document_id}/preview")
def preview_document(document_id: str):
    """Returns a PDF for in-browser preview: the raw file itself if it's
    already a PDF, or a LibreOffice-converted (and cached) PDF for
    docx/pptx/xlsx/csv. Standalone images have no PDF preview — the
    frontend renders those directly as an image instead of calling this."""
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT source_path, file_type, content_hash FROM documents WHERE id = %s",
                (document_id,),
            )
            row = cur.fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Document not found")

    if row["file_type"] == "image":
        raise HTTPException(status_code=400, detail="Standalone images have no PDF preview; fetch the file directly")

    try:
        container_path = host_to_container_path(row["source_path"])
    except PathOutsideMountError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc

    if not os.path.exists(container_path):
        raise HTTPException(status_code=404, detail="Source file is missing on disk")

    try:
        pdf_path = get_preview_pdf_path(container_path, row["file_type"], row["content_hash"])
    except PreviewConversionError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc

    return FileResponse(pdf_path, media_type="application/pdf")


TEXT_PREVIEW_TYPES = {"md", "txt"}
TEXT_PREVIEW_MAX_BYTES = 2_000_000


@router.get("/documents/{document_id}/text")
def get_document_text(document_id: str, chunk_id: str | None = None):
    """The text of a .md / .txt file, so the viewer can draw it as a proper page (headings, tables,
    code) instead of a converted PDF. Optionally returns one chunk's text for highlighting."""
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT source_path, file_type FROM documents WHERE id = %s", (document_id,))
            row = cur.fetchone()
            chunk_text = None
            if chunk_id:
                cur.execute("SELECT chunk_text FROM chunks WHERE id = %s AND document_id = %s", (chunk_id, document_id))
                c = cur.fetchone()
                chunk_text = c["chunk_text"] if c else None
    if row is None:
        raise HTTPException(status_code=404, detail="Document not found")
    if row["file_type"] not in TEXT_PREVIEW_TYPES:
        raise HTTPException(status_code=400, detail="Only .md and .txt files are shown as text")
    try:
        container_path = host_to_container_path(row["source_path"])
    except PathOutsideMountError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc
    if not os.path.exists(container_path):
        raise HTTPException(status_code=404, detail="Source file is missing on disk")
    with open(container_path, "rb") as fh:
        raw = fh.read(TEXT_PREVIEW_MAX_BYTES + 1)
    truncated = len(raw) > TEXT_PREVIEW_MAX_BYTES
    text = raw[:TEXT_PREVIEW_MAX_BYTES].decode("utf-8-sig", errors="replace")
    return {"text": text, "file_type": row["file_type"], "truncated": truncated, "chunk_text": chunk_text}


@router.get("/documents/{document_id}/raw")
def get_raw_document(document_id: str):
    """Streams the original source file as-is, straight from the bind
    mount. Used for standalone images (which have no PDF preview) and as
    the target of the ingestion page's "Open" action."""
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT source_path, file_type FROM documents WHERE id = %s", (document_id,))
            row = cur.fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Document not found")

    try:
        container_path = host_to_container_path(row["source_path"])
    except PathOutsideMountError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc

    if not os.path.exists(container_path):
        raise HTTPException(status_code=404, detail="Source file is missing on disk")

    return FileResponse(container_path)


@router.get("/documents/{document_id}/highlight")
def get_highlight_region(document_id: str, chunk_id: str | None = None, image_id: str | None = None):
    """Returns where to draw the citation highlight overlay for a given
    chunk or image: the page/slide number, and a bounding_box when one is
    known (images only today — see project log for why text/table chunks
    only support page-level highlighting, not a precise in-page region)."""
    if not chunk_id and not image_id:
        raise HTTPException(status_code=400, detail="chunk_id or image_id is required")

    with get_connection() as conn:
        with conn.cursor() as cur:
            if image_id:
                cur.execute(
                    "SELECT document_id, page_or_slide_number, bounding_box FROM images WHERE id = %s",
                    (image_id,),
                )
            else:
                cur.execute(
                    "SELECT document_id, page_or_slide_number, bounding_box, chunk_type FROM chunks WHERE id = %s",
                    (chunk_id,),
                )
            row = cur.fetchone()

    if row is None or str(row["document_id"]) != document_id:
        raise HTTPException(status_code=404, detail="Chunk or image not found for this document")

    return {
        "page_or_slide_number": row["page_or_slide_number"],
        "bounding_box": row["bounding_box"],
    }


@router.post("/documents/{document_id}/disable")
def disable_document(document_id: str):
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT source_path, status FROM documents WHERE id = %s", (document_id,))
            row = cur.fetchone()
            if row is None:
                raise HTTPException(status_code=404, detail="Document not found")
            if row["status"] != "active":
                raise HTTPException(
                    status_code=400,
                    detail=f"Cannot disable a document with status '{row['status']}' (must be 'active')",
                )
            cur.execute(
                "UPDATE documents SET status = 'disabled' WHERE id = %s RETURNING id, status",
                (document_id,),
            )
            result = cur.fetchone()
        _log_event(conn, "disabled", row["source_path"], {"document_id": document_id})
        return result


@router.post("/documents/{document_id}/enable")
def enable_document(document_id: str):
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT source_path, status FROM documents WHERE id = %s", (document_id,))
            row = cur.fetchone()
            if row is None:
                raise HTTPException(status_code=404, detail="Document not found")
            if row["status"] != "disabled":
                raise HTTPException(
                    status_code=400,
                    detail=f"Cannot enable a document with status '{row['status']}' (must be 'disabled')",
                )
            cur.execute(
                "UPDATE documents SET status = 'active' WHERE id = %s RETURNING id, status",
                (document_id,),
            )
            result = cur.fetchone()
        _log_event(conn, "enabled", row["source_path"], {"document_id": document_id})
        return result


def _remove_embeddings_for_document(conn, document_id: str, source_path: str, event_type: str = "embeddings_removed") -> dict:
    """Shared by the manual 'remove embeddings' endpoint and the
    deleted-file 'remove' choice from feature 4.3 — permanently deletes a
    document's chunks/images/vectors/blobs and sets status='removed'.
    Vectors/blobs are deleted only after Postgres confirms the rows are
    gone, consistent with this project's "new state confirmed before old
    state torn down" ordering used elsewhere (here there's no "new" state,
    so Postgres-then-downstream is simply the safer order to fail in)."""
    with conn.cursor() as cur:
        cur.execute("SELECT id FROM chunks WHERE document_id = %s", (document_id,))
        chunk_ids = [str(r["id"]) for r in cur.fetchall()]
        cur.execute("SELECT id, blob_path FROM images WHERE document_id = %s", (document_id,))
        image_rows = cur.fetchall()
        image_ids = [str(r["id"]) for r in image_rows]
        blob_paths = [r["blob_path"] for r in image_rows]

        cur.execute("DELETE FROM chunks WHERE document_id = %s", (document_id,))
        cur.execute("DELETE FROM images WHERE document_id = %s", (document_id,))
        cur.execute(
            "UPDATE documents SET status = 'removed', last_error = NULL WHERE id = %s",
            (document_id,),
        )
    _log_event(
        conn,
        event_type,
        source_path,
        {"document_id": document_id, "chunk_count": len(chunk_ids), "image_count": len(image_ids)},
    )

    delete_chunk_vectors(chunk_ids)
    delete_image_vectors(image_ids)
    delete_images(blob_paths)

    return {"removed": True, "chunk_count": len(chunk_ids), "image_count": len(image_ids)}


@router.delete("/documents/{document_id}/embeddings")
def remove_document_embeddings(document_id: str):
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT source_path, status FROM documents WHERE id = %s", (document_id,))
            row = cur.fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail="Document not found")
        if row["status"] == "removed":
            raise HTTPException(status_code=400, detail="Document embeddings already removed")

        return _remove_embeddings_for_document(conn, document_id, row["source_path"])


@router.delete("/documents/{document_id}")
def delete_document(document_id: str):
    """Hard-deletes the documents row itself. Safe to call regardless of
    prior state — cleans up any leftover chunks/images/vectors first — but
    the UI only exposes this once status is already 'removed', so the
    intended flow is: remove embeddings, then delete the row."""
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT source_path FROM documents WHERE id = %s", (document_id,))
            row = cur.fetchone()
            if row is None:
                raise HTTPException(status_code=404, detail="Document not found")

            cur.execute("SELECT id FROM chunks WHERE document_id = %s", (document_id,))
            chunk_ids = [str(r["id"]) for r in cur.fetchall()]
            cur.execute("SELECT id, blob_path FROM images WHERE document_id = %s", (document_id,))
            image_rows = cur.fetchall()
            image_ids = [str(r["id"]) for r in image_rows]
            blob_paths = [r["blob_path"] for r in image_rows]

            cur.execute("DELETE FROM chunks WHERE document_id = %s", (document_id,))
            cur.execute("DELETE FROM images WHERE document_id = %s", (document_id,))
            cur.execute("DELETE FROM documents WHERE id = %s", (document_id,))
        _log_event(conn, "document_deleted", row["source_path"], {"document_id": document_id})

    delete_chunk_vectors(chunk_ids)
    delete_image_vectors(image_ids)
    delete_images(blob_paths)

    return {"deleted": True}


@router.post("/scan")
def scan():
    with get_connection() as conn:
        result = run_scan(conn)
        with conn.cursor() as cur:
            cur.execute(
                "INSERT INTO ingestion_scans (result) VALUES (%s) RETURNING id, created_at",
                (json.dumps(result, default=str),),
            )
            scan_row = cur.fetchone()
            cur.execute(
                "INSERT INTO ingestion_events (event_type, detail) VALUES ('scan', %s)",
                (
                    json.dumps(
                        {
                            "scan_id": str(scan_row["id"]),
                            "new_count": len(result["new"]),
                            "modified_count": len(result["modified"]),
                            "deleted_count": len(result["deleted"]),
                            "unchanged_count": result["unchanged_count"],
                            "warnings": result["warnings"],
                        }
                    ),
                ),
            )
    return {"scan_id": str(scan_row["id"]), "created_at": scan_row["created_at"], **result}


@router.post("/approve")
def approve(body: ApproveRequest):
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT result FROM ingestion_scans WHERE id = %s", (body.scan_id,))
            scan_row = cur.fetchone()
        if scan_row is None:
            raise HTTPException(status_code=404, detail="Unknown scan_id")

        scan_result = scan_row["result"]
        decision_map = {d.source_path: d.action for d in body.decisions}

        def is_approved(source_path: str) -> bool:
            if body.approve_all:
                return decision_map.get(source_path, "approve") == "approve"
            return decision_map.get(source_path) == "approve"

        jobs = []
        with conn.cursor() as cur:
            for entry in scan_result["new"]:
                approved = is_approved(entry["source_path"])
                cur.execute(
                    "INSERT INTO ingestion_events (event_type, file_path, detail) VALUES (%s, %s, %s)",
                    (
                        "approved" if approved else "declined",
                        entry["source_path"],
                        json.dumps({"kind": "new_file"}),
                    ),
                )
                if approved:
                    jobs.append(
                        {
                            "source_path": entry["source_path"],
                            "file_type": entry["file_type"],
                            "document_id": None,
                        }
                    )

            for entry in scan_result["modified"]:
                approved = is_approved(entry["source_path"])
                cur.execute(
                    "INSERT INTO ingestion_events (event_type, file_path, detail) VALUES (%s, %s, %s)",
                    (
                        "approved" if approved else "declined",
                        entry["source_path"],
                        json.dumps({"kind": "modified_file"}),
                    ),
                )
                if approved:
                    jobs.append(
                        {
                            "source_path": entry["source_path"],
                            "file_type": entry["file_type"],
                            "document_id": entry["document_id"],
                        }
                    )

        # Deleted-file handling (feature 4.3): each missing file gets an
        # independent remove/keep choice. Default is "keep" (mark
        # 'missing', retain embeddings) — never silently delete data the
        # user didn't explicitly ask to remove.
        deleted_decision_map = {d.source_path: d.action for d in body.deleted_decisions}
        deleted_results = []
        for entry in scan_result.get("deleted", []):
            action = deleted_decision_map.get(entry["source_path"], "keep")
            if action == "remove":
                result = _remove_embeddings_for_document(
                    conn, entry["document_id"], entry["source_path"], event_type="deleted_file"
                )
                deleted_results.append({"source_path": entry["source_path"], "action": "removed", **result})
            else:
                with conn.cursor() as cur:
                    cur.execute(
                        "UPDATE documents SET status = 'missing' WHERE id = %s",
                        (entry["document_id"],),
                    )
                _log_event(
                    conn,
                    "deleted_file",
                    entry["source_path"],
                    {"document_id": entry["document_id"], "action": "kept_as_missing"},
                )
                deleted_results.append({"source_path": entry["source_path"], "action": "kept_as_missing"})

    if not jobs and not deleted_results:
        return {"jobs_submitted": 0, "results": [], "deleted_results": []}

    # Hand the jobs to the worker's background queue and return at once; the UI
    # follows GET /ingestion/progress. (Waiting here for hundreds of files used
    # to time out and left the page stuck on "Starting ingestion...".)
    if jobs:
        try:
            resp = httpx.post(
                f"{INGESTION_WORKER_URL}/internal/ingest_async",
                json={"jobs": jobs},
                timeout=60,
            )
            resp.raise_for_status()
        except httpx.HTTPError as exc:
            raise HTTPException(status_code=502, detail=f"Ingestion worker unreachable: {exc}")

    return {"jobs_submitted": len(jobs), "results": [], "deleted_results": deleted_results, "queued": bool(jobs)}


class ReingestRequest(BaseModel):
    document_ids: list[str]


@router.post("/reingest")
def reingest(body: ReingestRequest):
    """Queue chosen documents for another read (used by the Re-ingest buttons).
    Active/disabled documents are refreshed in place; failed ones are treated
    like new files, exactly as a scan would offer them."""
    if not body.document_ids:
        raise HTTPException(status_code=400, detail="No documents given")
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT id, source_path, file_type, status FROM documents WHERE id = ANY(%s::uuid[])",
                (body.document_ids,),
            )
            rows = cur.fetchall()
        jobs = [
            {
                "source_path": r["source_path"],
                "file_type": r["file_type"],
                "document_id": str(r["id"]) if r["status"] in ("active", "disabled") else None,
            }
            for r in rows
            if r["status"] != "removed"
        ]
        if not jobs:
            raise HTTPException(status_code=400, detail="Nothing to re-ingest (removed or unknown documents)")
        for j in jobs:
            _log_event(conn, "approved", j["source_path"], {"kind": "reingest"})
    try:
        resp = httpx.post(f"{INGESTION_WORKER_URL}/internal/ingest_async", json={"jobs": jobs}, timeout=60)
        resp.raise_for_status()
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail=f"Ingestion worker unreachable: {exc}")
    return {"queued": len(jobs)}


@router.get("/progress")
def ingestion_progress():
    """Live progress of the worker's ingestion queue (for the progress bar)."""
    try:
        resp = httpx.get(f"{INGESTION_WORKER_URL}/internal/progress", timeout=10)
        resp.raise_for_status()
        return resp.json()
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail=f"Ingestion worker unreachable: {exc}")
