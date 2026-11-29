"""
Pydantic v2 Schemas for Structured Gemini AI Tasks (Phase 1)
------------------------------------------------------------
All Gemini responses are strictly validated through these schemas.
Missing or uncertain fields stay empty (never invented).
"""

from __future__ import annotations

import re
from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, Field, field_validator


_PCT_OR_SCORE_RE = re.compile(
    r"\b\d+(?:\.\d+)?\s*%|\b(?:match\s+score|fit\s+score|score\s+of\s+\d+|weight(?:s|ed)?\s+\d+)",
    re.IGNORECASE,
)

_SENSITIVE_ATTR_RE = re.compile(
    r"\b(?:marital\s+status|married|pregnant|pregnancy|children|age\s+group|how\s+old|date\s+of\s+birth|"
    r"religion|religious\s+belief|political\s+affiliation|sexual\s+orientation|race|ethnicity|"
    r"disability\s+status|hiv|medical\s+history|family\s+planning)\b",
    re.IGNORECASE,
)


# ---------------------------------------------------------------------------
# Task (a): Resume -> Structured Form Fields
# ---------------------------------------------------------------------------

class ExtractedPersonalInfo(BaseModel):
    full_name: str = ""
    email: str = ""
    phone: str = ""
    location: str = ""
    address: str = ""
    summary: str = ""
    linkedin_url: str = ""
    portfolio_url: str = ""


class ExtractedEducationEntry(BaseModel):
    level: str = ""  # Elementary / High School / Senior High School / Vocational / Associate / Bachelor / Master / Doctorate
    degree_or_course: str = ""
    field_of_study: str = ""
    institution: str = ""
    start_year: str = ""
    end_year: str = ""
    is_current: bool = False
    honors: str = ""


class ExtractedWorkExperienceEntry(BaseModel):
    job_title: str = ""
    company: str = ""
    employment_type: str = ""
    location: str = ""
    start_date: str = ""
    end_date: str = ""
    is_current: bool = False
    duration_months: Optional[int] = Field(default=None, ge=0, le=720)
    responsibilities: List[str] = Field(default_factory=list)


class ExtractedSkillEntry(BaseModel):
    name: str
    proficiency: str = ""


class ExtractedCertificationEntry(BaseModel):
    name: str
    issuer: str = ""
    year: str = ""
    credential_id: str = ""
    kind: Literal["certification", "license", "training", "seminar"] = "certification"


class ExtractedLanguageEntry(BaseModel):
    language: str
    proficiency: str = ""


class ExtractedAvailability(BaseModel):
    start_availability: str = ""
    work_setup: str = ""
    willing_to_relocate: Optional[bool] = None


class ResumeFormExtractionOutput(BaseModel):
    is_resume: bool = True
    document_type: str = "resume"
    personal: ExtractedPersonalInfo = Field(default_factory=ExtractedPersonalInfo)
    education_entries: List[ExtractedEducationEntry] = Field(default_factory=list)
    work_experience_entries: List[ExtractedWorkExperienceEntry] = Field(default_factory=list)
    skills: List[str] = Field(default_factory=list)
    certifications_trainings: List[ExtractedCertificationEntry] = Field(default_factory=list)
    languages: List[ExtractedLanguageEntry] = Field(default_factory=list)
    availability: ExtractedAvailability = Field(default_factory=ExtractedAvailability)
    uncertain_fields: List[str] = Field(default_factory=list)

    @field_validator("skills", mode="before")
    @classmethod
    def _clean_skills(cls, v: Any) -> List[str]:
        if not isinstance(v, list):
            return []
        cleaned: List[str] = []
        seen: set[str] = set()
        for item in v:
            s = item.get("name", "") if isinstance(item, dict) else str(item or "")
            s = s.strip()
            if s and s.lower() not in seen:
                seen.add(s.lower())
                cleaned.append(s[:80])
        return cleaned[:60]

    @field_validator("uncertain_fields", mode="before")
    @classmethod
    def _clean_uncertain(cls, v: Any) -> List[str]:
        if not isinstance(v, list):
            return []
        return [str(x).strip()[:80] for x in v if str(x or "").strip()][:25]


# ---------------------------------------------------------------------------
# Task (b): Job Recommendations (Plain-Language Reasons, NO Percentages)
# ---------------------------------------------------------------------------

class JobRecommendationItem(BaseModel):
    job_id: str
    reasons: List[str] = Field(default_factory=list, max_length=2)

    @field_validator("reasons", mode="before")
    @classmethod
    def _sanitize_reasons(cls, v: Any) -> List[str]:
        if not isinstance(v, list):
            return []
        cleaned: List[str] = []
        for item in v:
            txt = str(item or "").strip()
            if not txt:
                continue
            # Strip any accidental numeric percentages or score mentions
            txt = _PCT_OR_SCORE_RE.sub("", txt)
            txt = re.sub(r"\s{2,}", " ", txt).strip(" ,;-:")
            if txt:
                cleaned.append(txt[:240])
            if len(cleaned) >= 2:
                break
        return cleaned


class JobRecommendationsOutput(BaseModel):
    recommendations: List[JobRecommendationItem] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Task (c): Follow-up Questions for Unconfirmed Requirements
# ---------------------------------------------------------------------------

class FollowupQuestionDraft(BaseModel):
    requirement: str
    field: Literal["skills", "experience", "education", "certifications"] = "skills"
    question_text: str
    hint: str = ""
    possible_match_evidence: List[str] = Field(default_factory=list)


class FollowupQuestionsOutput(BaseModel):
    questions: List[FollowupQuestionDraft] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Task (d): Profile Field Normalization (Skills, Education Level 1-8, Certs)
# ---------------------------------------------------------------------------

class NormalizedEducationItem(BaseModel):
    original_text: str = ""
    level_rank: int = Field(default=0, ge=0, le=8)
    level_label: str = ""
    clean_degree: str = ""
    field_of_study: str = ""
    is_ongoing: bool = False


class NormalizedProfileOutput(BaseModel):
    canonical_skills: List[str] = Field(default_factory=list)
    skill_synonyms_map: Dict[str, str] = Field(default_factory=dict)
    highest_education_level: int = Field(default=0, ge=0, le=8)
    highest_education_label: str = ""
    normalized_education: List[NormalizedEducationItem] = Field(default_factory=list)
    canonical_certifications: List[str] = Field(default_factory=list)
    education_needs_manual_review: bool = False

    @field_validator("canonical_skills", "canonical_certifications", mode="before")
    @classmethod
    def _dedup_str_list(cls, v: Any) -> List[str]:
        if not isinstance(v, list):
            return []
        out: List[str] = []
        seen: set[str] = set()
        for item in v:
            s = str(item or "").strip()
            if s and s.lower() not in seen:
                seen.add(s.lower())
                out.append(s[:100])
        return out[:60]


# ---------------------------------------------------------------------------
# Task (e): Job-Specific Assessment Generation (~10 Questions)
# ---------------------------------------------------------------------------

class AssessmentQuestionDraft(BaseModel):
    id: str = ""
    question_type: Literal["mcq", "short_answer"] = "mcq"
    prompt: str
    options: List[str] = Field(default_factory=list)
    correct_option_index: Optional[int] = Field(default=None, ge=0, le=5)
    sample_answer: str = ""
    rubric: str = ""
    points: int = Field(default=10, ge=1, le=100)
    competency_tag: str = ""

    @field_validator("prompt")
    @classmethod
    def _validate_plain_non_sensitive(cls, v: str) -> str:
        clean = str(v or "").strip()
        if not clean:
            raise ValueError("Assessment question prompt cannot be empty")
        if _SENSITIVE_ATTR_RE.search(clean):
            raise ValueError("Assessment question references a sensitive personal attribute")
        return clean[:600]


class GeneratedAssessmentOutput(BaseModel):
    title: str = "Job-Specific Assessment"
    instructions: str = (
        "Answer each question honestly in your own words. "
        "Multiple-choice questions have one best answer; short scenario questions are reviewed by HR."
    )
    recommended_time_limit_minutes: int = Field(default=30, ge=5, le=180)
    recommended_passing_score: float = Field(default=70.0, ge=0.0, le=100.0)
    questions: List[AssessmentQuestionDraft] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Task (f): Suggested Score for Open-Ended Assessment Answer (HR Confirms)
# ---------------------------------------------------------------------------

class OpenAnswerScoreSuggestion(BaseModel):
    suggested_score: float = Field(ge=0.0)
    max_points: float = Field(gt=0.0)
    rationale: str = ""
    confidence: float = Field(default=0.75, ge=0.0, le=1.0)
    requires_hr_confirmation: bool = True

    @field_validator("suggested_score")
    @classmethod
    def _round_score(cls, v: float) -> float:
        return round(float(v), 2)


# ---------------------------------------------------------------------------
# Generic Service Envelope & Admin Health Check
# ---------------------------------------------------------------------------

class GeminiTaskResult(BaseModel):
    ok: bool
    data: Optional[Any] = None
    cached: bool = False
    model: Optional[str] = None
    prompt_version: str = "v1"
    latency_ms: float = 0.0
    error_category: Optional[str] = None
    user_message: Optional[str] = None


class GeminiHealthCheckResult(BaseModel):
    ok: bool
    key_present: bool
    key_count: int = 0
    model: Optional[str] = None
    model_valid: bool = False
    latency_ms: Optional[float] = None
    error_category: Optional[str] = None
    message: str = ""
    checked_at: str = ""
