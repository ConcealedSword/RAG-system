import csv

import openpyxl

MAX_ROWS_PER_TABLE_CHUNK = 50


def _rows_to_chunks(headers: list, rows: list[list]) -> list[str]:
    chunks = []
    for start in range(0, len(rows), MAX_ROWS_PER_TABLE_CHUNK):
        batch = rows[start : start + MAX_ROWS_PER_TABLE_CHUNK]
        lines = []
        if headers:
            lines.append(" | ".join(str(h) if h is not None else "" for h in headers))
        for row in batch:
            lines.append(" | ".join(str(c) if c is not None else "" for c in row))
        chunks.append("\n".join(lines))
    return chunks


def extract_xlsx(container_path: str) -> dict:
    wb = openpyxl.load_workbook(container_path, data_only=True, read_only=True)
    segments = []
    for sheet_index, sheet_name in enumerate(wb.sheetnames, start=1):
        ws = wb[sheet_name]
        rows = [list(row) for row in ws.iter_rows(values_only=True)]
        if not rows:
            continue
        headers = rows[0]
        data_rows = rows[1:]
        for text in _rows_to_chunks(headers, data_rows):
            segments.append({"page": sheet_index, "text": f"Sheet: {sheet_name}\n{text}", "chunk_type": "table"})
    wb.close()
    return {"segments": segments, "images": []}


def extract_csv(container_path: str) -> dict:
    with open(container_path, newline="", encoding="utf-8-sig", errors="replace") as f:
        rows = list(csv.reader(f))
    if not rows:
        return {"segments": [], "images": []}
    headers, data_rows = rows[0], rows[1:]
    segments = [
        {"page": None, "text": text, "chunk_type": "table"}
        for text in _rows_to_chunks(headers, data_rows)
    ]
    return {"segments": segments, "images": []}
