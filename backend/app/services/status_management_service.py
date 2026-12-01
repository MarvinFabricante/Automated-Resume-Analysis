import logging
from datetime import datetime
from typing import Optional, List, Dict, Any
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, and_, or_, func
from app.models.job_application import JobApplication
from app.models.status_history import ApplicationStatusHistory
from app.models.shortlist_roster import ShortlistRoster, ShortlistRosterItem
from app.models.candidate_note import HRCandidateNote
from app.models.profile_access_log import ApplicantProfileAccessLog
from app.models.job_description import JobDescription
from app.models.interview import Interview
from app.services.notification_service import create_notification
from app.utils.cache import clear_cache_pattern

logger = logging.getLogger(__name__)

# Config constant per requirement: 8 seconds minimum view duration
MIN_VIEW_DURATION_SECONDS = 8.0

# Canonical status order index (Phase 7 8-stage pipeline)
STATUS_RANK = {
    "ELIGIBILITY CHECK PENDING": 1,
    "PENDING_AI": 1,
    "SUBMITTED": 1,
    "PENDING": 1,
    "UNDER REVIEW": 2,
    "REVIEWED": 2,
    "SCREENED": 2,
    "SHORTLISTED": 3,
    "SHORTLIST": 3,
    "INTERVIEW SCHEDULED": 4,
    "INITIAL INTERVIEW": 4,
    "TECHNICAL INTERVIEW": 4,
    "INTERVIEW": 4,
    "INTERVIEWED": 5,
    "ON HOLD": 3,
    "ON_HOLD": 3,
    "PASSED INITIAL INTERVIEW": 6,
    "PASSED INITIAL INTERVIEW – ENDORSED FOR NEXT STAGE": 6,
    "PASSED INITIAL INTERVIEW - ENDORSED FOR NEXT STAGE": 6,
    "PASSED": 6,
    "ASSESSMENT": 7,
    "ASSESSMENT ASSIGNED": 7,
    "ASSESSMENT COMPLETED": 7,
    "FINAL INTERVIEW": 8,
    "FINAL INTERVIEW SCHEDULED": 8,
    "SELECTED": 9,
    "OFFER SENT": 10,
    "OFFER_SENT": 10,
    "OFFER ACCEPTED": 11,
    "OFFER_ACCEPTED": 11,
    "ACCEPTED": 11,
    "HIRED": 11,
    "OFFER DECLINED": 11,
    "OFFER_DECLINED": 11,
    "DECLINED": 11,
    "OFFER EXPIRED": 11,
    "OFFER_EXPIRED": 11,
    "EXPIRED": 11,
    "NOT SELECTED": 0,
    "NOT_SELECTED": 0,
    "REJECTED": 0,
    "ARCHIVED": 0,
    "WITHDRAWN": 0,
    "WITHDRAWN BY APPLICANT": 0,
    "WITHDRAWN – HIRED ELSEWHERE IN COMPANY": 0,
    "WITHDRAWN - HIRED ELSEWHERE IN COMPANY": 0,
    "WITHDRAWN_HIRED_ELSEWHERE": 0,
}

RESOLVED_CANONICAL_STATUSES = {
    "Not Selected",
    "Withdrawn by applicant",
    "Withdrawn – hired elsewhere in company",
    "Offer Accepted",
    "Offer Declined",
    "Offer Expired",
}

SHORTLIST_ELIGIBLE_CANONICAL_STATUSES = {
    "Submitted",
    "Under Review",
    "Shortlisted",
    "Interview Scheduled",
    "Interviewed",
    "On Hold",
}

WITHDRAWN_CANONICAL_STATUSES = {
    "Withdrawn by applicant",
    "Withdrawn – hired elsewhere in company",
}


def normalize_status(status: Optional[str]) -> str:
    if not status:
        return "Submitted"
    s = status.strip().upper()
    if s in ("ELIGIBILITY CHECK PENDING", "PENDING_AI"):
        return "Eligibility check pending"
    if s in ("SUBMITTED", "PENDING"):
        return "Submitted"
    if s in ("UNDER REVIEW", "REVIEWED", "SCREENED"):
        return "Under Review"
    if s in ("SHORTLISTED", "SHORTLIST"):
        return "Shortlisted"
    if s in ("INTERVIEW SCHEDULED", "INITIAL INTERVIEW", "TECHNICAL INTERVIEW", "INTERVIEW"):
        return "Interview Scheduled"
    if s == "INTERVIEWED":
        return "Interviewed"
    if s in ("ON HOLD", "ON_HOLD"):
        return "On Hold"
    if s in ("NOT SELECTED", "NOT_SELECTED", "REJECTED", "ARCHIVED", "PASSED_OVER"):
        return "Not Selected"
    if s in (
        "WITHDRAWN – HIRED ELSEWHERE IN COMPANY",
        "WITHDRAWN - HIRED ELSEWHERE IN COMPANY",
        "WITHDRAWN_HIRED_ELSEWHERE",
    ):
        return "Withdrawn – hired elsewhere in company"
    if s in ("WITHDRAWN", "WITHDRAWN BY APPLICANT"):
        return "Withdrawn by applicant"
    if s in (
        "PASSED INITIAL INTERVIEW",
        "PASSED INITIAL INTERVIEW – ENDORSED FOR NEXT STAGE",
        "PASSED INITIAL INTERVIEW - ENDORSED FOR NEXT STAGE",
        "PASSED",
    ):
        return "Passed initial interview"
    if s in ("ASSESSMENT", "ASSESSMENT ASSIGNED", "ASSESSMENT COMPLETED"):
        return "Assessment"
    if s in ("FINAL INTERVIEW", "FINAL INTERVIEW SCHEDULED"):
        return "Final Interview"
    if s == "SELECTED":
        return "Selected"
    if s in ("OFFER SENT", "OFFER_SENT"):
        return "Offer Sent"
    if s in ("OFFER ACCEPTED", "OFFER_ACCEPTED", "ACCEPTED", "HIRED"):
        return "Offer Accepted"
    if s in ("OFFER DECLINED", "OFFER_DECLINED", "DECLINED"):
        return "Offer Declined"
    if s in ("OFFER EXPIRED", "OFFER_EXPIRED", "EXPIRED"):
        return "Offer Expired"
    return status.title()


def get_status_display_label(status: Optional[str]) -> str:
    norm = normalize_status(status)
    if norm == "Passed initial interview":
        return "Passed Initial Interview"
    if norm == "Not Selected":
        return "Not selected"
    return norm


def is_resolved_status(status: Optional[str]) -> bool:
    return normalize_status(status) in RESOLVED_CANONICAL_STATUSES


def is_withdrawn_status(status: Optional[str]) -> bool:
    return normalize_status(status) in WITHDRAWN_CANONICAL_STATUSES


def is_passed_status(status: Optional[str]) -> bool:
    return normalize_status(status) in {
        "Passed initial interview",
        "Assessment",
        "Final Interview",
        "Selected",
        "Offer Sent",
        "Offer Accepted",
    }


def is_shortlist_eligible_status(status: Optional[str]) -> bool:
    """Withdrawn, Passed/Post-Initial stages, and Resolved applications are excluded from new shortlisting."""
    return normalize_status(status) in SHORTLIST_ELIGIBLE_CANONICAL_STATUSES


def validate_status_transition(
    old_status: Optional[str],
    new_status: str,
    allow_revert: bool = False,
) -> None:
    """
    Enforce lifecycle and forward-only status transition rules:
    - Withdrawn applications are an end state and cannot be modified.
    - Forward-only progression along Submitted -> Under Review -> Shortlisted ->
      Interview Scheduled -> Interviewed -> Passed initial interview.
    - Direct Under Review -> Interview Scheduled (skipping Shortlisted) is explicitly allowed.
    - On Hold, Not Selected, and Withdrawn transitions are allowed from active stages.
    - Reverts are only allowed when explicitly requested (e.g. interview cancellation, roster removal, undo, resume).
    """
    old_norm = normalize_status(old_status)
    new_norm = normalize_status(new_status)
    if old_norm == new_norm:
        return

    if is_withdrawn_status(old_norm):
        raise ValueError("This application has been withdrawn and can no longer be updated.")

    if allow_revert:
        return

    # Terminal/side transitions allowed from active stages
    if new_norm in ("Not Selected", "On Hold") or is_withdrawn_status(new_norm):
        return

    # Resuming from On Hold is allowed
    if old_norm == "On Hold":
        return

    # Once Passed, prevent regressing back to earlier active stages unless explicitly reverting
    old_rank = STATUS_RANK.get(old_norm.upper(), 0)
    new_rank = STATUS_RANK.get(new_norm.upper(), 0)
    if old_rank > 0 and new_rank > 0 and new_rank < old_rank:
        raise ValueError(
            f"Application status can only move forward (cannot change from '{old_norm}' back to '{new_norm}')."
        )


async def sync_roster_items_for_application_status(
    db: AsyncSession,
    application: JobApplication,
    new_norm: str,
    actor: str = "SYSTEM",
    reason: Optional[str] = None,
) -> int:
    """
    Keep ShortlistRosterItem rows synchronized with the application's status:
    - If application becomes Withdrawn: remove from all shortlist rosters and write an audit log entry.
    - Otherwise: update existing ShortlistRosterItem.stage to match pipeline/outcome stages.
    Returns count of affected roster items.
    """
    stmt = select(ShortlistRosterItem).where(ShortlistRosterItem.application_id == application.id)
    res = await db.execute(stmt)
    roster_items = list(res.scalars().all())
    if not roster_items:
        return 0

    now = datetime.utcnow()
    if is_withdrawn_status(new_norm):
        roster_ids = [ri.roster_id for ri in roster_items]
        for ri in roster_items:
            await db.delete(ri)
        await db.commit()
        try:
            from app.services.audit_service import record_activity
            await record_activity(
                db=db,
                user_id=None,
                action="AUTO_REMOVE_WITHDRAWN_FROM_ROSTER",
                target=f"Application ID: {application.id}",
                details=(
                    f"Removed withdrawn application #{application.id} ({application.candidate_name or 'Applicant'}) "
                    f"from shortlist roster(s) {roster_ids}. Status: {new_norm}. Reason: {reason or 'Application withdrawn'}."
                ),
            )
        except Exception as audit_err:
            logger.warning(f"Could not audit-log roster removal for withdrawn app {application.id}: {audit_err}")
        return len(roster_items)

    stage_map = {
        "Shortlisted": "Shortlisted",
        "Interview Scheduled": "Interview Scheduled",
        "Interviewed": "Interviewed",
        "Passed initial interview": "Passed initial interview",
        "Assessment": "Assessment",
        "Final Interview": "Final Interview",
        "Selected": "Selected",
        "Offer Sent": "Offer Sent",
        "Offer Accepted": "Offer Accepted",
        "Offer Declined": "Offer Declined",
        "Offer Expired": "Offer Expired",
        "Not Selected": "Not selected",
    }
    target_stage = stage_map.get(new_norm)
    if not target_stage:
        return 0

    changed = 0
    for ri in roster_items:
        if ri.stage != target_stage:
            ri.stage = target_stage
            ri.updated_at = now
            changed += 1
    if changed:
        await db.commit()
    return changed

async def record_status_history(
    db: AsyncSession,
    application_id: int,
    old_status: Optional[str],
    new_status: str,
    changed_by: str = "auto",
    change_type: str = "auto",
    reason: Optional[str] = None,
    can_undo: bool = True
) -> ApplicationStatusHistory:
    history = ApplicationStatusHistory(
        application_id=application_id,
        old_status=normalize_status(old_status) if old_status else None,
        new_status=normalize_status(new_status),
        changed_by=changed_by,
        change_type=change_type,
        reason=reason,
        can_undo=can_undo,
        created_at=datetime.utcnow()
    )
    db.add(history)
    await db.commit()
    await db.refresh(history)
    return history

async def get_application_history(db: AsyncSession, application_id: int) -> List[ApplicationStatusHistory]:
    stmt = (
        select(ApplicationStatusHistory)
        .where(ApplicationStatusHistory.application_id == application_id)
        .order_by(ApplicationStatusHistory.created_at.desc())
    )
    res = await db.execute(stmt)
    return list(res.scalars().all())

async def apply_application_status_change(
    db: AsyncSession,
    application: JobApplication,
    new_status: str,
    changed_by: str = "auto",
    change_type: str = "auto",
    reason: Optional[str] = None,
    send_email: bool = True,
    send_notification: bool = True,
    custom_email_subject: Optional[str] = None,
    custom_email_message: Optional[str] = None,
) -> JobApplication:
    old_raw = application.status
    old_norm = normalize_status(old_raw)
    new_norm = normalize_status(new_status)

    if old_norm == new_norm:
        return application

    now = datetime.utcnow()
    # Save to application
    application.status = new_norm.upper()
    if new_norm in RESOLVED_CANONICAL_STATUSES:
        application.resolved_at = now
    else:
        # If resumed or reverted back to an active stage, clear resolved_at
        application.resolved_at = None

    if new_norm in WITHDRAWN_CANONICAL_STATUSES:
        application.messaging_closed_at = now

    if new_norm == "On Hold" and reason:
        application.hold_reason = reason
    elif new_norm != "On Hold":
        application.hold_reason = None

    await db.commit()
    await db.refresh(application)

    # Keep per-job non-withdrawn submitted_applications_count synchronized on withdrawal/un-withdrawal
    if is_withdrawn_status(old_norm) != is_withdrawn_status(new_norm):
        try:
            from app.services.job_description_service import release_job_application_slot
            await release_job_application_slot(db, getattr(application, "job_id", None))
        except Exception as cnt_err:
            logger.warning(f"Could not sync job submitted count for app {application.id}: {cnt_err}")

    # Record history (always with a non-empty reason)
    effective_reason = (reason or "").strip() or f"Status updated from {old_norm} to {new_norm}"
    await record_status_history(
        db=db,
        application_id=application.id,
        old_status=old_norm,
        new_status=new_norm,
        changed_by=changed_by,
        change_type=change_type,
        reason=effective_reason,
        can_undo=(change_type == "auto" and new_norm == "Under Review"),
    )

    # Keep shortlist roster items synchronized (and remove with audit entry if Withdrawn)
    try:
        await sync_roster_items_for_application_status(
            db=db,
            application=application,
            new_norm=new_norm,
            actor=changed_by,
            reason=effective_reason,
        )
    except Exception as sync_err:
        logger.warning(f"Could not sync roster items for app {application.id}: {sync_err}")

    # Phase 6: Auto-assign Google Form assessment when initial interview result is Passed & job auto_send is enabled
    if new_norm == "Passed initial interview" and getattr(application, "job_id", None):
        try:
            j_res = await db.execute(select(JobDescription).where(JobDescription.id == application.job_id))
            j_obj = j_res.scalar_one_or_none()
            if j_obj and getattr(j_obj, "assessment_form_url", None) and bool(getattr(j_obj, "assessment_auto_send", False)):
                from app.services.assessment_service import assign_assessment_to_application
                await assign_assessment_to_application(
                    db,
                    application_id=application.id,
                    actor_email=changed_by or "SYSTEM",
                )
        except Exception as auto_asg_err:
            logger.warning(f"Auto-assign assessment skipped for app {application.id}: {auto_asg_err}")

    # Resolve recipient email and job title safely without triggering lazy-load MissingGreenlet
    target_email = application.candidate_email
    if getattr(application, "user_id", None):
        try:
            from app.models.user import User
            u_res = await db.execute(select(User.email).where(User.id == application.user_id))
            acc_email = u_res.scalar_one_or_none()
            if acc_email:
                target_email = acc_email.strip()
        except Exception:
            pass

    job_title = getattr(application, "job_title", None) or "Position"
    try:
        loaded_job = getattr(application, "__dict__", {}).get("job")
        if loaded_job and getattr(loaded_job, "job_title", None):
            job_title = loaded_job.job_title
        elif application.job_id:
            j_res = await db.execute(
                select(JobDescription.job_title).where(JobDescription.id == application.job_id)
            )
            fetched_title = j_res.scalar_one_or_none()
            if fetched_title:
                job_title = fetched_title
    except Exception:
        pass

    # Send in-system notification to applicant once per distinct status change
    if send_notification and target_email:
        try:
            display_label = get_status_display_label(new_norm)
            if new_norm == "Passed initial interview":
                notif_title = f"Passed Initial Interview: {job_title}"
                notif_msg = (
                    f"Congratulations! You passed the initial interview for {job_title}. "
                    "Watch your portal for the next stage (assessment or final interview)."
                )
            elif new_norm == "Assessment Sent":
                notif_title = f"Job Assessment Ready: {job_title}"
                notif_msg = f"Your job-specific assessment for {job_title} is now available in your application tracker."
            elif new_norm == "Final Interview Scheduled":
                notif_title = f"Final Interview Scheduled: {job_title}"
                notif_msg = f"Your final interview for {job_title} has been scheduled. Check your tracker for full details."
            elif new_norm == "Selected":
                notif_title = f"Congratulations! Selected for {job_title}"
                notif_msg = f"HR has selected your application for {job_title}. A formal job offer will be sent in your portal."
            elif new_norm == "Offer Sent":
                notif_title = f"Job Offer Received: {job_title}"
                notif_msg = f"You have received a formal job offer for {job_title}. Open your tracker to review and respond."
            elif new_norm == "Not Selected":
                notif_title = f"Application Update: {job_title}"
                reason_suffix = f" ({reason})" if reason else ""
                notif_msg = (
                    f"Your application for {job_title} was marked as Not selected{reason_suffix}. "
                    "Your feedback report remains viewable in your portal."
                )
            elif new_norm == "On Hold":
                notif_title = f"Application Placed On Hold: {job_title}"
                notif_msg = (
                    f"Your application for {job_title} has been placed On Hold"
                    + (f": {reason}" if reason else ". HR will keep you updated.")
                )
            elif new_norm in WITHDRAWN_CANONICAL_STATUSES:
                notif_title = f"Application Withdrawn: {job_title}"
                notif_msg = (
                    f"Your application for {job_title} is now '{display_label}'."
                    + (f" Reason: {reason}." if reason else "")
                )
            else:
                notif_title = f"Application Status Updated: {display_label}"
                notif_msg = f"Your application for {job_title} has moved from {old_norm} to {display_label}."

            await create_notification(
                db=db,
                title=notif_title,
                message=notif_msg,
                type="status_update",
                target_role="CANDIDATE",
                target_email=target_email,
                sender_role="SYSTEM" if change_type == "auto" else "HR",
            )
        except Exception as exc:
            logger.warning(f"Could not create in-app notification for {target_email}: {exc}")

    # Dispatch email only once per distinct status change (always to account login email when linked)
    if send_email and target_email:
        try:
            from app.services.email_service import send_application_status_update_email
            await send_application_status_update_email(
                to_email=target_email,
                candidate_name=application.candidate_name or "Candidate",
                job_title=job_title,
                new_status=new_norm,
                previous_status=old_norm,
                notes=reason,
                custom_subject=custom_email_subject,
                custom_message=custom_email_message,
                db=db,
            )
        except Exception as e:
            logger.warning(f"Could not send status email to {target_email}: {e}")

    # Invalidate caches
    try:
        from app.utils.cache import invalidate_application_dashboard_caches
        await invalidate_application_dashboard_caches(application.id)
        await clear_cache_pattern("job_applications*")
    except Exception:
        pass

    return application


# Alias used by Phase 6 assessment & offer services
transition_application_status = apply_application_status_change

async def handle_application_viewed_event(
    db: AsyncSession,
    application_id: int,
    view_duration_seconds: float,
    visible_focused: bool,
    engaged: bool,
    user_email: str = "HR"
) -> Dict[str, Any]:
    """
    Automatic Status Update: Submitted -> Under Review
    Validates:
    - View stayed open >= 8 seconds
    - Tab was visible and focused
    - At least one sign of engagement occurred
    - Only moves forward from Submitted; does NOT overwrite Shortlisted, Interviewed, etc.
    """
    stmt = select(JobApplication).where(JobApplication.id == application_id)
    res = await db.execute(stmt)
    app = res.scalar_one_or_none()

    if not app:
        logger.warning(f"[AutoStatus] App #{application_id} viewed event rejected: reason=not_found")
        return {
            "success": False,
            "changed": False,
            "reason": "not_found",
            "message": f"Application #{application_id} not found"
        }

    current_norm = normalize_status(app.status)

    # Validation of the view event
    if view_duration_seconds < MIN_VIEW_DURATION_SECONDS:
        logger.info(f"[AutoStatus] App #{application_id} viewed event: changed=False, reason=too_short ({view_duration_seconds:.1f}s < {MIN_VIEW_DURATION_SECONDS}s)")
        return {
            "success": False,
            "changed": False,
            "reason": "too_short",
            "status": current_norm,
            "message": f"View duration {view_duration_seconds:.1f}s is less than required {MIN_VIEW_DURATION_SECONDS}s"
        }

    if not visible_focused:
        logger.info(f"[AutoStatus] App #{application_id} viewed event: changed=False, reason=not_visible")
        return {
            "success": False,
            "changed": False,
            "reason": "not_visible",
            "status": current_norm,
            "message": "View ignored: browser tab was not active/focused"
        }

    if not engaged:
        logger.info(f"[AutoStatus] App #{application_id} viewed event: changed=False, reason=no_engagement")
        return {
            "success": False,
            "changed": False,
            "reason": "no_engagement",
            "status": current_norm,
            "message": "View ignored: no user interaction or engagement detected"
        }

    # Only automatic change allowed here is Submitted -> Under Review
    if current_norm == "Submitted":
        updated_app = await apply_application_status_change(
            db=db,
            application=app,
            new_status="Under Review",
            changed_by=user_email,
            change_type="auto",
            reason="auto: viewed full application details",
            send_email=True
        )
        logger.info(f"[AutoStatus] App #{application_id} auto-updated: Submitted -> Under Review, reason=ok")
        return {
            "success": True,
            "changed": True,
            "reason": "ok",
            "old_status": "Submitted",
            "new_status": "Under Review",
            "application_id": application_id,
            "timestamp": datetime.utcnow().isoformat()
        }

    # Idempotent: already at or past Under Review
    logger.info(f"[AutoStatus] App #{application_id} viewed event: changed=False, reason=already_later_status (current: '{current_norm}')")
    return {
        "success": True,
        "changed": False,
        "reason": "already_later_status",
        "status": current_norm,
        "message": f"Application is already at status '{current_norm}' (cannot be demoted)"
    }

async def undo_auto_status_change(
    db: AsyncSession,
    application_id: int,
    user_email: str = "HR"
) -> Dict[str, Any]:
    """
    Allows HR to undo the last automatic status change.
    """
    stmt = (
        select(ApplicationStatusHistory)
        .where(
            and_(
                ApplicationStatusHistory.application_id == application_id,
                ApplicationStatusHistory.change_type == "auto",
                ApplicationStatusHistory.can_undo == True
            )
        )
        .order_by(ApplicationStatusHistory.created_at.desc())
    )
    res = await db.execute(stmt)
    last_auto = res.scalar_one_or_none()

    if not last_auto or not last_auto.old_status:
        return {"success": False, "message": "No undoable automatic status change found"}

    app_stmt = select(JobApplication).where(JobApplication.id == application_id)
    app_res = await db.execute(app_stmt)
    app = app_res.scalar_one_or_none()
    if not app:
        return {"success": False, "message": "Application not found"}

    target_status = last_auto.old_status
    last_auto.can_undo = False
    await db.commit()

    await apply_application_status_change(
        db=db,
        application=app,
        new_status=target_status,
        changed_by=user_email,
        change_type="undo",
        reason=f"manual undo: reverted {last_auto.new_status} back to {target_status}",
        send_email=False
    )

    return {
        "success": True,
        "reverted_to": target_status,
        "application_id": application_id
    }
