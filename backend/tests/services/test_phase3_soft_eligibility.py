"""
Phase 3 Automated Tests:
- Specific Job Application Flow (`/application-flow/jobs/{id}/start`, `/followups`, `/eligibility-check`, `/evaluations/{id}/acknowledge`)
- Soft Eligibility Check (80% default threshold, System Config & per-job override, unlimited logged re-checks)
- Server Submit Gate (blocks missing evaluation, tampered form/answers hash mismatch, and unacknowledged below-threshold submissions)
- HR "Below minimum – applicant chose to proceed" flag + screening filters + 3-active-application limit counting
- Strict Zero-Percentage Guarantee on all applicant-facing endpoints
"""

import json
import re
from datetime import datetime, timedelta
from unittest.mock import MagicMock, patch

import pytest

from app.models import Admin, Candidate, EligibilityEvaluation, HR, JobApplication, JobDescription
from app.models.job_description import JobType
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


async def _create_candidate(db_session, email: str, fullname: str = "Test Applicant") -> Candidate:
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


async def _create_hr(db_session, email: str = "hr.phase3@mariwasa.com") -> HR:
    hr = HR(
        fullname="HR Phase3",
        email=email,
        password=hash_password("TestPass123!"),
        role="HR",
        company_name="Mariwasa Siam Ceramics",
    )
    db_session.add(hr)
    await db_session.commit()
    await db_session.refresh(hr)
    return hr


async def _create_admin(db_session, email: str = "admin.phase3@mariwasa.com") -> Admin:
    adm = Admin(
        fullname="Admin Phase3",
        email=email,
        password=hash_password("TestPass123!"),
        role="ADMIN",
    )
    db_session.add(adm)
    await db_session.commit()
    await db_session.refresh(adm)
    return adm


def _sample_form(
    full_name: str = "Juan Dela Cruz",
    email: str = "juan@example.com",
    skills: list[str] | None = None,
    certs: list[str] | None = None,
    degree_level: str = "Bachelor's Degree",
    degree_course: str = "BS Mechanical Engineering",
    work_months: int = 36,
    work_title: str = "Mechanical Maintenance Engineer",
) -> dict:
    return {
        "personal_info": {
            "full_name": full_name,
            "contact_email": email,
            "phone": "09171234567",
            "location": "Sto. Tomas, Batangas",
            "address": "Sto. Tomas, Batangas",
            "summary": "Hands-on industrial maintenance professional.",
        },
        "education_entries": (
            [
                {
                    "level": degree_level,
                    "degree_or_course": degree_course,
                    "field_of_study": "Engineering",
                    "institution": "Batangas State University",
                    "start_year": "2016",
                    "end_year": "2020",
                    "is_current": False,
                    "honors": "",
                }
            ]
            if degree_level
            else []
        ),
        "work_experience_entries": (
            [
                {
                    "job_title": work_title,
                    "company": "Batangas Plant Corp",
                    "employment_type": "Full-Time",
                    "location": "Batangas",
                    "start_date": "2021-01",
                    "end_date": "2024-01",
                    "is_current": False,
                    "duration_months": work_months,
                    "responsibilities": [f"Performed {work_title} duties and preventive maintenance."],
                }
            ]
            if work_months > 0
            else []
        ),
        "skills": [{"name": s, "proficiency": "Advanced"} for s in (skills or [])],
        "certifications_trainings": [
            {"name": c, "issuer": "PRC", "year": "2021", "kind": "certification"}
            for c in (certs or [])
        ],
        "languages": [{"language": "English", "proficiency": "Fluent"}],
        "availability": {"start_availability": "Immediately", "work_setup": "Onsite"},
        "documents": [],
    }


@pytest.mark.asyncio
async def test_start_flow_checks_active_status_cap_duplicate_and_3_active_limit(client, db_session):
    cand = await _create_candidate(db_session, "start.check@example.com", "Start Checker")
    headers = _auth_headers(cand)

    closed_job = JobDescription(
        job_id="JOB-P3-CLOSED",
        job_title="Closed Role",
        department="Operations",
        job_type=JobType.FULL_TIME,
        location="Batangas",
        description="Closed role",
        status="CLOSED",
        is_active=True,
    )
    capped_job = JobDescription(
        job_id="JOB-P3-FULL",
        job_title="Capped Role",
        department="Operations",
        job_type=JobType.FULL_TIME,
        location="Batangas",
        description="Max 1 applicant",
        status="ACTIVE",
        is_active=True,
        max_applications=1,
    )
    open_jobs = [
        JobDescription(
            job_id=f"JOB-P3-OPEN-{i}",
            job_title=f"Open Role {i}",
            department="Engineering",
            job_type=JobType.FULL_TIME,
            location="Batangas",
            description="Active open role",
            status="ACTIVE",
            is_active=True,
        )
        for i in range(4)
    ]
    db_session.add_all([closed_job, capped_job, *open_jobs])
    await db_session.commit()

    # 1. Closed job blocked
    r_closed = await client.post("/application-flow/jobs/JOB-P3-CLOSED/start", headers=headers)
    assert r_closed.status_code == 400
    assert "closed" in r_closed.json()["detail"].lower()

    # 2. Full job (1 non-withdrawn application vs max_applications=1) blocked; withdrawn does NOT count
    wd_app = JobApplication(
        job_id=capped_job.id,
        candidate_name="Withdrawn Person",
        candidate_email="wd@example.com",
        status="WITHDRAWN BY APPLICANT",
    )
    db_session.add(wd_app)
    await db_session.commit()

    # Withdrawn doesn't fill the cap -> start succeeds!
    r_not_full = await client.post("/application-flow/jobs/JOB-P3-FULL/start", headers=headers)
    assert r_not_full.status_code == 200

    # Add a submitted non-withdrawn application -> now full!
    sub_app = JobApplication(
        job_id=capped_job.id,
        candidate_name="Active Person",
        candidate_email="other@example.com",
        status="SUBMITTED",
    )
    db_session.add(sub_app)
    await db_session.commit()

    r_full = await client.post("/application-flow/jobs/JOB-P3-FULL/start", headers=headers)
    assert r_full.status_code == 400
    assert "full" in r_full.json()["detail"].lower()

    # 3. Duplicate application blocked (409)
    dup_app = JobApplication(
        job_id=open_jobs[0].id,
        user_id=cand.id,
        candidate_name=cand.fullname,
        candidate_email=cand.email,
        status="SUBMITTED",
    )
    db_session.add(dup_app)
    await db_session.commit()

    r_dup = await client.post(f"/application-flow/jobs/{open_jobs[0].job_id}/start", headers=headers)
    assert r_dup.status_code == 409

    # 4. 3-active-application limit blocks starting a 4th active application
    db_session.add_all(
        [
            JobApplication(
                job_id=open_jobs[1].id,
                user_id=cand.id,
                candidate_name=cand.fullname,
                candidate_email=cand.email,
                status="UNDER REVIEW",
            ),
            JobApplication(
                job_id=open_jobs[2].id,
                user_id=cand.id,
                candidate_name=cand.fullname,
                candidate_email=cand.email,
                status="SHORTLISTED",
            ),
        ]
    )
    await db_session.commit()

    r_4th = await client.post(f"/application-flow/jobs/{open_jobs[3].job_id}/start", headers=headers)
    assert r_4th.status_code == 400
    assert "limit" in r_4th.json()["detail"].lower()


@pytest.mark.asyncio
async def test_followups_possible_match_unlimited_rechecks_and_above_threshold_submit(client, db_session):
    cand = await _create_candidate(db_session, "qualified.eng@example.com", "Elena Qualified")
    hr = await _create_hr(db_session, "hr.qual@mariwasa.com")
    headers = _auth_headers(cand)

    job = JobDescription(
        job_id="JOB-P3-MECH",
        job_title="Mechanical Maintenance Engineer",
        department="Engineering",
        job_type=JobType.FULL_TIME,
        location="Sto. Tomas, Batangas",
        description="Maintain plant machinery, AutoCAD layouts, preventive maintenance, and Excel reporting.",
        skills_requirements="Preventive Maintenance, AutoCAD, Excel",
        experience_requirements="2 years",
        education_requirements="Bachelor's Degree",
        certifications_requirements="PRC Mechanical Engineer",
        status="ACTIVE",
        is_active=True,
    )
    db_session.add(job)
    await db_session.commit()

    # Candidate has Preventive Maintenance & Google Sheets (related to Excel -> possible_match),
    # missing AutoCAD & PRC Mechanical Engineer initially
    form = _sample_form(
        full_name="Elena Qualified",
        email=cand.email,
        skills=["Preventive Maintenance", "Google Sheets"],
        certs=[],
        work_months=36,
    )

    offline_client = MagicMock()
    offline_client.is_available = False
    with patch("app.services.gemini_service.get_gemini_client", return_value=offline_client):
        fq_res = await client.post(
            f"/application-flow/jobs/{job.job_id}/followups",
            json={"form_snapshot": form},
            headers=headers,
        )
    assert fq_res.status_code == 200
    fq_data = fq_res.json()
    questions = fq_data["questions"]
    reqs_by_name = {q["requirement"]: q for q in questions}

    # Preventive Maintenance is confirmed in form -> NOT asked; Excel has Google Sheets -> possible_match!
    assert "Preventive Maintenance" not in reqs_by_name
    assert "AutoCAD" in reqs_by_name
    assert "PRC Mechanical Engineer" in reqs_by_name
    assert "Excel" in reqs_by_name
    assert reqs_by_name["Excel"]["match_hint"] == "possible_match"
    assert "google sheets" in (reqs_by_name["Excel"]["related_profile_evidence"] or "").lower()

    # Zero percentages in follow-up payload
    assert not re.search(r"\d+\s*%", json.dumps(fq_data))

    # Attempt #1: answer "no" to everything -> below 80% threshold
    answers_1 = [
        {"field": q["field"], "requirement": q["requirement"], "answer": "no"}
        for q in questions
    ]
    chk1 = await client.post(
        f"/application-flow/jobs/{job.job_id}/eligibility-check",
        json={"form_snapshot": form, "followup_answers": answers_1, "followup_questions": questions},
        headers=headers,
    )
    assert chk1.status_code == 200
    c1 = chk1.json()
    assert c1["attempt_number"] == 1
    assert c1["passed"] is False
    assert c1["requires_acknowledgement"] is True
    assert "review_answers" in c1["choices"]
    assert "submit_anyway" in c1["choices"]
    assert "see_other_positions" in c1["choices"]
    assert len(c1["areas_needing_attention"]) >= 1
    # Must contain NO percentages, scores, or weights
    serialized_c1 = json.dumps(c1)
    assert not re.search(r"\d+\s*%", serialized_c1)
    assert "internal_score" not in c1
    assert "threshold_used" not in c1

    # Attempt #2 & #3 ("Review my answers" -> unlimited re-checks, every attempt logged)
    answers_2 = [
        {"field": q["field"], "requirement": q["requirement"], "answer": "yes" if q["requirement"] == "Excel" else "no"}
        for q in questions
    ]
    chk2 = await client.post(
        f"/application-flow/jobs/{job.job_id}/eligibility-check",
        json={"form_snapshot": form, "followup_answers": answers_2, "followup_questions": questions},
        headers=headers,
    )
    assert chk2.status_code == 200
    assert chk2.json()["attempt_number"] == 2

    # Attempt #3: applicant confirms AutoCAD, Excel, and PRC Mechanical Engineer -> meets >= 80% threshold!
    answers_3 = [
        {"field": q["field"], "requirement": q["requirement"], "answer": "yes", "details": "3 years plant use"}
        for q in questions
    ]
    chk3 = await client.post(
        f"/application-flow/jobs/{job.job_id}/eligibility-check",
        json={"form_snapshot": form, "followup_answers": answers_3, "followup_questions": questions},
        headers=headers,
    )
    assert chk3.status_code == 200
    c3 = chk3.json()
    assert c3["attempt_number"] == 3
    assert c3["passed"] is True
    assert c3["requires_acknowledgement"] is False

    # Submit above-threshold application directly
    with patch("app.tasks.analyze_application_task.delay"):
        sub_res = await client.post(
            "/applications/",
            json={
                "job_id": job.job_id,
                "candidate_name": "Elena Qualified",
                "candidate_email": cand.email,
                "form_snapshot": form,
                "followup_questions": questions,
                "followup_answers": answers_3,
                "eligibility_evaluation_id": c3["evaluation_id"],
                "eligibility_inputs_hash": c3["inputs_hash"],
            },
            headers=headers,
        )
    assert sub_res.status_code == 201, sub_res.text
    sub_json = sub_res.json()
    assert sub_json["match_score"] is None  # Stripped for applicant!
    assert sub_json["below_minimum_proceeded"] is False
    assert sub_json["eligibility_flag"] is None
    assert not re.search(r"\d+\s*%", json.dumps(sub_json))

    # HR still sees full scores and per-criterion reasons
    hr_view = await client.get(f"/applications/{sub_json['id']}", headers=_auth_headers(hr))
    assert hr_view.status_code == 200
    assert hr_view.json()["match_score"] >= 80.0
    assert hr_view.json()["below_minimum_proceeded"] is False


@pytest.mark.asyncio
async def test_below_threshold_server_gate_acknowledgement_tamper_protection_and_hr_filter(
    client, db_session
):
    cand = await _create_candidate(db_session, "proceed.below@example.com", "Marco Proceed")
    hr = await _create_hr(db_session, "hr.filter@mariwasa.com")
    admin = await _create_admin(db_session, "admin.thresh@mariwasa.com")
    headers = _auth_headers(cand)

    # Configure global threshold in System Config and verify per-job override
    cfg_res = await client.put(
        "/system-config/recruitment",
        json={
            "max_active_applications": 3,
            "retention_months": 12,
            "reapplication_cooldown_days": 0,
            "messaging_closure_days": 30,
            "allow_hired_elsewhere_withdrawal": False,
            "eligibility_threshold": 85.0,
        },
        headers=_auth_headers(admin),
    )
    assert cfg_res.status_code == 200
    assert cfg_res.json()["eligibility_threshold"] == 85.0

    job = JobDescription(
        job_id="JOB-P3-CHEM",
        job_title="Senior Glaze Chemist",
        department="R&D",
        job_type=JobType.FULL_TIME,
        location="Batangas",
        description="Formulate ceramic glazes, XRF spectroscopy, and ISO 9001 lab testing.",
        skills_requirements="Glaze Formulation, XRF Spectroscopy, ISO 9001, Chemical Analysis",
        experience_requirements="5 years",
        education_requirements="Bachelor's Degree in Chemistry",
        certifications_requirements="PRC Registered Chemist",
        eligibility_threshold=80.0,  # Per-job override
        status="ACTIVE",
        is_active=True,
    )
    db_session.add(job)
    await db_session.commit()

    # 1. Direct API bypass WITHOUT eligibility evaluation -> MUST FAIL (400)
    with patch("app.tasks.analyze_application_task.delay"):
        bypass_no_eval = await client.post(
            "/applications/",
            json={
                "job_id": job.job_id,
                "candidate_name": "Marco Proceed",
                "candidate_email": cand.email,
                "skills": ["Glaze Formulation"],
            },
            headers=headers,
        )
    assert bypass_no_eval.status_code == 400
    assert "eligibility check required" in bypass_no_eval.json()["detail"].lower()

    # Run eligibility check with a below-threshold profile
    form = _sample_form(
        full_name="Marco Proceed",
        email=cand.email,
        skills=["Basic Lab Safety"],
        certs=[],
        degree_level="High School",
        degree_course="High School Diploma",
        work_months=12,
        work_title="Warehouse Helper",
    )
    answers = [
        {"field": "skills", "requirement": "Glaze Formulation", "answer": "no"},
        {"field": "skills", "requirement": "XRF Spectroscopy", "answer": "no"},
        {"field": "skills", "requirement": "ISO 9001", "answer": "no"},
        {"field": "skills", "requirement": "Chemical Analysis", "answer": "no"},
        {"field": "certifications", "requirement": "PRC Registered Chemist", "answer": "no"},
    ]

    chk = await client.post(
        f"/application-flow/jobs/{job.job_id}/eligibility-check",
        json={"form_snapshot": form, "followup_answers": answers},
        headers=headers,
    )
    assert chk.status_code == 200
    chk_data = chk.json()
    assert chk_data["passed"] is False
    assert chk_data["requires_acknowledgement"] is True
    assert (
        chk_data["confirmation_prompt"]
        == "Your profile may not meet the minimum requirements. HR reviews every application and makes the final decision, but your application may be less likely to move forward. Do you still want to submit?"
    )
    assert any("certification" in a.lower() for a in chk_data["areas_needing_attention"])
    assert not re.search(r"\d+\s*%", json.dumps(chk_data))

    eval_id = chk_data["evaluation_id"]
    inputs_hash = chk_data["inputs_hash"]

    # 2. Direct API bypass WITH evaluation_id + inputs_hash, WITHOUT calling /acknowledge -> MUST FAIL (400)
    with patch("app.tasks.analyze_application_task.delay"):
        bypass_unack = await client.post(
            "/applications/",
            json={
                "job_id": job.job_id,
                "candidate_name": "Marco Proceed",
                "candidate_email": cand.email,
                "form_snapshot": form,
                "followup_answers": answers,
                "eligibility_evaluation_id": eval_id,
                "eligibility_inputs_hash": inputs_hash,
                "below_minimum_proceeded": True,  # Client-supplied boolean cannot spoof server timestamp!
            },
            headers=headers,
        )
    assert bypass_unack.status_code == 400
    assert "acknowledgement" in bypass_unack.json()["detail"].lower()

    # 3. Record server acknowledgement ("Submit anyway" -> "Yes, submit")
    ack_res = await client.post(
        f"/application-flow/evaluations/{eval_id}/acknowledge",
        json={"inputs_hash": inputs_hash},
        headers=headers,
    )
    assert ack_res.status_code == 200
    assert ack_res.json()["acknowledged_below_minimum"] is True
    assert ack_res.json()["acknowledged_at"] is not None

    # 4. Tamper with form_snapshot AFTER check & acknowledgement -> MUST FAIL (400 hash mismatch!)
    tampered_form = dict(form)
    tampered_form["skills"] = [{"name": "Glaze Formulation", "proficiency": "Expert"}]
    with patch("app.tasks.analyze_application_task.delay"):
        tampered_sub = await client.post(
            "/applications/",
            json={
                "job_id": job.job_id,
                "candidate_name": "Marco Proceed",
                "candidate_email": cand.email,
                "form_snapshot": tampered_form,
                "followup_answers": answers,
                "eligibility_evaluation_id": eval_id,
                "eligibility_inputs_hash": inputs_hash,
            },
            headers=headers,
        )
    assert tampered_sub.status_code == 400
    assert "changed after the eligibility check" in tampered_sub.json()["detail"].lower()

    # 5. Valid submission with matching snapshot + server-recorded acknowledgement -> SUCCEEDS (201)!
    with patch("app.tasks.analyze_application_task.delay"):
        valid_sub = await client.post(
            "/applications/",
            json={
                "job_id": job.job_id,
                "candidate_name": "Marco Proceed",
                "candidate_email": cand.email,
                "form_snapshot": form,
                "followup_answers": answers,
                "eligibility_evaluation_id": eval_id,
                "eligibility_inputs_hash": inputs_hash,
            },
            headers=headers,
        )
    assert valid_sub.status_code == 201, valid_sub.text
    created = valid_sub.json()
    app_id = created["id"]

    # Applicant response has NO scores or percentages
    assert created["match_score"] is None
    assert created["skills_score"] is None
    assert not re.search(r"\d+\s*%", json.dumps(created))

    # Candidate `/applications/my` and `/applications/candidate/{email}` also strip all scores/percentages
    my_apps = await client.get("/applications/my", headers=headers)
    assert my_apps.status_code == 200
    assert len(my_apps.json()) == 1
    assert my_apps.json()[0]["match_score"] is None
    assert not re.search(r"\d+\s*%", json.dumps(my_apps.json()))

    cand_detail = await client.get(f"/applications/{app_id}", headers=headers)
    assert cand_detail.status_code == 200
    assert cand_detail.json()["match_score"] is None
    assert not re.search(r"\d+\s*%", json.dumps(cand_detail.json()))

    # HR sees the exact flag "Below minimum – applicant chose to proceed", scores, and snapshot, and can filter by it!
    hr_headers = _auth_headers(hr)
    hr_flagged = await client.get("/applications/?below_minimum_proceeded=true", headers=hr_headers)
    assert hr_flagged.status_code == 200
    flagged_ids = [a["id"] for a in hr_flagged.json()]
    assert app_id in flagged_ids
    flagged_row = next(a for a in hr_flagged.json() if a["id"] == app_id)
    assert flagged_row["below_minimum_proceeded"] is True
    assert flagged_row["eligibility_flag"] == "Below minimum – applicant chose to proceed"
    assert flagged_row["below_minimum_acknowledged_at"] is not None
    assert flagged_row["match_score"] is not None

    hr_summary_flagged = await client.get(
        "/applications/?summary=true&below_minimum_proceeded=true", headers=hr_headers
    )
    assert hr_summary_flagged.status_code == 200
    assert any(
        r["id"] == app_id and r["eligibility_flag"] == "Below minimum – applicant chose to proceed"
        for r in hr_summary_flagged.json()
    )

    hr_met = await client.get(
        f"/applications/job/{job.id}?below_minimum_proceeded=false", headers=hr_headers
    )
    assert hr_met.status_code == 200
    assert all(r["id"] != app_id for r in hr_met.json())
