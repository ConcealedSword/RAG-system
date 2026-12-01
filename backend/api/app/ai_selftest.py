"""Three tiny calls to check the AI provider works: models, one embedding, one short chat.
Run:  docker compose exec api python -m app.ai_selftest
Prints pass/fail per call. Never prints the key. Costs well under a cent on OpenAI."""
from . import ai_provider as p


def _step(name, fn):
    try:
        print(f"PASS  {name}: {fn()}")
        return True
    except Exception as exc:  # noqa: BLE001
        print(f"FAIL  {name}: {exc}")
        return False


def main() -> int:
    d = p.describe()
    print(f"Provider: {d['label']}  (embedding {d['embedding_model']} @ {d['embedding_dim']})")
    models: list[str] = []

    def list_models():
        h = p.health()
        if not h["ok"]:
            raise RuntimeError(h["error"])
        models.extend(h.get("models", []))
        return f"{len(models)} models"

    ok = _step("list models", list_models)
    ok &= _step("embedding", lambda: f"{len(p.embed(['hello world'])[0])} dimensions")
    chat_model = next((m for m in models if not m.startswith(("bge", "nomic", "minicpm"))), None)
    ok &= _step("short chat", lambda: repr(p.chat(chat_model, [{"role": "user", "content": "Say OK."}], think=False, max_tokens=20)["content"][:40]))
    print("ALL PASSED" if ok else "SOMETHING FAILED")
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
