"""Mocked tests for the AI provider layer (no network). Run in the api container:
    docker compose exec api python -m unittest discover -s tests -v
"""
import importlib
import os
import unittest
from unittest import mock

import httpx

KEYS = ["AI_PROVIDER", "OPENAI_API_KEY", "OPENAI_BASE_URL", "EMBEDDING_MODEL", "OPENAI_CHAT_MODELS", "OLLAMA_BASE_URL", "OLLAMA_URL", "PORTABLE_OLLAMA_URL"]


def load(**env):
    clean = {k: v for k, v in os.environ.items() if k not in KEYS}
    clean.update(env)
    with mock.patch.dict(os.environ, clean, clear=True):
        import app.ai_provider as m
        m = importlib.reload(m)
        m._read_setting = lambda: None  # no database in these tests
        return m


def resp(status=200, json=None, headers=None):
    return httpx.Response(status, json=json or {}, headers=headers or {}, request=httpx.Request("POST", "http://x"))


class OpenAITests(unittest.TestCase):
    def setUp(self):
        self.p = load(AI_PROVIDER="openai", OPENAI_API_KEY="sk-test")

    def test_collection_name_differs_from_bge(self):
        self.assertEqual(self.p.chunks_collection(), "chunks__text_embedding_3_small_1024")

    def test_chat_request_shape_and_json_mode(self):
        with mock.patch("httpx.request", return_value=resp(json={"choices": [{"message": {"content": "hi"}}]})) as r:
            out = self.p.chat("gpt-4o-mini", [{"role": "user", "content": "q"}], max_tokens=50, json_mode=True)
        body = r.call_args.kwargs["json"]
        self.assertEqual(out, {"content": "hi", "thinking": None})
        self.assertEqual(body["max_completion_tokens"], 50)
        self.assertEqual(body["response_format"], {"type": "json_object"})
        self.assertNotIn("temperature", body)
        self.assertEqual(r.call_args.kwargs["headers"]["Authorization"], "Bearer sk-test")

    def test_embeddings_batch_and_dimensions(self):
        def fake(method, url, **kw):
            n = len(kw["json"]["input"])
            return resp(json={"data": [{"index": i, "embedding": [0.0] * 1024} for i in range(n)]})
        with mock.patch("httpx.request", side_effect=fake) as r:
            vecs = self.p.embed(["t"] * 150)
        self.assertEqual(len(vecs), 150)
        self.assertEqual(r.call_count, 2)  # batches of 100 + 50
        self.assertEqual(r.call_args.kwargs["json"]["dimensions"], 1024)

    def test_bad_key_message(self):
        with mock.patch("httpx.request", return_value=resp(401, {"error": {"message": "bad"}})):
            with self.assertRaisesRegex(self.p.ProviderError, "rejected the API key"):
                self.p.chat("gpt-4o-mini", [])

    def test_quota_message_is_not_retried(self):
        with mock.patch("httpx.request", return_value=resp(429, {"error": {"message": "You exceeded your quota"}})) as r:
            with self.assertRaisesRegex(self.p.ProviderError, "out of credit"):
                self.p.chat("gpt-4o-mini", [])
        self.assertEqual(r.call_count, 1)

    def test_rate_limit_retries_then_succeeds(self):
        seq = [resp(429, {"error": {"message": "slow down"}}, {"Retry-After": "0"}), resp(json={"choices": [{"message": {"content": "ok"}}]})]
        with mock.patch("httpx.request", side_effect=seq), mock.patch("time.sleep"):
            self.assertEqual(self.p.chat("gpt-4o-mini", [])["content"], "ok")

    def test_unknown_model(self):
        with mock.patch("httpx.request", return_value=resp(404, {"error": {"message": "no such model"}})):
            with self.assertRaisesRegex(self.p.ProviderError, "model was not found"):
                self.p.chat("nope", [])

    def test_caption_sends_data_uri(self):
        with mock.patch("httpx.request", return_value=resp(json={"choices": [{"message": {"content": " a cat "}}]})) as r:
            self.assertEqual(self.p.caption(b"\x89PNG0000", "gpt-4o-mini"), "a cat")
        url = r.call_args.kwargs["json"]["messages"][0]["content"][1]["image_url"]["url"]
        self.assertTrue(url.startswith("data:image/png;base64,"))

    def test_model_list_uses_configured(self):
        with mock.patch.dict(os.environ, {"OPENAI_CHAT_MODELS": "a, b"}):
            self.assertEqual(self.p.openai_chat_models(), ["a", "b"])


class MissingKeyTests(unittest.TestCase):
    def test_missing_key_is_plain_english_and_health_not_ok(self):
        p = load(AI_PROVIDER="openai", OPENAI_API_KEY="sk-your-key-here")
        self.assertFalse(p.health()["ok"])
        with self.assertRaisesRegex(p.ProviderError, ".env.openai"):
            p.chat("gpt-4o-mini", [])


class OllamaTests(unittest.TestCase):
    def test_legacy_default_keeps_chunks_collection(self):
        p = load(OLLAMA_BASE_URL="http://h:11500")
        with mock.patch.dict(os.environ, {"OLLAMA_BASE_URL": "http://h:11500"}):
            self.assertEqual((p.provider(), p.chunks_collection(), p.ollama_url()), ("legacy", "chunks", "http://h:11500"))

    def test_provider_urls(self):
        self.assertEqual(load(AI_PROVIDER="ollama").ollama_url(), "http://host.docker.internal:11434")
        self.assertEqual(load(AI_PROVIDER="portable-ollama").ollama_url(), "http://host.docker.internal:11500")

    def test_invalid_provider_rejected(self):
        with self.assertRaises(RuntimeError):
            load(AI_PROVIDER="bogus")


class RuntimeChoiceTests(unittest.TestCase):
    def test_app_choice_overrides_env_default(self):
        p = load(AI_PROVIDER="ollama")
        p._read_setting = lambda: "openai"
        p._cache.update(t=0.0, name=None)
        self.assertEqual(p.provider(), "openai")
        self.assertEqual(p.chunks_collection(), "chunks__text_embedding_3_small_1024")

    def test_database_down_keeps_last_choice(self):
        p = load(AI_PROVIDER="ollama")
        p._read_setting = lambda: "portable-ollama"
        p._cache.update(t=0.0, name=None)
        self.assertEqual(p.provider(), "portable-ollama")

        def boom():
            raise RuntimeError("db down")
        p._read_setting = boom
        p._cache.update(t=0.0)  # expired
        self.assertEqual(p.provider(), "portable-ollama")

    def test_probe_ollama_up_and_down(self):
        p = load(AI_PROVIDER="ollama")
        ok = httpx.Response(200, json={"models": [{"name": "a"}, {"name": "b"}]}, request=httpx.Request("GET", "http://x"))
        with mock.patch("httpx.get", return_value=ok):
            r = p.probe("ollama")
        self.assertEqual((r["ok"], r["models"]), (True, 2))
        with mock.patch("httpx.get", side_effect=httpx.ConnectError("no")):
            self.assertFalse(p.probe("portable-ollama")["ok"])

    def test_probe_openai_without_key(self):
        r = load(AI_PROVIDER="ollama", OPENAI_API_KEY="").probe("openai")
        self.assertFalse(r["ok"])
        self.assertNotIn("sk-", str(r))


if __name__ == "__main__":
    unittest.main()
