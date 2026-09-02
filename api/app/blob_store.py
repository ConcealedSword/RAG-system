import os

from minio import Minio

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
    return _client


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
