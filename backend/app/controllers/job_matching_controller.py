from typing import Optional
from fastapi import APIRouter, Depends, File, UploadFile, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession

from app.utils.auth import get_optional_current_user
from app.utils.database import get_db
from app.schemas.gemini_schemas import strip_percentages_and_scores
from app.schemas.job_matching_schema import MatchResponse, ResumeMatchRequest, JobMatchResult
from app.services import job_matching_service, resume_service
from app.services.eligibility_flow_service import is_hr_or_admin


router = APIRouter(prefix="/matching", tags=["Job Matching"])


def _sanitize_for_applicant(match: dict) -> dict:
    """
    Applicants must NEVER see match percentages, numeric scores, or weights anywhere.
    HR and Admin callers retain full scores and breakdowns.
    """
    if not isinstance(match, dict):
        return match
    cleaned = dict(match)
    weights = cleaned.pop("applied_weights", None) or {}
    cleaned.pop("weights_source", None)
    cleaned.pop("nlp_baseline_score", None)
    cleaned.pop("gemini_semantic_score", None)

    for score_key in (
        "match_percentage",
        "skills_score",
        "experience_score",
        "education_score",
        "certifications_score",
        "completeness_score",
        "location_score",
        "minimum_match_score",
        "score_derivation",
        "why_this_score",
    ):
        cleaned[score_key] = None

    for text_key in (
        "ai_summary",
        "skills_reason",
        "experience_reason",
        "education_reason",
        "certifications_reason",
        "location_reason",
        "skills_explanation",
        "experience_explanation",
        "education_explanation",
        "certification_explanation",
        "ai_eligibility_summary",
    ):
        if cleaned.get(text_key):
            cleaned[text_key] = strip_percentages_and_scores(str(cleaned[text_key]))

    for list_key in ("recommendations", "strengths", "weaknesses", "eligibility_reasons", "requirement_gaps"):
        if isinstance(cleaned.get(list_key), list):
            cleaned[list_key] = [
                strip_percentages_and_scores(str(item))
                for item in cleaned[list_key]
                if item
            ]

    for score_key in (
        "match_percentage",
        "skills_score",
        "experience_score",
        "education_score",
        "certifications_score",
        "completeness_score",
        "location_score",
        "minimum_match_score",
        "score_derivation",
        "why_this_score",
    ):
        cleaned[score_key] = None

    for text_key in (
        "ai_summary",
        "skills_reason",
        "experience_reason",
        "education_reason",
        "certifications_reason",
        "location_reason",
        "skills_explanation",
        "experience_explanation",
        "education_explanation",
        "certification_explanation",
        "ai_eligibility_summary",
    ):
        if cleaned.get(text_key):
            cleaned[text_key] = strip_percentages_and_scores(str(cleaned[text_key]))

    for list_key in ("recommendations", "strengths", "weaknesses", "eligibility_reasons", "requirement_gaps"):
        if isinstance(cleaned.get(list_key), list):
            cleaned[list_key] = [
                strip_percentages_and_scores(str(item))
                for item in cleaned[list_key]
                if item
            ]

    if isinstance(cleaned.get("criteria_evaluations"), dict):
        sanitized_evals = {}
        for k, v in cleaned["criteria_evaluations"].items():
            if isinstance(v, dict):
                sanitized_evals[k] = {
                    "status": v.get("status"),
                    "has_requirement": v.get("has_requirement"),
                    "needs_manual_review": v.get("needs_manual_review", False),
                    "reason": strip_percentages_and_scores(str(v.get("reason") or "")) if v.get("reason") else None,
                }
        cleaned["criteria_evaluations"] = sanitized_evals

    if isinstance(cleaned.get("score_breakdown"), list):
        sanitized_breakdown = []
        for item in cleaned["score_breakdown"]:
            if isinstance(item, dict):
                sanitized_breakdown.append({
                    "criterion": item.get("criterion"),
                    "key": item.get("key"),
                    "score": None,
                    "status": item.get("status"),
                    "explanation": (
                        strip_percentages_and_scores(str(item.get("explanation") or ""))
                        if item.get("explanation")
                        else None
                    ),
                })
        cleaned["score_breakdown"] = sanitized_breakdown

    focus_parts = []
    if weights.get("certifications", 10) >= 20:
        focus_parts.append("certifications and trainings")
    if weights.get("skills", 40) >= 50:
        focus_parts.append("technical skills")
    if weights.get("experience", 30) >= 40:
        focus_parts.append("relevant work experience")
    if weights.get("education", 15) >= 25:
        focus_parts.append("educational background")

    if focus_parts:
        cleaned["score_explanation"] = f"This job puts extra focus on {' and '.join(focus_parts)}."
    else:
        cleaned["score_explanation"] = None
    return cleaned


@router.post("/match-resume", response_model=MatchResponse)
async def match_resume_file(
    file: UploadFile = File(...),
    use_ai: bool = True,
    db: AsyncSession = Depends(get_db),
    current_user: Optional[dict] = Depends(get_optional_current_user),
):
    """
    Upload a resume file, parse it, and match against all active jobs.
    """
    extracted_data = await resume_service.parse_resume_file(db, file)
    if not extracted_data:
        raise HTTPException(status_code=400, detail="Failed to parse resume.")

    results = await job_matching_service.match_resume_to_all_jobs(db, extracted_data, use_ai=use_ai)
    if is_hr_or_admin(current_user):
        return MatchResponse(results=results)
    return MatchResponse(results=[_sanitize_for_applicant(r) for r in results])


@router.post("/match-data", response_model=MatchResponse)
async def match_resume_data(
    resume_data: ResumeMatchRequest,
    use_ai: bool = True,
    db: AsyncSession = Depends(get_db),
    current_user: Optional[dict] = Depends(get_optional_current_user),
):
    """
    Match already-parsed resume data against all active jobs.
    """
    data_dict = resume_data.model_dump()
    results = await job_matching_service.match_resume_to_all_jobs(db, data_dict, use_ai=use_ai)
    if is_hr_or_admin(current_user):
        return MatchResponse(results=results)
    return MatchResponse(results=[_sanitize_for_applicant(r) for r in results])


@router.post("/match-data/{job_id}", response_model=JobMatchResult)
async def match_resume_to_single_job(
    job_id: str,
    resume_data: ResumeMatchRequest,
    use_ai: bool = True,
    db: AsyncSession = Depends(get_db),
    current_user: Optional[dict] = Depends(get_optional_current_user),
):
    """
    Match already-parsed resume data against a single specific job.
    """
    data_dict = resume_data.model_dump()
    result = await job_matching_service.match_resume_to_job(db, data_dict, job_id, use_ai=use_ai)
    if not result:
        raise HTTPException(status_code=404, detail="Job not found.")
    if is_hr_or_admin(current_user):
        return result
    return _sanitize_for_applicant(result)


