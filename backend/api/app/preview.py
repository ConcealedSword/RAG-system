import hashlib
import os
import shutil
import subprocess
import tempfile

PREVIEW_CACHE_DIR = os.environ.get("PREVIEW_CACHE_DIR", "/tmp/preview-cache")

# Formats LibreOffice headless can convert straight to PDF.
CONVERTIBLE_FILE_TYPES = {"docx", "pptx", "xlsx", "csv", "md", "txt"}

# LibreOffice has no Markdown importer, so notes (.md) and plain text (.txt)
# are both previewed as plain text: a faithful view of what the file contains.
PLAIN_TEXT_FILE_TYPES = {"md", "txt"}


class PreviewConversionError(RuntimeError):
    pass


def _cache_path(content_hash: str) -> str:
    os.makedirs(PREVIEW_CACHE_DIR, exist_ok=True)
    safe_key = hashlib.sha256(content_hash.encode()).hexdigest()
    return os.path.join(PREVIEW_CACHE_DIR, f"{safe_key}.pdf")


def get_preview_pdf_path(container_source_path: str, file_type: str, content_hash: str) -> str:
    """Returns a container-local path to a PDF suitable for react-pdf preview.

    - `pdf` files are returned as-is (native rendering, no conversion).
    - `docx`/`pptx`/`xlsx`/`csv`/`md`/`txt` are converted via LibreOffice headless,
      cached on disk keyed by content_hash so re-previewing the same
      ingested version of a document doesn't reconvert every request.
    - `image` files aren't convertible to a meaningful PDF preview; the
      frontend renders these directly as an <img>, not via this function.
    """
    if file_type == "pdf":
        return container_source_path

    if file_type not in CONVERTIBLE_FILE_TYPES:
        raise PreviewConversionError(f"No PDF preview available for file_type={file_type}")

    cached = _cache_path(content_hash)
    if os.path.exists(cached):
        return cached

    with tempfile.TemporaryDirectory() as tmp_dir:
        source_for_conversion = container_source_path
        if file_type in PLAIN_TEXT_FILE_TYPES:
            # Hand LibreOffice a .txt copy so it picks its plain-text importer.
            source_for_conversion = os.path.join(tmp_dir, "source.txt")
            shutil.copyfile(container_source_path, source_for_conversion)
        out_dir = os.path.join(tmp_dir, "out")
        os.makedirs(out_dir)
        result = subprocess.run(
            [
                "soffice",
                "--headless",
                "--norestore",
                "--convert-to",
                "pdf",
                "--outdir",
                out_dir,
                source_for_conversion,
            ],
            capture_output=True,
            timeout=120,
        )
        if result.returncode != 0:
            raise PreviewConversionError(
                f"LibreOffice conversion failed (exit {result.returncode}): {result.stderr.decode(errors='replace')}"
            )

        produced = [f for f in os.listdir(out_dir) if f.lower().endswith(".pdf")]
        if not produced:
            raise PreviewConversionError("LibreOffice reported success but produced no PDF")

        produced_path = os.path.join(out_dir, produced[0])
        os.makedirs(PREVIEW_CACHE_DIR, exist_ok=True)
        os.replace(produced_path, cached)

    return cached
