import os

from qdrant_client import QdrantClient
from qdrant_client.http import models as qmodels

from .clip_embeddings import CLIP_EMBEDDING_DIM
from .ai_provider import chunks_collection, embedding_dim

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


def ensure_chunks_collection() -> None:
    """Creates the chunk collection for the CURRENT AI provider's embedding model if it is missing."""
    client = get_client()
    name = chunks_collection()
    existing = [c.name for c in client.get_collections().collections]
    if name not in existing:
        client.create_collection(
            collection_name=name,
            vectors_config=qmodels.VectorParams(size=embedding_dim(), distance=qmodels.Distance.COSINE),
        )


def ensure_collections() -> None:
    client = get_client()
    ensure_chunks_collection()
    existing = [c.name for c in client.get_collections().collections]
    if IMAGES_COLLECTION not in existing:
        client.create_collection(
            collection_name=IMAGES_COLLECTION,
            vectors_config=qmodels.VectorParams(size=CLIP_EMBEDDING_DIM, distance=qmodels.Distance.COSINE),
        )


def upsert_chunk_vectors(points: list[dict]) -> None:
    """points: list of {id, vector, document_id, chunk_type, page_or_slide_number}"""
    if not points:
        return
    ensure_chunks_collection()
    client = get_client()
    client.upsert(
        collection_name=chunks_collection(),
        points=[
            qmodels.PointStruct(
                id=p["id"],
                vector=p["vector"],
                payload={
                    "document_id": p["document_id"],
                    "chunk_type": p["chunk_type"],
                    "page_or_slide_number": p["page_or_slide_number"],
                },
            )
            for p in points
        ],
    )


def delete_chunk_vectors(chunk_ids: list[str]) -> None:
    if not chunk_ids:
        return
    client = get_client()
    client.delete(
        collection_name=chunks_collection(),
        points_selector=qmodels.PointIdsList(points=chunk_ids),
    )


def upsert_image_vectors(points: list[dict]) -> None:
    """points: list of {id, vector, document_id, page_or_slide_number}"""
    if not points:
        return
    client = get_client()
    client.upsert(
        collection_name=IMAGES_COLLECTION,
        points=[
            qmodels.PointStruct(
                id=p["id"],
                vector=p["vector"],
                payload={
                    "document_id": p["document_id"],
                    "page_or_slide_number": p["page_or_slide_number"],
                },
            )
            for p in points
        ],
    )


def delete_image_vectors(image_ids: list[str]) -> None:
    if not image_ids:
        return
    client = get_client()
    client.delete(
        collection_name=IMAGES_COLLECTION,
        points_selector=qmodels.PointIdsList(points=image_ids),
    )
