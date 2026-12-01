import os

from qdrant_client import QdrantClient
from qdrant_client.http import models as qmodels

from .ai_provider import CHUNKS_COLLECTION  # derived from the embedding model
IMAGES_COLLECTION = "images"

_client = None


def get_client() -> QdrantClient:
    global _client
    if _client is None:
        _client = QdrantClient(
            host=os.environ["QDRANT_HOST"],
            port=int(os.environ["QDRANT_PORT"]),
        )
    return _client


def delete_chunk_vectors(chunk_ids: list[str]) -> None:
    if not chunk_ids:
        return
    get_client().delete(
        collection_name=CHUNKS_COLLECTION,
        points_selector=qmodels.PointIdsList(points=chunk_ids),
    )


def delete_image_vectors(image_ids: list[str]) -> None:
    if not image_ids:
        return
    get_client().delete(
        collection_name=IMAGES_COLLECTION,
        points_selector=qmodels.PointIdsList(points=image_ids),
    )
