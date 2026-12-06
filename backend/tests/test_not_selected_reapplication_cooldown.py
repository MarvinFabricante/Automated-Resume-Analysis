"""
Automated tests for the 3-month (90-day) reapplication cooldown after a 'Not Selected' decision.
Covers:
1. Default System Configuration `reapplication_cooldown_days` = 90 (3 months).
2. Blocked reapplication on `POST /application-flow/jobs/{job_id}/start`, `/followups`, `/eligibility-check`,
   and direct `POST /applications` with a clear "within 3 months" message and eligible reapply date.
3. Guest attach & send (`POST /guest/attach` + `POST /guest/drafts/{id}/send`) cannot bypass cooldown.
4. Candidate CAN still apply to a different job immediately (per-job cooldown only).
5. Withdrawn applications are NOT blocked by the Not Selected 3-month cooldown.
6. After 3 months (91+ days) have elapsed, the candidate CAN reapply to the same job.
7. `GET /jobs`, `GET /applications/my`, `GET /applications/check-duplicate`, and General Recommendations
   all accurately reflect the 3-month cooldown status.
"""

from __future__ import annotations

from datetime import datetime, timedelta
from unittest.mock import AsyncMock, patch

import pytest

from app.models.candidate import Candidate
from app.models.eligibility_evaluation import EligibilityEvaluation
from app.models.job_application import JobApplication
from app.models.job_description import JobDescription
from app.models.user import User
from app.services import eligibility_flow_service, guest_session_service
from app.services.retention_service import compute_email_hash
from app.utils.auth import create_access_token, hash_password


async def _seed_job(
    db_session,
    *,
    job_id: str,
    title: str,
    skills: str = "Customer Support, Communication, CRM",
) -> JobDescription:
    job = JobDescription(
        job_id=job_id,
        job_title=title,
        department="Operations",
        job_type="FULL_TIME",
        location="Sto. Tomas, Batangas",
        salary_range="PHP 25,000 - 35,000",
        description=f"Role responsibilities for {title}.",
        skills_requirements=skills,
        experience_requirements="1 year",
        education_requirements="Bachelor's Degree",
        certifications_requirements=None,
        status="ACTIVE",
        is_active=True,
        eligibility_threshold=50.0,
    )
    db_session.add(job)
    await db_session.commit()
    await db_session.refresh(job)
    return job


async def _seed_candidate(db_session, email: str, fullname: str) -> Candidate:
    u = Candidate(
        fullname=fullname,
        email=email,
        password=hash_password("StrongPass123!"),
        role="CANDIDATE",
    )
    db_session.add(u)
    await db_session.commit()
    await db_session.refresh(u)
    return u


def _auth_headers(user: User) -> dict:
    tok = create_access_token(
        {
            "sub": user.email,
            "id": user.id,
            "role": user.role,
            "tv": getattr(user, "token_version", 0) or 0,
        }
    )
    return {"Authorization": f"Bearer {tok}"}


def _sample_form(user: User) -> dict:
    return {
        "personal_info": {
            "full_name": user.fullname,
            "contact_email": user.email,
            "phone": "09171234567",
            "location": "Batangas",
        },
        "education_entries": [
            {
                "level": "Bachelor's Degree",
                "degree_or_course": "BS Business Administration",
                "institution": "Batangas State University",
            }
        ],
        "work_experience_entries": [
            {
                "job_title": "Customer Service Representative",
                "company": "Acme Corp",
                "duration_months": 24,
            }
        ],
        "skills": [
            {"name": "Customer Support"},
            {"name": "Communication"},
            {"name": "CRM"},
        ],
        "certifications_trainings": [],
        "languages": [],
        "availability": {},
        "documents": [],
    }


@pytest.mark.asyncio
async def test_default_reapplication_cooldown_is_90_days(db_session):
    from app.services.system_config_service import system_config_service

    days = await system_config_service.get_reapplication_cooldown_days(db_session)
    assert days == 90


@pytest.mark.asyncio
async def test_not_selected_applicant_blocked_for_3_months_across_all_endpoints(client, db_session):
    cand = await _seed_candidate(db_session, "notselected.cand@example.com", "Juan Dela Cruz")
    other_cand = await _seed_candidate(db_session, "other.cand@example.com", "Maria Clara")
    job1 = await _seed_job(db_session, job_id="JOB-CD-1", title="Customer Service Representative")
    job2 = await _seed_job(db_session, job_id="JOB-CD-2", title="Warehouse Supervisor")

    decided_at = datetime.utcnow() - timedelta(days=5)
    prior_app = JobApplication(
        job_id=job1.id,
        user_id=cand.id,
        candidate_name=cand.fullname,
        candidate_email=cand.email,
        email_hash=compute_email_hash(cand.email),
        status="NOT SELECTED",
        resolved_at=decided_at,
        created_at=decided_at - timedelta(days=2),
        updated_at=decided_at,
    )
    db_session.add(prior_app)
    await db_session.commit()
    await db_session.refresh(prior_app)

    headers = _auth_headers(cand)
    other_headers = _auth_headers(other_cand)

    # 1. Start specific job flow -> 409 with structured REAPPLICATION_COOLDOWN & clear 3-month message
    start_res = await client.post(f"/application-flow/jobs/{job1.job_id}/start", headers=headers)
    assert start_res.status_code == 409
    detail = start_res.json()["detail"]
    assert isinstance(detail, dict)
    assert detail["code"] == "REAPPLICATION_COOLDOWN"
    assert detail["blocked"] is True
    assert detail["cooldown_days"] == 90
    assert detail["cooldown_months"] == 3
    assert detail["remaining_days"] >= 84
    assert "within 3 months" in detail["message"].lower()
    assert "Customer Service Representative" in detail["message"]

    # 2. Followups & eligibility-check cannot bypass cooldown either
    form_snap = _sample_form(cand)
    fq_res = await client.post(
        f"/application-flow/jobs/{job1.job_id}/followups",
        json={"form_snapshot": form_snap, "existing_answers": []},
        headers=headers,
    )
    assert fq_res.status_code == 409
    assert "within 3 months" in fq_res.json()["detail"].lower()

    ec_res = await client.post(
        f"/application-flow/jobs/{job1.job_id}/eligibility-check",
        json={"form_snapshot": form_snap, "followup_answers": [], "followup_questions": []},
        headers=headers,
    )
    assert ec_res.status_code == 409
    assert "within 3 months" in ec_res.json()["detail"].lower()

    # 3. Direct POST /applications cannot bypass cooldown even with a pre-created EligibilityEvaluation
    thr = await eligibility_flow_service.get_effective_job_threshold(db_session, job1)
    ihash = eligibility_flow_service.compute_inputs_hash(form_snap, [], job1, thr)
    ev = EligibilityEvaluation(
        user_id=cand.id,
        job_id=job1.id,
        inputs_hash=ihash,
        attempt_number=1,
        per_criterion_results={},
        internal_score=90.0,
        threshold_used=thr,
        passed=True,
        status="PASSED",
        form_snapshot=eligibility_flow_service.canonicalize_form_snapshot(form_snap),
        followup_questions=[],
        followup_answers=[],
        candidate_name=cand.fullname,
        candidate_email=cand.email,
    )
    db_session.add(ev)
    await db_session.commit()
    await db_session.refresh(ev)

    post_res = await client.post(
        "/applications",
        json={
            "job_id": job1.job_id,
            "candidate_name": cand.fullname,
            "candidate_email": cand.email,
            "form_snapshot": form_snap,
            "followup_answers": [],
            "eligibility_evaluation_id": ev.id,
            "eligibility_inputs_hash": ihash,
        },
        headers=headers,
    )
    assert post_res.status_code == 409
    assert "within 3 months" in post_res.json()["detail"].lower()

    # 4. GET /applications/check-duplicate reports reapplication_blocked=True, is_duplicate=False
    dup_res = await client.get(
        f"/applications/check-duplicate?job_id={job1.id}",
        headers=headers,
    )
    assert dup_res.status_code == 200
    dup_json = dup_res.json()
    assert dup_json["is_duplicate"] is False
    assert dup_json["reapplication_blocked"] is True
    assert dup_json["reapplication_cooldown"]["code"] == "REAPPLICATION_COOLDOWN"
    assert "within 3 months" in dup_json["message"].lower()

    # 5. GET /jobs attaches reapplication_cooldown ONLY for the affected candidate on job1
    jobs_res = await client.get("/jobs", headers=headers)
    assert jobs_res.status_code == 200
    jobs_by_id = {j["job_id"]: j for j in jobs_res.json()}
    assert jobs_by_id[job1.job_id]["reapplication_cooldown"]["blocked"] is True
    assert "within 3 months" in jobs_by_id[job1.job_id]["reapplication_cooldown"]["message"].lower()
    assert jobs_by_id[job2.job_id].get("reapplication_cooldown") is None

    # Another candidate sees NO cooldown on job1
    other_jobs_res = await client.get("/jobs", headers=other_headers)
    assert other_jobs_res.status_code == 200
    other_by_id = {j["job_id"]: j for j in other_jobs_res.json()}
    assert other_by_id[job1.job_id].get("reapplication_cooldown") is None

    # 6. GET /applications/my attaches reapplication_cooldown to the Not Selected application
    my_apps_res = await client.get("/applications/my", headers=headers)
    assert my_apps_res.status_code == 200
    assert len(my_apps_res.json()) == 1
    assert my_apps_res.json()[0]["reapplication_cooldown"]["blocked"] is True
    assert "within 3 months" in my_apps_res.json()[0]["reapplication_cooldown"]["message"].lower()

    # 7. Candidate CAN still apply to a DIFFERENT job (job2) immediately!
    start_job2 = await client.post(f"/application-flow/jobs/{job2.job_id}/start", headers=headers)
    assert start_job2.status_code == 200
    assert start_job2.json()["job"]["job_id"] == job2.job_id


@pytest.mark.asyncio
async def test_guest_attach_and_send_cannot_bypass_3_month_cooldown(client, db_session):
    cand = await _seed_candidate(db_session, "guest.cooldown@example.com", "Pedro Penduko")
    job = await _seed_job(db_session, job_id="JOB-CD-GUEST", title="Quality Assurance Inspector")

    decided_at = datetime.utcnow() - timedelta(days=10)
    db_session.add(
        JobApplication(
            job_id=job.id,
            user_id=cand.id,
            candidate_name=cand.fullname,
            candidate_email=cand.email,
            email_hash=compute_email_hash(cand.email),
            status="NOT SELECTED",
            resolved_at=decided_at,
            created_at=decided_at - timedelta(days=1),
            updated_at=decided_at,
        )
    )
    await db_session.commit()

    # Simulate a guest session targeting the same job
    sid, _ = await guest_session_service.create_guest_session(ttl_hours=24)
    session = await guest_session_service.get_guest_session(sid)
    session["selected_job_id"] = job.job_id
    session["form_snapshot"] = _sample_form(cand)
    await guest_session_service.save_guest_session(sid, session, ttl_hours=24)

    # Attach to the Not Selected account -> draft returns reapplication_cooldown, already_applied=False
    attached = await guest_session_service.attach_guest_session_to_account(
        db_session,
        sid,
        user_id=cand.id,
        account_email=cand.email,
    )
    assert attached["already_applied"] is False
    assert attached["reapplication_cooldown"] is not None
    assert attached["reapplication_cooldown"]["code"] == "REAPPLICATION_COOLDOWN"
    assert "within 3 months" in attached["reapplication_cooldown"]["message"].lower()

    # Attempting POST /guest/drafts/{id}/send returns 409 REAPPLICATION_COOLDOWN and keeps draft
    send_res = await client.post(
        f"/guest/drafts/{attached['id']}/send",
        headers=_auth_headers(cand),
    )
    assert send_res.status_code == 409
    detail = send_res.json()["detail"]
    assert detail["code"] == "REAPPLICATION_COOLDOWN"
    assert detail["draft_kept"] is True
    assert "within 3 months" in detail["message"].lower()


@pytest.mark.asyncio
async def test_withdrawn_can_reapply_immediately_and_not_selected_can_reapply_after_3_months(client, db_session):
    cand = await _seed_candidate(db_session, "reapply.ok@example.com", "Ana Santos")
    job_withdrawn = await _seed_job(db_session, job_id="JOB-CD-WD", title="Sales Associate")
    job_expired_ns = await _seed_job(db_session, job_id="JOB-CD-OLD", title="Production Technician")

    # 1. Withdrawn yesterday -> allowed to reapply right away
    wd_time = datetime.utcnow() - timedelta(days=1)
    db_session.add(
        JobApplication(
            job_id=job_withdrawn.id,
            user_id=cand.id,
            candidate_name=cand.fullname,
            candidate_email=cand.email,
            email_hash=compute_email_hash(cand.email),
            status="WITHDRAWN BY APPLICANT",
            resolved_at=wd_time,
            created_at=wd_time - timedelta(days=1),
            updated_at=wd_time,
        )
    )

    # 2. Not Selected 95 days ago (> 90 days / 3 months) -> allowed to reapply!
    old_ns_time = datetime.utcnow() - timedelta(days=95)
    db_session.add(
        JobApplication(
            job_id=job_expired_ns.id,
            user_id=cand.id,
            candidate_name=cand.fullname,
            candidate_email=cand.email,
            email_hash=compute_email_hash(cand.email),
            status="NOT SELECTED",
            resolved_at=old_ns_time,
            created_at=old_ns_time - timedelta(days=3),
            updated_at=old_ns_time,
        )
    )
    await db_session.commit()

    headers = _auth_headers(cand)

    # Withdrawn job can start immediately
    res_wd = await client.post(f"/application-flow/jobs/{job_withdrawn.job_id}/start", headers=headers)
    assert res_wd.status_code == 200

    # Expired (>3 months) Not Selected job can start, check eligibility, and submit a brand-new application!
    res_old = await client.post(f"/application-flow/jobs/{job_expired_ns.job_id}/start", headers=headers)
    assert res_old.status_code == 200

    form_snap = _sample_form(cand)
    ec_res = await client.post(
        f"/application-flow/jobs/{job_expired_ns.job_id}/eligibility-check",
        json={"form_snapshot": form_snap, "followup_answers": [], "followup_questions": []},
        headers=headers,
    )
    assert ec_res.status_code == 200
    ec = ec_res.json()
    if not ec["passed"]:
        ack = await client.post(
            f"/application-flow/evaluations/{ec['evaluation_id']}/acknowledge",
            json={"inputs_hash": ec["inputs_hash"]},
            headers=headers,
        )
        assert ack.status_code == 200

    with patch("app.tasks.analyze_application_task.delay"):
        submit_res = await client.post(
            "/applications",
            json={
                "job_id": job_expired_ns.job_id,
                "candidate_name": cand.fullname,
                "candidate_email": cand.email,
                "form_snapshot": form_snap,
                "followup_answers": [],
                "eligibility_evaluation_id": ec["evaluation_id"],
                "eligibility_inputs_hash": ec["inputs_hash"],
            },
            headers=headers,
        )
    assert submit_res.status_code == 201
    assert submit_res.json()["job_id"] == job_expired_ns.id


@pytest.mark.asyncio
async def test_general_recommendations_skip_jobs_in_3_month_cooldown_and_include_after_expiry(client, db_session):
    cand = await _seed_candidate(db_session, "general.cd@example.com", "Liza Soberano")
    job_blocked = await _seed_job(
        db_session,
        job_id="JOB-GEN-BLK",
        title="Customer Support Specialist",
        skills="Customer Support, Communication, CRM",
    )
    job_expired = await _seed_job(
        db_session,
        job_id="JOB-GEN-OK",
        title="Client Support Coordinator",
        skills="Customer Support, Communication, CRM",
    )

    recent_ns = datetime.utcnow() - timedelta(days=15)
    old_ns = datetime.utcnow() - timedelta(days=100)
    db_session.add_all(
        [
            JobApplication(
                job_id=job_blocked.id,
                user_id=cand.id,
                candidate_name=cand.fullname,
                candidate_email=cand.email,
                email_hash=compute_email_hash(cand.email),
                status="NOT SELECTED",
                resolved_at=recent_ns,
                created_at=recent_ns - timedelta(days=2),
                updated_at=recent_ns,
            ),
            JobApplication(
                job_id=job_expired.id,
                user_id=cand.id,
                candidate_name=cand.fullname,
                candidate_email=cand.email,
                email_hash=compute_email_hash(cand.email),
                status="NOT SELECTED",
                resolved_at=old_ns,
                created_at=old_ns - timedelta(days=2),
                updated_at=old_ns,
            ),
        ]
    )
    await db_session.commit()

    with patch("app.services.gemini_service.generate_job_recommendations_reasons", return_value=None):
        rec_res = await client.post(
            "/application-flow/general/recommendations",
            json={"form_snapshot": _sample_form(cand)},
            headers=_auth_headers(cand),
        )
    assert rec_res.status_code == 200
    rec_job_ids = [r["job"]["job_id"] for r in rec_res.json()["recommendations"]]
    assert job_blocked.job_id not in rec_job_ids
    assert job_expired.job_id in rec_job_ids
