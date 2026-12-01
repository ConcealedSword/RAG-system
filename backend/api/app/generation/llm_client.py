from ..ai_provider import chat as _provider_chat


def chat(model: str, messages: list[dict], think: bool = True, max_tokens: int | None = None, json_mode: bool = False) -> dict:
    """One non-streaming chat call through the configured AI provider (Ollama or OpenAI).
    Returns {"content": str, "thinking": str | None}.

    `think=True` asks Ollama reasoning models (deepseek-r1, qwq, qwen3, phi4-reasoning) to emit their
    thinking trace separately; other models and OpenAI ignore it and `thinking` comes back None.
    """
    return _provider_chat(model, messages, think=think, max_tokens=max_tokens, json_mode=json_mode)
