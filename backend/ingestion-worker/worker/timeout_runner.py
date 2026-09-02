import multiprocessing
import traceback

from .extractors.docx import extract_docx
from .extractors.image import extract_image
from .extractors.markdown import extract_markdown
from .extractors.pdf import extract_pdf
from .extractors.pptx import extract_pptx
from .extractors.txt import extract_txt
from .extractors.xlsx_csv import extract_csv, extract_xlsx

EXTRACTORS = {
    "pdf": extract_pdf,
    "docx": extract_docx,
    "pptx": extract_pptx,
    "xlsx": extract_xlsx,
    "csv": extract_csv,
    "md": extract_markdown,
    "txt": extract_txt,
    "image": extract_image,
}


def _extract_target(conn, file_type: str, container_path: str) -> None:
    try:
        extractor = EXTRACTORS[file_type]
        result = extractor(container_path)
        conn.send(("ok", result))
    except Exception as exc:  # noqa: BLE001
        conn.send(("error", f"{exc}\n{traceback.format_exc()}"))
    finally:
        conn.close()


def extract_with_timeout(file_type: str, container_path: str, timeout_seconds: int):
    """Runs the extractor in a separate process so a genuinely hung parse
    (e.g. a decompression-bomb or pathological file) can be killed outright
    rather than just abandoned in a background thread."""
    parent_conn, child_conn = multiprocessing.Pipe()
    process = multiprocessing.Process(
        target=_extract_target, args=(child_conn, file_type, container_path)
    )
    process.start()
    process.join(timeout_seconds)

    if process.is_alive():
        process.terminate()
        process.join()
        return "timeout", None

    if parent_conn.poll():
        status, payload = parent_conn.recv()
        return status, payload

    return "error", f"extraction process exited with code {process.exitcode} and no result"
