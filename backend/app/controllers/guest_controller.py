"""
Part 1 Guest Role Controller (`/guest/*`):
- Limited-scope httpOnly SameSite cookie session (`mariwasa_guest_sid`)
- Temporary Redis-backed exploration (upload with consent & Turnstile, draft, job suggestions,
  specific job start, follow-up questions, eligibility check, below-threshold ack, discard data)
- Authenticated candidate attach (`POST /guest/attach`) and draft review/send endpoints
"""

from __future__ import annotations

import logging
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, Response, UploadFile, status
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.application_draft import ApplicationDraft
from app.services import eligibility_flow_service, guest_session_service, structured_profile_service
from app.services.guest_session_service import GUEST_COOKIE_NAME
from app.services.system_config_service import system_config_service
from app.utils.auth import get_current_user
from app.utils.database import get_db
from app.utils.limiter import limiter
from app.utils.turnstile import get_turnstile_site_key, is_turnstile_enabled, verify_turnstile_token

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/guest", tags=["Guest Application Flow"])


def _is_https_request(request: Request) -> bool:
    proto = (request.headers.get("x-forwarded-proto") or request.url.scheme or "").lower()
    return proto.startswith("https")


def _set_guest_cookie(response: Response, request: Request, sid: str, ttl_hours: int) -> None:
    response.set_cookie(
        key=GUEST_COOKIE_NAME,
        value=sid,
        max_age=max(60, int(ttl_hours) * 3600),
        httponly=True,
        samesite="lax",
        secure=_is_https_request(request),
        path="/",
    )


def _clear_guest_cookie(response: Response) -> None:
    response.delete_cookie(key=GUEST_COOKIE_NAME, path="/")


def _require_candidate(current_user: dict) -> tuple[int, str]:
    uid = current_user.get("id")
    role = (current_user.get("role") or "").strip().upper()
    if not uid:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required.")
    if role != "CANDIDATE":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only candidate accounts can attach or send guest application drafts.",
        )
    email = (current_user.get("sub") or current_user.get("email") or "").strip().lower()
    return int(uid), email


async def _require_active_guest_session(
    request: Request,
    db: AsyncSession,
) -> tuple[str, Dict[str, Any], int]:
    sid = request.cookies.get(GUEST_COOKIE_NAME)
    ttl_hours = await system_config_service.get_guest_session_ttl_hours(db)
    session = await guest_session_service.get_guest_session(sid, refresh_ttl_hours=ttl_hours)
    if not sid or not session:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Your temporary guest session has expired or was not started. Please start again.",
        )
    return sid, session, ttl_hours


class GuestConsentRequest(BaseModel):
    consent_given: bool = True
    version: str = "guest-v1"


class GuestDraftUpdateRequest(BaseModel):
    flow_type: Optional[str] = None
    selected_job_id: Optional[str] = None
    draft_step: Optional[int] = None
    form_snapshot: Optional[Dict[str, Any]] = None
    field_sources: Optional[Dict[str, Any]] = None
    uncertain_fields: Optional[List[str]] = None
    followup_questions: Optional[List[Dict[str, Any]]] = None
    followup_answers: Optional[List[Dict[str, Any]]] = None
    discard_extracted_data: Optional[bool] = None


class GuestRecommendationsRequest(BaseModel):
    form_snapshot: Optional[Dict[str, Any]] = None
    turnstile_token: Optional[str] = None


class GuestFollowupQuestionsRequest(BaseModel):
    form_snapshot: Dict[str, Any]
    existing_answers: Optional[List[Dict[str, Any]]] = None
    turnstile_token: Optional[str] = None


class GuestEligibilityCheckRequest(BaseModel):
    form_snapshot: Dict[str, Any]
    followup_answers: Optional[List[Dict[str, Any]]] = None
    followup_questions: Optional[List[Dict[str, Any]]] = None


class GuestAcknowledgeRequest(BaseModel):
    inputs_hash: str


class AttachedDraftUpdateRequest(BaseModel):
    job_id: Optional[str] = None
    form_snapshot: Optional[Dict[str, Any]] = None
    field_sources: Optional[Dict[str, Any]] = None
    uncertain_fields: Optional[List[str]] = None
    followup_questions: Optional[List[Dict[str, Any]]] = None
    followup_answers: Optional[List[Dict[str, Any]]] = None
    discard_extracted_data: Optional[bool] = None
    save_to_profile: bool = False


class AttachedDraftAckRequest(BaseModel):
    inputs_hash: Optional[str] = None


@router.get("/config")
async def get_guest_config(db: AsyncSession = Depends(get_db)):
    ttl_hours = await system_config_service.get_guest_session_ttl_hours(db)
    max_ai_calls = await system_config_service.get_guest_max_ai_calls(db)
    return {
        "turnstile_enabled": is_turnstile_enabled(),
        "turnstile_site_key": get_turnstile_site_key(),
        "ttl_hours": ttl_hours,
        "max_ai_calls": max_ai_calls,
        "max_file_bytes": guest_session_service.GUEST_MAX_FILE_BYTES,
        "allowed_extensions": sorted(guest_session_service.GUEST_ALLOWED_EXTENSIONS),
        "guest_notice": "You can explore without an account. You'll need to sign in or sign up to submit your application.",
    }


@router.post("/session")
@limiter.limit("20/minute")
async def create_or_refresh_guest_session(
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
):
    ttl_hours = await system_config_service.get_guest_session_ttl_hours(db)
    max_ai_calls = await system_config_service.get_guest_max_ai_calls(db)
    existing_sid = request.cookies.get(GUEST_COOKIE_NAME)
    session = None
    sid = existing_sid
    if existing_sid:
        session = await guest_session_service.get_guest_session(existing_sid, refresh_ttl_hours=ttl_hours)
    if not session:
        sid, session = await guest_session_service.create_guest_session(ttl_hours=ttl_hours)

    _set_guest_cookie(response, request, sid, ttl_hours)
    return {
        "active": True,
        "session": guest_session_service.sanitize_guest_session_for_client(
            session, max_ai_calls=max_ai_calls
        ),
    }


@router.get("/session")
async def get_current_guest_session(
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
):
    sid = request.cookies.get(GUEST_COOKIE_NAME)
    if not sid:
        return {"active": False, "session": None}
    ttl_hours = await system_config_service.get_guest_session_ttl_hours(db)
    max_ai_calls = await system_config_service.get_guest_max_ai_calls(db)
    session = await guest_session_service.get_guest_session(sid, refresh_ttl_hours=ttl_hours)
    if not session:
        _clear_guest_cookie(response)
        return {"active": False, "session": None}
    _set_guest_cookie(response, request, sid, ttl_hours)
    return {
        "active": True,
        "session": guest_session_service.sanitize_guest_session_for_client(
            session, max_ai_calls=max_ai_calls
        ),
    }


@router.delete("/session")
async def discard_my_guest_data(
    request: Request,
    response: Response,
):
    sid = request.cookies.get(GUEST_COOKIE_NAME)
    discarded = await guest_session_service.discard_guest_session(sid)
    _clear_guest_cookie(response)
    return {
        "discarded": discarded,
        "message": "Your temporary guest session and uploaded file have been deleted.",
    }


@router.post("/consent")
async def record_guest_consent(
    request: Request,
    response: Response,
    body: GuestConsentRequest,
    db: AsyncSession = Depends(get_db),
):
    ttl_hours = await system_config_service.get_guest_session_ttl_hours(db)
    max_ai_calls = await system_config_service.get_guest_max_ai_calls(db)
    sid = request.cookies.get(GUEST_COOKIE_NAME)
    session = await guest_session_service.get_guest_session(sid, refresh_ttl_hours=ttl_hours) if sid else None
    if not session:
        sid, session = await guest_session_service.create_guest_session(ttl_hours=ttl_hours)

    from datetime import datetime
    session["ai_consent_given"] = bool(body.consent_given)
    session["ai_consent_at"] = (datetime.utcnow().isoformat() + "Z") if body.consent_given else None
    session["ai_consent_version"] = (body.version or "guest-v1").strip()[:32]
    saved = await guest_session_service.save_guest_session(sid, session, ttl_hours=ttl_hours)
    _set_guest_cookie(response, request, sid, ttl_hours)
    return {
        "ok": True,
        "session": guest_session_service.sanitize_guest_session_for_client(
            saved, max_ai_calls=max_ai_calls
        ),
    }


@router.post("/upload")
@limiter.limit("30/hour")
async def guest_upload_resume(
    request: Request,
    response: Response,
    file: UploadFile = File(...),
    turnstile_token: Optional[str] = Form(None),
    db: AsyncSession = Depends(get_db),
):
    sid, _, ttl_hours = await _require_active_guest_session(request, db)
    remote_ip = request.client.host if request.client else None
    await verify_turnstile_token(turnstile_token, remote_ip=remote_ip)

    file_bytes = await file.read()
    result = await guest_session_service.validate_and_process_guest_upload(
        db,
        sid,
        file_bytes,
        file.filename or "resume.pdf",
    )
    _set_guest_cookie(response, request, sid, ttl_hours)
    return result


@router.put("/draft")
@limiter.limit("60/minute")
async def update_guest_draft(
    request: Request,
    response: Response,
    body: GuestDraftUpdateRequest,
    db: AsyncSession = Depends(get_db),
):
    sid, session, ttl_hours = await _require_active_guest_session(request, db)
    max_ai_calls = await system_config_service.get_guest_max_ai_calls(db)

    if body.flow_type is not None:
        session["flow_type"] = body.flow_type
    if body.selected_job_id is not None:
        session["selected_job_id"] = body.selected_job_id
    if body.draft_step is not None:
        session["draft_step"] = max(1, min(8, int(body.draft_step)))
    if body.form_snapshot is not None:
        session["form_snapshot"] = body.form_snapshot
    if body.field_sources is not None:
        session["field_sources"] = body.field_sources
    if body.uncertain_fields is not None:
        session["uncertain_fields"] = body.uncertain_fields
    if body.followup_questions is not None:
        session["followup_questions"] = body.followup_questions
    if body.followup_answers is not None:
        session["followup_answers"] = body.followup_answers
    if body.discard_extracted_data:
        session["extracted_data"] = None

    # Invalidate prior below-minimum ack if form or answers changed
    elig = session.get("eligibility_snapshot")
    if isinstance(elig, dict) and elig.get("inputs_hash") and (body.form_snapshot is not None or body.followup_answers is not None):
        job_id_ref = session.get("selected_job_id") or elig.get("job_pk")
        if job_id_ref:
            job_obj = await eligibility_flow_service.resolve_job(db, job_id_ref)
            if job_obj:
                thr = float(elig.get("threshold_used") or await eligibility_flow_service.get_effective_job_threshold(db, job_obj))
                new_hash = eligibility_flow_service.compute_inputs_hash(
                    session.get("form_snapshot") or {},
                    session.get("followup_answers") or [],
                    job_obj,
                    thr,
                )
                if new_hash != elig.get("inputs_hash"):
                    session["acknowledged_below_minimum"] = False
                    session["acknowledged_at"] = None

    saved = await guest_session_service.save_guest_session(sid, session, ttl_hours=ttl_hours)
    _set_guest_cookie(response, request, sid, ttl_hours)
    return {
        "ok": True,
        "session": guest_session_service.sanitize_guest_session_for_client(
            saved, max_ai_calls=max_ai_calls
        ),
    }


@router.post("/recommendations")
@limiter.limit("15/hour")
async def guest_job_recommendations(
    request: Request,
    response: Response,
    body: GuestRecommendationsRequest,
    db: AsyncSession = Depends(get_db),
):
    sid, _, ttl_hours = await _require_active_guest_session(request, db)
    remote_ip = request.client.host if request.client else None
    await verify_turnstile_token(body.turnstile_token, remote_ip=remote_ip)

    res = await guest_session_service.run_guest_recommendations(db, sid, body.form_snapshot)
    _set_guest_cookie(response, request, sid, ttl_hours)
    return res


@router.get("/jobs/{job_id}/start")
async def start_guest_specific_job(
    job_id: str,
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
):
    job = await eligibility_flow_service.resolve_job(db, job_id)
    await eligibility_flow_service.check_job_accepting_applications(db, job)

    ttl_hours = await system_config_service.get_guest_session_ttl_hours(db)
    max_ai_calls = await system_config_service.get_guest_max_ai_calls(db)
    sid = request.cookies.get(GUEST_COOKIE_NAME)
    session = await guest_session_service.get_guest_session(sid, refresh_ttl_hours=ttl_hours) if sid else None
    if not session:
        sid, session = await guest_session_service.create_guest_session(ttl_hours=ttl_hours)

    session["selected_job_id"] = str(getattr(job, "job_id", None) or job.id)
    if session.get("flow_type") not in ("general", "specific_job"):
        session["flow_type"] = "specific_job"
    saved = await guest_session_service.save_guest_session(sid, session, ttl_hours=ttl_hours)
    _set_guest_cookie(response, request, sid, ttl_hours)

    max_active = await system_config_service.get_max_active_applications(db)
    return {
        "job": eligibility_flow_service.serialize_job_for_applicant(job),
        "session": guest_session_service.sanitize_guest_session_for_client(
            saved, max_ai_calls=max_ai_calls
        ),
        "max_active_applications": max_active,
    }


@router.post("/jobs/{job_id}/followups")
@limiter.limit("30/hour")
async def get_guest_job_followups(
    job_id: str,
    request: Request,
    response: Response,
    body: GuestFollowupQuestionsRequest,
    db: AsyncSession = Depends(get_db),
):
    sid, session, ttl_hours = await _require_active_guest_session(request, db)
    remote_ip = request.client.host if request.client else None
    await verify_turnstile_token(body.turnstile_token, remote_ip=remote_ip)
    await guest_session_service.enforce_guest_session_rate_limit(sid, "followups", limit=30, window_seconds=3600)

    res = await eligibility_flow_service.build_job_followup_questions(
        db,
        job_identifier=job_id,
        form_snapshot=body.form_snapshot,
        existing_answers=body.existing_answers,
    )
    session["selected_job_id"] = str(res.get("job_id") or job_id)
    session["form_snapshot"] = body.form_snapshot
    session["followup_questions"] = list(res.get("questions") or [])
    await guest_session_service.save_guest_session(sid, session, ttl_hours=ttl_hours)
    _set_guest_cookie(response, request, sid, ttl_hours)
    return res


@router.post("/jobs/{job_id}/eligibility-check")
@limiter.limit("30/hour")
async def run_guest_job_eligibility_check(
    job_id: str,
    request: Request,
    response: Response,
    body: GuestEligibilityCheckRequest,
    db: AsyncSession = Depends(get_db),
):
    sid, _, ttl_hours = await _require_active_guest_session(request, db)
    res = await guest_session_service.run_guest_eligibility_check(
        db,
        sid,
        job_id,
        form_snapshot=body.form_snapshot,
        followup_answers=body.followup_answers,
        followup_questions=body.followup_questions,
    )
    _set_guest_cookie(response, request, sid, ttl_hours)
    return res


@router.post("/eligibility/acknowledge")
async def acknowledge_guest_eligibility(
    request: Request,
    response: Response,
    body: GuestAcknowledgeRequest,
    db: AsyncSession = Depends(get_db),
):
    sid, _, ttl_hours = await _require_active_guest_session(request, db)
    res = await guest_session_service.acknowledge_guest_below_threshold(db, sid, body.inputs_hash)
    _set_guest_cookie(response, request, sid, ttl_hours)
    return res


# ---------------------------------------------------------------------------
# Authenticated Candidate Endpoints: Attach Guest Session & Manage Drafts
# ---------------------------------------------------------------------------


@router.post("/attach")
async def attach_guest_session(
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    uid, account_email = _require_candidate(current_user)
    sid = request.cookies.get(GUEST_COOKIE_NAME)
    if not sid:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No temporary guest session cookie found to attach.",
        )

    attached = await guest_session_service.attach_guest_session_to_account(
        db,
        sid,
        user_id=uid,
        account_email=account_email,
    )
    _clear_guest_cookie(response)
    return attached


@router.get("/drafts/latest")
async def get_latest_candidate_draft(
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    uid, account_email = _require_candidate(current_user)
    res = await db.execute(
        select(ApplicationDraft)
        .where(ApplicationDraft.user_id == uid, ApplicationDraft.status == "DRAFT")
        .order_by(ApplicationDraft.updated_at.desc())
        .limit(1)
    )
    draft = res.scalar_one_or_none()
    if not draft:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="No active draft found.")

    profile = await structured_profile_service.get_or_create_profile(db, uid)
    existing_profile_dict = await structured_profile_service.serialize_profile(db, profile)
    comp = guest_session_service.build_profile_comparison(
        existing_profile_dict,
        draft.form_snapshot or {},
        account_email,
        profile_updated_at=profile.draft_updated_at,
    )
    return await guest_session_service.serialize_draft_response(
        db,
        draft,
        user_id=uid,
        account_email=account_email,
        profile_comparison=comp,
    )


@router.get("/drafts/{draft_id}")
async def get_candidate_draft_by_id(
    draft_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    uid, account_email = _require_candidate(current_user)
    draft = await guest_session_service.get_draft_for_user(db, draft_id, uid)
    profile = await structured_profile_service.get_or_create_profile(db, uid)
    existing_profile_dict = await structured_profile_service.serialize_profile(db, profile)
    comp = guest_session_service.build_profile_comparison(
        existing_profile_dict,
        draft.form_snapshot or {},
        account_email,
        profile_updated_at=profile.draft_updated_at,
    )
    return await guest_session_service.serialize_draft_response(
        db,
        draft,
        user_id=uid,
        account_email=account_email,
        profile_comparison=comp,
    )


@router.put("/drafts/{draft_id}")
async def update_candidate_draft(
    draft_id: int,
    body: AttachedDraftUpdateRequest,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    uid, account_email = _require_candidate(current_user)
    return await guest_session_service.update_draft_for_user(
        db,
        draft_id=draft_id,
        user_id=uid,
        account_email=account_email,
        form_snapshot=body.form_snapshot,
        followup_answers=body.followup_answers,
        followup_questions=body.followup_questions,
        field_sources=body.field_sources,
        uncertain_fields=body.uncertain_fields,
        job_id=body.job_id,
        save_to_profile=body.save_to_profile,
        discard_extracted_data=bool(body.discard_extracted_data),
    )


@router.post("/drafts/{draft_id}/followups")
async def get_draft_followups(
    draft_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    uid, _ = _require_candidate(current_user)
    draft = await guest_session_service.get_draft_for_user(db, draft_id, uid)
    if draft.job_id is None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Please choose a job first.")
    res = await eligibility_flow_service.build_job_followup_questions(
        db,
        job_identifier=draft.job_id,
        form_snapshot=draft.form_snapshot or {},
        existing_answers=draft.followup_answers or [],
    )
    draft.followup_questions = list(res.get("questions") or [])
    await db.commit()
    return res


@router.post("/drafts/{draft_id}/check-eligibility")
async def check_draft_eligibility(
    draft_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    uid, account_email = _require_candidate(current_user)
    draft = await guest_session_service.get_draft_for_user(db, draft_id, uid)
    if draft.job_id is None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Please choose a job first.")
    job = await eligibility_flow_service.resolve_job(db, draft.job_id)
    await eligibility_flow_service.check_job_accepting_applications(db, job)

    ev, _ = await guest_session_service._ensure_draft_eligibility_evaluation(
        db, draft, job, user_id=uid, account_email=account_email
    )
    return {
        "evaluation_id": ev.id,
        "inputs_hash": ev.inputs_hash,
        "attempt_number": ev.attempt_number,
        "passed": ev.passed,
        "status": ev.status,
        "neutral_message": None if ev.passed else eligibility_flow_service.NEUTRAL_BELOW_MESSAGE,
        "areas_needing_attention": list(ev.areas_needing_attention or []),
        "requires_acknowledgement": not ev.passed,
        "confirmation_prompt": None if ev.passed else eligibility_flow_service.SUBMIT_ANYWAY_CONFIRMATION,
        "choices": ["continue_to_submit"] if ev.passed else ["review_answers", "submit_anyway", "see_other_positions"],
    }


@router.post("/drafts/{draft_id}/acknowledge")
async def acknowledge_candidate_draft(
    draft_id: int,
    body: AttachedDraftAckRequest,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    uid, account_email = _require_candidate(current_user)
    return await guest_session_service.acknowledge_draft_below_threshold(
        db,
        draft_id=draft_id,
        user_id=uid,
        account_email=account_email,
        inputs_hash=body.inputs_hash,
    )


@router.post("/drafts/{draft_id}/send", status_code=status.HTTP_201_CREATED)
async def send_candidate_draft(
    draft_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    uid, account_email = _require_candidate(current_user)
    return await guest_session_service.send_application_draft(
        db,
        draft_id=draft_id,
        user_id=uid,
        account_email=account_email,
    )


@router.delete("/drafts/{draft_id}")
async def discard_candidate_draft(
    draft_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    uid, _ = _require_candidate(current_user)
    draft = await guest_session_service.get_draft_for_user(db, draft_id, uid)
    draft.status = "DISCARDED"
    await db.commit()
    return {"discarded": True, "id": draft_id}
