from datetime import datetime
from typing import Literal, Optional
from pydantic import AliasChoices, BaseModel, ConfigDict, Field


class ClientCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(..., min_length=1, max_length=255)
    industry: str = Field(..., min_length=1, max_length=255)
    brand_voice: str = Field(..., min_length=1)


class ClientOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    name: str
    industry: str
    brand_voice: str
    created_at: datetime
    guide_status: str = "Pending"
    rules_count: int = 0
    chunks_count: int = 0
    score: Optional[float] = None
    max_length: Optional[int] = None


class ClientDetailOut(ClientOut):
    guide_status: Optional[str] = None


class GuideUploadResponse(BaseModel):
    guide_id: str
    status: str
    chunks_count: int = 0
    rules_count: int = 0


class RuleOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    client_id: str
    guide_id: str
    rule_type: str
    pattern: str
    replacement: Optional[str] = None
    original_quote: str
    severity: str


class SuggestionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    review_id: str
    rule_id: Optional[str] = None
    source: Literal["code", "ai"]
    issue_type: str
    start_offset: int
    end_offset: int
    original_text: str
    rule_quote: str
    explanation: str
    suggested_fix: str
    status: Literal["pending", "accepted", "dismissed"]


class ReviewCreate(BaseModel):
    client_id: str
    draft: str = Field(..., min_length=1)


class ReviewOut(BaseModel):
    draft_id: Optional[str] = None
    model_config = ConfigDict(from_attributes=True)

    id: str
    client_id: str
    original_draft: str
    final_draft: Optional[str] = None
    status: Literal["pending", "finalized"]
    created_at: datetime
    finalized_at: Optional[datetime] = None
    warnings: list[str] = Field(default_factory=list)
    suggestions: list[SuggestionOut] = Field(default_factory=list)
    cached: bool = False


class SuggestionStatusUpdate(BaseModel):
    status: Literal["accepted", "dismissed"]


class ReviewFinalize(BaseModel):
    final_draft: str = Field(..., min_length=1)


class RewriteChange(BaseModel):
    original: str
    revised: str
    rule_quote: str


class RewriteVerification(BaseModel):
    hard_violations: int
    ai_issues: int
    attempts: int
    status: Literal["verified", "partial"]
    score: int


class RewriteResponse(BaseModel):
    rewritten_text: str
    changes: list[RewriteChange] = Field(default_factory=list)
    verification: RewriteVerification


class DraftCreate(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    title: str = Field(..., min_length=1, max_length=255)
    current_text: str = Field(default="", validation_alias=AliasChoices("current_text", "text"))
    writer_name: Optional[str] = Field(default=None, max_length=255)


class DraftUpdate(BaseModel):
    title: Optional[str] = Field(default=None, min_length=1, max_length=255)
    current_text: Optional[str] = None
    status: Optional[Literal["draft", "in_review", "finalized", "archived"]] = None
    writer_name: Optional[str] = Field(default=None, max_length=255)
    change_type: Literal["created", "manual_edit", "accepted_suggestion", "rewrite_applied", "assistant_generated", "restore"] = "manual_edit"
    summary: Optional[str] = Field(default=None, max_length=512)


class DraftVersionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    draft_id: str
    client_id: str
    version_number: int
    text: str
    change_type: Literal["created", "manual_edit", "accepted_suggestion", "rewrite_applied", "assistant_generated", "restore"]
    summary: Optional[str] = None
    created_at: datetime


class DraftOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    client_id: str
    title: str
    current_text: str
    status: Literal["draft", "in_review", "finalized", "archived"]
    writer_name: Optional[str] = None
    latest_score: Optional[int] = None
    created_at: datetime
    updated_at: datetime
    version_count: int = 1
    review_count: int = 0
    last_reviewed_at: Optional[datetime] = None


class DraftDetailOut(DraftOut):
    versions: list[DraftVersionOut] = Field(default_factory=list)


class DiffOut(BaseModel):
    draft_id: str
    version_a: int
    version_b: int
    unified_diff: str
    added_lines: int
    removed_lines: int


class ActivityEventOut(BaseModel):
    model_config = ConfigDict(from_attributes=True, populate_by_name=True)

    id: str
    client_id: str
    draft_id: Optional[str] = None
    event_type: str
    metadata: dict = Field(default_factory=dict, validation_alias="event_metadata")
    created_at: datetime


class ViolatedRuleStat(BaseModel):
    rule_id: str
    pattern: str
    rule_type: str
    count: int


class WorkspaceStatsOut(BaseModel):
    client_id: str
    drafts_count: int
    reviews_count: int
    avg_score: Optional[float] = None
    last_activity: Optional[datetime] = None
    most_violated_rules: list[ViolatedRuleStat] = Field(default_factory=list)
    active_drafts: int = 0
    in_review_drafts: int = 0
    finalized_drafts: int = 0
    archived_drafts: int = 0
    score_trend: list[dict] = Field(default_factory=list)
    top_issue_types: list[dict] = Field(default_factory=list)


class IngestionStepOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    job_id: str
    step_key: str
    status: Literal["waiting", "running", "done", "failed", "skipped"]
    metrics: dict = Field(default_factory=dict)
    started_at: Optional[datetime] = None
    finished_at: Optional[datetime] = None
    error: Optional[str] = None


class IngestionJobOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    client_id: str
    guide_id: str
    status: Literal["processing", "completed", "failed"]
    overall_progress: int
    started_at: datetime
    finished_at: Optional[datetime] = None
    error: Optional[str] = None
    steps: list[IngestionStepOut] = Field(default_factory=list)


class GuideVersionOut(BaseModel):
    embedding_model: Optional[str] = None
    embedding_dim: Optional[int] = None
    model_config = ConfigDict(from_attributes=True)

    id: str
    client_id: str
    filename: str
    version: int
    status: str
    is_active: bool
    created_at: datetime
    chunks_count: int = 0
    rules_count: int = 0


class GuideChunkOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    client_id: str
    guide_id: str
    section: str
    content: str
    embedding_status: str
    token_count: int
    created_at: datetime


class RetrievalTestRequest(BaseModel):
    query: str = Field(..., min_length=1)
    top_k: int = Field(default=5, ge=1, le=20)


class RetrievalMatchOut(BaseModel):
    chunk_id: str
    guide_id: str
    section: str
    content: str
    similarity: float


class IngestionRetryRequest(BaseModel):
    from_step: Optional[
        Literal[
            "uploaded",
            "text_extracted",
            "chunked",
            "embedded",
            "vectors_stored",
            "rules_extracted",
            "ready",
        ]
    ] = None


