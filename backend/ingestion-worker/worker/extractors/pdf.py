import io

import fitz  # pymupdf
import numpy as np
import pdfplumber
from PIL import Image
from pypdf import PdfReader

MIN_TEXT_LENGTH_BEFORE_OCR = 20

_ocr = None


def _get_ocr():
    global _ocr
    if _ocr is None:
        from paddleocr import PaddleOCR

        _ocr = PaddleOCR(use_angle_cls=True, lang="en", show_log=False)
    return _ocr


def _ocr_page(fitz_doc, page_index: int) -> str:
    page = fitz_doc[page_index]
    pix = page.get_pixmap(dpi=200)
    img_bytes = pix.tobytes("png")
    image = Image.open(io.BytesIO(img_bytes)).convert("RGB")
    result = _get_ocr().ocr(np.array(image), cls=True)
    lines = []
    if result and result[0]:
        for line in result[0]:
            lines.append(line[1][0])
    return "\n".join(lines)


def _extract_tables(container_path: str) -> list[dict]:
    table_segments = []
    with pdfplumber.open(container_path) as pdf:
        for i, page in enumerate(pdf.pages, start=1):
            for table in page.extract_tables():
                if not table or len(table) < 2:
                    continue
                rows_text = [
                    " | ".join(str(cell) if cell is not None else "" for cell in row)
                    for row in table
                ]
                table_segments.append(
                    {"page": i, "text": "\n".join(rows_text), "chunk_type": "table"}
                )
    return table_segments


def _extract_images(fitz_doc) -> list[dict]:
    """bbox is normalized to 0-1 fractions of the page (x/y/width/height),
    matching pptx.py's convention, so the frontend highlight overlay can
    treat every file type's bounding_box the same way regardless of the
    page's actual point/pixel dimensions."""
    images = []
    for page_index in range(len(fitz_doc)):
        page = fitz_doc[page_index]
        page_width = page.rect.width
        page_height = page.rect.height
        for img in page.get_images(full=True):
            xref = img[0]
            try:
                base_image = fitz_doc.extract_image(xref)
            except Exception:  # noqa: BLE001
                continue
            image_bytes = base_image.get("image")
            if not image_bytes:
                continue
            bbox = None
            try:
                rects = page.get_image_rects(xref)
                if rects and page_width and page_height:
                    r = rects[0]
                    bbox = {
                        "x": r.x0 / page_width,
                        "y": r.y0 / page_height,
                        "width": (r.x1 - r.x0) / page_width,
                        "height": (r.y1 - r.y0) / page_height,
                    }
            except Exception:  # noqa: BLE001
                pass
            images.append({"bytes": image_bytes, "page": page_index + 1, "bbox": bbox})
    return images


def extract_pdf(container_path: str) -> dict:
    """Digital text per page, falling back to PaddleOCR for pages with no
    (or negligible) embedded text layer; table extraction via pdfplumber;
    embedded raster images extracted via PyMuPDF for the CLIP/VLM
    pipeline. Table segments are appended after all text segments — chunk
    order follows that grouping rather than perfectly interleaving with
    the page each table came from (each table chunk still carries its own
    correct page number for citations)."""
    reader = PdfReader(container_path)
    fitz_doc = fitz.open(container_path)

    text_segments = []
    for i, page in enumerate(reader.pages, start=1):
        text = (page.extract_text() or "").strip()
        if len(text) < MIN_TEXT_LENGTH_BEFORE_OCR:
            text = _ocr_page(fitz_doc, i - 1)
        text_segments.append({"page": i, "text": text, "chunk_type": "text"})

    table_segments = _extract_tables(container_path)
    images = _extract_images(fitz_doc)
    fitz_doc.close()

    return {"segments": text_segments + table_segments, "images": images}
