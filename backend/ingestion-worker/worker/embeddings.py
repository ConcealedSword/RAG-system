from .ai_provider import embed


def embed_texts(texts: list[str]) -> list[list[float]]:
    """Embeds in small batches (inside the provider) so a file with thousands of passages
    does not send one huge request that times out."""
    return embed(texts, timeout=300)
