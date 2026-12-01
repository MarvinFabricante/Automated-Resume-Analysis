"""
Pydantic Schemas for Job-Specific Assessments & Job Offers (Phase 6).
Strict separation: applicant assessment responses NEVER include answer keys,
correct option indices, rubrics, or sample answers.
"""

from __future__ import annotations

from datetime import datetime
from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, Field


class AssessmentQuestionHR(BaseModel):
    id: str = ""
    question_type: Literal["mcq", "short_answer"] = "mcq"
    prompt: str
    options: List[str] = Field(default_factory=list)
    correct_option_index: Optional[int] = Field(default=None, ge=0, le=5)
    sample_answer: str = ""
    rubric: str = ""
    points: int = Field(default=10, ge=1, le=100)
    competency_tag: str = ""


class AssessmentQuestionApplicant(BaseModel):
    """Sanitized question sent to applicants — ZERO answer keys or rubrics."""
    id: str
    question_type: Literal["mcq", "short_answer"]
    prompt: str
    options: List[str] = Field(default_factory=list)
    points: int = 10


class AssessmentGenerateRequest(BaseModel):
    num_questions: int = Field(default=10, ge=5, le=20)
    regenerate: bool = False


class AssessmentUpsertRequest(BaseModel):
    title: Optional[str] = None
    instructions: Optional[str] = None
    questions: Optional[List[AssessmentQuestionHR]] = None
    time_limit_minutes: Optional[int] = Field(default=None, ge=5, le=240)
    passing_score: Optional[float] = Field(default=None, ge=0.0, le=100.0)
    deadline_days: Optional[int] = Field(default=None, ge=1, le=60)
    assessment_enabled: Optional[bool] = None
    assessment_auto_send: Optional[bool] = None


class AssessmentSendRequest(BaseModel):
    deadline_days: Optional[int] = Field(default=None, ge=1, le=60)


class AssessmentStartRequest(BaseModel):
    honesty_confirmed: bool = True


class AssessmentAnswerPatch(BaseModel):
    question_id: str
    selected_option: Optional[int] = None
    text_answer: Optional[str] = None


class AssessmentAutosaveRequest(BaseModel):
    answers: Dict[str, Dict[str, Any]] = Field(default_factory=dict)


class AssessmentSubmitRequest(BaseModel):
    answers: Dict[str, Dict[str, Any]] = Field(default_factory=dict)


class OpenScoreConfirmationItem(BaseModel):
    score: float = Field(ge=0.0)
    max_points: float = Field(gt=0.0)
    hr_comment: str = ""


class AssessmentHRReviewRequest(BaseModel):
    open_confirmed_scores: Dict[str, OpenScoreConfirmationItem] = Field(default_factory=dict)
    hr_notes: Optional[str] = None


class JobOfferCreateRequest(BaseModel):
    position_title: str
    salary: str
    start_date: str
    expiry_date: datetime
    notes: Optional[str] = None
    attachment_url: Optional[str] = None
    attachment_filename: Optional[str] = None


class JobOfferRespondRequest(BaseModel):
    action: Literal["ACCEPT", "DECLINE"]
    applicant_note: Optional[str] = None
