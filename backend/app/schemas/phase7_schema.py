"""
Phase 7 Pydantic Schemas:
- Interview rubric scoring (`1-5` ratings + notes -> `0-100` interview score + Initial outcome)
- Final performance score breakdown & finalist ranking (HR/Admin ONLY — never returned to applicants)
- HR Decision (`Selected` / `Not Selected` + note + optional message to applicant)
- Job Offer (`Offer Sent`, `Accepted`, `Declined`, `Expired` — applicant view strictly excludes scores/weights)
"""

from __future__ import annotations

from datetime import datetime
from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, ConfigDict, Field


class RubricRatingItemInput(BaseModel):
    model_config = ConfigDict(extra="ignore")

    criterion_id: str
    label: Optional[str] = None
    rating: float = Field(ge=1.0, le=5.0)
    note: Optional[str] = ""


class RecordInterviewScoreRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")

    stage: Literal["initial", "final"]
    interview_id: Optional[int] = None
    criteria_ratings: List[RubricRatingItemInput] = Field(min_length=1)
    overall_notes: Optional[str] = ""
    result: Optional[Literal["Passed", "Not Selected", "Completed"]] = None


class InterviewScorecardResponse(BaseModel):
    model_config = ConfigDict(extra="ignore")

    id: int
    application_id: int
    job_id: int
    interview_id: Optional[int] = None
    stage: str
    criteria_ratings: List[Dict[str, Any]]
    overall_notes: Optional[str] = None
    interview_score: float
    result: Optional[str] = None
    scored_by: Optional[str] = None
    scored_at: datetime
    updated_at: datetime


class FinalScoreBreakdownItem(BaseModel):
    model_config = ConfigDict(extra="ignore")

    key: str
    label: str
    applicable: bool
    completed: bool
    raw_score: Optional[float] = None
    configured_weight: float
    effective_weight: float
    contribution: Optional[float] = None
    status_label: str  # "Scored" | "Pending" | "Not applicable"


class FinalPerformanceSnapshotResponse(BaseModel):
    model_config = ConfigDict(extra="ignore")

    application_id: int
    job_id: int
    status: str  # "Complete" | "Pending"
    final_score: Optional[float] = None
    partial_score: float = 0.0
    completed_weight_pct: float = 0.0
    missing_component_policy: str
    weights_used: Dict[str, float]
    effective_weights: Dict[str, float]
    breakdown: List[FinalScoreBreakdownItem]
    job_match_score: Optional[float] = None
    assessment_score: Optional[float] = None
    initial_interview_score: Optional[float] = None
    final_interview_score: Optional[float] = None
    calculated_at: Optional[datetime] = None


class RecordHRDecisionRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")

    decision: Literal["Selected", "Not Selected"]
    note: Optional[str] = None
    message_to_applicant: Optional[str] = None


class CreateOrUpdateJobOfferRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")

    position_title: str = Field(min_length=1, max_length=255)
    salary: str = Field(min_length=1, max_length=255)
    start_date: str = Field(min_length=1, max_length=64)
    expiry_at: Optional[datetime] = None
    notes: Optional[str] = None
    offer_file_url: Optional[str] = None


class HRJobOfferResponse(BaseModel):
    model_config = ConfigDict(extra="ignore")

    id: int
    application_id: int
    job_id: int
    position_title: str
    salary: str
    start_date: str
    expiry_at: Optional[datetime] = None
    is_expired: bool = False
    notes: Optional[str] = None
    offer_file_url: Optional[str] = None
    status: str
    applicant_response_note: Optional[str] = None
    sent_by: Optional[str] = None
    sent_at: datetime
    responded_at: Optional[datetime] = None
    expired_at: Optional[datetime] = None


class ApplicantJobOfferView(BaseModel):
    """Applicant-safe Job Offer view: strictly ZERO scores, weights, or internal HR notes."""

    model_config = ConfigDict(extra="ignore")

    offer_id: int
    application_id: int
    job_id: int
    job_code: str = ""
    position_title: str
    salary: str
    start_date: str
    expiry_at: Optional[datetime] = None
    is_expired: bool = False
    notes: str = ""
    offer_file_url: Optional[str] = None
    status: str  # Offer Sent | Accepted | Declined | Expired
    applicant_response_note: Optional[str] = None
    sent_at: datetime
    responded_at: Optional[datetime] = None


class ApplicantOfferRespondRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")

    action: Literal["accept", "decline"]
    note: Optional[str] = None

