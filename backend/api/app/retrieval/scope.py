from ..db import get_connection


def active_document_ids(project_scope: str | None) -> list[str]:
    """Ids of `active` documents, optionally filtered to a project_scope."""
    with get_connection() as conn:
        with conn.cursor() as cur:
            if project_scope:
                cur.execute(
                    "SELECT id FROM documents WHERE status = 'active' AND project_scope = %s",
                    (project_scope,),
                )
            else:
                cur.execute("SELECT id FROM documents WHERE status = 'active'")
            return [str(row["id"]) for row in cur.fetchall()]
