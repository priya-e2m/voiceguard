from datetime import datetime
from typing import Literal, Optional
from pydantic import BaseModel, ConfigDict, Field


class ClientCreate(BaseModel):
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


class GuideUploadResponse(BaseModel):
    guide_id: str
    status: str
    chunks_count: int
    rules_count: int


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
