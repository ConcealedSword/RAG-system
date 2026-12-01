from qdrant_client.http import models as qmodels

from ..embeddings import embed_query
from ..ai_provider import chunks_collection
from ..qdrant_store import get_client
from .scope import active_document_ids


def vector_search(query: str, project_scope: str | None, top_k: int) -> list[tuple[str, float]]:
    """Returns [(chunk_id, score), ...] ranked best-first, over active (+scoped) chunk vectors.

    Qdrant chunk payloads only carry document_id (no status/project_scope), so
    the active/scope filter is applied by resolving allowed document ids from
    Postgres first, then filtering the vector search to those ids.
    """
    doc_ids = active_document_ids(project_scope)
    if not doc_ids:
        return []

    query_vector = embed_query(query)
    query_filter = qmodels.Filter(
        must=[qmodels.FieldCondition(key="document_id", match=qmodels.MatchAny(any=doc_ids))]
    )

    try:
        hits = get_client().search(
            collection_name=chunks_collection(),
            query_vector=query_vector,
            query_filter=query_filter,
            limit=top_k,
            with_payload=False,
        )
    except Exception as exc:  # noqa: BLE001
        if "not found" in str(exc).lower():
            raise RuntimeError("The search index for this AI provider is not built yet. Use 'Re-index' on the Files page.") from exc
        raise
    return [(str(hit.id), hit.score) for hit in hits]
