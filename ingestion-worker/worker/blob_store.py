import io
import os
import uuid

from minio import Minio
from PIL import Image

_FORMAT_TO_EXT = {"PNG": "png", "JPEG": "jpg", "GIF": "gif", "BMP": "bmp", "WEBP": "webp"}
_FORMAT_TO_CONTENT_TYPE = {
    "PNG": "image/png",
    "JPEG": "image/jpeg",
    "GIF": "image/gif",
    "BMP": "image/bmp",
    "WEBP": "image/webp",
}

_client = None


def get_client() -> Minio:
    global _client
    if _client is None:
        _client = Minio(
            os.environ["MINIO_ENDPOINT"],
            access_key=os.environ["MINIO_ROOT_USER"],
            secret_key=os.environ["MINIO_ROOT_PASSWORD"],
            secure=False,
        )
        bucket = os.environ["MINIO_BUCKET"]
        if not _client.bucket_exists(bucket):
            _client.make_bucket(bucket)
    return _client


def upload_image(image_bytes: bytes) -> str:
    """Uploads an extracted image and returns its blob_path (object key).
    Not document-scoped in the key — images are processed (CLIP + VLM +
    upload) before any document_id exists yet for a brand-new file, to
    keep the same "prepare everything, then swap in atomically" pattern
    used for chunks."""
    try:
        fmt = Image.open(io.BytesIO(image_bytes)).format
    except Exception:  # noqa: BLE001
        fmt = None
    ext = _FORMAT_TO_EXT.get(fmt, "png")
    content_type = _FORMAT_TO_CONTENT_TYPE.get(fmt, "application/octet-stream")

    client = get_client()
    bucket = os.environ["MINIO_BUCKET"]
    object_key = f"{uuid.uuid4()}.{ext}"
    client.put_object(
        bucket,
        object_key,
        io.BytesIO(image_bytes),
        length=len(image_bytes),
        content_type=content_type,
    )
    return object_key


def delete_images(blob_paths: list[str]) -> None:
    if not blob_paths:
        return
    client = get_client()
    bucket = os.environ["MINIO_BUCKET"]
    for path in blob_paths:
        try:
            client.remove_object(bucket, path)
        except Exception:  # noqa: BLE001
            pass
