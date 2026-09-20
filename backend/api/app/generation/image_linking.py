from ..db import get_connection


def find_image_for_caption_chunk(chunk: dict) -> dict | None:
    """Resolves an `image_caption` chunk back to its `images` row.

    There is no direct FK from chunks to images (a caption chunk's text is
    a copy of images.caption_text, written by the ingestion pipeline as a
    synthetic chunk so it flows through the same embedding path as normal
    text). Matched via document_id + page_or_slide_number + caption_text,
    which is unambiguous in practice since two images captioned identically
    on the same page/slide of the same document would be indistinguishable
    to a reader anyway.
    """
    if chunk.get("chunk_type") != "image_caption":
        return None

    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, blob_path, page_or_slide_number, bounding_box
                FROM images
                WHERE document_id = %s
                  AND caption_text = %s
                  AND page_or_slide_number IS NOT DISTINCT FROM %s
                LIMIT 1
                """,
                (chunk["document_id"], chunk["chunk_text"], chunk["page_or_slide_number"]),
            )
            row = cur.fetchone()
    return dict(row) if row else None
