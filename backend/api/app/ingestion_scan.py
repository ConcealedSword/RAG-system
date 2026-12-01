import hashlib
import os
from datetime import datetime, timezone

from .path_utils import host_to_container_path, PathOutsideMountError

SUPPORTED_EXTENSIONS = {
    ".pdf": "pdf",
    ".docx": "docx",
    ".pptx": "pptx",
    ".xlsx": "xlsx",
    ".csv": "csv",
    ".md": "md",
    ".txt": "txt",
    ".png": "image",
    ".jpg": "image",
    ".jpeg": "image",
    ".gif": "image",
    ".bmp": "image",
    ".webp": "image",
}

HASH_CHUNK_BYTES = 1024 * 1024


def compute_content_hash(container_path: str) -> str:
    hasher = hashlib.sha256()
    with open(container_path, "rb") as f:
        while True:
            chunk = f.read(HASH_CHUNK_BYTES)
            if not chunk:
                break
            hasher.update(chunk)
    return hasher.hexdigest()


NOISE_DIR_NAMES = {
    "node_modules", ".git", ".venv", "venv", "env", "site-packages", "__pycache__",
    ".cache", ".next", ".idea", ".vscode", "dist", "build", "$recycle.bin",
    "system volume information",
}


def _is_noise_dir(parent: str, name: str) -> bool:
    if name.lower() in NOISE_DIR_NAMES:
        return True
    full = os.path.join(parent, name)
    # a virtualenv or bundled Python install: its files are not "your documents"
    return os.path.exists(os.path.join(full, "pyvenv.cfg")) or os.path.exists(os.path.join(full, "python.exe"))


def _walk_supported_files(container_path: str):
    if os.path.isfile(container_path):
        ext = os.path.splitext(container_path)[1].lower()
        if ext in SUPPORTED_EXTENSIONS:
            yield container_path
        return
    for root, dirs, files in os.walk(container_path):
        # Skip dependency/build/system folders (node_modules, .git, venvs,
        # bundled Pythons, ...) so scanning a whole drive stays meaningful.
        dirs[:] = [d for d in dirs if not _is_noise_dir(root, d)]
        for name in files:
            ext = os.path.splitext(name)[1].lower()
            if ext in SUPPORTED_EXTENSIONS:
                yield os.path.join(root, name)


def container_path_to_host(container_path: str, mount_target: str, mount_source: str) -> str:
    relative = container_path[len(mount_target):].lstrip("/")
    return mount_source.rstrip("\\") + "\\" + relative.replace("/", "\\")


def run_scan(conn) -> dict:
    from .path_utils import DRIVE_MOUNT_SOURCE, DRIVE_MOUNT_TARGET

    with conn.cursor() as cur:
        cur.execute("SELECT id, host_path FROM registered_paths")
        registered = cur.fetchall()
        cur.execute("SELECT id, source_path, content_hash, last_modified, status FROM documents")
        existing_docs = {row["source_path"]: row for row in cur.fetchall()}

    found = {}  # host_path -> {container_path, mtime, ext}
    warnings = []

    for rp in registered:
        try:
            container_path = host_to_container_path(rp["host_path"])
        except PathOutsideMountError as exc:
            warnings.append({"registered_path": rp["host_path"], "error": str(exc)})
            continue

        if not os.path.exists(container_path):
            warnings.append(
                {"registered_path": rp["host_path"], "error": "path missing at scan time"}
            )
            continue

        for file_container_path in _walk_supported_files(container_path):
            host_path = container_path_to_host(
                file_container_path, DRIVE_MOUNT_TARGET, DRIVE_MOUNT_SOURCE
            )
            stat = os.stat(file_container_path)
            found[host_path] = {
                "container_path": file_container_path,
                "mtime": datetime.fromtimestamp(stat.st_mtime, tz=timezone.utc),
                "size_bytes": stat.st_size,
                "ext": os.path.splitext(file_container_path)[1].lower(),
            }

    new_files = []
    modified_files = []
    unchanged_count = 0

    for host_path, info in found.items():
        existing = existing_docs.get(host_path)
        # 'disabled' documents still get real change detection (so an
        # unchanged disabled file doesn't nag on every scan) — only
        # active/disabled have valid prior content to diff against.
        # failed/missing/removed have nothing usable, so they're always
        # offered again as if new.
        if existing is None or existing["status"] not in ("active", "disabled"):
            new_files.append(
                {
                    "source_path": host_path,
                    "file_type": SUPPORTED_EXTENSIONS[info["ext"]],
                    "size_bytes": info["size_bytes"],
                }
            )
            continue

        stored_mtime = existing["last_modified"]
        if stored_mtime is not None and stored_mtime.tzinfo is None:
            stored_mtime = stored_mtime.replace(tzinfo=timezone.utc)

        if stored_mtime is not None and info["mtime"] <= stored_mtime:
            unchanged_count += 1
            continue

        # mtime changed — confirm with a content hash before treating as modified
        new_hash = compute_content_hash(info["container_path"])
        if new_hash == existing["content_hash"]:
            unchanged_count += 1
            continue

        modified_files.append(
            {
                "source_path": host_path,
                "document_id": str(existing["id"]),
                "file_type": SUPPORTED_EXTENSIONS[info["ext"]],
                "size_bytes": info["size_bytes"],
            }
        )

    deleted_files = [
        {"source_path": source_path, "document_id": str(doc["id"])}
        for source_path, doc in existing_docs.items()
        if doc["status"] == "active" and source_path not in found
    ]

    return {
        "new": new_files,
        "modified": modified_files,
        "deleted": deleted_files,
        "unchanged_count": unchanged_count,
        "warnings": warnings,
    }
