import logging
from typing import Optional
from sqlalchemy.ext.asyncio import AsyncSession
from app.models.job_application import JobApplication
from app.schemas.job_application_schema import JobApplicationCreate
from app.services.notification_service import create_notification
from app.repositories.job_application_repository import JobApplicationRepository

logger = logging.getLogger(__name__)


def _resolve_application_years(
    explicit_years=None,
    total_months=0,
    work_experiences=None,
    relevance: str = "",
    relevant_experience: str = "",
) -> int:
    if explicit_years is not None:
        try:
            return max(0, int(explicit_years))
        except (TypeError, ValueError):
            pass
    if total_months:
        try:
            if int(total_months) > 0:
                return max(1, (int(total_months) + 6) // 12)
        except (TypeError, ValueError):
            pass
    if isinstance(work_experiences, list) and work_experiences:
        from app.extractors.content.experience_extractor import _compute_merged_experience_months
        merged_months = _compute_merged_experience_months(
            [we for we in work_experiences if isinstance(we, dict)]
        )
        if merged_months > 0:
            return max(1, (merged_months + 6) // 12)
        summed_months = sum(
            int(we.get("duration_months") or 0)
            for we in work_experiences
            if isinstance(we, dict)
        )
        if summed_months > 0:
            return max(1, (summed_months + 6) // 12)
    try:
        import re
        combined = f"{relevance or ''} | {relevant_experience or ''}"
        matches = re.findall(r"(\d+)\+?\s*(?:years?|yrs?)", combined, re.IGNORECASE)
        if matches:
            return max(int(match) for match in matches)
    except Exception:
        pass
    return 0


def _apply_experience_gap_evaluation(data: dict, job_desc) -> None:
    """Ensure minimum experience gaps are computed and flagged on submitted applications."""
    if job_desc:
        from app.services.requirement_confirmation import evaluate_requirements, apply_confirmations
        from app.services.job_matching_service import _normalize_skill
        rows = evaluate_requirements(data, job_desc, _normalize_skill)
        data["requirement_evaluations"] = rows
        resolved = apply_confirmations(data, rows)
        from app.services.requirement_rules import clean_list_items
        data["skills"] = clean_list_items(resolved.get("skills"))
        data["certifications"] = resolved.get("certifications") or None
        confirmed_exp_items = [
            part for r in rows if r["field"] == "experience" and r.get("answer") in ("yes", "some")
            for part in (r.get("requirement"), r.get("details")) if part
        ]
        if confirmed_exp_items:
            existing_rel = str(data.get("relevance") or "").strip()
            rel_parts = [existing_rel] if existing_rel else []
            for part in confirmed_exp_items:
                if str(part).strip() not in rel_parts:
                    rel_parts.append(str(part).strip())
            data["relevance"] = " | ".join(rel_parts)
        data["years_experience"] = resolved.get("years_experience", data.get("years_experience"))
    explicit_years = data.pop("years_experience", None)
    cand_years = _resolve_application_years(
        explicit_years=explicit_years,
        total_months=data.get("total_experience_months") or 0,
        work_experiences=data.get("work_experiences"),
        relevance=data.get("relevance") or "",
        relevant_experience=data.get("relevant_experience") or "",
    )
    if cand_years > 0 and not data.get("total_experience_months"):
        data["total_experience_months"] = cand_years * 12

    if not job_desc:
        return

    from app.services.job_matching_service import calculate_experience_match

    pending_exp = [r for r in data.get("requirement_evaluations", []) if r["field"] == "experience" and r["status"] in ("Not confirmed", "Possible match")]
    if pending_exp:
        data["experience_reason"] = "Not confirmed: Awaiting applicant confirmation of experience requirements."
        data["experience_gaps"] = None
        data["weaknesses"] = [w for w in data.get("weaknesses", []) or [] if "below minimum" not in str(w).lower()]
        return

    job_context = f"{getattr(job_desc, 'description', '') or ''} {getattr(job_desc, 'skills_requirements', '') or ''}"
    exp_res = calculate_experience_match(
        cand_years,
        job_context,
        getattr(job_desc, "experience_requirements", None),
    )
    req_yrs = exp_res.get("required_years", 0) or 0
    if exp_res.get("below_minimum") and req_yrs > 0:
        gap_yrs = exp_res.get("gap_years", max(0, req_yrs - cand_years))
        gap_msg = (
            f"Gap reported: experience below minimum — Required: {req_yrs} yrs | "
            f"Candidate: {cand_years} yr{'s' if cand_years != 1 else ''} "
            f"({gap_yrs} yr{'s' if gap_yrs != 1 else ''} short)"
        )
        data["experience_gaps"] = gap_msg
        if not data.get("experience_reason") or "below minimum" not in str(data.get("experience_reason")).lower():
            data["experience_reason"] = exp_res["reason"]

        weaknesses = list(data.get("weaknesses") or [])
        short_note = (
            f"Gap reported: experience below minimum ({cand_years} yr{'s' if cand_years != 1 else ''} "
            f"vs {req_yrs} yr{'s' if req_yrs != 1 else ''} required)."
        )
        if not any("below minimum" in str(w).lower() for w in weaknesses):
            data["weaknesses"] = [short_note] + weaknesses
    elif data.get("experience_gaps") == "":
        data["experience_gaps"] = None


def _sanitize_application_payload(data: dict) -> None:
    """
    Strip standalone no-value markers ('None', 'N/A', 'wala', '-', etc.) from
    applicant-supplied resume/profile fields before persistence and gap checks.
    """
    from app.services.requirement_rules import clean_list_items, normalize_requirement_text

    if "skills" in data:
        if isinstance(data["skills"], list):
            data["skills"] = clean_list_items(data["skills"])
        elif isinstance(data["skills"], str):
            cleaned_skills = clean_list_items(data["skills"])
            data["skills"] = cleaned_skills

    for text_field in (
        "company",
        "job_title",
        "relevance",
        "degree",
        "college",
        "highest_educational_attainment",
        "certifications",
        "candidate_certifications",
    ):
        if text_field in data and data[text_field] is not None:
            data[text_field] = normalize_requirement_text(data[text_field])


def _resume_data_from_application(app: JobApplication) -> dict:
    from app.services.requirement_rules import clean_list_items, normalize_requirement_text

    cleaned_skills = clean_list_items(app.skills or [])
    skills_text = " | ".join(cleaned_skills)

    exp_parts = []
    app_title = normalize_requirement_text(app.job_title)
    app_company = normalize_requirement_text(app.company)
    if app_title or app_company:
        exp_parts.append(f"{app_title} at {app_company}" if (app_title and app_company) else (app_title or app_company))
    cleaned_work_exps = []
    if getattr(app, "work_experiences", None) and isinstance(app.work_experiences, list):
        for we in app.work_experiences:
            if isinstance(we, dict):
                r_title = normalize_requirement_text(we.get("job_title") or we.get("role") or we.get("title")) or ""
                r_comp = normalize_requirement_text(we.get("company_name") or we.get("company")) or ""
                if r_title or r_comp:
                    cleaned_work_exps.append(we)
                    entry_str = f"{r_title} at {r_comp}" if (r_title and r_comp) else (r_title or r_comp)
                    if entry_str not in exp_parts:
                        exp_parts.append(entry_str)
                elif we.get("responsibilities") or we.get("description"):
                    cleaned_work_exps.append(we)
    rel_exp = normalize_requirement_text(app.relevant_experience)
    if rel_exp and rel_exp not in exp_parts:
        exp_parts.append(rel_exp)

    experience_text = " | ".join(part for part in exp_parts if part)

    years_experience = _resolve_application_years(
        explicit_years=getattr(app, "years_experience", None),
        total_months=getattr(app, "total_experience_months", 0) or 0,
        work_experiences=cleaned_work_exps or getattr(app, "work_experiences", None),
        relevance=normalize_requirement_text(app.relevance) or "",
        relevant_experience=rel_exp or "",
    )

    degree = normalize_requirement_text(app.degree) or normalize_requirement_text(getattr(app, "candidate_degree", None)) or ""
    college = normalize_requirement_text(app.college) or ""
    highest_edu = normalize_requirement_text(getattr(app, "highest_educational_attainment", None)) or degree
    certs = normalize_requirement_text(getattr(app, "certifications", None)) or normalize_requirement_text(getattr(app, "candidate_certifications", None)) or ""

    return {
        "id": app.id,
        "application_id": app.id,
        "fullname": app.candidate_name,
        "email": app.candidate_email,
        "phone": app.phone or "",
        "location": app.location or "",
        "job_title": app_title or "",
        "skills": skills_text,
        "skills_list": cleaned_skills,
        "clarification_responses": getattr(app, "clarification_responses", None) or [],
        "experience": experience_text,
        "work_experiences": cleaned_work_exps,
        "total_experience_months": getattr(app, "total_experience_months", 0) or 0,
        "years_experience": years_experience,
        "education": " - ".join(part for part in [degree, college] if part),
        "degree": degree,
        "college": college,
        "highest_degree": degree,
        "highest_educational_attainment": highest_edu,
        "education_entries": getattr(app, "education_entries", []) or [],
        "certifications": certs,
        "candidate_certifications": certs,
        "ai_summary": getattr(app, "ai_summary", None) or "",
        "completeness_score": getattr(app, "completeness_score", None),
    }


def _needs_analysis_enrichment(app: JobApplication) -> bool:
    return any([
        app.skills_score is None,
        app.experience_score is None,
        app.education_score is None,
        not app.skills_reason,
        not app.experience_reason,
        not app.education_reason,
        not app.matched_skills and not app.missing_skills,
        not app.recommendations,
    ])


_pending_analyses = set()
_supabase_file_cache = {"files": [], "timestamp": 0.0}
_local_file_cache = {"files": [], "timestamp": 0.0}

def _apply_transient_analysis(app: JobApplication):
    """
    Check if analysis fields are missing for older records.
    Instead of calculating synchronously, dispatch a background task to process it.
    Deduplicates tasks to avoid queue flooding.
    """
    if not app.job or not _needs_analysis_enrichment(app):
        return

    if app.id in _pending_analyses:
        return

    _pending_analyses.add(app.id)
    try:
        from app.tasks import analyze_application_task
        analyze_application_task.delay(app.id)
    except Exception as e:
        _pending_analyses.discard(app.id)
        print(f"WARNING: Failed to dispatch background analysis for {app.id}: {e}")


def _get_cached_supabase_files(allow_network: bool = True):
    import time
    now = time.time()
    if (now - _supabase_file_cache["timestamp"]) < 60:
        return _supabase_file_cache["files"]
    if not allow_network:
        return _supabase_file_cache["files"]

    _supabase_file_cache["timestamp"] = now
    try:
        from app.utils.supabase_storage import _get_client, SUPABASE_BUCKET
        client = _get_client()
        files = client.storage.from_(SUPABASE_BUCKET).list("resumes")

        all_files = []
        for item in files:
            if item.get("id") is None:
                folder_name = item.get("name", "")
                try:
                    sub_files = client.storage.from_(SUPABASE_BUCKET).list(f"resumes/{folder_name}")
                    for sf in sub_files:
                        if sf.get("id"):
                            all_files.append((f"resumes/{folder_name}/{sf['name']}", sf["name"].lower()))
                except Exception:
                    pass
            else:
                all_files.append((f"resumes/{item['name']}", item["name"].lower()))

        _supabase_file_cache["files"] = all_files
        return all_files
    except Exception:
        return _supabase_file_cache["files"]


def _get_cached_local_files():
    import os
    import re
    import time

    now = time.time()
    if (now - _local_file_cache["timestamp"]) < 60:
        return _local_file_cache["files"]

    _local_file_cache["timestamp"] = now
    upload_dir = "uploads/resumes"
    if not os.path.exists(upload_dir):
        _local_file_cache["files"] = []
        return []

    parsed = []
    try:
        for filename in os.listdir(upload_dir):
            match = re.match(r'^(\d+)_', filename)
            ts = int(match.group(1)) if match else -1
            parsed.append((filename, filename.lower(), ts))
    except Exception as e:
        print(f"WARNING: Error while listing local resumes: {e}")

    _local_file_cache["files"] = parsed
    return parsed


def _enrich_resume_url(app: JobApplication, allow_network: bool = True):
    if app.resume_url:
        return

    import re

    name_parts = [p.lower() for p in re.split(r'\W+', app.candidate_name or "") if p]
    if not name_parts:
        return

    # 1. Try cached Supabase Storage files without per-row network storms
    all_files = _get_cached_supabase_files(allow_network=allow_network)
    if all_files:
        try:
            best_match = None
            best_time = -1

            for storage_path, filename_lower in all_files:
                if all(part in filename_lower for part in name_parts):
                    base_name = filename_lower.rsplit("/", 1)[-1]
                    match = re.match(r'^(\d+)_', base_name)
                    if match:
                        ts = int(match.group(1))
                        if ts > best_time:
                            best_time = ts
                            best_match = storage_path
                    elif not best_match:
                        best_match = storage_path

            if best_match:
                from app.utils.supabase_storage import _get_client, SUPABASE_BUCKET
                client = _get_client()
                public_url = client.storage.from_(SUPABASE_BUCKET).get_public_url(best_match)
                app.resume_url = public_url
                return
        except Exception as e:
            print(f"WARNING: Supabase resume lookup failed, trying local: {e}")

    # 2. Fallback: cached local filesystem entries
    local_files = _get_cached_local_files()
    best_match = None
    best_time = -1
    for filename, filename_lower, ts in local_files:
        if all(part in filename_lower for part in name_parts):
            if ts > best_time:
                best_time = ts
                best_match = filename
            elif not best_match:
                best_match = filename

    if best_match:
        app.resume_url = f"/uploads/resumes/{best_match}"


def _enrich_applications(apps: list[JobApplication], bulk_mode: bool = False) -> list[JobApplication]:
    # Never block bulk HR Dashboard list fetches with per-row Supabase/local scans,
    # mass Celery task queueing, or synchronous spaCy/regex extraction across 500+ rows.
    is_heavy_batch = bulk_mode or len(apps) > 25
    if is_heavy_batch:
        return apps

    for app in apps:
        _apply_transient_analysis(app)
        _enrich_resume_url(app, allow_network=True)
        if not getattr(app, "work_experiences", None):
            exp_source = app.relevant_experience or app.relevance or ""
            if exp_source and len(exp_source.strip()) > 5:
                try:
                    from app.extractors.content.experience_extractor import extract_structured_experience
                    structured = extract_structured_experience(exp_source)
                    if structured.get("work_experiences"):
                        app.work_experiences = structured["work_experiences"]
                        app.total_experience_months = structured.get("total_experience_months", 0)
                except Exception:
                    pass

        if not getattr(app, "education_entries", None):
            edu_source = " \n ".join(part for part in [app.candidate_degree, app.degree, app.college] if part)
            if edu_source and len(edu_source.strip()) > 3:
                try:
                    from app.extractors.content.education_extractor import extract_structured_education
                    structured_edu = extract_structured_education(edu_source)
                    if structured_edu.get("education_entries"):
                        app.education_entries = structured_edu["education_entries"]
                        app.highest_educational_attainment = structured_edu.get("highest_educational_attainment")
                except Exception:
                    pass
    return apps

async def resolve_application_notification_email(
    db: AsyncSession,
    application: JobApplication,
) -> Optional[str]:
    """
    Resolve the notification email for an application.
    The login email of the linked user account (user_id) is always the account identity
    and notification target. Falls back to candidate_email only when unlinked.
    """
    app_uid = getattr(application, "user_id", None)
    if app_uid:
        try:
            from sqlalchemy import select
            from app.models.user import User
            res = await db.execute(select(User.email).where(User.id == app_uid))
            account_email = res.scalar_one_or_none()
            if account_email:
                return account_email.strip()
        except Exception as e:
            logger.debug(f"Could not resolve account email for user_id={app_uid}: {e}")
    return getattr(application, "candidate_email", None)


async def _get_candidate_apps_for_job(
    db: AsyncSession,
    db_job_id: int,
    *,
    user_id: Optional[int] = None,
    candidate_email: Optional[str] = None,
) -> list[JobApplication]:
    """Return all applications by this candidate for `db_job_id`, ordered newest first."""
    if not db_job_id:
        return []

    from sqlalchemy import and_, func, or_, select
    from sqlalchemy.orm import selectinload
    from app.models.user import User
    from app.services.retention_service import compute_email_hash

    resolved_uid = int(user_id) if user_id else None
    norm_email = (candidate_email or "").strip().lower()
    if not resolved_uid and norm_email:
        if norm_email.isdigit():
            resolved_uid = int(norm_email)
            norm_email = ""
        else:
            u_res = await db.execute(select(User.id).where(func.lower(User.email) == norm_email))
            matched_uid = u_res.scalar_one_or_none()
            if matched_uid is not None:
                resolved_uid = int(matched_uid)
    elif resolved_uid and not norm_email:
        u_res = await db.execute(select(User.email).where(User.id == resolved_uid))
        acct_email = u_res.scalar_one_or_none()
        if acct_email:
            norm_email = acct_email.strip().lower()

    conds = []
    if resolved_uid is not None:
        conds.append(JobApplication.user_id == resolved_uid)
    if norm_email:
        ehash = compute_email_hash(norm_email)
        conds.append(
            and_(
                JobApplication.user_id.is_(None),
                func.lower(JobApplication.candidate_email) == norm_email,
            )
        )
        if ehash:
            conds.append(
                and_(
                    JobApplication.user_id.is_(None),
                    JobApplication.email_hash == ehash,
                )
            )

    if not conds:
        return []

    res = await db.execute(
        select(JobApplication)
        .options(selectinload(JobApplication.job))
        .where(JobApplication.job_id == db_job_id, or_(*conds))
        .order_by(JobApplication.created_at.desc())
    )
    return list(res.scalars().all())


def _to_naive_utc_dt(dt):
    from datetime import datetime, timezone
    if dt is None or not isinstance(dt, datetime):
        return None
    if dt.tzinfo is not None:
        return dt.astimezone(timezone.utc).replace(tzinfo=None)
    return dt


def _format_human_date(dt) -> str:
    return f"{dt.strftime('%b')} {dt.day}, {dt.year}"


def _not_selected_decision_timestamp(app: JobApplication):
    return _to_naive_utc_dt(
        getattr(app, "resolved_at", None)
        or getattr(app, "hr_decision_at", None)
        or getattr(app, "updated_at", None)
        or getattr(app, "created_at", None)
    )


def build_not_selected_cooldown_info(
    app: Optional[JobApplication],
    cooldown_days: int,
    *,
    job_title: Optional[str] = None,
    now=None,
) -> Optional[dict]:
    """
    Build structured reapplication cooldown metadata when `app` has canonical status
    'Not Selected' and is still within `cooldown_days` (default 90 days = 3 months).
    Returns None if not blocked.
    """
    import math
    from datetime import datetime, timedelta
    from app.services.status_management_service import is_not_selected_status

    if app is None or not cooldown_days or int(cooldown_days) <= 0:
        return None
    if not is_not_selected_status(getattr(app, "status", None)):
        return None

    decision_dt = _not_selected_decision_timestamp(app)
    if decision_dt is None:
        return None

    now_dt = _to_naive_utc_dt(now) or datetime.utcnow()
    days_int = int(cooldown_days)
    eligible_dt = decision_dt + timedelta(days=days_int)
    if now_dt >= eligible_dt:
        return None

    remaining_seconds = max(1.0, (eligible_dt - now_dt).total_seconds())
    remaining_days = max(1, math.ceil(remaining_seconds / 86400.0))

    months_val = days_int // 30 if days_int >= 30 and days_int % 30 == 0 else None
    if months_val is not None:
        period_label = f"{months_val} month{'s' if months_val != 1 else ''}"
    else:
        period_label = f"{days_int} day{'s' if days_int != 1 else ''}"

    loaded_job = getattr(app, "__dict__", {}).get("job")
    resolved_title = (
        (job_title or "").strip()
        or (getattr(loaded_job, "job_title", None) or "").strip()
        or (getattr(app, "job_title", None) or "").strip()
        or None
    )
    role_phrase = resolved_title or "this position"
    decided_label = _format_human_date(decision_dt)
    eligible_label = _format_human_date(eligible_dt)

    message = (
        f"You were previously not selected for {role_phrase} on {decided_label}. "
        f"You cannot reapply for this position within {period_label} of that decision. "
        f"You may reapply starting {eligible_label} "
        f"({remaining_days} day{'s' if remaining_days != 1 else ''} remaining)."
    )

    return {
        "blocked": True,
        "code": "REAPPLICATION_COOLDOWN",
        "application_id": getattr(app, "id", None),
        "job_id": getattr(app, "job_id", None),
        "job_title": resolved_title,
        "status": "Not Selected",
        "cooldown_days": days_int,
        "cooldown_months": months_val,
        "period_label": period_label,
        "decided_at": decision_dt.isoformat(),
        "eligible_at": eligible_dt.isoformat(),
        "remaining_days": remaining_days,
        "message": message,
    }


async def get_not_selected_cooldown_status(
    db: AsyncSession,
    db_job_id: int,
    *,
    user_id: Optional[int] = None,
    candidate_email: Optional[str] = None,
    job_title: Optional[str] = None,
) -> Optional[dict]:
    """
    Check whether the candidate is within the reapplication waiting period (default 3 months / 90 days)
    following a 'Not Selected' decision for `db_job_id`. Returns structured info if blocked, else None.
    """
    if not db_job_id:
        return None
    from app.services.system_config_service import system_config_service
    from app.services.status_management_service import is_not_selected_status

    cooldown_days = await system_config_service.get_reapplication_cooldown_days(db)
    if not cooldown_days or cooldown_days <= 0:
        return None

    apps = await _get_candidate_apps_for_job(
        db, db_job_id, user_id=user_id, candidate_email=candidate_email
    )
    not_selected_apps = [a for a in apps if is_not_selected_status(getattr(a, "status", None))]
    if not not_selected_apps:
        return None

    from datetime import datetime
    latest_ns = max(
        not_selected_apps,
        key=lambda a: _not_selected_decision_timestamp(a) or datetime.min,
    )
    return build_not_selected_cooldown_info(latest_ns, cooldown_days, job_title=job_title)


async def get_candidate_not_selected_cooldowns(
    db: AsyncSession,
    *,
    user_id: Optional[int] = None,
    candidate_email: Optional[str] = None,
) -> dict[int, dict]:
    """
    Batch lookup returning `{job_pk: cooldown_info}` for every job where the candidate
    was marked 'Not Selected' and is currently within the reapplication cooldown window.
    """
    from datetime import datetime
    from sqlalchemy import and_, func, or_, select
    from sqlalchemy.orm import selectinload
    from app.models.user import User
    from app.services.retention_service import compute_email_hash
    from app.services.status_management_service import is_not_selected_status, is_withdrawn_status
    from app.services.system_config_service import system_config_service

    cooldown_days = await system_config_service.get_reapplication_cooldown_days(db)
    if not cooldown_days or cooldown_days <= 0:
        return {}

    resolved_uid = int(user_id) if user_id else None
    norm_email = (candidate_email or "").strip().lower()
    if resolved_uid and not norm_email:
        u_res = await db.execute(select(User.email).where(User.id == resolved_uid))
        acct_email = u_res.scalar_one_or_none()
        if acct_email:
            norm_email = acct_email.strip().lower()
    elif not resolved_uid and norm_email:
        u_res = await db.execute(select(User.id).where(func.lower(User.email) == norm_email))
        matched_uid = u_res.scalar_one_or_none()
        if matched_uid is not None:
            resolved_uid = int(matched_uid)

    conds = []
    if resolved_uid is not None:
        conds.append(JobApplication.user_id == resolved_uid)
    if norm_email:
        ehash = compute_email_hash(norm_email)
        conds.append(
            and_(
                JobApplication.user_id.is_(None),
                func.lower(JobApplication.candidate_email) == norm_email,
            )
        )
        if ehash:
            conds.append(
                and_(
                    JobApplication.user_id.is_(None),
                    JobApplication.email_hash == ehash,
                )
            )

    if not conds:
        return {}

    res = await db.execute(
        select(JobApplication)
        .options(selectinload(JobApplication.job))
        .where(or_(*conds))
        .order_by(JobApplication.created_at.desc())
    )
    apps = list(res.scalars().all())
    if not apps:
        return {}

    active_or_hired_jobs = {
        int(a.job_id)
        for a in apps
        if getattr(a, "job_id", None) is not None
        and not is_withdrawn_status(getattr(a, "status", None))
        and not is_not_selected_status(getattr(a, "status", None))
    }

    latest_ns_by_job: dict[int, JobApplication] = {}
    for a in apps:
        jpk = getattr(a, "job_id", None)
        if jpk is None or int(jpk) in active_or_hired_jobs:
            continue
        if not is_not_selected_status(getattr(a, "status", None)):
            continue
        prev = latest_ns_by_job.get(int(jpk))
        if prev is None or (
            (_not_selected_decision_timestamp(a) or datetime.min)
            > (_not_selected_decision_timestamp(prev) or datetime.min)
        ):
            latest_ns_by_job[int(jpk)] = a

    out: dict[int, dict] = {}
    for jpk, ns_app in latest_ns_by_job.items():
        info = build_not_selected_cooldown_info(ns_app, cooldown_days)
        if info:
            out[jpk] = info
    return out


async def check_duplicate(
    db: AsyncSession,
    db_job_id: int,
    candidate_email: str,
    user_id: Optional[int] = None,
) -> Optional[JobApplication]:
    """
    Check if an applicant has an existing active/blocking duplicate application for a specific job
    (by user_id first, then email). Withdrawn and Not Selected applications do NOT count as active
    duplicates — Not Selected is governed separately by the 3-month reapplication cooldown.
    """
    if not db_job_id:
        return None
    from app.services.status_management_service import is_not_selected_status, is_withdrawn_status

    apps = await _get_candidate_apps_for_job(
        db, db_job_id, user_id=user_id, candidate_email=candidate_email
    )
    for app in apps:
        st = getattr(app, "status", None)
        if is_withdrawn_status(st) or is_not_selected_status(st):
            continue
        return app
    return None


async def create_job_application(
    db: AsyncSession, 
    application_in: JobApplicationCreate, 
    db_job_id: int,
    duplicate_policy: Optional[str] = None,
    current_user: Optional[dict] = None,
):
    """Create a new job application or handle duplicates according to policy (block or version)."""
    # Resolve authenticated candidate user_id and login email
    is_imported = (getattr(application_in, "source", None) or "Online").strip().lower() == "imported"
    auth_user_id: Optional[int] = None
    account_email: Optional[str] = None

    if not is_imported:
        if current_user and (current_user.get("role") or "CANDIDATE").upper() == "CANDIDATE":
            auth_user_id = current_user.get("id")
            account_email = (current_user.get("sub") or current_user.get("email") or "").strip() or None
        if not auth_user_id:
            auth_user_id = getattr(application_in, "user_id", None) or getattr(application_in, "applicant_id", None)

        if auth_user_id and not account_email:
            try:
                from sqlalchemy import select
                from app.models.user import User
                u_res = await db.execute(select(User.email).where(User.id == auth_user_id))
                account_email = u_res.scalar_one_or_none()
            except Exception:
                account_email = None

        # Candidate Identity Ownership Gate: prevent submitting another individual's name via direct API
        if auth_user_id:
            from app.services import resume_ownership_service
            reg_user = await resume_ownership_service.get_registered_user(db, int(auth_user_id))
            if reg_user:
                names_to_verify = []
                cand_name_in = (getattr(application_in, "candidate_name", None) or "").strip()
                if cand_name_in:
                    names_to_verify.append(cand_name_in)
                snap = getattr(application_in, "form_snapshot", None)
                if isinstance(snap, dict):
                    snap_name = str((snap.get("personal_info") or {}).get("full_name") or "").strip()
                    if snap_name and snap_name not in names_to_verify:
                        names_to_verify.append(snap_name)
                for submitted_name in names_to_verify:
                    name_check = await resume_ownership_service.validate_submitted_name_ownership(
                        registered_name=getattr(reg_user, "fullname", "") or "",
                        submitted_name=submitted_name,
                        registered_email=getattr(reg_user, "email", "") or "",
                        registered_phone=getattr(reg_user, "phone", "") or "",
                    )
                    resume_ownership_service.raise_for_ownership_failure(name_check)

    # ── Duplicate Detection (REQ: Limit / TC-RES-016) ───────────────────────────
    # Withdrawn and Not Selected applications do NOT count as active duplicates;
    # Not Selected applications are instead governed by the 3-month reapplication cooldown below.
    existing_app = await check_duplicate(
        db,
        db_job_id,
        account_email or application_in.candidate_email or "",
        user_id=auth_user_id,
    )
    job_desc = None
    try:
        from app.repositories.job_description_repository import JobDescriptionRepository
        job_desc = await JobDescriptionRepository.get_by_id(db, db_job_id)
    except Exception:
        job_desc = None

    if existing_app:
        policy = (duplicate_policy or "block").lower().strip()
        if policy == "block":
            from fastapi import HTTPException, status
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Duplicate application: An application for this role has already been submitted by {account_email or application_in.candidate_email}."
            )
        elif policy == "version":
            # Update/version existing record without creating double records
            from datetime import datetime
            ev_version = None
            derived_version = {}
            if not is_imported and job_desc is not None:
                from app.services.eligibility_flow_service import verify_server_submit_gate
                ev_version, derived_version = await verify_server_submit_gate(
                    db,
                    user_id=auth_user_id,
                    account_email=account_email,
                    job=job_desc,
                    application_in=application_in,
                    existing_application_id=existing_app.id,
                )
            data = application_in.model_dump()
            if 'job_id' in data:
                del data['job_id']
            if auth_user_id:
                data['user_id'] = auth_user_id
            _sanitize_application_payload(data)
            _apply_experience_gap_evaluation(data, job_desc)
            if derived_version:
                for dk, dv in derived_version.items():
                    if dv is not None or dk in ("eligibility_flag", "below_minimum_acknowledged_at"):
                        data[dk] = dv
            valid_cols = set(JobApplication.__table__.columns.keys())
            for k, v in data.items():
                if (v is not None or k in ("eligibility_flag", "below_minimum_acknowledged_at")) and k in valid_cols:
                    setattr(existing_app, k, v)
            existing_app.updated_at = datetime.utcnow()
            updated_app = await JobApplicationRepository.update(db, existing_app)
            if ev_version is not None:
                ev_version.application_id = updated_app.id
                await db.commit()
            try:
                from app.tasks import analyze_application_task
                analyze_application_task.delay(updated_app.id)
            except Exception as task_err:
                logger.warning(f"Failed to dispatch background task for versioned app: {task_err}")
            return updated_app
        else:
            from fastapi import HTTPException, status
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Duplicate application: An application for this role has already been submitted by {account_email or application_in.candidate_email}."
            )

    # ── Active Applications Limit Check (REQ081 & REQ082) ───────────────────
    # Resolved applications (Passed, Not Selected, Withdrawn) do NOT count toward the limit;
    # On Hold still counts as active.
    try:
        from app.services.system_config_service import system_config_service
        from app.services.retention_service import is_application_active, compute_email_hash
        max_active = await system_config_service.get_max_active_applications(db)
        if auth_user_id:
            candidate_apps = await JobApplicationRepository.get_by_user_id(
                db, auth_user_id, fallback_email=account_email
            )
        else:
            candidate_apps = await JobApplicationRepository.get_by_email(db, application_in.candidate_email)
        active_apps = [
            a for a in candidate_apps
            if is_application_active(getattr(a, 'status', None))
        ]
        if len(active_apps) >= max_active:
            from fastapi import HTTPException, status
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Active application limit reached: You currently have {len(active_apps)} active applications (maximum allowed: {max_active}). You cannot submit a new application until one of your active applications is resolved or withdrawn."
            )

        # Not Selected reapplication cooldown (default 90 days = 3 months; configurable in System Settings)
        if not is_imported:
            cooldown_info = await get_not_selected_cooldown_status(
                db,
                db_job_id,
                user_id=auth_user_id,
                candidate_email=account_email or application_in.candidate_email,
                job_title=getattr(job_desc, "job_title", None) if job_desc else None,
            )
            if cooldown_info:
                from fastapi import HTTPException, status
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=cooldown_info["message"],
                )
    except HTTPException:
        raise
    except Exception as limit_err:
        logger.warning(f"Error checking active applications limit: {limit_err}")

    data = application_in.model_dump()

    # Remove job_id and virtual applicant_id from data as we'll pass the internal ID
    if 'job_id' in data:
        del data['job_id']
    if 'applicant_id' in data:
        del data['applicant_id']

    submitted_email = (application_in.candidate_email or "").strip()
    explicit_contact = (getattr(application_in, "contact_email", None) or "").strip() or None
    explicit_resume_email = (getattr(application_in, "resume_email", None) or "").strip() or None

    if auth_user_id:
        data["user_id"] = auth_user_id
        if not explicit_resume_email and account_email and submitted_email and submitted_email.lower() != account_email.lower():
            explicit_resume_email = submitted_email
        data["resume_email"] = explicit_resume_email
        chosen_contact = explicit_contact or submitted_email or account_email
        data["contact_email"] = chosen_contact
        data["candidate_email"] = account_email or submitted_email
    else:
        data["contact_email"] = explicit_contact or submitted_email
        data["resume_email"] = explicit_resume_email

    _sanitize_application_payload(data)
    _apply_experience_gap_evaluation(data, job_desc)

    # ── Phase 3: Server Submit Gate (Soft Eligibility Check + Hash + Below-Minimum Acknowledgement) ──
    # Online submissions require a stored EligibilityEvaluation whose inputs_hash matches the
    # submitted form_snapshot + followup_answers, plus server-recorded acknowledgement timestamp
    # when below threshold. HR physical/walk-in imports (source='Imported') remain exempt.
    verified_ev = None
    if not is_imported and job_desc is not None:
        from app.services.eligibility_flow_service import verify_server_submit_gate
        verified_ev, derived_fields = await verify_server_submit_gate(
            db,
            user_id=auth_user_id,
            account_email=account_email,
            job=job_desc,
            application_in=application_in,
        )
        for dk, dv in derived_fields.items():
            if dv is not None or dk in ("eligibility_flag", "below_minimum_acknowledged_at"):
                data[dk] = dv

    from app.services.retention_service import compute_email_hash
    from app.services.job_description_service import (
        finalize_slot_warnings_and_autoclose,
        release_job_application_slot,
        reserve_job_application_slot_atomic,
    )
    data["email_hash"] = compute_email_hash(account_email or data.get("candidate_email") or submitted_email)

    # ── Phase 5: Atomic DB-layer slot reservation (prevents concurrent race past max_applications or closing_at) ──
    await reserve_job_application_slot_atomic(db, db_job_id)

    try:
        # Create the application via repository
        new_application = await JobApplicationRepository.create(db, {
            "job_id": db_job_id,
            **data
        })
    except Exception:
        await release_job_application_slot(db, db_job_id)
        raise

    if verified_ev is not None and new_application is not None:
        verified_ev.application_id = new_application.id
        await db.commit()

    # Sync exact count & fire 80%-cap HR warning or immediate cap_reached auto-close
    try:
        await finalize_slot_warnings_and_autoclose(db, db_job_id)
    except Exception as autoclose_err:
        logger.warning("Post-submit auto-close/warning check failed for job_pk=%s: %s", db_job_id, autoclose_err)

    # Trigger notifications (always send candidate notifications to account login email!)
    notification_target_email = account_email or application_in.candidate_email
    try:
        # Resolve the exact job title of the position applied for
        applied_job_title = getattr(job_desc, "job_title", None) if job_desc else None
        if not applied_job_title:
            try:
                app_dict = getattr(new_application, "__dict__", {})
                if "job" in app_dict and app_dict["job"] and getattr(app_dict["job"], "job_title", None):
                    applied_job_title = app_dict["job"].job_title
            except Exception:
                pass

        if not applied_job_title:
            applied_job_title = getattr(application_in, "job_title", None) or "the position"

        # 1. Alert HR team
        await create_notification(
            db=db,
            title="New Application Submitted",
            message=f"{application_in.candidate_name} applied for {applied_job_title}.",
            type="application",
            target_role="HR",
            sender_role="CANDIDATE"
        )
        # 2. Alert Admin team
        await create_notification(
            db=db,
            title="New Application Submitted",
            message=f"{application_in.candidate_name} applied for {applied_job_title}.",
            type="application",
            target_role="ADMIN",
            sender_role="CANDIDATE"
        )
        # 3. Personal confirmation for Candidate (to login/account email)
        if notification_target_email:
            await create_notification(
                db=db,
                title="Application Submitted",
                message=f"You successfully applied for {applied_job_title}.",
                type="application",
                target_role="CANDIDATE",
                target_email=notification_target_email,
                sender_role="SYSTEM"
            )
    except Exception as notif_err:
        print(f"WARNING: Notification failed but application saved: {notif_err}")
    # Trigger background AI analysis
    try:
        import asyncio
        from app.tasks import analyze_application_task
        analyze_application_task.delay(new_application.id)
        print(f"DEBUG: Dispatched background AI analysis task for application {new_application.id}")
    except Exception as task_err:
        print(f"WARNING: Failed to dispatch background task: {task_err}")

    return new_application


def serialize_application_summary(app: JobApplication) -> dict:
    """Project a JobApplication ORM instance into a lightweight JSON dict for large dashboard lists."""
    job_obj = getattr(app, "job", None)
    return {
        "id": app.id,
        "job_id": app.job_id,
        "user_id": getattr(app, "user_id", None),
        "applicant_id": getattr(app, "user_id", None),
        "candidate_name": app.candidate_name,
        "candidate_email": app.candidate_email,
        "resume_email": getattr(app, "resume_email", None),
        "contact_email": getattr(app, "contact_email", None) or app.candidate_email,
        "phone": app.phone,
        "location": app.location,
        "job_title": app.job_title,
        "company": app.company,
        "skills": app.skills or [],
        "match_score": app.match_score,
        "skills_score": app.skills_score,
        "experience_score": app.experience_score,
        "education_score": app.education_score,
        "certifications_score": app.certifications_score,
        "completeness_score": getattr(app, "completeness_score", None),
        "applied_weights": getattr(app, "applied_weights", None),
        "profile_image_url": app.profile_image_url,
        "resume_url": app.resume_url,
        "matched_skills": app.matched_skills or [],
        "missing_skills": app.missing_skills or [],
        "clarification_responses": getattr(app, "clarification_responses", None) or [],
        "requirement_evaluations": getattr(app, "requirement_evaluations", None) or [],
        "total_experience_months": app.total_experience_months,
        "highest_educational_attainment": app.highest_educational_attainment,
        "experience_gaps": app.experience_gaps,
        "ai_powered": bool(app.ai_powered),
        "eligibility_evaluation_id": getattr(app, "eligibility_evaluation_id", None),
        "below_minimum_proceeded": bool(getattr(app, "below_minimum_proceeded", False)),
        "below_minimum_acknowledged_at": (
            app.below_minimum_acknowledged_at.isoformat()
            if getattr(app, "below_minimum_acknowledged_at", None)
            else None
        ),
        "eligibility_flag": getattr(app, "eligibility_flag", None),
        "status": app.status,
        "created_at": app.created_at.isoformat() if app.created_at else None,
        "updated_at": app.updated_at.isoformat() if app.updated_at else None,
        "job": (
            {
                "id": job_obj.id,
                "job_title": job_obj.job_title,
                "location": job_obj.location,
                "department": job_obj.department,
            }
            if job_obj
            else None
        ),
    }


async def _build_recommended_positions(
    db: AsyncSession,
    app: JobApplication,
    other_apps: list[dict],
    limit: int = 5,
) -> list[dict]:
    """
    Evaluate the candidate's profile against other active job postings and return
    top-matching positions based on the automated ATS analysis.
    """
    from app.repositories.job_description_repository import JobDescriptionRepository
    from app.services.job_matching_service import calculate_match_score, get_current_matching_config

    active_jobs = await JobDescriptionRepository.get_all_active(db, include_inactive=False)
    if not active_jobs:
        return []

    matching_config = None
    try:
        from app.services.system_config_service import get_matching_parameters
        matching_config = await get_matching_parameters(db)
    except Exception:
        matching_config = get_current_matching_config()

    resume_data = _resume_data_from_application(app)
    other_by_job_id = {oa["job_id"]: oa for oa in other_apps if oa.get("job_id") is not None}

    recommendations: list[dict] = []
    for job in active_jobs:
        if job.id == app.job_id:
            continue

        match_res = calculate_match_score(
            resume_data,
            job,
            use_ai=False,
            matching_config=matching_config,
            log_prediction=False,
        )
        match_pct = float(match_res.get("match_percentage") or 0.0)
        skills_sc = float(match_res.get("skills_score") or 0.0)
        exp_sc = float(match_res.get("experience_score") or 0.0)

        if not match_res.get("meets_threshold") or (skills_sc <= 0 and exp_sc <= 10.0):
            continue

        matched_skills = match_res.get("matched_skills") or []
        strengths = match_res.get("strengths") or []
        rel_summary = match_res.get("experience_relevance_summary") or ""
        reason_parts = []
        if matched_skills:
            reason_parts.append(f"Matched skills: {', '.join(matched_skills[:4])}")
        if exp_sc >= 50.0 and rel_summary:
            reason_parts.append(rel_summary)
        elif strengths:
            reason_parts.append(strengths[0])

        existing = other_by_job_id.get(job.id)
        recommendations.append({
            "id": job.id,
            "job_id": str(getattr(job, "job_id", None) or job.id),
            "job_title": job.job_title,
            "department": getattr(job, "department", "") or "",
            "location": getattr(job, "location", "") or "",
            "match_percentage": round(match_pct, 1),
            "match_level": match_res.get("match_level"),
            "skills_score": round(skills_sc, 1),
            "experience_score": round(exp_sc, 1),
            "education_score": round(float(match_res.get("education_score") or 0.0), 1),
            "certifications_score": round(float(match_res.get("certifications_score") or 0.0), 1),
            "matched_skills": matched_skills[:6],
            "missing_skills": (match_res.get("missing_skills") or [])[:5],
            "strengths": strengths[:3],
            "reason": " • ".join(reason_parts) if reason_parts else (match_res.get("ai_summary") or ""),
            "already_applied": bool(existing and existing.get("is_active")),
            "existing_application_id": existing.get("id") if existing else None,
            "existing_application_status": existing.get("status") if existing else None,
        })

    recommendations.sort(
        key=lambda item: (item["match_percentage"], item["skills_score"] or 0.0, item["experience_score"] or 0.0),
        reverse=True,
    )
    return recommendations[:limit]


async def get_application_by_id(db: AsyncSession, application_id: int) -> Optional[JobApplication]:
    """Get a single job application by ID with full detail enrichment."""
    app = await JobApplicationRepository.get_by_id(db, application_id)
    if not app:
        return None
    await _backfill_user_profile_images(db, [app])
    _enrich_applications([app], bulk_mode=False)

    other_apps: list[dict] = []
    # REQ083: Enrich with other active applications summary for this candidate (by user_id first, then email)
    try:
        if getattr(app, "user_id", None):
            cand_apps = await JobApplicationRepository.get_by_user_id(
                db, app.user_id, fallback_email=app.candidate_email
            )
        elif app.candidate_email:
            cand_apps = await JobApplicationRepository.get_by_email(db, app.candidate_email)
        else:
            cand_apps = []
        if cand_apps:
            from app.services.retention_service import is_application_active
            active_count = 0
            for ca in cand_apps:
                is_act = is_application_active(getattr(ca, "status", None))
                if is_act:
                    active_count += 1
                if ca.id != app.id:
                    j_title = None
                    if getattr(ca, "job", None) and getattr(ca.job, "job_title", None):
                        j_title = ca.job.job_title
                    else:
                        j_title = getattr(ca, "job_title", None) or "Unknown Role"
                    other_apps.append({
                        "id": ca.id,
                        "job_id": ca.job_id,
                        "job_title": j_title,
                        "status": ca.status or "PENDING",
                        "match_score": ca.match_score,
                        "created_at": ca.created_at,
                        "is_active": is_act
                    })
            setattr(app, "active_applications_count", active_count)
            setattr(app, "has_other_active_applications", any(o["is_active"] for o in other_apps))
            setattr(app, "other_applications", other_apps)
    except Exception as multi_err:
        logger.warning(f"Error enriching multi-application summary: {multi_err}")

    recommended_positions: list[dict] = []
    try:
        recommended_positions = await _build_recommended_positions(db, app, other_apps)
        setattr(app, "recommended_positions", recommended_positions)
    except Exception as rec_err:
        logger.warning(f"Error computing recommended positions for application {application_id}: {rec_err}")
        setattr(app, "recommended_positions", [])

    # Upgrade empty or legacy applicant-facing recommendations into HR screening & interview insights
    try:
        from app.services.job_matching_service import calculate_match_score, is_legacy_applicant_recommendation

        existing_recs = getattr(app, "recommendations", None) or []
        needs_hr_recs = (not existing_recs) or any(
            is_legacy_applicant_recommendation(r) for r in existing_recs
        )
        if needs_hr_recs:
            target_job = getattr(app, "job", None)
            if target_job is None and getattr(app, "job_id", None) is not None:
                from app.repositories.job_description_repository import JobDescriptionRepository
                target_job = await JobDescriptionRepository.get_by_id(db, app.job_id)

            if target_job is not None:
                fresh = calculate_match_score(
                    _resume_data_from_application(app),
                    target_job,
                    use_ai=False,
                    log_prediction=False,
                )
                hr_recs = list(fresh.get("recommendations") or [])
            else:
                hr_recs = []

            if recommended_positions:
                top_alt = recommended_positions[0]
                current_pct = float(getattr(app, "match_score", 0) or 0)
                if top_alt.get("match_percentage", 0) >= max(50.0, current_pct + 10.0):
                    alt_tip = (
                        f"Alternative placement: candidate scored {round(top_alt['match_percentage'])}% for "
                        f"{top_alt['job_title']} — consider routing to this role if {getattr(app, 'job_title', 'the applied role')} is not a fit."
                    )
                    if alt_tip not in hr_recs:
                        hr_recs = [alt_tip, *hr_recs][:4]

            if hr_recs:
                setattr(app, "recommendations", hr_recs)
    except Exception as hr_rec_err:
        logger.warning(f"Error refreshing HR recommendations for application {application_id}: {hr_rec_err}")

    return app


async def get_applications_by_job(
    db: AsyncSession,
    job_id: int,
    shortlist_eligible: bool = False,
    below_minimum_proceeded: Optional[bool] = None,
):
    """Get all applications for a specific job (optionally excluding withdrawn & resolved statuses or filtering by below_minimum_proceeded)."""
    applications = await JobApplicationRepository.get_by_job_id(db, job_id)
    if shortlist_eligible:
        from app.services.status_management_service import is_shortlist_eligible_status
        applications = [
            a for a in applications if is_shortlist_eligible_status(getattr(a, "status", None))
        ]
    if below_minimum_proceeded is not None:
        applications = [
            a for a in applications if bool(getattr(a, "below_minimum_proceeded", False)) is bool(below_minimum_proceeded)
        ]
    await _backfill_user_profile_images(db, applications)
    return _enrich_applications(applications, bulk_mode=len(applications) > 25)


async def _attach_reapplication_cooldowns(db: AsyncSession, applications: list) -> None:
    if not applications:
        return
    try:
        from app.services.system_config_service import system_config_service
        cooldown_days = await system_config_service.get_reapplication_cooldown_days(db)
        if not cooldown_days or cooldown_days <= 0:
            return
        for app in applications:
            info = build_not_selected_cooldown_info(app, cooldown_days)
            if info:
                setattr(app, "reapplication_cooldown", info)
    except Exception as exc:
        logger.debug(f"Could not attach reapplication cooldown metadata: {exc}")


async def get_applications_by_email(db: AsyncSession, email: str):
    """Get all applications for a specific candidate email (or user_id)."""
    applications = await JobApplicationRepository.get_by_email(db, email)
    await _attach_reapplication_cooldowns(db, applications)
    return _enrich_applications(applications, bulk_mode=False)


async def get_applications_for_user(
    db: AsyncSession,
    user_id: int,
    fallback_email: Optional[str] = None,
):
    """Get all applications linked to an authenticated user_id."""
    applications = await JobApplicationRepository.get_by_user_id(
        db, user_id, fallback_email=fallback_email
    )
    await _attach_reapplication_cooldowns(db, applications)
    return _enrich_applications(applications, bulk_mode=False)


def _get_item_attr(item, key: str, default=None):
    return item.get(key, default) if isinstance(item, dict) else getattr(item, key, default)


async def _backfill_user_profile_images(db: AsyncSession, items: list) -> None:
    """Resolve missing application profile_image_url values from the User table in a single batch query."""
    if not items:
        return
    missing = [
        item for item in items
        if not (_get_item_attr(item, "profile_image_url") or "").strip()
    ]
    if not missing:
        return

    user_ids = {
        int(uid)
        for item in missing
        for uid in [_get_item_attr(item, "user_id")]
        if uid is not None
    }
    emails = {
        em.strip().lower()
        for item in missing
        for em in [
            _get_item_attr(item, "candidate_email") or "",
            _get_item_attr(item, "contact_email") or "",
        ]
        if em and em.strip()
    }
    if not user_ids and not emails:
        return

    try:
        from sqlalchemy import func, or_, select
        from app.models.user import User

        filters = []
        if user_ids:
            filters.append(User.id.in_(user_ids))
        if emails:
            filters.append(func.lower(User.email).in_(emails))

        res = await db.execute(
            select(User.id, User.email, User.profile_image_url).where(
                or_(*filters),
                User.profile_image_url.isnot(None),
                User.profile_image_url != "",
            )
        )
        by_id: dict[int, str] = {}
        by_email: dict[str, str] = {}
        for uid, uemail, img in res.all():
            cleaned = (img or "").strip()
            if not cleaned:
                continue
            if uid is not None:
                by_id[int(uid)] = cleaned
            if uemail:
                by_email[uemail.strip().lower()] = cleaned

        for item in missing:
            uid = _get_item_attr(item, "user_id")
            cand_email = (_get_item_attr(item, "candidate_email") or "").strip().lower()
            contact_email = (_get_item_attr(item, "contact_email") or "").strip().lower()
            resolved = (
                (by_id.get(int(uid)) if uid is not None else None)
                or by_email.get(cand_email)
                or by_email.get(contact_email)
            )
            if resolved:
                if isinstance(item, dict):
                    item["profile_image_url"] = resolved
                else:
                    setattr(item, "profile_image_url", resolved)
    except Exception as img_err:
        logger.warning(f"Unable to backfill user profile images on applications: {img_err}")


def _filter_sort_slice_applications(
    items: list,
    position: Optional[str] = None,
    sort_by: Optional[str] = None,
    limit: Optional[int] = None,
    offset: int = 0,
    below_minimum_proceeded: Optional[bool] = None,
) -> list:
    """Filter by position or below_minimum_proceeded, sort deterministically by score or date, and slice for pagination."""
    from datetime import datetime

    filtered = items
    if below_minimum_proceeded is not None:
        filtered = [
            item for item in filtered
            if bool(_get_item_attr(item, "below_minimum_proceeded", False)) is bool(below_minimum_proceeded)
        ]
    if position and position.strip() and position.strip().lower() not in ("all", "all jobs"):
        pos_q = position.strip().lower()
        filtered = [
            item for item in filtered
            if (
                (
                    _get_item_attr(_get_item_attr(item, "job") or {}, "job_title")
                    or _get_item_attr(item, "job_title")
                    or ""
                )
                .strip()
                .lower()
                == pos_q
            )
        ]

    if sort_by:
        sb = sort_by.strip().lower()

        def _created_ts(app_obj) -> float:
            dt = _get_item_attr(app_obj, "created_at")
            if not dt:
                return 0.0
            if isinstance(dt, str):
                try:
                    return datetime.fromisoformat(dt.replace("Z", "+00:00")).timestamp()
                except ValueError:
                    return 0.0
            return dt.timestamp()

        def _score_val(app_obj) -> float:
            return float(_get_item_attr(app_obj, "match_score", 0.0) or 0.0)

        def _id_val(app_obj) -> int:
            return int(_get_item_attr(app_obj, "id", 0) or 0)

        if sb == "match_desc":
            filtered = sorted(filtered, key=lambda a: (_score_val(a), _created_ts(a), _id_val(a)), reverse=True)
        elif sb == "match_asc":
            filtered = sorted(filtered, key=lambda a: (_score_val(a), -_created_ts(a), -_id_val(a)))
        elif sb == "date_desc":
            filtered = sorted(filtered, key=lambda a: (_created_ts(a), _score_val(a), _id_val(a)), reverse=True)
        elif sb == "date_asc":
            filtered = sorted(filtered, key=lambda a: (_created_ts(a), -_score_val(a), _id_val(a)))

    if offset > 0 or limit is not None:
        end = (offset + limit) if (limit is not None and limit >= 0) else None
        filtered = filtered[max(0, offset) : end]

    return filtered


async def get_all_applications(
    db: AsyncSession,
    position: Optional[str] = None,
    sort_by: Optional[str] = None,
    limit: Optional[int] = None,
    offset: int = 0,
    shortlist_eligible: bool = False,
    below_minimum_proceeded: Optional[bool] = None,
):
    """Get all job applications, with optional position filter, shortlist-eligibility filter, below-minimum filter, score/date sorting, and pagination."""
    applications = await JobApplicationRepository.get_all(db)
    if shortlist_eligible:
        from app.services.status_management_service import is_shortlist_eligible_status
        applications = [
            a for a in applications if is_shortlist_eligible_status(getattr(a, "status", None))
        ]
    await _backfill_user_profile_images(db, applications)
    enriched = _enrich_applications(applications, bulk_mode=True)
    return _filter_sort_slice_applications(
        enriched,
        position=position,
        sort_by=sort_by,
        limit=limit,
        offset=offset,
        below_minimum_proceeded=below_minimum_proceeded,
    )


async def get_all_applications_summary(
    db: AsyncSession,
    position: Optional[str] = None,
    sort_by: Optional[str] = None,
    limit: Optional[int] = None,
    offset: int = 0,
    shortlist_eligible: bool = False,
    below_minimum_proceeded: Optional[bool] = None,
) -> list[dict]:
    """Return fast column-projected summary dictionaries for large HR Dashboard loads."""
    summaries = await JobApplicationRepository.get_all_summaries(db)
    if shortlist_eligible:
        from app.services.status_management_service import is_shortlist_eligible_status
        summaries = [
            s for s in summaries if is_shortlist_eligible_status(_get_item_attr(s, "status"))
        ]
    await _backfill_user_profile_images(db, summaries)
    return _filter_sort_slice_applications(
        summaries,
        position=position,
        sort_by=sort_by,
        limit=limit,
        offset=offset,
        below_minimum_proceeded=below_minimum_proceeded,
    )


async def update_application_status(
    db: AsyncSession, 
    application_id: int, 
    new_status: str,
    notes: Optional[str] = None,
    custom_email_subject: Optional[str] = None,
    custom_email_message: Optional[str] = None,
    changed_by: str = "HR",
) -> Optional[JobApplication]:
    """Update application status, record in-app notifications, and dispatch professional email to candidate."""
    db_application = await JobApplicationRepository.get_by_id(db, application_id)

    if not db_application:
        return None

    from app.services.status_management_service import (
        is_resolved_status,
        is_withdrawn_status,
        normalize_status,
        record_status_history,
        sync_roster_items_for_application_status,
        validate_status_transition,
    )

    status_upper = new_status.upper()
    previous_status = db_application.status
    validate_status_transition(previous_status, status_upper, allow_revert=False)

    db_application.status = status_upper
    if notes:
        db_application.hr_shortlist_notes = notes
    db_application = await JobApplicationRepository.update(db, db_application)

    # If moved to Withdrawn via status update, cancel interviews & remove calendar events as well
    if is_withdrawn_status(status_upper):
        try:
            from app.services.auth_service import _cancel_interviews_for_application
            await _cancel_interviews_for_application(
                db, db_application.id, reason=(notes or "Application withdrawn")
            )
        except Exception as wd_iv_err:
            logger.warning(f"Could not cancel interviews on withdrawn status update for app {db_application.id}: {wd_iv_err}")

    # Send notifications about status change
    try:
        # Notify HR
        await create_notification(
            db=db,
            title="Application Status Updated",
            message=f"Application for {db_application.candidate_name} marked as {status_upper}.",
            type="application_update",
            target_role="HR",
            sender_role="HR"
        )
        # Notify ADMIN
        await create_notification(
            db=db,
            title="Application Status Updated",
            message=f"Application for {db_application.candidate_name} marked as {status_upper}.",
            type="application_update",
            target_role="ADMIN",
            sender_role="HR"
        )

        # Resolve Job Title
        job_title = None
        try:
            app_dict = getattr(db_application, "__dict__", {})
            if "job" in app_dict and app_dict["job"] and getattr(app_dict["job"], "job_title", None):
                job_title = app_dict["job"].job_title
        except Exception:
            pass

        if not job_title and getattr(db_application, "job_id", None):
            from app.repositories.job_description_repository import JobDescriptionRepository
            try:
                job_desc = await JobDescriptionRepository.get_by_id(db, db_application.job_id)
                if job_desc and getattr(job_desc, "job_title", None):
                    job_title = job_desc.job_title
            except Exception:
                pass

        if not job_title:
            job_title = getattr(db_application, "job_title", None) or "Position"

        if status_upper in (
            "PASSED INITIAL INTERVIEW",
            "PASSED",
            "PASSED INITIAL INTERVIEW – ENDORSED FOR NEXT STAGE",
            "ACCEPTED",
        ):
            title = "Passed Initial Interview – Endorsed for next stage"
            message = (
                f"Congratulations! Your application for {job_title} passed the initial interview and has been endorsed for the next stage. "
                "HR will contact you outside the system for the next steps."
            )
        elif status_upper in ("REJECTED", "ARCHIVED", "PASSED_OVER", "NOT SELECTED", "NOT_SELECTED"):
            title = "Application Update"
            message = f"Your application for {job_title} was marked as Not selected. Your feedback report remains viewable in your portal."
        elif status_upper in ("ON HOLD", "ON_HOLD"):
            title = f"Application On Hold: {job_title}"
            message = f"Your application for {job_title} has been placed On Hold." + (f" Note: {notes}" if notes else "")
        elif status_upper in ("TECHNICAL INTERVIEW", "INTERVIEW", "INTERVIEW SCHEDULED"):
            title = "Interview Scheduled"
            message = f"An interview has been scheduled for your {job_title} application."
        elif status_upper in ("REVIEWED", "SCREENED", "UNDER REVIEW"):
            title = "Application Under Review"
            message = f"Your application for {job_title} is currently under review."
        else:
            title = "Application Status Update"
            message = f"Your application for {job_title} is currently marked as {status_upper}."

        # Update resolved_at / messaging_closed_at, record status history & sync shortlist rosters
        try:
            from datetime import datetime
            now_ts = datetime.utcnow()
            if is_resolved_status(status_upper):
                if not getattr(db_application, "resolved_at", None):
                    db_application.resolved_at = now_ts
            else:
                db_application.resolved_at = None
            if is_withdrawn_status(status_upper):
                db_application.messaging_closed_at = now_ts
            if normalize_status(status_upper) == "On Hold" and notes:
                db_application.hold_reason = notes
            await db.commit()
            effective_reason = (notes or "").strip() or f"Status updated to {normalize_status(status_upper)}"
            await record_status_history(
                db=db,
                application_id=db_application.id,
                old_status=previous_status,
                new_status=status_upper,
                changed_by=changed_by or "HR",
                change_type="manual",
                reason=effective_reason,
                can_undo=False,
            )
            await sync_roster_items_for_application_status(
                db=db,
                application=db_application,
                new_norm=normalize_status(status_upper),
                actor=changed_by or "HR",
                reason=effective_reason,
            )
            try:
                from app.services.physical_resume_service import sync_physical_resume_status_from_application
                await sync_physical_resume_status_from_application(
                    db=db,
                    application=db_application,
                    new_norm=normalize_status(status_upper),
                )
            except Exception as pr_sync_err:
                logger.warning(f"Could not sync physical resume status for app {db_application.id}: {pr_sync_err}")
        except Exception as hist_err:
            logger.warning(f"Could not record status history for app {db_application.id}: {hist_err}")

        # Resolve account notification email (login email takes priority over resume/contact email)
        notif_email = await resolve_application_notification_email(db, db_application)

        # In-app notification
        if notif_email:
            await create_notification(
                db=db,
                title=title,
                message=message,
                type="application_update",
                target_role="CANDIDATE",
                target_email=notif_email,
                sender_role="HR"
            )

        # Dispatch professional email to candidate's account email
        if notif_email:
            try:
                from app.services.email_service import send_application_status_update_email
                await send_application_status_update_email(
                    to_email=notif_email,
                    candidate_name=db_application.candidate_name or "Candidate",
                    job_title=job_title or "Position",
                    new_status=status_upper,
                    previous_status=previous_status,
                    notes=notes,
                    custom_subject=custom_email_subject,
                    custom_message=custom_email_message,
                    db=db,
                )
                logger.info(f"Dispatched status update email ({status_upper}) to candidate {notif_email}")
            except Exception as email_err:
                logger.error(f"Error dispatching status update email to candidate {notif_email}: {email_err}")

        # ── REQ086: Flag other active applications when candidate is hired/accepted ──
        if status_upper in ("ACCEPTED", "HIRED", "OFFER", "OFFER_ACCEPTED") and (getattr(db_application, "user_id", None) or db_application.candidate_email):
            try:
                if getattr(db_application, "user_id", None):
                    candidate_all_apps = await JobApplicationRepository.get_by_user_id(
                        db, db_application.user_id, fallback_email=db_application.candidate_email
                    )
                else:
                    candidate_all_apps = await JobApplicationRepository.get_by_email(db, db_application.candidate_email)
                from app.services.retention_service import is_application_active
                flagged_count = 0
                for other_app in candidate_all_apps:
                    if other_app.id != db_application.id and is_application_active(getattr(other_app, "status", None)):
                        other_app.is_flagged_for_review = True
                        other_app.review_flag_reason = f"Candidate was marked as {status_upper} for {job_title}."
                        await JobApplicationRepository.update(db, other_app)
                        flagged_count += 1
                if flagged_count > 0:
                    await create_notification(
                        db=db,
                        title="Candidate Active Applications Flagged for Review",
                        message=f"{db_application.candidate_name} was marked as {status_upper} for {job_title}. {flagged_count} other active application(s) have been flagged for HR review.",
                        type="application_flagged",
                        target_role="HR",
                        sender_role="SYSTEM"
                    )
            except Exception as flag_err:
                logger.warning(f"Error flagging other applications for hired candidate: {flag_err}")

        # ── REQ085: Combined Initial Interview Suggestion when candidate is shortlisted for 2+ positions ──
        if status_upper in ("SHORTLISTED", "SHORTLIST") and (getattr(db_application, "user_id", None) or db_application.candidate_email):
            try:
                if getattr(db_application, "user_id", None):
                    candidate_all_apps = await JobApplicationRepository.get_by_user_id(
                        db, db_application.user_id, fallback_email=db_application.candidate_email
                    )
                else:
                    candidate_all_apps = await JobApplicationRepository.get_by_email(db, db_application.candidate_email)
                shortlisted_apps = [
                    a for a in candidate_all_apps 
                    if (getattr(a, "status", "") or "").upper() in ("SHORTLISTED", "SHORTLIST")
                ]
                if len(shortlisted_apps) >= 2:
                    await create_notification(
                        db=db,
                        title="Combined Initial Interview Suggestion",
                        message=f"Candidate {db_application.candidate_name} is currently shortlisted for {len(shortlisted_apps)} positions. You may consider scheduling a combined initial interview.",
                        type="combined_interview_suggestion",
                        target_role="HR",
                        sender_role="SYSTEM"
                    )
            except Exception as comb_err:
                logger.warning(f"Error checking combined interview suggestion: {comb_err}")

    except Exception as e:
        logger.error(f"Error creating status update notifications: {e}")

    return db_application


async def update_application_notes(
    db: AsyncSession,
    application_id: int,
    notes: str
) -> Optional[JobApplication]:
    """Update HR shortlisting notes for a job application (REQ056)."""
    db_application = await JobApplicationRepository.get_by_id(db, application_id)
    if not db_application:
        return None
    db_application.hr_shortlist_notes = notes
    return await JobApplicationRepository.update(db, db_application)


async def delete_application(db: AsyncSession, application_id: int) -> Optional[JobApplication]:
    """Delete a job application."""
    db_application = await JobApplicationRepository.get_by_id(db, application_id)
    if not db_application:
        return None

    target_job_id = getattr(db_application, "job_id", None)
    await JobApplicationRepository.delete(db, db_application)
    if target_job_id:
        from app.services.job_description_service import release_job_application_slot
        await release_job_application_slot(db, target_job_id)
    return db_application


async def withdraw_single_application(
    db: AsyncSession,
    application_id: int,
    actor_user_id: int,
    actor_email: str,
    reason: Optional[str] = None,
) -> dict:
    """
    Allow an applicant to withdraw any single active application at any time.
    - Immediately frees a slot toward the 3-active-application maximum.
    - Cancels any scheduled interviews for this application.
    - Removes the application from shortlist rosters.
    - Marks messaging thread read-only immediately (messaging_closed_at = now).
    - Writes ApplicationStatusHistory, notifies HR, and audit logs.
    """
    from sqlalchemy import delete, select
    from app.models.job_description import JobDescription
    from app.models.shortlist_roster import ShortlistRosterItem
    from app.services.status_management_service import (
        apply_application_status_change,
        is_passed_status,
        is_resolved_status,
    )
    from app.services.auth_service import _cancel_interviews_for_application
    from app.services.audit_service import record_activity

    res = await db.execute(select(JobApplication).where(JobApplication.id == application_id))
    app = res.scalar_one_or_none()
    if not app:
        raise LookupError("Application not found")

    # Verify ownership
    norm_actor = (actor_email or "").strip().lower()
    owns_by_id = app.user_id is not None and int(app.user_id) == int(actor_user_id)
    if not owns_by_id:
        raise PermissionError("You can only withdraw your own applications.")

    if is_passed_status(app.status):
        raise ValueError("This application has already passed initial interview and is read-only.")
    if is_resolved_status(app.status):
        raise ValueError("This application is already resolved or withdrawn.")

    job_title = app.job_title or "Position"
    if app.job_id:
        j_res = await db.execute(select(JobDescription.job_title).where(JobDescription.id == app.job_id))
        fetched = j_res.scalar_one_or_none()
        if fetched:
            job_title = fetched

    withdraw_reason = (reason or "").strip() or "Withdrawn by applicant"

    cancelled_interviews = await _cancel_interviews_for_application(
        db, app.id, reason=withdraw_reason
    )
    existing_rosters_res = await db.execute(
        select(ShortlistRosterItem.roster_id).where(ShortlistRosterItem.application_id == app.id)
    )
    removed_roster_ids = [r[0] for r in existing_rosters_res.fetchall()]
    if removed_roster_ids:
        await db.execute(
            delete(ShortlistRosterItem).where(ShortlistRosterItem.application_id == app.id)
        )
        await record_activity(
            db=db,
            user_id=actor_user_id,
            action="AUTO_REMOVE_WITHDRAWN_FROM_ROSTER",
            target=f"Application ID: {app.id}",
            details=(
                f"Removed withdrawn application #{app.id} ({app.candidate_name or actor_email}) "
                f"from shortlist roster(s) {removed_roster_ids}. Reason: {withdraw_reason}."
            ),
        )

    updated = await apply_application_status_change(
        db=db,
        application=app,
        new_status="Withdrawn by applicant",
        changed_by=actor_email,
        change_type="manual",
        reason=withdraw_reason,
        send_email=True,
        send_notification=True,
    )

    await create_notification(
        db=db,
        title="Application Withdrawn by Applicant",
        message=(
            f"{app.candidate_name or actor_email} withdrew their application (#{app.id}) for '{job_title}'."
            + (f" {cancelled_interviews} scheduled interview(s) were cancelled." if cancelled_interviews else "")
        ),
        type="application_withdrawn",
        target_role="HR",
        sender_role="CANDIDATE",
    )

    await record_activity(
        db=db,
        user_id=actor_user_id,
        action="WITHDRAW_APPLICATION",
        target=f"Application ID: {app.id}",
        details=f"Applicant {actor_email} withdrew application for '{job_title}'. Cancelled interviews: {cancelled_interviews}.",
    )

    return {
        "application": updated,
        "cancelled_interviews": cancelled_interviews,
        "message": f"Your application for {job_title} has been withdrawn and your application slot is now free.",
    }


async def handle_post_pass_other_applications(
    db: AsyncSession,
    passed_application_id: int,
    action: str,
    target_application_ids: list,
    actor_id: Optional[int],
    actor_email: str,
    note: Optional[str] = None,
) -> dict:
    """
    When an applicant passes the initial interview for one position, HR chooses for the
    remaining active applications either 'on_hold' or 'continue'. The applicant is notified
    so they are never left guessing. 'On Hold' still counts as active and can be resumed.
    """
    from sqlalchemy import select
    from app.models.job_description import JobDescription
    from app.services.retention_service import is_application_active
    from app.services.status_management_service import apply_application_status_change
    from app.services.audit_service import record_activity

    norm_action = (action or "").strip().lower()
    if norm_action not in ("on_hold", "continue"):
        raise ValueError("Action must be 'on_hold' or 'continue'.")

    passed_res = await db.execute(select(JobApplication).where(JobApplication.id == passed_application_id))
    passed_app = passed_res.scalar_one_or_none()
    if not passed_app:
        raise LookupError("Passed application not found")

    passed_job_title = passed_app.job_title or "another position"
    if passed_app.job_id:
        jt_res = await db.execute(select(JobDescription.job_title).where(JobDescription.id == passed_app.job_id))
        fetched = jt_res.scalar_one_or_none()
        if fetched:
            passed_job_title = fetched

    updated_ids = []
    for tid in target_application_ids:
        if int(tid) == int(passed_application_id):
            continue
        t_res = await db.execute(select(JobApplication).where(JobApplication.id == int(tid)))
        other_app = t_res.scalar_one_or_none()
        if not other_app or not is_application_active(other_app.status):
            continue

        other_job_title = other_app.job_title or "Position"
        if other_app.job_id:
            oj_res = await db.execute(select(JobDescription.job_title).where(JobDescription.id == other_app.job_id))
            oj = oj_res.scalar_one_or_none()
            if oj:
                other_job_title = oj

        if norm_action == "on_hold":
            hold_reason = (note or "").strip() or (
                f"Placed on hold while progressing with {passed_job_title} after passing initial interview"
            )
            await apply_application_status_change(
                db=db,
                application=other_app,
                new_status="On Hold",
                changed_by=actor_email,
                change_type="manual",
                reason=hold_reason,
                send_email=True,
                send_notification=True,
            )
            await record_activity(
                db=db,
                user_id=actor_id,
                action="APPLICATION_ON_HOLD",
                target=f"Application ID: {other_app.id}",
                details=f"HR placed application for '{other_job_title}' On Hold after Pass on '{passed_job_title}'.",
            )
            updated_ids.append(other_app.id)
        else:
            # Continue: keep active and send reassuring message to applicant
            notif_email = await resolve_application_notification_email(db, other_app)
            continue_msg = (
                f"Your application for {other_job_title} will continue independently alongside your progression for {passed_job_title}."
                + (f" Note from HR: {note}" if note else "")
            )
            if notif_email:
                await create_notification(
                    db=db,
                    title=f"Application Continuing: {other_job_title}",
                    message=continue_msg,
                    type="status_update",
                    target_role="CANDIDATE",
                    target_email=notif_email,
                    sender_role="HR",
                )
            await record_activity(
                db=db,
                user_id=actor_id,
                action="APPLICATION_CONTINUE_AFTER_PASS",
                target=f"Application ID: {other_app.id}",
                details=f"HR chose to continue application for '{other_job_title}' after Pass on '{passed_job_title}'.",
            )
            updated_ids.append(other_app.id)

    return {
        "action": norm_action,
        "affected_application_ids": updated_ids,
        "count": len(updated_ids),
    }


async def resume_on_hold_application(
    db: AsyncSession,
    application_id: int,
    actor_id: Optional[int],
    actor_email: str,
    note: Optional[str] = None,
) -> JobApplication:
    """Resume an 'On Hold' application back to its previous active status."""
    from sqlalchemy import select
    from app.models.status_history import ApplicationStatusHistory
    from app.services.status_management_service import (
        apply_application_status_change,
        normalize_status,
    )
    from app.services.audit_service import record_activity

    res = await db.execute(select(JobApplication).where(JobApplication.id == application_id))
    app = res.scalar_one_or_none()
    if not app:
        raise LookupError("Application not found")
    if normalize_status(app.status) != "On Hold":
        raise ValueError("Only applications currently On Hold can be resumed.")

    # Look up prior active status from status history
    hist_res = await db.execute(
        select(ApplicationStatusHistory)
        .where(
            ApplicationStatusHistory.application_id == application_id,
            ApplicationStatusHistory.new_status == "On Hold",
        )
        .order_by(ApplicationStatusHistory.created_at.desc())
        .limit(1)
    )
    last_hold = hist_res.scalar_one_or_none()
    resume_target = (last_hold.old_status if last_hold and last_hold.old_status and last_hold.old_status != "On Hold" else "Under Review")

    resume_reason = (note or "").strip() or f"Resumed from On Hold to {resume_target}"
    updated = await apply_application_status_change(
        db=db,
        application=app,
        new_status=resume_target,
        changed_by=actor_email,
        change_type="manual",
        reason=resume_reason,
        send_email=True,
        send_notification=True,
    )

    await record_activity(
        db=db,
        user_id=actor_id,
        action="RESUME_APPLICATION",
        target=f"Application ID: {app.id}",
        details=f"HR resumed application #{app.id} from On Hold to {resume_target}.",
    )
    return updated


async def withdraw_hired_elsewhere(
    db: AsyncSession,
    application_id: int,
    actor_id: Optional[int],
    actor_email: str,
    note: Optional[str] = None,
) -> JobApplication:
    """
    Mark an active application as 'Withdrawn – hired elsewhere in company'.
    Controlled by System Configuration setting `allow_hired_elsewhere_withdrawal`.
    """
    from sqlalchemy import delete, select
    from app.models.shortlist_roster import ShortlistRosterItem
    from app.services.system_config_service import system_config_service
    from app.services.status_management_service import (
        apply_application_status_change,
        is_resolved_status,
    )
    from app.services.auth_service import _cancel_interviews_for_application
    from app.services.audit_service import record_activity

    allowed = await system_config_service.get_allow_hired_elsewhere_withdrawal(db)
    if not allowed:
        raise PermissionError(
            "Marking applications as 'Withdrawn – hired elsewhere in company' is currently disabled in System Configuration."
        )

    res = await db.execute(select(JobApplication).where(JobApplication.id == application_id))
    app = res.scalar_one_or_none()
    if not app:
        raise LookupError("Application not found")
    if is_resolved_status(app.status):
        raise ValueError("This application is already resolved or withdrawn.")

    reason = (note or "").strip() or "Applicant accepted another role at Mariwasa"
    await _cancel_interviews_for_application(db, app.id, reason="Withdrawn – hired elsewhere in company")
    existing_rosters_res = await db.execute(
        select(ShortlistRosterItem.roster_id).where(ShortlistRosterItem.application_id == app.id)
    )
    removed_roster_ids = [r[0] for r in existing_rosters_res.fetchall()]
    if removed_roster_ids:
        await db.execute(
            delete(ShortlistRosterItem).where(ShortlistRosterItem.application_id == app.id)
        )
        await record_activity(
            db=db,
            user_id=actor_id,
            action="AUTO_REMOVE_WITHDRAWN_FROM_ROSTER",
            target=f"Application ID: {app.id}",
            details=(
                f"Removed application #{app.id} from shortlist roster(s) {removed_roster_ids} "
                f"(Withdrawn – hired elsewhere in company)."
            ),
        )

    updated = await apply_application_status_change(
        db=db,
        application=app,
        new_status="Withdrawn – hired elsewhere in company",
        changed_by=actor_email,
        change_type="manual",
        reason=reason,
        send_email=True,
        send_notification=True,
    )

    await record_activity(
        db=db,
        user_id=actor_id,
        action="WITHDRAW_HIRED_ELSEWHERE",
        target=f"Application ID: {app.id}",
        details=f"HR marked application #{app.id} as 'Withdrawn – hired elsewhere in company'. Note: {reason}",
    )
    return updated


async def get_and_validate_job(db: AsyncSession, job_id: str):
    """Get and validate a job by job_id, with fallback to numeric ID lookup."""
    from app.repositories.job_description_repository import JobDescriptionRepository

    # Try to get by job_id first
    job = await JobDescriptionRepository.get_by_job_id(db, job_id)

    if not job:
        # Fallback for static jobs or numeric IDs
        try:
            numeric_id = int(job_id)
            job = await JobDescriptionRepository.get_by_id(db, numeric_id)
        except (ValueError, TypeError):
            pass

    return job


import sys
job_application_service = sys.modules[__name__]
