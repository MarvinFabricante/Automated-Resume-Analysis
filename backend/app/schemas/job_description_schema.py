from datetime import datetime, timezone
from pydantic import BaseModel, Field, field_serializer, field_validator, model_validator
from typing import Any, Optional
from app.models.job_description import JobType


class JobScoringWeights(BaseModel):
    """
    Per-job scoring priorities, expressed as fractions (0.40 = 40%).
    Each weight must be a whole-number percentage within [5%, 70%] and the
    five components must add up to exactly 100%.
    """
    skills_weight: float = Field(..., ge=0, le=1, description="Skills Match")
    experience_weight: float = Field(..., ge=0, le=1, description="Work Experience Relevance")
    education_weight: float = Field(..., ge=0, le=1, description="Educational Background")
    certifications_weight: float = Field(..., ge=0, le=1, description="Certifications and Trainings")
    completeness_weight: float = Field(..., ge=0, le=1, description="Resume Completeness")

    @model_validator(mode="after")
    def _validate_weights(self):
        from app.services.job_matching_service import validate_scoring_weights
        cleaned = validate_scoring_weights({
            "skills_weight": self.skills_weight,
            "experience_weight": self.experience_weight,
            "education_weight": self.education_weight,
            "certifications_weight": self.certifications_weight,
            "completeness_weight": self.completeness_weight,
        })
        for key, val in cleaned.items():
            setattr(self, key, val)
        return self


class JobBase(BaseModel):
    job_id: str = Field(..., example="JOB-2024-001")
    job_title: str
    department: str
    job_type: JobType
    location: str
    salary_range: Optional[str] = None
    description: str
    skills_requirements: Optional[str] = None
    education_requirements: Optional[str] = None
    certifications_requirements: Optional[str] = None
    experience_requirements: Optional[str] = None
    is_active: bool = True
    status: Optional[str] = "ACTIVE"
    eligibility_threshold: Optional[float] = Field(default=None, ge=0.0, le=100.0)
    required_documents: Optional[list[str]] = None
    require_resume_upload: bool = False
    max_applications: Optional[int] = Field(default=None, ge=1)
    closing_at: Optional[datetime] = None
    close_after_days: Optional[int] = Field(default=None, ge=1, le=3650)
    close_non_shortlisted_action: Optional[str] = "not_selected"
    assessment_form_url: Optional[str] = None
    assessment_form_id: Optional[str] = None
    assessment_prefill_entry: Optional[str] = None
    assessment_deadline_days: Optional[int] = Field(default=None, ge=1, le=90)
    assessment_instructions: Optional[str] = None
    assessment_auto_send: bool = False
    final_score_weights: Optional[dict] = None

    @field_validator("final_score_weights", mode="before")
    @classmethod
    def _validate_job_final_weights(cls, value: Any):
        if value is None:
            return None
        from app.services.system_config_service import validate_final_performance_weights
        return validate_final_performance_weights(value)

    @field_validator("assessment_form_url", mode="before")
    @classmethod
    def _validate_form_url(cls, value: Any):
        from app.schemas.assessment_schema import validate_google_form_responder_url
        return validate_google_form_responder_url(value)

    @field_validator("assessment_form_id", mode="before")
    @classmethod
    def _normalize_form_id(cls, value: Any):
        if value is None:
            return None
        s = str(value).strip()
        if not s:
            return None
        from app.schemas.assessment_schema import extract_form_id_from_url_or_raw
        return extract_form_id_from_url_or_raw(s) or s

    @model_validator(mode="after")
    def _populate_assessment_prefill_entry(self):
        if self.assessment_form_url and not self.assessment_prefill_entry:
            from app.schemas.assessment_schema import extract_prefill_entry_from_url
            self.assessment_prefill_entry = extract_prefill_entry_from_url(self.assessment_form_url)
        return self

    @field_validator("close_non_shortlisted_action", mode="before")
    @classmethod
    def _clean_close_action(cls, value: Any):
        if value is None or str(value).strip() == "":
            return "not_selected"
        norm = str(value).strip().lower()
        if norm not in ("not_selected", "keep"):
            raise ValueError("close_non_shortlisted_action must be 'not_selected' or 'keep'.")
        return norm

    @field_validator(
        "skills_requirements",
        "education_requirements",
        "certifications_requirements",
        "experience_requirements",
        mode="before",
    )
    @classmethod
    def _clean_requirement_fields(cls, value: Any):
        if value is None:
            return None
        from app.services.requirement_rules import normalize_requirement_text
        cleaned = normalize_requirement_text(value)
        return cleaned or None


class JobCreate(JobBase):
    # Omit to start the job with the global default weights.
    scoring_weights: Optional[JobScoringWeights] = None


class JobResponse(JobBase):
    id: int
    # None = job has no custom weights and inherits the global default.
    scoring_weights: Optional[dict] = None
    applicant_count: Optional[int] = None
    submitted_applications_count: Optional[int] = None
    posted_at: Optional[datetime] = None
    closed_at: Optional[datetime] = None
    closed_reason: Optional[str] = None
    archived_at: Optional[datetime] = None
    closing_soon: bool = False

    @model_validator(mode="after")
    def _compute_closing_soon(self):
        if self.closing_at is not None and (self.status or "ACTIVE").upper() == "ACTIVE":
            from datetime import timezone
            dt = (
                self.closing_at.astimezone(timezone.utc).replace(tzinfo=None)
                if self.closing_at.tzinfo is not None
                else self.closing_at
            )
            rem = (dt - datetime.utcnow()).total_seconds()
            self.closing_soon = 0 < rem <= 3 * 86400
        else:
            self.closing_soon = False
        return self

    @field_validator("status", mode="before")
    @classmethod
    def _default_status(cls, value: Any):
        if not value:
            return "ACTIVE"
        return str(value).strip().upper()

    @field_validator("scoring_weights", mode="before")
    @classmethod
    def _clean_weights(cls, value: Any):
        from app.services.job_matching_service import normalize_scoring_weights
        return normalize_scoring_weights(value)

    @field_serializer("closing_at", "posted_at", "closed_at", "archived_at", when_used="json")
    def _serialize_utc_datetime(self, value: Optional[datetime]) -> Optional[str]:
        if value is None:
            return None
        dt = value.astimezone(timezone.utc) if value.tzinfo is not None else value.replace(tzinfo=timezone.utc)
        return dt.isoformat().replace("+00:00", "Z")

    class Config:
        from_attributes = True


class JobStatusUpdateRequest(BaseModel):
    status: str = Field(..., description="Target lifecycle status: DRAFT, ACTIVE, CLOSED, or ARCHIVED")
    closing_at: Optional[datetime] = None
    close_after_days: Optional[int] = Field(default=None, ge=1, le=3650)
    max_applications: Optional[int] = Field(default=None, ge=1)
    close_non_shortlisted_action: Optional[str] = None


class JobUpdate(BaseModel):
    job_title: Optional[str] = None
    department: Optional[str] = None
    job_type: Optional[JobType] = None
    location: Optional[str] = None
    salary_range: Optional[str] = None
    description: Optional[str] = None
    skills_requirements: Optional[str] = None
    education_requirements: Optional[str] = None
    certifications_requirements: Optional[str] = None
    experience_requirements: Optional[str] = None
    is_active: Optional[bool] = None
    # Send explicit null to drop custom weights and inherit the global default again.
    scoring_weights: Optional[JobScoringWeights] = None
    eligibility_threshold: Optional[float] = Field(default=None, ge=0.0, le=100.0)
    required_documents: Optional[list[str]] = None
    require_resume_upload: Optional[bool] = None
    max_applications: Optional[int] = Field(default=None, ge=1)
    closing_at: Optional[datetime] = None
    close_after_days: Optional[int] = Field(default=None, ge=1, le=3650)
    close_non_shortlisted_action: Optional[str] = None
    assessment_form_url: Optional[str] = None
    assessment_form_id: Optional[str] = None
    assessment_prefill_entry: Optional[str] = None
    assessment_deadline_days: Optional[int] = Field(default=None, ge=1, le=90)
    assessment_instructions: Optional[str] = None
    assessment_auto_send: Optional[bool] = None
    final_score_weights: Optional[dict] = None

    @field_validator("final_score_weights", mode="before")
    @classmethod
    def _validate_update_job_final_weights(cls, value: Any):
        if value is None:
            return None
        from app.services.system_config_service import validate_final_performance_weights
        return validate_final_performance_weights(value)

    @field_validator("assessment_form_url", mode="before")
    @classmethod
    def _validate_update_form_url(cls, value: Any):
        from app.schemas.assessment_schema import validate_google_form_responder_url
        return validate_google_form_responder_url(value)

    @field_validator("assessment_form_id", mode="before")
    @classmethod
    def _normalize_update_form_id(cls, value: Any):
        if value is None:
            return None
        s = str(value).strip()
        if not s:
            return None
        from app.schemas.assessment_schema import extract_form_id_from_url_or_raw
        return extract_form_id_from_url_or_raw(s) or s

    @model_validator(mode="after")
    def _populate_update_prefill_entry(self):
        if self.assessment_form_url and not self.assessment_prefill_entry:
            from app.schemas.assessment_schema import extract_prefill_entry_from_url
            self.assessment_prefill_entry = extract_prefill_entry_from_url(self.assessment_form_url)
        return self

    @field_validator("close_non_shortlisted_action", mode="before")
    @classmethod
    def _clean_close_action(cls, value: Any):
        if value is None or str(value).strip() == "":
            return None
        norm = str(value).strip().lower()
        if norm not in ("not_selected", "keep"):
            raise ValueError("close_non_shortlisted_action must be 'not_selected' or 'keep'.")
        return norm

    @field_validator(
        "skills_requirements",
        "education_requirements",
        "certifications_requirements",
        "experience_requirements",
        mode="before",
    )
    @classmethod
    def _clean_update_requirement_fields(cls, value: Any):
        if value is None:
            return None
        from app.services.requirement_rules import normalize_requirement_text
        cleaned = normalize_requirement_text(value)
        return cleaned or None

    class Config:
        from_attributes = True
