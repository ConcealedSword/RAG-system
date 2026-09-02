import hashlib
import json
import os
import uuid
from datetime import datetime, timezone

from .blob_store import delete_images, upload_image
from .chunking import chunk_segments
from .clip_embeddings import embed_image
from .embeddings import embed_texts
from .path_utils import host_to_container_path
from .qdrant_store import (
    delete_chunk_vectors,
    delete_image_vectors,
    upsert_chunk_vectors,
    upsert_image_vectors,
)
from .timeout_runner import extract_with_timeout
from .vlm_caption import caption_image

PARSE_TIMEOUT_SECONDS = int(os.environ.get("PARSE_TIMEOUT_SECONDS", "60"))
PARSE_SIZE_CAP_BYTES = int(os.environ.get("PARSE_SIZE_CAP_BYTES", str(250 * 1024 * 1024)))

HASH_CHUNK_BYTES = 1024 * 1024


def _compute_content_hash(container_path: str) -> str:
    hasher = hashlib.sha256()
    with open(container_path, "rb") as f:
        while True:
            chunk = f.read(HASH_CHUNK_BYTES)
            if not chunk:
                break
            hasher.update(chunk)
    return hasher.hexdigest()


def _log_event(conn, event_type: str, file_path: str | None, detail: dict) -> None:
    with conn.cursor() as cur:
        cur.execute(
            "INSERT INTO ingestion_events (event_type, file_path, detail) VALUES (%s, %s, %s)",
            (event_type, file_path, json.dumps(detail, default=str)),
        )


def _mark_new_file_failed(
    conn,
    source_path: str,
    file_type: str,
    container_path: str | None,
    reason: str,
    skip_hash: bool = False,
) -> None:
    """Only called when document_id is None — a brand-new file with no
    prior valid embeddings, so there's nothing to protect by leaving it
    alone. A modified file that fails to re-ingest is deliberately NOT
    routed here: its existing chunks/vectors are still valid and untouched,
    so the document must stay whatever status it already had (usually
    'active') rather than being marked failed."""
    now = datetime.now(timezone.utc)
    content_hash = ""
    last_modified = now
    size_bytes = None
    if container_path and os.path.exists(container_path):
        if not skip_hash:
            try:
                content_hash = _compute_content_hash(container_path)
            except OSError:
                pass
        try:
            last_modified = datetime.fromtimestamp(os.path.getmtime(container_path), tz=timezone.utc)
            size_bytes = os.path.getsize(container_path)
        except OSError:
            pass

    with conn.cursor() as cur:
        cur.execute(
            """
            INSERT INTO documents (source_path, file_type, content_hash, last_modified, status, last_error, size_bytes, ingested_at)
            VALUES (%s, %s, %s, %s, 'failed', %s, %s, %s)
            ON CONFLICT (source_path) DO UPDATE SET
                file_type = EXCLUDED.file_type,
                content_hash = EXCLUDED.content_hash,
                last_modified = EXCLUDED.last_modified,
                status = 'failed',
                last_error = EXCLUDED.last_error,
                size_bytes = EXCLUDED.size_bytes,
                ingested_at = EXCLUDED.ingested_at
            """,
            (source_path, file_type, content_hash, last_modified, reason, size_bytes, now),
        )


def _process_images(raw_images: list[dict]) -> list[dict]:
    """CLIP-embeds, VLM-captions, and uploads each extracted image to
    blob storage — done before any DB/Qdrant writes, so a failure here
    never leaves a half-visible image behind. An image that fails CLIP
    embedding (corrupt/unreadable bytes) is skipped rather than failing
    the whole file. A missing/failed caption doesn't block the image
    either — it still gets indexed via its CLIP vector alone, per the
    product spec's edge case for images with no readable/captionable
    content."""
    processed = []
    for img in raw_images:
        image_bytes = img["bytes"]
        try:
            clip_vector = embed_image(image_bytes)
        except Exception:  # noqa: BLE001
            continue
        caption_text, caption_model = caption_image(image_bytes)
        blob_path = upload_image(image_bytes)
        processed.append(
            {
                "id": str(uuid.uuid4()),
                "blob_path": blob_path,
                "page_or_slide_number": img.get("page"),
                "bounding_box": img.get("bbox"),
                "caption_text": caption_text,
                "caption_model": caption_model,
                "clip_vector": clip_vector,
            }
        )
    return processed


def ingest_one(conn, job: dict) -> dict:
    source_path = job["source_path"]
    file_type = job["file_type"]
    document_id = job.get("document_id")

    try:
        container_path = host_to_container_path(source_path)
    except Exception as exc:  # noqa: BLE001
        reason = f"Path resolution failed: {exc}"
        _log_event(conn, "error", source_path, {"reason": "path_resolution_failed", "message": str(exc)})
        if document_id is None:
            _mark_new_file_failed(conn, source_path, file_type, None, reason)
        return {"source_path": source_path, "status": "error", "message": str(exc)}

    if not os.path.exists(container_path):
        _log_event(conn, "error", source_path, {"reason": "file_not_found"})
        if document_id is None:
            _mark_new_file_failed(conn, source_path, file_type, None, "File not found at ingest time")
        return {"source_path": source_path, "status": "error", "message": "file not found"}

    size_bytes = os.path.getsize(container_path)
    if size_bytes > PARSE_SIZE_CAP_BYTES:
        reason = f"File exceeds size cap ({size_bytes} bytes > {PARSE_SIZE_CAP_BYTES} bytes)"
        _log_event(
            conn,
            "timeout",
            source_path,
            {"reason": "size_cap_exceeded", "size_bytes": size_bytes, "cap_bytes": PARSE_SIZE_CAP_BYTES},
        )
        if document_id is None:
            _mark_new_file_failed(conn, source_path, file_type, container_path, reason, skip_hash=True)
        return {"source_path": source_path, "status": "size_exceeded", "size_bytes": size_bytes}

    status, payload = extract_with_timeout(file_type, container_path, PARSE_TIMEOUT_SECONDS)

    if status == "timeout":
        reason = f"Parse timed out after {PARSE_TIMEOUT_SECONDS}s"
        _log_event(
            conn,
            "timeout",
            source_path,
            {"reason": "parse_timeout", "timeout_seconds": PARSE_TIMEOUT_SECONDS},
        )
        if document_id is None:
            _mark_new_file_failed(conn, source_path, file_type, container_path, reason)
        return {"source_path": source_path, "status": "timeout"}

    if status == "error":
        reason = f"Extraction failed: {str(payload).splitlines()[0][:500]}"
        _log_event(conn, "error", source_path, {"reason": "extraction_error", "message": payload})
        if document_id is None:
            _mark_new_file_failed(conn, source_path, file_type, container_path, reason)
        return {"source_path": source_path, "status": "error", "message": payload}

    segments = payload["segments"]
    raw_images = payload["images"]
    text_chunks = chunk_segments(segments)

    # Images are processed (CLIP + VLM + blob upload) before anything is
    # written to Postgres/Qdrant. Captioned images become ordinary
    # 'image_caption' chunks appended to the same list, so their captions
    # go through the exact same bge-m3 embedding + hybrid-search path as
    # regular text — no separate code path to keep in sync.
    processed_images = _process_images(raw_images)
    caption_chunks = [
        {
            "chunk_text": img["caption_text"],
            "chunk_type": "image_caption",
            "page_or_slide_number": img["page_or_slide_number"],
            "overlap_with_prev": False,
        }
        for img in processed_images
        if img["caption_text"]
    ]
    chunks = text_chunks + caption_chunks

    try:
        vectors = embed_texts([c["chunk_text"] for c in chunks]) if chunks else []
    except Exception as exc:  # noqa: BLE001
        reason = f"Embedding failed: {exc}"
        _log_event(conn, "error", source_path, {"reason": "embedding_failed", "message": str(exc)})
        if document_id is None:
            _mark_new_file_failed(conn, source_path, file_type, container_path, reason)
        return {"source_path": source_path, "status": "error", "message": str(exc)}

    content_hash = _compute_content_hash(container_path)
    last_modified = datetime.fromtimestamp(os.path.getmtime(container_path), tz=timezone.utc)
    now = datetime.now(timezone.utc)

    new_chunk_ids = [str(uuid.uuid4()) for _ in chunks]
    chunk_qdrant_points = [
        {
            "id": new_chunk_ids[i],
            "vector": vectors[i],
            "document_id": document_id,  # filled in below once known
            "chunk_type": chunks[i]["chunk_type"],
            "page_or_slide_number": chunks[i]["page_or_slide_number"],
        }
        for i in range(len(chunks))
    ]
    image_qdrant_points = [
        {
            "id": img["id"],
            "vector": img["clip_vector"],
            "document_id": document_id,  # filled in below once known
            "page_or_slide_number": img["page_or_slide_number"],
        }
        for img in processed_images
    ]

    def _insert_chunk_rows(cur, doc_id: str) -> None:
        for i, c in enumerate(chunks):
            cur.execute(
                """
                INSERT INTO chunks (id, document_id, chunk_text, chunk_type, page_or_slide_number, overlap_with_prev, vector_id, chunk_index)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                """,
                (
                    new_chunk_ids[i],
                    doc_id,
                    c["chunk_text"],
                    c["chunk_type"],
                    c["page_or_slide_number"],
                    c["overlap_with_prev"],
                    new_chunk_ids[i],
                    i,
                ),
            )

    def _insert_image_rows(cur, doc_id: str) -> None:
        for img in processed_images:
            cur.execute(
                """
                INSERT INTO images (id, document_id, blob_path, page_or_slide_number, bounding_box, caption_text, caption_model, clip_vector_id)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                """,
                (
                    img["id"],
                    doc_id,
                    img["blob_path"],
                    img["page_or_slide_number"],
                    json.dumps(img["bounding_box"]) if img["bounding_box"] is not None else None,
                    img["caption_text"],
                    img["caption_model"],
                    img["id"],
                ),
            )

    try:
        if document_id is None:
            # New document: create the row first, then get chunk + image
            # vectors into Qdrant, then commit chunk/image rows in one
            # transaction — nothing references the new document until
            # that final transaction commits, so a failure anywhere along
            # the way never leaves a half-visible document behind.
            with conn.cursor() as cur:
                # ON CONFLICT handles re-ingesting a document that previously
                # ended up 'failed'/'missing'/'removed' — scan treats those
                # as "new" (no valid content to diff against), but the row
                # itself still exists under the unique source_path.
                cur.execute(
                    """
                    INSERT INTO documents (source_path, file_type, content_hash, last_modified, status, last_error, size_bytes, ingested_at)
                    VALUES (%s, %s, %s, %s, 'active', NULL, %s, %s)
                    ON CONFLICT (source_path) DO UPDATE SET
                        file_type = EXCLUDED.file_type,
                        content_hash = EXCLUDED.content_hash,
                        last_modified = EXCLUDED.last_modified,
                        status = 'active',
                        last_error = NULL,
                        size_bytes = EXCLUDED.size_bytes,
                        ingested_at = EXCLUDED.ingested_at
                    RETURNING id
                    """,
                    (source_path, file_type, content_hash, last_modified, size_bytes, now),
                )
                new_document_id = str(cur.fetchone()["id"])

            for p in chunk_qdrant_points:
                p["document_id"] = new_document_id
            for p in image_qdrant_points:
                p["document_id"] = new_document_id
            upsert_chunk_vectors(chunk_qdrant_points)
            upsert_image_vectors(image_qdrant_points)

            with conn.transaction():
                with conn.cursor() as cur:
                    _insert_chunk_rows(cur, new_document_id)
                    _insert_image_rows(cur, new_document_id)

            _log_event(
                conn,
                "new_file",
                source_path,
                {"chunk_count": len(chunks), "image_count": len(processed_images), "document_id": new_document_id},
            )
            return {
                "source_path": source_path,
                "status": "success",
                "chunk_count": len(chunks),
                "image_count": len(processed_images),
                "document_id": new_document_id,
            }

        else:
            # Modified document: get new chunk + image vectors into Qdrant
            # first, then atomically swap Postgres rows, then clean up old
            # vectors/blobs — old data is never removed until the new
            # data is fully ready.
            for p in chunk_qdrant_points:
                p["document_id"] = document_id
            for p in image_qdrant_points:
                p["document_id"] = document_id
            upsert_chunk_vectors(chunk_qdrant_points)
            upsert_image_vectors(image_qdrant_points)

            with conn.cursor() as cur:
                cur.execute("SELECT id FROM chunks WHERE document_id = %s", (document_id,))
                old_chunk_ids = [str(r["id"]) for r in cur.fetchall()]
                cur.execute("SELECT id, blob_path FROM images WHERE document_id = %s", (document_id,))
                old_images = cur.fetchall()
                old_image_ids = [str(r["id"]) for r in old_images]
                old_blob_paths = [r["blob_path"] for r in old_images]

            with conn.transaction():
                with conn.cursor() as cur:
                    _insert_chunk_rows(cur, document_id)
                    _insert_image_rows(cur, document_id)
                    if old_chunk_ids:
                        cur.execute("DELETE FROM chunks WHERE id = ANY(%s)", (old_chunk_ids,))
                    if old_image_ids:
                        cur.execute("DELETE FROM images WHERE id = ANY(%s)", (old_image_ids,))
                    cur.execute(
                        """
                        UPDATE documents
                        SET content_hash = %s, last_modified = %s, ingested_at = %s, status = 'active', size_bytes = %s
                        WHERE id = %s
                        """,
                        (content_hash, last_modified, now, size_bytes, document_id),
                    )

            delete_chunk_vectors(old_chunk_ids)
            delete_image_vectors(old_image_ids)
            delete_images(old_blob_paths)

            _log_event(
                conn,
                "modified_file",
                source_path,
                {
                    "chunk_count": len(chunks),
                    "image_count": len(processed_images),
                    "document_id": document_id,
                    "replaced_chunk_count": len(old_chunk_ids),
                    "replaced_image_count": len(old_image_ids),
                },
            )
            return {
                "source_path": source_path,
                "status": "success",
                "chunk_count": len(chunks),
                "image_count": len(processed_images),
                "document_id": document_id,
            }

    except Exception as exc:  # noqa: BLE001
        _log_event(conn, "error", source_path, {"reason": "store_failed", "message": str(exc)})
        if document_id is None:
            _mark_new_file_failed(conn, source_path, file_type, container_path, f"Store failed: {exc}")
        return {"source_path": source_path, "status": "error", "message": str(exc)}
