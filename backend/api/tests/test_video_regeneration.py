from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch
from uuid import uuid4

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.routers import videos


class VideoRegenerationTests(TestCase):
    def test_regeneration_keeps_published_video_until_replacement_completes(self):
        app = FastAPI()
        app.include_router(videos.router)
        client = TestClient(app)
        query_id = uuid4()
        route = f"/videos/{query_id}"

        with (
            TemporaryDirectory() as tmp,
            patch.object(videos, "ROOT", Path(tmp)),
            patch.object(videos, "build_query_payload", return_value={"sources": [{}]}),
            patch.object(videos, "_plan") as plan,
        ):
            folder = Path(tmp) / str(query_id)
            original = folder / "out" / "video.mp4"
            original.parent.mkdir(parents=True)
            original.write_bytes(b"original")
            videos._write(folder / "status.json", {"status": "complete", "title": "Original"})

            self.assertEqual(client.post(route).json()["status"], "complete")
            first = client.post(route, params={"regenerate": True})
            self.assertEqual(first.status_code, 202)
            self.assertEqual(first.json()["status"], "planning")
            run = first.json()["run_id"]
            self.assertEqual(client.post(route, params={"regenerate": True}).json()["run_id"], run)
            plan.assert_called_once()
            self.assertEqual(client.get(f"{route}/video.mp4").content, b"original")

            videos._write(folder / "status.json", {**first.json(), "status": "failed"})
            self.assertEqual(client.get(f"{route}/video.mp4").content, b"original")

            replacement = folder / "renders" / run / "out" / "video.mp4"
            replacement.parent.mkdir(parents=True)
            replacement.write_bytes(b"replacement")
            videos._write(folder / "status.json", {"status": "complete", "asset_run": run})
            self.assertEqual(client.get(f"{route}/video.mp4").content, b"replacement")
            self.assertEqual(original.read_bytes(), b"original")
