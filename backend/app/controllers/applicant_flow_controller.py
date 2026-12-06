"""
Applicant Profile, Optional Resume Auto-Fill, Consent & Supporting Documents Endpoints (Phase 2).
"""

from __future__ import annotations

from typing import Optional
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.schemas.applicant_profile_schema import (
    AcknowledgeBelowMinimumRequest,
    AcknowledgeBelowMinimumResponse,
    ApplicantProfileResponse,
    ApplicantProfileUpsertRequest,
    FollowupQuestionsRequest,
    FollowupQuestionsResponse,
    GeneralApplicationStartResponse,
    GeneralJobRecommendationsRequest,
    GeneralJobRecommendationsResponse,
    NotifyOpeningsRequest,
    ResumeAutofillResponse,
    SoftEligibilityCheckRequest,
    SoftEligibilityCheckResponse,
    SpecificJobStartResponse,
)
from app.schemas.gemini_schemas import AIConsentRequest, AIConsentStatusResponse
from app.services import consent_service, eligibility_flow_service, structured_profile_service
from app.utils.auth import get_current_user, get_optional_current_user
from app.utils.database import get_db

router = APIRouter(tags=["Application Flow & Structured Profile"])


def _require_user_id(current_user: dict) -> int:
    uid = current_user.get("id")
    if not uid:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required.")
    return int(uid)


@router.get("/applicant-profile/me", response_model=ApplicantProfileResponse)
async def get_my_structured_profile(
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    uid = _require_user_id(current_user)
    profile = await structured_profile_service.get_or_create_profile(db, uid)
    return await structured_profile_service.serialize_profile(db, profile)


@router.put("/applicant-profile/me", response_model=ApplicantProfileResponse)
async def update_my_structured_profile(
    payload: ApplicantProfileUpsertRequest,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    uid = _require_user_id(current_user)
    return await structured_profile_service.upsert_profile(
        db,
        uid,
        payload.model_dump(exclude_none=True),
    )


@router.get("/applicant-profile/consent", response_model=AIConsentStatusResponse)
async def get_my_ai_consent(
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    uid = _require_user_id(current_user)
    return await consent_service.get_applicant_consent(db, uid)


@router.post("/applicant-profile/consent", response_model=ApplicantProfileResponse)
async def update_my_ai_consent(
    body: AIConsentRequest,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    uid = _require_user_id(current_user)
    return await structured_profile_service.record_ai_consent(
        db,
        uid,
        consent_given=body.consent_given,
        version=body.version,
    )


@router.post("/applicant-profile/autofill-from-resume", response_model=ResumeAutofillResponse)
async def autofill_form_from_resume(
    file: UploadFile = File(...),
    extract_only: bool = Form(False),
    extract_only_query: Optional[bool] = Query(None, alias="extract_only"),
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    uid = _require_user_id(current_user)
    effective_extract_only = extract_only_query if extract_only_query is not None else extract_only
    return await structured_profile_service.autofill_profile_from_resume(
        db, uid, file, extract_only=bool(effective_extract_only)
    )


@router.post("/applicant-profile/documents")
async def upload_applicant_document(
    file: UploadFile = File(...),
    doc_type: str = Form("other"),
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    uid = _require_user_id(current_user)
    return await structured_profile_service.upload_supporting_document(db, uid, file, doc_type=doc_type)


@router.delete("/applicant-profile/documents/{doc_index}")
async def delete_applicant_document(
    doc_index: int,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    uid = _require_user_id(current_user)
    return await structured_profile_service.delete_supporting_document(db, uid, doc_index)


@router.post("/applicant-profile/notify-openings", response_model=ApplicantProfileResponse)
async def toggle_notify_new_openings(
    body: NotifyOpeningsRequest,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    uid = _require_user_id(current_user)
    return await structured_profile_service.set_notify_openings(db, uid, body.notify_new_openings)


@router.post("/applicant-profile/saved-jobs/{job_id}")
async def save_recommended_job(
    job_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    uid = _require_user_id(current_user)
    saved = await structured_profile_service.toggle_saved_job(db, uid, job_id, save=True)
    return {"saved_job_ids": saved}


@router.delete("/applicant-profile/saved-jobs/{job_id}")
async def unsave_recommended_job(
    job_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    uid = _require_user_id(current_user)
    saved = await structured_profile_service.toggle_saved_job(db, uid, job_id, save=False)
    return {"saved_job_ids": saved}


# ---------------------------------------------------------------------------
# Phase 3: Specific Job Application Flow & Soft Eligibility Endpoints
# ---------------------------------------------------------------------------


@router.post("/application-flow/jobs/{job_id}/start", response_model=SpecificJobStartResponse)
async def start_specific_job_application_flow(
    job_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    uid = _require_user_id(current_user)
    account_email = (current_user.get("sub") or current_user.get("email") or "").strip()
    return await eligibility_flow_service.start_specific_job_flow(
        db,
        user_id=uid,
        account_email=account_email,
        job_identifier=job_id,
    )


@router.post("/application-flow/jobs/{job_id}/followups", response_model=FollowupQuestionsResponse)
async def get_specific_job_followup_questions(
    job_id: str,
    body: FollowupQuestionsRequest,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_optional_current_user),
):
    uid = current_user.get("id") if current_user else None
    account_email = (
        (current_user.get("sub") or current_user.get("email") or "").strip()
        if current_user
        else None
    )
    return await eligibility_flow_service.build_job_followup_questions(
        db,
        job_identifier=job_id,
        form_snapshot=body.form_snapshot,
        existing_answers=body.existing_answers,
        user_id=int(uid) if uid else None,
        account_email=account_email,
    )


@router.post("/application-flow/jobs/{job_id}/eligibility-check", response_model=SoftEligibilityCheckResponse)
async def run_specific_job_eligibility_check(
    job_id: str,
    body: SoftEligibilityCheckRequest,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_optional_current_user),
):
    uid = current_user.get("id") if current_user else None
    account_email = (
        (current_user.get("sub") or current_user.get("email") or "").strip()
        if current_user
        else None
    )
    return await eligibility_flow_service.run_eligibility_check(
        db,
        user_id=int(uid) if uid else None,
        account_email=account_email,
        job_identifier=job_id,
        form_snapshot=body.form_snapshot,
        followup_answers=body.followup_answers,
        followup_questions=body.followup_questions,
    )


@router.post(
    "/application-flow/evaluations/{evaluation_id}/acknowledge",
    response_model=AcknowledgeBelowMinimumResponse,
)
async def acknowledge_below_threshold_eligibility(
    evaluation_id: int,
    body: AcknowledgeBelowMinimumRequest,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_optional_current_user),
):
    uid = current_user.get("id") if current_user else None
    account_email = (
        (current_user.get("sub") or current_user.get("email") or "").strip()
        if current_user
        else None
    )
    return await eligibility_flow_service.acknowledge_below_threshold_evaluation(
        db,
        user_id=int(uid) if uid else None,
        account_email=account_email,
        evaluation_id=evaluation_id,
        inputs_hash=body.inputs_hash,
    )


# ---------------------------------------------------------------------------
# Phase 4: General Application Flow (System Finds Jobs — Zero Percentages)
# ---------------------------------------------------------------------------


@router.get("/application-flow/general/start", response_model=GeneralApplicationStartResponse)
async def start_general_application(
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    uid = _require_user_id(current_user)
    account_email = (current_user.get("sub") or current_user.get("email") or "").strip()
    return await eligibility_flow_service.start_general_application_flow(
        db,
        user_id=uid,
        account_email=account_email,
    )


@router.post(
    "/application-flow/general/recommendations",
    response_model=GeneralJobRecommendationsResponse,
)
async def get_general_application_recommendations(
    body: GeneralJobRecommendationsRequest,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    uid = _require_user_id(current_user)
    account_email = (current_user.get("sub") or current_user.get("email") or "").strip()
    return await eligibility_flow_service.recommend_jobs_for_general_application(
        db,
        user_id=uid,
        account_email=account_email,
        form_snapshot=body.form_snapshot,
    )
