"""
Phase 5 Job Management & Oversight Controller (`/jobs` and `/hr/jobs`):
- Job management mutations (create, edit, per-job matching priorities, publish, close, reopen, archive, delete, rescore)
  belong exclusively to the HR role (`403 Forbidden` for Admin, Candidate, and unauthenticated callers).
- Admin retains read-only oversight (`GET /jobs?include_inactive=true&include_archived=true`, `GET /jobs/{job_id}`, audit logs)
  and global System Configuration.
- Applicant/public read responses NEVER expose exact application counts, `max_applications`, `scoring_weights`,
  or `eligibility_threshold`; they receive `closing_at` and `closing_soon` only.
"""

from __future__ import annotations

import logging
from datetime import datetime
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Body, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.job_application import JobApplication
from app.models.job_description import JobDescription
from app.schemas.job_description_schema import (
    JobCreate,
    JobResponse,
    JobStatusUpdateRequest,
    JobUpdate,
)
from app.services import audit_service
from app.services.job_description_service import (
    _to_naive_utc,
    auto_close_job,
    create_job,
    delete_job,
    get_all_active_jobs,
    get_close_job_preview,
    get_job,
    rescore_job_applications,
    transition_job_lifecycle_status,
    update_job,
)
from app.services.status_management_service import is_withdrawn_status
from app.utils.auth import get_current_user, get_optional_current_user
from app.utils.cache import clear_cache_pattern, invalidate_application_dashboard_caches
from app.utils.database import get_db

logger = logging.getLogger(__name__)

router = APIRouter(tags=["Jobs & HR Job Management"])


def require_hr_for_job_management(current_user: Optional[dict]) -> dict:
    """Enforce Phase 5 rule: only HR users may create, edit, publish, close, reopen, archive, or delete jobs."""
    role = (current_user.get("role") or "").strip().upper() if current_user else ""
    if role != "HR":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Job management is restricted to HR users. Administrators have read-only oversight and global configuration access.",
        )
    return current_user


def is_staff_viewer(current_user: Optional[dict]) -> bool:
    if not current_user:
        return False
    return (current_user.get("role") or "").strip().upper() in ("HR", "ADMIN")


def describe_weights(weights: Optional[dict]) -> str:
    if not weights:
        return "reset to global default"
    labels = [
        ("skills_weight", "Skills"),
        ("experience_weight", "Experience"),
        ("education_weight", "Education"),
        ("certifications_weight", "Certifications"),
        ("completeness_weight", "Completeness"),
    ]
    return ", ".join(f"{label} {round(float(weights.get(k, 0)) * 100)}%" for k, label in labels)


async def invalidate_job_caches(job_id: Optional[str] = None) -> None:
    await clear_cache_pattern("active_jobs:*")
    await clear_cache_pattern("job_desc:active:")
    await clear_cache_pattern("job_matches:*")
    await clear_cache_pattern("system_performance*")
    await clear_cache_pattern("system_stats*")
    if job_id:
        await clear_cache_pattern(f"job_detail:*{job_id}*")
    else:
        await clear_cache_pattern("job_detail:")
    await invalidate_application_dashboard_caches()


def sanitize_job_dict_for_applicant(job_dict: Dict[str, Any]) -> Dict[str, Any]:
    """Strip exact counts, caps, weights, internal thresholds, and raw Google Form URLs from public job responses."""
    out = dict(job_dict)
    out["job_has_assessment"] = bool(job_dict.get("assessment_form_url"))
    out["applicant_count"] = None
    out["submitted_applications_count"] = None
    out["max_applications"] = None
    out["close_after_days"] = None
    out["scoring_weights"] = None
    out["final_score_weights"] = None
    out["eligibility_threshold"] = None
    out["closed_reason"] = None
    out["assessment_form_url"] = None
    out["assessment_form_id"] = None
    out["assessment_prefill_entry"] = None
    return out


async def _sweep_expired_or_full_jobs_if_needed(db: AsyncSession, jobs: List[JobDescription]) -> bool:
    """Lazy idempotent check so expired or full ACTIVE jobs close immediately before rendering."""
    now = datetime.utcnow()
    any_closed = False
    for j in jobs:
        st = (getattr(j, "status", None) or ("ACTIVE" if j.is_active else "ARCHIVED")).strip().upper()
        if st != "ACTIVE" or not j.is_active:
            continue
        eff_close = _to_naive_utc(getattr(j, "closing_at", None))
        if eff_close is not None and now >= eff_close:
            await auto_close_job(db, j.job_id, reason="deadline_reached")
            any_closed = True
            continue
        cap = getattr(j, "max_applications", None)
        curr = int(getattr(j, "submitted_applications_count", 0) or 0)
        if cap is not None and int(cap) > 0 and curr >= int(cap):
            await auto_close_job(db, j.job_id, reason="cap_reached")
            any_closed = True
    return any_closed


async def list_jobs_handler(
    *,
    skip: int = 0,
    limit: int = 100,
    include_inactive: bool = False,
    include_archived: bool = False,
    db: AsyncSession,
    current_user: Optional[dict],
) -> List[Dict[str, Any]]:
    staff = is_staff_viewer(current_user)
    eff_inactive = include_inactive if staff else False
    eff_archived = include_archived if staff else False

    jobs = await get_all_active_jobs(
        db,
        skip=skip,
        limit=limit,
        include_inactive=eff_inactive,
        include_archived=eff_archived,
    )
    if jobs and await _sweep_expired_or_full_jobs_if_needed(db, list(jobs)):
        jobs = await get_all_active_jobs(
            db,
            skip=skip,
            limit=limit,
            include_inactive=eff_inactive,
            include_archived=eff_archived,
        )

    counts_map: Dict[int, int] = {}
    if staff and jobs:
        job_ids = [j.id for j in jobs]
        apps_res = await db.execute(
            select(JobApplication.job_id, JobApplication.status).where(JobApplication.job_id.in_(job_ids))
        )
        for jpk, st in apps_res.fetchall():
            if not is_withdrawn_status(st):
                counts_map[int(jpk)] = counts_map.get(int(jpk), 0) + 1

    cooldowns_map: Dict[int, Dict[str, Any]] = {}
    if not staff and current_user and (current_user.get("role") or "").strip().upper() == "CANDIDATE":
        try:
            from app.services import job_application_service
            cooldowns_map = await job_application_service.get_candidate_not_selected_cooldowns(
                db,
                user_id=current_user.get("id"),
                candidate_email=(current_user.get("sub") or current_user.get("email") or "").strip() or None,
            )
        except Exception as cd_err:
            logger.debug("Could not compute candidate reapplication cooldowns for job list: %s", cd_err)

    payloads: List[Dict[str, Any]] = []
    for j in jobs:
        if staff:
            non_wd = counts_map.get(j.id, 0)
            setattr(j, "applicant_count", non_wd)
            setattr(j, "submitted_applications_count", non_wd)
            payloads.append(JobResponse.model_validate(j).model_dump(mode="json"))
        else:
            raw_dict = JobResponse.model_validate(j).model_dump(mode="json")
            sanitized = sanitize_job_dict_for_applicant(raw_dict)
            if j.id in cooldowns_map:
                sanitized["reapplication_cooldown"] = cooldowns_map[j.id]
            payloads.append(sanitized)
    return payloads


async def get_single_job_handler(
    *,
    job_id: str,
    db: AsyncSession,
    current_user: Optional[dict],
) -> Dict[str, Any]:
    db_job = await get_job(db, job_id=job_id)
    if not db_job:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Job {job_id} not found")

    if await _sweep_expired_or_full_jobs_if_needed(db, [db_job]):
        db_job = await get_job(db, job_id=job_id)

    staff = is_staff_viewer(current_user)
    if staff:
        apps_res = await db.execute(
            select(JobApplication.status).where(JobApplication.job_id == db_job.id)
        )
        non_wd = sum(1 for (st,) in apps_res.fetchall() if not is_withdrawn_status(st))
        setattr(db_job, "applicant_count", non_wd)
        setattr(db_job, "submitted_applications_count", non_wd)
        return JobResponse.model_validate(db_job).model_dump(mode="json")

    raw_dict = JobResponse.model_validate(db_job).model_dump(mode="json")
    sanitized = sanitize_job_dict_for_applicant(raw_dict)
    if current_user and (current_user.get("role") or "").strip().upper() == "CANDIDATE":
        try:
            from app.services import job_application_service
            cd = await job_application_service.get_not_selected_cooldown_status(
                db,
                db_job.id,
                user_id=current_user.get("id"),
                candidate_email=(current_user.get("sub") or current_user.get("email") or "").strip() or None,
                job_title=db_job.job_title,
            )
            if cd:
                sanitized["reapplication_cooldown"] = cd
        except Exception as cd_err:
            logger.debug("Could not compute candidate reapplication cooldown for job detail: %s", cd_err)
    return sanitized


async def create_job_handler(
    *,
    job: JobCreate,
    db: AsyncSession,
    current_user: Optional[dict],
):
    actor = require_hr_for_job_management(current_user)
    existing_job = await get_job(db, job_id=job.job_id)
    if existing_job:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Job ID '{job.job_id}' already exists.",
        )
    result = await create_job(db=db, job=job)
    await invalidate_job_caches(result.job_id if result else job.job_id)

    actor_email = actor.get("sub") or actor.get("email") or "HR"
    await audit_service.record_activity(
        db=db,
        user_id=actor.get("id"),
        action="CREATE_JOB",
        target=f"Job: {result.job_title}",
        details=f"HR ({actor_email}) created job position: {result.job_title} ({result.job_id})",
    )
    return result


async def update_job_handler(
    *,
    job_id: str,
    job_data: JobUpdate,
    rescore_existing: bool = False,
    db: AsyncSession,
    current_user: Optional[dict],
):
    actor = require_hr_for_job_management(current_user)
    weights_changed = "scoring_weights" in job_data.model_fields_set

    existing_job = await get_job(db, job_id=job_id)
    old_weights = dict(existing_job.scoring_weights) if (existing_job and existing_job.scoring_weights) else None

    try:
        db_job = await update_job(
            db=db,
            job_id=job_id,
            job_data=job_data,
            rescore_on_weight_change=rescore_existing,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    if not db_job:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Job {job_id} not found")

    await invalidate_job_caches(job_id)
    actor_email = actor.get("sub") or actor.get("email") or "HR"
    if weights_changed:
        await audit_service.record_activity(
            db=db,
            user_id=actor.get("id"),
            action="UPDATE_JOB_WEIGHTS",
            target=f"Job: {db_job.job_title}",
            details=(
                f"HR ({actor_email}) updated scoring weights for {db_job.job_id} "
                f"from ({describe_weights(old_weights)}) to ({describe_weights(db_job.scoring_weights)})"
            ),
        )
    else:
        await audit_service.record_activity(
            db=db,
            user_id=actor.get("id"),
            action="UPDATE_JOB",
            target=f"Job: {db_job.job_title}",
            details=f"HR ({actor_email}) updated job details for {db_job.job_id}",
        )

    try:
        from app.services import phase7_evaluation_service
        await phase7_evaluation_service.recalculate_job_final_snapshots(db, db_job.id)
    except Exception:
        pass
    return db_job


async def recalculate_job_scores_handler(
    *,
    job_id: str,
    db: AsyncSession,
    current_user: Optional[dict],
):
    actor = require_hr_for_job_management(current_user)
    db_job = await get_job(db, job_id=job_id)
    if not db_job:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Job {job_id} not found")

    actor_email = actor.get("sub") or actor.get("email") or "HR"
    await audit_service.record_activity(
        db=db,
        user_id=actor.get("id"),
        action="RECALCULATE_JOB_SCORES",
        target=f"Job: {db_job.job_title}",
        details=f"HR ({actor_email}) triggered match score recalculation for job {db_job.job_id}",
    )

    try:
        from app.tasks import recalculate_job_applications_task
        task = recalculate_job_applications_task.delay(job_id)
        return {
            "status": "processing",
            "task_id": task.id,
            "job_id": job_id,
            "message": f"Match score recalculation queued for {db_job.job_title}.",
        }
    except Exception as celery_err:
        logger.warning(f"Celery dispatch failed for job {job_id} ({celery_err}). Executing synchronously.")
        updated = await rescore_job_applications(db, db_job)
        await invalidate_job_caches(job_id)
        return {
            "status": "completed",
            "task_id": None,
            "job_id": job_id,
            "updated_applications": updated,
            "message": f"Updated match scores for {updated} application(s).",
        }


async def transition_job_status_handler(
    *,
    job_id: str,
    payload: JobStatusUpdateRequest,
    db: AsyncSession,
    current_user: Optional[dict],
):
    actor = require_hr_for_job_management(current_user)
    fields_set = payload.model_fields_set
    closing_at_ovr = payload.closing_at if "closing_at" in fields_set else "_UNSET"
    close_days_ovr = payload.close_after_days if "close_after_days" in fields_set else "_UNSET"
    max_apps_ovr = payload.max_applications if "max_applications" in fields_set else "_UNSET"

    try:
        result = await transition_job_lifecycle_status(
            db=db,
            job_id=job_id,
            target_status=payload.status,
            actor_id=actor.get("id"),
            actor_email=actor.get("sub") or actor.get("email") or "HR",
            closing_at_override=closing_at_ovr,
            close_after_days_override=close_days_ovr,
            max_applications_override=max_apps_ovr,
            close_non_shortlisted_action=payload.close_non_shortlisted_action,
            close_reason="manual",
        )
    except LookupError as e:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(e))
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))

    await invalidate_job_caches(job_id)
    job_resp = JobResponse.model_validate(result["job"]).model_dump(mode="json")
    return {
        "job": job_resp,
        "old_status": result["old_status"],
        "new_status": result["new_status"],
        "closed_reason": result.get("closed_reason"),
        "auto_not_selected_count": result["auto_not_selected_count"],
        "changed": result["changed"],
    }


async def delete_job_handler(
    *,
    job_id: str,
    db: AsyncSession,
    current_user: Optional[dict],
):
    actor = require_hr_for_job_management(current_user)
    db_job = await delete_job(db=db, job_id=job_id)
    if not db_job:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Job {job_id} not found")

    await invalidate_job_caches(job_id)
    actor_email = actor.get("sub") or actor.get("email") or "HR"
    await audit_service.record_activity(
        db=db,
        user_id=actor.get("id"),
        action="DELETE_JOB",
        target=f"Job: {db_job.job_title}",
        details=f"HR ({actor_email}) deleted job position: {db_job.job_title}",
    )
    return db_job


# ─── Routes (`/jobs` and `/hr/jobs`) ─────────────────────────────────────────


@router.get("")
@router.get("/")
async def list_jobs(
    skip: int = 0,
    limit: int = 100,
    include_inactive: bool = False,
    include_archived: bool = False,
    db: AsyncSession = Depends(get_db),
    current_user: Optional[dict] = Depends(get_optional_current_user),
):
    return await list_jobs_handler(
        skip=skip,
        limit=limit,
        include_inactive=include_inactive,
        include_archived=include_archived,
        db=db,
        current_user=current_user,
    )


@router.post("", response_model=JobResponse, status_code=status.HTTP_201_CREATED)
@router.post("/", response_model=JobResponse, status_code=status.HTTP_201_CREATED)
async def create_job_route(
    job: JobCreate,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    return await create_job_handler(job=job, db=db, current_user=current_user)


@router.get("/{job_id}/close-preview")
async def close_preview_route(
    job_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    if not is_staff_viewer(current_user):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Staff access required.")
    preview = await get_close_job_preview(db, job_id)
    if not preview:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Job {job_id} not found")
    return preview


@router.post("/{job_id}/recalculate-scores")
async def recalculate_scores_route(
    job_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    return await recalculate_job_scores_handler(job_id=job_id, db=db, current_user=current_user)


@router.patch("/{job_id}/status")
async def update_status_route(
    job_id: str,
    payload: JobStatusUpdateRequest,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    return await transition_job_status_handler(
        job_id=job_id, payload=payload, db=db, current_user=current_user
    )


@router.post("/{job_id}/publish")
async def publish_route(
    job_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    return await transition_job_status_handler(
        job_id=job_id,
        payload=JobStatusUpdateRequest(status="ACTIVE"),
        db=db,
        current_user=current_user,
    )


@router.post("/{job_id}/close")
async def close_route(
    job_id: str,
    body: Optional[Dict[str, Any]] = Body(default=None),
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    action = (body or {}).get("close_non_shortlisted_action") if isinstance(body, dict) else None
    return await transition_job_status_handler(
        job_id=job_id,
        payload=JobStatusUpdateRequest(status="CLOSED", close_non_shortlisted_action=action),
        db=db,
        current_user=current_user,
    )


@router.post("/{job_id}/reopen")
async def reopen_route(
    job_id: str,
    body: Optional[Dict[str, Any]] = Body(default=None),
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    require_hr_for_job_management(current_user)
    existing = await get_job(db, job_id)
    if not existing:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Job {job_id} not found")
    current_st = (getattr(existing, "status", None) or ("ACTIVE" if existing.is_active else "ARCHIVED")).upper()
    if current_st != "CLOSED":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Only Closed job openings can be reopened. Archived jobs cannot be reopened.",
        )

    kw: Dict[str, Any] = {"status": "ACTIVE"}
    if isinstance(body, dict):
        for k in ("closing_at", "close_after_days", "max_applications"):
            if k in body:
                kw[k] = body[k]
    return await transition_job_status_handler(
        job_id=job_id,
        payload=JobStatusUpdateRequest(**kw),
        db=db,
        current_user=current_user,
    )


@router.post("/{job_id}/archive")
async def archive_route(
    job_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    return await transition_job_status_handler(
        job_id=job_id,
        payload=JobStatusUpdateRequest(status="ARCHIVED"),
        db=db,
        current_user=current_user,
    )


@router.get("/{job_id}")
async def get_job_route(
    job_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: Optional[dict] = Depends(get_optional_current_user),
):
    return await get_single_job_handler(job_id=job_id, db=db, current_user=current_user)


@router.patch("/{job_id}", response_model=JobResponse)
@router.put("/{job_id}", response_model=JobResponse)
async def update_job_route(
    job_id: str,
    job_data: JobUpdate,
    rescore_existing: bool = False,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    return await update_job_handler(
        job_id=job_id,
        job_data=job_data,
        rescore_existing=rescore_existing,
        db=db,
        current_user=current_user,
    )


@router.delete("/{job_id}", response_model=JobResponse)
async def delete_job_route(
    job_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    return await delete_job_handler(job_id=job_id, db=db, current_user=current_user)
