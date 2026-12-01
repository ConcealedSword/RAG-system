from .ai_provider import EMBEDDING_DIM, EMBEDDING_MODEL, embed  # noqa: F401


def embed_texts(texts: list[str]) -> list[list[float]]:
    """Embeds in small batches (inside the provider) so a file with thousands of passages
    does not send one huge request that times out."""
    return embed(texts, timeout=300)
