"""
Phase 4 Automated Tests:
- General Application Flow (`GET /application-flow/general/start`, `POST /application-flow/general/recommendations`)
- Active & not-full filtering (excludes CLOSED, DRAFT, ARCHIVED, expired `closing_at`, full `max_applications` excluding Withdrawn, and already-applied jobs)
- Deterministic fit ordering + 1–2 plain-language reasons with ZERO percentages, scores, or weights
- Seamless handoff into Specific Job flow (`/application-flow/jobs/{id}/start`, `/followups`, `/eligibility-check`, `POST /applications`) without a second upload + profile reuse
- Empty state exact brief copy + `notify_new_openings` subscription & new-opening notifications
"""

import json
import re
from datetime import datetime, timedelta
from unittest.mock import patch

import pytest
from sqlalchemy import select

from app.models import Candidate, JobApplication, JobDescription
from app.models.job_description import JobType
from app.models.notification import Notification
from app.schemas.job_description_schema import JobCreate
from app.services import job_description_service
from app.utils.auth import create_access_token, hash_password


def _auth_headers(user) -> dict:
    token = create_access_token(
        {
            "sub": user.email,
            "email": user.email,
            "id": user.id,
            "role": user.role,
        }
    )
    return {"Authorization": f"Bearer {token}"}


async def _create_candidate(db_session, email: str, fullname: str = "Maria Santos") -> Candidate:
    cand = Candidate(
        fullname=fullname,
        email=email,
        password=hash_password("TestPass123!"),
        role="CANDIDATE",
    )
    db_session.add(cand)
    await db_session.commit()
    await db_session.refresh(cand)
    return cand


def _sample_form(
    full_name: str = "Maria Santos",
    email: str = "maria.phase4@example.com",
    skills: list[str] | None = None,
    degree_level: str = "Bachelor's Degree",
    degree_course: str = "BS Mechanical Engineering",
    work_months: int = 36,
    work_title: str = "Plant Maintenance Engineer",
) -> dict:
    return {
        "personal_info": {
            "full_name": full_name,
            "contact_email": email,
            "phone": "09179998888",
            "location": "Sto. Tomas, Batangas",
            "address": "Sto. Tomas, Batangas",
            "summary": "Experienced plant maintenance professional.",
        },
        "education_entries": [
            {
                "level": degree_level,
                "degree_or_course": degree_course,
                "field_of_study": "Mechanical Engineering",
                "institution": "Batangas State University",
                "start_year": "2017",
                "end_year": "2021",
                "is_current": False,
            }
        ],
        "work_experience_entries": [
            {
                "job_title": work_title,
                "company": "Industrial Ceramics Corp",
                "employment_type": "Full-Time",
                "location": "Batangas",
                "start_date": "2021-06",
                "end_date": "2024-06",
                "is_current": False,
                "duration_months": work_months,
                "responsibilities": ["Preventive maintenance", "Kiln equipment inspection"],
            }
        ],
        "skills": [{"name": s, "proficiency": "Advanced"} for s in (skills or ["AutoCAD", "Preventive Maintenance", "PLC"])],
        "certifications_trainings": [
            {"name": "BOSH Safety Officer 2", "issuer": "DOLE", "year": "2023", "kind": "certification"}
        ],
        "languages": [{"language": "English", "proficiency": "Fluent"}],
        "availability": {"start_availability": "Immediate", "work_setup": "Onsite"},
        "documents": [
            {"type": "resume", "filename": "maria_resume.pdf", "url": "/uploads/resumes/maria_resume.pdf"}
        ],
        "confirmed_details_correct": True,
    }


@pytest.mark.asyncio
async def test_general_application_recommends_active_not_full_jobs_ordered_by_fit_without_percentages_and_hands_off(
    client, db_session
):
    cand = await _create_candidate(db_session, "maria.phase4@example.com")
    other_cand = await _create_candidate(db_session, "other.phase4@example.com", "Other Candidate")
    headers = _auth_headers(cand)

    # 1. Best fit Active job (matches all skills + experience + education + cert; also has 1 Withdrawn app under max_applications=1 so NOT full!)
    best_job = JobDescription(
        job_id="P4-BEST-01",
        job_title="Senior Kiln Maintenance Engineer",
        department="Engineering",
        job_type=JobType.FULL_TIME,
        location="Sto. Tomas, Batangas",
        description="Maintain ceramic kiln machinery and PLC systems.",
        skills_requirements="AutoCAD, Preventive Maintenance, PLC",
        experience_requirements="2 years relevant experience",
        education_requirements="Bachelor's Degree in Mechanical Engineering",
        certifications_requirements="BOSH Safety Officer 2",
        status="ACTIVE",
        is_active=True,
        max_applications=1,
    )
    # 2. Partial fit Active job (matches 1 of 3 skills -> lower fit than best_job, plus leaves follow-up questions!)
    partial_job = JobDescription(
        job_id="P4-PARTIAL-02",
        job_title="Plant Maintenance Specialist",
        department="Engineering",
        job_type=JobType.FULL_TIME,
        location="Sto. Tomas, Batangas",
        description="Preventive maintenance of plant machinery and hydraulic piping systems.",
        skills_requirements="AutoCAD, Hydraulic Systems, SAP PM",
        experience_requirements="2 years experience",
        education_requirements="Bachelor's Degree",
        certifications_requirements="None",
        status="ACTIVE",
        is_active=True,
    )
    # 3. Unrelated Active job (zero matching skills, completely unrelated domain -> excluded)
    unrelated_job = JobDescription(
        job_id="P4-UNREL-03",
        job_title="Corporate Tax CPA",
        department="Finance",
        job_type=JobType.FULL_TIME,
        location="Makati",
        description="Prepare BIR tax filings and IFRS financial statements.",
        skills_requirements="BIR Tax Filing, IFRS Auditing, QuickBooks, Payroll Tax",
        experience_requirements="8 years corporate tax auditing",
        education_requirements="Master's Degree in Accountancy",
        certifications_requirements="CPA License",
        status="ACTIVE",
        is_active=True,
    )
    # 4. Full Active job (max_applications=1 with 1 non-withdrawn application -> excluded)
    full_job = JobDescription(
        job_id="P4-FULL-04",
        job_title="Plant Reliability Engineer",
        department="Engineering",
        job_type=JobType.FULL_TIME,
        location="Batangas",
        description="Reliability engineering.",
        skills_requirements="AutoCAD, Preventive Maintenance",
        experience_requirements="1 year",
        education_requirements="Bachelor's Degree",
        certifications_requirements="None",
        status="ACTIVE",
        is_active=True,
        max_applications=1,
    )
    # 5. Expired Active job (closing_at in past -> excluded)
    expired_job = JobDescription(
        job_id="P4-EXP-05",
        job_title="Maintenance Supervisor (Expired)",
        department="Engineering",
        job_type=JobType.FULL_TIME,
        location="Batangas",
        description="Supervise maintenance.",
        skills_requirements="AutoCAD, Preventive Maintenance",
        experience_requirements="1 year",
        education_requirements="Bachelor's Degree",
        certifications_requirements="None",
        status="ACTIVE",
        is_active=True,
        closing_at=datetime.utcnow() - timedelta(hours=2),
    )
    # 6. Closed job (excluded)
    closed_job = JobDescription(
        job_id="P4-CLOSED-06",
        job_title="Closed Maintenance Role",
        department="Engineering",
        job_type=JobType.FULL_TIME,
        location="Batangas",
        description="Closed role.",
        skills_requirements="AutoCAD, Preventive Maintenance",
        experience_requirements="None",
        education_requirements="None",
        certifications_requirements="None",
        status="CLOSED",
        is_active=False,
    )

    db_session.add_all([best_job, partial_job, unrelated_job, full_job, expired_job, closed_job])
    await db_session.commit()
    for j in (best_job, partial_job, unrelated_job, full_job, expired_job, closed_job):
        await db_session.refresh(j)

    # Add a WITHDRAWN application on best_job (should NOT count toward max_applications=1)
    # and an ACTIVE Submitted application on full_job (SHOULD fill max_applications=1)
    db_session.add_all(
        [
            JobApplication(
                job_id=best_job.id,
                user_id=other_cand.id,
                candidate_name="Other Candidate",
                candidate_email=other_cand.email,
                resume_url="/uploads/resumes/other1.pdf",
                status="Withdrawn",
            ),
            JobApplication(
                job_id=full_job.id,
                user_id=other_cand.id,
                candidate_name="Other Candidate",
                candidate_email=other_cand.email,
                resume_url="/uploads/resumes/other2.pdf",
                status="Submitted",
            ),
        ]
    )
    await db_session.commit()

    # Step 1: Start general application flow
    start_res = await client.get("/application-flow/general/start", headers=headers)
    assert start_res.status_code == 200
    assert start_res.json()["at_application_limit"] is False

    # Step 2: Submit reviewed 8-step form to get recommendations (even if Gemini has noisy % in mock, service strips it)
    form_data = _sample_form(email=cand.email)
    with patch("app.services.gemini_service.is_gemini_enabled", return_value=False):
        rec_res = await client.post(
            "/application-flow/general/recommendations",
            json={"form_snapshot": form_data},
            headers=headers,
        )
    assert rec_res.status_code == 200, rec_res.text
    rec_body = rec_res.json()

    # Verify strict zero-percentage and zero-score guarantee across entire JSON response
    serialized = json.dumps(rec_body)
    assert "%" not in serialized
    assert "match_percentage" not in serialized
    assert "match_score" not in serialized
    assert "scoring_weights" not in serialized

    recs = rec_body["recommendations"]
    rec_ids = [r["job"]["job_id"] for r in recs]
    assert rec_ids == ["P4-BEST-01", "P4-PARTIAL-02"]
    for r in recs:
        assert 1 <= len(r["reasons"]) <= 2
        for reason in r["reasons"]:
            assert not re.search(r"\d+\s*%", reason)

    # Step 3: Choose P4-PARTIAL-02 -> Specific Job flow starts with profile ALREADY populated (no second upload)
    spec_start = await client.post("/application-flow/jobs/P4-PARTIAL-02/start", headers=headers)
    assert spec_start.status_code == 200
    saved_profile = spec_start.json()["profile"]
    assert saved_profile["personal_info"]["full_name"] == "Maria Santos"
    assert len(saved_profile["documents"]) == 1
    assert any(s["name"] == "AutoCAD" for s in saved_profile["skills"])

    # Continue directly at follow-up questions -> eligibility check -> submit
    with patch("app.services.gemini_service.is_gemini_enabled", return_value=False):
        fq_res = await client.post(
            "/application-flow/jobs/P4-PARTIAL-02/followups",
            json={"form_snapshot": saved_profile},
            headers=headers,
        )
    assert fq_res.status_code == 200
    fqs = fq_res.json()["questions"]
    assert len(fqs) >= 2  # Hydraulic Systems & SAP PM unconfirmed, AutoCAD already confirmed!

    answers = [
        {"id": q["id"], "field": q["field"], "requirement": q["requirement"], "answer": "yes", "details": "2 years"}
        for q in fqs
    ]
    chk_res = await client.post(
        "/application-flow/jobs/P4-PARTIAL-02/eligibility-check",
        json={"form_snapshot": saved_profile, "followup_answers": answers, "followup_questions": fqs},
        headers=headers,
    )
    assert chk_res.status_code == 200
    chk_data = chk_res.json()
    assert chk_data["passed"] is True

    sub_res = await client.post(
        "/applications/",
        json={
            "job_id": partial_job.job_id,
            "candidate_name": "Maria Santos",
            "candidate_email": cand.email,
            "phone": "09179998888",
            "resume_url": "/uploads/resumes/maria_resume.pdf",
            "form_snapshot": saved_profile,
            "followup_questions": fqs,
            "followup_answers": answers,
            "eligibility_evaluation_id": chk_data["evaluation_id"],
            "eligibility_inputs_hash": chk_data["inputs_hash"],
        },
        headers=headers,
    )
    assert sub_res.status_code == 201, sub_res.text

    # Step 4: Re-running recommendations excludes already-applied P4-PARTIAL-02 and reuses profile!
    with patch("app.services.gemini_service.is_gemini_enabled", return_value=False):
        rec_again = await client.post(
            "/application-flow/general/recommendations",
            json={},
            headers=headers,
        )
    assert rec_again.status_code == 200
    assert [r["job"]["job_id"] for r in rec_again.json()["recommendations"]] == ["P4-BEST-01"]


@pytest.mark.asyncio
async def test_general_application_empty_state_and_notify_new_openings_subscription(client, db_session):
    cand = await _create_candidate(db_session, "nosuit.phase4@example.com", "Carlo Reyes")
    headers = _auth_headers(cand)

    # No open positions exist yet -> exact brief empty message
    form_data = _sample_form(
        full_name="Carlo Reyes",
        email=cand.email,
        skills=["Pastry Baking", "Cake Decorating"],
        degree_level="Vocational / TESDA",
        degree_course="Bread and Pastry Production NC II",
        work_months=12,
        work_title="Pastry Cook",
    )
    rec_res = await client.post(
        "/application-flow/general/recommendations",
        json={"form_snapshot": form_data},
        headers=headers,
    )
    assert rec_res.status_code == 200
    body = rec_res.json()
    assert body["recommendations"] == []
    assert (
        body["empty_message"]
        == "We couldn't find an open position that matches your profile right now. You can check again when new positions are posted."
    )
    assert body["notify_new_openings"] is False

    # Opt in to "notify me of new openings"
    opt_res = await client.post(
        "/applicant-profile/notify-openings",
        json={"notify_new_openings": True},
        headers=headers,
    )
    assert opt_res.status_code == 200
    assert opt_res.json()["notify_new_openings"] is True

    # Publishing a new ACTIVE job notifies subscribed candidate
    await job_description_service.create_job(
        db_session,
        JobCreate(
            job_id="P4-NEW-OPEN-01",
            job_title="Production Operator",
            department="Manufacturing",
            job_type="Full-Time",
            location="Sto. Tomas, Batangas",
            description="Operate tile pressing line.",
            status="ACTIVE",
            is_active=True,
        ),
    )

    notif_res = await db_session.execute(
        select(Notification).where(
            Notification.target_email == cand.email,
            Notification.type == "new_job_opening",
        )
    )
    notifs = list(notif_res.scalars().all())
    assert len(notifs) == 1
    assert "Production Operator" in notifs[0].message
