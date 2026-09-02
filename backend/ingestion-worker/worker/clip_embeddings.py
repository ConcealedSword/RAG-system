import io

from PIL import Image
from sentence_transformers import SentenceTransformer

CLIP_MODEL_NAME = "clip-ViT-B-32"
CLIP_EMBEDDING_DIM = 512

_model = None


def _get_model() -> SentenceTransformer:
    global _model
    if _model is None:
        _model = SentenceTransformer(CLIP_MODEL_NAME)
    return _model


def embed_image(image_bytes: bytes) -> list[float]:
    image = Image.open(io.BytesIO(image_bytes)).convert("RGB")
    vector = _get_model().encode(image, convert_to_numpy=True)
    return vector.tolist()
