"""
Specific-Job Eligibility Gate (Phase 4), General Recommendations (Phase 5),
and Applicant API Percentage-Sanitization Service.
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import logging
import re
from datetime import datetime
from typing import Any, Dict, List, Optional, Tuple

from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.eligibility_evaluation import EligibilityEvaluation
from app.models.job_application import JobApplication
from app.models.job_description import JobDescription
from app.models.user import User
from app.services import gemini_service, system_config_service
from app.services.job_matching_service import (
    evaluate_structured_profile_deterministic,
    get_job_scoring_weights,
    structured_profile_to_match_input,
)
from app.services.requirement_confirmation import confirmation_questions, evaluate_requirements
from app.services.status_management_service import is_resolved_status
from app.services.structured_profile_service import get_or_create_profile, serialize_profile, upsert_profile

logger = logging.getLogger(__name__)

NOT_ELIGIBLE_NEUTRAL_MESSAGE = (
    "Based on the details and answers provided, your profile does not meet the main requirements "
    "for this position at this time. You can review your answers or look at other open positions."
)

NO_RECOMMENDATIONS_MESSAGE = (
    "We couldn't find an open position that matches your profile right now. "
    "You can check again when new positions are posted."
)

PENDING_AI_MESSAGE = (
    "We saved your application details and queued a quick background check while our service recovers. "
    "You can submit now and your application will never be rejected due to a service delay."
)

DEFAULT_ELIGIBILITY_THRESHOLD = 80.0
DEFAULT_MAX_RECHECKS = 2

_PCT_REGEX = re.compile(r"\b\d+(?:\.\d+)?\s*%")


def _strip_percentages(text: str) -> str:
    cleaned = _PCT_REGEX.sub("", str(text or ""))
    cleaned = re.sub(r"\(\s*\)", "", cleaned)
    return re.sub(r"\s{2,}", " ", cleaned).strip(" ,;:-")


async def get_max_rechecks(db: AsyncSession) -> int:
    try:
        return await system_config_service._get_int_config(db, "eligibility_max_rechecks", DEFAULT_MAX_RECHECKS, 0, 10)
    except Exception:
        return DEFAULT_MAX_RECHECKS


async def get_global_eligibility_threshold(db: AsyncSession) -> float:
    try:
        cfg = await system_config_service.get_matching_parameters(db)
        thresholds = (cfg or {}).get("thresholds") or {}
        raw = thresholds.get("eligibility_threshold")
        if raw is not None:
            return max(0.0, min(100.0, float(raw)))
    except Exception:
        pass
    return DEFAULT_ELIGIBILITY_THRESHOLD


async def resolve_job_by_identifier(db: AsyncSession, job_identifier: str) -> Optional[JobDescription]:
    clean = str(job_identifier or "").strip()
    if not clean:
        return None
    res = await db.execute(select(JobDescription).where(JobDescription.job_id == clean))
    job = res.scalar_one_or_none()
    if not job and clean.isdigit():
        res2 = await db.execute(select(JobDescription).where(JobDescription.id == int(clean)))
        job = res2.scalar_one_or_none()
    return job


def is_job_active(job: Optional[JobDescription]) -> bool:
    if not job:
        return False
    st = (getattr(job, "status", None) or ("ACTIVE" if getattr(job, "is_active", True) else "ARCHIVED")).strip().upper()
    return st == "ACTIVE" and getattr(job, "is_active", True) is not False


def compute_eligibility_inputs_hash(
    form_snapshot: Dict[str, Any],
    followup_answers: List[Dict[str, Any]],
    job: JobDescription,
    threshold: float,
) -> str:
    """
    Compute tamper-proof SHA-256 over canonical form fields, follow-up answers,
    and target job requirements/weights/threshold.
    Editing ANY form field or follow-up answer changes the hash and invalidates prior checks.
    """
    personal = form_snapshot.get("personal_info") or form_snapshot.get("personal") or {}
    canonical_answers = sorted(
        [
            {
                "field": str(a.get("field") or "").strip().lower(),
                "requirement": str(a.get("requirement") or "").strip().lower(),
                "answer": str(a.get("answer") or "").strip().lower(),
                "details": str(a.get("details") or "").strip(),
                "years": a.get("years"),
            }
            for a in (followup_answers or [])
            if isinstance(a, dict)
        ],
        key=lambda x: (x["field"], x["requirement"]),
    )

    canonical_form = {
        "personal": {
            "full_name": str(personal.get("full_name") or "").strip(),
            "phone": str(personal.get("phone") or "").strip(),
            "location": str(personal.get("location") or "").strip(),
        },
        "education_entries": form_snapshot.get("education_entries") or [],
        "work_experience_entries": form_snapshot.get("work_experience_entries") or [],
        "skills": form_snapshot.get("skills") or [],
        "certifications_trainings": form_snapshot.get("certifications_trainings") or [],
        "languages": form_snapshot.get("languages") or [],
        "availability": form_snapshot.get("availability") or {},
    }

    job_sig = {
        "id": getattr(job, "id", None),
        "job_id": getattr(job, "job_id", ""),
        "skills": getattr(job, "skills_requirements", "") or "",
        "experience": getattr(job, "experience_requirements", "") or "",
        "education": getattr(job, "education_requirements", "") or "",
        "certifications": getattr(job, "certifications_requirements", "") or "",
        "weights": get_job_scoring_weights(job),
        "threshold": round(float(threshold), 2),
    }

    blob = json.dumps(
        {"form": canonical_form, "answers": canonical_answers, "job": job_sig},
        sort_keys=True,
        default=str,
        ensure_ascii=False,
    ).encode("utf-8")
    return hashlib.sha256(blob).hexdigest()


def _extract_plain_areas_needing_attention(eval_res: Dict[str, Any]) -> List[str]:
    """
    Build plain-language improvement areas with ZERO percentages, scores, or weights.
    """
    areas: List[str] = []
    missing_skills = [str(s).strip() for s in (eval_res.get("missing_skills") or []) if str(s or "").strip()]
    not_confirmed_skills = [str(s).strip() for s in (eval_res.get("not_confirmed_skills") or []) if str(s or "").strip()]

    if missing_skills:
        sample = ", ".join(missing_skills[:6])
        extra = f" (+{len(missing_skills) - 6} more)" if len(missing_skills) > 6 else ""
        areas.append(f"Key skills needed for this role: {sample}{extra}.")
    elif not_confirmed_skills:
        areas.append(f"Skills to confirm or build: {', '.join(not_confirmed_skills[:6])}.")

    exp_status = str(eval_res.get("experience_status") or "").strip().lower()
    if exp_status in ("does not meet", "partially meets", "not confirmed"):
        gap_txt = _strip_percentages(eval_res.get("experience_gaps") or eval_res.get("experience_reason") or "")
        if gap_txt:
            areas.append(f"Work experience: {gap_txt}")
        else:
            areas.append("Work experience: More directly relevant experience is needed for this role.")

    edu_status = str(eval_res.get("education_status") or "").strip().lower()
    if edu_status in ("does not meet", "partially meets"):
        edu_txt = _strip_percentages(eval_res.get("education_reason") or "")
        if edu_txt:
            areas.append(f"Education: {edu_txt}")
        else:
            areas.append("Education: This role requires a higher or more closely aligned educational background.")

    cert_status = str(eval_res.get("certifications_status") or "").strip().lower()
    if cert_status in ("does not meet", "partially meets", "not confirmed"):
        cert_txt = _strip_percentages(eval_res.get("certifications_reason") or "")
        if cert_txt:
            areas.append(f"Certifications/licenses: {cert_txt}")
        else:
            areas.append("Certifications/licenses: One or more required licenses or certifications are not yet listed.")

    if not areas:
        areas.append("Review your skills, work experience, education, and follow-up answers to ensure all relevant qualifications are included.")

    return [_strip_percentages(a) for a in areas[:5] if _strip_percentages(a)]


async def count_user_active_applications(db: AsyncSession, user_id: int, account_email: str = "") -> int:
    from sqlalchemy import or_
    conds = [JobApplication.user_id == user_id]
    if account_email:
        conds.append(func.lower(JobApplication.candidate_email) == account_email.strip().lower())
    res = await db.execute(select(JobApplication).where(or_(*conds)))
    apps = res.scalars().all()
    return sum(1 for a in apps if not is_resolved_status(getattr(a, "status", None)))


async def count_user_attempts_for_job(db: AsyncSession, user_id: int, job_db_id: int) -> int:
    res = await db.execute(
        select(func.count(EligibilityEvaluation.id)).where(
            EligibilityEvaluation.user_id == user_id,
            EligibilityEvaluation.job_id == job_db_id,
        )
    )
    return int(res.scalar() or 0)


async def start_specific_job_flow(
    db: AsyncSession,
    user_id: int,
    account_email: str,
    job_identifier: str,
) -> Dict[str, Any]:
    """
    Gate check when clicking Apply on a specific job:
    - Job exists and is ACTIVE
    - Applicant has not reached max active applications (default 3)
    - No duplicate active application for the same job
    - Returns reusable profile + re-check attempt counts
    """
    job = await resolve_job_by_identifier(db, job_identifier)
    if not job:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Job position not found.")

    if not is_job_active(job):
        st = (getattr(job, "status", None) or "CLOSED").strip().upper()
        if st == "DRAFT":
            detail = "This position is not yet open for applications."
        elif st == "CLOSED":
            detail = "This position is closed and no longer accepting applications."
        else:
            detail = "This position is archived and no longer accepting applications."
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=detail)

    max_active = await system_config_service.get_max_active_applications(db)
    active_count = await count_user_active_applications(db, user_id, account_email)
    if active_count >= max_active:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                f"You currently have {active_count} active applications (limit: {max_active}). "
                "Please wait for a decision or withdraw an active application before applying to a new role."
            ),
        )

    # Check duplicate active application for this job
    dup_res = await db.execute(
        select(JobApplication).where(
            JobApplication.job_id == job.id,
            JobApplication.user_id == user_id,
        )
    )
    existing_apps = dup_res.scalars().all()
    active_dup = next((a for a in existing_apps if not is_resolved_status(a.status)), None)
    if active_dup:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="You already have an active application for this position.",
        )

    profile = await get_or_create_profile(db, user_id)
    profile_data = await serialize_profile(db, profile)
    attempts_used = await count_user_attempts_for_job(db, user_id, job.id)
    max_rechecks = await get_max_rechecks(db)
    max_total_attempts = 1 + max_rechecks
    remaining = max(0, max_total_attempts - attempts_used)

    return {
        "can_apply": remaining > 0,
        "job": {
            "id": job.id,
            "job_id": job.job_id,
            "job_title": job.job_title,
            "department": job.department,
            "location": job.location,
            "job_type": job.job_type.value if hasattr(job.job_type, "value") else str(job.job_type),
            "salary_range": job.salary_range,
            "description": job.description,
            "skills_requirements": job.skills_requirements,
            "experience_requirements": job.experience_requirements,
            "education_requirements": job.education_requirements,
            "certifications_requirements": job.certifications_requirements,
            "required_documents": list(getattr(job, "required_documents", None) or []),
            "assessment_enabled": bool(getattr(job, "assessment_enabled", False)),
        },
        "active_applications_count": active_count,
        "max_active_applications": max_active,
        "attempts_used": attempts_used,
        "max_rechecks": max_rechecks,
        "rechecks_remaining": max(0, max_total_attempts - max(1, attempts_used)) if attempts_used > 0 else max_rechecks,
        "attempts_remaining": remaining,
        "profile": profile_data,
    }


async def generate_job_followups(
    db: AsyncSession,
    user_id: int,
    job_identifier: str,
    *,
    form_snapshot: Optional[Dict[str, Any]] = None,
    existing_answers: Optional[List[Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    """
    Evaluate every job requirement not confirmed by the profile.
    - Related terms are flagged as "Possible match"
    - Requirements fail ONLY after the applicant explicitly answers "no"
    - Grouped cleanly by field (skills / experience / certifications)
    - Uses Gemini Task (c) for friendly plain-language phrasing, with deterministic fallback
    """
    job = await resolve_job_by_identifier(db, job_identifier)
    if not job:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Job position not found.")

    if form_snapshot is None:
        profile = await get_or_create_profile(db, user_id)
        form_snapshot = await serialize_profile(db, profile)

    match_input = structured_profile_to_match_input(
        form_snapshot,
        followup_answers=existing_answers or [],
    )
    rows = evaluate_requirements(match_input, job)
    grouped = confirmation_questions(rows, job)

    # Collect unconfirmed items to enrich wording via Gemini Task (c)
    unconfirmed_items = [r for r in rows if r.get("source") != "Resume"]
    ai_wording_map: Dict[Tuple[str, str], Dict[str, Any]] = {}
    if unconfirmed_items and gemini_service.is_gemini_enabled():
        gem_res = await asyncio.to_thread(
            gemini_service.generate_followup_questions_structured,
            unconfirmed_items,
            job_title=job.job_title,
            department=job.department or "",
        )
        if gem_res.ok and isinstance(gem_res.data, dict):
            for q_item in gem_res.data.get("questions") or []:
                key = (str(q_item.get("field") or "").lower(), str(q_item.get("requirement") or "").lower())
                ai_wording_map[key] = q_item

    enriched_groups: List[Dict[str, Any]] = []
    for grp in grouped:
        grp_copy = dict(grp)
        new_items = []
        for it in grp.get("items") or []:
            it_copy = dict(it)
            k = (str(it.get("field") or "").lower(), str(it.get("requirement") or "").lower())
            ai_q = ai_wording_map.get(k)
            if ai_q and ai_q.get("question_text"):
                it_copy["question_text"] = ai_q["question_text"]
                if ai_q.get("hint"):
                    it_copy["hint"] = ai_q["hint"]
            else:
                req_label = it.get("requirement", "")
                if it.get("field") == "certifications":
                    it_copy["question_text"] = f"Do you hold {req_label}?"
                else:
                    it_copy["question_text"] = f"Do you have experience with {req_label}?"
            new_items.append(it_copy)
        grp_copy["items"] = new_items
        enriched_groups.append(grp_copy)

    return {
        "job_id": job.job_id,
        "job_title": job.job_title,
        "groups": enriched_groups,
        "total_unconfirmed": sum(len(g.get("items") or []) for g in enriched_groups),
        "honesty_reminder": (
            "Please answer honestly. Your answers may be discussed during the interview. "
            "It is completely okay to answer 'No' or 'Some experience'."
        ),
    }


async def run_eligibility_check(
    db: AsyncSession,
    user_id: int,
    account_email: str,
    job_identifier: str,
    *,
    form_snapshot: Dict[str, Any],
    followup_answers: List[Dict[str, Any]],
    followup_questions: List[Dict[str, Any]],
    allow_gemini_normalization: bool = True,
) -> Dict[str, Any]:
    """
    Run server-side eligibility check right after the follow-up form:
    - Enforces configurable max_rechecks (default 2 -> max 3 total attempts)
    - Uses Gemini Task (d) for canonical normalization (PII-free); if Gemini fails on a
      live enabled deployment with a transient/rate-limit/timeout error, NEVER rejects:
      records `PENDING_AI` ("Eligibility check pending") and enqueues Celery retry.
    - Computes final numeric score STRICTLY with deterministic rule engine (`use_ai=False`).
    - Records full `EligibilityEvaluation` snapshot for audit (even if not eligible!).
    - Returns ZERO percentages, scores, or weights to the applicant.
    """
    job = await resolve_job_by_identifier(db, job_identifier)
    if not job:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Job position not found.")
    if not is_job_active(job):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="This position is no longer active.")

    max_rechecks = await get_max_rechecks(db)
    max_total_attempts = 1 + max_rechecks
    attempts_used = await count_user_attempts_for_job(db, user_id, job.id)

    if attempts_used >= max_total_attempts:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                f"You have reached the maximum number of eligibility checks ({max_total_attempts}) for this position. "
                "Please explore other open positions that match your background."
            ),
        )

    # Save reusable profile automatically on check
    try:
        await upsert_profile(db, user_id, form_snapshot)
    except Exception as save_err:
        logger.debug("Non-fatal profile sync during eligibility check: %s", save_err)

    # Resolve threshold (per-job override or global default 80.0)
    global_threshold = await get_global_eligibility_threshold(db)
    threshold = float(
        job.eligibility_threshold
        if getattr(job, "eligibility_threshold", None) is not None
        else global_threshold
    )

    inputs_hash = compute_eligibility_inputs_hash(form_snapshot, followup_answers, job, threshold)

    # Optional Gemini normalization (Task d) — PII-free
    normalized_overlay: Optional[Dict[str, Any]] = None
    gemini_failed_transient = False
    if allow_gemini_normalization and gemini_service.is_gemini_enabled():
        raw_skills = [
            (s.get("name") if isinstance(s, dict) else str(s))
            for s in (form_snapshot.get("skills") or [])
        ]
        raw_certs = [
            (c.get("name") if isinstance(c, dict) else str(c))
            for c in (form_snapshot.get("certifications_trainings") or [])
        ]
        norm_res = await asyncio.to_thread(
            gemini_service.normalize_profile_fields_with_gemini,
            skills=raw_skills,
            education_entries=form_snapshot.get("education_entries") or [],
            certifications=raw_certs,
        )
        if norm_res.ok and isinstance(norm_res.data, dict):
            normalized_overlay = norm_res.data
        elif norm_res.error_category in ("rate_limited", "quota_exhausted", "timeout", "upstream_error", "invalid_json"):
            gemini_failed_transient = True

    # Always compute deterministic rule-engine score on structured fields
    matching_cfg = await system_config_service.get_matching_parameters(db)
    det_res = evaluate_structured_profile_deterministic(
        form_snapshot,
        job,
        followup_answers=followup_answers,
        normalized_overlay=normalized_overlay,
        matching_config=matching_cfg,
        threshold_override=threshold,
    )

    internal_score = round(float(det_res.get("match_percentage") or 0.0), 1)
    passed_det = internal_score >= threshold
    areas = [] if passed_det else _extract_plain_areas_needing_attention(det_res)

    # If deterministic check already passes (>=80), pass immediately even if Gemini normalization hiccuped.
    # If deterministic check fell short AND Gemini failed transiently, NEVER reject due to API failure:
    # mark PENDING_AI ("Eligibility check pending") so applicant can submit and Celery retries normalization!
    if passed_det:
        eval_status = "PASSED"
        passed = True
        can_submit = True
        message = "Your profile meets the main requirements for this position. You can now submit your application."
    elif gemini_failed_transient:
        eval_status = "PENDING_AI"
        passed = False
        can_submit = True
        message = PENDING_AI_MESSAGE
    else:
        eval_status = "NOT_ELIGIBLE"
        passed = False
        can_submit = False
        message = NOT_ELIGIBLE_NEUTRAL_MESSAGE

    personal = form_snapshot.get("personal_info") or form_snapshot.get("personal") or {}
    attempt_num = attempts_used + 1
    rechecks_remaining = max(0, max_total_attempts - attempt_num)

    per_criterion = {
        "skills": {
            "status": det_res.get("skills_status"),
            "score": det_res.get("skills_score"),
            "reason": det_res.get("skills_reason"),
            "matched": det_res.get("matched_skills") or [],
            "missing": det_res.get("missing_skills") or [],
        },
        "experience": {
            "status": det_res.get("experience_status"),
            "score": det_res.get("experience_score"),
            "reason": det_res.get("experience_reason"),
        },
        "education": {
            "status": det_res.get("education_status"),
            "score": det_res.get("education_score"),
            "reason": det_res.get("education_reason"),
        },
        "certifications": {
            "status": det_res.get("certifications_status"),
            "score": det_res.get("certifications_score"),
            "reason": det_res.get("certifications_reason"),
        },
        "completeness": {
            "score": det_res.get("completeness_score"),
        },
        "requirement_evaluations": det_res.get("requirement_evaluations") or [],
    }

    evaluation = EligibilityEvaluation(
        user_id=user_id,
        job_id=job.id,
        application_id=None,
        inputs_hash=inputs_hash,
        attempt_number=attempt_num,
        per_criterion_results=per_criterion,
        internal_score=internal_score,
        threshold_used=threshold,
        passed=passed,
        status=eval_status,
        form_snapshot=form_snapshot,
        followup_questions=followup_questions,
        followup_answers=followup_answers,
        areas_needing_attention=areas,
        candidate_name=str(personal.get("full_name") or "").strip()[:255],
        candidate_email=account_email or str(personal.get("contact_email") or "").strip()[:255],
    )
    db.add(evaluation)
    await db.commit()
    await db.refresh(evaluation)

    if eval_status == "PENDING_AI":
        try:
            from app.tasks import retry_pending_eligibility_task
            retry_pending_eligibility_task.apply_async(args=[evaluation.id], countdown=30)
        except Exception as celery_err:
            logger.debug("Could not enqueue Celery retry_pending_eligibility_task: %s", celery_err)

    return {
        "evaluation_id": evaluation.id,
        "inputs_hash": inputs_hash,
        "status": eval_status,
        "passed": passed,
        "can_submit": can_submit,
        "message": message,
        "areas_needing_attention": areas,
        "attempts_used": attempt_num,
        "max_rechecks": max_rechecks,
        "rechecks_remaining": rechecks_remaining,
        "can_recheck": (not can_submit) and (rechecks_remaining > 0),
        "checked_at": (evaluation.created_at or datetime.utcnow()).isoformat() + "Z",
    }


async def verify_server_submit_gate(
    db: AsyncSession,
    *,
    user_id: Optional[int],
    job: JobDescription,
    evaluation_id: Optional[int],
    provided_hash: Optional[str],
    form_snapshot: Optional[Dict[str, Any]],
    followup_answers: Optional[List[Dict[str, Any]]],
) -> EligibilityEvaluation:
    """
    Strictly enforce the eligibility gate on the SERVER during `POST /applications`.
    - Rejects direct API calls without a passing (or PENDING_AI) evaluation.
    - Recomputes `inputs_hash` from the submitted form + follow-up answers and verifies exact match.
    - Editing form/answers after the check invalidates the check and is rejected!
    """
    if not evaluation_id or not provided_hash:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Please complete the eligibility check before submitting your application.",
        )

    res = await db.execute(
        select(EligibilityEvaluation).where(EligibilityEvaluation.id == int(evaluation_id))
    )
    ev = res.scalar_one_or_none()
    if not ev:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Eligibility check record not found. Please run the eligibility check again.",
        )

    if ev.job_id != job.id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Eligibility check does not match this job position.",
        )

    if user_id is not None and ev.user_id is not None and int(ev.user_id) != int(user_id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Eligibility check belongs to a different account.",
        )

    if ev.status not in ("PASSED", "PENDING_AI"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=NOT_ELIGIBLE_NEUTRAL_MESSAGE,
        )

    if ev.inputs_hash != str(provided_hash).strip():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Your details changed after the eligibility check. Please re-run the eligibility check before submitting.",
        )

    # Recompute server-side hash from submitted snapshot + answers so client tampering is impossible
    if form_snapshot is not None:
        recomputed = compute_eligibility_inputs_hash(
            form_snapshot,
            followup_answers if followup_answers is not None else (ev.followup_answers or []),
            job,
            ev.threshold_used,
        )
        if recomputed != ev.inputs_hash:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Your form details or follow-up answers were modified after the eligibility check. Please check eligibility again.",
            )

    return ev


async def get_general_recommendations(
    db: AsyncSession,
    user_id: int,
    *,
    form_snapshot: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """
    Phase 5 General Application path:
    - Reuses/saves structured applicant profile
    - Evaluates ONLY Active jobs via deterministic rule engine
    - Recommends ONLY jobs where the applicant meets the eligibility threshold (default 80)
    - Orders by fit descending, generates 1-2 plain-language reasons via Gemini Task (b)
    - NEVER returns percentages, scores, or weights!
    """
    if form_snapshot:
        profile_data = await upsert_profile(db, user_id, form_snapshot)
    else:
        profile = await get_or_create_profile(db, user_id)
        profile_data = await serialize_profile(db, profile)

    saved_ids = set(str(x) for x in (profile_data.get("saved_job_ids") or []))

    # Strictly Active jobs only!
    jobs_res = await db.execute(select(JobDescription))
    all_jobs = jobs_res.scalars().all()
    active_jobs = [j for j in all_jobs if is_job_active(j)]

    matching_cfg = await system_config_service.get_matching_parameters(db)
    global_threshold = await get_global_eligibility_threshold(db)

    scored_passing: List[Tuple[float, JobDescription, Dict[str, Any]]] = []
    for job in active_jobs:
        job_threshold = float(
            job.eligibility_threshold
            if getattr(job, "eligibility_threshold", None) is not None
            else global_threshold
        )
        det = evaluate_structured_profile_deterministic(
            profile_data,
            job,
            matching_config=matching_cfg,
            threshold_override=job_threshold,
        )
        score = float(det.get("match_percentage") or 0.0)
        if score >= job_threshold:
            scored_passing.append((score, job, det))

    scored_passing.sort(key=lambda item: item[0], reverse=True)

    if not scored_passing:
        return {
            "recommendations": [],
            "total_count": 0,
            "empty_message": NO_RECOMMENDATIONS_MESSAGE,
            "notify_new_openings": bool(profile_data.get("notify_new_openings", False)),
        }

    # Build plain-language reasons via Gemini Task (b), PII-free, with deterministic fallback
    reasons_by_job_id: Dict[str, List[str]] = {}
    if gemini_service.is_gemini_enabled():
        match_input = structured_profile_to_match_input(profile_data)
        profile_summary = {
            "skills": match_input.get("skills_list") or [],
            "highest_education_label": match_input.get("highest_educational_attainment") or "",
            "education_entries": profile_data.get("education_entries") or [],
            "work_experience_entries": profile_data.get("work_experience_entries") or [],
            "years_experience": match_input.get("years_experience") or 0,
            "certifications": match_input.get("certifications_list") or [],
            "languages": [l.get("language", "") for l in (profile_data.get("languages") or []) if isinstance(l, dict)],
        }
        job_inputs = [
            {
                "job_id": j.job_id,
                "job_title": j.job_title,
                "department": j.department,
                "skills_requirements": j.skills_requirements or "",
                "experience_requirements": j.experience_requirements or "",
                "education_requirements": j.education_requirements or "",
                "certifications_requirements": j.certifications_requirements or "",
                "matched_skills": det.get("matched_skills") or [],
            }
            for _, j, det in scored_passing[:15]
        ]
        gem_res = await asyncio.to_thread(
            gemini_service.generate_job_recommendations_reasons,
            profile_summary,
            job_inputs,
        )
        if gem_res.ok and isinstance(gem_res.data, dict):
            for rec in gem_res.data.get("recommendations") or []:
                jid = str(rec.get("job_id") or "")
                rs = [r for r in (rec.get("reasons") or []) if r and "%" not in r]
                if jid and rs:
                    reasons_by_job_id[jid] = rs[:2]

    cards: List[Dict[str, Any]] = []
    for _, job, det in scored_passing:
        reasons = reasons_by_job_id.get(job.job_id) or []
        if not reasons:
            matched_sk = [str(s) for s in (det.get("matched_skills") or [])[:4]]
            if matched_sk:
                reasons.append(f"Your listed skills align well with this role, including {', '.join(matched_sk)}.")
            exp_st = str(det.get("experience_status") or "").lower()
            edu_st = str(det.get("education_status") or "").lower()
            if exp_st in ("meets requirement", "exceeds requirement"):
                reasons.append("Your work experience matches the background needed for this position.")
            elif edu_st in ("meets requirement", "exceeds requirement"):
                reasons.append("Your educational background aligns with the role requirements.")
            if not reasons:
                reasons.append("Your overall profile aligns with the main qualifications for this opening.")

        cards.append({
            "id": job.id,
            "job_id": job.job_id,
            "job_title": job.job_title,
            "department": job.department,
            "location": job.location,
            "job_type": job.job_type.value if hasattr(job.job_type, "value") else str(job.job_type),
            "salary_range": job.salary_range,
            "description": job.description,
            "skills_requirements": job.skills_requirements,
            "education_requirements": job.education_requirements,
            "experience_requirements": job.experience_requirements,
            "certifications_requirements": job.certifications_requirements,
            "required_documents": list(getattr(job, "required_documents", None) or []),
            "reasons": [_strip_percentages(r) for r in reasons[:2]],
            "saved": (str(job.job_id) in saved_ids) or (str(job.id) in saved_ids),
        })

    return {
        "recommendations": cards,
        "total_count": len(cards),
        "empty_message": None,
        "notify_new_openings": bool(profile_data.get("notify_new_openings", False)),
    }


async def list_not_eligible_attempts(db: AsyncSession, limit: int = 100) -> List[Dict[str, Any]]:
    """Admin-only audit list of not-eligible application attempts (never shown to HR candidate pool)."""
    res = await db.execute(
        select(EligibilityEvaluation)
        .where(EligibilityEvaluation.status == "NOT_ELIGIBLE")
        .order_by(EligibilityEvaluation.created_at.desc())
        .limit(max(1, min(500, limit)))
    )
    rows = res.scalars().all()
    out: List[Dict[str, Any]] = []
    for ev in rows:
        job_obj = ev.job
        out.append({
            "id": ev.id,
            "user_id": ev.user_id,
            "candidate_name": ev.candidate_name or "Applicant",
            "candidate_email": ev.candidate_email or "",
            "job_id": job_obj.job_id if job_obj else str(ev.job_id),
            "job_title": job_obj.job_title if job_obj else "Position",
            "attempt_number": ev.attempt_number,
            "internal_score": ev.internal_score,
            "threshold_used": ev.threshold_used,
            "per_criterion_results": ev.per_criterion_results or {},
            "areas_needing_attention": ev.areas_needing_attention or [],
            "created_at": ev.created_at.isoformat() if ev.created_at else None,
        })
    return out


# ---------------------------------------------------------------------------
# Applicant API Sanitization (NEVER leak numeric percentages/scores/weights)
# ---------------------------------------------------------------------------

_FORBIDDEN_APPLICANT_SCORE_FIELDS = (
    "match_score",
    "match_percentage",
    "skills_score",
    "experience_score",
    "education_score",
    "certifications_score",
    "completeness_score",
    "applied_weights",
    "weights_source",
    "nlp_baseline_score",
    "gemini_semantic_score",
    "minimum_match_score",
    "eligibility_threshold",
    "score_derivation",
    "score_breakdown",
    "score_explanation",
    "why_this_score",
    "internal_score",
)


def sanitize_application_for_applicant(app_dict: Dict[str, Any]) -> Dict[str, Any]:
    """
    Strip ALL match percentages, criterion scores, weights, and score formulas
    from any application payload returned to a CANDIDATE user.
    HR and Admin users keep full scores and breakdowns.
    """
    cleaned = dict(app_dict)
    for k in _FORBIDDEN_APPLICANT_SCORE_FIELDS:
        cleaned.pop(k, None)

    # Strip any score breakdown text from ai_summary or eligibility_snapshot
    if isinstance(cleaned.get("eligibility_snapshot"), dict):
        snap = dict(cleaned["eligibility_snapshot"])
        snap.pop("internal_score", None)
        snap.pop("threshold_used", None)
        snap.pop("match_percentage", None)
        if isinstance(snap.get("per_criterion_results"), dict):
            pcr = {}
            for ck, cv in snap["per_criterion_results"].items():
                if isinstance(cv, dict):
                    cv_clean = {kk: vv for kk, vv in cv.items() if "score" not in kk.lower() and "weight" not in kk.lower()}
                    pcr[ck] = cv_clean
                else:
                    pcr[ck] = cv
            snap["per_criterion_results"] = pcr
        cleaned["eligibility_snapshot"] = snap

    if isinstance(cleaned.get("ai_summary"), str):
        cleaned["ai_summary"] = _strip_percentages(cleaned["ai_summary"].split("How This Match Score Was Reached:")[0]).strip()

    for rk in ("skills_reason", "experience_reason", "education_reason", "certifications_reason"):
        if isinstance(cleaned.get(rk), str):
            cleaned[rk] = _strip_percentages(cleaned[rk])

    return cleaned
