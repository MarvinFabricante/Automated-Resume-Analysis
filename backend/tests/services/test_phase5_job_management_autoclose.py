"""
Phase 5 Automated Tests:
- HR-only job management permissions (`POST /jobs`, `PATCH /jobs/{id}`, `/publish`, `/close`, `/reopen`, `/archive`, `DELETE /jobs/{id}`)
  vs Admin read-only oversight (`GET /jobs?include_inactive=true&include_archived=true`) & global System Configuration
- Auto-close by duration (`closing_at` and `close_after_days`) + 3-day HR warning + idempotent Celery sweep + `deadline_reached` audit log
- Auto-close by application cap (`max_applications`, counting submitted non-withdrawn applications) + 80% HR warning +
  DB-layer atomic slot reservation (`reserve_job_application_slot_atomic`) + `cap_reached` audit log
- Extend deadline, raise cap, and reopen (`CLOSED -> ACTIVE`, blocked if `ARCHIVED` or if past deadline / cap not updated)
- Applicant sanitization (shows `closing_at` + `closing_soon` only, NEVER exact counts or caps) + draft preservation when job closes
"""

from datetime import datetime, timedelta
from unittest.mock import AsyncMock, patch

import pytest
from sqlalchemy import select

from app.models import Admin, AuditLog, Candidate, HR, JobApplication, JobDescription
from app.models.notification import Notification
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


async def _make_hr(db_session, email: str = "hr.phase5@mariwasa.com") -> HR:
    hr = HR(
        fullname="HR Phase5",
        email=email,
        password=hash_password("TestPass123!"),
        role="HR",
        company_name="Mariwasa Siam Ceramics",
    )
    db_session.add(hr)
    await db_session.commit()
    await db_session.refresh(hr)
    return hr


async def _make_admin(db_session, email: str = "admin.phase5@mariwasa.com") -> Admin:
    adm = Admin(
        fullname="Admin Phase5",
        email=email,
        password=hash_password("TestPass123!"),
        role="ADMIN",
    )
    db_session.add(adm)
    await db_session.commit()
    await db_session.refresh(adm)
    return adm


async def _make_candidate(db_session, email: str, fullname: str = "Cand Phase5") -> Candidate:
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


def _sample_form(email: str, full_name: str = "Cand Phase5") -> dict:
    return {
        "personal_info": {
            "full_name": full_name,
            "contact_email": email,
            "phone": "09171112233",
            "location": "Batangas",
            "address": "Batangas",
            "summary": "Maintenance technician",
        },
        "education_entries": [
            {
                "level": "Bachelor's Degree",
                "degree_or_course": "BS Mechanical Engineering",
                "institution": "BSU",
                "start_year": "2018",
                "end_year": "2022",
            }
        ],
        "work_experience_entries": [
            {
                "job_title": "Maintenance Engineer",
                "company": "Ceramics Plant",
                "duration_months": 36,
                "responsibilities": ["Preventive maintenance"],
            }
        ],
        "skills": [{"name": "AutoCAD", "proficiency": "Advanced"}],
        "certifications_trainings": [],
        "languages": [{"language": "English", "proficiency": "Fluent"}],
        "availability": {"start_availability": "Immediate", "work_setup": "Onsite"},
        "documents": [{"type": "resume", "filename": "cv.pdf", "url": "/uploads/resumes/cv.pdf"}],
        "confirmed_details_correct": True,
    }


@pytest.mark.asyncio
async def test_hr_manages_jobs_and_admin_is_read_only_oversight(client, db_session):
    hr = await _make_hr(db_session)
    admin = await _make_admin(db_session)
    cand = await _make_candidate(db_session, "cand.perm.p5@example.com")

    payload = {
        "job_id": "P5-ROLE-01",
        "job_title": "Kiln Operations Supervisor",
        "department": "Manufacturing",
        "job_type": "Full-Time",
        "location": "Sto. Tomas, Batangas",
        "salary_range": "45k-60k",
        "description": "Supervise kiln operations.",
        "skills_requirements": "AutoCAD",
        "status": "DRAFT",
        "is_active": False,
        "close_after_days": 14,
        "max_applications": 10,
    }

    # Admin and Candidate cannot create jobs
    assert (await client.post("/jobs", json=payload, headers=_auth_headers(admin))).status_code == 403
    assert (await client.post("/jobs", json=payload, headers=_auth_headers(cand))).status_code == 403

    # HR creates DRAFT job -> publishes ACTIVE (computes closing_at from close_after_days=14)
    cr = await client.post("/jobs", json=payload, headers=_auth_headers(hr))
    assert cr.status_code == 201, cr.text
    assert cr.json()["status"] == "DRAFT"
    assert cr.json()["closing_at"] is None  # Computed when published!

    # Admin cannot publish/edit/close/archive/delete
    assert (await client.post("/jobs/P5-ROLE-01/publish", headers=_auth_headers(admin))).status_code == 403
    assert (await client.patch("/jobs/P5-ROLE-01", json={"salary_range": "50k-70k"}, headers=_auth_headers(admin))).status_code == 403
    assert (await client.delete("/jobs/P5-ROLE-01", headers=_auth_headers(admin))).status_code == 403

    # Admin CAN view Draft/Inactive jobs via oversight endpoint
    adm_list = await client.get("/jobs?include_inactive=true&include_archived=true", headers=_auth_headers(admin))
    assert adm_list.status_code == 200
    assert any(j["job_id"] == "P5-ROLE-01" and j["max_applications"] == 10 for j in adm_list.json())

    # HR publishes DRAFT -> ACTIVE, setting closing_at ~14 days out
    pub = await client.post("/jobs/P5-ROLE-01/publish", headers=_auth_headers(hr))
    assert pub.status_code == 200
    assert pub.json()["new_status"] == "ACTIVE"
    assert pub.json()["job"]["closing_at"] is not None

    # Public/Applicant GET /jobs shows closing_at, hides max_applications, applicant_count, scoring_weights
    pub_jobs = await client.get("/jobs", headers=_auth_headers(cand))
    assert pub_jobs.status_code == 200
    j_pub = next(j for j in pub_jobs.json() if j["job_id"] == "P5-ROLE-01")
    assert j_pub["closing_at"] is not None
    assert j_pub["max_applications"] is None
    assert j_pub["applicant_count"] is None
    assert j_pub["scoring_weights"] is None


@pytest.mark.asyncio
async def test_deadline_warning_idempotent_autoclose_extend_reopen_and_draft_preservation(client, db_session):
    hr = await _make_hr(db_session, "hr.deadline.p5@mariwasa.com")
    cand = await _make_candidate(db_session, "cand.draft.p5@example.com", "Draft Holder")

    soon_close = (datetime.utcnow() + timedelta(days=2)).isoformat()
    cr = await client.post(
        "/jobs",
        json={
            "job_id": "P5-DEADLINE-01",
            "job_title": "Quality Control Inspector",
            "department": "Quality Assurance",
            "job_type": "Full-Time",
            "location": "Sto. Tomas, Batangas",
            "salary_range": "25k-35k",
            "description": "Inspect ceramic tiles.",
            "skills_requirements": "AutoCAD",
            "experience_requirements": "None",
            "education_requirements": "None",
            "certifications_requirements": "None",
            "status": "ACTIVE",
            "is_active": True,
            "closing_at": soon_close,
        },
        headers=_auth_headers(hr),
    )
    assert cr.status_code == 201
    assert cr.json()["closing_soon"] is True

    # Candidate saves a draft profile and runs eligibility check BEFORE job closes
    form = _sample_form(cand.email, "Draft Holder")
    save_prof = await client.put("/applicant-profile/me", json=form, headers=_auth_headers(cand))
    assert save_prof.status_code == 200

    chk = await client.post(
        "/application-flow/jobs/P5-DEADLINE-01/eligibility-check",
        json={"form_snapshot": form, "followup_answers": []},
        headers=_auth_headers(cand),
    )
    assert chk.status_code == 200
    ev_data = chk.json()

    # 1. Sweep sends 3-day deadline warning ONCE (idempotent on second sweep)
    res1 = await job_description_service.process_job_auto_close_and_warnings(db_session)
    assert res1["warned_deadline"] == ["P5-DEADLINE-01"]
    res2 = await job_description_service.process_job_auto_close_and_warnings(db_session)
    assert res2["warned_deadline"] == []

    # 2. Move closing_at into the past -> sweep auto-closes with reason='deadline_reached' (idempotent)
    job_obj = await job_description_service.get_job(db_session, "P5-DEADLINE-01")
    job_obj.closing_at = datetime.utcnow() - timedelta(minutes=5)
    await db_session.commit()

    with patch("app.services.email_service.send_application_status_update_email", new_callable=AsyncMock):
        sweep_close1 = await job_description_service.process_job_auto_close_and_warnings(db_session)
        assert sweep_close1["closed_deadline"] == ["P5-DEADLINE-01"]
        sweep_close2 = await job_description_service.process_job_auto_close_and_warnings(db_session)
        assert sweep_close2["closed_deadline"] == []

    # Verify AuditLog records AUTO_CLOSE_JOB with reason=deadline_reached & HR notification sent
    logs = list(
        (await db_session.execute(select(AuditLog).where(AuditLog.action == "AUTO_CLOSE_JOB"))).scalars().all()
    )
    assert any("deadline_reached" in (lg.details or "") for lg in logs)
    notifs = list(
        (await db_session.execute(select(Notification).where(Notification.type == "job_auto_closed"))).scalars().all()
    )
    assert len(notifs) == 1

    # 3. Candidate attempts to submit after job closed -> clear message & draft profile is KEPT intact!
    sub = await client.post(
        "/applications/",
        json={
            "job_id": "P5-DEADLINE-01",
            "candidate_name": "Draft Holder",
            "candidate_email": cand.email,
            "phone": "09171112233",
            "resume_url": "/uploads/resumes/cv.pdf",
            "form_snapshot": form,
            "followup_answers": [],
            "eligibility_evaluation_id": ev_data["evaluation_id"],
            "eligibility_inputs_hash": ev_data["inputs_hash"],
        },
        headers=_auth_headers(cand),
    )
    assert sub.status_code == 400
    assert "closed" in sub.json()["detail"].lower()
    assert "kept" in sub.json()["detail"].lower()

    kept_prof = (await client.get("/applicant-profile/me", headers=_auth_headers(cand))).json()
    assert kept_prof["personal_info"]["full_name"] == "Draft Holder"
    assert len(kept_prof["documents"]) == 1

    # 4. Reopening WITHOUT extending past deadline fails; extending deadline + reopening succeeds!
    reopen_fail = await client.post("/jobs/P5-DEADLINE-01/reopen", headers=_auth_headers(hr))
    assert reopen_fail.status_code == 400
    assert "deadline" in reopen_fail.json()["detail"].lower()

    new_future = (datetime.utcnow() + timedelta(days=10)).isoformat()
    reopen_ok = await client.post(
        "/jobs/P5-DEADLINE-01/reopen",
        json={"closing_at": new_future},
        headers=_auth_headers(hr),
    )
    assert reopen_ok.status_code == 200
    assert reopen_ok.json()["new_status"] == "ACTIVE"


@pytest.mark.asyncio
async def test_application_cap_excludes_withdrawn_warns_at_80_percent_and_enforces_db_cap_lock(
    client, db_session
):
    hr = await _make_hr(db_session, "hr.cap.p5@mariwasa.com")
    cands = [
        await _make_candidate(db_session, f"capcand{i}@example.com", f"Cap Cand {i}")
        for i in range(7)
    ]

    # Cap = 5 applications, close_non_shortlisted_action='keep' so collected applications remain for HR screening
    cr = await client.post(
        "/jobs",
        json={
            "job_id": "P5-CAP-05",
            "job_title": "Glaze Line Operator",
            "department": "Manufacturing",
            "job_type": "Full-Time",
            "location": "Batangas",
            "salary_range": "20k-25k",
            "description": "Operate glaze line.",
            "skills_requirements": "AutoCAD",
            "experience_requirements": "None",
            "education_requirements": "None",
            "certifications_requirements": "None",
            "status": "ACTIVE",
            "is_active": True,
            "max_applications": 5,
            "close_non_shortlisted_action": "keep",
        },
        headers=_auth_headers(hr),
    )
    assert cr.status_code == 201

    async def _apply_as(cand_obj: Candidate):
        f = _sample_form(cand_obj.email, cand_obj.fullname)
        chk = await client.post(
            "/application-flow/jobs/P5-CAP-05/eligibility-check",
            json={"form_snapshot": f, "followup_answers": []},
            headers=_auth_headers(cand_obj),
        )
        assert chk.status_code == 200, chk.text
        ev = chk.json()
        return await client.post(
            "/applications/",
            json={
                "job_id": "P5-CAP-05",
                "candidate_name": cand_obj.fullname,
                "candidate_email": cand_obj.email,
                "phone": "09171112233",
                "resume_url": "/uploads/resumes/cv.pdf",
                "form_snapshot": f,
                "followup_answers": [],
                "eligibility_evaluation_id": ev["evaluation_id"],
                "eligibility_inputs_hash": ev["inputs_hash"],
            },
            headers=_auth_headers(cand_obj),
        )

    # Submit 4 applications -> reaches 4/5 (80%) -> triggers 80% HR warning, stays ACTIVE!
    first_app_id = None
    for i in range(4):
        r = await _apply_as(cands[i])
        assert r.status_code == 201, r.text
        if i == 0:
            first_app_id = r.json()["id"]

    warn_notifs = list(
        (await db_session.execute(select(Notification).where(Notification.type == "job_cap_warning"))).scalars().all()
    )
    assert len(warn_notifs) == 1

    # Candidate #0 withdraws -> non-withdrawn count drops from 4 to 3!
    wd = await client.post(
        f"/applications/{first_app_id}/withdraw",
        json={"reason": "Accepted another offer"},
        headers=_auth_headers(cands[0]),
    )
    assert wd.status_code == 200

    # Candidate #4 submits -> count becomes 4/5 (still open because withdrawn didn't count!)
    r4 = await _apply_as(cands[4])
    assert r4.status_code == 201
    job_after_4 = (await client.get("/jobs/P5-CAP-05", headers=_auth_headers(hr))).json()
    assert job_after_4["status"] == "ACTIVE"
    assert job_after_4["submitted_applications_count"] == 4

    # Pre-check candidate #6 BEFORE 5th slot fills so they hold a valid evaluation racing at submit
    f6 = _sample_form(cands[6].email, cands[6].fullname)
    chk6 = (
        await client.post(
            "/application-flow/jobs/P5-CAP-05/eligibility-check",
            json={"form_snapshot": f6, "followup_answers": []},
            headers=_auth_headers(cands[6]),
        )
    ).json()

    # Candidate #5 submits -> hits 5/5 cap -> job auto-closes immediately with reason='cap_reached'!
    r5 = await _apply_as(cands[5])
    assert r5.status_code == 201

    job_after_5 = (await client.get("/jobs/P5-CAP-05", headers=_auth_headers(hr))).json()
    assert job_after_5["status"] == "CLOSED"
    assert job_after_5["closed_reason"] == "cap_reached"
    assert job_after_5["submitted_applications_count"] == 5

    # Candidate #6 racing to submit is rejected by the DB-layer slot lock (cannot exceed cap=5!)
    r6 = await client.post(
        "/applications/",
        json={
            "job_id": "P5-CAP-05",
            "candidate_name": cands[6].fullname,
            "candidate_email": cands[6].email,
            "phone": "09171112233",
            "resume_url": "/uploads/resumes/cv.pdf",
            "form_snapshot": f6,
            "followup_answers": [],
            "eligibility_evaluation_id": chk6["evaluation_id"],
            "eligibility_inputs_hash": chk6["inputs_hash"],
        },
        headers=_auth_headers(cands[6]),
    )
    assert r6.status_code == 400
    assert "closed" in r6.json()["detail"].lower()

    # Verify non-shortlisted applications were KEPT in Submitted (HR chose 'keep')
    apps_for_job = list(
        (await db_session.execute(select(JobApplication).where(JobApplication.job_id == job_after_5["id"]))).scalars().all()
    )
    non_withdrawn = [a for a in apps_for_job if "WITHDRAWN" not in (a.status or "").upper()]
    assert len(non_withdrawn) == 5
    assert all((a.status or "").upper() != "NOT SELECTED" for a in non_withdrawn)

    # HR raises cap to 8 and reopens -> succeeds; then archives -> cannot reopen archived!
    reopen_fail = await client.post("/jobs/P5-CAP-05/reopen", headers=_auth_headers(hr))
    assert reopen_fail.status_code == 400
    reopen_ok = await client.post("/jobs/P5-CAP-05/reopen", json={"max_applications": 8}, headers=_auth_headers(hr))
    assert reopen_ok.status_code == 200
    assert reopen_ok.json()["new_status"] == "ACTIVE"

    arch = await client.post("/jobs/P5-CAP-05/archive", headers=_auth_headers(hr))
    assert arch.status_code == 200
    assert (await client.post("/jobs/P5-CAP-05/reopen", headers=_auth_headers(hr))).status_code == 400


@pytest.mark.asyncio
async def test_edit_active_job_preserves_utc_closing_at_and_stays_visible_on_careers(client, db_session):
    """
    Regression test: editing an ACTIVE job must:
    1. Serialize `closing_at` with explicit UTC 'Z' suffix so UTC+8 browsers never drift backwards on save.
    2. Keep the job ACTIVE and visible on public/candidate GET /jobs even if `is_active: false` is sent in PUT.
    3. Reject saving a past `closing_at` on an ACTIVE job with 400 instead of silently auto-closing it.
    """
    hr = await _make_hr(db_session, "hr.edit.utc@mariwasa.com")
    cand = await _make_candidate(db_session, "cand.edit.utc@example.com", "Cand Edit UTC")

    future_close = (datetime.utcnow() + timedelta(hours=3)).replace(microsecond=0)
    cr = await client.post(
        "/jobs",
        json={
            "job_id": "P5-EDIT-UTC-01",
            "job_title": "Customer Service Representative",
            "department": "Customer Support",
            "job_type": "Full-Time",
            "location": "Sto. Tomas, Batangas",
            "salary_range": "25,000 - 30,000",
            "description": "Assist customers.",
            "skills_requirements": "Communication",
            "education_requirements": "Bachelor's Degree",
            "experience_requirements": "1 year",
            "certifications_requirements": "None",
            "status": "ACTIVE",
            "is_active": True,
            "closing_at": future_close.isoformat() + "Z",
        },
        headers=_auth_headers(hr),
    )
    assert cr.status_code == 201, cr.text
    created = cr.json()
    assert created["closing_at"].endswith("Z"), f"Expected UTC Z suffix, got {created['closing_at']}"

    # HR edits the job (round-tripping closing_at and even sending stale is_active=False)
    upd = await client.put(
        "/jobs/P5-EDIT-UTC-01",
        json={
            "description": "Assist customers via phone and email.",
            "closing_at": created["closing_at"],
            "is_active": False,
        },
        headers=_auth_headers(hr),
    )
    assert upd.status_code == 200, upd.text
    updated = upd.json()
    assert updated["status"] == "ACTIVE"
    assert updated["is_active"] is True
    assert updated["closing_at"] == created["closing_at"]

    # Job remains visible on public & candidate careers pages (GET /jobs)
    pub_list = await client.get("/jobs")
    assert pub_list.status_code == 200
    assert any(j["job_id"] == "P5-EDIT-UTC-01" and j["closing_at"].endswith("Z") for j in pub_list.json())

    cand_list = await client.get("/jobs", headers=_auth_headers(cand))
    assert cand_list.status_code == 200
    assert any(j["job_id"] == "P5-EDIT-UTC-01" for j in cand_list.json())

    # Attempting to save a past closing_at on an ACTIVE job returns 400 and does NOT silently hide it
    past_close = (datetime.utcnow() - timedelta(hours=1)).replace(microsecond=0).isoformat() + "Z"
    bad_upd = await client.put(
        "/jobs/P5-EDIT-UTC-01",
        json={"closing_at": past_close},
        headers=_auth_headers(hr),
    )
    assert bad_upd.status_code == 400
    assert "future" in bad_upd.json()["detail"].lower()

    # Still ACTIVE and visible after rejected edit
    still_there = await client.get("/jobs")
    assert any(j["job_id"] == "P5-EDIT-UTC-01" for j in still_there.json())
