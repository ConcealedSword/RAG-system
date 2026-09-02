def extract_image(container_path: str) -> dict:
    """A standalone image file has no text to chunk — it's handled
    entirely through the images/CLIP/VLM pipeline. Still always gets a
    CLIP embedding even with no readable content, per the product spec."""
    with open(container_path, "rb") as f:
        image_bytes = f.read()
    return {"segments": [], "images": [{"bytes": image_bytes, "page": None, "bbox": None}]}
