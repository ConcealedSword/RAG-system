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
    rather than just abandoned in a background thread.

    The result is read from the pipe WHILE waiting. (Waiting for the process
    to exit first deadlocks on any result bigger than the ~64 KB pipe buffer,
    such as a picture or a large spreadsheet: the child blocks writing, the
    parent blocks waiting, and the file is wrongly reported as timed out.)"""
    parent_conn, child_conn = multiprocessing.Pipe(duplex=False)
    process = multiprocessing.Process(
        target=_extract_target, args=(child_conn, file_type, container_path)
    )
    process.start()
    child_conn.close()  # parent keeps only the read end, so a dead child gives EOF

    try:
        if parent_conn.poll(timeout_seconds):
            try:
                status, payload = parent_conn.recv()
            except EOFError:
                status, payload = "error", f"extraction process exited with code {process.exitcode} and no result"
            process.join(5)
            if process.is_alive():
                process.kill()
                process.join()
            return status, payload

        # no result within the time limit
        process.terminate()
        process.join(5)
        if process.is_alive():
            # the child inherits the web server's SIGTERM handler, which does not
            # exit it - hard kill so the worker never waits here forever
            process.kill()
            process.join()
        return "timeout", None
    finally:
        parent_conn.close()
