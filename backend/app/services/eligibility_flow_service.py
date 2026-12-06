"""
Phase 3 Service: Specific Job Application Flow, Soft Eligibility Check, Server Submit Gate,
and Applicant Score/Percentage Sanitization.

Key Rules Enforced:
- Flow: Job page -> Apply (check 3-active limit, Active status, not closed/expired, not full)
  -> modal -> form -> review -> follow-up questions (every unconfirmed requirement is asked;
  related terms are "possible_match"; a requirement fails only after being answered)
  -> soft eligibility check -> submit.
- Threshold: 80% by default (System Configuration), overridable per job (`job.eligibility_threshold`).
- Below threshold: neutral message + plain-word areas needing attention (NO `%` or weights),
  unlimited logged re-checks ("Review my answers"), "Submit anyway" with server-recorded
  acknowledgement timestamp, and "See other positions".
- Server submit gate: `POST /applications` requires a stored `EligibilityEvaluation` whose
  `inputs_hash` matches the submitted `form_snapshot` + `followup_answers`, and for a
  below-threshold evaluation requires server-recorded `acknowledged_below_minimum=True` +
  `acknowledged_at` timestamp. Direct API calls cannot bypass either.
- Applicants NEVER see match percentages, numeric scores, or weights anywhere.
"""

from __future__ import annotations

import asyncio
import copy
import hashlib
import json
import logging
import re
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

from fastapi import HTTPException, status
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.extractors.text_normalization import normalize_skill_key
from app.models.eligibility_evaluation import EligibilityEvaluation
from app.models.job_application import JobApplication
from app.models.job_description import JobDescription
from app.schemas.gemini_schemas import strip_percentages_and_scores
from app.services import gemini_service, structured_profile_service
from app.services.job_matching_service import (
    _normalize_skill,
    calculate_education_match,
    calculate_experience_match,
    evaluate_structured_profile_deterministic,
    get_current_matching_config,
    get_job_scoring_weights,
    structured_profile_to_match_input,
)
from app.services.requirement_confirmation import apply_confirmations, evaluate_requirements
from app.services.requirement_rules import is_no_value, normalize_requirement_text
from app.services.retention_service import is_application_active
from app.services.status_management_service import is_not_selected_status, is_withdrawn_status
from app.services.system_config_service import get_matching_parameters, system_config_service

logger = logging.getLogger(__name__)

BELOW_MINIMUM_FLAG = "Below minimum – applicant chose to proceed"
NEUTRAL_BELOW_MESSAGE = "Your profile does not meet the minimum requirements for this position."
SUBMIT_ANYWAY_CONFIRMATION = (
    "Your profile may not meet the minimum requirements. HR reviews every application "
    "and makes the final decision, but your application may be less likely to move forward. "
    "Do you still want to submit?"
)
NO_SUITABLE_JOBS_MESSAGE = (
    "We couldn't find an open position that matches your profile right now. "
    "You can check again when new positions are posted."
)


def _to_naive_utc(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    if dt.tzinfo is not None:
        return dt.astimezone(timezone.utc).replace(tzinfo=None)
    return dt


async def resolve_job(db: AsyncSession, job_identifier: str | int) -> Optional[JobDescription]:
    """Resolve a JobDescription by string `job_id` or integer primary key `id`."""
    from app.repositories.job_description_repository import JobDescriptionRepository

    raw = str(job_identifier or "").strip()
    if not raw:
        return None
    job = await JobDescriptionRepository.get_by_job_id(db, raw)
    if job:
        return job
    if raw.isdigit():
        return await JobDescriptionRepository.get_by_id(db, int(raw))
    return None


async def count_submitted_applications(db: AsyncSession, db_job_id: int) -> int:
    """Count submitted applications for a job, excluding withdrawn applications."""
    res = await db.execute(
        select(JobApplication.status).where(JobApplication.job_id == db_job_id)
    )
    statuses = res.scalars().all()
    return sum(1 for st in statuses if not is_withdrawn_status(st))


async def check_job_accepting_applications(db: AsyncSession, job: Optional[JobDescription]) -> JobDescription:
    """
    Verify that `job` exists, is ACTIVE, has not passed its `closing_at` deadline,
    and has not reached its `max_applications` cap.
    """
    if not job:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Job not found")

    job_status = (
        getattr(job, "status", None)
        or ("ACTIVE" if getattr(job, "is_active", True) else "ARCHIVED")
    ).strip().upper()

    if job_status == "CLOSED":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                "This position is closed and is no longer accepting applications. "
                "Your saved profile and draft details have been kept so you can apply to other open positions."
            ),
        )
    if job_status == "ARCHIVED" or getattr(job, "is_active", True) is False:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This position is archived and is no longer accepting applications.",
        )
    if job_status == "DRAFT":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This position is not yet open for applications.",
        )

    closing_at = _to_naive_utc(getattr(job, "closing_at", None))
    if closing_at is not None and datetime.utcnow() >= closing_at:
        try:
            from app.services.job_description_service import auto_close_job
            await auto_close_job(db, job.job_id, reason="deadline_reached")
        except Exception:
            pass
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                "This position is closed and is no longer accepting applications. "
                "Your saved profile and draft details have been kept so you can apply to other open positions."
            ),
        )

    max_apps = getattr(job, "max_applications", None)
    if max_apps is not None and int(max_apps) > 0:
        submitted_count = await count_submitted_applications(db, job.id)
        if submitted_count >= int(max_apps):
            try:
                from app.services.job_description_service import auto_close_job
                await auto_close_job(db, job.job_id, reason="cap_reached")
            except Exception:
                pass
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=(
                    "This position has reached its maximum number of applications and is now full. "
                    "Your saved profile and draft details have been kept so you can apply to other open positions."
                ),
            )

    return job


def serialize_job_for_applicant(job: JobDescription) -> Dict[str, Any]:
    """Serialize job metadata for applicants without exposing scoring weights or thresholds."""
    closing_at = getattr(job, "closing_at", None)
    closing_iso = closing_at.isoformat() if isinstance(closing_at, datetime) else None
    closing_soon = False
    if closing_at is not None:
        naive_close = _to_naive_utc(closing_at)
        if naive_close is not None:
            remaining_sec = (naive_close - datetime.utcnow()).total_seconds()
            closing_soon = 0 < remaining_sec <= 3 * 86400

    return {
        "id": job.id,
        "job_id": str(getattr(job, "job_id", None) or job.id),
        "job_title": job.job_title,
        "department": getattr(job, "department", "") or "",
        "job_type": str(getattr(job, "job_type", "") or ""),
        "location": getattr(job, "location", "") or "",
        "salary_range": getattr(job, "salary_range", None),
        "description": getattr(job, "description", "") or "",
        "skills_requirements": getattr(job, "skills_requirements", None),
        "experience_requirements": getattr(job, "experience_requirements", None),
        "education_requirements": getattr(job, "education_requirements", None),
        "certifications_requirements": getattr(job, "certifications_requirements", None),
        "required_documents": list(getattr(job, "required_documents", None) or []),
        "require_resume_upload": bool(getattr(job, "require_resume_upload", False)),
        "status": (getattr(job, "status", None) or "ACTIVE").upper(),
        "closing_at": closing_iso,
        "closing_soon": closing_soon,
    }


def _clean_str(val: Any) -> str:
    if val is None:
        return ""
    return str(val).strip()


def canonicalize_form_snapshot(form_snapshot: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    """
    Produce a deterministic, canonical dict representation of the 8-step form snapshot
    so SHA-256 hashing is invariant to irrelevant key ordering or trailing whitespace,
    while any actual edit to applicant fields changes the hash.
    """
    src = form_snapshot if isinstance(form_snapshot, dict) else {}
    personal_raw = src.get("personal_info") if isinstance(src.get("personal_info"), dict) else {}
    personal = {
        "full_name": _clean_str(personal_raw.get("full_name")),
        "contact_email": _clean_str(personal_raw.get("contact_email") or personal_raw.get("email")).lower(),
        "phone": _clean_str(personal_raw.get("phone")),
        "location": _clean_str(personal_raw.get("location")),
        "address": _clean_str(personal_raw.get("address")),
        "summary": _clean_str(personal_raw.get("summary")),
        "linkedin_url": _clean_str(personal_raw.get("linkedin_url")),
        "portfolio_url": _clean_str(personal_raw.get("portfolio_url")),
    }

    edu_entries = []
    for e in (src.get("education_entries") or []):
        if not isinstance(e, dict):
            continue
        edu_entries.append({
            "level": _clean_str(e.get("level")),
            "degree_or_course": _clean_str(e.get("degree_or_course") or e.get("degree")),
            "field_of_study": _clean_str(e.get("field_of_study")),
            "institution": _clean_str(e.get("institution") or e.get("institution_name")),
            "start_year": _clean_str(e.get("start_year")),
            "end_year": _clean_str(e.get("end_year")),
            "is_current": bool(e.get("is_current", False)),
            "honors": _clean_str(e.get("honors")),
        })

    work_entries = []
    for w in (src.get("work_experience_entries") or src.get("work_experiences") or []):
        if not isinstance(w, dict):
            continue
        resps = w.get("responsibilities") or []
        if isinstance(resps, str):
            resps = [r.strip() for r in resps.splitlines() if r.strip()]
        else:
            resps = [_clean_str(r) for r in resps if _clean_str(r)]
        dur = w.get("duration_months")
        try:
            dur_val = int(dur) if dur is not None and str(dur).strip() != "" else None
        except (TypeError, ValueError):
            dur_val = None
        work_entries.append({
            "job_title": _clean_str(w.get("job_title") or w.get("role")),
            "company": _clean_str(w.get("company") or w.get("company_name")),
            "employment_type": _clean_str(w.get("employment_type")),
            "location": _clean_str(w.get("location")),
            "start_date": _clean_str(w.get("start_date")),
            "end_date": _clean_str(w.get("end_date")),
            "is_current": bool(w.get("is_current", False)),
            "duration_months": dur_val,
            "responsibilities": resps,
        })

    skills_list: List[str] = []
    seen_sk = set()
    for s in (src.get("skills") or []):
        name = _clean_str(s.get("name") if isinstance(s, dict) else s)
        if name and not is_no_value(name):
            key = normalize_skill_key(name) or name.lower()
            if key not in seen_sk:
                seen_sk.add(key)
                skills_list.append(name)

    certs_list = []
    for c in (src.get("certifications_trainings") or src.get("certifications") or []):
        if isinstance(c, dict):
            cname = _clean_str(c.get("name"))
            if not cname or is_no_value(cname):
                continue
            certs_list.append({
                "name": cname,
                "issuer": _clean_str(c.get("issuer")),
                "year": _clean_str(c.get("year")),
                "kind": _clean_str(c.get("kind") or "certification"),
            })
        elif isinstance(c, str) and _clean_str(c) and not is_no_value(c):
            certs_list.append({
                "name": _clean_str(c),
                "issuer": "",
                "year": "",
                "kind": "certification",
            })

    langs_list = []
    for l_item in (src.get("languages") or []):
        if isinstance(l_item, dict):
            lname = _clean_str(l_item.get("language"))
            if lname:
                langs_list.append({
                    "language": lname,
                    "proficiency": _clean_str(l_item.get("proficiency")),
                })
        elif isinstance(l_item, str) and _clean_str(l_item):
            langs_list.append({"language": _clean_str(l_item), "proficiency": ""})

    avail_raw = src.get("availability") if isinstance(src.get("availability"), dict) else {}
    availability = {
        "start_availability": _clean_str(avail_raw.get("start_availability")),
        "work_setup": _clean_str(avail_raw.get("work_setup")),
        "preferred_schedule": _clean_str(avail_raw.get("preferred_schedule")),
        "willing_to_relocate": avail_raw.get("willing_to_relocate") if isinstance(avail_raw.get("willing_to_relocate"), bool) else None,
        "notice_period": _clean_str(avail_raw.get("notice_period")),
    }

    docs_list = []
    for d in (src.get("documents") or []):
        if isinstance(d, dict):
            docs_list.append({
                "type": _clean_str(d.get("type") or "other"),
                "filename": _clean_str(d.get("filename")),
                "url": _clean_str(d.get("url")),
            })

    return {
        "personal_info": personal,
        "education_entries": edu_entries,
        "work_experience_entries": work_entries,
        "skills": sorted(skills_list, key=lambda x: x.lower()),
        "certifications_trainings": sorted(certs_list, key=lambda x: x["name"].lower()),
        "languages": sorted(langs_list, key=lambda x: x["language"].lower()),
        "availability": availability,
        "documents": docs_list,
    }


def canonicalize_followup_answers(followup_answers: Optional[List[Dict[str, Any]]]) -> List[Dict[str, Any]]:
    """Normalize follow-up answers into a deterministically ordered list."""
    normalized: List[Dict[str, Any]] = []
    for raw in (followup_answers or []):
        if not isinstance(raw, dict):
            continue
        field = _clean_str(raw.get("field") or raw.get("category")).lower()
        req = _clean_str(raw.get("requirement"))
        ans = _clean_str(raw.get("answer")).lower()
        if ans in ("some_experience", "partial", "related"):
            ans = "some"
        elif ans in ("true", "1", "confirmed"):
            ans = "yes"
        elif ans in ("false", "0", "none"):
            ans = "no"
        if not field and not req:
            continue
        years_val: Optional[float] = None
        if raw.get("years") is not None and str(raw.get("years")).strip() != "":
            try:
                years_val = round(max(0.0, float(raw.get("years"))), 2)
            except (TypeError, ValueError):
                years_val = None
        normalized.append({
            "field": field,
            "requirement": req,
            "answer": ans,
            "details": _clean_str(raw.get("details")),
            "years": years_val,
        })
    normalized.sort(key=lambda r: (r["field"], normalize_skill_key(r["requirement"]) or r["requirement"].lower()))
    return normalized


def compute_inputs_hash(
    form_snapshot: Optional[Dict[str, Any]],
    followup_answers: Optional[List[Dict[str, Any]]],
    job: JobDescription,
    threshold_used: float,
) -> str:
    """Compute SHA-256 over canonical form_snapshot + followup_answers + job requirements/weights/threshold."""
    payload = {
        "form": canonicalize_form_snapshot(form_snapshot),
        "answers": canonicalize_followup_answers(followup_answers),
        "job": {
            "id": job.id,
            "skills_requirements": normalize_requirement_text(getattr(job, "skills_requirements", None)) or "",
            "experience_requirements": normalize_requirement_text(getattr(job, "experience_requirements", None)) or "",
            "education_requirements": normalize_requirement_text(getattr(job, "education_requirements", None)) or "",
            "certifications_requirements": normalize_requirement_text(getattr(job, "certifications_requirements", None)) or "",
            "weights": get_job_scoring_weights(job),
            "threshold": round(float(threshold_used), 2),
        },
    }
    encoded = json.dumps(payload, sort_keys=True, ensure_ascii=True).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


async def start_specific_job_flow(
    db: AsyncSession,
    user_id: int,
    account_email: str,
    job_identifier: str | int,
) -> Dict[str, Any]:
    """
    Validate entry into the Specific Job Application flow:
    1. Job exists, is ACTIVE, not past closing_at, and not full (< max_applications).
    2. Candidate does not already have a non-withdrawn application for this job.
    3. Candidate has fewer than `max_active_applications` (default 3) active applications.
    Returns applicant-safe job summary + reusable structured ApplicantProfile.
    """
    from app.repositories.job_application_repository import JobApplicationRepository
    from app.services import job_application_service

    job = await resolve_job(db, job_identifier)
    await check_job_accepting_applications(db, job)

    existing = await job_application_service.check_duplicate(
        db, job.id, account_email or "", user_id=user_id
    )
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="You have already submitted an application for this position.",
        )

    cooldown_info = await job_application_service.get_not_selected_cooldown_status(
        db,
        job.id,
        user_id=user_id,
        candidate_email=account_email or "",
        job_title=job.job_title,
    )
    if cooldown_info is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=cooldown_info,
        )

    max_active = await system_config_service.get_max_active_applications(db)
    cand_apps = await JobApplicationRepository.get_by_user_id(
        db, user_id, fallback_email=account_email
    )
    active_apps = [a for a in cand_apps if is_application_active(getattr(a, "status", None))]
    if len(active_apps) >= max_active:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                f"Active application limit reached: You currently have {len(active_apps)} active "
                f"applications (maximum allowed: {max_active}). You cannot start a new application "
                "until one of your active applications is resolved or withdrawn."
            ),
        )

    profile = await structured_profile_service.get_or_create_profile(db, user_id)
    serialized_profile = await structured_profile_service.serialize_profile(db, profile)
    # Each new job application starts fresh with no pre-attached documents from prior applications
    serialized_profile["documents"] = []
    serialized_profile["draft_step"] = 1

    return {
        "job": serialize_job_for_applicant(job),
        "profile": serialized_profile,
        "active_applications_count": len(active_apps),
        "max_active_applications": max_active,
    }


async def build_job_followup_questions(
    db: AsyncSession,
    job_identifier: str | int,
    form_snapshot: Dict[str, Any],
    existing_answers: Optional[List[Dict[str, Any]]] = None,
    user_id: Optional[int] = None,
    account_email: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Inspect every job requirement against the applicant's structured form:
    - Confirmed directly in form -> not asked.
    - Related term found in profile -> asked with `match_hint="possible_match"` and `related_profile_evidence`.
    - Missing / unconfirmed -> asked with `match_hint="unconfirmed"`.
    - Education & experience tenure gaps -> asked if not already confirmed by form entries.
    A requirement fails ONLY after being answered.
    """
    job = await resolve_job(db, job_identifier)
    await check_job_accepting_applications(db, job)

    if user_id or account_email:
        from app.services import job_application_service
        cooldown_info = await job_application_service.get_not_selected_cooldown_status(
            db,
            job.id,
            user_id=user_id,
            candidate_email=account_email,
            job_title=job.job_title,
        )
        if cooldown_info is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=cooldown_info["message"],
            )

    try:
        matching_config = await get_matching_parameters(db)
    except Exception:
        matching_config = get_current_matching_config()

    # Evaluate against base form snapshot (without answers) so "Review my answers" still lists all follow-ups
    base_match_input = structured_profile_to_match_input(form_snapshot, followup_answers=[])
    rows = evaluate_requirements(
        base_match_input,
        job,
        normalize=_normalize_skill,
        related_terms=(matching_config or {}).get("related_terms"),
    )

    existing_map: Dict[Tuple[str, str], Dict[str, Any]] = {}
    for ans in canonicalize_followup_answers(existing_answers):
        existing_map[(ans["field"], _normalize_skill(ans["requirement"]))] = ans

    unconfirmed_items: List[Dict[str, Any]] = []
    idx = 1

    for row in rows:
        if row.get("source") == "Resume":
            continue
        field = row["field"]
        req_text = row["requirement"]
        norm_key = _normalize_skill(req_text)
        is_possible = row.get("status") == "Possible match"
        evidence_list = row.get("evidence") or []
        prev = existing_map.get((field, norm_key), {})
        unconfirmed_items.append({
            "id": f"fq_{idx}_{field}",
            "field": field,
            "category": field,
            "requirement": req_text,
            "match_hint": "possible_match" if is_possible else "unconfirmed",
            "related_evidence": ", ".join(str(x) for x in evidence_list[:3]) if evidence_list else None,
            "prev": prev,
        })
        idx += 1

    # Check experience duration requirement if candidate's explicit tenure is below required years
    exp_req_raw = normalize_requirement_text(getattr(job, "experience_requirements", None))
    if exp_req_raw:
        job_ctx = f"{getattr(job, 'description', '') or ''} {getattr(job, 'skills_requirements', '') or ''}"
        cand_years = float(base_match_input.get("years_experience") or 0.0)
        exp_check = calculate_experience_match(cand_years, job_ctx, exp_req_raw)
        req_yrs = int(exp_check.get("required_years") or 0)
        if exp_check.get("below_minimum") and req_yrs > 0:
            dur_label = f"At least {req_yrs} year{'s' if req_yrs != 1 else ''} of relevant work experience"
            already_covered = any(
                it["field"] == "experience"
                and (
                    _normalize_skill(it["requirement"]) == _normalize_skill(dur_label)
                    or re.search(r"\b\d+\s*(?:years?|yrs?)\b", it["requirement"], re.I)
                )
                for it in unconfirmed_items
            )
            if not already_covered:
                prev = existing_map.get(("experience", _normalize_skill(dur_label)), {})
                unconfirmed_items.append({
                    "id": f"fq_{idx}_experience",
                    "field": "experience",
                    "category": "experience",
                    "requirement": dur_label,
                    "match_hint": "possible_match" if cand_years > 0 else "unconfirmed",
                    "related_evidence": (
                        f"Your form currently lists {cand_years:g} year(s) of work experience"
                        if cand_years > 0
                        else None
                    ),
                    "prev": prev,
                })
                idx += 1

    # Check education requirement if configured and not already satisfied by form education entries
    edu_req_raw = normalize_requirement_text(getattr(job, "education_requirements", None))
    if edu_req_raw:
        edu_res = calculate_education_match(
            base_match_input.get("education") or base_match_input.get("degree") or "",
            getattr(job, "description", "") or "",
            education_req=edu_req_raw,
            education_entries=base_match_input.get("education_entries") or [],
        )
        edu_score = float(edu_res.get("score") or 0.0)
        if edu_score < 85.0:
            has_some_edu = bool(base_match_input.get("education_entries") or base_match_input.get("degree"))
            prev = existing_map.get(("education", _normalize_skill(edu_req_raw)), {})
            unconfirmed_items.append({
                "id": f"fq_{idx}_education",
                "field": "education",
                "category": "education",
                "requirement": edu_req_raw,
                "match_hint": "possible_match" if has_some_edu else "unconfirmed",
                "related_evidence": (
                    base_match_input.get("degree") or base_match_input.get("highest_educational_attainment")
                    if has_some_edu
                    else None
                ),
                "prev": prev,
            })
            idx += 1

    if not unconfirmed_items:
        return {
            "job_id": str(getattr(job, "job_id", None) or job.id),
            "job_title": job.job_title,
            "questions": [],
            "total_unconfirmed": 0,
        }

    # Generate clean phrasing via Gemini (with automatic deterministic fallback if Gemini fails/disabled)
    gemini_input = [
        {
            "id": item["id"],
            "category": item["category"],
            "requirement": item["requirement"],
            "match_hint": item["match_hint"],
            "related_evidence": item["related_evidence"],
        }
        for item in unconfirmed_items
    ]
    gen_res = gemini_service.generate_followup_questions_structured(
        gemini_input,
        job_title=job.job_title,
    )
    raw_qs: List[Any] = []
    if gen_res and gen_res.data:
        if isinstance(gen_res.data, dict):
            raw_qs = list(gen_res.data.get("questions") or [])
        else:
            raw_qs = list(getattr(gen_res.data, "questions", None) or [])

    polished_by_id: Dict[str, Any] = {}
    for q in raw_qs:
        qid = q.get("id") if isinstance(q, dict) else getattr(q, "id", None)
        if qid:
            polished_by_id[str(qid)] = q

    questions_out: List[Dict[str, Any]] = []
    for item in unconfirmed_items:
        polished = polished_by_id.get(item["id"])
        polished_q = (
            polished.get("question")
            if isinstance(polished, dict)
            else getattr(polished, "question", None)
        )
        polished_h = (
            polished.get("helper_text")
            if isinstance(polished, dict)
            else getattr(polished, "helper_text", None)
        )
        field = item["field"]
        req_text = item["requirement"]
        hint = item["match_hint"]
        evidence = item["related_evidence"]
        prev = item["prev"]

        default_q = (
            f"We noticed related background ({evidence}) in your profile. Do you meet '{req_text}'?"
            if hint == "possible_match" and evidence
            else (
                f"Do you hold the '{req_text}' certification or license?"
                if field == "certifications"
                else (
                    f"Have you completed or met the education requirement: '{req_text}'?"
                    if field == "education"
                    else f"Do you have hands-on experience with '{req_text}'?"
                )
            )
        )
        question_text = strip_percentages_and_scores(str(polished_q)) if polished_q else default_q
        helper_text = (
            strip_percentages_and_scores(str(polished_h))
            if polished_h
            else (
                "Possible match found in your profile — please confirm honestly. Answers may be discussed in your interview."
                if hint == "possible_match"
                else "Please answer honestly. Your response may be discussed during your interview."
            )
        )

        options = (
            ["yes", "no"]
            if field in ("certifications", "education")
            else ["yes", "some", "no"]
        )

        questions_out.append({
            "id": item["id"],
            "field": field,
            "category": field,
            "requirement": req_text,
            "question": question_text,
            "helper_text": helper_text,
            "match_hint": hint,
            "related_profile_evidence": evidence,
            "answer_type": "yes_some_no" if "some" in options else "yes_no",
            "options": options,
            "ask_years": field == "experience",
            "current_answer": prev.get("answer") or "",
            "current_details": prev.get("details") or "",
            "current_years": prev.get("years"),
        })

    return {
        "job_id": str(getattr(job, "job_id", None) or job.id),
        "job_title": job.job_title,
        "questions": questions_out,
        "total_unconfirmed": len(questions_out),
    }


def _apply_followup_answers_to_snapshot(
    form_snapshot: Dict[str, Any],
    followup_answers: List[Dict[str, Any]],
) -> Tuple[Dict[str, Any], List[Dict[str, Any]]]:
    """
    Prepare form_snapshot and clarification_responses so confirmed education, experience,
    skills, and certifications feed cleanly into `evaluate_structured_profile_deterministic`.
    """
    snap = copy.deepcopy(form_snapshot if isinstance(form_snapshot, dict) else {})
    norm_answers = canonicalize_followup_answers(followup_answers)

    edu_entries = list(snap.get("education_entries") or [])
    work_entries = list(snap.get("work_experience_entries") or [])

    for ans in norm_answers:
        if ans["field"] == "education" and ans["answer"] in ("yes", "some"):
            edu_entries.append({
                "level": ans["requirement"],
                "degree_or_course": ans["details"] or ans["requirement"],
                "field_of_study": "",
                "institution": "Confirmed in follow-up",
                "start_year": "",
                "end_year": "",
                "is_current": False,
                "honors": "",
            })
        elif ans["field"] == "experience" and ans["answer"] in ("yes", "some"):
            yrs = float(ans.get("years") or 0.0)
            if yrs <= 0:
                m_yr = re.search(r"(\d+(?:\.\d+)?)\s*\+?\s*(?:years?|yrs?)", ans["requirement"], re.I)
                if m_yr and ans["answer"] == "yes":
                    yrs = float(m_yr.group(1))
            extra_months = int(round(yrs * 12)) if yrs > 0 else 0
            current_months = sum(
                max(0, int(w.get("duration_months") or 0))
                for w in work_entries
                if isinstance(w, dict) and str(w.get("duration_months") or "").strip().isdigit()
            )
            shortfall = max(0, extra_months - current_months) if extra_months > 0 else 0
            work_entries.append({
                "job_title": ans["requirement"],
                "company": "Confirmed in follow-up",
                "start_date": "",
                "end_date": "",
                "is_current": False,
                "duration_months": shortfall,
                "responsibilities": [p for p in (ans["requirement"], ans.get("details") or "") if p],
            })

    snap["education_entries"] = edu_entries
    snap["work_experience_entries"] = work_entries
    return snap, norm_answers


def build_plain_areas_needing_attention(eval_result: Dict[str, Any], job: JobDescription) -> List[str]:
    """
    Build neutral, plain-language areas where the applicant's profile did not meet
    the position's requirements. Contains NO percentages, NO numeric scores, and NO weights.
    """
    areas: List[str] = []
    seen = set()

    def _add(msg: str) -> None:
        cleaned = strip_percentages_and_scores(msg)
        cleaned = re.sub(r"\b\d+(?:\.\d+)?\s*/\s*\d+\b", "", cleaned).strip(" -–—:;,.")
        if cleaned and cleaned.lower() not in seen:
            seen.add(cleaned.lower())
            areas.append(cleaned)

    req_evals = eval_result.get("requirement_evaluations") or []
    for row in req_evals:
        if not isinstance(row, dict):
            continue
        status_str = str(row.get("status") or "")
        field = str(row.get("field") or "")
        req_name = _clean_str(row.get("requirement"))
        if not req_name:
            continue
        if status_str in ("Does not meet", "Not confirmed", "Possible match"):
            if field == "certifications":
                _add(f"Required certification not found: {req_name}")
            elif field == "skills":
                _add(f"Required skill not met: {req_name}")
            elif field == "experience":
                _add(f"Required work experience not met: {req_name}")

    for sk in (eval_result.get("missing_skills") or [])[:4]:
        sk_clean = _clean_str(sk)
        if sk_clean:
            _add(f"Required skill not met: {sk_clean}")

    criteria = eval_result.get("criteria_evaluations") or {}
    edu_crit = criteria.get("education") if isinstance(criteria, dict) else None
    edu_score = float(eval_result.get("education_score") or 100.0)
    if (isinstance(edu_crit, dict) and str(edu_crit.get("status") or "").lower() in ("does not meet", "below minimum", "missing", "partial match")) or edu_score < 70.0:
        edu_req = normalize_requirement_text(getattr(job, "education_requirements", None))
        if edu_req:
            _add(f"Educational requirement not met: {edu_req}")

    exp_score = float(eval_result.get("experience_score") or 100.0)
    if eval_result.get("experience_below_minimum") or exp_score < 70.0:
        exp_req = normalize_requirement_text(getattr(job, "experience_requirements", None))
        if exp_req:
            _add("Relevant work experience does not meet the minimum requirement for this role")

    cert_score = float(eval_result.get("certifications_score") or 100.0)
    if cert_score < 70.0:
        cert_req = normalize_requirement_text(getattr(job, "certifications_requirements", None))
        if cert_req:
            _add(f"Required certification not found: {cert_req}")

    if not areas:
        _add("Overall qualifications and background do not yet meet all minimum requirements for this role")

    return areas[:6]


async def get_effective_job_threshold(db: AsyncSession, job: JobDescription) -> float:
    """Resolve per-job `eligibility_threshold` if set, otherwise global System Configuration default (80.0)."""
    job_thr = getattr(job, "eligibility_threshold", None)
    if job_thr is not None:
        return float(job_thr)
    return await system_config_service.get_eligibility_threshold(db)


async def run_eligibility_check(
    db: AsyncSession,
    user_id: Optional[int],
    account_email: Optional[str],
    job_identifier: str | int,
    form_snapshot: Dict[str, Any],
    followup_answers: Optional[List[Dict[str, Any]]] = None,
    followup_questions: Optional[List[Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    """
    Execute the deterministic Soft Eligibility Check for a specific job:
    - Unlimited re-checks allowed; every attempt is persisted with an incrementing `attempt_number`.
    - Computes `inputs_hash` over canonical `form_snapshot` + `followup_answers` + job config.
    - Returns NO percentage, NO numeric score, and NO weights to the applicant.
    """
    job = await resolve_job(db, job_identifier)
    await check_job_accepting_applications(db, job)

    if user_id or account_email:
        from app.services import job_application_service
        cooldown_info = await job_application_service.get_not_selected_cooldown_status(
            db,
            job.id,
            user_id=user_id,
            candidate_email=account_email,
            job_title=job.job_title,
        )
        if cooldown_info is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=cooldown_info["message"],
            )

    try:
        matching_config = await get_matching_parameters(db)
    except Exception:
        matching_config = get_current_matching_config()

    threshold_used = await get_effective_job_threshold(db, job)
    canonical_form = canonicalize_form_snapshot(form_snapshot)
    augmented_form, norm_answers = _apply_followup_answers_to_snapshot(form_snapshot, followup_answers or [])
    inputs_hash = compute_inputs_hash(form_snapshot, norm_answers, job, threshold_used)

    eval_result = evaluate_structured_profile_deterministic(
        augmented_form,
        job,
        followup_answers=norm_answers,
        normalized_overlay=None,
        matching_config=matching_config,
        threshold_override=threshold_used,
    )

    internal_score = round(float(eval_result.get("match_percentage") or 0.0), 1)
    passed = bool(internal_score >= threshold_used)
    areas = [] if passed else build_plain_areas_needing_attention(eval_result, job)

    personal = canonical_form.get("personal_info") or {}
    cand_name = personal.get("full_name") or ""
    cand_email = (account_email or personal.get("contact_email") or "").strip().lower()

    # Count previous attempts for this applicant + job (unlimited re-checks, every attempt logged)
    if user_id:
        cnt_stmt = select(func.count(EligibilityEvaluation.id)).where(
            EligibilityEvaluation.job_id == job.id,
            EligibilityEvaluation.user_id == user_id,
        )
    else:
        cnt_stmt = select(func.count(EligibilityEvaluation.id)).where(
            EligibilityEvaluation.job_id == job.id,
            func.lower(EligibilityEvaluation.candidate_email) == cand_email,
        )
    prev_count = int((await db.execute(cnt_stmt)).scalar() or 0)
    attempt_number = prev_count + 1

    per_criterion_snapshot = {
        "match_percentage": internal_score,
        "skills_score": eval_result.get("skills_score"),
        "experience_score": eval_result.get("experience_score"),
        "education_score": eval_result.get("education_score"),
        "certifications_score": eval_result.get("certifications_score"),
        "completeness_score": eval_result.get("completeness_score"),
        "applied_weights": eval_result.get("applied_weights"),
        "matched_skills": eval_result.get("matched_skills") or [],
        "missing_skills": eval_result.get("missing_skills") or [],
        "requirement_evaluations": eval_result.get("requirement_evaluations") or [],
        "criteria_evaluations": eval_result.get("criteria_evaluations") or {},
        "skills_reason": eval_result.get("skills_reason"),
        "experience_reason": eval_result.get("experience_reason"),
        "education_reason": eval_result.get("education_reason"),
        "certifications_reason": eval_result.get("certifications_reason"),
        "experience_gaps": eval_result.get("experience_gaps"),
        "required_degree": eval_result.get("required_degree"),
        "candidate_degree": eval_result.get("candidate_degree"),
        "required_certifications": eval_result.get("required_certifications"),
        "candidate_certifications": eval_result.get("candidate_certifications"),
        "ai_summary": eval_result.get("ai_summary"),
        "strengths": eval_result.get("strengths") or [],
        "weaknesses": eval_result.get("weaknesses") or [],
        "recommendations": eval_result.get("recommendations") or [],
    }

    ev = EligibilityEvaluation(
        user_id=user_id,
        job_id=job.id,
        inputs_hash=inputs_hash,
        attempt_number=attempt_number,
        per_criterion_results=per_criterion_snapshot,
        internal_score=internal_score,
        threshold_used=threshold_used,
        passed=passed,
        status="PASSED" if passed else "BELOW_THRESHOLD",
        acknowledged_below_minimum=False,
        acknowledged_at=None,
        form_snapshot=canonical_form,
        followup_questions=list(followup_questions or []),
        followup_answers=norm_answers,
        areas_needing_attention=areas,
        candidate_name=cand_name or None,
        candidate_email=cand_email or None,
    )
    db.add(ev)
    await db.commit()
    await db.refresh(ev)

    return {
        "evaluation_id": ev.id,
        "inputs_hash": ev.inputs_hash,
        "attempt_number": ev.attempt_number,
        "passed": ev.passed,
        "status": ev.status,
        "neutral_message": None if ev.passed else NEUTRAL_BELOW_MESSAGE,
        "areas_needing_attention": areas,
        "requires_acknowledgement": not ev.passed,
        "confirmation_prompt": None if ev.passed else SUBMIT_ANYWAY_CONFIRMATION,
        "choices": (
            ["continue_to_submit"]
            if ev.passed
            else ["review_answers", "submit_anyway", "see_other_positions"]
        ),
    }


async def acknowledge_below_threshold_evaluation(
    db: AsyncSession,
    user_id: Optional[int],
    account_email: Optional[str],
    evaluation_id: int,
    inputs_hash: str,
) -> Dict[str, Any]:
    """
    Record the applicant's server-side acknowledgement timestamp when choosing
    "Submit anyway" -> "Yes, submit" on a below-threshold evaluation.
    """
    res = await db.execute(
        select(EligibilityEvaluation).where(EligibilityEvaluation.id == evaluation_id)
    )
    ev = res.scalar_one_or_none()
    if not ev:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Eligibility evaluation not found.",
        )

    if ev.user_id is not None:
        if not user_id or int(ev.user_id) != int(user_id):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="This eligibility evaluation belongs to another applicant.",
            )
    elif account_email and ev.candidate_email:
        if ev.candidate_email.strip().lower() != account_email.strip().lower():
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="This eligibility evaluation belongs to another applicant.",
            )

    if ev.application_id is not None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This eligibility evaluation has already been used for a submitted application.",
        )

    if (inputs_hash or "").strip() != ev.inputs_hash:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Inputs hash mismatch. Please run the eligibility check again.",
        )

    now = datetime.utcnow()
    ev.acknowledged_below_minimum = True
    ev.acknowledged_at = now
    await db.commit()
    await db.refresh(ev)

    return {
        "evaluation_id": ev.id,
        "inputs_hash": ev.inputs_hash,
        "acknowledged_below_minimum": True,
        "acknowledged_at": ev.acknowledged_at,
    }


def extract_resume_url_from_submission(
    *,
    application_in: Any = None,
    form_snapshot: Optional[Dict[str, Any]] = None,
    resume_file_meta: Optional[Dict[str, Any]] = None,
) -> Optional[str]:
    direct = (getattr(application_in, "resume_url", None) or "").strip() if application_in is not None else ""
    if direct:
        return direct
    if isinstance(resume_file_meta, dict):
        meta_url = str(resume_file_meta.get("url") or "").strip()
        if meta_url:
            return meta_url
    if isinstance(form_snapshot, dict):
        for doc in (form_snapshot.get("documents") or []):
            if not isinstance(doc, dict):
                continue
            if str(doc.get("type") or "").strip().lower() == "resume":
                doc_url = str(doc.get("url") or "").strip()
                if doc_url:
                    return doc_url
    return None


def has_valid_attached_resume(
    *,
    application_in: Any = None,
    form_snapshot: Optional[Dict[str, Any]] = None,
    resume_file_meta: Optional[Dict[str, Any]] = None,
    allow_temp_path: bool = False,
) -> bool:
    if extract_resume_url_from_submission(
        application_in=application_in,
        form_snapshot=form_snapshot,
        resume_file_meta=resume_file_meta,
    ):
        return True
    allowed_keys = ("url", "storage_path", "temp_path") if allow_temp_path else ("url", "storage_path")
    if isinstance(resume_file_meta, dict):
        if any(str(resume_file_meta.get(k) or "").strip() for k in allowed_keys):
            return True
    if isinstance(form_snapshot, dict):
        for doc in (form_snapshot.get("documents") or []):
            if not isinstance(doc, dict):
                continue
            if str(doc.get("type") or "").strip().lower() == "resume":
                if any(str(doc.get(k) or "").strip() for k in allowed_keys):
                    return True
    return False


async def verify_server_submit_gate(
    db: AsyncSession,
    user_id: Optional[int],
    account_email: Optional[str],
    job: JobDescription,
    application_in: Any,
    existing_application_id: Optional[int] = None,
) -> Tuple[EligibilityEvaluation, Dict[str, Any]]:
    """
    Enforce the Phase 3 server submit gate on `POST /applications`:
    1. Re-check job is ACTIVE, not past closing_at, and not full.
    2. Require an attached resume when `job.require_resume_upload` is True.
    3. Require a stored `EligibilityEvaluation` (`eligibility_evaluation_id`) for this job & applicant.
    4. Recompute `inputs_hash` from the submitted `form_snapshot` and `followup_answers` and verify
       it matches `ev.inputs_hash` AND `eligibility_inputs_hash` (any edit invalidates the check).
    5. For below-threshold evaluations (`not ev.passed`), require server-recorded
       `ev.acknowledged_below_minimum is True` and `ev.acknowledged_at is not None`.
    Returns `(ev, derived_application_fields)`.
    """
    await check_job_accepting_applications(db, job)

    eval_id = getattr(application_in, "eligibility_evaluation_id", None)
    provided_hash = (getattr(application_in, "eligibility_inputs_hash", None) or "").strip()
    submitted_form = getattr(application_in, "form_snapshot", None)
    submitted_answers = (
        getattr(application_in, "followup_answers", None)
        if getattr(application_in, "followup_answers", None) is not None
        else getattr(application_in, "clarification_responses", None)
    ) or []

    if bool(getattr(job, "require_resume_upload", False)) and not has_valid_attached_resume(
        application_in=application_in,
        form_snapshot=submitted_form if isinstance(submitted_form, dict) else None,
    ):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This position requires a resume/CV upload. Please upload a valid resume file before submitting your application.",
        )

    if not eval_id or not provided_hash:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Eligibility check required before submitting an application.",
        )

    if not isinstance(submitted_form, dict) or not submitted_form:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Structured application form snapshot is required for submission.",
        )

    res = await db.execute(
        select(EligibilityEvaluation).where(EligibilityEvaluation.id == int(eval_id))
    )
    ev = res.scalar_one_or_none()
    if not ev:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid eligibility evaluation.",
        )

    if int(ev.job_id) != int(job.id):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Eligibility evaluation does not match the target position.",
        )

    if ev.user_id is not None:
        if not user_id or int(ev.user_id) != int(user_id):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Eligibility evaluation belongs to another applicant.",
            )
    else:
        cand_email = (account_email or getattr(application_in, "candidate_email", None) or "").strip().lower()
        if ev.candidate_email and cand_email and ev.candidate_email.strip().lower() != cand_email:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Eligibility evaluation belongs to another applicant.",
            )

    if ev.application_id is not None and ev.application_id != existing_application_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This eligibility evaluation has already been used for a submitted application.",
        )

    recomputed_hash = compute_inputs_hash(submitted_form, submitted_answers, job, ev.threshold_used)
    if provided_hash != ev.inputs_hash or recomputed_hash != ev.inputs_hash:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                "Your application form or follow-up answers changed after the eligibility check. "
                "Please run the eligibility check again before submitting."
            ),
        )

    if not ev.passed:
        if not ev.acknowledged_below_minimum or ev.acknowledged_at is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Below-minimum acknowledgement is required before submitting this application.",
            )

    # Derive canonical application columns from the verified snapshot + deterministic evaluation
    augmented_form, norm_answers = _apply_followup_answers_to_snapshot(ev.form_snapshot, ev.followup_answers)
    match_input = structured_profile_to_match_input(augmented_form, followup_answers=norm_answers)
    resolved_input = apply_confirmations(match_input, (ev.per_criterion_results or {}).get("requirement_evaluations") or [])
    pcr = ev.per_criterion_results or {}

    below_proceeded = not ev.passed
    ack_at = ev.acknowledged_at if below_proceeded else None
    flag_text = BELOW_MINIMUM_FLAG if below_proceeded else None

    eligibility_snapshot = {
        "evaluation_id": ev.id,
        "attempt_number": ev.attempt_number,
        "inputs_hash": ev.inputs_hash,
        "passed": ev.passed,
        "status": ev.status,
        "internal_score": ev.internal_score,
        "threshold_used": ev.threshold_used,
        "acknowledged_below_minimum": bool(ev.acknowledged_below_minimum),
        "acknowledged_at": ack_at.isoformat() if ack_at else None,
        "areas_needing_attention": list(ev.areas_needing_attention or []),
        "evaluated_at": ev.created_at.isoformat() if ev.created_at else None,
    }

    skills_list = resolved_input.get("skills_list") or match_input.get("skills_list") or []
    certs_str = resolved_input.get("certifications") or match_input.get("certifications") or None

    derived_fields: Dict[str, Any] = {
        "form_snapshot": ev.form_snapshot,
        "followup_questions": list(ev.followup_questions or []),
        "followup_answers": norm_answers,
        "clarification_responses": norm_answers,
        "skills": skills_list,
        "certifications": certs_str,
        "candidate_certifications": certs_str,
        "work_experiences": match_input.get("work_experiences") or [],
        "total_experience_months": match_input.get("total_experience_months") or 0,
        "education_entries": match_input.get("education_entries") or [],
        "degree": match_input.get("degree") or None,
        "college": match_input.get("college") or None,
        "highest_educational_attainment": match_input.get("highest_educational_attainment") or None,
        "job_title": match_input.get("job_title") or getattr(application_in, "job_title", None),
        "company": match_input.get("company") or getattr(application_in, "company", None),
        "relevant_experience": match_input.get("experience") or getattr(application_in, "relevant_experience", None),
        "match_score": ev.internal_score,
        "skills_score": pcr.get("skills_score"),
        "experience_score": pcr.get("experience_score"),
        "education_score": pcr.get("education_score"),
        "certifications_score": pcr.get("certifications_score"),
        "completeness_score": pcr.get("completeness_score"),
        "applied_weights": pcr.get("applied_weights"),
        "matched_skills": pcr.get("matched_skills") or [],
        "missing_skills": pcr.get("missing_skills") or [],
        "requirement_evaluations": pcr.get("requirement_evaluations") or [],
        "skills_reason": pcr.get("skills_reason"),
        "experience_reason": pcr.get("experience_reason"),
        "education_reason": pcr.get("education_reason"),
        "certifications_reason": pcr.get("certifications_reason"),
        "experience_gaps": pcr.get("experience_gaps"),
        "required_degree": pcr.get("required_degree"),
        "candidate_degree": pcr.get("candidate_degree"),
        "required_certifications": pcr.get("required_certifications"),
        "candidate_certifications": pcr.get("candidate_certifications") or certs_str,
        "ai_summary": pcr.get("ai_summary"),
        "strengths": pcr.get("strengths") or [],
        "weaknesses": pcr.get("weaknesses") or [],
        "recommendations": pcr.get("recommendations") or [],
        "eligibility_evaluation_id": ev.id,
        "eligibility_inputs_hash": ev.inputs_hash,
        "eligibility_snapshot": eligibility_snapshot,
        "below_minimum_proceeded": below_proceeded,
        "below_minimum_acknowledged_at": ack_at,
        "eligibility_flag": flag_text,
    }
    resolved_resume_url = extract_resume_url_from_submission(
        application_in=application_in,
        form_snapshot=ev.form_snapshot if isinstance(ev.form_snapshot, dict) else submitted_form,
    )
    if resolved_resume_url and not (getattr(application_in, "resume_url", None) or "").strip():
        derived_fields["resume_url"] = resolved_resume_url
    return ev, derived_fields


_SCORE_KEYS_TO_NULL = (
    "match_score",
    "skills_score",
    "experience_score",
    "education_score",
    "certifications_score",
    "completeness_score",
    "applied_weights",
    "ai_summary",
    "strengths",
    "weaknesses",
    "recommendations",
    "skills_reason",
    "experience_reason",
    "education_reason",
    "certifications_reason",
    "experience_gaps",
    "matched_skills",
    "missing_skills",
    "requirement_evaluations",
    "hr_shortlist_notes",
    "hr_decision_note",
    "hr_decision_by",
)


def is_hr_or_admin(current_user: Optional[dict]) -> bool:
    if not current_user:
        return False
    return (current_user.get("role") or "").strip().upper() in ("HR", "ADMIN")


def sanitize_application_for_applicant(app_or_dict: Any) -> Dict[str, Any]:
    """
    Strip ALL match percentages, numeric scores, per-criterion HR breakdowns, and weights
    from an application payload before returning it to an applicant.
    """
    from app.schemas.job_application_schema import JobApplicationResponse

    if isinstance(app_or_dict, dict):
        data = copy.deepcopy(app_or_dict)
    else:
        data = JobApplicationResponse.model_validate(app_or_dict).model_dump(mode="json")

    for key in _SCORE_KEYS_TO_NULL:
        if key in data:
            data[key] = None

    if isinstance(data.get("job"), dict):
        job_copy = dict(data["job"])
        for jk in (
            "scoring_weights",
            "final_score_weights",
            "eligibility_threshold",
            "assessment_form_url",
            "assessment_form_id",
            "assessment_prefill_entry",
            "max_applications",
            "submitted_applications_count",
        ):
            job_copy.pop(jk, None)
        data["job"] = job_copy

    if isinstance(data.get("eligibility_snapshot"), dict):
        snap = dict(data["eligibility_snapshot"])
        snap.pop("internal_score", None)
        snap.pop("threshold_used", None)
        snap.pop("per_criterion_results", None)
        data["eligibility_snapshot"] = snap

    if isinstance(data.get("other_applications"), list):
        cleaned_others = []
        for oa in data["other_applications"]:
            if isinstance(oa, dict):
                oa_copy = dict(oa)
                oa_copy["match_score"] = None
                cleaned_others.append(oa_copy)
        data["other_applications"] = cleaned_others

    if isinstance(data.get("recommended_positions"), list):
        cleaned_recs = []
        for rec in data["recommended_positions"]:
            if isinstance(rec, dict):
                rec_copy = dict(rec)
                for rk in (
                    "match_percentage",
                    "skills_score",
                    "experience_score",
                    "education_score",
                    "certifications_score",
                ):
                    rec_copy.pop(rk, None)
                if rec_copy.get("reason"):
                    rec_copy["reason"] = strip_percentages_and_scores(str(rec_copy["reason"]))
                cleaned_recs.append(rec_copy)
        data["recommended_positions"] = cleaned_recs

    return data


# ---------------------------------------------------------------------------
# Phase 4: General Application Flow (System Finds Jobs — Zero Percentages)
# ---------------------------------------------------------------------------


def _build_plain_fit_reasons_for_job(
    job: JobDescription,
    det_scores: Dict[str, Any],
    possible_evidence: List[str],
    match_input: Dict[str, Any],
) -> List[str]:
    """Deterministic 1–2 plain-language fit reasons with strictly zero percentages or scores."""
    reasons: List[str] = []
    matched_skills = [
        strip_percentages_and_scores(str(s)).strip()
        for s in (det_scores.get("matched_skills") or [])
        if str(s or "").strip()
    ]
    if matched_skills:
        reasons.append(
            f"Your skills in {', '.join(matched_skills[:3])} align with the core requirements of this role."
        )
    elif possible_evidence:
        clean_ev = [strip_percentages_and_scores(str(x)).strip() for x in possible_evidence if str(x or "").strip()]
        if clean_ev:
            reasons.append(
                f"Your background with {', '.join(clean_ev[:2])} relates closely to the tools used in this position."
            )

    exp_score = float(det_scores.get("experience_score") or 0.0)
    years_exp = float(match_input.get("years_experience") or 0.0)
    if len(reasons) < 2 and exp_score >= 70.0 and years_exp > 0:
        reasons.append("Your work experience background aligns well with the responsibilities of this opening.")

    edu_score = float(det_scores.get("education_score") or 0.0)
    cand_deg = strip_percentages_and_scores(
        str(match_input.get("degree") or match_input.get("highest_educational_attainment") or "")
    ).strip()
    if len(reasons) < 2 and edu_score >= 80.0 and cand_deg:
        reasons.append(f"Your educational background ({cand_deg}) supports the qualifications for this role.")

    if not reasons:
        reasons.append("Your profile aligns with the main qualifications for this open position.")

    cleaned: List[str] = []
    for r in reasons[:2]:
        txt = strip_percentages_and_scores(r).strip()
        if txt:
            if txt[-1] not in ".!?":
                txt = f"{txt}."
            cleaned.append(txt)
    return cleaned or ["Your profile aligns with the main qualifications for this open position."]


async def start_general_application_flow(
    db: AsyncSession,
    *,
    user_id: int,
    account_email: str,
) -> Dict[str, Any]:
    """Load reusable structured ApplicantProfile and active-application count for General Application."""
    from app.repositories.job_application_repository import JobApplicationRepository

    max_active = await system_config_service.get_max_active_applications(db)
    cand_apps = await JobApplicationRepository.get_by_user_id(
        db, user_id, fallback_email=account_email
    )
    active_apps = [a for a in cand_apps if is_application_active(getattr(a, "status", None))]

    profile = await structured_profile_service.get_or_create_profile(db, user_id)
    serialized_profile = await structured_profile_service.serialize_profile(db, profile)
    # Start General Application with an empty documents list so prior uploads do not carry over
    serialized_profile["documents"] = []
    serialized_profile["draft_step"] = 1

    return {
        "profile": serialized_profile,
        "active_applications_count": len(active_apps),
        "max_active_applications": max_active,
        "at_application_limit": len(active_apps) >= max_active,
    }


async def recommend_jobs_for_general_application(
    db: AsyncSession,
    *,
    user_id: int,
    account_email: str,
    form_snapshot: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """
    Phase 4 General Application job recommendation engine:
    1. Saves `form_snapshot` to `ApplicantProfile` so the profile is persisted and reused
       when continuing to `/candidate/apply/{job_id}?stage=followups` and on future applications.
    2. Filters to ACTIVE, non-expired (`closing_at`), not-full (`< max_applications` excluding withdrawn)
       jobs that the applicant has not already applied to.
    3. Scores deterministically on the backend to select & order suitable jobs by fit.
    4. Attaches 1–2 plain-language reasons per job (via Gemini with automatic deterministic fallback)
       and strips ALL percentages, numeric scores, and weights before returning to the applicant.
    """
    from app.repositories.job_application_repository import JobApplicationRepository
    from app.repositories.job_description_repository import JobDescriptionRepository

    if isinstance(form_snapshot, dict) and form_snapshot:
        upsert_payload: Dict[str, Any] = {}
        for key in (
            "personal_info",
            "education_entries",
            "work_experience_entries",
            "skills",
            "certifications_trainings",
            "languages",
            "availability",
            "expected_salary",
            "documents",
            "field_sources",
            "uncertain_fields",
            "confirmed_details_correct",
        ):
            if key in form_snapshot and form_snapshot[key] is not None:
                upsert_payload[key] = form_snapshot[key]
        if upsert_payload:
            serialized_profile = await structured_profile_service.upsert_profile(
                db, user_id, upsert_payload
            )
        else:
            prof_obj = await structured_profile_service.get_or_create_profile(db, user_id)
            serialized_profile = await structured_profile_service.serialize_profile(db, prof_obj)
    else:
        prof_obj = await structured_profile_service.get_or_create_profile(db, user_id)
        serialized_profile = await structured_profile_service.serialize_profile(db, prof_obj)

    from app.services import job_application_service
    max_active = await system_config_service.get_max_active_applications(db)
    cand_apps = await JobApplicationRepository.get_by_user_id(
        db, user_id, fallback_email=account_email
    )
    active_apps = [a for a in cand_apps if is_application_active(getattr(a, "status", None))]
    cooldowns_by_job = await job_application_service.get_candidate_not_selected_cooldowns(
        db, user_id=user_id, candidate_email=account_email
    )
    applied_job_pks = {
        int(a.job_id)
        for a in cand_apps
        if getattr(a, "job_id", None) is not None
        and not is_withdrawn_status(getattr(a, "status", None))
        and not is_not_selected_status(getattr(a, "status", None))
    } | set(cooldowns_by_job.keys())

    saved_ids = {str(x) for x in (serialized_profile.get("saved_job_ids") or [])}
    notify_enabled = bool(serialized_profile.get("notify_new_openings"))

    snapshot_for_eval = form_snapshot if isinstance(form_snapshot, dict) and form_snapshot else serialized_profile
    match_input = structured_profile_to_match_input(snapshot_for_eval, followup_answers=[])

    try:
        matching_config = await get_matching_parameters(db)
    except Exception:
        matching_config = get_current_matching_config()

    all_active_jobs = await JobDescriptionRepository.get_all_active(
        db, skip=0, limit=200, include_inactive=False, include_archived=False
    )

    now_utc = datetime.utcnow()
    ranked_candidates: List[Dict[str, Any]] = []

    for job in all_active_jobs:
        job_status = (
            getattr(job, "status", None)
            or ("ACTIVE" if getattr(job, "is_active", True) else "ARCHIVED")
        ).strip().upper()
        if job_status != "ACTIVE" or getattr(job, "is_active", True) is False:
            continue
        if int(job.id) in applied_job_pks:
            continue

        closing_at = _to_naive_utc(getattr(job, "closing_at", None))
        if closing_at is not None and now_utc >= closing_at:
            continue

        max_apps = getattr(job, "max_applications", None)
        if max_apps is not None and int(max_apps) > 0:
            submitted_count = await count_submitted_applications(db, job.id)
            if submitted_count >= int(max_apps):
                continue

        det = evaluate_structured_profile_deterministic(
            snapshot_for_eval,
            job,
            followup_answers=[],
            normalized_overlay=None,
            matching_config=matching_config,
        )
        req_rows = evaluate_requirements(
            match_input,
            job,
            normalize=_normalize_skill,
            related_terms=(matching_config or {}).get("related_terms"),
        )

        score = float(det.get("match_percentage") or 0.0)
        matched_skills = list(det.get("matched_skills") or [])
        possible_rows = [r for r in req_rows if r.get("status") == "Possible match"]
        possible_evidence: List[str] = []
        for pr in possible_rows:
            for ev_item in (pr.get("evidence") or []):
                if str(ev_item).strip() and str(ev_item).strip() not in possible_evidence:
                    possible_evidence.append(str(ev_item).strip())

        has_skill_reqs = bool(normalize_requirement_text(getattr(job, "skills_requirements", None)))
        if has_skill_reqs:
            is_suitable = (
                ((len(matched_skills) > 0 or len(possible_rows) > 0) and score >= 25.0)
                or score >= 55.0
            )
        else:
            is_suitable = score >= 40.0

        if not is_suitable:
            continue

        ranked_candidates.append(
            {
                "job": job,
                "score": score,
                "matched_skills": matched_skills,
                "possible_count": len(possible_rows),
                "possible_evidence": possible_evidence,
                "det": det,
            }
        )

    if not ranked_candidates:
        return {
            "recommendations": [],
            "empty_message": NO_SUITABLE_JOBS_MESSAGE,
            "notify_new_openings": notify_enabled,
            "active_applications_count": len(active_apps),
            "max_active_applications": max_active,
            "at_application_limit": len(active_apps) >= max_active,
        }

    ranked_candidates.sort(
        key=lambda item: (
            round(item["score"], 2),
            len(item["matched_skills"]),
            item["possible_count"],
            int(getattr(item["job"], "id", 0) or 0),
        ),
        reverse=True,
    )
    top_items = ranked_candidates[:10]

    profile_summary = {
        "skills": list(match_input.get("skills_list") or []),
        "highest_education_label": match_input.get("highest_educational_attainment") or match_input.get("degree") or "",
        "degree": match_input.get("degree") or "",
        "education_entries": list(match_input.get("education_entries") or []),
        "work_experience_entries": list(match_input.get("work_experiences") or []),
        "years_experience": match_input.get("years_experience") or 0,
        "certifications": [
            c.get("name") if isinstance(c, dict) else str(c)
            for c in (serialized_profile.get("certifications_trainings") or [])
        ],
        "languages": [
            l.get("language") if isinstance(l, dict) else str(l)
            for l in (serialized_profile.get("languages") or [])
        ],
    }
    jobs_for_gemini = [
        {
            "job_id": str(getattr(it["job"], "job_id", None) or it["job"].id),
            "job_title": it["job"].job_title,
            "department": getattr(it["job"], "department", "") or "",
            "skills_requirements": getattr(it["job"], "skills_requirements", "") or "",
            "experience_requirements": getattr(it["job"], "experience_requirements", "") or "",
            "education_requirements": getattr(it["job"], "education_requirements", "") or "",
            "certifications_requirements": getattr(it["job"], "certifications_requirements", "") or "",
            "matched_skills": it["matched_skills"] or it["possible_evidence"],
        }
        for it in top_items
    ]

    ai_reasons_by_job_id: Dict[str, List[str]] = {}
    try:
        gem_res = await asyncio.to_thread(
            gemini_service.generate_job_recommendations_reasons,
            profile_summary,
            jobs_for_gemini,
            consent_given=bool(serialized_profile.get("ai_consent_given")),
        )
        raw_recs = (gem_res.data or {}).get("recommendations") if gem_res and isinstance(gem_res.data, dict) else []
        for rec in (raw_recs or []):
            if not isinstance(rec, dict):
                continue
            jid = str(rec.get("job_id") or "").strip()
            cleaned_list: List[str] = []
            for r_txt in (rec.get("reasons") or [])[:2]:
                clean_r = strip_percentages_and_scores(str(r_txt or "")).strip()
                if clean_r:
                    if clean_r[-1] not in ".!?":
                        clean_r = f"{clean_r}."
                    cleaned_list.append(clean_r)
            if jid and cleaned_list:
                ai_reasons_by_job_id[jid] = cleaned_list[:2]
    except Exception as exc:
        logger.warning("General application recommendation reason generation fell back to deterministic: %s", exc)

    recommendations_out: List[Dict[str, Any]] = []
    for it in top_items:
        job_obj = it["job"]
        job_str_id = str(getattr(job_obj, "job_id", None) or job_obj.id)
        reasons = ai_reasons_by_job_id.get(job_str_id) or _build_plain_fit_reasons_for_job(
            job_obj,
            it["det"],
            it["possible_evidence"],
            match_input,
        )
        recommendations_out.append(
            {
                "job": serialize_job_for_applicant(job_obj),
                "reasons": reasons[:2],
                "is_saved": job_str_id in saved_ids or str(job_obj.id) in saved_ids,
            }
        )

    return {
        "recommendations": recommendations_out,
        "empty_message": None,
        "notify_new_openings": notify_enabled,
        "active_applications_count": len(active_apps),
        "max_active_applications": max_active,
        "at_application_limit": len(active_apps) >= max_active,
    }
