"""
Job-Specific Assessment Service (Phase 6)
-----------------------------------------
- Gemini drafts ~10 job-relevant questions (MCQ + short scenario) for HR/Admin review
- HR can edit, delete, reorder, add, set answer keys, time limit, passing score, deadline,
  regenerate, or disable assessments; HR must approve before an assessment-enabled job goes Active
- Versioned with the job, with HR preview
- Answer keys NEVER leave the server to applicants
- One attempt per application, timer, autosave, honesty reminder
- MCQ auto-scored; open-ended gets Gemini-suggested score confirmed by HR
- NEVER auto-rejects based on assessment score
"""

from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timedelta
from typing import Any, Dict, List, Optional

from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.assessment import AssessmentAttempt, JobAssessment
from app.models.job_application import JobApplication
from app.models.job_description import JobDescription
from app.services import gemini_service
from app.services.eligibility_flow_service import resolve_job_by_identifier
from app.services.notification_service import create_notification

logger = logging.getLogger(__name__)


def _fallback_assessment_questions(job: JobDescription, num_questions: int = 10) -> List[Dict[str, Any]]:
    """Deterministic fallback draft if Gemini is unavailable so HR is never blocked."""
    title = job.job_title or "this role"
    raw_skills = [s.strip() for s in (job.skills_requirements or "").split(",") if s.strip()]
    base_skills = raw_skills or ["Communication", "Quality Standards", "Safety Procedures", "Problem Solving"]
    questions: List[Dict[str, Any]] = []
    mcq_count = max(3, int(round(num_questions * 0.6)))
    for i in range(mcq_count):
        sk = base_skills[i % len(base_skills)]
        questions.append({
            "id": f"q{i+1}",
            "question_type": "mcq",
            "prompt": f"When applying {sk} as a {title}, what is the best first step when you notice an inconsistency?",
            "options": [
                "Document the issue clearly and verify against standard procedures",
                "Ignore it unless a supervisor notices",
                "Guess a quick fix without checking documentation",
                "Wait until the end of the month to mention it",
            ],
            "correct_option_index": 0,
            "sample_answer": "",
            "rubric": "",
            "points": 10,
            "competency_tag": sk,
        })
    for j in range(mcq_count, num_questions):
        sk = base_skills[j % len(base_skills)]
        questions.append({
            "id": f"q{j+1}",
            "question_type": "short_answer",
            "prompt": f"Describe a practical approach you would take to apply {sk} effectively during a busy shift as a {title}.",
            "options": [],
            "correct_option_index": None,
            "sample_answer": f"Prioritize critical tasks, follow documented standards for {sk}, communicate early with teammates, and verify outputs before handoff.",
            "rubric": "Award full points for concrete workflow steps, accuracy checks, and clear communication.",
            "points": 10,
            "competency_tag": sk,
        })
    return questions


def sanitize_questions_for_applicant(questions: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Strip all server-only answer keys, rubrics, and sample answers before sending to applicants."""
    safe: List[Dict[str, Any]] = []
    for idx, q in enumerate(questions or [], start=1):
        if not isinstance(q, dict):
            continue
        safe.append({
            "id": str(q.get("id") or f"q{idx}"),
            "question_type": q.get("question_type") or "mcq",
            "prompt": str(q.get("prompt") or ""),
            "options": list(q.get("options") or []) if q.get("question_type") == "mcq" else [],
            "points": int(q.get("points") or 10),
        })
    return safe


def _serialize_assessment_hr(a: JobAssessment, job: JobDescription) -> Dict[str, Any]:
    return {
        "id": a.id,
        "job_id": job.job_id,
        "job_db_id": job.id,
        "job_title": job.job_title,
        "version": a.version,
        "title": a.title,
        "instructions": a.instructions or "",
        "questions": list(a.questions or []),
        "time_limit_minutes": a.time_limit_minutes,
        "passing_score": a.passing_score,
        "deadline_days": a.deadline_days,
        "is_approved": bool(a.is_approved),
        "approved_by": a.approved_by,
        "approved_at": a.approved_at.isoformat() if a.approved_at else None,
        "generated_by_ai": bool(a.generated_by_ai),
        "assessment_enabled": bool(getattr(job, "assessment_enabled", False)),
        "assessment_auto_send": bool(getattr(job, "assessment_auto_send", False)),
        "created_at": a.created_at.isoformat() if a.created_at else None,
        "updated_at": a.updated_at.isoformat() if a.updated_at else None,
    }


async def get_active_assessment_for_job(db: AsyncSession, job: JobDescription) -> Optional[JobAssessment]:
    if getattr(job, "active_assessment_id", None):
        res = await db.execute(select(JobAssessment).where(JobAssessment.id == job.active_assessment_id))
        found = res.scalar_one_or_none()
        if found:
            return found
    res = await db.execute(
        select(JobAssessment)
        .where(JobAssessment.job_id == job.id)
        .order_by(JobAssessment.version.desc())
        .limit(1)
    )
    return res.scalar_one_or_none()


async def ensure_job_assessment_ready_for_active(db: AsyncSession, job: JobDescription) -> None:
    """Block activating a job when assessment is enabled but not yet reviewed and approved by HR."""
    if not getattr(job, "assessment_enabled", False):
        return
    assessment = await get_active_assessment_for_job(db, job)
    if not assessment or not assessment.is_approved or not (assessment.questions or []):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                "This job has an assessment enabled. HR must review and approve the assessment "
                "questions before setting the job Active (or disable the assessment)."
            ),
        )


async def generate_assessment_for_job(
    db: AsyncSession,
    job_identifier: str,
    *,
    num_questions: int = 10,
    regenerate: bool = False,
) -> Dict[str, Any]:
    job = await resolve_job_by_identifier(db, job_identifier)
    if not job:
        raise HTTPException(status_code=404, detail="Job position not found.")

    ver_res = await db.execute(
        select(func.coalesce(func.max(JobAssessment.version), 0)).where(JobAssessment.job_id == job.id)
    )
    next_version = int(ver_res.scalar() or 0) + 1

    gem_res = await asyncio.to_thread(
        gemini_service.generate_job_assessment_draft,
        job_title=job.job_title,
        department=job.department or "",
        description=job.description or "",
        skills_requirements=job.skills_requirements or "",
        experience_requirements=job.experience_requirements or "",
        education_requirements=job.education_requirements or "",
        certifications_requirements=job.certifications_requirements or "",
        num_questions=num_questions,
        use_cache=not regenerate,
    )

    if gem_res.ok and isinstance(gem_res.data, dict) and gem_res.data.get("questions"):
        d = gem_res.data
        title = str(d.get("title") or f"{job.job_title} Assessment")
        instructions = str(d.get("instructions") or "Answer each question honestly based on your own knowledge and experience.")
        questions = list(d.get("questions") or [])
        time_limit = int(d.get("recommended_time_limit_minutes") or 30)
        passing = float(d.get("recommended_passing_score") or 70.0)
        gen_ai = True
    else:
        title = f"{job.job_title} Assessment"
        instructions = "Answer each question honestly based on your own knowledge and experience."
        questions = _fallback_assessment_questions(job, num_questions=num_questions)
        time_limit = 30
        passing = 70.0
        gen_ai = False

    assessment = JobAssessment(
        job_id=job.id,
        version=next_version,
        title=title,
        instructions=instructions,
        questions=questions,
        time_limit_minutes=time_limit,
        passing_score=passing,
        deadline_days=5,
        is_approved=False,
        generated_by_ai=gen_ai,
    )
    db.add(assessment)
    await db.flush()

    job.assessment_enabled = True
    job.active_assessment_id = assessment.id
    await db.commit()
    await db.refresh(assessment)
    return _serialize_assessment_hr(assessment, job)


async def get_job_assessment_hr(db: AsyncSession, job_identifier: str) -> Dict[str, Any]:
    job = await resolve_job_by_identifier(db, job_identifier)
    if not job:
        raise HTTPException(status_code=404, detail="Job position not found.")

    active = await get_active_assessment_for_job(db, job)
    hist_res = await db.execute(
        select(JobAssessment).where(JobAssessment.job_id == job.id).order_by(JobAssessment.version.desc())
    )
    versions = [
        {
            "id": v.id,
            "version": v.version,
            "title": v.title,
            "question_count": len(v.questions or []),
            "is_approved": bool(v.is_approved),
            "approved_by": v.approved_by,
            "created_at": v.created_at.isoformat() if v.created_at else None,
        }
        for v in hist_res.scalars().all()
    ]
    return {
        "job_id": job.job_id,
        "job_title": job.job_title,
        "assessment_enabled": bool(getattr(job, "assessment_enabled", False)),
        "assessment_auto_send": bool(getattr(job, "assessment_auto_send", False)),
        "active_assessment": _serialize_assessment_hr(active, job) if active else None,
        "versions": versions,
    }


async def upsert_job_assessment(
    db: AsyncSession,
    job_identifier: str,
    payload: Dict[str, Any],
) -> Dict[str, Any]:
    job = await resolve_job_by_identifier(db, job_identifier)
    if not job:
        raise HTTPException(status_code=404, detail="Job position not found.")

    if payload.get("assessment_enabled") is not None:
        job.assessment_enabled = bool(payload["assessment_enabled"])
    if payload.get("assessment_auto_send") is not None:
        job.assessment_auto_send = bool(payload["assessment_auto_send"])

    active = await get_active_assessment_for_job(db, job)
    questions_in = payload.get("questions")

    if active is None and questions_in is not None:
        active = JobAssessment(
            job_id=job.id,
            version=1,
            title=payload.get("title") or f"{job.job_title} Assessment",
            instructions=payload.get("instructions") or "Answer each question honestly.",
            questions=[],
            time_limit_minutes=payload.get("time_limit_minutes") or 30,
            passing_score=payload.get("passing_score") if payload.get("passing_score") is not None else 70.0,
            deadline_days=payload.get("deadline_days") or 5,
            is_approved=False,
            generated_by_ai=False,
        )
        db.add(active)
        await db.flush()
        job.active_assessment_id = active.id

    if active is not None:
        if payload.get("title") is not None:
            active.title = payload["title"]
        if payload.get("instructions") is not None:
            active.instructions = payload["instructions"]
        if payload.get("time_limit_minutes") is not None:
            active.time_limit_minutes = int(payload["time_limit_minutes"])
        if payload.get("passing_score") is not None:
            active.passing_score = float(payload["passing_score"])
        if payload.get("deadline_days") is not None:
            active.deadline_days = int(payload["deadline_days"])
        if questions_in is not None:
            normalized_qs = []
            for idx, q in enumerate(questions_in, start=1):
                qd = dict(q)
                qd["id"] = qd.get("id") or f"q{idx}"
                normalized_qs.append(qd)
            active.questions = normalized_qs
            # Any question edit requires fresh HR approval
            active.is_approved = False
            active.approved_by = None
            active.approved_at = None
        active.updated_at = datetime.utcnow()

    await db.commit()
    if active:
        await db.refresh(active)
    return await get_job_assessment_hr(db, job_identifier)


async def approve_job_assessment(
    db: AsyncSession,
    job_identifier: str,
    actor_email: str,
) -> Dict[str, Any]:
    job = await resolve_job_by_identifier(db, job_identifier)
    if not job:
        raise HTTPException(status_code=404, detail="Job position not found.")
    active = await get_active_assessment_for_job(db, job)
    if not active or not (active.questions or []):
        raise HTTPException(status_code=400, detail="Generate or add at least one assessment question before approving.")

    active.is_approved = True
    active.approved_by = actor_email
    active.approved_at = datetime.utcnow()
    active.updated_at = datetime.utcnow()
    job.active_assessment_id = active.id
    await db.commit()
    await db.refresh(active)
    return _serialize_assessment_hr(active, job)


async def send_assessment_to_application(
    db: AsyncSession,
    application_id: int,
    actor_email: str,
    *,
    deadline_days_override: Optional[int] = None,
) -> Dict[str, Any]:
    app_res = await db.execute(select(JobApplication).where(JobApplication.id == application_id))
    app = app_res.scalar_one_or_none()
    if not app:
        raise HTTPException(status_code=404, detail="Application not found.")

    job_res = await db.execute(select(JobDescription).where(JobDescription.id == app.job_id))
    job = job_res.scalar_one_or_none()
    if not job:
        raise HTTPException(status_code=404, detail="Job not found.")

    assessment = await get_active_assessment_for_job(db, job)
    if not assessment or not assessment.is_approved:
        raise HTTPException(
            status_code=400,
            detail="This job does not have an approved assessment ready to send.",
        )

    existing_res = await db.execute(
        select(AssessmentAttempt).where(AssessmentAttempt.application_id == app.id)
    )
    existing = existing_res.scalar_one_or_none()
    if existing:
        return {
            "attempt_id": existing.id,
            "application_id": app.id,
            "status": existing.status,
            "deadline_at": existing.deadline_at.isoformat() if existing.deadline_at else None,
            "already_sent": True,
        }

    days = int(deadline_days_override or assessment.deadline_days or 5)
    deadline_at = datetime.utcnow() + timedelta(days=days)
    attempt = AssessmentAttempt(
        application_id=app.id,
        assessment_id=assessment.id,
        user_id=app.user_id,
        status="SENT",
        sent_by=actor_email,
        sent_at=datetime.utcnow(),
        deadline_at=deadline_at,
        answers={},
        open_suggested_scores={},
        open_confirmed_scores={},
    )
    db.add(attempt)
    app.assessment_status = "SENT"

    from app.services.status_management_service import transition_application_status
    await transition_application_status(
        db=db,
        application=app,
        new_status="Assessment Sent",
        changed_by=actor_email,
        change_type="manual",
        reason=f"Job-specific assessment sent (due {deadline_at.strftime('%b %d, %Y')}).",
        send_notification=True,
        send_email=True,
    )
    await db.refresh(attempt)
    return {
        "attempt_id": attempt.id,
        "application_id": app.id,
        "status": attempt.status,
        "deadline_at": attempt.deadline_at.isoformat() if attempt.deadline_at else None,
        "already_sent": False,
    }


async def auto_send_assessment_if_configured(
    db: AsyncSession,
    application: JobApplication,
    actor_email: str,
) -> Optional[Dict[str, Any]]:
    job_res = await db.execute(select(JobDescription).where(JobDescription.id == application.job_id))
    job = job_res.scalar_one_or_none()
    if not job or not getattr(job, "assessment_enabled", False) or not getattr(job, "assessment_auto_send", False):
        return None
    assessment = await get_active_assessment_for_job(db, job)
    if not assessment or not assessment.is_approved:
        return None
    try:
        return await send_assessment_to_application(db, application.id, actor_email=f"{actor_email} (auto)")
    except Exception as exc:
        logger.warning("Auto-send assessment skipped for app %s: %s", application.id, exc)
        return None


def _compute_remaining_seconds(attempt: AssessmentAttempt, time_limit_minutes: int) -> Optional[int]:
    if not attempt.started_at:
        return time_limit_minutes * 60
    elapsed = (datetime.utcnow() - attempt.started_at).total_seconds()
    return max(0, int(round(time_limit_minutes * 60 - elapsed)))


async def _get_owned_attempt(db: AsyncSession, application_id: int, user_id: int) -> tuple[JobApplication, AssessmentAttempt, JobAssessment]:
    app_res = await db.execute(select(JobApplication).where(JobApplication.id == application_id))
    app = app_res.scalar_one_or_none()
    if not app:
        raise HTTPException(status_code=404, detail="Application not found.")
    if app.user_id is not None and int(app.user_id) != int(user_id):
        raise HTTPException(status_code=403, detail="You do not have access to this assessment.")

    att_res = await db.execute(select(AssessmentAttempt).where(AssessmentAttempt.application_id == application_id))
    attempt = att_res.scalar_one_or_none()
    if not attempt:
        raise HTTPException(status_code=404, detail="No assessment has been assigned to this application.")

    assess_res = await db.execute(select(JobAssessment).where(JobAssessment.id == attempt.assessment_id))
    assessment = assess_res.scalar_one_or_none()
    if not assessment:
        raise HTTPException(status_code=404, detail="Assessment definition not found.")

    # Auto-expire if past deadline and not yet submitted
    if attempt.status in ("SENT", "IN_PROGRESS") and attempt.deadline_at and datetime.utcnow() > attempt.deadline_at:
        attempt.status = "EXPIRED"
        app.assessment_status = "EXPIRED"
        await db.commit()

    return app, attempt, assessment


async def get_applicant_assessment_view(db: AsyncSession, application_id: int, user_id: int) -> Dict[str, Any]:
    app, attempt, assessment = await _get_owned_attempt(db, application_id, user_id)
    # STRICTLY sanitized — NEVER includes correct_option_index, rubric, or sample_answer
    return {
        "attempt_id": attempt.id,
        "application_id": app.id,
        "title": assessment.title,
        "instructions": assessment.instructions or "",
        "time_limit_minutes": assessment.time_limit_minutes,
        "remaining_seconds": _compute_remaining_seconds(attempt, assessment.time_limit_minutes),
        "status": attempt.status,
        "deadline_at": attempt.deadline_at.isoformat() if attempt.deadline_at else None,
        "started_at": attempt.started_at.isoformat() if attempt.started_at else None,
        "submitted_at": attempt.submitted_at.isoformat() if attempt.submitted_at else None,
        "honesty_confirmed": attempt.honesty_confirmed_at is not None,
        "honesty_reminder": (
            "Please complete this assessment honestly and on your own. "
            "You have one attempt, and your answers will be reviewed by HR."
        ),
        "questions": sanitize_questions_for_applicant(assessment.questions or []),
        "answers": dict(attempt.answers or {}),
    }


async def start_applicant_assessment(
    db: AsyncSession,
    application_id: int,
    user_id: int,
    honesty_confirmed: bool,
) -> Dict[str, Any]:
    if not honesty_confirmed:
        raise HTTPException(status_code=400, detail="Please confirm the honesty reminder before starting.")

    app, attempt, assessment = await _get_owned_attempt(db, application_id, user_id)
    if attempt.status in ("SUBMITTED", "REVIEWED"):
        raise HTTPException(status_code=400, detail="This assessment allows only one attempt and has already been submitted.")
    if attempt.status == "EXPIRED":
        raise HTTPException(status_code=400, detail="The deadline for this assessment has passed.")

    if attempt.status == "SENT":
        now = datetime.utcnow()
        attempt.status = "IN_PROGRESS"
        attempt.started_at = now
        attempt.honesty_confirmed_at = now
        app.assessment_status = "IN_PROGRESS"
        await db.commit()
        await db.refresh(attempt)

    return await get_applicant_assessment_view(db, application_id, user_id)


async def autosave_applicant_assessment(
    db: AsyncSession,
    application_id: int,
    user_id: int,
    answers_patch: Dict[str, Dict[str, Any]],
) -> Dict[str, Any]:
    _, attempt, assessment = await _get_owned_attempt(db, application_id, user_id)
    if attempt.status != "IN_PROGRESS":
        raise HTTPException(status_code=400, detail="Assessment is not currently in progress.")

    merged = dict(attempt.answers or {})
    for qid, ans in (answers_patch or {}).items():
        if isinstance(ans, dict):
            merged[str(qid)] = {
                "selected_option": ans.get("selected_option"),
                "text_answer": ans.get("text_answer"),
                "updated_at": datetime.utcnow().isoformat() + "Z",
            }
    attempt.answers = merged
    attempt.updated_at = datetime.utcnow()
    await db.commit()
    return {
        "saved": True,
        "remaining_seconds": _compute_remaining_seconds(attempt, assessment.time_limit_minutes),
        "answered_count": len(merged),
    }


async def submit_applicant_assessment(
    db: AsyncSession,
    application_id: int,
    user_id: int,
    final_answers: Dict[str, Dict[str, Any]],
) -> Dict[str, Any]:
    app, attempt, assessment = await _get_owned_attempt(db, application_id, user_id)
    if attempt.status in ("SUBMITTED", "REVIEWED"):
        raise HTTPException(status_code=400, detail="This assessment has already been submitted.")
    if attempt.status == "EXPIRED":
        raise HTTPException(status_code=400, detail="The assessment deadline has passed.")

    merged = dict(attempt.answers or {})
    for qid, ans in (final_answers or {}).items():
        if isinstance(ans, dict):
            merged[str(qid)] = {
                "selected_option": ans.get("selected_option"),
                "text_answer": ans.get("text_answer"),
                "updated_at": datetime.utcnow().isoformat() + "Z",
            }
    attempt.answers = merged
    attempt.submitted_at = datetime.utcnow()
    attempt.status = "SUBMITTED"

    # Auto-score MCQs & get Gemini-suggested scores for open-ended answers (HR confirms!)
    mcq_score = 0.0
    mcq_max = 0.0
    open_max = 0.0
    open_suggested: Dict[str, Dict[str, Any]] = {}

    for q in (assessment.questions or []):
        qid = str(q.get("id") or "")
        pts = float(q.get("points") or 10.0)
        ans = merged.get(qid) or {}
        if q.get("question_type") == "mcq":
            mcq_max += pts
            corr = q.get("correct_option_index")
            sel = ans.get("selected_option")
            if sel is not None and corr is not None and int(sel) == int(corr):
                mcq_score += pts
        else:
            open_max += pts
            txt = str(ans.get("text_answer") or "").strip()
            sugg = await asyncio.to_thread(
                gemini_service.suggest_open_answer_score,
                question_text=str(q.get("prompt") or ""),
                rubric=str(q.get("rubric") or ""),
                sample_answer=str(q.get("sample_answer") or ""),
                max_points=pts,
                applicant_answer=txt,
                consent_given=True,
            )
            if sugg.ok and isinstance(sugg.data, dict):
                open_suggested[qid] = sugg.data
            else:
                open_suggested[qid] = {
                    "suggested_score": None,
                    "max_points": pts,
                    "rationale": "Pending manual HR scoring.",
                    "confidence": 0.0,
                    "requires_hr_confirmation": True,
                }

    attempt.mcq_score = round(mcq_score, 2)
    attempt.mcq_max = round(mcq_max, 2)
    attempt.open_suggested_scores = open_suggested
    attempt.total_max = round(mcq_max + open_max, 2)
    # Provisional score includes MCQ + suggested open scores only once HR confirms open scores
    if open_max == 0:
        attempt.total_score = round(mcq_score, 2)
        attempt.percentage_score = round((mcq_score / mcq_max) * 100.0, 1) if mcq_max > 0 else 0.0
    else:
        attempt.total_score = round(mcq_score, 2)
        attempt.percentage_score = None  # finalized when HR confirms open-ended scores

    app.assessment_status = "SUBMITTED"

    # NO automatic rejection from assessment — notify HR to review!
    from app.services.status_management_service import transition_application_status
    await transition_application_status(
        db=db,
        application=app,
        new_status="Assessment Completed",
        changed_by=app.candidate_email or "CANDIDATE",
        change_type="auto",
        reason="Applicant submitted the job-specific assessment. Ready for HR review.",
        send_notification=False,
        send_email=False,
    )

    try:
        await create_notification(
            db=db,
            title="Assessment Submitted",
            message=f"{app.candidate_name} completed the job-specific assessment and is ready for HR review.",
            type="assessment",
            target_role="HR",
            sender_role="CANDIDATE",
        )
    except Exception:
        pass

    return {
        "submitted": True,
        "status": "SUBMITTED",
        "message": "Thank you for completing the assessment. Our hiring team will review your answers and update you on the next step.",
    }


async def hr_get_assessment_review(db: AsyncSession, application_id: int) -> Dict[str, Any]:
    app_res = await db.execute(select(JobApplication).where(JobApplication.id == application_id))
    app = app_res.scalar_one_or_none()
    if not app:
        raise HTTPException(status_code=404, detail="Application not found.")

    att_res = await db.execute(select(AssessmentAttempt).where(AssessmentAttempt.application_id == application_id))
    attempt = att_res.scalar_one_or_none()
    if not attempt:
        return {"has_attempt": False, "application_id": application_id}

    assess_res = await db.execute(select(JobAssessment).where(JobAssessment.id == attempt.assessment_id))
    assessment = assess_res.scalar_one_or_none()
    questions_out = []
    answers_map = attempt.answers or {}
    sugg_map = attempt.open_suggested_scores or {}
    conf_map = attempt.open_confirmed_scores or {}

    for q in (assessment.questions or [] if assessment else []):
        qid = str(q.get("id") or "")
        ans = answers_map.get(qid) or {}
        is_mcq = q.get("question_type") == "mcq"
        is_correct = (
            is_mcq
            and ans.get("selected_option") is not None
            and q.get("correct_option_index") is not None
            and int(ans["selected_option"]) == int(q["correct_option_index"])
        )
        questions_out.append({
            **q,
            "applicant_answer": ans,
            "is_correct": is_correct if is_mcq else None,
            "earned_points": float(q.get("points") or 10) if is_correct else (0.0 if is_mcq else None),
            "suggested_scoring": sugg_map.get(qid) if not is_mcq else None,
            "confirmed_scoring": conf_map.get(qid) if not is_mcq else None,
        })

    return {
        "has_attempt": True,
        "attempt_id": attempt.id,
        "application_id": app.id,
        "candidate_name": app.candidate_name,
        "title": assessment.title if assessment else "Assessment",
        "passing_score": assessment.passing_score if assessment else 70.0,
        "status": attempt.status,
        "sent_at": attempt.sent_at.isoformat() if attempt.sent_at else None,
        "deadline_at": attempt.deadline_at.isoformat() if attempt.deadline_at else None,
        "started_at": attempt.started_at.isoformat() if attempt.started_at else None,
        "submitted_at": attempt.submitted_at.isoformat() if attempt.submitted_at else None,
        "mcq_score": attempt.mcq_score,
        "mcq_max": attempt.mcq_max,
        "total_score": attempt.total_score,
        "total_max": attempt.total_max,
        "percentage_score": attempt.percentage_score,
        "hr_notes": attempt.hr_notes,
        "reviewed_by": attempt.reviewed_by,
        "reviewed_at": attempt.reviewed_at.isoformat() if attempt.reviewed_at else None,
        "questions": questions_out,
    }


async def hr_confirm_assessment_review(
    db: AsyncSession,
    application_id: int,
    open_confirmed_scores: Dict[str, Dict[str, Any]],
    hr_notes: Optional[str],
    actor_email: str,
) -> Dict[str, Any]:
    app_res = await db.execute(select(JobApplication).where(JobApplication.id == application_id))
    app = app_res.scalar_one_or_none()
    if not app:
        raise HTTPException(status_code=404, detail="Application not found.")

    att_res = await db.execute(select(AssessmentAttempt).where(AssessmentAttempt.application_id == application_id))
    attempt = att_res.scalar_one_or_none()
    if not attempt:
        raise HTTPException(status_code=404, detail="No assessment attempt found.")

    confirmed_clean: Dict[str, Dict[str, Any]] = {}
    open_earned = 0.0
    for qid, item in (open_confirmed_scores or {}).items():
        max_pts = float(item.get("max_points") or 10.0)
        sc = max(0.0, min(max_pts, float(item.get("score") or 0.0)))
        confirmed_clean[str(qid)] = {
            "score": round(sc, 2),
            "max_points": round(max_pts, 2),
            "hr_comment": str(item.get("hr_comment") or "").strip(),
        }
        open_earned += sc

    attempt.open_confirmed_scores = confirmed_clean
    mcq_earned = float(attempt.mcq_score or 0.0)
    total_max = float(attempt.total_max or 0.0)
    total_earned = round(mcq_earned + open_earned, 2)
    attempt.total_score = total_earned
    attempt.percentage_score = round((total_earned / total_max) * 100.0, 1) if total_max > 0 else 0.0
    attempt.hr_notes = hr_notes
    attempt.reviewed_by = actor_email
    attempt.reviewed_at = datetime.utcnow()
    attempt.status = "REVIEWED"

    app.assessment_status = "REVIEWED"
    from app.services.status_management_service import transition_application_status
    await transition_application_status(
        db=db,
        application=app,
        new_status="Assessment Reviewed",
        changed_by=actor_email,
        change_type="manual",
        reason=hr_notes or "HR reviewed and confirmed assessment scores.",
        send_notification=False,
        send_email=False,
    )
    return await hr_get_assessment_review(db, application_id)
