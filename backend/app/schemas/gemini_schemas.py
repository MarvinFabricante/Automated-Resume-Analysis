"""
Pydantic v2 Schemas for Structured Gemini AI Tasks (Phase 1)
------------------------------------------------------------
All Gemini responses are strictly validated through these schemas.
- Missing or uncertain fields stay empty (never invented or filled with placeholders).
- Applicant-facing recommendations and follow-up questions never contain percentages or weights.
- In-system assessment question generation is intentionally absent (assessments use Google Forms).
"""

from __future__ import annotations

from datetime import datetime
import re
from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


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

_INVENTED_PLACEHOLDER_VALUES = {
    "n/a",
    "na",
    "none",
    "null",
    "undefined",
    "unknown",
    "not specified",
    "not provided",
    "not available",
    "not applicable",
    "not mentioned",
    "not stated",
    "tbd",
    "to be determined",
    "-",
    "--",
    "...",
    "<unknown>",
    "[unknown]",
}


def clean_non_invented_str(value: Any, max_len: int = 240) -> str:
    """Strip whitespace and reject LLM placeholder strings so missing values stay empty."""
    if value is None:
        return ""
    text = str(value).strip()
    if not text:
        return ""
    if text.lower().strip(" .,:;!?") in _INVENTED_PLACEHOLDER_VALUES:
        return ""
    return text[:max_len]


def strip_percentages_from_text(text: str) -> str:
    cleaned = _PCT_OR_SCORE_RE.sub("", str(text or ""))
    cleaned = re.sub(r"\(\s*\)", "", cleaned)
    return re.sub(r"\s{2,}", " ", cleaned).strip(" ,;:-")


strip_percentages_and_scores = strip_percentages_from_text


# ---------------------------------------------------------------------------
# Consent Request / Response Schemas
# ---------------------------------------------------------------------------

class AIConsentRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")

    consent_given: bool
    version: str = Field(default="v1", max_length=32)


class AIConsentStatusResponse(BaseModel):
    model_config = ConfigDict(extra="ignore")

    user_id: int
    ai_consent_given: bool
    ai_consent_at: Optional[datetime] = None
    ai_consent_version: str = "v1"


# ---------------------------------------------------------------------------
# Task (a): Resume -> Structured Form Fields (No Invented Fields)
# ---------------------------------------------------------------------------

class ExtractedPersonalInfo(BaseModel):
    model_config = ConfigDict(extra="ignore")

    full_name: str = ""
    email: str = ""
    phone: str = ""
    location: str = ""
    address: str = ""
    summary: str = ""
    linkedin_url: str = ""
    portfolio_url: str = ""

    @field_validator(
        "full_name",
        "email",
        "phone",
        "location",
        "address",
        "linkedin_url",
        "portfolio_url",
        mode="before",
    )
    @classmethod
    def _clean_short(cls, v: Any) -> str:
        return clean_non_invented_str(v, max_len=240)

    @field_validator("summary", mode="before")
    @classmethod
    def _clean_summary(cls, v: Any) -> str:
        return clean_non_invented_str(v, max_len=1200)


class ExtractedEducationEntry(BaseModel):
    model_config = ConfigDict(extra="ignore")

    level: str = ""
    degree_or_course: str = ""
    field_of_study: str = ""
    institution: str = ""
    start_year: str = ""
    end_year: str = ""
    is_current: bool = False
    honors: str = ""

    @field_validator(
        "level",
        "degree_or_course",
        "field_of_study",
        "institution",
        "start_year",
        "end_year",
        "honors",
        mode="before",
    )
    @classmethod
    def _clean_edu_str(cls, v: Any) -> str:
        return clean_non_invented_str(v, max_len=200)


class ExtractedWorkExperienceEntry(BaseModel):
    model_config = ConfigDict(extra="ignore")

    job_title: str = ""
    company: str = ""
    employment_type: str = ""
    location: str = ""
    start_date: str = ""
    end_date: str = ""
    is_current: bool = False
    duration_months: Optional[int] = Field(default=None, ge=0, le=720)
    responsibilities: List[str] = Field(default_factory=list)

    @field_validator(
        "job_title",
        "company",
        "employment_type",
        "location",
        "start_date",
        "end_date",
        mode="before",
    )
    @classmethod
    def _clean_work_str(cls, v: Any) -> str:
        return clean_non_invented_str(v, max_len=200)

    @field_validator("responsibilities", mode="before")
    @classmethod
    def _clean_resps(cls, v: Any) -> List[str]:
        if not isinstance(v, list):
            return []
        out: List[str] = []
        for item in v:
            s = clean_non_invented_str(item, max_len=350)
            if s:
                out.append(s)
        return out[:15]


class ExtractedSkillEntry(BaseModel):
    model_config = ConfigDict(extra="ignore")

    name: str
    proficiency: str = ""


class ExtractedCertificationEntry(BaseModel):
    model_config = ConfigDict(extra="ignore")

    name: str
    issuer: str = ""
    year: str = ""
    credential_id: str = ""
    kind: Literal["certification", "license", "training", "seminar"] = "certification"

    @field_validator("name", "issuer", "year", "credential_id", mode="before")
    @classmethod
    def _clean_cert_str(cls, v: Any) -> str:
        return clean_non_invented_str(v, max_len=200)

    @field_validator("kind", mode="before")
    @classmethod
    def _clean_kind(cls, v: Any) -> str:
        k = str(v or "certification").strip().lower()
        if k in {"certification", "license", "training", "seminar"}:
            return k
        return "certification"


class ExtractedLanguageEntry(BaseModel):
    model_config = ConfigDict(extra="ignore")

    language: str
    proficiency: str = ""

    @field_validator("language", "proficiency", mode="before")
    @classmethod
    def _clean_lang_str(cls, v: Any) -> str:
        return clean_non_invented_str(v, max_len=80)


class ExtractedAvailability(BaseModel):
    model_config = ConfigDict(extra="ignore")

    start_availability: str = ""
    work_setup: str = ""
    willing_to_relocate: Optional[bool] = None

    @field_validator("start_availability", "work_setup", mode="before")
    @classmethod
    def _clean_avail_str(cls, v: Any) -> str:
        return clean_non_invented_str(v, max_len=120)


class ResumeFormExtractionOutput(BaseModel):
    model_config = ConfigDict(extra="ignore")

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
            raw = item.get("name", "") if isinstance(item, dict) else item
            s = clean_non_invented_str(raw, max_len=80)
            if s and s.lower() not in seen:
                seen.add(s.lower())
                cleaned.append(s)
        return cleaned[:100]

    @field_validator("certifications_trainings", mode="before")
    @classmethod
    def _filter_empty_certs(cls, v: Any) -> List[Any]:
        if not isinstance(v, list):
            return []
        out = []
        for item in v:
            if isinstance(item, dict):
                if clean_non_invented_str(item.get("name", "")):
                    out.append(item)
            elif isinstance(item, str) and clean_non_invented_str(item):
                out.append({"name": clean_non_invented_str(item)})
        return out[:50]

    @field_validator("languages", mode="before")
    @classmethod
    def _filter_empty_langs(cls, v: Any) -> List[Any]:
        if not isinstance(v, list):
            return []
        out = []
        for item in v:
            if isinstance(item, dict):
                if clean_non_invented_str(item.get("language", "")):
                    out.append(item)
            elif isinstance(item, str) and clean_non_invented_str(item):
                out.append({"language": clean_non_invented_str(item)})
        return out[:20]

    @field_validator("education_entries", mode="before")
    @classmethod
    def _filter_empty_edu(cls, v: Any) -> List[Any]:
        if not isinstance(v, list):
            return []
        out = []
        for item in v:
            if isinstance(item, dict) and any(
                clean_non_invented_str(item.get(k, ""))
                for k in ("level", "degree_or_course", "field_of_study", "institution")
            ):
                out.append(item)
        return out[:15]

    @field_validator("work_experience_entries", mode="before")
    @classmethod
    def _filter_empty_work(cls, v: Any) -> List[Any]:
        if not isinstance(v, list):
            return []
        out = []
        for item in v:
            if isinstance(item, dict) and any(
                clean_non_invented_str(item.get(k, ""))
                for k in ("job_title", "company")
            ):
                out.append(item)
        return out[:30]

    @field_validator("uncertain_fields", mode="before")
    @classmethod
    def _clean_uncertain(cls, v: Any) -> List[str]:
        if not isinstance(v, list):
            return []
        seen: set[str] = set()
        out: List[str] = []
        for x in v:
            s = str(x or "").strip()[:80]
            if s and s not in seen:
                seen.add(s)
                out.append(s)
        return out[:35]

    @model_validator(mode="after")
    def _flag_missing_core_fields_as_uncertain(self) -> "ResumeFormExtractionOutput":
        """Ensure missing core contact fields are tracked in uncertain_fields rather than invented."""
        if not self.is_resume:
            return self
        uncertain = list(self.uncertain_fields)
        for attr in ("full_name", "phone", "location"):
            val = getattr(self.personal, attr, "")
            path = f"personal.{attr}"
            if not val and path not in uncertain:
                uncertain.append(path)
        self.uncertain_fields = uncertain[:35]
        return self


# ---------------------------------------------------------------------------
# Task (b): Job Recommendations (Plain-Language Reasons, NO Percentages)
# ---------------------------------------------------------------------------

class JobRecommendationItem(BaseModel):
    model_config = ConfigDict(extra="ignore")

    job_id: str
    reasons: List[str] = Field(default_factory=list, max_length=2)

    @field_validator("reasons", mode="before")
    @classmethod
    def _sanitize_reasons(cls, v: Any) -> List[str]:
        if not isinstance(v, list):
            return []
        cleaned: List[str] = []
        for item in v:
            txt = strip_percentages_from_text(str(item or ""))
            if txt:
                if txt[-1] not in ".!?":
                    txt = f"{txt}."
                cleaned.append(txt[:220])
            if len(cleaned) >= 2:
                break
        return cleaned


class JobRecommendationsOutput(BaseModel):
    model_config = ConfigDict(extra="ignore")

    recommendations: List[JobRecommendationItem] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Task (c): Follow-Up Questions for Unconfirmed Requirements
# ---------------------------------------------------------------------------

class FollowupQuestionDraft(BaseModel):
    model_config = ConfigDict(extra="ignore")

    requirement: str
    field: Literal["skills", "experience", "education", "certifications"] = "skills"
    question_text: str
    hint: str = ""
    possible_match_evidence: List[str] = Field(default_factory=list)

    @field_validator("field", mode="before")
    @classmethod
    def _normalize_field(cls, v: Any) -> str:
        s = str(v or "skills").strip().lower()
        if s in {"skills", "experience", "education", "certifications"}:
            return s
        return "skills"

    @field_validator("question_text")
    @classmethod
    def _validate_question(cls, v: str) -> str:
        clean = strip_percentages_from_text(v)
        if not clean:
            raise ValueError("Follow-up question text cannot be empty")
        if _SENSITIVE_ATTR_RE.search(clean):
            raise ValueError("Follow-up question references a sensitive personal attribute")
        return clean[:320]

    @field_validator("hint", mode="before")
    @classmethod
    def _clean_hint(cls, v: Any) -> str:
        return strip_percentages_from_text(clean_non_invented_str(v, max_len=240))


class FollowupQuestionsOutput(BaseModel):
    model_config = ConfigDict(extra="ignore")

    questions: List[FollowupQuestionDraft] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Task (d): Profile Field Normalization (Skills, Education Level 1-8, Certs)
# ---------------------------------------------------------------------------

class NormalizedEducationItem(BaseModel):
    model_config = ConfigDict(extra="ignore")

    original_text: str = ""
    level_rank: int = Field(default=0, ge=0, le=8)
    level_label: str = ""
    clean_degree: str = ""
    field_of_study: str = ""
    is_ongoing: bool = False


class NormalizedProfileOutput(BaseModel):
    model_config = ConfigDict(extra="ignore")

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
            s = clean_non_invented_str(item, max_len=100)
            if s and s.lower() not in seen:
                seen.add(s.lower())
                out.append(s)
        return out[:100]


# ---------------------------------------------------------------------------
# Optional Helper for Phase 6: Suggested Score for Open-Ended Form Answer
# (HR confirms or overrides; assessments themselves come from Google Forms)
# ---------------------------------------------------------------------------

class OpenAnswerScoreSuggestion(BaseModel):
    model_config = ConfigDict(extra="ignore")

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
# Resume Ownership / Candidate Identity Verification
# ---------------------------------------------------------------------------

class ResumeOwnershipVerificationOutput(BaseModel):
    model_config = ConfigDict(extra="ignore")

    verdict: Literal["match", "mismatch", "ambiguous"] = "ambiguous"
    confidence: float = Field(default=0.5, ge=0.0, le=1.0)
    extracted_owner_name: str = ""
    extracted_email: str = ""
    extracted_phone: str = ""
    reasoning: str = ""
    matched_signals: List[str] = Field(default_factory=list)
    mismatch_signals: List[str] = Field(default_factory=list)

    @field_validator("verdict", mode="before")
    @classmethod
    def _normalize_verdict(cls, v: Any) -> str:
        s = str(v or "ambiguous").strip().lower()
        if s in ("match", "same", "same_person", "verified"):
            return "match"
        if s in ("mismatch", "different", "different_person", "rejected"):
            return "mismatch"
        return "ambiguous"

    @field_validator("confidence", mode="before")
    @classmethod
    def _clamp_confidence(cls, v: Any) -> float:
        try:
            f = float(v)
        except (TypeError, ValueError):
            return 0.5
        return max(0.0, min(1.0, round(f, 3)))

    @field_validator("extracted_owner_name", "extracted_email", "extracted_phone", "reasoning", mode="before")
    @classmethod
    def _clean_fields(cls, v: Any) -> str:
        return clean_non_invented_str(v, max_len=240)

    @field_validator("matched_signals", "mismatch_signals", mode="before")
    @classmethod
    def _clean_signals(cls, v: Any) -> List[str]:
        if not isinstance(v, list):
            return []
        return [clean_non_invented_str(item, max_len=120) for item in v if clean_non_invented_str(item, max_len=120)][:8]


# ---------------------------------------------------------------------------
# Generic Service Envelope & Health Check
# ---------------------------------------------------------------------------

class GeminiTaskResult(BaseModel):
    model_config = ConfigDict(extra="ignore")

    ok: bool
    data: Optional[Any] = None
    fallback_used: bool = False
    cached: bool = False
    model: Optional[str] = None
    prompt_version: str = "v1"
    latency_ms: float = 0.0
    error_category: Optional[str] = None
    user_message: Optional[str] = None


class GeminiHealthCheckResult(BaseModel):
    model_config = ConfigDict(extra="ignore")

    ok: bool
    key_present: bool
    key_count: int = 0
    model: Optional[str] = None
    model_valid: bool = False
    latency_ms: Optional[float] = None
    error_category: Optional[str] = None
    message: str = ""
    checked_at: str = ""
