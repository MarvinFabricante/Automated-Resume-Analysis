from pydantic import BaseModel
from typing import Any, Optional


class JobMatchResult(BaseModel):
    job_id: str
    job_title: str
    department: str
    location: str
    job_type: Optional[str] = None
    match_percentage: Optional[float] = None
    skills_score: Optional[float] = None
    experience_score: Optional[float] = None
    education_score: Optional[float] = None
    certifications_score: Optional[float] = None
    completeness_score: Optional[float] = None
    location_score: Optional[float] = None
    skills_status: Optional[str] = None
    experience_status: Optional[str] = None
    education_status: Optional[str] = None
    certifications_status: Optional[str] = None
    criteria_evaluations: Optional[dict[str, Any]] = None
    matched_skills: list[str]
    missing_skills: list[str]
    not_confirmed_skills: Optional[list[str]] = None
    requirement_evaluations: Optional[list[dict[str, Any]]] = None
    skills_reason: Optional[str] = None
    experience_reason: Optional[str] = None
    education_reason: Optional[str] = None
    certifications_reason: Optional[str] = None
    location_reason: Optional[str] = None
    relevant_experience: Optional[str] = None
    experience_gaps: Optional[str] = None
    experience_below_minimum: Optional[bool] = False
    experience_gap_years: Optional[int] = 0
    requirement_gaps: Optional[list[str]] = None
    required_degree: Optional[str] = None
    candidate_degree: Optional[str] = None
    required_certifications: Optional[str] = None
    candidate_certifications: Optional[str] = None
    recommendations: Optional[list[str]] = None
    # ── Insights & Dynamic Matching Explanation ──────────────────────────────
    ai_summary: Optional[str] = None
    score_derivation: Optional[str] = None
    score_breakdown: Optional[list[dict[str, Any]]] = None
    why_this_score: Optional[list[str]] = None
    skills_explanation: Optional[str] = None
    experience_explanation: Optional[str] = None
    education_explanation: Optional[str] = None
    certification_explanation: Optional[str] = None
    strengths: Optional[list[str]] = None
    weaknesses: Optional[list[str]] = None
    ai_powered: Optional[bool] = False
    model_used: Optional[str] = None
    gemini_model: Optional[str] = None
    nlp_baseline_score: Optional[float] = None
    gemini_semantic_score: Optional[float] = None
    score_explanation: Optional[str] = None
    match_level: Optional[str] = None
    meets_threshold: Optional[bool] = None
    minimum_match_score: Optional[float] = None
    eligible_to_apply: Optional[bool] = None
    eligibility_reasons: Optional[list[str]] = None
    ai_eligibility_verified: Optional[bool] = None
    ai_eligibility_summary: Optional[str] = None
    transferable_skills: Optional[list[str]] = None
    followup_questions: Optional[list[dict]] = None
    clarification_questions: Optional[list[dict]] = None
    applied_weights: Optional[dict] = None


class MatchResponse(BaseModel):
    results: list[JobMatchResult]


class ResumeMatchRequest(BaseModel):
    """Accept already-parsed resume data for matching."""
    clarification_responses: Optional[list[dict[str, Any]]] = None
    raw_text: Optional[str] = ""
    skills: Optional[str] = ""
    years_experience: Optional[int] = 0
    highest_degree: Optional[str] = ""
    fullname: Optional[str] = ""
    email: Optional[str] = ""
    phone: Optional[str] = ""
    location: Optional[str] = ""
    experience: Optional[str] = ""
    work_experiences: Optional[list[dict[str, Any]]] = None
    education: Optional[str] = ""
    education_entries: Optional[list[dict[str, Any]]] = None
    highest_educational_attainment: Optional[str] = ""
    job_title: Optional[str] = ""
    company: Optional[str] = ""
    relevance: Optional[str] = ""
    degree: Optional[str] = ""
    institution: Optional[str] = ""
    college: Optional[str] = ""
    certifications: Optional[str] = ""
    completeness_score: Optional[float] = None
    profile_image_url: Optional[str] = None
    ai_summary: Optional[str] = None
