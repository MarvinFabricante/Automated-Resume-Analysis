"""
Pydantic Schemas for Reusable Structured Applicant Profile (Phase 3),
Specific-Job Eligibility Flow (Phase 4), and General Recommendations (Phase 5).
Applicant-facing responses NEVER contain numeric match percentages, scores, or weights.
"""

from __future__ import annotations

from datetime import datetime
from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, Field


class PersonalInfoSchema(BaseModel):
    full_name: str = ""
    contact_email: str = ""
    phone: str = ""
    location: str = ""
    address: str = ""
    summary: str = ""
    linkedin_url: str = ""
    portfolio_url: str = ""


class EducationEntrySchema(BaseModel):
    level: str = ""
    degree_or_course: str = ""
    field_of_study: str = ""
    institution: str = ""
    start_year: str = ""
    end_year: str = ""
    is_current: bool = False
    honors: str = ""


class WorkExperienceEntrySchema(BaseModel):
    job_title: str = ""
    company: str = ""
    employment_type: str = ""
    location: str = ""
    start_date: str = ""
    end_date: str = ""
    is_current: bool = False
    duration_months: Optional[int] = None
    responsibilities: List[str] = Field(default_factory=list)


class SkillEntrySchema(BaseModel):
    name: str
    normalized_name: Optional[str] = None
    proficiency: str = ""
    years: Optional[float] = None


class CertificationTrainingSchema(BaseModel):
    name: str
    issuer: str = ""
    year: str = ""
    credential_id: str = ""
    expiry_date: str = ""
    kind: str = "certification"


class LanguageEntrySchema(BaseModel):
    language: str
    proficiency: str = ""


class AvailabilitySchema(BaseModel):
    start_availability: str = ""
    work_setup: str = ""
    preferred_schedule: str = ""
    willing_to_relocate: Optional[bool] = None
    notice_period: str = ""


class ExpectedSalarySchema(BaseModel):
    min: Optional[float] = None
    max: Optional[float] = None
    currency: str = "PHP"
    period: str = "monthly"
    negotiable: bool = True


class DocumentEntrySchema(BaseModel):
    type: str = "resume"  # resume | portfolio | license | transcript | other
    filename: str = ""
    url: str = ""
    storage_path: Optional[str] = None
    uploaded_at: Optional[str] = None


class ApplicantProfileUpsertRequest(BaseModel):
    personal_info: Optional[Dict[str, Any]] = None
    education_entries: Optional[List[Dict[str, Any]]] = None
    work_experience_entries: Optional[List[Dict[str, Any]]] = None
    skills: Optional[List[Any]] = None
    certifications_trainings: Optional[List[Dict[str, Any]]] = None
    languages: Optional[List[Dict[str, Any]]] = None
    availability: Optional[Dict[str, Any]] = None
    expected_salary: Optional[Dict[str, Any]] = None
    documents: Optional[List[Dict[str, Any]]] = None
    field_sources: Optional[Dict[str, str]] = None
    uncertain_fields: Optional[List[str]] = None
    dismissed_tip_modals: Optional[Dict[str, bool]] = None
    draft_step: Optional[int] = Field(default=None, ge=1, le=10)


class AIConsentRequest(BaseModel):
    consent_given: bool
    version: str = "v1"


class NotifyOpeningsRequest(BaseModel):
    notify_new_openings: bool


class ApplicantProfileResponse(BaseModel):
    id: int
    user_id: int
    account_email: str = ""
    personal_info: Dict[str, Any] = Field(default_factory=dict)
    education_entries: List[Dict[str, Any]] = Field(default_factory=list)
    work_experience_entries: List[Dict[str, Any]] = Field(default_factory=list)
    skills: List[Dict[str, Any]] = Field(default_factory=list)
    certifications_trainings: List[Dict[str, Any]] = Field(default_factory=list)
    languages: List[Dict[str, Any]] = Field(default_factory=list)
    availability: Dict[str, Any] = Field(default_factory=dict)
    expected_salary: Optional[Dict[str, Any]] = None
    documents: List[Dict[str, Any]] = Field(default_factory=list)
    field_sources: Dict[str, str] = Field(default_factory=dict)
    uncertain_fields: List[str] = Field(default_factory=list)
    ai_consent_given: bool = False
    ai_consent_at: Optional[datetime] = None
    ai_consent_version: Optional[str] = "v1"
    notify_new_openings: bool = False
    saved_job_ids: List[str] = Field(default_factory=list)
    dismissed_tip_modals: Dict[str, bool] = Field(default_factory=dict)
    draft_step: int = 1
    draft_updated_at: Optional[datetime] = None


class FollowupAnswerItem(BaseModel):
    field: str
    requirement: str
    answer: Literal["yes", "some", "no"]
    details: str = ""
    years: Optional[float] = None
    confirmed_at: Optional[str] = None


class FollowupQuestionsRequest(BaseModel):
    form_snapshot: Optional[Dict[str, Any]] = None
    existing_answers: List[FollowupAnswerItem] = Field(default_factory=list)


class EligibilityCheckRequest(BaseModel):
    form_snapshot: Dict[str, Any]
    followup_answers: List[FollowupAnswerItem] = Field(default_factory=list)
    followup_questions: List[Dict[str, Any]] = Field(default_factory=list)
    confirmed_details_accurate: bool = True


class ApplicantEligibilityResponse(BaseModel):
    """Strictly percentage-free eligibility check response for applicants."""
    evaluation_id: int
    inputs_hash: str
    status: Literal["PASSED", "NOT_ELIGIBLE", "PENDING_AI"]
    passed: bool
    can_submit: bool
    message: str
    areas_needing_attention: List[str] = Field(default_factory=list)
    attempts_used: int
    max_rechecks: int
    rechecks_remaining: int
    can_recheck: bool
    checked_at: str


class GeneralRecommendationsRequest(BaseModel):
    form_snapshot: Optional[Dict[str, Any]] = None


class RecommendedJobCard(BaseModel):
    """Strictly percentage-free job recommendation card for applicants."""
    id: int
    job_id: str
    job_title: str
    department: str
    location: str
    job_type: str
    salary_range: Optional[str] = None
    description: str
    skills_requirements: Optional[str] = None
    education_requirements: Optional[str] = None
    experience_requirements: Optional[str] = None
    certifications_requirements: Optional[str] = None
    required_documents: List[str] = Field(default_factory=list)
    reasons: List[str] = Field(default_factory=list)
    saved: bool = False


class GeneralRecommendationsResponse(BaseModel):
    recommendations: List[RecommendedJobCard] = Field(default_factory=list)
    total_count: int = 0
    empty_message: Optional[str] = None
    notify_new_openings: bool = False
