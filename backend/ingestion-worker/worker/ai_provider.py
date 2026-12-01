"""Where the AI runs: a normal Ollama, the author's portable Ollama, or OpenAI.

One switch in .env (AI_PROVIDER) picks it. This file is identical in the api and the
ingestion-worker (backend/api/app/ai_provider.py and backend/ingestion-worker/worker/ai_provider.py);
edit one and copy it to the other.

If AI_PROVIDER is unset the behaviour is the old one: Ollama at OLLAMA_BASE_URL.
"""
import base64
import os
import re
import time

import httpx

PROVIDER = (os.environ.get("AI_PROVIDER") or "").strip().lower() or "legacy"
if PROVIDER not in ("legacy", "ollama", "portable-ollama", "openai"):
    raise RuntimeError(f"AI_PROVIDER='{PROVIDER}' is not valid. Use ollama, portable-ollama or openai.")

IS_OPENAI = PROVIDER == "openai"


def _env(name: str, default: str = "") -> str:
    return (os.environ.get(name) or default).strip()


# ---- addresses and model names -------------------------------------------------------------------
if PROVIDER == "ollama":
    OLLAMA_URL = _env("OLLAMA_BASE_URL") or _env("OLLAMA_URL", "http://host.docker.internal:11434")
elif PROVIDER == "portable-ollama":
    OLLAMA_URL = _env("OLLAMA_BASE_URL") or _env("PORTABLE_OLLAMA_URL", "http://host.docker.internal:11500")
else:  # legacy, or openai (not used)
    OLLAMA_URL = _env("OLLAMA_BASE_URL", "http://host.docker.internal:11434")

OPENAI_BASE_URL = _env("OPENAI_BASE_URL", "https://api.openai.com/v1").rstrip("/")
OPENAI_API_KEY = _env("OPENAI_API_KEY")
if OPENAI_API_KEY in ("", "sk-your-key-here", "your-key-here"):
    OPENAI_API_KEY = ""

EMBEDDING_DIM = 1024
if IS_OPENAI:
    EMBEDDING_MODEL = _env("EMBEDDING_MODEL", "text-embedding-3-small")
    EMBEDDING_DIM = int(_env("EMBEDDING_DIMENSIONS", "1024"))
else:
    EMBEDDING_MODEL = _env("EMBEDDING_MODEL", "bge-m3")

DEFAULT_OPENAI_CHAT_MODELS = ["gpt-4o-mini", "gpt-4o", "gpt-4.1-mini", "gpt-4.1"]
DEFAULT_VLM = _env("OPENAI_VLM_MODEL", "gpt-4o-mini") if IS_OPENAI else _env("VLM_MODEL", "minicpm-v")

# The picture-reading model is remembered per kind of provider (the two Ollamas share one choice).
VLM_SETTING_KEY = "vlm_model:openai" if IS_OPENAI else "vlm_model"

CHAT_TIMEOUT = float(os.environ.get("GENERATION_TIMEOUT_SECONDS", "180"))


def _slug(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", text.lower()).strip("_")


def chunks_collection_name() -> str:
    """The original setup (bge-m3 at 1024) keeps the name 'chunks'. Anything else gets its own
    collection, so vectors from different embedding models are never mixed."""
    if EMBEDDING_MODEL == "bge-m3" and EMBEDDING_DIM == 1024:
        return "chunks"
    return f"chunks__{_slug(EMBEDDING_MODEL)}_{EMBEDDING_DIM}"


CHUNKS_COLLECTION = chunks_collection_name()


def describe() -> dict:
    labels = {"legacy": "Ollama", "ollama": "Ollama", "portable-ollama": "Portable Ollama", "openai": "OpenAI"}
    return {
        "provider": PROVIDER,
        "label": labels[PROVIDER],
        "cloud": IS_OPENAI and not _is_local_url(OPENAI_BASE_URL),
        "restartable": PROVIDER == "portable-ollama",
        "embedding_model": EMBEDDING_MODEL,
        "embedding_dim": EMBEDDING_DIM,
        "collection": CHUNKS_COLLECTION,
    }


def _is_local_url(url: str) -> bool:
    host = (httpx.URL(url).host or "").lower()
    return host in ("localhost", "127.0.0.1", "host.docker.internal") or host.startswith(("192.168.", "10."))


# ---- errors --------------------------------------------------------------------------------------
class ProviderError(Exception):
    """An AI-provider failure with a plain-English message that is safe to show the user."""


def _openai_headers() -> dict:
    if not OPENAI_API_KEY:
        raise ProviderError("No OpenAI key found. Put OPENAI_API_KEY in the .env.openai file, then restart the stack.")
    return {"Authorization": f"Bearer {OPENAI_API_KEY}"}


def _explain(resp: httpx.Response) -> ProviderError:
    code = resp.status_code
    detail = ""
    try:
        detail = (resp.json().get("error") or {}).get("message", "")
    except Exception:  # noqa: BLE001
        pass
    if code == 401:
        return ProviderError("OpenAI rejected the API key. Check OPENAI_API_KEY in .env.openai.")
    if code == 403:
        return ProviderError("OpenAI says this key is not allowed to use that model or feature.")
    if code == 404:
        return ProviderError(f"The model was not found by the provider. {detail}".strip())
    if code == 429:
        if "quota" in detail.lower() or "billing" in detail.lower():
            return ProviderError("The OpenAI account is out of credit or over its quota. Check billing.")
        return ProviderError("OpenAI is rate-limiting requests. Wait a moment and try again.")
    return ProviderError(f"The AI provider returned an error ({code}). {detail}".strip())


def _openai_request(method: str, path: str, *, json: dict | None = None, timeout: float = 60, tries: int = 4) -> dict:
    """Calls the OpenAI-compatible API with retries on rate limits and server errors."""
    headers = _openai_headers()
    url = f"{OPENAI_BASE_URL}{path}"
    delay = 2.0
    for attempt in range(tries):
        try:
            resp = httpx.request(method, url, headers=headers, json=json, timeout=timeout)
        except httpx.TimeoutException as exc:
            if attempt == tries - 1:
                raise ProviderError("The AI provider took too long to answer.") from exc
            time.sleep(delay)
            delay *= 2
            continue
        except httpx.HTTPError as exc:
            raise ProviderError(f"Could not reach the AI provider at {OPENAI_BASE_URL}.") from exc
        if resp.status_code in (429, 500, 502, 503, 504) and attempt < tries - 1:
            quota = resp.status_code == 429 and "quota" in resp.text.lower()
            if not quota:
                wait = resp.headers.get("Retry-After")
                time.sleep(min(float(wait), 30) if wait and wait.replace(".", "", 1).isdigit() else delay)
                delay *= 2
                continue
        if resp.status_code >= 400:
            raise _explain(resp)
        return resp.json()
    raise ProviderError("The AI provider did not answer.")


# ---- chat ----------------------------------------------------------------------------------------
def _is_reasoning_openai(model: str) -> bool:
    return bool(re.match(r"^(o\d|gpt-5)", model))


def chat(model: str, messages: list[dict], think: bool = True, max_tokens: int | None = None, json_mode: bool = False) -> dict:
    """Returns {"content": str, "thinking": str | None}."""
    if IS_OPENAI:
        body: dict = {"model": model, "messages": messages}
        if max_tokens:
            body["max_completion_tokens"] = max_tokens
        if json_mode:
            body["response_format"] = {"type": "json_object"}
        data = _openai_request("POST", "/chat/completions", json=body, timeout=CHAT_TIMEOUT)
        content = ((data.get("choices") or [{}])[0].get("message") or {}).get("content") or ""
        return {"content": content, "thinking": None}

    resp = httpx.post(
        f"{OLLAMA_URL}/api/chat",
        json={
            "model": model,
            "messages": messages,
            "stream": False,
            "think": think,
            **({"options": {"num_predict": max_tokens}} if max_tokens else {}),
        },
        timeout=CHAT_TIMEOUT,
    )
    resp.raise_for_status()
    message = resp.json().get("message", {})
    return {"content": message.get("content", ""), "thinking": message.get("thinking")}


# ---- embeddings ----------------------------------------------------------------------------------
OLLAMA_EMBED_BATCH = 16
OPENAI_EMBED_BATCH = 100


def embed(texts: list[str], timeout: float = 300) -> list[list[float]]:
    if not texts:
        return []
    vectors: list[list[float]] = []
    if IS_OPENAI:
        for i in range(0, len(texts), OPENAI_EMBED_BATCH):
            batch = [t if t.strip() else " " for t in texts[i:i + OPENAI_EMBED_BATCH]]
            body: dict = {"model": EMBEDDING_MODEL, "input": batch}
            if EMBEDDING_MODEL.startswith("text-embedding-3"):
                body["dimensions"] = EMBEDDING_DIM
            data = _openai_request("POST", "/embeddings", json=body, timeout=timeout)
            vectors.extend(d["embedding"] for d in sorted(data["data"], key=lambda d: d["index"]))
        return vectors

    for i in range(0, len(texts), OLLAMA_EMBED_BATCH):
        batch = texts[i:i + OLLAMA_EMBED_BATCH]
        last_exc: Exception | None = None
        for _attempt in range(2):  # one retry: the first call can be slow while the model loads
            try:
                resp = httpx.post(f"{OLLAMA_URL}/api/embed", json={"model": EMBEDDING_MODEL, "input": batch}, timeout=timeout)
                resp.raise_for_status()
                vectors.extend(resp.json()["embeddings"])
                break
            except httpx.HTTPError as exc:
                last_exc = exc
        else:
            raise last_exc  # type: ignore[misc]
    return vectors


# ---- pictures ------------------------------------------------------------------------------------
CAPTION_PROMPT = (
    "Describe this image in 1-3 sentences, focused on any text, diagrams, "
    "charts, or technical content visible. Be factual and concise."
)


def caption(image_bytes: bytes, model: str) -> str:
    """Short description of a picture. Raises on failure (the caller decides what that means)."""
    b64 = base64.b64encode(image_bytes).decode("ascii")
    if IS_OPENAI:
        mime = "image/png" if image_bytes[:4] == b"\x89PNG" else "image/jpeg"
        body = {
            "model": model,
            "max_completion_tokens": 300,
            "messages": [{
                "role": "user",
                "content": [
                    {"type": "text", "text": CAPTION_PROMPT},
                    {"type": "image_url", "image_url": {"url": f"data:{mime};base64,{b64}"}},
                ],
            }],
        }
        data = _openai_request("POST", "/chat/completions", json=body, timeout=120)
        return (((data.get("choices") or [{}])[0].get("message") or {}).get("content") or "").strip()

    resp = httpx.post(
        f"{OLLAMA_URL}/api/generate",
        json={"model": model, "prompt": CAPTION_PROMPT, "images": [b64], "stream": False},
        timeout=180,  # first call after a while can be slow: cold model load
    )
    resp.raise_for_status()
    return resp.json().get("response", "").strip()


# ---- model lists and health ----------------------------------------------------------------------
def _openai_model_ids() -> list[str]:
    configured = _env("OPENAI_CHAT_MODELS")
    if configured:
        return [m.strip() for m in configured.split(",") if m.strip()]
    try:
        data = _openai_request("GET", "/models", timeout=10, tries=1)
        ids = sorted(m["id"] for m in data.get("data", []))
        if "api.openai.com" in OPENAI_BASE_URL:
            skip = ("embedding", "audio", "tts", "whisper", "image", "realtime", "transcribe", "moderation", "search", "instruct", "dall-e", "codex")
            ids = [i for i in ids if re.match(r"^(gpt-|o\d)", i) and not any(s in i for s in skip) and not re.search(r"-\d{4}-\d{2}-\d{2}$", i)]
        if ids:
            return ids
    except ProviderError:
        pass
    return list(DEFAULT_OPENAI_CHAT_MODELS)


def ollama_model_names() -> list[str]:
    resp = httpx.get(f"{OLLAMA_URL}/api/tags", timeout=5)
    resp.raise_for_status()
    return [m["name"] for m in resp.json().get("models", [])]


def openai_chat_models() -> list[str]:
    return _openai_model_ids()


def health() -> dict:
    """{"ok": bool, "models": [...], "error": str, plus provider info}. Never includes the key."""
    info = {"provider": PROVIDER}
    if IS_OPENAI:
        if not OPENAI_API_KEY:
            return {**info, "ok": False, "error": "No OpenAI key found. Put OPENAI_API_KEY in .env.openai and restart."}
        try:
            _openai_request("GET", "/models", timeout=8, tries=1)
            return {**info, "ok": True, "models": _openai_model_ids(), "detail": "key accepted"}
        except ProviderError as exc:
            return {**info, "ok": False, "error": str(exc)}
    try:
        return {**info, "ok": True, "models": ollama_model_names()}
    except Exception as exc:  # noqa: BLE001
        return {**info, "ok": False, "error": str(exc)}
