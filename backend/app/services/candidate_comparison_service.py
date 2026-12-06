import logging
import re
from typing import List, Optional, Dict, Any
from collections import Counter
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func, or_
from fastapi import HTTPException

from app.models.job_application import JobApplication
from app.models.job_description import JobDescription
from app.models.user import User
from app.services.job_matching_service import calculate_match_score
from app.services.requirement_rules import STATUS_MANUAL_REVIEW

logger = logging.getLogger(__name__)


MAX_COMPARE_CANDIDATES = 3


def normalize_email(email: Optional[str]) -> str:
    return (email or "").strip().lower()


def normalize_phone(phone: Optional[str]) -> str:
    return re.sub(r"[^0-9]", "", phone or "")


def _merge_unique_bullets(primary: List[str], secondary: List[str], max_items: int = 8) -> List[str]:
    merged: List[str] = []
    seen: set[str] = set()
    for src in (primary or [], secondary or []):
        for item in src:
            clean = str(item or "").strip()
            key = re.sub(r"[^a-z0-9]+", " ", clean.lower()).strip()
            if clean and key and key not in seen:
                seen.add(key)
                merged.append(clean)
                if len(merged) >= max_items:
                    return merged
    return merged


def _build_deterministic_ai_comparison(ref_job: JobDescription, candidates_result: List[Dict[str, Any]]) -> Dict[str, Any]:
    """Deterministic fallback comparison summary when Gemini is disabled or unavailable."""
    ordered = sorted(
        candidates_result,
        key=lambda c: (
            c.get("match_score", 0),
            c.get("skills_score", 0),
            c.get("experience_score", 0),
            c.get("education_score", 0),
            c.get("certifications_score", 0),
        ),
        reverse=True,
    )
    job_title = getattr(ref_job, "job_title", None) or "the selected position"
    if not ordered:
        return {
            "ai_powered": False,
            "model_used": "nlp",
            "gemini_model": None,
            "evaluated_for_job": job_title,
            "recommended_candidate": "",
            "overall_summary": "",
            "decision_rationale": "",
            "criterion_comparison": {},
            "comparative_insights": [],
            "hiring_next_steps": [],
            "rankings": [],
        }

    top = ordered[0]
    runner_up = ordered[1] if len(ordered) > 1 else None
    all_zero = all((c.get("match_score") or 0) == 0 for c in ordered)

    if all_zero:
        summary = (
            f"None of the {len(ordered)} selected candidates currently meet the automatic match requirements for {job_title}. "
            f"Review each person's resume, related experience, and transferable skills before moving forward."
        )
        rationale = f"Every compared candidate scored 0% against the listed requirements for {job_title}."
    elif runner_up and top.get("match_score") == runner_up.get("match_score"):
        summary = (
            f"{top['name']} and {runner_up['name']} are tied at {top['match_score']}% overall for {job_title}. "
            f"Compare their matched skills, years of hands-on work, and education below to choose who fits the team best."
        )
        rationale = (
            f"Both {top['name']} (Skills {top.get('skills_score', 0)}%, Experience {top.get('experience_score', 0)}%) "
            f"and {runner_up['name']} (Skills {runner_up.get('skills_score', 0)}%, Experience {runner_up.get('experience_score', 0)}%) "
            f"earned the same overall score for {job_title}."
        )
    else:
        margin = (top.get("match_score", 0) - runner_up.get("match_score", 0)) if runner_up else 0
        summary = (
            f"{top['name']} is the strongest choice for {job_title} with an overall match of {top.get('match_score', 0)}%"
            + (f", ahead of {runner_up['name']} ({runner_up.get('match_score', 0)}%) by {margin} points. " if runner_up else ". ")
            + f"{top['name']} scored {top.get('skills_score', 0)}% in required skills, {top.get('experience_score', 0)}% in work experience, "
            + f"and {top.get('education_score', 0)}% in education."
        )
        rationale = (
            f"{top['name']} ranks above {runner_up['name']} for {job_title} because they match more core job requirements "
            f"({len(top.get('matched_skills') or [])} matched required skills compared to {len(runner_up.get('matched_skills') or [])})."
            if runner_up
            else f"{top['name']} has the highest match across the key job requirements for {job_title}."
        )

    def _leader_note(score_key: str, label: str) -> str:
        ranked_cat = sorted(ordered, key=lambda c: c.get(score_key, 0), reverse=True)
        lead = ranked_cat[0]
        parts = [f"{c['name']} ({c.get(score_key, 0)}%)" for c in ranked_cat]
        return f"{lead['name']} leads in {label} for {job_title}: " + " vs ".join(parts) + "."

    criterion_comparison = {
        "skills_fit": _leader_note("skills_score", "Skills"),
        "experience_fit": _leader_note("experience_score", "Work Experience"),
        "education_fit": _leader_note("education_score", "Education"),
        "certifications_fit": _leader_note("certifications_score", "Certifications"),
    }

    insights = [
        f"Current ranking for {job_title}: " + " > ".join(f"#{i + 1} {c['name']} ({c.get('match_score', 0)}%)" for i, c in enumerate(ordered)) + ".",
        criterion_comparison["skills_fit"],
        criterion_comparison["experience_fit"],
        criterion_comparison["education_fit"],
    ]

    hiring_next_steps = (
        [
            f"Review each candidate's full profile and consider widening the candidate search for {job_title}.",
            "Check if any candidate has related experience that was not clearly listed as keywords on their resume.",
        ]
        if all_zero
        else [
            f"Invite {top['name']} for an interview first to confirm hands-on depth in their matched skills.",
            (
                f"Verify {top['name']}'s missing skills ({', '.join((top.get('missing_skills') or [])[:3])}) during the interview to see how quickly they can learn them."
                if (top.get("missing_skills") or [])
                else f"Discuss role expectations, salary range, and start availability with {top['name']}."
            ),
            (
                f"Keep {runner_up['name']} shortlisted as a strong backup option while completing interviews."
                if runner_up
                else "Document your interview notes to finalize the hiring decision."
            ),
        ]
    )

    return {
        "ai_powered": False,
        "model_used": "nlp",
        "gemini_model": None,
        "evaluated_for_job": job_title,
        "recommended_candidate": "" if all_zero else top["name"],
        "overall_summary": summary,
        "decision_rationale": rationale,
        "criterion_comparison": criterion_comparison,
        "comparative_insights": insights,
        "hiring_next_steps": hiring_next_steps,
        "rankings": [
            {
                "rank": idx,
                "candidate_name": c["name"],
                "match_score": c.get("match_score", 0),
                "fit_verdict": "Top Recommendation" if (idx == 1 and c.get("match_score", 0) >= 65) else ("Strong Contender" if c.get("match_score", 0) >= 60 else ("Moderate Fit" if c.get("match_score", 0) >= 40 else "Below Requirements")),
                "reasoning": c.get("ai_summary") or f"{c['name']} scored {c.get('match_score', 0)}% overall for {job_title} with {len(c.get('matched_skills') or [])} matched required skills.",
                "key_differentiator": f"Skills {c.get('skills_score', 0)}%, Work Experience {c.get('experience_score', 0)}%, Education {c.get('education_score', 0)}%",
                "score_breakdown_explanation": f"Skills: {c.get('skills_score', 0)}% | Work Experience: {c.get('experience_score', 0)}% | Education: {c.get('education_score', 0)}% | Certifications: {c.get('certifications_score', 0)}%",
                "onboarding_note": (
                    f"Would benefit from focused training on {', '.join((c.get('missing_skills') or [])[:3])} during onboarding."
                    if (c.get("missing_skills") or [])
                    else "Covers the core listed skills and should be able to ramp up smoothly."
                ),
            }
            for idx, c in enumerate(ordered, start=1)
        ],
    }


async def compare_candidates_service(
    db: AsyncSession,
    application_ids: List[int],
    reference_job_id: Optional[int] = None,
) -> Dict[str, Any]:
    """
    Compare 2 to 3 candidates strictly against a specific target job offer for HR evaluation.
    Enforces:
      - Minimum 2, maximum 3 candidates (`MAX_COMPARE_CANDIDATES = 3`)
      - Every candidate is a distinct person (rejects duplicate applicant_id, email, or phone with 422)
      - Active (non-withdrawn) applications only
      - Grounded hybrid ATS + Gemini comparison anchored to the exact reference job offer
    """
    if not application_ids or len(application_ids) < 2:
        raise HTTPException(
            status_code=422,
            detail="At least two candidates are required for comparison."
        )

    if len(application_ids) > MAX_COMPARE_CANDIDATES:
        raise HTTPException(
            status_code=422,
            detail=f"You can compare up to {MAX_COMPARE_CANDIDATES} candidates at a time. Please select 2 or {MAX_COMPARE_CANDIDATES} candidates."
        )

    # 1. Reject identical application IDs
    if len(application_ids) != len(set(application_ids)):
        raise HTTPException(
            status_code=422,
            detail="Cannot compare the same application multiple times. Comparison is for choosing between different people."
        )

    # 2. Fetch applications
    stmt = select(JobApplication).where(JobApplication.id.in_(application_ids))
    res = await db.execute(stmt)
    apps = list(res.scalars().all())

    if len(apps) != len(application_ids):
        found_ids = {a.id for a in apps}
        missing_ids = [aid for aid in application_ids if aid not in found_ids]
        raise HTTPException(
            status_code=404,
            detail=f"Application(s) {missing_ids} not found."
        )

    # Preserve order requested in application_ids
    app_map = {a.id: a for a in apps}
    ordered_apps = [app_map[aid] for aid in application_ids]

    # 2b. Exclude withdrawn applications from comparison
    from app.services.status_management_service import is_withdrawn_status
    withdrawn_names = [
        app.candidate_name or f"Application #{app.id}"
        for app in ordered_apps
        if is_withdrawn_status(getattr(app, "status", None))
    ]
    if withdrawn_names:
        raise HTTPException(
            status_code=422,
            detail=f"Withdrawn applications cannot be compared ({', '.join(withdrawn_names)}). Please select active candidates only."
        )

    # 3. Enforce distinct people (applicant_id, normalized email, normalized phone)
    seen_applicant_ids = set()
    seen_emails = set()
    seen_phones = set()

    for app in ordered_apps:
        # Check user_id / applicant_id if present
        app_uid = getattr(app, "user_id", None) or getattr(app, "applicant_id", None)
        if app_uid:
            if app_uid in seen_applicant_ids:
                raise HTTPException(
                    status_code=422,
                    detail="Cannot compare multiple applications from the same applicant. Comparison is for choosing between different people."
                )
            seen_applicant_ids.add(app_uid)

        # Check all normalized emails associated with this application (candidate_email, contact_email, resume_email)
        app_emails = {
            normalize_email(em)
            for em in (
                app.candidate_email,
                getattr(app, "contact_email", None),
                getattr(app, "resume_email", None),
            )
            if normalize_email(em)
        }
        overlap = app_emails & seen_emails
        if overlap:
            dup_em = sorted(overlap)[0]
            raise HTTPException(
                status_code=422,
                detail=f"Cannot compare multiple applications from the same person (duplicate email: {dup_em}). Comparison is for choosing between different people."
            )
        seen_emails.update(app_emails)

        # Check normalized phone
        norm_phone = normalize_phone(app.phone)
        if norm_phone and len(norm_phone) >= 7:
            if norm_phone in seen_phones:
                raise HTTPException(
                    status_code=422,
                    detail="Cannot compare multiple applications from the same person (duplicate phone number). Comparison is for choosing between different people."
                )
            seen_phones.add(norm_phone)

    # 4. Determine Reference Job
    ref_job = None
    if reference_job_id:
        j_res = await db.execute(select(JobDescription).where(JobDescription.id == reference_job_id))
        ref_job = j_res.scalar_one_or_none()
        if not ref_job:
            raise HTTPException(status_code=404, detail=f"Reference job {reference_job_id} not found.")
    else:
        # Default: position most candidates applied for, or the first one
        job_counts = Counter(a.job_id for a in ordered_apps if a.job_id)
        if job_counts:
            chosen_job_id = job_counts.most_common(1)[0][0]
            j_res = await db.execute(select(JobDescription).where(JobDescription.id == chosen_job_id))
            ref_job = j_res.scalar_one_or_none()

    if not ref_job:
        # Fallback to first available job if none found
        j_res = await db.execute(select(JobDescription).limit(1))
        ref_job = j_res.scalar_one_or_none()

    if not ref_job:
        raise HTTPException(status_code=400, detail="No reference job available to baseline candidate comparison.")

    # 5. Check if cross-job comparison
    applied_job_ids = {a.job_id for a in ordered_apps if a.job_id}
    is_cross_job = len(applied_job_ids) > 1 or any(a.job_id != ref_job.id for a in ordered_apps)

    note = (
        f"Candidates applied for different positions. Scores are based on {ref_job.job_title} and include transferable skills."
        if is_cross_job
        else None
    )

    # Cache of all job descriptions involved
    all_job_ids = applied_job_ids | {ref_job.id}
    jobs_res = await db.execute(select(JobDescription).where(JobDescription.id.in_(all_job_ids)))
    jobs_by_id = {j.id: j for j in jobs_res.scalars().all()}

    # Batch-resolve latest User profile_image_url so candidate photos always show even if
    # the user updated their avatar after submitting their application.
    user_img_by_id: Dict[int, str] = {}
    user_img_by_email: Dict[str, str] = {}
    lookup_user_ids = [
        int(uid) for uid in (getattr(a, "user_id", None) for a in ordered_apps) if uid is not None
    ]
    lookup_emails = list({
        normalize_email(em)
        for a in ordered_apps
        for em in (a.candidate_email, getattr(a, "contact_email", None))
        if normalize_email(em)
    })
    if lookup_user_ids or lookup_emails:
        user_filters = []
        if lookup_user_ids:
            user_filters.append(User.id.in_(lookup_user_ids))
        if lookup_emails:
            user_filters.append(func.lower(User.email).in_(lookup_emails))
        u_stmt = select(User.id, User.email, User.profile_image_url).where(
            User.profile_image_url.isnot(None),
            or_(*user_filters),
        )
        u_res = await db.execute(u_stmt)
        for u_id, u_email, u_img in u_res.all():
            if u_img:
                user_img_by_id[int(u_id)] = u_img
                if u_email:
                    user_img_by_email[normalize_email(u_email)] = u_img

    # 6. Score each candidate against the reference job
    from app.services.job_application_service import _resume_data_from_application

    candidates_result = []
    for app in ordered_apps:
        applied_job = jobs_by_id.get(app.job_id)
        applied_job_title = applied_job.job_title if applied_job else (app.job_title or "Position")

        resume_data = _resume_data_from_application(app)
        if app.total_experience_months:
            years_exp = round(app.total_experience_months / 12.0, 1)
            resume_data["years_experience"] = years_exp
        else:
            years_exp = float(resume_data.get("years_experience") or 0)

        # Calculate scores against reference job
        score_res = calculate_match_score(resume_data, ref_job)
        ats_score = round(score_res.get("match_percentage", 0))

        # Candidate's ACTUAL full skills list (never include missing_skills here!)
        raw_all_skills = resume_data.get("skills_list") or resume_data.get("skills") or getattr(app, "skills", None) or []
        if isinstance(raw_all_skills, str):
            actual_skills_list = [s.strip() for s in re.split(r"[|,\n;]+", raw_all_skills) if s.strip()]
        elif isinstance(raw_all_skills, list):
            actual_skills_list = [str(s).strip() for s in raw_all_skills if str(s).strip()]
        else:
            actual_skills_list = []

        resolved_profile_img = (
            app.profile_image_url
            or (user_img_by_id.get(int(app.user_id)) if getattr(app, "user_id", None) else None)
            or user_img_by_email.get(normalize_email(app.candidate_email))
            or user_img_by_email.get(normalize_email(getattr(app, "contact_email", None)))
        )

        candidates_result.append({
            "application_id": app.id,
            "user_id": getattr(app, "user_id", None),
            "applicant_id": getattr(app, "user_id", None) or getattr(app, "applicant_id", None) or app.id,
            "name": app.candidate_name,
            "email": getattr(app, "contact_email", None) or app.candidate_email,
            "contact_email": getattr(app, "contact_email", None) or app.candidate_email,
            "resume_email": getattr(app, "resume_email", None),
            "phone": app.phone,
            "location": app.location,
            "job_title": resume_data.get("job_title") or getattr(app, "job_title", None),
            "company": resume_data.get("company") or getattr(app, "company", None),
            "applied_job_id": app.job_id,
            "applied_job_title": applied_job_title,
            "match_score": ats_score,
            "ats_match_score": ats_score,
            "gemini_match_score": None,
            "ai_rank": None,
            "fit_verdict": "",
            "skills_score": round(score_res.get("skills_score", 0)),
            "experience_score": round(score_res.get("experience_score", 0)),
            "education_score": round(score_res.get("education_score", 0)),
            "certifications_score": round(score_res.get("certifications_score", 0)),
            "completeness_score": round(score_res.get("completeness_score", 100)),
            "skills_status": score_res.get("skills_status"),
            "experience_status": score_res.get("experience_status"),
            "education_status": score_res.get("education_status"),
            "education_needs_manual_review": score_res.get("education_status") == STATUS_MANUAL_REVIEW,
            "certifications_status": score_res.get("certifications_status"),
            "skills_reason": score_res.get("skills_reason"),
            "experience_reason": score_res.get("experience_reason"),
            "education_reason": score_res.get("education_reason"),
            "certifications_reason": score_res.get("certifications_reason"),
            "criteria_evaluations": score_res.get("criteria_evaluations"),
            "required_degree": score_res.get("required_degree"),
            "candidate_degree": score_res.get("candidate_degree"),
            "highest_educational_attainment": app.highest_educational_attainment,
            "required_certifications": score_res.get("required_certifications"),
            "applied_weights": score_res.get("applied_weights"),
            "all_skills": actual_skills_list,
            "matched_skills": score_res.get("matched_skills", []),
            "missing_skills": list(dict.fromkeys(
                list(score_res.get("missing_skills") or [])
                + list(score_res.get("not_confirmed_skills") or [])
            )),
            "not_confirmed_skills": score_res.get("not_confirmed_skills", []),
            "requirement_evaluations": score_res.get("requirement_evaluations", []),
            "transferable_skills": score_res.get("transferable_skills", []),
            "work_experiences": resume_data.get("work_experiences") or getattr(app, "work_experiences", None) or [],
            "education_entries": resume_data.get("education_entries") or getattr(app, "education_entries", None) or [],
            "relevance": app.relevance,
            "experience_years": years_exp,
            "degree": resume_data.get("degree") or app.degree or app.highest_educational_attainment,
            "college": resume_data.get("college") or app.college,
            "certifications": resume_data.get("certifications") or getattr(app, "candidate_certifications", None) or None,
            "ai_summary": score_res.get("ai_summary", app.ai_summary),
            "strengths": list(score_res.get("strengths") or app.strengths or []),
            "weaknesses": list(score_res.get("weaknesses") or app.weaknesses or []),
            "ai_reasoning": "",
            "key_differentiator": "",
            "score_breakdown_explanation": "",
            "onboarding_note": "",
            "interview_questions": [],
            "ai_powered": False,
            "status": app.status,
            "resume_url": app.resume_url,
            "profile_image_url": resolved_profile_img,
        })

    # 7. Grounded Gemini comparative evaluation strictly against the filtered reference job offer
    ai_comparison: Dict[str, Any] = _build_deterministic_ai_comparison(ref_job, candidates_result)
    try:
        from app.services.gemini_service import (
            async_gemini_compare_candidates,
            should_invoke_gemini_for_match,
        )

        allowed, _ = should_invoke_gemini_for_match(priority="comparison", respect_pytest_guard=True)
        if allowed and len(candidates_result) >= 2:
            job_payload = {
                "job_title": ref_job.job_title,
                "department": getattr(ref_job, "department", "") or "",
                "location": getattr(ref_job, "location", "") or "",
                "description": getattr(ref_job, "description", "") or "",
                "skills_requirements": getattr(ref_job, "skills_requirements", "") or "",
                "experience_requirements": getattr(ref_job, "experience_requirements", "") or "",
                "education_requirements": getattr(ref_job, "education_requirements", "") or "",
                "certifications_requirements": getattr(ref_job, "certifications_requirements", "") or "",
            }
            rich_cands = [
                {
                    "candidate_name": c["name"],
                    "applied_job_title": c.get("applied_job_title") or "",
                    "location": c.get("location") or "",
                    "job_title": c.get("job_title") or "",
                    "company": c.get("company") or "",
                    "all_skills": c.get("all_skills") or [],
                    "skills": c.get("all_skills") or [],
                    "matched_skills": c.get("matched_skills") or [],
                    "missing_skills": c.get("missing_skills") or [],
                    "transferable_skills": c.get("transferable_skills") or [],
                    "years_experience": c.get("experience_years", 0),
                    "degree": c.get("degree") or c.get("highest_educational_attainment"),
                    "candidate_degree": c.get("candidate_degree") or c.get("degree"),
                    "college": c.get("college") or "",
                    "highest_educational_attainment": c.get("highest_educational_attainment") or "",
                    "education_entries": c.get("education_entries") or [],
                    "certifications": c.get("certifications") or "",
                    "work_experiences": c.get("work_experiences") or [],
                    "relevance": c.get("relevance") or "",
                    "match_score": c.get("ats_match_score", 0),
                    "skills_score": c.get("skills_score", 0),
                    "experience_score": c.get("experience_score", 0),
                    "education_score": c.get("education_score", 0),
                    "certifications_score": c.get("certifications_score", 0),
                    "completeness_score": c.get("completeness_score", 100),
                    "skills_status": c.get("skills_status") or "",
                    "experience_status": c.get("experience_status") or "",
                    "education_status": c.get("education_status") or "",
                    "certifications_status": c.get("certifications_status") or "",
                    "skills_reason": c.get("skills_reason") or "",
                    "experience_reason": c.get("experience_reason") or "",
                    "education_reason": c.get("education_reason") or "",
                    "certifications_reason": c.get("certifications_reason") or "",
                    "requirement_evaluations": c.get("requirement_evaluations") or [],
                }
                for c in candidates_result
            ]
            gemini_cmp = await async_gemini_compare_candidates(
                job_payload,
                rich_cands,
                nlp_baseline={"ranked_candidates": rich_cands},
            )
            if gemini_cmp and gemini_cmp.get("rankings"):
                rankings = gemini_cmp.get("rankings") or []
                by_name = {
                    re.sub(r"\s+", " ", str(r.get("candidate_name") or "").strip().lower()): r
                    for r in rankings
                }
                used_rankings: set[int] = set()
                for c in candidates_result:
                    c_norm = re.sub(r"\s+", " ", str(c.get("name") or "").strip().lower())
                    r_match = by_name.get(c_norm)
                    if r_match is None:
                        # Fuzzy containment fallback (handles minor middle-initial or punctuation differences)
                        for idx_r, r_cand in enumerate(rankings):
                            if idx_r in used_rankings:
                                continue
                            r_norm = re.sub(r"\s+", " ", str(r_cand.get("candidate_name") or "").strip().lower())
                            if r_norm and c_norm and (r_norm in c_norm or c_norm in r_norm):
                                r_match = r_cand
                                used_rankings.add(idx_r)
                                break
                    else:
                        for idx_r, r_cand in enumerate(rankings):
                            if r_cand is r_match:
                                used_rankings.add(idx_r)
                                break

                    if r_match:
                        ats_sc = int(c.get("ats_match_score") or 0)
                        gem_sc = int(round(float(r_match.get("match_score") or ats_sc)))
                        if ats_sc > 0:
                            calibrated_sc = int(round(0.45 * ats_sc + 0.55 * gem_sc))
                        elif gem_sc > 0:
                            calibrated_sc = min(gem_sc, 65)
                        else:
                            calibrated_sc = 0
                        calibrated_sc = max(0, min(100, calibrated_sc))

                        c["gemini_match_score"] = gem_sc
                        c["match_score"] = calibrated_sc
                        c["ai_rank"] = int(r_match.get("rank") or 99)
                        c["fit_verdict"] = r_match.get("fit_verdict") or ""
                        c["ai_reasoning"] = r_match.get("reasoning") or ""
                        c["key_differentiator"] = r_match.get("key_differentiator") or ""
                        c["score_breakdown_explanation"] = r_match.get("score_breakdown_explanation") or ""
                        c["onboarding_note"] = r_match.get("onboarding_note") or ""
                        c["interview_questions"] = list(r_match.get("interview_questions") or [])
                        c["ai_powered"] = True

                        g_strengths = list(r_match.get("detailed_strengths") or [])
                        g_gaps = list(r_match.get("detailed_gaps") or [])
                        if g_strengths:
                            c["strengths"] = _merge_unique_bullets(g_strengths, c.get("strengths") or [], max_items=6)
                        if g_gaps:
                            c["weaknesses"] = _merge_unique_bullets(g_gaps, c.get("weaknesses") or [], max_items=6)

                # Sort strictly by Gemini verified rank ascending, then calibrated score descending
                candidates_result.sort(
                    key=lambda c: (
                        c.get("ai_rank") if c.get("ai_rank") is not None else 999,
                        -(c.get("match_score") or 0),
                        -(c.get("ats_match_score") or 0),
                    )
                )

                # Guarantee score-to-rank monotonicity when Gemini decisively differentiated candidates
                for i in range(len(candidates_result) - 1):
                    higher = candidates_result[i]
                    lower = candidates_result[i + 1]
                    h_gem = higher.get("gemini_match_score")
                    l_gem = lower.get("gemini_match_score")
                    if (
                        higher.get("ai_powered")
                        and lower.get("ai_powered")
                        and h_gem is not None
                        and l_gem is not None
                        and h_gem > l_gem
                        and higher["match_score"] <= lower["match_score"]
                    ):
                        gap = max(2, min(6, int(round((h_gem - l_gem) * 0.4))))
                        if lower["match_score"] + gap <= 100:
                            higher["match_score"] = lower["match_score"] + gap
                        else:
                            higher["match_score"] = 100
                            lower["match_score"] = max(0, 100 - gap)

                for pos, c in enumerate(candidates_result, start=1):
                    c["ai_rank"] = pos

                ai_comparison = {
                    "ai_powered": True,
                    "model_used": "gemini",
                    "gemini_model": gemini_cmp.get("gemini_model"),
                    "evaluated_for_job": ref_job.job_title,
                    "recommended_candidate": gemini_cmp.get("recommended_candidate") or (candidates_result[0]["name"] if candidates_result else ""),
                    "overall_summary": gemini_cmp.get("overall_summary") or "",
                    "decision_rationale": gemini_cmp.get("decision_rationale") or "",
                    "criterion_comparison": gemini_cmp.get("criterion_comparison") or {},
                    "comparative_insights": gemini_cmp.get("comparative_insights") or [],
                    "hiring_next_steps": gemini_cmp.get("hiring_next_steps") or [],
                    "rankings": rankings,
                }
    except Exception as exc:
        logger.warning("[CompareCandidates] Gemini comparison fallback triggered: %s", exc)

    # If Gemini didn't set ranks, sort deterministically and assign ranks 1..N
    if not any(c.get("ai_rank") is not None for c in candidates_result):
        candidates_result.sort(
            key=lambda c: (
                c.get("match_score", 0),
                c.get("skills_score", 0),
                c.get("experience_score", 0),
                c.get("education_score", 0),
                c.get("certifications_score", 0),
            ),
            reverse=True,
        )
        for pos, c in enumerate(candidates_result, start=1):
            c["ai_rank"] = pos

    # Return result
    return {
        "max_candidates": MAX_COMPARE_CANDIDATES,
        "reference_job": {
            "id": ref_job.id,
            "job_title": ref_job.job_title,
            "department": getattr(ref_job, "department", "General"),
            "location": getattr(ref_job, "location", "Sto. Tomas, Batangas"),
            "description": getattr(ref_job, "description", ""),
            "skills_requirements": getattr(ref_job, "skills_requirements", ""),
            "experience_requirements": getattr(ref_job, "experience_requirements", ""),
            "education_requirements": getattr(ref_job, "education_requirements", ""),
            "certifications_requirements": getattr(ref_job, "certifications_requirements", ""),
            "applied_weights": candidates_result[0].get("applied_weights") if candidates_result else None,
        },
        "is_cross_job": is_cross_job,
        "note": note,
        "ai_comparison": ai_comparison,
        "candidates": candidates_result,
    }
