import os

import httpx

OLLAMA_BASE_URL = os.environ["OLLAMA_BASE_URL"]

# Reasoning-capable chat models named in the Technical Spec (section 2).
# Exact Ollama tags vary by what's actually been pulled; we only ever
# offer models that are both on this list and present in the local Ollama.
SPEC_REASONING_MODELS = [
    "deepseek-r1:14b",
    "deepseek-r1:32b",
    "qwq:32b",
    "qwen3:14b",
    "qwen3:32b",
    "phi4-reasoning",
]

DEFAULT_MODEL = SPEC_REASONING_MODELS[0]


def supports_thinking(model: str) -> bool:
    """Only the spec's named reasoning models emit a separate thinking
    trace via Ollama's `think` field; asking a non-reasoning model for it
    is a 400 Bad Request from Ollama itself."""
    return model in SPEC_REASONING_MODELS

# Installed models that are never appropriate as a chat-generation
# fallback (embedding-only or vision-captioning-only models).
NON_CHAT_MODEL_PREFIXES = ("bge-m3", "nomic-embed-text", "minicpm-v")

# Preferred order among non-reasoning fallback models, before any spec
# reasoning model has been pulled. codestral is code-specialized, so it's
# deprioritized as a general chat default.
FALLBACK_MODEL_PRIORITY = ["qwen2.5", "llama3.2", "mistral", "codestral"]


def _fallback_sort_key(name: str) -> tuple:
    base = name.split(":")[0]
    try:
        return (FALLBACK_MODEL_PRIORITY.index(base),)
    except ValueError:
        return (len(FALLBACK_MODEL_PRIORITY),)


def _installed_model_names() -> list[str]:
    resp = httpx.get(f"{OLLAMA_BASE_URL}/api/tags", timeout=5)
    resp.raise_for_status()
    return [m["name"] for m in resp.json().get("models", [])]


def list_available_models() -> dict:
    """Chat-selectable LLM options: the spec's reasoning models that are
    actually pulled in Ollama right now, plus every other installed
    general-purpose model as a fallback so the picker isn't empty before
    those are pulled."""
    installed = _installed_model_names()
    installed_set = set(installed)

    recommended = [m for m in SPEC_REASONING_MODELS if m in installed_set]
    other = sorted(
        (
            m
            for m in installed
            if m not in set(SPEC_REASONING_MODELS) and not m.startswith(NON_CHAT_MODEL_PREFIXES)
        ),
        key=_fallback_sort_key,
    )

    return {
        "recommended_reasoning_models": recommended,
        "other_installed_models": other,
        "default": recommended[0] if recommended else (other[0] if other else None),
    }
