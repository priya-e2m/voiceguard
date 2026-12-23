from dataclasses import dataclass
from sqlalchemy import text
from sqlalchemy.orm import Session


@dataclass
class RetrievedChunk:
    id: str
    content: str


def retrieve_client_chunks(
    db: Session,
    client_id: str,
    query_embedding: list[float],
    limit: int = 5,
) -> list[RetrievedChunk]:
    """Retrieve top-k guide chunks for a single client, filtering by client_id in SQL WHERE."""
    from app.config import get_settings
    from app.auth.jwt import CurrentUser, get_owned_client
    owner = db.info.get("owner_id")
    if not owner:
        raise ValueError("Owner context required for retrieval")
    get_owned_client(client_id, CurrentUser(str(owner), "", "authenticated"), db)
    settings = get_settings()
    embedding_literal = "[" + ",".join(str(x) for x in query_embedding) + "]"
    stmt = text(
        """
        SELECT id, content
        FROM guide_chunks
        WHERE client_id = :client_id
          AND guide_id = (SELECT id FROM brand_guides WHERE client_id = :client_id AND is_active = true ORDER BY created_at DESC LIMIT 1)
          AND guide_id IN (SELECT id FROM brand_guides WHERE client_id = :client_id AND embedding_model = :model AND embedding_dim = :dim)
        ORDER BY embedding <=> CAST(:query_embedding AS vector)
        LIMIT :limit
        """
    )
    rows = db.execute(
        stmt,
        {
            "client_id": client_id,
            "query_embedding": embedding_literal,
            "limit": limit,
            "model": settings.embedding_model,
            "dim": settings.embedding_dimension,
        },
    ).fetchall()
    return [RetrievedChunk(id=str(row.id), content=row.content) for row in rows]

