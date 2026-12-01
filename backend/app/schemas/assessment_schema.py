"""
Phase 6 Schemas: Google Forms Assessment Configuration, Applicant Take-Assessment View
(strictly ZERO scores, points, percentages, or answer keys), and HR Scoring / Review Views.
"""

from __future__ import annotations

import re
from datetime import datetime
from typing import Any, Dict, List, Optional
from urllib.parse import parse_qs, urlparse

from pydantic import BaseModel, ConfigDict, Field


def validate_google_form_responder_url(raw_url: Optional[str]) -> Optional[str]:
    """
    Validate Google Forms responder link:
    - Empty / None -> None (optional per job)
    - Bare `forms.gle/...` -> normalized to `https://forms.gle/...`
    - Must be `https://docs.google.com/forms/...` (responder, NOT `/edit`) or `https://forms.gle/...`
    """
    if raw_url is None:
        return None
    val = str(raw_url).strip()
    if not val:
        return None

    if val.lower().startswith("forms.gle/"):
        val = f"https://{val}"

    parsed = urlparse(val)
    if parsed.scheme.lower() != "https":
        raise ValueError(
            "Invalid Google Form link: only https://docs.google.com/forms/... or https://forms.gle/... responder links are allowed."
        )

    host = (parsed.netloc or "").lower()
    path = parsed.path or ""

    if host == "forms.gle":
        slug = path.strip("/")
        if not slug or "/" in slug:
            raise ValueError("Invalid forms.gle responder link.")
        return val

    if host == "docs.google.com" and path.startswith("/forms/"):
        # Reject editor URLs ending in /edit so HR attaches a responder link
        clean_path = path.rstrip("/")
        if clean_path.endswith("/edit"):
            raise ValueError(
                "Please provide the Google Form responder link (/viewform or forms.gle/...), not the /edit editor link."
            )
        return val

    raise ValueError(
        "Invalid Google Form link: only https://docs.google.com/forms/... or https://forms.gle/... responder links are allowed."
    )


def extract_prefill_entry_from_url(url: Optional[str]) -> Optional[str]:
    """If HR pasted a prefilled responder link containing `entry.<digits>=...`, extract that entry key."""
    if not url:
        return None
    parsed = urlparse(str(url))
    qs = parse_qs(parsed.query or "", keep_blank_values=True)
    for key in qs:
        if re.match(r"^entry\.\d+$", key):
            return key
    return None


def extract_form_id_from_url_or_raw(raw_id_or_url: Optional[str]) -> Optional[str]:
    """Extract a Google Form ID from `/forms/d/<ID>/edit` or raw ID string (note: `/d/e/<PUB_ID>` is a responder ID, not edit ID)."""
    if not raw_id_or_url:
        return None
    s = str(raw_id_or_url).strip()
    if not s:
        return None
    # Match /forms/d/<ID> where <ID> is NOT 'e' (since /forms/d/e/<PUB_ID>/viewform is published responder ID)
    m = re.search(r"/forms/(?:u/\d+/)?d/(?!e/)([A-Za-z0-9_-]{15,})", s)
    if m:
        return m.group(1)
    if re.match(r"^[A-Za-z0-9_-]{15,}$", s) and "/" not in s:
        return s
    return None


class AssessmentSetupConfigResponse(BaseModel):
    model_config = ConfigDict(extra="ignore")

    service_account_email: str
    api_configured: bool
    service_account_configured: bool = False
    oauth_connected: bool = False
    oauth_connected_email: Optional[str] = None
    oauth_needs_reconnect: bool = False
    auth_mode: str = "none"  # service_account | oauth | both | none
    setup_instructions: List[str] = Field(default_factory=list)


class TestGoogleFormConnectionRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")

    form_url: str
    form_id: Optional[str] = None


class TestGoogleFormConnectionResponse(BaseModel):
    model_config = ConfigDict(extra="ignore")

    ok: bool
    link_valid: bool
    normalized_url: Optional[str] = None
    extracted_form_id: Optional[str] = None
    detected_prefill_entry: Optional[str] = None
    api_reachable: bool = False
    is_quiz: Optional[bool] = None
    has_application_code_question: Optional[bool] = None
    form_title: Optional[str] = None
    service_account_email: str = ""
    auth_mode_used: Optional[str] = None
    error_category: Optional[str] = None
    message: str


class AssignAssessmentRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")

    deadline_days_override: Optional[int] = Field(default=None, ge=1, le=90)
    instructions_override: Optional[str] = None


class ApplicantAssessmentView(BaseModel):
    """
    Applicant-safe assessment view:
    - Shows status ('Assigned', 'In progress', 'Submitted', 'Scored') and 'Assessment completed' headline once submitted/scored
    - NEVER exposes answers, points, numeric scores, or percentages
    """

    model_config = ConfigDict(extra="ignore")

    assignment_id: int
    application_id: int
    job_id: int
    job_code: str = ""
    job_title: str = ""
    application_code: str
    status: str  # Assigned | In progress | Submitted | Scored
    completed: bool = False
    completed_label: Optional[str] = None
    instructions: str = ""
    deadline_at: Optional[datetime] = None
    is_past_deadline: bool = False
    assigned_at: datetime
    started_at: Optional[datetime] = None
    submitted_at: Optional[datetime] = None
    candidate_email: Optional[str] = None
    embed_url: str
    open_in_new_tab_url: str


class NativeAssessmentFormSchemaResponse(BaseModel):
    """
    Sanitized Google Form schema rendered natively inside the Candidate Dashboard.
    NEVER includes grading keys, correct answers, or point values.
    """

    model_config = ConfigDict(extra="ignore")

    available: bool = False
    form_title: str = ""
    form_description: str = ""
    candidate_email: str = ""
    application_code: str = ""
    questions: List[Dict[str, Any]] = Field(default_factory=list)
    fallback_reason: Optional[str] = None


class NativeAssessmentSubmitRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")

    answers: Dict[str, List[str]] = Field(default_factory=dict)


class OpenAnswerGradeItem(BaseModel):
    model_config = ConfigDict(extra="ignore")

    question_id: str
    points: float = Field(ge=0.0)


class GradeOpenAnswersRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")

    grades: List[OpenAnswerGradeItem]
    hr_notes: Optional[str] = None


class SuggestOpenAnswerScoreRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")

    question_id: str
    question_title: str
    applicant_answer: str
    max_points: float = Field(default=10.0, gt=0.0)
    rubric: str = ""


class ManualAssessmentScoreRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")

    assessment_score: Optional[float] = Field(default=None, ge=0.0, le=100.0)
    earned_points: Optional[float] = Field(default=None, ge=0.0)
    max_points: Optional[float] = Field(default=None, gt=0.0)
    hr_notes: Optional[str] = None


class ResolveReviewItemRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")

    resolution_note: Optional[str] = None


class HRAssessmentDetailResponse(BaseModel):
    model_config = ConfigDict(extra="ignore")

    id: int
    application_id: int
    job_id: int
    application_code: str
    form_url: str
    form_id: Optional[str] = None
    instructions: Optional[str] = None
    deadline_at: Optional[datetime] = None
    is_past_deadline: bool = False
    status: str
    assigned_at: datetime
    started_at: Optional[datetime] = None
    applicant_submitted_at: Optional[datetime] = None
    synced_at: Optional[datetime] = None
    scored_at: Optional[datetime] = None
    matched_response_id: Optional[str] = None
    respondent_email: Optional[str] = None
    raw_answers: List[Dict[str, Any]] = Field(default_factory=list)
    has_unscored_open_ended: bool = False
    auto_earned_points: Optional[float] = None
    auto_max_points: Optional[float] = None
    total_earned_points: Optional[float] = None
    total_max_points: Optional[float] = None
    assessment_score: Optional[float] = None
    scoring_source: Optional[str] = None
    hr_notes: Optional[str] = None
    scored_by: Optional[str] = None
    last_sync_error: Optional[str] = None
    is_anonymized: bool = False
