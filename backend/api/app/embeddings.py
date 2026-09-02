import os

import httpx

OLLAMA_BASE_URL = os.environ["OLLAMA_BASE_URL"]
EMBEDDING_MODEL = "bge-m3"
EMBEDDING_DIM = 1024


def embed_texts(texts: list[str]) -> list[list[float]]:
    if not texts:
        return []
    resp = httpx.post(
        f"{OLLAMA_BASE_URL}/api/embed",
        json={"model": EMBEDDING_MODEL, "input": texts},
        timeout=120,
    )
    resp.raise_for_status()
    return resp.json()["embeddings"]


def embed_query(text: str) -> list[float]:
    return embed_texts([text])[0]
