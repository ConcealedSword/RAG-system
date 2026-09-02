import os
import re

HEADING_RE = re.compile(r"^(#{1,6})\s+.*$", re.MULTILINE)
IMAGE_RE = re.compile(r"!\[[^\]]*\]\(([^)\s]+)(?:\s+\"[^\"]*\")?\)")
TABLE_ROW_RE = re.compile(r"^\|.*\|\s*$")
TABLE_SEP_RE = re.compile(r"^\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)+\|?\s*$")


def _split_by_headings(text: str) -> list[str]:
    """Splits at every `#`..`######` heading line so a chunk never
    straddles two unrelated sections."""
    positions = [m.start() for m in HEADING_RE.finditer(text)]
    if not positions or positions[0] != 0:
        positions = [0] + positions
    positions.append(len(text))
    sections = []
    for i in range(len(positions) - 1):
        section = text[positions[i] : positions[i + 1]].strip()
        if section:
            sections.append(section)
    return sections


def _extract_gfm_tables(section_text: str) -> tuple[str, list[str]]:
    """Pulls GFM tables (header row + `---`-style separator row + data
    rows) out of a section, returning (remaining prose, table texts)."""
    lines = section_text.split("\n")
    remaining, tables = [], []
    i = 0
    while i < len(lines):
        if (
            TABLE_ROW_RE.match(lines[i])
            and i + 1 < len(lines)
            and TABLE_SEP_RE.match(lines[i + 1])
        ):
            table_lines = [lines[i], lines[i + 1]]
            j = i + 2
            while j < len(lines) and TABLE_ROW_RE.match(lines[j]):
                table_lines.append(lines[j])
                j += 1
            tables.append("\n".join(table_lines))
            i = j
        else:
            remaining.append(lines[i])
            i += 1
    return "\n".join(remaining), tables


def extract_markdown(container_path: str) -> dict:
    with open(container_path, "r", encoding="utf-8", errors="replace") as f:
        raw_text = f.read()

    base_dir = os.path.dirname(container_path)
    segments = []

    for section in _split_by_headings(raw_text):
        remaining_text, tables = _extract_gfm_tables(section)
        if remaining_text.strip():
            segments.append({"page": None, "text": remaining_text.strip(), "chunk_type": "text"})
        for table_text in tables:
            segments.append({"page": None, "text": table_text, "chunk_type": "table"})

    images = []
    for match in IMAGE_RE.finditer(raw_text):
        rel_path = match.group(1)
        if rel_path.startswith(("http://", "https://")):
            continue  # remote images aren't extractable from a local file read
        resolved = os.path.normpath(os.path.join(base_dir, rel_path))
        if not os.path.isfile(resolved):
            continue
        try:
            with open(resolved, "rb") as img_f:
                image_bytes = img_f.read()
        except OSError:
            continue
        images.append({"bytes": image_bytes, "page": None, "bbox": None})

    return {"segments": segments, "images": images}
