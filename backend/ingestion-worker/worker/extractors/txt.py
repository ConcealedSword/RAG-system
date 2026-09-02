def extract_txt(container_path: str) -> dict:
    with open(container_path, "r", encoding="utf-8", errors="replace") as f:
        text = f.read()
    return {"segments": [{"page": None, "text": text, "chunk_type": "text"}], "images": []}
