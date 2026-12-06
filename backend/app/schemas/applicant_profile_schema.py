"""
Pydantic v2 Schemas for Reusable Structured Applicant Profile & Auto-Fill (Phase 2).
Applicant-facing responses never contain numeric match percentages, scores, or weights.
"""

from __future__ import annotations

from datetime import datetime
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, ConfigDict, Field


class PersonalInfoSchema(BaseModel):
    model_config = ConfigDict(extra="ignore")

    full_name: str = ""
    contact_email: str = ""
    phone: str = ""
    location: str = ""
    address: str = ""
    summary: str = ""
    linkedin_url: str = ""
    portfolio_url: str = ""


class EducationEntrySchema(BaseModel):
    model_config = ConfigDict(extra="ignore")

    level: str = ""
    degree_or_course: str = ""
    field_of_study: str = ""
    institution: str = ""
    start_year: str = ""
    end_year: str = ""
    is_current: bool = False
    honors: str = ""


class WorkExperienceEntrySchema(BaseModel):
    model_config = ConfigDict(extra="ignore")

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
    model_config = ConfigDict(extra="ignore")

    name: str
    normalized_name: Optional[str] = None
    proficiency: str = ""
    years: Optional[float] = None


class CertificationTrainingSchema(BaseModel):
    model_config = ConfigDict(extra="ignore")

    name: str
    issuer: str = ""
    year: str = ""
    credential_id: str = ""
    expiry_date: str = ""
    kind: str = "certification"


class LanguageEntrySchema(BaseModel):
    model_config = ConfigDict(extra="ignore")

    language: str
    proficiency: str = ""


class AvailabilitySchema(BaseModel):
    model_config = ConfigDict(extra="ignore")

    start_availability: str = ""
    work_setup: str = ""
    preferred_schedule: str = ""
    willing_to_relocate: Optional[bool] = None
    notice_period: str = ""


class ExpectedSalarySchema(BaseModel):
    model_config = ConfigDict(extra="ignore")

    min: Optional[float] = None
    max: Optional[float] = None
    currency: str = "PHP"
    period: str = "monthly"
    negotiable: bool = True


class DocumentEntrySchema(BaseModel):
    model_config = ConfigDict(extra="ignore")

    type: str = "resume"
    filename: str = ""
    url: str = ""
    storage_path: Optional[str] = None
    uploaded_at: Optional[str] = None


class ApplicantProfileUpsertRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")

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
    draft_step: Optional[int] = Field(default=None, ge=1, le=8)
    confirmed_details_correct: Optional[bool] = None


class NotifyOpeningsRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")

    notify_new_openings: bool


class ApplicantProfileResponse(BaseModel):
    model_config = ConfigDict(extra="ignore")

    id: int
    user_id: int
    account_email: str = ""
    account_fullname: str = ""
    account_prefilled_fields: List[str] = Field(default_factory=list)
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
    ai_consent_version: str = "v1"
    notify_new_openings: bool = False
    saved_job_ids: List[str] = Field(default_factory=list)
    dismissed_tip_modals: Dict[str, bool] = Field(default_factory=dict)
    draft_step: int = 1
    draft_updated_at: Optional[datetime] = None


class ResumeAutofillResponse(BaseModel):
    model_config = ConfigDict(extra="ignore")

    ok: bool
    autofill_ok: bool
    manual_fallback: bool = False
    used_vision_ocr: bool = False
    cached: bool = False
    error_category: Optional[str] = None
    message: str
    filled_fields: List[str] = Field(default_factory=list)
    skipped_typed_fields: List[str] = Field(default_factory=list)
    uncertain_fields: List[str] = Field(default_factory=list)
    resume_document: Optional[Dict[str, Any]] = None
    extracted_data: Optional[Dict[str, Any]] = None
    extracted_summary: Optional[Dict[str, Any]] = None
    profile: ApplicantProfileResponse


# ---------------------------------------------------------------------------
# Phase 3: Specific Job Flow & Soft Eligibility Schemas (Applicant-Safe)
# ---------------------------------------------------------------------------


class SpecificJobStartResponse(BaseModel):
    model_config = ConfigDict(extra="ignore")

    job: Dict[str, Any]
    profile: ApplicantProfileResponse
    active_applications_count: int = 0
    max_active_applications: int = 3


class FollowupQuestionsRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")

    form_snapshot: Dict[str, Any] = Field(default_factory=dict)
    existing_answers: Optional[List[Dict[str, Any]]] = None


class FollowupQuestionsResponse(BaseModel):
    model_config = ConfigDict(extra="ignore")

    job_id: str
    job_title: str
    questions: List[Dict[str, Any]] = Field(default_factory=list)
    total_unconfirmed: int = 0


class SoftEligibilityCheckRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")

    form_snapshot: Dict[str, Any] = Field(default_factory=dict)
    followup_answers: List[Dict[str, Any]] = Field(default_factory=list)
    followup_questions: Optional[List[Dict[str, Any]]] = None


class SoftEligibilityCheckResponse(BaseModel):
    """Applicant-safe eligibility response: NEVER contains scores, percentages, or weights."""

    model_config = ConfigDict(extra="ignore")

    evaluation_id: int
    inputs_hash: str
    attempt_number: int = 1
    passed: bool
    status: str
    neutral_message: Optional[str] = None
    areas_needing_attention: List[str] = Field(default_factory=list)
    requires_acknowledgement: bool = False
    confirmation_prompt: Optional[str] = None
    choices: List[str] = Field(default_factory=list)


class AcknowledgeBelowMinimumRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")

    inputs_hash: str


class AcknowledgeBelowMinimumResponse(BaseModel):
    model_config = ConfigDict(extra="ignore")

    evaluation_id: int
    inputs_hash: str
    acknowledged_below_minimum: bool
    acknowledged_at: datetime


# ---------------------------------------------------------------------------
# Phase 4: General Application (System Finds Jobs — Zero Percentages)
# ---------------------------------------------------------------------------


class GeneralApplicationStartResponse(BaseModel):
    model_config = ConfigDict(extra="ignore")

    profile: ApplicantProfileResponse
    active_applications_count: int = 0
    max_active_applications: int = 3
    at_application_limit: bool = False


class GeneralJobRecommendationsRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")

    form_snapshot: Optional[Dict[str, Any]] = None


class RecommendedJobCardSchema(BaseModel):
    """Applicant-safe recommended job card: 1–2 plain-language reasons, NEVER any score or %."""

    model_config = ConfigDict(extra="ignore")

    job: Dict[str, Any]
    reasons: List[str] = Field(default_factory=list, max_length=2)
    is_saved: bool = False


class GeneralJobRecommendationsResponse(BaseModel):
    model_config = ConfigDict(extra="ignore")

    recommendations: List[RecommendedJobCardSchema] = Field(default_factory=list)
    empty_message: Optional[str] = None
    notify_new_openings: bool = False
    active_applications_count: int = 0
    max_active_applications: int = 3
    at_application_limit: bool = False
