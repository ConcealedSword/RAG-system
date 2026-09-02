from fastapi import APIRouter
from pydantic import BaseModel

from ..retrieval import retrieve
from ..retrieval.pipeline import DEFAULT_TOP_K

router = APIRouter(prefix="/retrieval", tags=["retrieval"])


class RetrievalQueryRequest(BaseModel):
    query: str
    project_scope: str | None = None
    top_k: int = DEFAULT_TOP_K


@router.post("/query")
def query_retrieval(req: RetrievalQueryRequest):
    """Manual entry point for exercising the Milestone 4 retrieval step directly
    (BM25 + vector search + RRF fusion), ahead of Milestone 5 wiring it into
    the ReAct/generation loop. Not the end-user chat endpoint."""
    chunks = retrieve(req.query, project_scope=req.project_scope, top_k=req.top_k)
    return {"query": req.query, "project_scope": req.project_scope, "chunks": chunks}
