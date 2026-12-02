"""
Phase 6 Controller: Google Forms Assessment Endpoints (`/assessments`)
- HR/Admin setup & test connection: `GET /assessments/config`, `POST /assessments/test-connection`
- HR assignment, API sync, CSV import, manual score, open-ended grading + Gemini suggestion, duplicate/unmatched review queue
- Applicant take-assessment endpoints (`GET /assessments/my`, `GET /assessments/my/{application_id}`,
  `POST /assessments/my/{application_id}/start`, `POST /assessments/my/{application_id}/confirm-submitted`) —
  NEVER returning answers, points, numeric scores, or percentages!
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.assessment import AssessmentAssignment
from app.models.job_application import JobApplication
from app.models.job_description import JobDescription
from app.schemas.assessment_schema import (
    ApplicantAssessmentView,
    AssessmentSetupConfigResponse,
    AssignAssessmentRequest,
    GradeOpenAnswersRequest,
    HRAssessmentDetailResponse,
    ManualAssessmentScoreRequest,
    NativeAssessmentFormSchemaResponse,
    NativeAssessmentSubmitRequest,
    ResolveReviewItemRequest,
    SuggestOpenAnswerScoreRequest,
    TestGoogleFormConnectionRequest,
    TestGoogleFormConnectionResponse,
)
from app.services import assessment_service
from app.utils.auth import get_current_user
from app.utils.database import get_db

router = APIRouter(prefix="/assessments", tags=["Google Forms Assessments"])


def _require_hr(current_user: dict) -> dict:
    if (current_user.get("role") or "").strip().upper() != "HR":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only HR users can manage assessments and record scores.",
        )
    return current_user


def _require_staff(current_user: dict) -> dict:
    if (current_user.get("role") or "").strip().upper() not in ("HR", "ADMIN"):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Staff access required.")
    return current_user


@router.get("/config", response_model=AssessmentSetupConfigResponse)
async def get_assessment_config(
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    _require_staff(current_user)
    return await assessment_service.get_assessment_setup_config_for_user(
        db=db, current_user=current_user
    )


@router.post("/test-connection", response_model=TestGoogleFormConnectionResponse)
async def test_form_connection(
    body: TestGoogleFormConnectionRequest,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    _require_hr(current_user)
    return await assessment_service.test_google_form_connection(
        form_url=body.form_url,
        form_id=body.form_id,
        db=db,
        current_user=current_user,
    )


# ─── Applicant Take-Assessment Endpoints (Zero Scores / Zero Answers) ───────


@router.get("/my", response_model=List[ApplicantAssessmentView])
async def list_my_assessments(
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    uid = current_user.get("id")
    uemail = (current_user.get("sub") or current_user.get("email") or "").strip().lower()

    conds = []
    if uid:
        conds.append(JobApplication.user_id == int(uid))
    if uemail:
        conds.append(JobApplication.candidate_email.ilike(uemail))
    if not conds:
        return []

    apps = list(
        (await db.execute(select(JobApplication).where(or_(*conds)))).scalars().all()
    )
    if not apps:
        return []

    app_ids = [a.id for a in apps]
    asgs = list(
        (
            await db.execute(
                select(AssessmentAssignment)
                .where(AssessmentAssignment.application_id.in_(app_ids))
                .order_by(AssessmentAssignment.id.desc())
            )
        ).scalars().all()
    )
    if not asgs:
        return []

    job_ids = list({a.job_id for a in asgs})
    jobs = {
        j.id: j
        for j in (
            await db.execute(select(JobDescription).where(JobDescription.id.in_(job_ids)))
        ).scalars().all()
    }
    return [
        assessment_service.serialize_assessment_for_applicant(
            a, jobs.get(a.job_id), candidate_email=uemail or None
        )
        for a in asgs
    ]


@router.get("/my/{application_id}", response_model=ApplicantAssessmentView)
async def get_my_assessment(
    application_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    asg, app_obj, job = await assessment_service._verify_applicant_owns_assignment(
        db, application_id, current_user
    )
    cand_email = (
        (current_user.get("sub") or current_user.get("email") or "").strip().lower()
        or (getattr(app_obj, "candidate_email", "") or "").strip().lower()
        or None
    )
    return assessment_service.serialize_assessment_for_applicant(asg, job, candidate_email=cand_email)


@router.post("/my/{application_id}/start", response_model=ApplicantAssessmentView)
async def start_my_assessment(
    application_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    return await assessment_service.mark_assessment_started(
        db, application_id=application_id, current_user=current_user
    )


@router.post("/my/{application_id}/confirm-submitted", response_model=ApplicantAssessmentView)
async def confirm_my_assessment_submitted(
    application_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    return await assessment_service.applicant_confirm_submitted(
        db, application_id=application_id, current_user=current_user
    )


@router.get("/my/{application_id}/form-schema", response_model=NativeAssessmentFormSchemaResponse)
async def get_my_assessment_form_schema(
    application_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    """
    Fetch sanitized Google Form questions for native in-app rendering
    (zero Google iframe sign-in blockers, automatically bound to the candidate's account email).
    """
    return await assessment_service.get_native_form_schema_for_applicant(
        db, application_id=application_id, current_user=current_user
    )


@router.post("/my/{application_id}/submit-native", response_model=ApplicantAssessmentView)
async def submit_my_native_assessment(
    application_id: int,
    body: NativeAssessmentSubmitRequest,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    """
    Submit answers from the native embedded assessment form directly into the system,
    auto-linked to the authenticated candidate's account email and application code.
    """
    return await assessment_service.submit_native_assessment_for_applicant(
        db,
        application_id=application_id,
        answers=body.answers,
        current_user=current_user,
    )


# ─── HR Assessment Management, Sync, Grading & Fallbacks ────────────────────


@router.post("/applications/{application_id}/assign", response_model=HRAssessmentDetailResponse)
async def assign_assessment(
    application_id: int,
    body: Optional[AssignAssessmentRequest] = None,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    actor = _require_hr(current_user)
    asg = await assessment_service.assign_assessment_to_application(
        db,
        application_id=application_id,
        actor_email=actor.get("sub") or actor.get("email") or "HR",
        actor_id=actor.get("id"),
        deadline_days_override=body.deadline_days_override if body else None,
        instructions_override=body.instructions_override if body else None,
    )
    return assessment_service.serialize_assessment_for_hr(asg)


@router.get("/applications/{application_id}")
async def get_application_assessment_for_staff(
    application_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    _require_staff(current_user)
    from app.models.job_application import JobApplication
    from app.models.job_description import JobDescription

    app_job_row = (
        await db.execute(
            select(JobDescription.id, JobDescription.assessment_form_url)
            .join(JobApplication, JobApplication.job_id == JobDescription.id)
            .where(JobApplication.id == application_id)
        )
    ).first()
    job_pk = app_job_row[0] if app_job_row else None
    job_form_url = app_job_row[1] if app_job_row else None

    asg = (
        await db.execute(
            select(AssessmentAssignment).where(AssessmentAssignment.application_id == application_id)
        )
    ).scalar_one_or_none()
    if not asg:
        return {
            "assigned": False,
            "assessment": None,
            "job_id": job_pk,
            "job_has_assessment_form": bool(job_form_url),
            "job_assessment_form_url": job_form_url,
        }
    return {
        "assigned": True,
        "assessment": assessment_service.serialize_assessment_for_hr(asg),
        "job_id": job_pk,
        "job_has_assessment_form": bool(job_form_url or asg.form_url),
        "job_assessment_form_url": job_form_url or asg.form_url,
    }


@router.post("/jobs/{job_id}/sync")
async def sync_job_responses(
    job_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    actor = _require_hr(current_user)
    return await assessment_service.sync_job_google_form_responses(
        db,
        job_id,
        raise_on_api_error=False,
        actor_user_id=actor.get("id"),
        actor_email=actor.get("sub") or actor.get("email"),
    )


@router.post("/jobs/{job_id}/import-csv")
async def import_job_responses_csv(
    job_id: str,
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    actor = _require_hr(current_user)
    raw_bytes = await file.read()
    if not raw_bytes:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Uploaded CSV file is empty.")
    try:
        csv_text = raw_bytes.decode("utf-8")
    except UnicodeDecodeError:
        csv_text = raw_bytes.decode("latin-1", errors="replace")

    return await assessment_service.import_google_forms_csv(
        db,
        job_id_or_pk=job_id,
        csv_content=csv_text,
        actor_email=actor.get("sub") or actor.get("email") or "HR",
        actor_id=actor.get("id"),
    )


@router.post("/applications/{application_id}/suggest-open-score")
async def suggest_open_answer_score(
    application_id: int,
    body: SuggestOpenAnswerScoreRequest,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    _require_hr(current_user)
    return await assessment_service.suggest_open_ended_score_for_hr(
        db,
        application_id=application_id,
        question_title=body.question_title,
        applicant_answer=body.applicant_answer,
        max_points=body.max_points,
        rubric=body.rubric,
    )


@router.post("/applications/{application_id}/grade-open-answers", response_model=HRAssessmentDetailResponse)
async def grade_open_answers(
    application_id: int,
    body: GradeOpenAnswersRequest,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    actor = _require_hr(current_user)
    return await assessment_service.grade_open_ended_answers(
        db,
        application_id=application_id,
        grades=[g.model_dump() for g in body.grades],
        hr_notes=body.hr_notes,
        actor_email=actor.get("sub") or actor.get("email") or "HR",
        actor_id=actor.get("id"),
    )


@router.post("/applications/{application_id}/manual-score", response_model=HRAssessmentDetailResponse)
async def set_manual_score(
    application_id: int,
    body: ManualAssessmentScoreRequest,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    actor = _require_hr(current_user)
    return await assessment_service.set_manual_assessment_score(
        db,
        application_id=application_id,
        assessment_score=body.assessment_score,
        earned_points=body.earned_points,
        max_points=body.max_points,
        hr_notes=body.hr_notes,
        actor_email=actor.get("sub") or actor.get("email") or "HR",
        actor_id=actor.get("id"),
    )


@router.get("/jobs/{job_id}/review-items")
async def get_job_review_items(
    job_id: str,
    include_resolved: bool = False,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    _require_staff(current_user)
    items = await assessment_service.list_review_items_for_job(
        db, job_id, include_resolved=include_resolved
    )
    return {"items": items}


@router.post("/review-items/{review_item_id}/resolve")
async def resolve_review_item(
    review_item_id: int,
    body: ResolveReviewItemRequest,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    actor = _require_hr(current_user)
    return await assessment_service.resolve_review_item(
        db,
        review_item_id=review_item_id,
        resolution_note=body.resolution_note,
        actor_email=actor.get("sub") or actor.get("email") or "HR",
    )
