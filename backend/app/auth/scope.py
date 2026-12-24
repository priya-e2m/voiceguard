from sqlalchemy import event, select
from sqlalchemy.orm import Session, with_loader_criteria

from app.models import Client, Draft, DraftVersion, BrandGuide, GuideChunk, Rule, Review, Suggestion, Rewrite, ActivityEvent, IngestionJob, IngestionStep, ChatSession, ChatMessage


@event.listens_for(Session, "do_orm_execute")
def scope_queries(state):
    uid = state.session.info.get("owner_id")
    if not uid or not state.is_select:
        return
    ids = select(Client.__table__.c.id).where(Client.__table__.c.owner_id == uid)
    reviews = select(Review.__table__.c.id).where(Review.__table__.c.client_id.in_(ids))
    jobs = select(IngestionJob.__table__.c.id).where(IngestionJob.__table__.c.client_id.in_(ids))
    for cls in (Draft, DraftVersion, BrandGuide, GuideChunk, Rule, Review, ActivityEvent, IngestionJob, ChatSession, ChatMessage):
        state.statement = state.statement.options(with_loader_criteria(cls, cls.client_id.in_(ids), include_aliases=True))
    state.statement = state.statement.options(
        with_loader_criteria(Client, Client.owner_id == uid, include_aliases=True),
        with_loader_criteria(Suggestion, Suggestion.review_id.in_(reviews), include_aliases=True),
        with_loader_criteria(Rewrite, Rewrite.review_id.in_(reviews), include_aliases=True),
        with_loader_criteria(IngestionStep, IngestionStep.job_id.in_(jobs), include_aliases=True),
    )
