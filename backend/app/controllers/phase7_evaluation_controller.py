"""
Phase 7 Controller: Interview Rubric Scoring, Final Performance Score & Ranking, HR Decision, and Job Offer (`/evaluations`)
- Staff (HR/Admin) read endpoints: candidate evaluation bundle, finalist ranking per job
- HR-only mutation endpoints: record initial/final interview rubric, record HR decision (`Selected` / `Not Selected`),
  send/update job offer, upload optional offer document
- Applicant endpoints: view own job offers (`GET /evaluations/my/offers`, `GET /evaluations/my/{application_id}/offer`)
  and Accept / Decline (`POST /evaluations/my/{application_id}/offer/respond`) — ZERO scores or weights!
"""

from __future__ import annotations

import os
import secrets
from typing import List, Optional

from fastapi import APIRouter, Body, Depends, File, HTTPException, UploadFile, status
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.job_application import JobApplication
from app.models.job_description import JobDescription
from app.models.phase7_evaluation import JobOffer
from app.schemas.phase7_schema import (
    ApplicantJobOfferView,
    ApplicantOfferRespondRequest,
    CreateOrUpdateJobOfferRequest,
    HRJobOfferResponse,
    RecordHRDecisionRequest,
    RecordInterviewScoreRequest,
)
from app.services import phase7_evaluation_service
from app.utils.auth import get_current_user
from app.utils.database import get_db

router = APIRouter(prefix="/evaluations", tags=["Phase 7 Evaluations, Decisions & Offers"])


def _require_hr(current_user: dict) -> dict:
    if (current_user.get("role") or "").strip().upper() != "HR":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only HR users can record interview scores, hiring decisions, and job offers.",
        )
    return current_user


def _require_staff(current_user: dict) -> dict:
    if (current_user.get("role") or "").strip().upper() not in ("HR", "ADMIN"):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Staff access required.")
    return current_user


# ─── HR / Admin Evaluation, Final Performance Score & Ranking ────────────────


@router.get("/applications/{application_id}")
async def get_application_evaluation(
    application_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    _require_staff(current_user)
    return await phase7_evaluation_service.get_application_evaluation_bundle_for_staff(
        db, application_id
    )


@router.post("/applications/{application_id}/interview-score")
async def save_interview_scorecard(
    application_id: int,
    body: RecordInterviewScoreRequest,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    actor = _require_hr(current_user)
    return await phase7_evaluation_service.record_interview_scorecard(
        db,
        application_id=application_id,
        stage=body.stage,
        criteria_ratings=[r.model_dump() for r in body.criteria_ratings],
        overall_notes=body.overall_notes,
        result=body.result,
        interview_id=body.interview_id,
        actor_email=actor.get("sub") or actor.get("email") or "HR",
        actor_id=actor.get("id"),
    )


@router.get("/jobs/{job_id}/ranking")
async def get_job_finalist_ranking(
    job_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    _require_staff(current_user)
    return await phase7_evaluation_service.get_job_finalists_ranking(db, job_id)


@router.post("/applications/{application_id}/decision")
async def save_hr_decision(
    application_id: int,
    body: RecordHRDecisionRequest,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    actor = _require_hr(current_user)
    return await phase7_evaluation_service.record_hr_decision(
        db,
        application_id=application_id,
        decision=body.decision,
        note=body.note,
        message_to_applicant=body.message_to_applicant,
        actor_email=actor.get("sub") or actor.get("email") or "HR",
        actor_id=actor.get("id"),
    )


@router.post("/applications/{application_id}/offer", response_model=HRJobOfferResponse)
async def create_or_update_offer(
    application_id: int,
    body: CreateOrUpdateJobOfferRequest,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    actor = _require_hr(current_user)
    return await phase7_evaluation_service.send_or_update_job_offer(
        db,
        application_id=application_id,
        position_title=body.position_title,
        salary=body.salary,
        start_date=body.start_date,
        expiry_at=body.expiry_at,
        notes=body.notes,
        offer_file_url=body.offer_file_url,
        actor_email=actor.get("sub") or actor.get("email") or "HR",
        actor_id=actor.get("id"),
    )


@router.post("/applications/{application_id}/offer/mark-signed", response_model=HRJobOfferResponse)
async def mark_offer_as_signed(
    application_id: int,
    body: Optional[dict] = Body(default=None),
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    actor = _require_hr(current_user)
    note = (body or {}).get("note") if isinstance(body, dict) else None
    return await phase7_evaluation_service.mark_job_offer_signed(
        db,
        application_id=application_id,
        note=note,
        actor_email=actor.get("sub") or actor.get("email") or "HR",
        actor_id=actor.get("id"),
    )


@router.post("/applications/{application_id}/offer-file")
async def upload_offer_document(
    application_id: int,
    file: UploadFile = File(...),
    current_user: dict = Depends(get_current_user),
):
    _require_hr(current_user)
    raw_bytes = await file.read()
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="Uploaded offer file is empty.")
    if len(raw_bytes) > 10 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Offer document must be 10 MB or smaller.")

    orig_name = os.path.basename(file.filename or "offer.pdf")
    ext = os.path.splitext(orig_name)[1].lower()
    if ext not in {".pdf", ".docx", ".doc"}:
        raise HTTPException(
            status_code=400,
            detail="Only PDF or Word (.pdf, .docx, .doc) offer documents are supported.",
        )

    offers_dir = os.path.join("uploads", "offers")
    os.makedirs(offers_dir, exist_ok=True)
    safe_filename = f"offer_app{application_id}_{secrets.token_hex(6)}{ext}"
    disk_path = os.path.join(offers_dir, safe_filename)
    with open(disk_path, "wb") as fh:
        fh.write(raw_bytes)

    return {
        "offer_file_url": f"/uploads/offers/{safe_filename}",
        "filename": orig_name,
    }


# ─── Applicant Offer Endpoints (Zero Scores / Zero Weights) ──────────────────


@router.get("/my/offers", response_model=List[ApplicantJobOfferView])
async def list_my_offers(
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    uid = current_user.get("id")
    uemail = (current_user.get("sub") or current_user.get("email") or "").strip().lower()

    conds = []
    if uid:
        conds.append(JobApplication.user_id == int(uid))
    if uemail:
        conds.append(JobApplication.candidate_email.ilike(uemail))
    if not conds:
        return []

    apps = list(
        (await db.execute(select(JobApplication).where(or_(*conds)))).scalars().all()
    )
    if not apps:
        return []

    app_ids = [a.id for a in apps]
    for aid in app_ids:
        await phase7_evaluation_service.expire_single_offer_if_overdue(db, aid)

    offers = list(
        (
            await db.execute(
                select(JobOffer)
                .where(JobOffer.application_id.in_(app_ids))
                .order_by(JobOffer.id.desc())
            )
        ).scalars().all()
    )
    if not offers:
        return []

    job_ids = list({o.job_id for o in offers})
    jobs = {
        j.id: j
        for j in (
            await db.execute(select(JobDescription).where(JobDescription.id.in_(job_ids)))
        ).scalars().all()
    }
    return [
        phase7_evaluation_service.serialize_offer_for_applicant(o, jobs.get(o.job_id))
        for o in offers
    ]


@router.get("/my/{application_id}/offer", response_model=ApplicantJobOfferView)
async def get_my_offer(
    application_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    offer, _, job = await phase7_evaluation_service._verify_applicant_owns_offer(
        db, application_id, current_user
    )
    return phase7_evaluation_service.serialize_offer_for_applicant(offer, job)


@router.post("/my/{application_id}/offer/respond", response_model=ApplicantJobOfferView)
async def respond_to_my_offer(
    application_id: int,
    body: ApplicantOfferRespondRequest,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    return await phase7_evaluation_service.applicant_respond_to_offer(
        db,
        application_id=application_id,
        action=body.action,
        note=body.note,
        current_user=current_user,
    )

