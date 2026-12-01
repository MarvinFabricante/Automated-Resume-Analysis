import pytest
from unittest.mock import patch, MagicMock
from app.services import eligibility_flow_service, job_application_service
from app.schemas.job_application_schema import JobApplicationCreate
from app.models.job_description import JobDescription, JobType
from app.models.job_application import JobApplication


async def _prepare_service_app(db_session, job, app_in: JobApplicationCreate) -> JobApplicationCreate:
    years = app_in.years_experience
    if years is None and app_in.relevance:
        import re
        m = re.search(r"(\d+)\s*year", app_in.relevance)
        years = int(m.group(1)) if m else 3
    months = int(years if years is not None else 3) * 12
    form = {
        "personal_info": {
            "full_name": app_in.candidate_name,
            "contact_email": str(app_in.candidate_email),
            "phone": app_in.phone or "",
        },
        "education_entries": (
            [{"level": "Bachelor's Degree", "degree_or_course": app_in.degree, "institution": app_in.college or ""}]
            if app_in.degree
            else []
        ),
        "work_experience_entries": (
            [{"job_title": app_in.job_title or "Specialist", "company": "Corp", "duration_months": months}]
            if months > 0
            else []
        ),
        "skills": [{"name": s} for s in (app_in.skills or [])],
        "certifications_trainings": [],
        "languages": [],
        "availability": {},
        "documents": [],
    }
    elig = await eligibility_flow_service.run_eligibility_check(
        db_session,
        user_id=app_in.user_id,
        account_email=str(app_in.candidate_email),
        job_identifier=job.id,
        form_snapshot=form,
        followup_answers=[],
    )
    if not elig["passed"]:
        await eligibility_flow_service.acknowledge_below_threshold_evaluation(
            db_session,
            user_id=app_in.user_id,
            account_email=str(app_in.candidate_email),
            evaluation_id=elig["evaluation_id"],
            inputs_hash=elig["inputs_hash"],
        )
    return app_in.model_copy(
        update={
            "form_snapshot": form,
            "followup_answers": [],
            "eligibility_evaluation_id": elig["evaluation_id"],
            "eligibility_inputs_hash": elig["inputs_hash"],
        }
    )


@pytest.fixture
def mock_celery_task():
    with patch("app.tasks.analyze_application_task.delay") as mock_delay:
        yield mock_delay


@pytest.mark.asyncio
async def test_create_job_application(db_session, mock_celery_task):
    job = JobDescription(
        job_id="JOB-APP-001",
        job_title="Full Stack Developer",
        department="IT",
        job_type=JobType.FULL_TIME,
        location="Remote",
        description="Development role"
    )
    db_session.add(job)
    await db_session.flush()

    app_in = JobApplicationCreate(
        job_id="JOB-APP-001",
        candidate_name="Alex Morgan",
        candidate_email="alex.morgan@example.com",
        phone="+639191234567",
        job_title="Full Stack Developer",
        skills=["Python", "React", "Docker"],
        degree="BS Computer Science",
        relevance="3 years experience as full stack developer"
    )

    app_in = await _prepare_service_app(db_session, job, app_in)
    created_app = await job_application_service.create_job_application(
        db=db_session,
        application_in=app_in,
        db_job_id=job.id
    )

    assert created_app is not None
    assert created_app.id is not None
    assert created_app.candidate_name == "Alex Morgan"
    assert created_app.candidate_email == "alex.morgan@example.com"
    assert created_app.job_id == job.id
    mock_celery_task.assert_called_once_with(created_app.id)


@pytest.mark.asyncio
async def test_get_applications_queries(db_session, mock_celery_task):
    job = JobDescription(
        job_id="JOB-APP-002",
        job_title="QA Lead",
        department="QA",
        job_type=JobType.FULL_TIME,
        location="Batangas",
        description="Lead QA"
    )
    db_session.add(job)
    await db_session.flush()

    app_in = JobApplicationCreate(
        job_id="JOB-APP-002",
        candidate_name="Sam QA",
        candidate_email="sam.qa@example.com",
        job_title="QA Lead"
    )
    app_in = await _prepare_service_app(db_session, job, app_in)
    created = await job_application_service.create_job_application(db_session, app_in, job.id)

    # By Job
    by_job = await job_application_service.get_applications_by_job(db_session, job.id)
    assert len(by_job) >= 1
    assert any(a.id == created.id for a in by_job)

    # By Email
    by_email = await job_application_service.get_applications_by_email(db_session, "sam.qa@example.com")
    assert len(by_email) >= 1
    assert any(a.id == created.id for a in by_email)

    # All applications
    all_apps = await job_application_service.get_all_applications(db_session)
    assert len(all_apps) >= 1


@pytest.mark.asyncio
async def test_update_application_status_and_notifications(db_session, mock_celery_task):
    job = JobDescription(
        job_id="JOB-APP-003",
        job_title="Database Admin",
        department="IT",
        job_type=JobType.FULL_TIME,
        location="Makati",
        description="DBA role"
    )
    db_session.add(job)
    await db_session.flush()

    app_in = JobApplicationCreate(
        job_id="JOB-APP-003",
        candidate_name="DBA Candidate",
        candidate_email="dba.cand@example.com"
    )
    app_in = await _prepare_service_app(db_session, job, app_in)
    created = await job_application_service.create_job_application(db_session, app_in, job.id)

    # Forward-only progression: TECHNICAL INTERVIEW -> ACCEPTED
    updated_tech = await job_application_service.update_application_status(db_session, created.id, "TECHNICAL INTERVIEW")
    assert updated_tech is not None
    assert updated_tech.status == "TECHNICAL INTERVIEW"

    updated = await job_application_service.update_application_status(db_session, created.id, "ACCEPTED")
    assert updated is not None
    assert updated.status == "ACCEPTED"

    # Update non-existent application
    assert await job_application_service.update_application_status(db_session, 999999, "REJECTED") is None


@pytest.mark.asyncio
async def test_delete_application(db_session, mock_celery_task):
    job = JobDescription(
        job_id="JOB-APP-004",
        job_title="Security Analyst",
        department="Security",
        job_type=JobType.FULL_TIME,
        location="Remote",
        description="Sec role"
    )
    db_session.add(job)
    await db_session.flush()

    app_in = JobApplicationCreate(
        job_id="JOB-APP-004",
        candidate_name="Sec Candidate",
        candidate_email="sec.cand@example.com"
    )
    app_in = await _prepare_service_app(db_session, job, app_in)
    created = await job_application_service.create_job_application(db_session, app_in, job.id)

    # Service-level delete helper (controller enforces 403 for HR/Admin HTTP calls)
    deleted = await job_application_service.delete_application(db_session, created.id)
    assert deleted is not None
    assert deleted.id == created.id
    assert await job_application_service.delete_application(db_session, 999999) is None


@pytest.mark.asyncio
async def test_get_and_validate_job(db_session):
    job = JobDescription(
        job_id="JOB-VALIDATE-01",
        job_title="DevOps Engineer",
        department="Operations",
        job_type=JobType.FULL_TIME,
        location="Remote",
        description="Infra and CI/CD"
    )
    db_session.add(job)
    await db_session.flush()

    # By string job_id
    found = await job_application_service.get_and_validate_job(db_session, "JOB-VALIDATE-01")
    assert found is not None
    assert found.id == job.id

    # By numeric ID as string
    found_num = await job_application_service.get_and_validate_job(db_session, str(job.id))
    assert found_num is not None
    assert found_num.job_title == "DevOps Engineer"


def test_resume_data_and_needs_enrichment_helpers():
    app = JobApplication(
        candidate_name="Resume Helper",
        candidate_email="helper@example.com",
        skills=["Python", "Flask"],
        relevance="5 years experience",
        degree="Bachelor of Science",
        college="UP Diliman"
    )

    data = job_application_service._resume_data_from_application(app)
    assert data["fullname"] == "Resume Helper"
    assert "Python" in data["skills"]
    assert data["years_experience"] == 5
    assert "UP Diliman" in data["education"]

    assert job_application_service._needs_analysis_enrichment(app) is True


@pytest.mark.asyncio
async def test_duplicate_submission_blocked_by_policy(db_session, mock_celery_task):
    """
    Test Case: TC-RES-016 (Duplicate Submission - Limit / Block Policy)
    Uploading same applicant application twice for same job should be blocked; no double records.
    """
    from fastapi import HTTPException

    job = JobDescription(
        job_id="JOB-DUP-01",
        job_title="Frontend Developer",
        department="Engineering",
        job_type=JobType.FULL_TIME,
        location="Manila",
        description="Build user interfaces"
    )
    db_session.add(job)
    await db_session.flush()

    app_in = JobApplicationCreate(
        job_id="JOB-DUP-01",
        candidate_name="Juan Dela Cruz",
        candidate_email="juan.delacruz@example.com",
        job_title="Frontend Developer",
        skills=["JavaScript", "React", "CSS"],
        degree="B.S. Information Technology",
        relevance="3 years of experience"
    )

    # First submission succeeds
    app_in = await _prepare_service_app(db_session, job, app_in)
    created = await job_application_service.create_job_application(
        db=db_session, application_in=app_in, db_job_id=job.id
    )
    assert created is not None

    # Second submission (duplicate) is blocked by policy
    with pytest.raises(HTTPException) as exc_info:
        await job_application_service.create_job_application(
            db=db_session, application_in=app_in, db_job_id=job.id, duplicate_policy="block"
        )
    assert exc_info.value.status_code == 409
    assert "Duplicate application" in exc_info.value.detail

    # Verify no double records exist
    apps = await job_application_service.get_applications_by_job(db_session, job.id)
    assert len(apps) == 1


@pytest.mark.asyncio
async def test_duplicate_submission_version_policy(db_session, mock_celery_task):
    """
    Test Case: TC-RES-016 (Duplicate Submission - Version Policy)
    When policy is 'version', updates the existing application without creating double records.
    """
    job = JobDescription(
        job_id="JOB-DUP-02",
        job_title="DevOps Engineer",
        department="Infrastructure",
        job_type=JobType.FULL_TIME,
        location="Batangas",
        description="Kubernetes & CI/CD"
    )
    db_session.add(job)
    await db_session.flush()

    app_in1 = JobApplicationCreate(
        job_id="JOB-DUP-02",
        candidate_name="Maria Santos",
        candidate_email="maria.santos@example.com",
        job_title="Junior DevOps",
        skills=["Docker", "Linux"],
        relevance="2 years experience"
    )
    app_in1 = await _prepare_service_app(db_session, job, app_in1)
    created = await job_application_service.create_job_application(
        db=db_session, application_in=app_in1, db_job_id=job.id
    )
    first_id = created.id

    # Second submission with updated resume data using 'version' policy
    app_in2 = JobApplicationCreate(
        job_id="JOB-DUP-02",
        candidate_name="Maria Santos",
        candidate_email="maria.santos@example.com",
        job_title="Mid-level DevOps",
        skills=["Docker", "Linux", "Kubernetes", "Terraform"],
        relevance="3 years experience"
    )
    app_in2 = await _prepare_service_app(db_session, job, app_in2)
    versioned = await job_application_service.create_job_application(
        db=db_session, application_in=app_in2, db_job_id=job.id, duplicate_policy="version"
    )

    # Same application record updated, no double record
    assert versioned.id == first_id
    assert "Kubernetes" in versioned.skills

    apps = await job_application_service.get_applications_by_job(db_session, job.id)
    assert len(apps) == 1


@pytest.mark.asyncio
async def test_create_application_reports_experience_gap_below_minimum(db_session, mock_celery_task):
    job = JobDescription(
        job_id="JOB-EXP-GAP-01",
        job_title="Production Operator",
        department="Manufacturing",
        job_type=JobType.FULL_TIME,
        location="Laguna",
        description="Operate production machinery.",
        skills_requirements="Machine Operation, Quality Control",
        experience_requirements="3yrs",
    )
    db_session.add(job)
    await db_session.flush()

    app_in = JobApplicationCreate(
        job_id="JOB-EXP-GAP-01",
        candidate_name="Junior Operator",
        candidate_email="junior.op@example.com",
        job_title="Production Operator",
        skills=["Machine Operation", "Quality Control"],
        relevance="1 year experience in production",
        years_experience=1,
    )

    app_in = await _prepare_service_app(db_session, job, app_in)
    # Answer "no" to the experience follow-up so experience is confirmed below minimum (not pending)
    elig_gap = await eligibility_flow_service.run_eligibility_check(
        db_session,
        user_id=None,
        account_email="junior.op@example.com",
        job_identifier=job.id,
        form_snapshot=app_in.form_snapshot,
        followup_answers=[{"field": "experience", "requirement": "3yrs", "answer": "no"}],
    )
    if not elig_gap["passed"]:
        await eligibility_flow_service.acknowledge_below_threshold_evaluation(
            db_session,
            user_id=None,
            account_email="junior.op@example.com",
            evaluation_id=elig_gap["evaluation_id"],
            inputs_hash=elig_gap["inputs_hash"],
        )
    app_in = app_in.model_copy(
        update={
            "followup_answers": [{"field": "experience", "requirement": "3yrs", "answer": "no"}],
            "eligibility_evaluation_id": elig_gap["evaluation_id"],
            "eligibility_inputs_hash": elig_gap["inputs_hash"],
        }
    )
    created = await job_application_service.create_job_application(
        db=db_session,
        application_in=app_in,
        db_job_id=job.id,
    )
    assert created.experience_gaps is not None
    assert "experience below minimum" in created.experience_gaps.lower()
    assert "experience below minimum" in (created.experience_reason or "").lower()
    assert any("experience below minimum" in w.lower() for w in (created.weaknesses or []))

