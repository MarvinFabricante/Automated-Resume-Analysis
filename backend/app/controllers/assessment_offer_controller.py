"""
Job-Specific Assessment & Job Offer REST Endpoints (Phase 6).
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from sqlalchemy.ext.asyncio import AsyncSession

from app.schemas.assessment_offer_schema import (
    AssessmentAutosaveRequest,
    AssessmentGenerateRequest,
    AssessmentHRReviewRequest,
    AssessmentSendRequest,
    AssessmentStartRequest,
    AssessmentSubmitRequest,
    AssessmentUpsertRequest,
    JobOfferCreateRequest,
    JobOfferRespondRequest,
)
from app.services import assessment_service, offer_service
from app.services.structured_profile_service import _store_uploaded_document
from app.utils.auth import get_current_user, require_role
from app.utils.database import get_db

router = APIRouter(tags=["Assessments & Job Offers"])


# ─── HR / Admin: Job Assessment Authoring & Approval ────────────────────────

@router.post("/assessments/jobs/{job_id}/generate")
async def generate_job_assessment(
    job_id: str,
    body: AssessmentGenerateRequest = AssessmentGenerateRequest(),
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(require_role("HR", "ADMIN")),
):
    return await assessment_service.generate_assessment_for_job(
        db, job_id, num_questions=body.num_questions, regenerate=body.regenerate
    )


@router.get("/assessments/jobs/{job_id}")
async def get_job_assessment_hr(
    job_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(require_role("HR", "ADMIN")),
):
    return await assessment_service.get_job_assessment_hr(db, job_id)


@router.put("/assessments/jobs/{job_id}")
async def update_job_assessment_hr(
    job_id: str,
    body: AssessmentUpsertRequest,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(require_role("HR", "ADMIN")),
):
    payload = body.model_dump(exclude_none=True)
    if body.questions is not None:
        payload["questions"] = [q.model_dump() for q in body.questions]
    return await assessment_service.upsert_job_assessment(db, job_id, payload)


@router.post("/assessments/jobs/{job_id}/approve")
async def approve_job_assessment_hr(
    job_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(require_role("HR", "ADMIN")),
):
    actor = current_user.get("sub") or current_user.get("email") or "HR"
    return await assessment_service.approve_job_assessment(db, job_id, actor_email=actor)


# ─── HR / Admin: Send Assessment & Review Answers ───────────────────────────

@router.post("/assessments/applications/{application_id}/send")
async def send_assessment_to_candidate(
    application_id: int,
    body: AssessmentSendRequest = AssessmentSendRequest(),
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(require_role("HR", "ADMIN")),
):
    actor = current_user.get("sub") or current_user.get("email") or "HR"
    return await assessment_service.send_assessment_to_application(
        db, application_id, actor_email=actor, deadline_days_override=body.deadline_days
    )


@router.get("/assessments/applications/{application_id}/review")
async def get_assessment_review_hr(
    application_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(require_role("HR", "ADMIN")),
):
    return await assessment_service.hr_get_assessment_review(db, application_id)


@router.post("/assessments/applications/{application_id}/review")
async def confirm_assessment_review_hr(
    application_id: int,
    body: AssessmentHRReviewRequest,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(require_role("HR", "ADMIN")),
):
    actor = current_user.get("sub") or current_user.get("email") or "HR"
    scores_dict = {k: v.model_dump() for k, v in body.open_confirmed_scores.items()}
    return await assessment_service.hr_confirm_assessment_review(
        db, application_id, scores_dict, body.hr_notes, actor_email=actor
    )


# ─── Candidate: Take Assessment (Answer Keys Strictly Never Sent) ───────────

@router.get("/assessments/applications/{application_id}/take")
async def get_candidate_assessment(
    application_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    uid = int(current_user.get("id") or 0)
    return await assessment_service.get_applicant_assessment_view(db, application_id, uid)


@router.post("/assessments/applications/{application_id}/start")
async def start_candidate_assessment(
    application_id: int,
    body: AssessmentStartRequest,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    uid = int(current_user.get("id") or 0)
    return await assessment_service.start_applicant_assessment(
        db, application_id, uid, honesty_confirmed=body.honesty_confirmed
    )


@router.patch("/assessments/applications/{application_id}/autosave")
async def autosave_candidate_assessment(
    application_id: int,
    body: AssessmentAutosaveRequest,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    uid = int(current_user.get("id") or 0)
    return await assessment_service.autosave_applicant_assessment(db, application_id, uid, body.answers)


@router.post("/assessments/applications/{application_id}/submit")
async def submit_candidate_assessment(
    application_id: int,
    body: AssessmentSubmitRequest,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    uid = int(current_user.get("id") or 0)
    return await assessment_service.submit_applicant_assessment(db, application_id, uid, body.answers)


# ─── Job Offer Endpoints ────────────────────────────────────────────────────

@router.post("/offers/applications/{application_id}/attachment")
async def upload_offer_attachment(
    application_id: int,
    file: UploadFile = File(...),
    current_user: dict = Depends(require_role("HR", "ADMIN")),
):
    file_bytes = await file.read()
    if not file_bytes or len(file_bytes) > 10 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Offer attachment must be non-empty and under 10 MB.")
    url, _ = await _store_uploaded_document(file_bytes, file.filename or "offer_letter.pdf")
    return {"attachment_url": url, "attachment_filename": file.filename or "offer_letter.pdf"}


@router.post("/offers/applications/{application_id}")
async def send_offer_hr(
    application_id: int,
    body: JobOfferCreateRequest,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(require_role("HR", "ADMIN")),
):
    actor = current_user.get("sub") or current_user.get("email") or "HR"
    return await offer_service.send_job_offer(db, application_id, body.model_dump(), actor_email=actor)


@router.get("/offers/applications/{application_id}")
async def get_offer_for_application(
    application_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    role = (current_user.get("role") or "").upper()
    if role not in ("HR", "ADMIN"):
        from sqlalchemy import select
        from app.models.job_application import JobApplication
        uid = int(current_user.get("id") or 0)
        email = (current_user.get("sub") or current_user.get("email") or "").strip().lower()
        res = await db.execute(select(JobApplication).where(JobApplication.id == application_id))
        app = res.scalar_one_or_none()
        if not app:
            raise HTTPException(status_code=404, detail="Application not found.")
        if app.user_id != uid and (app.candidate_email or "").strip().lower() != email:
            raise HTTPException(status_code=403, detail="You can only view offers for your own applications.")
    offer = await offer_service.get_job_offer(db, application_id)
    if not offer:
        return {"has_offer": False, "offer": None}
    return {"has_offer": True, "offer": offer}


@router.post("/offers/applications/{application_id}/respond")
async def respond_to_offer_candidate(
    application_id: int,
    body: JobOfferRespondRequest,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    uid = int(current_user.get("id") or 0)
    return await offer_service.respond_to_job_offer(
        db, application_id, uid, action=body.action, applicant_note=body.applicant_note
    )
