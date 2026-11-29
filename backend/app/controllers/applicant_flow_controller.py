"""
Applicant Profile, Optional Resume Auto-Fill, Specific-Job Eligibility Flow,
General Recommendations, and Admin Not-Eligible Audit Endpoints (Phases 3-5).
"""

from __future__ import annotations

from typing import List, Optional
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.schemas.applicant_profile_schema import (
    AIConsentRequest,
    ApplicantEligibilityResponse,
    ApplicantProfileResponse,
    ApplicantProfileUpsertRequest,
    EligibilityCheckRequest,
    FollowupQuestionsRequest,
    GeneralRecommendationsRequest,
    GeneralRecommendationsResponse,
    NotifyOpeningsRequest,
)
from app.services import eligibility_flow_service, structured_profile_service
from app.utils.auth import get_current_user, require_role
from app.utils.database import get_db

router = APIRouter(tags=["Application Flow & Structured Profile"])


def _require_user_id(current_user: dict) -> tuple[int, str]:
    uid = current_user.get("id")
    email = (current_user.get("sub") or current_user.get("email") or "").strip()
    if not uid:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required.")
    return int(uid), email


# ─── Phase 3: Reusable Structured Applicant Profile & Auto-Fill ─────────────

@router.get("/applicant-profile/me", response_model=ApplicantProfileResponse)
async def get_my_structured_profile(
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    uid, _ = _require_user_id(current_user)
    profile = await structured_profile_service.get_or_create_profile(db, uid)
    return await structured_profile_service.serialize_profile(db, profile)


@router.put("/applicant-profile/me", response_model=ApplicantProfileResponse)
async def update_my_structured_profile(
    payload: ApplicantProfileUpsertRequest,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    uid, _ = _require_user_id(current_user)
    return await structured_profile_service.upsert_profile(db, uid, payload.model_dump(exclude_none=True))


@router.post("/applicant-profile/consent", response_model=ApplicantProfileResponse)
async def record_applicant_ai_consent(
    body: AIConsentRequest,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    uid, _ = _require_user_id(current_user)
    return await structured_profile_service.record_ai_consent(
        db, uid, consent_given=body.consent_given, version=body.version
    )


@router.post("/applicant-profile/autofill-from-resume")
async def autofill_form_from_resume(
    file: UploadFile = File(...),
    overwrite_typed: bool = Form(False),
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    uid, _ = _require_user_id(current_user)
    return await structured_profile_service.autofill_profile_from_resume(
        db, uid, file, overwrite_typed=overwrite_typed
    )


@router.post("/applicant-profile/documents")
async def upload_applicant_document(
    file: UploadFile = File(...),
    doc_type: str = Form("other"),
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    uid, _ = _require_user_id(current_user)
    return await structured_profile_service.upload_supporting_document(db, uid, file, doc_type=doc_type)


@router.post("/applicant-profile/notify-openings", response_model=ApplicantProfileResponse)
async def toggle_notify_new_openings(
    body: NotifyOpeningsRequest,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    uid, _ = _require_user_id(current_user)
    return await structured_profile_service.set_notify_openings(db, uid, body.notify_new_openings)


@router.post("/applicant-profile/saved-jobs/{job_id}")
async def save_recommended_job(
    job_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    uid, _ = _require_user_id(current_user)
    saved = await structured_profile_service.toggle_saved_job(db, uid, job_id, save=True)
    return {"saved_job_ids": saved}


@router.delete("/applicant-profile/saved-jobs/{job_id}")
async def unsave_recommended_job(
    job_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    uid, _ = _require_user_id(current_user)
    saved = await structured_profile_service.toggle_saved_job(db, uid, job_id, save=False)
    return {"saved_job_ids": saved}


# ─── Phase 4: Specific Job Application Flow & Eligibility Gate ──────────────

@router.post("/application-flow/jobs/{job_id}/start")
async def start_specific_job_application(
    job_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    uid, email = _require_user_id(current_user)
    return await eligibility_flow_service.start_specific_job_flow(db, uid, email, job_id)


@router.post("/application-flow/jobs/{job_id}/followups")
async def get_job_followup_questions(
    job_id: str,
    body: Optional[FollowupQuestionsRequest] = None,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    uid, _ = _require_user_id(current_user)
    return await eligibility_flow_service.generate_job_followups(
        db,
        uid,
        job_id,
        form_snapshot=body.form_snapshot if body else None,
        existing_answers=[a.model_dump() for a in (body.existing_answers if body else [])],
    )


@router.post("/application-flow/jobs/{job_id}/eligibility-check", response_model=ApplicantEligibilityResponse)
async def check_job_eligibility(
    job_id: str,
    body: EligibilityCheckRequest,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    uid, email = _require_user_id(current_user)
    return await eligibility_flow_service.run_eligibility_check(
        db,
        uid,
        email,
        job_id,
        form_snapshot=body.form_snapshot,
        followup_answers=[a.model_dump() for a in body.followup_answers],
        followup_questions=body.followup_questions,
    )


# ─── Phase 5: General Application Recommendations (Active Jobs, No %) ───────

@router.post("/application-flow/recommendations", response_model=GeneralRecommendationsResponse)
async def get_general_job_recommendations(
    body: Optional[GeneralRecommendationsRequest] = None,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    uid, _ = _require_user_id(current_user)
    return await eligibility_flow_service.get_general_recommendations(
        db,
        uid,
        form_snapshot=body.form_snapshot if body else None,
    )


# ─── Phase 4 Admin Audit List: Not-Eligible Attempts ────────────────────────

@router.get("/admins/not-eligible-attempts")
async def get_admin_not_eligible_attempts(
    limit: int = Query(100, ge=1, le=500),
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(require_role("ADMIN")),
):
    items = await eligibility_flow_service.list_not_eligible_attempts(db, limit=limit)
    return {"count": len(items), "attempts": items}
