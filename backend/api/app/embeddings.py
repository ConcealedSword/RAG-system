from .ai_provider import EMBEDDING_DIM, EMBEDDING_MODEL, embed  # noqa: F401


def embed_texts(texts: list[str]) -> list[list[float]]:
    return embed(texts, timeout=120)


def embed_query(text: str) -> list[float]:
    return embed_texts([text])[0]
