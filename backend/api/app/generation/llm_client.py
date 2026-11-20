import os

import httpx

OLLAMA_BASE_URL = os.environ["OLLAMA_BASE_URL"]
GENERATION_TIMEOUT_SECONDS = float(os.environ.get("GENERATION_TIMEOUT_SECONDS", "180"))


def chat(model: str, messages: list[dict], think: bool = True, max_tokens: int | None = None) -> dict:
    """Calls Ollama's /api/chat (non-streaming). Returns
    {"content": str, "thinking": str | None}.

    `think=True` asks reasoning-capable models (deepseek-r1, qwq, qwen3,
    phi4-reasoning) to emit their thinking trace separately from the final
    answer, per Ollama's `think` API field. Models that don't support it
    simply ignore the field and `thinking` comes back None.
    """
    resp = httpx.post(
        f"{OLLAMA_BASE_URL}/api/chat",
        json={
            "model": model,
            "messages": messages,
            "stream": False,
            "think": think,
            **({"options": {"num_predict": max_tokens}} if max_tokens else {}),
        },
        timeout=GENERATION_TIMEOUT_SECONDS,
    )
    resp.raise_for_status()
    body = resp.json()
    message = body.get("message", {})
    return {
        "content": message.get("content", ""),
        "thinking": message.get("thinking"),
    }
