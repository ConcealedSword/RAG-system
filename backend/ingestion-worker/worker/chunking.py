CHUNK_SIZE_CHARS = 1000
OVERLAP_CHARS = 150


def chunk_segments(segments: list[dict]) -> list[dict]:
    """segments: list of {"page": int|None, "text": str, "chunk_type": "text"|"table"}.

    "text" segments get overlapping character-based chunking (independent
    per segment, so page numbers stay exact for citations). "table"
    segments become exactly one chunk each — a table is a single logical
    unit and splitting it loses structure, so it's kept intact rather
    than run through the same character-chunker (large tables can be
    revisited later if this ever proves too coarse in practice).

    Returns chunks: {"chunk_text", "chunk_type", "page_or_slide_number",
    "overlap_with_prev"}.
    """
    chunks = []
    for segment in segments:
        text = segment["text"].strip()
        if not text:
            continue
        page_number = segment.get("page")

        if segment.get("chunk_type") == "table":
            chunks.append(
                {
                    "chunk_text": text,
                    "chunk_type": "table",
                    "page_or_slide_number": page_number,
                    "overlap_with_prev": False,
                }
            )
            continue

        start = 0
        first_chunk_in_segment = True
        while start < len(text):
            end = min(start + CHUNK_SIZE_CHARS, len(text))
            chunk_text = text[start:end]
            chunks.append(
                {
                    "chunk_text": chunk_text,
                    "chunk_type": "text",
                    "page_or_slide_number": page_number,
                    "overlap_with_prev": not first_chunk_in_segment,
                }
            )
            first_chunk_in_segment = False
            if end == len(text):
                break
            start = end - OVERLAP_CHARS

    return chunks
