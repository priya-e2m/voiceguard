import difflib
from datetime import datetime, timezone
from typing import Optional

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models.entities import ActivityEvent, Draft, DraftVersion, Review, Rule, Suggestion
from app.schemas.schemas import (
    DiffOut,
    DraftCreate,
    DraftUpdate,
    ViolatedRuleStat,
    WorkspaceStatsOut,
)

AUTOSAVE_DEBOUNCE_SECONDS = 60


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _log_activity(
    db: Session,
    client_id: str,
    event_type: str,
    draft_id: Optional[str] = None,
    metadata: Optional[dict] = None,
) -> ActivityEvent:
    event = ActivityEvent(
        client_id=client_id,
        draft_id=draft_id,
        event_type=event_type,
        event_metadata=metadata or {},
    )
    db.add(event)
    return event


def create_draft(db: Session, client_id: str, data: DraftCreate) -> Draft:
    """Create a new draft with initial version v1 and an activity event."""
    draft = Draft(
        client_id=client_id,
        title=data.title,
        current_text=data.current_text,
        status="draft",
        writer_name=data.writer_name,
    )
    db.add(draft)
    db.flush()

    v1 = DraftVersion(
        draft_id=draft.id,
        client_id=client_id,
        version_number=1,
        text=data.current_text,
        change_type="created",
        summary="Initial draft created",
    )
    db.add(v1)
    _log_activity(
        db,
        client_id=client_id,
        draft_id=draft.id,
        event_type="draft_created",
        metadata={"title": draft.title, "version_number": 1},
    )
    db.commit()
    db.refresh(draft)
    return draft


def update_draft(
    db: Session,
    client_id: str,
    draft_id: str,
    data: DraftUpdate,
) -> Optional[Draft]:
    """Update draft fields and manage debounced autosave versioning."""
    draft = (
        db.query(Draft)
        .filter(Draft.id == draft_id, Draft.client_id == client_id)
        .first()
    )
    if not draft:
        return None

    if data.title is not None:
        draft.title = data.title
    if data.status is not None:
        draft.status = data.status
    if data.writer_name is not None:
        draft.writer_name = data.writer_name

    if data.current_text is not None and data.current_text != draft.current_text:
        now = _utcnow()
        latest_version = (
            db.query(DraftVersion)
            .filter(DraftVersion.draft_id == draft.id, DraftVersion.client_id == client_id)
            .order_by(DraftVersion.version_number.desc())
            .first()
        )

        draft.current_text = data.current_text
        draft.updated_at = now

        can_collapse = (
            latest_version is not None
            and data.change_type == "manual_edit"
            and latest_version.change_type == "manual_edit"
            and (now - latest_version.created_at).total_seconds() <= AUTOSAVE_DEBOUNCE_SECONDS
        )

        if can_collapse:
            latest_version.text = data.current_text
            if data.summary is not None:
                latest_version.summary = data.summary
        else:
            next_version_number = (latest_version.version_number + 1) if latest_version else 1
            new_version = DraftVersion(
                draft_id=draft.id,
                client_id=client_id,
                version_number=next_version_number,
                text=data.current_text,
                change_type=data.change_type,
                summary=data.summary,
            )
            db.add(new_version)
            _log_activity(
                db,
                client_id=client_id,
                draft_id=draft.id,
                event_type="draft_version_created",
                metadata={
                    "version_number": next_version_number,
                    "change_type": data.change_type,
                },
            )
    else:
        draft.updated_at = _utcnow()

    db.commit()
    db.refresh(draft)
    return draft


def restore_version(
    db: Session,
    client_id: str,
    draft_id: str,
    version_id: str,
) -> Optional[Draft]:
    """Restore a previous version by creating a new version with change_type='restore'."""
    draft = (
        db.query(Draft)
        .filter(Draft.id == draft_id, Draft.client_id == client_id)
        .first()
    )
    if not draft:
        return None

    target_version = (
        db.query(DraftVersion)
        .filter(
            DraftVersion.id == version_id,
            DraftVersion.draft_id == draft_id,
            DraftVersion.client_id == client_id,
        )
        .first()
    )
    if not target_version:
        return None

    latest_version = (
        db.query(DraftVersion)
        .filter(DraftVersion.draft_id == draft_id, DraftVersion.client_id == client_id)
        .order_by(DraftVersion.version_number.desc())
        .first()
    )
    next_version_number = (latest_version.version_number + 1) if latest_version else 1

    restored_version = DraftVersion(
        draft_id=draft.id,
        client_id=client_id,
        version_number=next_version_number,
        text=target_version.text,
        change_type="restore",
        summary=f"Restored from v{target_version.version_number}",
    )
    db.add(restored_version)

    draft.current_text = target_version.text
    draft.updated_at = _utcnow()

    _log_activity(
        db,
        client_id=client_id,
        draft_id=draft.id,
        event_type="draft_version_restored",
        metadata={
            "restored_from_version": target_version.version_number,
            "new_version_number": next_version_number,
        },
    )
    db.commit()
    db.refresh(draft)
    return draft


def compute_diff(
    db: Session,
    client_id: str,
    draft_id: str,
    version_a_id: str,
    version_b_id: str,
) -> Optional[DiffOut]:
    """Compute a unified line diff between two versions of a draft."""
    version_a = (
        db.query(DraftVersion)
        .filter(
            DraftVersion.id == version_a_id,
            DraftVersion.draft_id == draft_id,
            DraftVersion.client_id == client_id,
        )
        .first()
    )
    version_b = (
        db.query(DraftVersion)
        .filter(
            DraftVersion.id == version_b_id,
            DraftVersion.draft_id == draft_id,
            DraftVersion.client_id == client_id,
        )
        .first()
    )
    if not version_a or not version_b:
        return None

    lines_a = version_a.text.splitlines(keepends=True)
    lines_b = version_b.text.splitlines(keepends=True)
    diff_lines = list(
        difflib.unified_diff(
            lines_a,
            lines_b,
            fromfile=f"v{version_a.version_number}",
            tofile=f"v{version_b.version_number}",
        )
    )

    added_lines = sum(
        1 for line in diff_lines if line.startswith("+") and not line.startswith("+++")
    )
    removed_lines = sum(
        1 for line in diff_lines if line.startswith("-") and not line.startswith("---")
    )

    return DiffOut(
        draft_id=draft_id,
        version_a=version_a.version_number,
        version_b=version_b.version_number,
        unified_diff="".join(diff_lines),
        added_lines=added_lines,
        removed_lines=removed_lines,
    )


def archive_draft(db: Session, client_id: str, draft_id: str) -> Optional[Draft]:
    """Soft-delete a draft by setting status='archived' and logging an activity event."""
    draft = (
        db.query(Draft)
        .filter(Draft.id == draft_id, Draft.client_id == client_id)
        .first()
    )
    if not draft:
        return None

    draft.status = "archived"
    draft.updated_at = _utcnow()

    _log_activity(
        db,
        client_id=client_id,
        draft_id=draft.id,
        event_type="draft_archived",
        metadata={"title": draft.title},
    )
    db.commit()
    db.refresh(draft)
    return draft


def get_workspace_stats(db: Session, client_id: str) -> WorkspaceStatsOut:
    """Compute workspace-level statistics strictly scoped to client_id."""
    drafts_count = (
        db.query(func.count(Draft.id))
        .filter(Draft.client_id == client_id, Draft.status != "archived")
        .scalar()
        or 0
    )

    reviews_count = (
        db.query(func.count(Review.id))
        .filter(Review.client_id == client_id)
        .scalar()
        or 0
    )

    avg_score_raw = (
        db.query(func.avg(Draft.latest_score))
        .filter(Draft.client_id == client_id, Draft.latest_score.isnot(None))
        .scalar()
    )
    avg_score = round(float(avg_score_raw), 2) if avg_score_raw is not None else None

    last_activity = (
        db.query(func.max(ActivityEvent.created_at))
        .filter(ActivityEvent.client_id == client_id)
        .scalar()
    )

    violated_rows = (
        db.query(
            Rule.id,
            Rule.pattern,
            Rule.rule_type,
            func.count(Suggestion.id).label("violation_count"),
        )
        .join(Suggestion, Suggestion.rule_id == Rule.id)
        .join(Review, Review.id == Suggestion.review_id)
        .filter(Review.client_id == client_id, Rule.client_id == client_id)
        .group_by(Rule.id, Rule.pattern, Rule.rule_type)
        .order_by(func.count(Suggestion.id).desc())
        .limit(5)
        .all()
    )

    most_violated_rules = [
        ViolatedRuleStat(
            rule_id=row.id,
            pattern=row.pattern,
            rule_type=row.rule_type,
            count=row.violation_count,
        )
        for row in violated_rows
    ]

    return WorkspaceStatsOut(
        client_id=client_id,
        drafts_count=drafts_count,
        reviews_count=reviews_count,
        avg_score=avg_score,
        last_activity=last_activity,
        most_violated_rules=most_violated_rules,
    )
