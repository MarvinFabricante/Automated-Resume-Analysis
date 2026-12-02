"""
Phase 7 Service: Interview Rubric Scoring, Final Performance Score, HR Decision, and Job Offer
- Rubric scoring (`1–5` criteria -> `0–100` interview score) for Initial (`Passed` / `Not Selected`) & Final interviews
- Deterministic Final Performance Score (`Job Match 25%`, `Assessment 35%`, `Initial Interview 10%`, `Final Interview 30%`,
  configurable globally in System Configuration and per job, validated to sum to 100%)
- Missing component rules:
  * Not applicable (e.g. job without assessment): re-normalizes remaining weights to 100% and marks component `"Not applicable"`
  * Applicable but not yet completed: marks overall score `"Pending"` (default `renormalize_na_pending_incomplete`) with
    clearly labelled `partial_score`, or re-normalizes available components when `missing_component_policy="renormalize_available"`
- Job match component uses the applicant's latest stored `EligibilityEvaluation` snapshot (`overall_score`) without re-running AI
- Never auto-selects or auto-rejects any candidate
- HR Decision (`Selected` / `Not Selected` + note + optional message to applicant)
- Job Offer (`Selected` only -> `Offer Sent`, `Accepted`, `Declined`, `Expired`)
- Applicant responses NEVER contain scores, weights, or internal notes
"""

from __future__ import annotations

import logging
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

from fastapi import HTTPException, status
from sqlalchemy import desc, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.assessment import AssessmentAssignment
from app.models.eligibility_evaluation import EligibilityEvaluation
from app.models.interview import Interview
from app.models.job_application import JobApplication
from app.models.job_description import JobDescription
from app.models.phase7_evaluation import (
    FinalPerformanceSnapshot,
    InterviewScorecard,
    JobOffer,
)
from app.models.user import User
from app.services import audit_service, system_config_service
from app.services.notification_service import create_notification

logger = logging.getLogger(__name__)

COMPONENT_ORDER = [
    ("job_match", "Job Match"),
    ("assessment", "Assessment"),
    ("initial_interview", "Initial Interview"),
    ("final_interview", "Final Interview"),
]


def _to_naive_utc(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    if dt.tzinfo is not None:
        return dt.astimezone(timezone.utc).replace(tzinfo=None)
    return dt


def compute_rubric_interview_score(criteria_ratings: List[Dict[str, Any]]) -> float:
    """
    Convert 1–5 criteria ratings into a 0–100 interview score:
    `(sum(rating) / (5 * count)) * 100`, clamped to [0, 100] and rounded to 2 decimals.
    """
    if not criteria_ratings:
        return 0.0
    ratings_sum = 0.0
    for item in criteria_ratings:
        val = float(item.get("rating") or 1.0)
        if val < 1.0 or val > 5.0:
            raise ValueError("Each interview rubric criterion must be rated between 1 and 5.")
        ratings_sum += val
    max_possible = 5.0 * len(criteria_ratings)
    pct = (ratings_sum / max_possible) * 100.0
    return round(max(0.0, min(100.0, pct)), 2)


def compute_final_performance_breakdown(
    *,
    configured_weights: Dict[str, float],
    job_has_assessment: bool,
    job_match_score: Optional[float],
    assessment_score: Optional[float],
    initial_interview_score: Optional[float],
    final_interview_score: Optional[float],
    missing_component_policy: str = "renormalize_na_pending_incomplete",
) -> Dict[str, Any]:
    """
    Pure deterministic calculator for Final Performance Score:
    - Validates `configured_weights` sum to 100%
    - Marks `assessment` as `applicable=False` (`"Not applicable"`) when `job_has_assessment` is False,
      re-normalizing remaining applicable weights proportionally so they sum to 100%
    - Under default policy `renormalize_na_pending_incomplete`:
      * If all applicable components have a numeric score -> `status="Complete"`, `final_score` = exact weighted sum
      * If any applicable component is missing -> `status="Pending"`, `final_score=None`, `partial_score` = sum so far
    - Under policy `renormalize_available`:
      * Re-normalizes weights across completed applicable components so `final_score` is computed over available scores
    """
    validated_w = system_config_service.validate_final_performance_weights(configured_weights)
    raw_scores = {
        "job_match": round(float(job_match_score), 2) if job_match_score is not None else None,
        "assessment": round(float(assessment_score), 2) if assessment_score is not None else None,
        "initial_interview": (
            round(float(initial_interview_score), 2) if initial_interview_score is not None else None
        ),
        "final_interview": (
            round(float(final_interview_score), 2) if final_interview_score is not None else None
        ),
    }
    applicability = {
        "job_match": True,
        "assessment": bool(job_has_assessment),
        "initial_interview": True,
        "final_interview": True,
    }

    applicable_keys = [k for k, _ in COMPONENT_ORDER if applicability[k]]
    applicable_weight_sum = sum(validated_w[k] for k in applicable_keys)

    effective_weights: Dict[str, float] = {}
    if applicable_weight_sum > 0:
        for k, _ in COMPONENT_ORDER:
            if not applicability[k]:
                effective_weights[k] = 0.0
            else:
                effective_weights[k] = round((validated_w[k] / applicable_weight_sum) * 100.0, 4)
    else:
        for k, _ in COMPONENT_ORDER:
            effective_weights[k] = 0.0

    completed_keys = [
        k for k in applicable_keys if raw_scores[k] is not None and validated_w[k] > 0
    ]
    missing_applicable_keys = [
        k for k in applicable_keys if raw_scores[k] is None and validated_w[k] > 0
    ]

    if missing_component_policy == "renormalize_available" and completed_keys:
        avail_weight_sum = sum(validated_w[k] for k in completed_keys)
        active_weights = {
            k: (
                round((validated_w[k] / avail_weight_sum) * 100.0, 4)
                if k in completed_keys and avail_weight_sum > 0
                else 0.0
            )
            for k, _ in COMPONENT_ORDER
        }
    else:
        active_weights = dict(effective_weights)

    breakdown: List[Dict[str, Any]] = []
    partial_sum = 0.0
    completed_weight_pct = 0.0

    for key, label in COMPONENT_ORDER:
        is_app = applicability[key]
        score_val = raw_scores[key]
        cfg_w = round(validated_w[key], 2)
        eff_w = active_weights[key]

        if not is_app:
            breakdown.append(
                {
                    "key": key,
                    "label": label,
                    "applicable": False,
                    "completed": False,
                    "raw_score": None,
                    "configured_weight": cfg_w,
                    "effective_weight": 0.0,
                    "contribution": None,
                    "status_label": "Not applicable",
                }
            )
            continue

        if score_val is None:
            breakdown.append(
                {
                    "key": key,
                    "label": label,
                    "applicable": True,
                    "completed": False,
                    "raw_score": None,
                    "configured_weight": cfg_w,
                    "effective_weight": round(effective_weights[key], 2),
                    "contribution": None,
                    "status_label": "Pending",
                }
            )
            continue

        contrib = (score_val * eff_w) / 100.0
        partial_sum += contrib
        completed_weight_pct += effective_weights[key]
        breakdown.append(
            {
                "key": key,
                "label": label,
                "applicable": True,
                "completed": True,
                "raw_score": score_val,
                "configured_weight": cfg_w,
                "effective_weight": round(eff_w, 2),
                "contribution": round(contrib, 2),
                "status_label": "Scored",
            }
        )

    all_applicable_completed = len(missing_applicable_keys) == 0
    if all_applicable_completed:
        status_str = "Complete"
        final_score: Optional[float] = round(max(0.0, min(100.0, partial_sum)), 2)
    elif missing_component_policy == "renormalize_available" and completed_keys:
        status_str = "Complete"
        final_score = round(max(0.0, min(100.0, partial_sum)), 2)
    else:
        status_str = "Pending"
        final_score = None

    return {
        "status": status_str,
        "final_score": final_score,
        "partial_score": round(max(0.0, min(100.0, partial_sum)), 2),
        "completed_weight_pct": round(min(100.0, completed_weight_pct), 2),
        "missing_component_policy": missing_component_policy,
        "weights_used": {k: round(validated_w[k], 2) for k, _ in COMPONENT_ORDER},
        "effective_weights": {k: round(active_weights[k], 2) for k, _ in COMPONENT_ORDER},
        "breakdown": breakdown,
        "job_match_score": raw_scores["job_match"],
        "assessment_score": raw_scores["assessment"] if job_has_assessment else None,
        "initial_interview_score": raw_scores["initial_interview"],
        "final_interview_score": raw_scores["final_interview"],
    }


async def _resolve_latest_job_match_score(
    db: AsyncSession, application: JobApplication
) -> Optional[float]:
    """
    Use the applicant's latest stored `EligibilityEvaluation` snapshot score for this application
    (never re-running AI or rule matching automatically). Falls back to `application.match_score`
    only when no `EligibilityEvaluation` row exists (e.g. legacy or imported application).
    """
    if getattr(application, "eligibility_evaluation_id", None):
        ev = (
            await db.execute(
                select(EligibilityEvaluation).where(
                    EligibilityEvaluation.id == int(application.eligibility_evaluation_id)
                )
            )
        ).scalar_one_or_none()
        if ev is not None and ev.internal_score is not None:
            return round(float(ev.internal_score), 2)

    ev_by_app = (
        await db.execute(
            select(EligibilityEvaluation)
            .where(EligibilityEvaluation.application_id == application.id)
            .order_by(desc(EligibilityEvaluation.id))
            .limit(1)
        )
    ).scalar_one_or_none()
    if ev_by_app is not None and ev_by_app.internal_score is not None:
        return round(float(ev_by_app.internal_score), 2)

    snap = getattr(application, "eligibility_snapshot", None)
    if isinstance(snap, dict):
        snap_score = snap.get("internal_score") if snap.get("internal_score") is not None else snap.get("overall_score")
        if snap_score is not None:
            return round(float(snap_score), 2)

    if application.match_score is not None:
        return round(float(application.match_score), 2)
    return None


async def recalculate_application_final_snapshot(
    db: AsyncSession,
    application_id: int,
    *,
    commit: bool = True,
) -> FinalPerformanceSnapshot:
    """
    Compute & persist `FinalPerformanceSnapshot` for `application_id` using the job's override weights
    (or System Configuration global defaults) and stored component scores.
    NEVER modifies application status or selects/rejects anyone automatically.
    """
    app_obj = (
        await db.execute(select(JobApplication).where(JobApplication.id == application_id))
    ).scalar_one_or_none()
    if not app_obj:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Application not found.")

    job_obj = (
        await db.execute(select(JobDescription).where(JobDescription.id == app_obj.job_id))
    ).scalar_one_or_none()

    global_cfg = await system_config_service.get_final_performance_config(db)
    configured_weights = global_cfg["weights"]
    if job_obj and getattr(job_obj, "final_score_weights", None):
        try:
            configured_weights = system_config_service.validate_final_performance_weights(
                job_obj.final_score_weights
            )
        except ValueError:
            pass
    policy = global_cfg["missing_component_policy"]

    # 1. Job Match score from latest EligibilityEvaluation snapshot
    job_match_score = await _resolve_latest_job_match_score(db, app_obj)

    # 2. Assessment score & applicability
    asg = (
        await db.execute(
            select(AssessmentAssignment).where(AssessmentAssignment.application_id == app_obj.id)
        )
    ).scalar_one_or_none()
    job_has_assessment = bool(
        (job_obj and getattr(job_obj, "assessment_form_url", None)) or (asg is not None)
    )
    assessment_score = (
        float(asg.assessment_score)
        if (asg is not None and asg.assessment_score is not None)
        else None
    )

    # 3. Initial & Final Interview scores
    scorecards = list(
        (
            await db.execute(
                select(InterviewScorecard).where(
                    InterviewScorecard.application_id == app_obj.id
                )
            )
        ).scalars().all()
    )
    by_stage = {sc.stage: sc for sc in scorecards}
    initial_sc = by_stage.get("initial")
    final_sc = by_stage.get("final")

    computed = compute_final_performance_breakdown(
        configured_weights=configured_weights,
        job_has_assessment=job_has_assessment,
        job_match_score=job_match_score,
        assessment_score=assessment_score,
        initial_interview_score=(
            float(initial_sc.interview_score) if initial_sc is not None else None
        ),
        final_interview_score=(
            float(final_sc.interview_score) if final_sc is not None else None
        ),
        missing_component_policy=policy,
    )

    snap = (
        await db.execute(
            select(FinalPerformanceSnapshot).where(
                FinalPerformanceSnapshot.application_id == app_obj.id
            )
        )
    ).scalar_one_or_none()
    now = datetime.utcnow()
    if snap is None:
        snap = FinalPerformanceSnapshot(
            application_id=app_obj.id,
            job_id=app_obj.job_id,
        )
        db.add(snap)

    snap.job_id = app_obj.job_id
    snap.status = computed["status"]
    snap.final_score = computed["final_score"]
    snap.partial_score = computed["partial_score"]
    snap.completed_weight_pct = computed["completed_weight_pct"]
    snap.missing_component_policy = computed["missing_component_policy"]
    snap.weights_used = computed["weights_used"]
    snap.effective_weights = computed["effective_weights"]
    snap.breakdown = computed["breakdown"]
    snap.job_match_score = computed["job_match_score"]
    snap.assessment_score = computed["assessment_score"]
    snap.initial_interview_score = computed["initial_interview_score"]
    snap.final_interview_score = computed["final_interview_score"]
    snap.calculated_at = now

    if commit:
        await db.commit()
        await db.refresh(snap)
    return snap


async def recalculate_job_final_snapshots(db: AsyncSession, job_pk: int) -> int:
    app_ids = list(
        (
            await db.execute(
                select(JobApplication.id).where(JobApplication.job_id == int(job_pk))
            )
        ).scalars().all()
    )
    for aid in app_ids:
        await recalculate_application_final_snapshot(db, int(aid), commit=False)
    await db.commit()
    return len(app_ids)


async def recalculate_all_existing_final_snapshots(db: AsyncSession) -> int:
    app_ids = list(
        (await db.execute(select(FinalPerformanceSnapshot.application_id))).scalars().all()
    )
    for aid in app_ids:
        await recalculate_application_final_snapshot(db, int(aid), commit=False)
    await db.commit()
    return len(app_ids)


async def record_interview_scorecard(
    db: AsyncSession,
    *,
    application_id: int,
    stage: str,
    criteria_ratings: List[Dict[str, Any]],
    overall_notes: Optional[str],
    result: Optional[str],
    interview_id: Optional[int],
    actor_email: str,
    actor_id: Optional[int] = None,
) -> Dict[str, Any]:
    """
    Record HR's 1–5 rubric ratings + notes for Initial or Final interview:
    - Converts ratings to `0–100` `interview_score`
    - For `stage == "initial"`: requires `result` in `("Passed", "Not Selected")` and transitions application status
    - For `stage == "final"`: records final interview score and recalculates `FinalPerformanceSnapshot`
      (NEVER auto-selects or auto-rejects!)
    """
    from app.services.status_management_service import (
        apply_application_status_change,
        is_withdrawn_status,
    )

    app_obj = (
        await db.execute(select(JobApplication).where(JobApplication.id == application_id))
    ).scalar_one_or_none()
    if not app_obj:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Application not found.")
    if is_withdrawn_status(app_obj.status):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Withdrawn applications are read-only and cannot be scored.",
        )

    stage_norm = stage.strip().lower()
    if stage_norm not in ("initial", "final"):
        raise HTTPException(status_code=400, detail="stage must be 'initial' or 'final'.")

    if stage_norm == "initial" and result not in ("Passed", "Not Selected"):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Initial interview requires result to be 'Passed' or 'Not Selected'.",
        )

    rubric_cfg = await system_config_service.get_interview_rubric_config(db)
    label_by_id = {c["id"]: c["label"] for c in rubric_cfg["criteria"]}

    normalized_ratings: List[Dict[str, Any]] = []
    for item in criteria_ratings:
        cid = str(item.get("criterion_id") or "").strip()
        lbl = str(item.get("label") or label_by_id.get(cid) or cid or "Criterion").strip()
        val = float(item.get("rating") or 1.0)
        normalized_ratings.append(
            {
                "criterion_id": cid or lbl.lower().replace(" ", "_"),
                "label": lbl,
                "rating": round(val, 2),
                "max_rating": 5,
                "note": str(item.get("note") or "").strip(),
            }
        )

    try:
        interview_score = compute_rubric_interview_score(normalized_ratings)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))

    # Mark matching scheduled interview as COMPLETED if present
    target_iv: Optional[Interview] = None
    if interview_id:
        target_iv = (
            await db.execute(select(Interview).where(Interview.id == interview_id))
        ).scalar_one_or_none()
    else:
        iv_rows = list(
            (
                await db.execute(
                    select(Interview)
                    .where(
                        Interview.job_application_id == application_id,
                        Interview.interview_stage == stage_norm,
                    )
                    .order_by(desc(Interview.id))
                )
            ).scalars().all()
        )
        if not iv_rows and stage_norm == "initial":
            iv_rows = list(
                (
                    await db.execute(
                        select(Interview)
                        .where(Interview.job_application_id == application_id)
                        .order_by(desc(Interview.id))
                    )
                ).scalars().all()
            )
        target_iv = iv_rows[0] if iv_rows else None

    if target_iv and str(target_iv.status or "").upper() not in ("CANCELED", "CANCELLED"):
        target_iv.status = "COMPLETED"

    sc = (
        await db.execute(
            select(InterviewScorecard).where(
                InterviewScorecard.application_id == application_id,
                InterviewScorecard.stage == stage_norm,
            )
        )
    ).scalar_one_or_none()
    now = datetime.utcnow()
    eff_result = result if stage_norm == "initial" else (result or "Completed")

    if sc is None:
        sc = InterviewScorecard(
            application_id=application_id,
            job_id=app_obj.job_id,
            interview_id=target_iv.id if target_iv else interview_id,
            stage=stage_norm,
            criteria_ratings=normalized_ratings,
            overall_notes=(overall_notes or "").strip() or None,
            interview_score=interview_score,
            result=eff_result,
            scored_by=actor_email,
            scored_at=now,
            updated_at=now,
        )
        db.add(sc)
    else:
        sc.interview_id = target_iv.id if target_iv else (interview_id or sc.interview_id)
        sc.criteria_ratings = normalized_ratings
        sc.overall_notes = (overall_notes or "").strip() or None
        sc.interview_score = interview_score
        sc.result = eff_result
        sc.scored_by = actor_email
        sc.updated_at = now

    await db.commit()
    await db.refresh(sc)

    # Apply pipeline status transition for initial interview outcome (final interview NEVER auto-decides!)
    if stage_norm == "initial":
        target_status = "Passed initial interview" if result == "Passed" else "Not Selected"
        await apply_application_status_change(
            db=db,
            application=app_obj,
            new_status=target_status,
            changed_by=f"HR ({actor_email})",
            change_type="manual",
            reason=f"Initial interview rubric recorded ({result})",
            send_email=False,
        )
    else:
        # Ensure application is at least at Final Interview stage if still earlier
        from app.services.status_management_service import STATUS_RANK, normalize_status

        cur_norm = normalize_status(app_obj.status)
        if STATUS_RANK.get(cur_norm.upper(), 0) < STATUS_RANK.get("FINAL INTERVIEW", 6):
            await apply_application_status_change(
                db=db,
                application=app_obj,
                new_status="Final Interview",
                changed_by=f"HR ({actor_email})",
                change_type="manual",
                reason="Final interview rubric recorded",
                send_email=False,
            )

    snapshot = await recalculate_application_final_snapshot(db, application_id)

    await audit_service.record_activity(
        db=db,
        user_id=actor_id,
        action="SCORE_INTERVIEW",
        target=f"Application #{application_id} ({stage_norm} interview)",
        details=(
            f"HR ({actor_email}) recorded {stage_norm} interview rubric: "
            f"score={interview_score}, result={eff_result}."
        ),
    )

    return {
        "scorecard": serialize_scorecard(sc),
        "final_performance": serialize_final_snapshot(snapshot),
        "application_status": app_obj.status,
    }


def serialize_scorecard(sc: InterviewScorecard) -> Dict[str, Any]:
    return {
        "id": sc.id,
        "application_id": sc.application_id,
        "job_id": sc.job_id,
        "interview_id": sc.interview_id,
        "stage": sc.stage,
        "criteria_ratings": [] if sc.is_anonymized else list(sc.criteria_ratings or []),
        "overall_notes": None if sc.is_anonymized else sc.overall_notes,
        "interview_score": sc.interview_score,
        "result": sc.result,
        "scored_by": sc.scored_by,
        "scored_at": sc.scored_at,
        "updated_at": sc.updated_at,
    }


def serialize_final_snapshot(snap: FinalPerformanceSnapshot) -> Dict[str, Any]:
    return {
        "application_id": snap.application_id,
        "job_id": snap.job_id,
        "status": snap.status,
        "final_score": snap.final_score,
        "partial_score": snap.partial_score,
        "completed_weight_pct": snap.completed_weight_pct,
        "missing_component_policy": snap.missing_component_policy,
        "weights_used": dict(snap.weights_used or {}),
        "effective_weights": dict(snap.effective_weights or {}),
        "breakdown": list(snap.breakdown or []),
        "job_match_score": snap.job_match_score,
        "assessment_score": snap.assessment_score,
        "initial_interview_score": snap.initial_interview_score,
        "final_interview_score": snap.final_interview_score,
        "calculated_at": snap.calculated_at,
    }


async def get_application_evaluation_bundle_for_staff(
    db: AsyncSession, application_id: int
) -> Dict[str, Any]:
    app_obj = (
        await db.execute(select(JobApplication).where(JobApplication.id == application_id))
    ).scalar_one_or_none()
    if not app_obj:
        raise HTTPException(status_code=404, detail="Application not found.")

    await expire_single_offer_if_overdue(db, application_id)
    await db.refresh(app_obj)

    snap = await recalculate_application_final_snapshot(db, application_id)
    scorecards = list(
        (
            await db.execute(
                select(InterviewScorecard).where(
                    InterviewScorecard.application_id == application_id
                )
            )
        ).scalars().all()
    )
    by_stage = {s.stage: serialize_scorecard(s) for s in scorecards}

    offer = (
        await db.execute(select(JobOffer).where(JobOffer.application_id == application_id))
    ).scalar_one_or_none()

    rubric = await system_config_service.get_interview_rubric_config(db)

    return {
        "application_id": app_obj.id,
        "job_id": app_obj.job_id,
        "application_status": app_obj.status,
        "hr_decision": app_obj.hr_decision,
        "hr_decision_note": app_obj.hr_decision_note,
        "hr_decision_at": app_obj.hr_decision_at,
        "hr_decision_by": app_obj.hr_decision_by,
        "rubric_config": rubric,
        "initial_interview": by_stage.get("initial"),
        "final_interview": by_stage.get("final"),
        "final_performance": serialize_final_snapshot(snap),
        "offer": serialize_offer_for_hr(offer) if offer else None,
    }


async def get_job_finalists_ranking(
    db: AsyncSession, job_id_or_pk: str | int
) -> Dict[str, Any]:
    """
    Return HR-only finalist ranking for a job:
    - Computes/refreshes `FinalPerformanceSnapshot` for non-withdrawn candidates
    - Orders Complete scores highest-first, followed by Pending candidates ordered by `partial_score`
    """
    from app.services.status_management_service import is_withdrawn_status

    if isinstance(job_id_or_pk, int) or str(job_id_or_pk).isdigit():
        job = (
            await db.execute(select(JobDescription).where(JobDescription.id == int(job_id_or_pk)))
        ).scalars().first()
    else:
        job = (
            await db.execute(
                select(JobDescription).where(JobDescription.job_id == str(job_id_or_pk))
            )
        ).scalars().first()
    if not job:
        raise HTTPException(status_code=404, detail="Job not found.")

    apps = list(
        (
            await db.execute(select(JobApplication).where(JobApplication.job_id == job.id))
        ).scalars().all()
    )
    offers_map = {
        o.application_id: o
        for o in (
            await db.execute(select(JobOffer).where(JobOffer.job_id == job.id))
        ).scalars().all()
    }

    rows: List[Dict[str, Any]] = []
    for app_obj in apps:
        if is_withdrawn_status(app_obj.status):
            continue
        snap = await recalculate_application_final_snapshot(db, app_obj.id, commit=False)
        offer_obj = offers_map.get(app_obj.id)
        rows.append(
            {
                "application_id": app_obj.id,
                "candidate_name": app_obj.candidate_name,
                "candidate_email": app_obj.candidate_email,
                "application_status": app_obj.status,
                "below_minimum_proceeded": bool(app_obj.below_minimum_proceeded),
                "hr_decision": app_obj.hr_decision,
                "offer_status": offer_obj.status if offer_obj else None,
                "final_performance": serialize_final_snapshot(snap),
            }
        )
    await db.commit()

    # Sort: Complete first (by final_score desc), then Pending (by partial_score desc)
    rows.sort(
        key=lambda r: (
            1 if r["final_performance"]["status"] == "Complete" else 0,
            float(
                r["final_performance"]["final_score"]
                if r["final_performance"]["final_score"] is not None
                else r["final_performance"]["partial_score"]
            ),
        ),
        reverse=True,
    )
    for rank_idx, r in enumerate(rows, start=1):
        r["rank"] = rank_idx

    return {
        "job_id": job.id,
        "job_code": job.job_id,
        "job_title": job.job_title,
        "candidates": rows,
    }


async def record_hr_decision(
    db: AsyncSession,
    *,
    application_id: int,
    decision: str,
    note: Optional[str],
    message_to_applicant: Optional[str],
    actor_email: str,
    actor_id: Optional[int],
) -> Dict[str, Any]:
    """
    Record HR's final decision (`Selected` or `Not Selected`):
    - Stores `hr_decision`, `hr_decision_note`, `hr_decision_at`, `hr_decision_by`
    - Transitions status to `"Selected"` or `"Not Selected"` (`Not Selected` resolves the application
      while keeping the applicant's feedback report viewable)
    - Optionally sends a direct HR message in the application chat thread + candidate notification
    """
    from app.services.status_management_service import (
        apply_application_status_change,
        is_withdrawn_status,
    )

    app_obj = (
        await db.execute(select(JobApplication).where(JobApplication.id == application_id))
    ).scalar_one_or_none()
    if not app_obj:
        raise HTTPException(status_code=404, detail="Application not found.")
    if is_withdrawn_status(app_obj.status):
        raise HTTPException(status_code=400, detail="Withdrawn applications cannot be updated.")

    if decision not in ("Selected", "Not Selected"):
        raise HTTPException(status_code=422, detail="decision must be 'Selected' or 'Not Selected'.")

    now = datetime.utcnow()
    app_obj.hr_decision = decision
    app_obj.hr_decision_note = (note or "").strip() or None
    app_obj.hr_decision_at = now
    app_obj.hr_decision_by = actor_email
    await db.commit()

    await apply_application_status_change(
        db=db,
        application=app_obj,
        new_status=decision,
        changed_by=f"HR ({actor_email})",
        change_type="manual",
        reason=f"HR final decision: {decision}" + (f" ({note.strip()})" if note and note.strip() else ""),
        send_email=False,
    )

    job_obj = (
        await db.execute(select(JobDescription).where(JobDescription.id == app_obj.job_id))
    ).scalar_one_or_none()
    job_title = getattr(job_obj, "job_title", "Position")

    # Optional message to applicant in HR-started application chat thread
    clean_msg = (message_to_applicant or "").strip()
    if clean_msg and getattr(app_obj, "user_id", None) and actor_id:
        try:
            from app.services import chat_service

            hr_user_obj = (
                await db.execute(select(User).where(User.id == int(actor_id)))
            ).scalar_one_or_none()
            if hr_user_obj is not None:
                await chat_service.send_message_for_application(
                    db=db,
                    current_user=hr_user_obj,
                    application_id=app_obj.id,
                    content=clean_msg,
                )
        except Exception as msg_err:
            logger.warning("Optional HR decision message skipped: %s", msg_err)

    target_email = app_obj.candidate_email
    if getattr(app_obj, "user_id", None):
        u_em = (
            await db.execute(select(User.email).where(User.id == app_obj.user_id))
        ).scalar_one_or_none()
        if u_em:
            target_email = u_em.strip()

    if target_email:
        notif_msg = (
            clean_msg
            if clean_msg
            else (
                f"Congratulations! You have been selected for '{job_title}'. Watch for your formal job offer details in My Applications."
                if decision == "Selected"
                else f"Thank you for applying to '{job_title}'. After careful review, we will not be moving forward with your application at this time."
            )
        )
        await create_notification(
            db=db,
            title="Application Decision Update",
            message=notif_msg,
            type="hr_decision",
            target_role="CANDIDATE",
            target_email=target_email,
            sender_role="HR",
        )

    await audit_service.record_activity(
        db=db,
        user_id=actor_id,
        action="RECORD_HR_DECISION",
        target=f"Application #{application_id} ({job_title})",
        details=f"HR ({actor_email}) recorded decision='{decision}'.",
    )

    return await get_application_evaluation_bundle_for_staff(db, application_id)


def serialize_offer_for_hr(offer: JobOffer) -> Dict[str, Any]:
    eff_exp = _to_naive_utc(offer.expiry_at)
    is_exp = offer.status == "Expired" or bool(
        eff_exp and datetime.utcnow() >= eff_exp and offer.status == "Offer Sent"
    )
    return {
        "id": offer.id,
        "application_id": offer.application_id,
        "job_id": offer.job_id,
        "position_title": offer.position_title,
        "salary": "[Anonymized]" if offer.is_anonymized else offer.salary,
        "start_date": offer.start_date,
        "expiry_at": offer.expiry_at,
        "is_expired": is_exp,
        "notes": None if offer.is_anonymized else offer.notes,
        "offer_file_url": None if offer.is_anonymized else offer.offer_file_url,
        "status": "Expired" if is_exp else offer.status,
        "applicant_response_note": None if offer.is_anonymized else offer.applicant_response_note,
        "sent_by": offer.sent_by,
        "sent_at": offer.sent_at,
        "responded_at": offer.responded_at,
        "expired_at": offer.expired_at,
    }


def serialize_offer_for_applicant(
    offer: JobOffer, job: Optional[JobDescription] = None
) -> Dict[str, Any]:
    eff_exp = _to_naive_utc(offer.expiry_at)
    is_exp = offer.status == "Expired" or bool(
        eff_exp and datetime.utcnow() >= eff_exp and offer.status == "Offer Sent"
    )
    return {
        "offer_id": offer.id,
        "application_id": offer.application_id,
        "job_id": offer.job_id,
        "job_code": str(getattr(job, "job_id", "") or ""),
        "position_title": offer.position_title,
        "salary": offer.salary,
        "start_date": offer.start_date,
        "expiry_at": offer.expiry_at,
        "is_expired": is_exp,
        "notes": offer.notes or "",
        "offer_file_url": offer.offer_file_url,
        "status": "Expired" if is_exp else offer.status,
        "applicant_response_note": offer.applicant_response_note,
        "sent_at": offer.sent_at,
        "responded_at": offer.responded_at,
    }


async def send_or_update_job_offer(
    db: AsyncSession,
    *,
    application_id: int,
    position_title: str,
    salary: str,
    start_date: str,
    expiry_at: Optional[datetime],
    notes: Optional[str],
    offer_file_url: Optional[str],
    actor_email: str,
    actor_id: Optional[int],
) -> Dict[str, Any]:
    """
    Create or update a Job Offer (allowed ONLY when candidate is `Selected` or already `Offer Sent`):
    - Sets offer status to `"Offer Sent"` and application status to `"Offer Sent"`
    - Notifies applicant and logs audit activity
    """
    from app.services.status_management_service import (
        apply_application_status_change,
        is_withdrawn_status,
        normalize_status,
    )

    app_obj = (
        await db.execute(select(JobApplication).where(JobApplication.id == application_id))
    ).scalar_one_or_none()
    if not app_obj:
        raise HTTPException(status_code=404, detail="Application not found.")
    if is_withdrawn_status(app_obj.status):
        raise HTTPException(status_code=400, detail="Cannot send an offer to a withdrawn application.")

    cur_norm = normalize_status(app_obj.status)
    if app_obj.hr_decision != "Selected" and cur_norm not in ("Selected", "Offer Sent"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="A job offer can only be sent after HR records the decision as 'Selected'.",
        )

    now = datetime.utcnow()
    eff_exp = _to_naive_utc(expiry_at)
    if eff_exp is not None and eff_exp <= now:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Offer expiry date must be in the future.",
        )

    offer = (
        await db.execute(select(JobOffer).where(JobOffer.application_id == application_id))
    ).scalar_one_or_none()
    if offer is None:
        offer = JobOffer(
            application_id=app_obj.id,
            job_id=app_obj.job_id,
            user_id=getattr(app_obj, "user_id", None),
            position_title=position_title.strip(),
            salary=salary.strip(),
            start_date=start_date.strip(),
            expiry_at=eff_exp,
            notes=(notes or "").strip() or None,
            offer_file_url=(offer_file_url or "").strip() or None,
            status="Offer Sent",
            sent_by=actor_email,
            sent_at=now,
            updated_at=now,
        )
        db.add(offer)
    else:
        offer.position_title = position_title.strip()
        offer.salary = salary.strip()
        offer.start_date = start_date.strip()
        offer.expiry_at = eff_exp
        offer.notes = (notes or "").strip() or None
        if offer_file_url is not None:
            offer.offer_file_url = offer_file_url.strip() or None
        offer.status = "Offer Sent"
        offer.expired_at = None
        offer.responded_at = None
        offer.sent_by = actor_email
        offer.sent_at = now
        offer.updated_at = now

    await db.commit()
    await db.refresh(offer)

    await apply_application_status_change(
        db=db,
        application=app_obj,
        new_status="Offer Sent",
        changed_by=f"HR ({actor_email})",
        change_type="manual",
        reason=f"Job offer sent for {offer.position_title}",
        send_email=False,
    )

    target_email = app_obj.candidate_email
    if getattr(app_obj, "user_id", None):
        u_em = (
            await db.execute(select(User.email).where(User.id == app_obj.user_id))
        ).scalar_one_or_none()
        if u_em:
            target_email = u_em.strip()

    if target_email:
        await create_notification(
            db=db,
            title="Job Offer Received",
            message=(
                f"You have received a job offer for '{offer.position_title}'. "
                f"Open My Applications to review the offer details and respond."
            ),
            type="job_offer_sent",
            target_role="CANDIDATE",
            target_email=target_email,
            sender_role="HR",
        )

    await audit_service.record_activity(
        db=db,
        user_id=actor_id,
        action="SEND_JOB_OFFER",
        target=f"Application #{application_id} ({offer.position_title})",
        details=f"HR ({actor_email}) sent job offer (start_date={offer.start_date}).",
    )
    return serialize_offer_for_hr(offer)


async def mark_job_offer_signed(
    db: AsyncSession,
    *,
    application_id: int,
    note: Optional[str] = None,
    actor_email: str = "HR",
    actor_id: Optional[int] = None,
) -> Dict[str, Any]:
    """
    HR marks a candidate's job offer/contract as signed by the applicant (`Offer Signed`).
    Works whether the offer was sent online or signed directly offline/onsite.
    """
    from app.services.status_management_service import (
        apply_application_status_change,
        is_withdrawn_status,
        normalize_status,
    )

    app_obj = (
        await db.execute(select(JobApplication).where(JobApplication.id == application_id))
    ).scalar_one_or_none()
    if not app_obj:
        raise HTTPException(status_code=404, detail="Application not found.")
    if is_withdrawn_status(app_obj.status):
        raise HTTPException(status_code=400, detail="Cannot mark offer signed for a withdrawn application.")

    cur_norm = normalize_status(app_obj.status)
    if cur_norm not in ("Selected", "Offer Sent", "Offer Accepted", "Offer Signed"):
        raise HTTPException(
            status_code=400,
            detail="Only Selected candidates or candidates with an active/accepted offer can be marked as Signed.",
        )

    now = datetime.utcnow()
    offer = (
        await db.execute(select(JobOffer).where(JobOffer.application_id == application_id))
    ).scalar_one_or_none()
    if offer is None:
        job_title = getattr(app_obj, "job_title", None) or "Position"
        offer = JobOffer(
            application_id=application_id,
            job_id=app_obj.job_id,
            position_title=job_title,
            salary="Per signed offer letter",
            start_date="Confirmed",
            notes=(note or "").strip() or "Contract signed by applicant.",
            status="Signed",
            sent_by=actor_email,
            sent_at=now,
            responded_at=now,
            created_at=now,
            updated_at=now,
        )
        db.add(offer)
    else:
        offer.status = "Signed"
        if not offer.responded_at:
            offer.responded_at = now
        if note and note.strip():
            offer.applicant_response_note = note.strip()
        offer.updated_at = now

    await db.commit()
    await db.refresh(offer)

    await apply_application_status_change(
        db=db,
        application=app_obj,
        new_status="Offer Signed",
        changed_by=f"HR ({actor_email})",
        change_type="manual",
        reason=(note or "").strip() or f"Job offer signed by applicant ({offer.position_title})",
        send_email=False,
        send_notification=True,
    )

    await audit_service.record_activity(
        db=db,
        user_id=actor_id,
        action="MARK_JOB_OFFER_SIGNED",
        target=f"Application #{application_id} ({offer.position_title})",
        details=f"HR ({actor_email}) recorded signed job offer.",
    )
    return serialize_offer_for_hr(offer)


async def expire_single_offer_if_overdue(db: AsyncSession, application_id: int) -> bool:
    from app.services.status_management_service import apply_application_status_change

    offer = (
        await db.execute(select(JobOffer).where(JobOffer.application_id == application_id))
    ).scalar_one_or_none()
    if not offer or offer.status != "Offer Sent":
        return False
    eff_exp = _to_naive_utc(offer.expiry_at)
    now = datetime.utcnow()
    if eff_exp is None or now < eff_exp:
        return False

    offer.status = "Expired"
    offer.expired_at = now
    offer.updated_at = now
    await db.commit()

    app_obj = (
        await db.execute(select(JobApplication).where(JobApplication.id == application_id))
    ).scalar_one_or_none()
    if app_obj:
        await apply_application_status_change(
            db=db,
            application=app_obj,
            new_status="Offer Expired",
            changed_by="SYSTEM",
            change_type="auto",
            reason="Job offer passed expiry date without response",
            send_email=False,
        )
    return True


async def expire_overdue_job_offers(db: AsyncSession) -> Dict[str, int]:
    now = datetime.utcnow()
    overdue = list(
        (
            await db.execute(
                select(JobOffer).where(
                    JobOffer.status == "Offer Sent",
                    JobOffer.expiry_at.isnot(None),
                    JobOffer.expiry_at <= now,
                )
            )
        ).scalars().all()
    )
    expired_count = 0
    for off in overdue:
        if await expire_single_offer_if_overdue(db, off.application_id):
            expired_count += 1
    return {"expired_offers": expired_count}


async def _verify_applicant_owns_offer(
    db: AsyncSession, application_id: int, current_user: dict
) -> Tuple[JobOffer, JobApplication, Optional[JobDescription]]:
    uid = current_user.get("id")
    uemail = (current_user.get("sub") or current_user.get("email") or "").strip().lower()

    app_obj = (
        await db.execute(select(JobApplication).where(JobApplication.id == application_id))
    ).scalar_one_or_none()
    if not app_obj:
        raise HTTPException(status_code=404, detail="Application not found.")

    owns = False
    if uid and getattr(app_obj, "user_id", None) and int(app_obj.user_id) == int(uid):
        owns = True
    elif uemail and (app_obj.candidate_email or "").strip().lower() == uemail:
        owns = True
    if not owns:
        raise HTTPException(status_code=403, detail="Access denied.")

    await expire_single_offer_if_overdue(db, application_id)

    offer = (
        await db.execute(select(JobOffer).where(JobOffer.application_id == application_id))
    ).scalar_one_or_none()
    if not offer:
        raise HTTPException(status_code=404, detail="No job offer found for this application.")

    job = (
        await db.execute(select(JobDescription).where(JobDescription.id == offer.job_id))
    ).scalar_one_or_none()
    return offer, app_obj, job


async def applicant_respond_to_offer(
    db: AsyncSession,
    *,
    application_id: int,
    action: str,
    note: Optional[str],
    current_user: dict,
) -> Dict[str, Any]:
    """
    Applicant accepts or declines a sent Job Offer:
    - Rejects response if offer is already `Expired`, `Accepted`, or `Declined`
    - Updates offer to `"Accepted"` / `"Declined"` and application status to `"Offer Accepted"` / `"Offer Declined"`
    - Resolves application (releasing active slot!) and notifies HR
    """
    from app.services.status_management_service import apply_application_status_change

    offer, app_obj, job = await _verify_applicant_owns_offer(db, application_id, current_user)
    if offer.status == "Expired":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This job offer has expired. Please message HR if you need assistance.",
        )
    if offer.status in ("Accepted", "Declined"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"You have already {offer.status.lower()} this job offer.",
        )

    act = action.strip().lower()
    if act not in ("accept", "decline"):
        raise HTTPException(status_code=422, detail="action must be 'accept' or 'decline'.")

    now = datetime.utcnow()
    new_offer_status = "Accepted" if act == "accept" else "Declined"
    new_app_status = "Offer Accepted" if act == "accept" else "Offer Declined"

    offer.status = new_offer_status
    offer.applicant_response_note = (note or "").strip() or None
    offer.responded_at = now
    offer.updated_at = now
    await db.commit()
    await db.refresh(offer)

    await apply_application_status_change(
        db=db,
        application=app_obj,
        new_status=new_app_status,
        changed_by="applicant",
        change_type="applicant",
        reason=f"Applicant {new_offer_status.lower()} job offer",
        send_email=False,
    )

    await create_notification(
        db=db,
        title=f"Job Offer {new_offer_status}",
        message=(
            f"{app_obj.candidate_name or 'Applicant'} has {new_offer_status.lower()} the job offer "
            f"for '{offer.position_title}'."
        ),
        type=f"job_offer_{new_offer_status.lower()}",
        target_role="HR",
        sender_role="CANDIDATE",
    )

    await audit_service.record_activity(
        db=db,
        user_id=current_user.get("id"),
        action=f"OFFER_{new_offer_status.upper()}",
        target=f"Application #{application_id} ({offer.position_title})",
        details=f"Applicant {new_offer_status.lower()} job offer.",
    )
    return serialize_offer_for_applicant(offer, job)
