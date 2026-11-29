from fastapi import APIRouter, Depends, File, UploadFile, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession

from app.utils.database import get_db
from app.schemas.job_matching_schema import MatchResponse, ResumeMatchRequest, JobMatchResult
from app.services import job_matching_service, resume_service


router = APIRouter(prefix="/matching", tags=["Job Matching"])


def _sanitize_for_applicant(match: dict) -> dict:
    """
    Applicants NEVER see match percentages, numeric scores, weights, or scoring formulas.
    Strip every numeric score field and keep only plain-language qualification summaries.
    """
    if not isinstance(match, dict):
        return match
    from app.services.eligibility_flow_service import sanitize_application_for_applicant
    cleaned = sanitize_application_for_applicant(match)

    if isinstance(cleaned.get("criteria_evaluations"), dict):
        sanitized_evals = {}
        for k, v in cleaned["criteria_evaluations"].items():
            if isinstance(v, dict):
                sanitized_evals[k] = {
                    "status": v.get("status"),
                    "has_requirement": v.get("has_requirement"),
                    "needs_manual_review": v.get("needs_manual_review", False),
                    "reason": v.get("reason"),
                }
        cleaned["criteria_evaluations"] = sanitized_evals
    return cleaned


@router.post("/match-resume")
async def match_resume_file(
    file: UploadFile = File(...),
    use_ai: bool = True,
    db: AsyncSession = Depends(get_db)
):
    """
    Upload a resume file, parse it, and return percentage-free job fit summaries for Active jobs.
    """
    extracted_data = await resume_service.parse_resume_file(db, file)
    if not extracted_data:
        raise HTTPException(status_code=400, detail="Failed to parse resume.")

    results = await job_matching_service.match_resume_to_all_jobs(db, extracted_data, use_ai=False)
    return {"results": [_sanitize_for_applicant(r) for r in results]}

@router.post("/match-data")
async def match_resume_data(
    resume_data: ResumeMatchRequest,
    use_ai: bool = True,
    db: AsyncSession = Depends(get_db)
):
    """
    Match structured data against Active jobs (percentage-free applicant output).
    """
    data_dict = resume_data.model_dump()
    results = await job_matching_service.match_resume_to_all_jobs(db, data_dict, use_ai=False)
    return {"results": [_sanitize_for_applicant(r) for r in results]}

@router.post("/match-data/{job_id}")
async def match_resume_to_single_job(
    job_id: str,
    resume_data: ResumeMatchRequest,
    use_ai: bool = True,
    db: AsyncSession = Depends(get_db)
):
    """
    Match structured data against a single specific job (percentage-free applicant output).
    """
    data_dict = resume_data.model_dump()
    result = await job_matching_service.match_resume_to_job(db, data_dict, job_id, use_ai=False)
    if not result:
        raise HTTPException(status_code=404, detail="Job not found.")
    return _sanitize_for_applicant(result)


