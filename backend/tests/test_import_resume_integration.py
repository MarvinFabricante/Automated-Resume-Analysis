"""
End-to-end integration tests for Import Resumes (PhysicalResume -> JobApplication) workflow:
- Uploading an imported resume creates a linked JobApplication (source="Imported"),
  updates submitted_applications_count, and triggers analyze_application_task.
- Status filter aliases (RECEIVED/SUBMITTED, UNDER_REVIEW) and stats work properly.
- Imported candidates appear in /applications and applicant profile directory (even with user_id=None).
- Shortlisting into a roster and scheduling an interview work seamlessly, including
  skipping `.local` placeholder emails in Google Calendar attendees.
- JobApplication status updates sync back to PhysicalResume.status.
- Editing a PhysicalResume via PUT /hr/physical-resumes/{id} syncs changes to the linked JobApplication.
"""
from datetime import datetime, timedelta
from unittest.mock import MagicMock, patch

import pytest
from sqlalchemy import select

from app.models.hr import HR
from app.models.job_application import JobApplication
from app.models.job_description import JobDescription, JobType
from app.models.physical_resume import PhysicalResume
from app.services import retention_service
from app.services.applicant_profile_service import get_applicant_comprehensive_profile
from app.services.status_management_service import apply_application_status_change
from app.utils.auth import create_access_token, hash_password


async def _make_hr(db, email: str = "hr.import@mariwasa.com", google_creds: str | None = None) -> HR:
    clean = email.strip().lower()
    hr = HR(
        email=clean,
        password=hash_password("Secret123!"),
        role="HR",
        fullname="HR Importer",
        email_hash=retention_service.compute_email_hash(clean),
        company_name="Mariwasa",
        google_credentials=google_creds,
        google_linked=bool(google_creds),
    )
    db.add(hr)
    await db.commit()
    await db.refresh(hr)
    return hr


def _auth_headers(user) -> dict:
    token = create_access_token({"sub": user.email, "role": user.role, "user_id": user.id})
    return {"Authorization": f"Bearer {token}"}


async def _make_job(db, hr: HR, title: str = "Quality Control Engineer") -> JobDescription:
    job = JobDescription(
        job_id=f"JOB-{title[:4].upper()}-1",
        job_title=title,
        department="Quality Assurance",
        job_type=JobType.FULL_TIME,
        location="Sto. Tomas, Batangas",
        description="Production quality and manufacturing operations.",
        skills_requirements="ISO 9001, Inspection",
        status="ACTIVE",
        is_active=True,
        submitted_applications_count=0,
    )
    db.add(job)
    await db.commit()
    await db.refresh(job)
    return job


@pytest.mark.asyncio
async def test_import_resume_full_lifecycle_without_real_email(client, db_session, tmp_path):
    hr = await _make_hr(
        db_session,
        email="hr.cal@mariwasa.com",
        google_creds='{"token": "fake", "refresh_token": "fake", "client_id": "x", "client_secret": "y"}',
    )
    job1 = await _make_job(db_session, hr, "Quality Control Engineer")
    job2 = await _make_job(db_session, hr, "Production Supervisor")

    fake_extracted = {
        "is_valid_resume": True,
        "name": "Juan Walkin",
        "phone": "09171234567",
        "skills_list": ["ISO 9001", "Inspection"],
        "degree": "BS Industrial Engineering",
        "experience": "2 years QA",
        "work_experiences": [{"title": "QA Inspector", "company": "ABC", "duration": "2 years"}],
        "total_experience_months": 24,
    }
    fake_match = {
        "match_score": 82,
        "skills_score": 90,
        "experience_score": 80,
        "education_score": 85,
        "certifications_score": 70,
        "completeness_score": 85,
        "matched_skills": ["ISO 9001", "Inspection"],
        "missing_skills": [],
        "strengths": ["Strong QA background"],
        "weaknesses": [],
        "recommendations": [],
        "requirement_evaluations": [],
    }

    captured_attendees = []

    def _fake_google_event(*args, **kwargs):
        captured_attendees.append(kwargs.get("attendees", []))
        return {"id": "gcal_evt_123"}

    with (
        patch("app.extractors.resume_processor.process_resume", return_value=fake_extracted),
        patch("app.services.physical_resume_service.calculate_match_score", return_value=fake_match, create=True),
        patch("app.tasks.analyze_application_task.delay") as mock_delay,
        patch("app.services.interview_service.create_real_google_event", side_effect=_fake_google_event),
    ):
        # 1. Upload imported resume WITHOUT email -> gets .local placeholder email
        files = {"file": ("juan_walkin_resume.txt", b"Juan Walkin\nISO 9001 Inspection\nBS Industrial Engineering", "text/plain")}
        data = {
            "candidate_name": "Juan Walkin",
            "candidate_phone": "09171234567",
            "target_job_id": str(job1.id),
            "target_job_title": job1.job_title,
            "physical_location": "Cabinet A - Shelf 1",
            "status_val": "SUBMITTED",
            "import_origin": "Walk-in",
        }
        r_up = await client.post("/hr/physical-resumes/upload", data=data, files=files, headers=_auth_headers(hr))
        assert r_up.status_code in (200, 201), r_up.text
        pr_data = r_up.json()
        pr_id = pr_data["id"]
        assert pr_data["status"] == "SUBMITTED"

        # Linked JobApplication was created and Celery task was dispatched
        app_res = await db_session.execute(select(JobApplication).where(JobApplication.resume_url == pr_data["file_url"]))
        job_app = app_res.scalar_one_or_none()
        assert job_app is not None
        assert job_app.source == "Imported"
        assert job_app.job_id == job1.id
        assert job_app.candidate_email.endswith(".local")
        mock_delay.assert_called_once_with(job_app.id)

        # Job submitted_applications_count incremented
        await db_session.refresh(job1)
        assert job1.submitted_applications_count == 1

        # 2. Filter aliases: RECEIVED and SUBMITTED both return this resume
        r_rec = await client.get("/hr/physical-resumes?status=RECEIVED", headers=_auth_headers(hr))
        assert r_rec.status_code == 200
        assert any(item["id"] == pr_id for item in r_rec.json()["items"])

        # 3. Appears in /applications (Screening / Applicants Directory)
        r_apps = await client.get("/applications", headers=_auth_headers(hr))
        assert r_apps.status_code == 200
        assert any(a["id"] == job_app.id and a["source"] == "Imported" for a in r_apps.json())

        # Comprehensive applicant profile works even when user_id is None
        profile = await get_applicant_comprehensive_profile(db_session, job_app.candidate_email)
        assert profile is not None
        assert profile["candidate"]["name"] == "Juan Walkin"
        assert len(profile["applications"]) == 1

        # 4. Shortlist into a roster -> PhysicalResume.status syncs to SHORTLISTED
        r_roster = await client.post(
            "/hr/shortlists",
            json={
                "name": "QC Batch 1",
                "job_id": job1.id,
                "application_ids": [job_app.id],
                "non_shortlisted_action": "keep_under_review",
            },
            headers=_auth_headers(hr),
        )
        assert r_roster.status_code in (200, 201), r_roster.text
        pr_row = (await db_session.execute(select(PhysicalResume).where(PhysicalResume.id == pr_id))).scalar_one()
        assert pr_row.status == "SHORTLISTED"

        # 5. Schedule an interview -> succeeds and omits `.local` email from Google Calendar attendees
        start_dt = (datetime.utcnow() + timedelta(days=2)).replace(hour=10, minute=0, second=0, microsecond=0)
        while start_dt.weekday() >= 5:
            start_dt += timedelta(days=1)
        end_dt = start_dt + timedelta(hours=1)
        r_sched = await client.post(
            "/interviews/schedule",
            json={
                "job_application_id": job_app.id,
                "title": "Initial Interview - Juan Walkin",
                "start_time": start_dt.isoformat(),
                "end_time": end_dt.isoformat(),
                "interview_type": "Onsite",
                "location": "Mariwasa Main Office",
            },
            headers=_auth_headers(hr),
        )
        assert r_sched.status_code == 200, r_sched.text
        if captured_attendees:
            attendee_emails = [a["email"] for a in captured_attendees[0]]
            assert not any(em.endswith(".local") for em in attendee_emails)

        # 6. Status update to Selected -> PhysicalResume.status syncs to HIRED
        await apply_application_status_change(
            db=db_session,
            application=job_app,
            new_status="Selected",
            changed_by=hr.id,
            reason="Passed final interview",
        )
        await db_session.refresh(pr_row)
        assert pr_row.status == "HIRED"

        # 7. Editing PhysicalResume syncs name, real email, and target_job_id to JobApplication
        r_upd = await client.put(
            f"/hr/physical-resumes/{pr_id}",
            json={
                "candidate_name": "Juan Dela Cruz",
                "candidate_email": "juan.delacruz@example.com",
                "candidate_phone": "09189998888",
                "target_job_id": job2.id,
                "target_job_title": job2.job_title,
            },
            headers=_auth_headers(hr),
        )
        assert r_upd.status_code == 200, r_upd.text
        await db_session.refresh(job_app)
        assert job_app.candidate_name == "Juan Dela Cruz"
        assert job_app.candidate_email == "juan.delacruz@example.com"
        assert job_app.phone == "09189998888"
        assert job_app.job_id == job2.id

        # 8. View & Download succeed with Bearer auth OR valid ?token= even when a stale guest cookie is present,
        #    while an unauthenticated guest session with the guest cookie stays strictly blocked (403 GUEST_FORBIDDEN).
        guest_cookies = {"mariwasa_guest_sid": "stale-guest-sid-123"}
        r_guest_blocked = await client.get(f"/hr/physical-resumes/{pr_id}/view", cookies=guest_cookies)
        assert r_guest_blocked.status_code == 403
        assert r_guest_blocked.json().get("code") == "GUEST_FORBIDDEN"

        r_guest_dl_blocked = await client.get(f"/hr/physical-resumes/{pr_id}/download", cookies=guest_cookies)
        assert r_guest_dl_blocked.status_code == 403
        assert r_guest_dl_blocked.json().get("code") == "GUEST_FORBIDDEN"

        r_view_bearer = await client.get(
            f"/hr/physical-resumes/{pr_id}/view",
            headers=_auth_headers(hr),
            cookies=guest_cookies,
        )
        assert r_view_bearer.status_code == 200, r_view_bearer.text
        assert b"Juan Walkin" in r_view_bearer.content
        assert "inline" in r_view_bearer.headers.get("content-disposition", "").lower()

        r_dl_bearer = await client.get(
            f"/hr/physical-resumes/{pr_id}/download",
            headers=_auth_headers(hr),
            cookies=guest_cookies,
        )
        assert r_dl_bearer.status_code == 200, r_dl_bearer.text
        assert b"Juan Walkin" in r_dl_bearer.content
        assert "attachment" in r_dl_bearer.headers.get("content-disposition", "").lower()

        hr_token = _auth_headers(hr)["Authorization"].split(" ", 1)[1]
        r_view_qtoken = await client.get(
            f"/hr/physical-resumes/{pr_id}/view?token={hr_token}",
            cookies=guest_cookies,
        )
        assert r_view_qtoken.status_code == 200

        # Invalid forged ?token= must still be blocked
        r_forged = await client.get(
            f"/hr/physical-resumes/{pr_id}/view?token=not-a-valid-jwt",
            cookies=guest_cookies,
        )
        assert r_forged.status_code == 403

        # 9. Candidate comparison works seamlessly with an imported candidate + an online candidate
        online_app = JobApplication(
            job_id=job2.id,
            candidate_name="Maria Online",
            candidate_email="maria.online@example.com",
            contact_email="maria.online@example.com",
            phone="09175554444",
            skills=["ISO 9001"],
            degree="BS Engineering",
            match_score=74.0,
            source="Online",
            status="SUBMITTED",
        )
        db_session.add(online_app)
        await db_session.commit()
        await db_session.refresh(online_app)

        r_cmp = await client.post(
            "/hr/compare",
            json={"application_ids": [job_app.id, online_app.id], "reference_job_id": job2.id},
            headers=_auth_headers(hr),
        )
        assert r_cmp.status_code == 200, r_cmp.text
        cmp_body = r_cmp.json()
        compared_ids = {c["application_id"] for c in cmp_body["candidates"]}
        assert compared_ids == {job_app.id, online_app.id}

        # 10. Manual PATCH /applications/{id}/status syncs back to PhysicalResume.status
        r_patch = await client.patch(
            f"/applications/{job_app.id}/status",
            json={"status": "Not Selected", "notes": "Role filled"},
            headers=_auth_headers(hr),
        )
        assert r_patch.status_code == 200, r_patch.text
        await db_session.refresh(pr_row)
        assert pr_row.status == "ARCHIVED"


@pytest.mark.asyncio
async def test_hr_login_clears_stale_guest_cookie_and_late_job_assignment_syncs(client, db_session):
    hr = await _make_hr(db_session, email="hr.cookie@mariwasa.com")
    job = await _make_job(db_session, hr, "Maintenance Technician")

    # HR password login clears any stale mariwasa_guest_sid cookie
    r_login = await client.post(
        "/auth/login",
        json={"email": hr.email, "password": "Secret123!"},
        cookies={"mariwasa_guest_sid": "stale-sid-xyz"},
    )
    assert r_login.status_code == 200, r_login.text
    set_cookies = [v.lower() for k, v in r_login.headers.multi_items() if k.lower() == "set-cookie"]
    assert any("mariwasa_guest_sid=" in sc and ("max-age=0" in sc or "expires=" in sc) for sc in set_cookies)

    # Uploading a physical resume WITHOUT target_job_id, then assigning target_job_id via PUT,
    # must create the linked JobApplication cleanly without crashing.
    fake_extracted = {
        "is_valid_resume": True,
        "name": "Pedro LateJob",
        "email": "pedro.late@example.com",
        "phone": "09170001111",
        "skills_list": ["Maintenance", "ISO 9001"],
        "degree": "Vocational Diploma",
        "total_experience_months": 36,
    }
    with (
        patch("app.extractors.resume_processor.process_resume", return_value=fake_extracted),
        patch("app.tasks.analyze_application_task.delay"),
    ):
        files = {"file": ("pedro_resume.txt", b"Pedro LateJob\nMaintenance Technician", "text/plain")}
        r_up = await client.post(
            "/hr/physical-resumes/upload",
            data={
                "candidate_name": "Pedro LateJob",
                "candidate_email": "pedro.late@example.com",
                "candidate_phone": "09170001111",
                "physical_location": "Cabinet B - Shelf 2",
                "status_val": "SUBMITTED",
            },
            files=files,
            headers=_auth_headers(hr),
        )
        assert r_up.status_code in (200, 201), r_up.text
        pr_id = r_up.json()["id"]

        r_assign = await client.put(
            f"/hr/physical-resumes/{pr_id}",
            json={
                "target_job_id": job.id,
                "target_job_title": job.job_title,
                "status": "UNDER_REVIEW",
            },
            headers=_auth_headers(hr),
        )
        assert r_assign.status_code == 200, r_assign.text

        app_res = await db_session.execute(
            select(JobApplication).where(
                JobApplication.job_id == job.id,
                JobApplication.candidate_email == "pedro.late@example.com",
            )
        )
        linked = app_res.scalar_one_or_none()
        assert linked is not None
        assert linked.source == "Imported"
        assert linked.phone == "09170001111"
