import logging
import math
import sys
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

from fastapi import HTTPException, status
from sqlalchemy import or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.job_description import JobDescription
from app.repositories.job_description_repository import JobDescriptionRepository
from app.schemas.job_description_schema import JobCreate, JobUpdate
from app.services.notification_service import create_notification
from app.utils.cache import clear_cache_pattern, delete_cache

logger = logging.getLogger(__name__)

VALID_JOB_STATUSES = {"DRAFT", "ACTIVE", "CLOSED", "ARCHIVED"}
ALLOWED_JOB_TRANSITIONS = {
    "DRAFT": {"ACTIVE", "ARCHIVED"},
    "ACTIVE": {"CLOSED", "ARCHIVED"},
    "CLOSED": {"ACTIVE", "ARCHIVED"},
    "ARCHIVED": set(),  # Terminal: archived jobs cannot be reopened
}
NON_SHORTLISTED_CLOSE_ELIGIBLE = {"Submitted", "Under Review"}

DRAFT_PRESERVED_CLOSED_MESSAGE = (
    "This position is closed and is no longer accepting applications. "
    "Your saved profile and draft details have been kept so you can apply to other open positions."
)


def _to_naive_utc(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    if dt.tzinfo is not None:
        return dt.astimezone(timezone.utc).replace(tzinfo=None)
    return dt


async def _evict_job_caches(job_pk: Optional[int], job_code: Optional[str]) -> None:
    if job_pk is not None:
        await delete_cache(f"job_desc:id:{job_pk}")
    if job_code:
        await delete_cache(f"job_desc:code:{job_code}")
        await clear_cache_pattern(f"job_detail:*{job_code}*")
    await clear_cache_pattern("job_desc:active:")
    await clear_cache_pattern("active_jobs:*")
    await clear_cache_pattern("job_matches:*")


async def sync_job_submitted_count(db: AsyncSession, job_pk: int) -> int:
    """
    Count submitted applications for `job_pk` (excluding withdrawn applications)
    and synchronize `job_descriptions.submitted_applications_count`.
    """
    from app.models.job_application import JobApplication
    from app.services.status_management_service import is_withdrawn_status

    res = await db.execute(
        select(JobApplication.status).where(JobApplication.job_id == job_pk)
    )
    statuses = res.scalars().all()
    count = sum(1 for st in statuses if not is_withdrawn_status(st))

    await db.execute(
        update(JobDescription)
        .where(JobDescription.id == job_pk)
        .values(submitted_applications_count=count)
    )
    await db.commit()
    return count


async def get_default_job_weights(db: AsyncSession) -> dict:
    """
    Weights every new job starts with: the global default from System Settings,
    which itself defaults to the thesis distribution (40/30/15/10/5).
    """
    from app.services.job_matching_service import THESIS_DEFAULT_WEIGHTS, normalize_scoring_weights

    try:
        from app.services.system_config_service import get_matching_parameters
        config = await get_matching_parameters(db)
        weights = normalize_scoring_weights(config.get("weights"))
        if weights:
            total = sum(weights.values())
            return {k: round(v / total, 4) for k, v in weights.items()}
    except Exception as e:
        logger.warning(f"Could not load global default weights, using thesis defaults: {e}")
    return dict(THESIS_DEFAULT_WEIGHTS)


def apply_match_result_to_application(app, scores: dict) -> None:
    """Copy a calculate_match_score() result onto a JobApplication row."""
    app.match_score = scores.get("match_percentage")
    app.skills_score = scores.get("skills_score")
    app.experience_score = scores.get("experience_score")
    app.education_score = scores.get("education_score")
    app.certifications_score = scores.get("certifications_score")
    if scores.get("completeness_score") is not None:
        app.completeness_score = scores.get("completeness_score")
    if scores.get("applied_weights") is not None:
        app.applied_weights = scores.get("applied_weights")

    app.skills_reason = scores.get("skills_reason")
    app.experience_reason = scores.get("experience_reason")
    app.education_reason = scores.get("education_reason")
    app.certifications_reason = scores.get("certifications_reason")

    app.matched_skills = scores.get("matched_skills")
    app.missing_skills = scores.get("missing_skills")
    app.requirement_evaluations = scores.get("requirement_evaluations", [])
    app.relevant_experience = scores.get("relevant_experience")
    app.experience_gaps = scores.get("experience_gaps")
    app.required_degree = scores.get("required_degree")
    app.candidate_degree = scores.get("candidate_degree")
    app.required_certifications = scores.get("required_certifications")
    app.candidate_certifications = scores.get("candidate_certifications")
    app.recommendations = scores.get("recommendations")
    app.ai_summary = scores.get("ai_summary")
    app.strengths = scores.get("strengths")
    app.weaknesses = scores.get("weaknesses")
    app.ai_powered = bool(scores.get("ai_powered", False))


async def rescore_job_applications(db: AsyncSession, db_job, progress_cb=None) -> int:
    """Re-score every application of a job with its current requirements and weights.
    Never modifies application status or shortlist rosters.
    """
    from app.services.job_matching_service import calculate_match_score
    from app.services.job_application_service import _resume_data_from_application
    from app.services.system_config_service import get_matching_parameters

    config = await get_matching_parameters(db)
    applications = await JobDescriptionRepository.get_applications_for_job(db, db_job.id)
    total = len(applications)
    for idx, app in enumerate(applications, start=1):
        resume_data = _resume_data_from_application(app)
        scores = calculate_match_score(resume_data, db_job, matching_config=config)
        apply_match_result_to_application(app, scores)
        if progress_cb:
            progress_cb(idx, total)

    await JobDescriptionRepository.bulk_update_applications(db, applications)
    return total


async def notify_subscribers_of_new_opening(db: AsyncSession, db_job) -> int:
    """Send in-app notifications to applicants who opted into 'notify me of new openings'."""
    try:
        from app.models.applicant_profile import ApplicantProfile
        from app.models.user import User

        res = await db.execute(
            select(User.email)
            .join(ApplicantProfile, ApplicantProfile.user_id == User.id)
            .where(ApplicantProfile.notify_new_openings.is_(True))
        )
        emails = [str(e).strip() for (e,) in res.fetchall() if str(e or "").strip()]
        sent = 0
        dept = getattr(db_job, "department", "") or ""
        dept_suffix = f" ({dept})" if dept else ""
        for email in emails:
            await create_notification(
                db=db,
                title="New Position Open",
                message=f"A new position '{db_job.job_title}'{dept_suffix} is now open for applications.",
                type="new_job_opening",
                target_role="CANDIDATE",
                target_email=email,
                sender_role="HR",
            )
            sent += 1
        return sent
    except Exception as exc:
        logger.warning("Failed to notify opening subscribers for job %s: %s", getattr(db_job, "job_id", None), exc)
        return 0


async def create_job(db: AsyncSession, job: JobCreate):
    """Create a new job (with optional auto-close duration / cap) and trigger notification."""
    now = datetime.utcnow()
    job_data = job.model_dump()
    raw_status = (job_data.get("status") or ("ACTIVE" if job_data.get("is_active", True) else "DRAFT")).strip().upper()
    if raw_status not in VALID_JOB_STATUSES:
        raw_status = "ACTIVE"
    job_data["status"] = raw_status
    job_data["is_active"] = raw_status == "ACTIVE"

    closing_at = _to_naive_utc(job_data.get("closing_at"))
    close_after_days = job_data.get("close_after_days")
    if raw_status == "ACTIVE":
        job_data["posted_at"] = now
        if closing_at is None and close_after_days and int(close_after_days) > 0:
            closing_at = now + timedelta(days=int(close_after_days))
    job_data["closing_at"] = closing_at
    job_data["submitted_applications_count"] = 0
    job_data["close_non_shortlisted_action"] = (
        job_data.get("close_non_shortlisted_action") or "not_selected"
    )

    if not job_data.get("scoring_weights"):
        job_data["scoring_weights"] = await get_default_job_weights(db)
    db_job = await JobDescriptionRepository.create(db, job_data)

    await create_notification(
        db=db,
        title="New Job Created",
        message=f"A new position '{db_job.job_title}' has been posted ({raw_status}).",
        type="job_creation",
        target_role="HR",
        sender_role="HR",
    )

    if raw_status == "ACTIVE":
        await notify_subscribers_of_new_opening(db, db_job)

    return db_job


async def get_job(db: AsyncSession, job_id: str):
    """Get a job by job_id (or numeric PK fallback)."""
    job = await JobDescriptionRepository.get_by_job_id(db, job_id)
    if not job and str(job_id).isdigit():
        job = await JobDescriptionRepository.get_by_id(db, int(job_id))
    return job


async def get_all_active_jobs(
    db: AsyncSession,
    skip: int = 0,
    limit: int = 100,
    include_inactive: bool = False,
    include_archived: bool = False,
):
    """Get jobs filtered by lifecycle status with pagination."""
    return await JobDescriptionRepository.get_all_active(
        db,
        skip=skip,
        limit=limit,
        include_inactive=include_inactive,
        include_archived=include_archived,
    )


async def update_job(db: AsyncSession, job_id: str, job_data: JobUpdate, rescore_on_weight_change: bool = False):
    """
    Update job details, per-job scoring weights, eligibility threshold, and auto-close settings.
    Resets pre-close warning timestamps if HR extends the deadline (> 3 days out) or raises the cap (< 80% used).
    """
    db_job = await JobDescriptionRepository.get_by_job_id(db, job_id)
    if not db_job:
        return None

    now = datetime.utcnow()
    update_data = job_data.model_dump(exclude_unset=True)
    weights_in_payload = "scoring_weights" in job_data.model_fields_set

    # Keep lifecycle visibility (`is_active`) strictly governed by `status` transition endpoints
    # so routine edits in Edit Job modal never desync `is_active` or silently hide an active job.
    update_data.pop("is_active", None)
    current_status = (
        getattr(db_job, "status", None)
        or ("ACTIVE" if getattr(db_job, "is_active", True) else "CLOSED")
    ).strip().upper()

    if "closing_at" in update_data and update_data["closing_at"] is not None:
        new_close = _to_naive_utc(update_data["closing_at"])
        if current_status == "ACTIVE" and new_close <= now:
            raise ValueError(
                "Closing date and time must be in the future for an active position. "
                "Please choose a future closing date or select 'No deadline'."
            )
        update_data["closing_at"] = new_close
        if (new_close - now).total_seconds() > 3 * 86400:
            update_data["deadline_warning_sent_at"] = None
    elif "close_after_days" in update_data and update_data["close_after_days"]:
        days_int = int(update_data["close_after_days"])
        if current_status == "ACTIVE":
            base_posted = _to_naive_utc(getattr(db_job, "posted_at", None)) or now
            computed_close = base_posted + timedelta(days=days_int)
            if computed_close <= now:
                computed_close = now + timedelta(days=days_int)
            update_data["closing_at"] = computed_close
            if (computed_close - now).total_seconds() > 3 * 86400:
                update_data["deadline_warning_sent_at"] = None
    elif "closing_at" in update_data and update_data["closing_at"] is None:
        update_data["closing_at"] = None
        update_data["deadline_warning_sent_at"] = None

    if "max_applications" in update_data:
        new_cap = update_data["max_applications"]
        curr_count = int(getattr(db_job, "submitted_applications_count", 0) or 0)
        if new_cap is None or curr_count < math.ceil(0.8 * int(new_cap)):
            update_data["cap_warning_sent_at"] = None

    if "close_non_shortlisted_action" in update_data and update_data["close_non_shortlisted_action"] is None:
        del update_data["close_non_shortlisted_action"]

    db_job = await JobDescriptionRepository.update(db, db_job, update_data)

    if not weights_in_payload or rescore_on_weight_change:
        try:
            count = await rescore_job_applications(db, db_job)
            logger.info(f"Re-scored {count} application(s) for job {db_job.job_id}.")
        except Exception as match_sync_err:
            logger.warning(f"Failed to sync application scores for job {job_id}: {match_sync_err}")

    await create_notification(
        db=db,
        title="Job Description Modified",
        message=f"The job details for '{db_job.job_title}' have been updated.",
        type="job_update",
        target_role="HR",
        sender_role="HR",
    )

    return db_job


async def get_non_shortlisted_applications_for_job(
    db: AsyncSession,
    job_pk: int,
    extra_shortlisted_ids: Optional[List[int]] = None,
) -> Dict[str, Any]:
    """
    Identify applications for a job that are NOT shortlisted:
    status in {Submitted, Under Review} AND not on any ShortlistRoster for this job.
    Protected statuses (Shortlisted, Interview Scheduled, Interviewed, On Hold, Passed, Withdrawn)
    are never included.
    """
    from app.models.job_application import JobApplication
    from app.models.shortlist_roster import ShortlistRoster, ShortlistRosterItem
    from app.services.status_management_service import normalize_status

    apps_res = await db.execute(
        select(JobApplication).where(JobApplication.job_id == job_pk)
    )
    all_apps = list(apps_res.scalars().all())

    roster_res = await db.execute(
        select(ShortlistRosterItem.application_id)
        .join(ShortlistRoster, ShortlistRosterItem.roster_id == ShortlistRoster.id)
        .where(ShortlistRoster.job_id == job_pk)
    )
    roster_app_ids = {row[0] for row in roster_res.fetchall()}
    if extra_shortlisted_ids:
        roster_app_ids.update(int(x) for x in extra_shortlisted_ids)

    affected: List[JobApplication] = []
    protected_count = 0

    for app in all_apps:
        norm = normalize_status(app.status)
        if norm in NON_SHORTLISTED_CLOSE_ELIGIBLE and app.id not in roster_app_ids:
            affected.append(app)
        elif norm in ("Shortlisted", "Interview Scheduled", "Interviewed", "On Hold"):
            protected_count += 1

    return {
        "affected": affected,
        "protected_count": protected_count,
        "total_applications": len(all_apps),
    }


async def get_close_job_preview(db: AsyncSession, job_id: str) -> Optional[Dict[str, Any]]:
    """Return how many non-shortlisted applicants will become Not Selected when closing this job."""
    db_job = await get_job(db, job_id)
    if not db_job:
        return None

    from app.services.message_template_service import render_not_selected_preview

    breakdown = await get_non_shortlisted_applications_for_job(db, db_job.id)
    affected = breakdown["affected"]
    preview = await render_not_selected_preview(
        db=db,
        job_title=db_job.job_title,
        reason="Position closed",
    )

    return {
        "job_id": db_job.job_id,
        "job_pk": db_job.id,
        "job_title": db_job.job_title,
        "current_status": getattr(db_job, "status", None) or ("ACTIVE" if db_job.is_active else "ARCHIVED"),
        "close_non_shortlisted_action": getattr(db_job, "close_non_shortlisted_action", None) or "not_selected",
        "affected_count": len(affected),
        "protected_count": breakdown["protected_count"],
        "affected_applications": [
            {
                "id": a.id,
                "candidate_name": a.candidate_name,
                "candidate_email": a.candidate_email,
                "status": a.status,
            }
            for a in affected
        ],
        "message_preview": preview,
    }


async def _should_mark_non_shortlisted_not_selected(
    db: AsyncSession,
    db_job: JobDescription,
    explicit_action: Optional[str] = None,
) -> bool:
    """
    Determine whether closing `db_job` should set non-shortlisted applications to Not Selected ('Position closed').
    Respects explicit close action, per-job `close_non_shortlisted_action`, and any ShortlistRoster set to 'decide_later'.
    """
    if explicit_action is not None and str(explicit_action).strip():
        return str(explicit_action).strip().lower() != "keep"

    job_policy = (getattr(db_job, "close_non_shortlisted_action", None) or "not_selected").strip().lower()
    if job_policy == "keep":
        return False

    try:
        from app.models.shortlist_roster import ShortlistRoster
        r_res = await db.execute(
            select(ShortlistRoster.non_shortlisted_action).where(ShortlistRoster.job_id == db_job.id)
        )
        roster_policies = [str(p or "").strip().lower() for (p,) in r_res.fetchall()]
        if any(p == "decide_later" for p in roster_policies):
            return False
    except Exception:
        pass

    return True


async def transition_job_lifecycle_status(
    db: AsyncSession,
    job_id: str,
    target_status: str,
    actor_id: Optional[int] = None,
    actor_email: str = "HR",
    closing_at_override: Any = "_UNSET",
    close_after_days_override: Any = "_UNSET",
    max_applications_override: Any = "_UNSET",
    close_non_shortlisted_action: Optional[str] = None,
    close_reason: str = "manual",
) -> Dict[str, Any]:
    """
    Transition a job opening across lifecycle statuses: DRAFT -> ACTIVE -> CLOSED -> ARCHIVED.
    - Reopen is allowed ONLY from CLOSED -> ACTIVE (never from ARCHIVED).
    - Reopening validates that any closing deadline or application cap has been extended/raised if previously reached.
    - Closing respects HR's non-shortlisted choice ('not_selected' -> 'Position closed' vs 'keep')
      and NEVER touches Shortlisted / Interview Scheduled / Interviewed / On Hold / Passed applications.
    - Every transition is recorded in AuditLog with actor, timestamp, and reason.
    """
    from app.services.audit_service import record_activity
    from app.services.status_management_service import apply_application_status_change

    # Bypass cache so lifecycle checks always inspect fresh DB state
    res_q = await db.execute(select(JobDescription).where(JobDescription.job_id == str(job_id)))
    db_job = res_q.scalars().first()
    if not db_job and str(job_id).isdigit():
        res_pk = await db.execute(select(JobDescription).where(JobDescription.id == int(job_id)))
        db_job = res_pk.scalars().first()
    if not db_job:
        raise LookupError(f"Job {job_id} not found")

    old_status = (getattr(db_job, "status", None) or ("ACTIVE" if db_job.is_active else "ARCHIVED")).strip().upper()
    new_status = (target_status or "").strip().upper()
    if new_status not in VALID_JOB_STATUSES:
        raise ValueError(f"Invalid job status '{target_status}'. Allowed values: DRAFT, ACTIVE, CLOSED, ARCHIVED.")

    if old_status == new_status:
        return {
            "job": db_job,
            "old_status": old_status,
            "new_status": new_status,
            "auto_not_selected_count": 0,
            "changed": False,
        }

    if old_status == "ARCHIVED":
        raise ValueError("Archived job openings cannot be reopened or changed.")

    if new_status not in ALLOWED_JOB_TRANSITIONS.get(old_status, set()):
        raise ValueError(
            f"Cannot transition job opening from '{old_status}' to '{new_status}'."
        )

    now = datetime.utcnow()

    # Apply optional deadline / cap updates supplied during publish / reopen / close
    if closing_at_override != "_UNSET":
        db_job.closing_at = _to_naive_utc(closing_at_override)
    if close_after_days_override != "_UNSET":
        db_job.close_after_days = close_after_days_override
    if max_applications_override != "_UNSET":
        db_job.max_applications = max_applications_override
    if close_non_shortlisted_action in ("not_selected", "keep"):
        db_job.close_non_shortlisted_action = close_non_shortlisted_action

    if new_status == "ACTIVE":
        curr_submitted = await sync_job_submitted_count(db, db_job.id)
        await db.refresh(db_job)
        if closing_at_override != "_UNSET":
            db_job.closing_at = _to_naive_utc(closing_at_override)
        if close_after_days_override != "_UNSET":
            db_job.close_after_days = close_after_days_override
        if max_applications_override != "_UNSET":
            db_job.max_applications = max_applications_override

        # Compute closing_at from close_after_days when publishing from DRAFT (or when close_after_days override given)
        if (
            (old_status == "DRAFT" or close_after_days_override != "_UNSET")
            and db_job.closing_at is None
            and db_job.close_after_days
            and int(db_job.close_after_days) > 0
        ):
            db_job.closing_at = now + timedelta(days=int(db_job.close_after_days))

        eff_close = _to_naive_utc(db_job.closing_at)
        if old_status == "CLOSED" and eff_close is not None and eff_close <= now:
            raise ValueError(
                "Cannot reopen position while its closing deadline is in the past. Extend or clear the closing deadline first."
            )
        if (
            old_status == "CLOSED"
            and db_job.max_applications is not None
            and int(db_job.max_applications) > 0
            and curr_submitted >= int(db_job.max_applications)
        ):
            raise ValueError(
                "Cannot reopen position while its application cap is already reached. Raise or clear the application cap first."
            )

        db_job.posted_at = now
        db_job.closed_at = None
        db_job.closed_reason = None
        db_job.close_notified_at = None
        if eff_close is None or (eff_close - now).total_seconds() > 3 * 86400:
            db_job.deadline_warning_sent_at = None
        if db_job.max_applications is None or curr_submitted < math.ceil(0.8 * int(db_job.max_applications)):
            db_job.cap_warning_sent_at = None

    closed_at = now if new_status == "CLOSED" else None
    archived_at = now if new_status == "ARCHIVED" else None
    if new_status == "CLOSED":
        db_job.closed_reason = close_reason or "manual"
    await db.commit()

    db_job = await JobDescriptionRepository.set_lifecycle_status(
        db=db,
        job=db_job,
        lifecycle_status=new_status,
        closed_at=closed_at,
        archived_at=archived_at,
    )

    auto_not_selected_count = 0
    if new_status == "CLOSED":
        should_reject = await _should_mark_non_shortlisted_not_selected(
            db, db_job, explicit_action=close_non_shortlisted_action
        )
        if should_reject:
            breakdown = await get_non_shortlisted_applications_for_job(db, db_job.id)
            for app in breakdown["affected"]:
                await apply_application_status_change(
                    db=db,
                    application=app,
                    new_status="Not Selected",
                    changed_by=actor_email,
                    change_type="auto",
                    reason="Position closed",
                    send_email=True,
                    send_notification=True,
                )
                auto_not_selected_count += 1

    action_name = "AUTO_CLOSE_JOB" if (new_status == "CLOSED" and close_reason in ("deadline_reached", "cap_reached")) else "CHANGE_JOB_STATUS"
    reason_suffix = f" [reason={close_reason}]" if new_status == "CLOSED" else ""
    await record_activity(
        db=db,
        user_id=actor_id,
        action=action_name,
        target=f"Job: {db_job.job_id} ({db_job.job_title})",
        details=(
            f"{actor_email} changed job status from {old_status} to {new_status}{reason_suffix} at {now.isoformat()}"
            + (f" ({auto_not_selected_count} non-shortlisted application(s) set to Not Selected)." if new_status == "CLOSED" else ".")
        ),
    )

    if new_status == "ACTIVE":
        await notify_subscribers_of_new_opening(db, db_job)

    await _evict_job_caches(db_job.id, db_job.job_id)

    return {
        "job": db_job,
        "old_status": old_status,
        "new_status": new_status,
        "closed_reason": getattr(db_job, "closed_reason", None),
        "auto_not_selected_count": auto_not_selected_count,
        "changed": True,
    }


async def auto_close_job(db: AsyncSession, job_id_or_pk: str | int, reason: str) -> Dict[str, Any]:
    """
    Idempotently auto-close an ACTIVE job due to 'deadline_reached' or 'cap_reached',
    notify HR once, and record the exact reason in audit history.
    """
    res = await transition_job_lifecycle_status(
        db=db,
        job_id=str(job_id_or_pk),
        target_status="CLOSED",
        actor_id=None,
        actor_email="SYSTEM_AUTOCLOSE",
        close_reason=reason,
    )
    if res.get("changed"):
        db_job: JobDescription = res["job"]
        if getattr(db_job, "close_notified_at", None) is None:
            db_job.close_notified_at = datetime.utcnow()
            await db.commit()
            human_reason = (
                "the closing date and time was reached"
                if reason == "deadline_reached"
                else f"the cap of {db_job.max_applications} submitted applications was reached"
            )
            await create_notification(
                db=db,
                title="Position Closed Automatically",
                message=(
                    f"'{db_job.job_title}' ({db_job.job_id}) has closed automatically because {human_reason}. "
                    "You can extend the deadline, raise the cap, or reopen it from Job Postings."
                ),
                type="job_auto_closed",
                target_role="HR",
                sender_role="SYSTEM",
            )
    return res


async def reserve_job_application_slot_atomic(db: AsyncSession, job_pk: int) -> Tuple[JobDescription, int]:
    """
    Database-layer concurrency guard at application submit:
    1. Synchronizes `submitted_applications_count` with actual non-withdrawn applications if out of sync.
    2. Executes an atomic conditional SQL UPDATE (`WHERE status='ACTIVE' AND (closing_at IS NULL OR closing_at > :now)
       AND (max_applications IS NULL OR submitted_applications_count < max_applications)`) so concurrent
       submissions cannot exceed `max_applications` or submit past `closing_at`.
    3. If the position just expired or reached its cap, auto-closes it idempotently and raises a clear 400
       telling the applicant their draft is preserved.
    """
    now = datetime.utcnow()

    stmt = (
        update(JobDescription)
        .where(
            JobDescription.id == job_pk,
            JobDescription.status == "ACTIVE",
            JobDescription.is_active.is_(True),
            or_(JobDescription.closing_at.is_(None), JobDescription.closing_at > now),
            or_(
                JobDescription.max_applications.is_(None),
                JobDescription.submitted_applications_count < JobDescription.max_applications,
            ),
        )
        .values(submitted_applications_count=JobDescription.submitted_applications_count + 1)
    )
    upd_res = await db.execute(stmt)
    if upd_res.rowcount == 0:
        await db.rollback()
        q = await db.execute(select(JobDescription).where(JobDescription.id == job_pk))
        fresh_job = q.scalars().first()
        if not fresh_job:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Job not found")

        st = (getattr(fresh_job, "status", None) or ("ACTIVE" if fresh_job.is_active else "ARCHIVED")).strip().upper()
        if st == "ACTIVE":
            # Re-sync counter in case an earlier withdrawal wasn't reflected yet, then retry once
            synced = await sync_job_submitted_count(db, job_pk)
            await db.refresh(fresh_job)
            eff_close = _to_naive_utc(fresh_job.closing_at)
            if eff_close is not None and now >= eff_close:
                await auto_close_job(db, fresh_job.job_id, reason="deadline_reached")
                raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=DRAFT_PRESERVED_CLOSED_MESSAGE)
            if fresh_job.max_applications is not None and int(fresh_job.max_applications) > 0 and synced >= int(fresh_job.max_applications):
                await auto_close_job(db, fresh_job.job_id, reason="cap_reached")
                raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=DRAFT_PRESERVED_CLOSED_MESSAGE)

            retry_res = await db.execute(stmt)
            if retry_res.rowcount > 0:
                await db.commit()
                q2 = await db.execute(select(JobDescription).where(JobDescription.id == job_pk))
                updated_job = q2.scalars().first()
                await _evict_job_caches(updated_job.id, updated_job.job_id)
                return updated_job, int(updated_job.submitted_applications_count or 1)

            await db.rollback()
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=DRAFT_PRESERVED_CLOSED_MESSAGE)

        if st == "CLOSED":
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=DRAFT_PRESERVED_CLOSED_MESSAGE)
        if st == "ARCHIVED" or not fresh_job.is_active:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="This position is archived and is no longer accepting applications.",
            )
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This position is not yet open for applications.",
        )

    await db.commit()
    q = await db.execute(select(JobDescription).where(JobDescription.id == job_pk))
    updated_job = q.scalars().first()
    await _evict_job_caches(updated_job.id, updated_job.job_id)
    return updated_job, int(updated_job.submitted_applications_count or 1)


async def finalize_slot_warnings_and_autoclose(db: AsyncSession, job_pk: int) -> None:
    """
    Called immediately after an application is saved:
    - If `submitted_applications_count >= max_applications`: auto-closes the job (`cap_reached`) and notifies HR.
    - Else if `submitted_applications_count >= 80%` of `max_applications`: sends one-time 80%-cap HR warning.
    """
    q = await db.execute(select(JobDescription).where(JobDescription.id == job_pk))
    db_job = q.scalars().first()
    if not db_job:
        return

    st = (getattr(db_job, "status", None) or "").strip().upper()
    if st != "ACTIVE" or not db_job.is_active:
        return

    max_apps = getattr(db_job, "max_applications", None)
    if max_apps is None or int(max_apps) <= 0:
        return

    cap = int(max_apps)
    curr = int(getattr(db_job, "submitted_applications_count", 0) or 0)
    if curr >= cap:
        await auto_close_job(db, db_job.job_id, reason="cap_reached")
        return

    warn_threshold = math.ceil(0.8 * cap)
    if curr >= warn_threshold and getattr(db_job, "cap_warning_sent_at", None) is None:
        db_job.cap_warning_sent_at = datetime.utcnow()
        await db.commit()
        await create_notification(
            db=db,
            title="Job Application Cap at 80%",
            message=(
                f"'{db_job.job_title}' ({db_job.job_id}) has reached {curr} of {cap} submitted applications. "
                "It will close automatically once the cap is reached unless you raise the cap."
            ),
            type="job_cap_warning",
            target_role="HR",
            sender_role="SYSTEM",
        )


async def release_job_application_slot(db: AsyncSession, job_pk: Optional[int]) -> None:
    """Re-synchronize `submitted_applications_count` when an application is withdrawn or deleted."""
    if not job_pk:
        return
    try:
        new_count = await sync_job_submitted_count(db, int(job_pk))
        q = await db.execute(select(JobDescription).where(JobDescription.id == int(job_pk)))
        db_job = q.scalars().first()
        if db_job:
            await _evict_job_caches(db_job.id, db_job.job_id)
            logger.debug("Synced submitted_applications_count=%d for job_pk=%s", new_count, job_pk)
    except Exception as exc:
        logger.warning("Failed to sync submitted_applications_count on release for job_pk=%s: %s", job_pk, exc)


async def process_job_auto_close_and_warnings(db: AsyncSession) -> Dict[str, Any]:
    """
    Idempotent periodic sweep (invoked by Celery beat and safe to call concurrently):
    - Closes ACTIVE jobs whose `closing_at` has passed (`reason='deadline_reached'`).
    - Closes ACTIVE jobs whose non-withdrawn `submitted_applications_count >= max_applications` (`reason='cap_reached'`).
    - Sends one-time HR notifications 3 days before `closing_at` and at 80% of `max_applications`.
    """
    now = datetime.utcnow()
    res = await db.execute(
        select(JobDescription).where(
            JobDescription.status == "ACTIVE",
            JobDescription.is_active.is_(True),
        )
    )
    active_jobs = list(res.scalars().all())

    closed_deadline: List[str] = []
    closed_cap: List[str] = []
    warned_deadline: List[str] = []
    warned_cap: List[str] = []

    for job in active_jobs:
        curr_count = await sync_job_submitted_count(db, job.id)
        await db.refresh(job)

        eff_close = _to_naive_utc(getattr(job, "closing_at", None))
        max_apps = getattr(job, "max_applications", None)
        cap = int(max_apps) if (max_apps is not None and int(max_apps) > 0) else None

        # 1. Auto-close checks (whichever comes first)
        if eff_close is not None and now >= eff_close:
            out = await auto_close_job(db, job.job_id, reason="deadline_reached")
            if out.get("changed"):
                closed_deadline.append(job.job_id)
            continue

        if cap is not None and curr_count >= cap:
            out = await auto_close_job(db, job.job_id, reason="cap_reached")
            if out.get("changed"):
                closed_cap.append(job.job_id)
            continue

        # 2. Pre-close HR warning checks (3 days before deadline & 80% of cap)
        if eff_close is not None:
            remaining_sec = (eff_close - now).total_seconds()
            if 0 < remaining_sec <= 3 * 86400 and getattr(job, "deadline_warning_sent_at", None) is None:
                job.deadline_warning_sent_at = now
                await db.commit()
                days_left = max(1, math.ceil(remaining_sec / 86400))
                await create_notification(
                    db=db,
                    title="Job Closing Soon",
                    message=(
                        f"'{job.job_title}' ({job.job_id}) is scheduled to close in {days_left} day(s) "
                        f"({eff_close.strftime('%Y-%m-%d %H:%M')} UTC). You can extend the deadline if needed."
                    ),
                    type="job_deadline_warning",
                    target_role="HR",
                    sender_role="SYSTEM",
                )
                warned_deadline.append(job.job_id)

        if cap is not None:
            warn_threshold = math.ceil(0.8 * cap)
            if curr_count >= warn_threshold and getattr(job, "cap_warning_sent_at", None) is None:
                job.cap_warning_sent_at = now
                await db.commit()
                await create_notification(
                    db=db,
                    title="Job Application Cap at 80%",
                    message=(
                        f"'{job.job_title}' ({job.job_id}) has reached {curr_count} of {cap} submitted applications."
                    ),
                    type="job_cap_warning",
                    target_role="HR",
                    sender_role="SYSTEM",
                )
                warned_cap.append(job.job_id)

    return {
        "checked": len(active_jobs),
        "closed_deadline": closed_deadline,
        "closed_cap": closed_cap,
        "warned_deadline": warned_deadline,
        "warned_cap": warned_cap,
    }


async def set_job_status(db: AsyncSession, job_id: str, active_status: bool):
    """Legacy wrapper for active/inactive toggles."""
    db_job = await get_job(db, job_id)
    if db_job:
        db_job = await JobDescriptionRepository.set_status(db, db_job, active_status)
    return db_job


async def delete_job(db: AsyncSession, job_id: str):
    """Delete a job."""
    db_job = await JobDescriptionRepository.get_by_job_id(db, job_id)
    if db_job:
        await JobDescriptionRepository.delete(db, db_job)
    return db_job


job_service = sys.modules[__name__]
job_description_service = sys.modules[__name__]
