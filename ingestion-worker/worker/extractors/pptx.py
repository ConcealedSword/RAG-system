from pptx import Presentation
from pptx.enum.shapes import MSO_SHAPE_TYPE


def extract_pptx(container_path: str) -> dict:
    prs = Presentation(container_path)
    slide_width = prs.slide_width
    slide_height = prs.slide_height

    segments = []
    images = []

    for slide_index, slide in enumerate(prs.slides, start=1):
        texts = []
        for shape in slide.shapes:
            if shape.has_text_frame and shape.text_frame.text.strip():
                texts.append(shape.text_frame.text)

            if shape.shape_type == MSO_SHAPE_TYPE.PICTURE:
                try:
                    image_bytes = shape.image.blob
                except Exception:  # noqa: BLE001
                    continue
                bbox = None
                if slide_width and slide_height:
                    bbox = {
                        "x": shape.left / slide_width,
                        "y": shape.top / slide_height,
                        "width": shape.width / slide_width,
                        "height": shape.height / slide_height,
                    }
                images.append({"bytes": image_bytes, "page": slide_index, "bbox": bbox})

            if shape.has_table:
                rows_text = [
                    " | ".join(cell.text for cell in row.cells) for row in shape.table.rows
                ]
                if rows_text:
                    segments.append(
                        {"page": slide_index, "text": "\n".join(rows_text), "chunk_type": "table"}
                    )

        slide_text = "\n\n".join(t for t in texts if t.strip())
        if slide_text.strip():
            segments.append({"page": slide_index, "text": slide_text, "chunk_type": "text"})

    return {"segments": segments, "images": images}
