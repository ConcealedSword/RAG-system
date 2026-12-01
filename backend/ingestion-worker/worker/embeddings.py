import os

import httpx

OLLAMA_BASE_URL = os.environ["OLLAMA_BASE_URL"]
EMBEDDING_MODEL = "bge-m3"
EMBEDDING_DIM = 1024


EMBED_BATCH_SIZE = 16


def _embed_batch(texts: list[str]) -> list[list[float]]:
    last_exc: Exception | None = None
    for _attempt in range(2):  # one retry: the first call can be slow while the model loads
        try:
            resp = httpx.post(
                f"{OLLAMA_BASE_URL}/api/embed",
                json={"model": EMBEDDING_MODEL, "input": texts},
                timeout=300,
            )
            resp.raise_for_status()
            return resp.json()["embeddings"]
        except httpx.HTTPError as exc:
            last_exc = exc
    raise last_exc  # type: ignore[misc]


def embed_texts(texts: list[str]) -> list[list[float]]:
    """Embeds in small batches so a file with thousands of passages (a big
    spreadsheet) does not send one huge request that times out."""
    if not texts:
        return []
    vectors: list[list[float]] = []
    for start in range(0, len(texts), EMBED_BATCH_SIZE):
        vectors.extend(_embed_batch(texts[start:start + EMBED_BATCH_SIZE]))
    return vectors
