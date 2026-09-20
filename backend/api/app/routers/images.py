import os

from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse

from ..blob_store import get_client

router = APIRouter(prefix="/images", tags=["images"])


@router.get("/{blob_path:path}")
def get_image(blob_path: str):
    """Streams an extracted image straight from MinIO, for inline rendering
    in chat answers and document previews. blob_path is the object key
    stored on images.blob_path."""
    client = get_client()
    bucket = os.environ["MINIO_BUCKET"]
    try:
        obj = client.get_object(bucket, blob_path)
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=404, detail="Image not found") from exc

    content_type = obj.headers.get("Content-Type", "application/octet-stream")
    return StreamingResponse(obj.stream(32 * 1024), media_type=content_type)
