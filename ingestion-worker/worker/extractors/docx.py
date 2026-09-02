from docx import Document


def extract_docx(container_path: str) -> dict:
    """DOCX has no reliable page concept via python-docx, so the whole
    document is one text segment. Embedded-image extraction isn't in
    scope for DOCX (only PPTX/PDF/Markdown are, per the Build Plan)."""
    doc = Document(container_path)
    paragraphs = [p.text for p in doc.paragraphs if p.text.strip()]
    full_text = "\n\n".join(paragraphs)
    return {
        "segments": [{"page": None, "text": full_text, "chunk_type": "text"}],
        "images": [],
    }
