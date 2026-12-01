from .ai_provider import embed


def embed_texts(texts: list[str]) -> list[list[float]]:
    return embed(texts, timeout=120)


def embed_query(text: str) -> list[float]:
    return embed_texts([text])[0]
