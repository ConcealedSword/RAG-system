"""Data for the star map: where each document sits.

Each readable document becomes one point. Its position comes from the content:
the average of all its chunk vectors (BGE-M3, already stored in Qdrant) is
squashed from 1024 numbers to 2 with PCA, so documents about similar things
land close together. Positions are cached and only recomputed when the set of
documents changes. Coordinates are returned normalized to 0..1; the browser
decides how to lay them out.
"""
import threading

import numpy as np
from fastapi import APIRouter

from ..db import get_connection
from ..path_utils import DRIVE_MOUNT_SOURCE
from ..ai_provider import chunks_collection
from ..qdrant_store import get_client

router = APIRouter(prefix="/map", tags=["map"])

_lock = threading.Lock()
_cache: dict = {"key": None, "points": None}


def _parts_of(source_path: str) -> list[str]:
    """Every folder above the file, outermost first, relative to the shared drive."""
    p = source_path.replace("/", "\\")
    root = DRIVE_MOUNT_SOURCE.replace("/", "\\").rstrip("\\") + "\\"
    rel = p[len(root):] if p.lower().startswith(root.lower()) else p
    parts = [x for x in rel.split("\\") if x]
    return parts[:-1]


def _dominant_top(paths: list[str]) -> str | None:
    """A single outer folder that holds most files (e.g. "Personal Projects") is just a
    container; grouping by it would draw one giant circle around everything."""
    tops: dict[str, int] = {}
    for sp in paths:
        parts = _parts_of(sp)
        if parts:
            tops[parts[0]] = tops.get(parts[0], 0) + 1
    if not tops or not paths:
        return None
    name, n = max(tops.items(), key=lambda kv: kv[1])
    return name if n >= 0.6 * len(paths) else None


def _folder_of(source_path: str, dominant: str | None = None) -> str:
    """The project-level folder a file belongs to (used for grouping and colouring)."""
    parts = _parts_of(source_path)
    if not parts:
        return "Other"
    if dominant and parts[0] == dominant and len(parts) > 1:
        return parts[1]
    return parts[0]


def _name_of(source_path: str) -> str:
    return source_path.replace("/", "\\").split("\\")[-1]


def _document_vectors(doc_ids: set[str]) -> dict[str, np.ndarray]:
    """Mean chunk vector per document, read straight from Qdrant."""
    client = get_client()
    sums: dict[str, np.ndarray] = {}
    counts: dict[str, int] = {}
    offset = None
    while True:
        try:
            points, offset = client.scroll(
                collection_name=chunks_collection(), limit=256, offset=offset, with_vectors=True, with_payload=["document_id"]
            )
        except Exception:  # noqa: BLE001  collection not built yet (after switching AI provider)
            return {}
        for p in points:
            did = (p.payload or {}).get("document_id")
            if did not in doc_ids or p.vector is None:
                continue
            v = np.asarray(p.vector, dtype=np.float64)
            sums[did] = sums.get(did, 0) + v
            counts[did] = counts.get(did, 0) + 1
        if offset is None:
            break
    return {d: sums[d] / counts[d] for d in sums}


def _project(vectors: dict[str, np.ndarray], folders: dict[str, str]) -> dict[str, tuple[float, float]]:
    ids = list(vectors)
    n = len(ids)
    if n == 0:
        return {}
    if n == 1:
        return {ids[0]: (0.5, 0.5)}
    # Pull each document part-way toward its folder's average, so folders read as
    # constellations while position still reflects what each file is about.
    by_folder: dict[str, list[str]] = {}
    for i in ids:
        by_folder.setdefault(folders.get(i, ""), []).append(i)
    centroid = {f: np.mean([vectors[i] for i in members], axis=0) for f, members in by_folder.items()}
    X = np.vstack([0.55 * vectors[i] + 0.45 * centroid[folders.get(i, "")] for i in ids])
    X = X - X.mean(axis=0)
    # PCA via SVD; with very few points there may be fewer than 2 components.
    _, _, vt = np.linalg.svd(X, full_matrices=False)
    comps = vt[:2]
    xy = X @ comps.T
    if xy.shape[1] < 2:
        xy = np.hstack([xy, np.zeros((n, 2 - xy.shape[1]))])
    out = {}
    for axis in range(2):
        col = xy[:, axis]
        lo, hi = np.percentile(col, 4), np.percentile(col, 96)
        if hi - lo < 1e-9:
            lo, hi = col.min() - 1, col.max() + 1
        linear = np.clip((col - lo) / (hi - lo), 0, 1)
        # real data bunches up; blend with rank order so the map uses its whole area
        rank = np.argsort(np.argsort(col)) / max(n - 1, 1)
        xy[:, axis] = 0.5 * linear + 0.5 * rank
    # tiny deterministic nudge so identical points don't sit exactly on top of each other
    rng = np.random.default_rng(7)
    xy += rng.normal(0, 0.006, xy.shape)
    for i, did in enumerate(ids):
        out[did] = (float(np.clip(xy[i, 0], 0, 1)), float(np.clip(xy[i, 1], 0, 1)))
    return out


@router.get("")
def get_map():
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT id, source_path, file_type, status, ingested_at FROM documents "
                "WHERE status IN ('active', 'disabled') ORDER BY source_path"
            )
            docs = cur.fetchall()
            cur.execute("SELECT result FROM ingestion_scans ORDER BY created_at DESC LIMIT 1")
            scan = cur.fetchone()
            cur.execute("SELECT source_path FROM documents")
            known = {r["source_path"] for r in cur.fetchall()}

    key = (len(docs), max((d["ingested_at"] for d in docs), default=None))
    with _lock:
        if _cache["key"] != key:
            ids = {str(d["id"]) for d in docs}
            dom = _dominant_top([d["source_path"] for d in docs])
            _cache["points"] = _project(_document_vectors(ids), {str(d["id"]): _folder_of(d["source_path"], dom) for d in docs})
            _cache["key"] = key
        points = _cache["points"]

    dominant = _dominant_top([d["source_path"] for d in docs])
    documents = []
    for d in docs:
        did = str(d["id"])
        if did not in points:
            continue  # no vectors (e.g. nothing readable in it)
        nx, ny = points[did]
        documents.append(
            {
                "id": did,
                "name": _name_of(d["source_path"]),
                "source_path": d["source_path"],
                "folder": _folder_of(d["source_path"], dominant),
                "folders": _parts_of(d["source_path"]),
                "type": d["file_type"],
                "status": d["status"],
                "nx": nx,
                "ny": ny,
            }
        )

    # Files found by the latest scan that haven't been read yet.
    pending_by_folder: dict[str, int] = {}
    if scan:
        for e in scan["result"].get("new", []):
            if e["source_path"] in known:
                continue
            f = _folder_of(e["source_path"], dominant)
            pending_by_folder[f] = pending_by_folder.get(f, 0) + 1
    pending = {
        "count": sum(pending_by_folder.values()),
        "folders": [{"folder": f, "count": c} for f, c in sorted(pending_by_folder.items(), key=lambda x: -x[1])],
    }
    return {"documents": documents, "pending": pending}
