"""
Part 1 Automated Tests: Guest Role, Abuse Protection, Temporary TTL Store,
Email OTP & Google OAuth Attach, Existing Profile Diff Review, and Send-Time Re-Validation.
"""

from __future__ import annotations

import io
import json
import os
import re
import time
import zipfile
from datetime import datetime, timedelta
from unittest.mock import AsyncMock, MagicMock, patch

import fitz
import pytest
from sqlalchemy import func, select

from app.models.applicant_profile import ApplicantProfile
from app.models.application_draft import ApplicationDraft
from app.models.candidate import Candidate
from app.models.eligibility_evaluation import EligibilityEvaluation
from app.models.job_application import JobApplication
from app.models.job_description import JobDescription
from app.models.user import User
from app.services import guest_session_service
from app.services.gemini_service import GeminiTaskResult
from app.utils.auth import create_access_token, hash_password


def _make_pdf_bytes(text: str = "Juan Dela Cruz\njuan@example.com\nPython FastAPI SQL", pages: int = 1) -> bytes:
    doc = fitz.open()
    for i in range(pages):
        page = doc.new_page()
        page.insert_text((72, 72), f"{text}\nPage {i + 1}")
    data = doc.tobytes()
    doc.close()
    return data


def _make_docx_bytes(text: str = "Juan Dela Cruz - Python Developer") -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr(
            "word/document.xml",
            f'<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>{text}</w:t></w:r></w:p></w:body></w:document>',
        )
    return buf.getvalue()


async def _seed_job(
    db_session,
    *,
    job_id: str = "JOB-GUEST-1",
    title: str = "Python Backend Engineer",
    skills: str = "Python, FastAPI, PostgreSQL",
    status: str = "ACTIVE",
    is_active: bool = True,
    max_applications: int | None = None,
    closing_at: datetime | None = None,
) -> JobDescription:
    job = JobDescription(
        job_id=job_id,
        job_title=title,
        department="Engineering",
        job_type="FULL_TIME",
        location="Batangas",
        salary_range="PHP 40,000 - 60,000",
        description="Build APIs",
        skills_requirements=skills,
        experience_requirements="2 years Python backend",
        education_requirements="Bachelor's Degree in Computer Science",
        certifications_requirements=None,
        status=status,
        is_active=is_active,
        max_applications=max_applications,
        closing_at=closing_at,
        eligibility_threshold=80.0,
    )
    db_session.add(job)
    await db_session.commit()
    await db_session.refresh(job)
    return job


async def _seed_candidate(
    db_session,
    *,
    email: str = "cand@example.com",
    fullname: str = "Juan Dela Cruz",
    is_deactivated: bool = False,
) -> Candidate:
    cand = Candidate(
        fullname=fullname,
        email=email,
        password=hash_password("Password123!"),
        role="CANDIDATE",
        is_deactivated=is_deactivated,
    )
    db_session.add(cand)
    await db_session.commit()
    await db_session.refresh(cand)
    return cand


def _sample_form(full_name: str = "Juan Dela Cruz", email: str = "resume_only@other.com", skills=None) -> dict:
    return {
        "personal_info": {
            "full_name": full_name,
            "contact_email": email,
            "phone": "09171234567",
            "location": "Batangas",
            "address": "Santo Tomas",
            "summary": "Backend engineer",
            "linkedin_url": "",
            "portfolio_url": "",
        },
        "education_entries": [
            {
                "level": "Bachelor's Degree",
                "degree_or_course": "BS Computer Science",
                "field_of_study": "Computer Science",
                "institution": "State University",
                "start_year": "2018",
                "end_year": "2022",
                "is_current": False,
                "honors": "",
            }
        ],
        "work_experience_entries": [
            {
                "job_title": "Python Developer",
                "company": "Acme Tech",
                "employment_type": "Full-time",
                "location": "Manila",
                "start_date": "2022-06",
                "end_date": "2025-06",
                "is_current": False,
                "duration_months": 36,
                "responsibilities": ["Built FastAPI and PostgreSQL services"],
            }
        ],
        "skills": skills
        if skills is not None
        else [
            {"name": "Python", "proficiency": "Advanced", "years": 3},
            {"name": "FastAPI", "proficiency": "Advanced", "years": 2},
            {"name": "PostgreSQL", "proficiency": "Intermediate", "years": 2},
        ],
        "certifications_trainings": [],
        "languages": [{"language": "English", "proficiency": "Fluent"}],
        "availability": {"start_availability": "Immediately", "work_setup": "Hybrid"},
        "expected_salary": {"min": 40000, "max": 60000, "currency": "PHP", "period": "monthly", "negotiable": True},
        "documents": [],
    }


@pytest.fixture(autouse=True)
def isolated_guest_store(tmp_path, monkeypatch):
    guest_dir = str(tmp_path / "guest_uploads")
    monkeypatch.setattr(guest_session_service, "GUEST_TMP_UPLOAD_DIR", guest_dir)
    guest_session_service._MEM_SESSIONS.clear()
    guest_session_service._MEM_RATE_LIMITS.clear()
    # Force deterministic in-memory store for isolated tests unless Redis is explicitly tested
    async def _no_redis():
        return None
    async def _local_store(file_bytes: bytes, original_filename: str):
        return f"/uploads/resumes/{original_filename}", None
    monkeypatch.setattr(guest_session_service, "_redis_get_client", _no_redis)
    monkeypatch.setattr(guest_session_service.structured_profile_service, "_store_uploaded_document", _local_store)
    yield
    guest_session_service._MEM_SESSIONS.clear()
    guest_session_service._MEM_RATE_LIMITS.clear()


@pytest.mark.asyncio
async def test_guest_session_cookie_permission_matrix_and_zero_db_records(client, db_session):
    active_job = await _seed_job(db_session, job_id="JOB-ACT-1", status="ACTIVE", is_active=True)
    await _seed_job(db_session, job_id="JOB-ARCH-1", status="ARCHIVED", is_active=False)

    # 1. Start guest session -> httpOnly SameSite=Lax cookie, random non-JWT SID
    sess_res = await client.post("/guest/session")
    assert sess_res.status_code == 200
    cookie_header = sess_res.headers.get("set-cookie", "")
    assert "mariwasa_guest_sid=" in cookie_header
    assert "httponly" in cookie_header.lower()
    assert "samesite=lax" in cookie_header.lower()
    sid = sess_res.json()["session"]["sid"]
    assert "." not in sid  # not a JWT

    # 2. Guest can browse ACTIVE jobs only (even if include_inactive/archived requested)
    jobs_res = await client.get("/jobs?include_inactive=true&include_archived=true")
    assert jobs_res.status_code == 200
    job_ids = [j["job_id"] for j in jobs_res.json()]
    assert "JOB-ACT-1" in job_ids
    assert "JOB-ARCH-1" not in job_ids

    detail_res = await client.get(f"/jobs/{active_job.job_id}")
    assert detail_res.status_code == 200

    # 3. Guest is blocked (401/403) on EVERY non-guest endpoint
    blocked_calls = [
        ("GET", "/applications/"),
        ("POST", "/applications/"),
        ("GET", "/applicant-profile/me"),
        ("GET", "/hr/dashboard-stats"),
        ("GET", "/admin/users"),
        ("GET", "/chat/threads"),
        ("GET", "/interviews"),
        ("POST", "/jobs/"),
        ("GET", "/assessments/candidate/applications/1"),
        ("POST", "/guest/attach"),
        ("GET", "/guest/drafts/latest"),
    ]
    for method, path in blocked_calls:
        resp = await client.request(method, path)
        assert resp.status_code in (401, 403), f"{method} {path} returned {resp.status_code}"

    # 4. Guest can run follow-ups, eligibility check, and acknowledge in temporary store with ZERO DB writes
    start_res = await client.get(f"/guest/jobs/{active_job.job_id}/start")
    assert start_res.status_code == 200

    weak_form = _sample_form(skills=[{"name": "Cooking", "proficiency": "Basic", "years": 1}])
    weak_form["work_experience_entries"] = []
    weak_form["education_entries"] = [{"level": "High School", "institution": "HS"}]

    fq_res = await client.post(
        f"/guest/jobs/{active_job.job_id}/followups",
        json={"form_snapshot": weak_form, "existing_answers": []},
    )
    assert fq_res.status_code == 200

    elig_res = await client.post(
        f"/guest/jobs/{active_job.job_id}/eligibility-check",
        json={"form_snapshot": weak_form, "followup_answers": [], "followup_questions": fq_res.json()["questions"]},
    )
    assert elig_res.status_code == 200
    elig_data = elig_res.json()
    assert elig_data["passed"] is False
    assert elig_data["requires_acknowledgement"] is True
    assert "%" not in json.dumps(elig_data)

    ack_res = await client.post("/guest/eligibility/acknowledge", json={"inputs_hash": elig_data["inputs_hash"]})
    assert ack_res.status_code == 200
    assert ack_res.json()["acknowledged_below_minimum"] is True

    # Confirm zero rows in applicant, HR, and evaluation PostgreSQL tables
    assert (await db_session.execute(select(func.count(JobApplication.id)))).scalar() == 0
    assert (await db_session.execute(select(func.count(ApplicantProfile.id)))).scalar() == 0
    assert (await db_session.execute(select(func.count(EligibilityEvaluation.id)))).scalar() == 0
    assert (await db_session.execute(select(func.count(ApplicationDraft.id)))).scalar() == 0
    assert (await db_session.execute(select(func.count(User.id)))).scalar() == 0


@pytest.mark.asyncio
async def test_guest_upload_consent_file_validation_turnstile_and_ai_cap(client, db_session, monkeypatch):
    await client.post("/guest/session")
    pdf_bytes = _make_pdf_bytes()

    # 1. Requires consent before upload
    no_consent = await client.post(
        "/guest/upload",
        files={"file": ("resume.pdf", pdf_bytes, "application/pdf")},
    )
    assert no_consent.status_code == 400
    assert "consent" in no_consent.json()["detail"].lower()

    # Grant privacy consent
    c_res = await client.post("/guest/consent", json={"consent_given": True, "version": "guest-v1"})
    assert c_res.status_code == 200
    assert c_res.json()["session"]["ai_consent_given"] is True

    # 2. Disallowed file extension (.txt, .exe)
    bad_ext = await client.post(
        "/guest/upload",
        files={"file": ("resume.txt", b"Plain text resume content here", "text/plain")},
    )
    assert bad_ext.status_code == 400

    # 3. Disguised executable magic bytes (MZ inside .pdf)
    disguised_exe = await client.post(
        "/guest/upload",
        files={"file": ("evil.pdf", b"MZ\x90\x00%PDF-1.4 fake", "application/pdf")},
    )
    assert disguised_exe.status_code == 400
    assert "executable" in disguised_exe.json()["detail"].lower()

    # 4. Size limit (> 10 MB strictly rejected with HTTP 413)
    monkeypatch.setattr(guest_session_service, "GUEST_MAX_FILE_BYTES", 100)
    too_big = await client.post(
        "/guest/upload",
        files={"file": ("big.pdf", pdf_bytes, "application/pdf")},
    )
    assert too_big.status_code == 413
    monkeypatch.setattr(guest_session_service, "GUEST_MAX_FILE_BYTES", 10 * 1024 * 1024)

    # 5. Exact >10 MB payload rejected with 413 (no page-count cap for <= 10 MB resumes)
    over_10mb_pdf = b"%PDF-1.4\n" + (b"0" * (10 * 1024 * 1024))
    over_10mb_res = await client.post(
        "/guest/upload",
        files={"file": ("over10mb.pdf", over_10mb_pdf, "application/pdf")},
    )
    assert over_10mb_res.status_code == 413
    assert "10 mb" in over_10mb_res.json()["detail"].lower()

    # 6. Corrupted DOCX rejected
    bad_docx = await client.post(
        "/guest/upload",
        files={"file": ("bad.docx", b"PK\x03\x04corrupted_not_valid_zip", "application/vnd.openxmlformats-officedocument.wordprocessingml.document")},
    )
    assert bad_docx.status_code == 400

    # 7. Turnstile enforced when configured
    monkeypatch.setenv("TURNSTILE_SECRET_KEY", "test-turnstile-secret")
    missing_ts = await client.post(
        "/guest/upload",
        files={"file": ("resume.pdf", pdf_bytes, "application/pdf")},
    )
    assert missing_ts.status_code == 400

    mock_http_resp = MagicMock()
    mock_http_resp.status_code = 200
    mock_http_resp.json.return_value = {"success": True}
    mock_client_ctx = AsyncMock()
    mock_client_ctx.__aenter__.return_value.post = AsyncMock(return_value=mock_http_resp)

    mock_extract = GeminiTaskResult(
        ok=True,
        data={
            "is_resume": True,
            "personal": {"full_name": "Juan Dela Cruz", "email": "resume@example.com", "phone": "09171234567", "location": "Batangas"},
            "education_entries": [{"level": "Bachelor's Degree", "degree_or_course": "BS CS", "institution": "UP"}],
            "work_experience_entries": [],
            "skills": ["Python", "FastAPI"],
            "certifications_trainings": [],
            "languages": [],
            "availability": {},
            "uncertain_fields": [],
        },
    )
    mock_norm = GeminiTaskResult(ok=True, data={"canonical_skills": ["Python", "FastAPI"], "normalized_education": []})

    with patch("app.utils.turnstile.httpx.AsyncClient", return_value=mock_client_ctx), \
         patch("app.services.gemini_service.extract_resume_to_form", return_value=mock_extract), \
         patch("app.services.gemini_service.normalize_profile_fields_with_gemini", return_value=mock_norm):
        for i in range(3):
            file_tuple = (
                (f"resume_{i}.docx", _make_docx_bytes(), "application/vnd.openxmlformats-officedocument.wordprocessingml.document")
                if i == 1
                else (f"resume_{i}.pdf", _make_pdf_bytes(pages=51) if i == 0 else _make_pdf_bytes(pages=15), "application/pdf")
            )
            ok_up = await client.post(
                "/guest/upload",
                files={"file": file_tuple},
                data={"turnstile_token": "valid-ts-token"},
            )
            assert ok_up.status_code == 200
            body = ok_up.json()
            assert body["ok"] is True
            assert body["ai_calls_used"] == i + 1

        # Verify temp file stored outside web root (/app/uploads) with random name
        stored_files = [f for f in os.listdir(guest_session_service.GUEST_TMP_UPLOAD_DIR) if not f.endswith(".meta.json")]
        assert len(stored_files) == 1
        assert "resume_2" not in stored_files[0]

        # 8. 4th AI analysis hits guest AI cap (429)
        capped = await client.post(
            "/guest/upload",
            files={"file": ("resume_4.pdf", pdf_bytes, "application/pdf")},
            data={"turnstile_token": "valid-ts-token"},
        )
        assert capped.status_code == 429
        assert "limit" in capped.json()["detail"].lower()

        # 9. Verify per-session rate limit triggers 429 cleanly
        for _ in range(10):
            r_lim = await client.post(
                "/guest/upload",
                files={"file": ("resume_5.pdf", pdf_bytes, "application/pdf")},
                data={"turnstile_token": "valid-ts-token"},
            )
            if r_lim.status_code == 429:
                break
        assert r_lim.status_code == 429


@pytest.mark.asyncio
async def test_guest_discard_and_ttl_expiry_cleanup(client, monkeypatch):
    sess_res = await client.post("/guest/session")
    sid = sess_res.json()["session"]["sid"]
    await client.post("/guest/consent", json={"consent_given": True})

    mock_extract = GeminiTaskResult(ok=False, fallback_used=True, error_category="unavailable", user_message="fallback")
    with patch("app.services.gemini_service.extract_resume_to_form", return_value=mock_extract):
        up_res = await client.post(
            "/guest/upload",
            files={"file": ("resume.pdf", _make_pdf_bytes(), "application/pdf")},
        )
        assert up_res.status_code == 200

    assert len([f for f in os.listdir(guest_session_service.GUEST_TMP_UPLOAD_DIR) if not f.endswith(".meta.json")]) == 1

    # Discard my data -> removes session & temp file immediately
    del_res = await client.delete("/guest/session")
    assert del_res.status_code == 200
    assert del_res.json()["discarded"] is True
    assert os.listdir(guest_session_service.GUEST_TMP_UPLOAD_DIR) == []
    assert await guest_session_service.get_guest_session(sid) is None

    # Expired TTL cleanup removes orphaned/expired files & keys and returns counts only
    exp_ts = time.time() - 10
    tmp_path = guest_session_service._save_temp_guest_file("expired-sid", b"%PDF-1.4 test", "pdf", exp_ts)
    guest_session_service._MEM_SESSIONS["expired-sid"] = (exp_ts, {"sid": "expired-sid"})
    counts = guest_session_service.cleanup_expired_guest_artifacts(ttl_hours=24)
    assert counts["expired_keys"] >= 1
    assert counts["expired_files_deleted"] >= 1
    assert not os.path.exists(tmp_path)


@pytest.mark.asyncio
async def test_email_otp_signup_attach_single_use_and_send_revalidation(client, db_session):
    job = await _seed_job(db_session, job_id="JOB-SEND-1", skills="Python, FastAPI, PostgreSQL")

    # Guest explores -> consent -> upload -> form -> eligibility -> ack
    await client.post("/guest/session")
    await client.post("/guest/consent", json={"consent_given": True})

    mock_extract = GeminiTaskResult(ok=False, fallback_used=True, error_category="unavailable", user_message="fallback")
    with patch("app.services.gemini_service.extract_resume_to_form", return_value=mock_extract):
        await client.post("/guest/upload", files={"file": ("cv.pdf", _make_pdf_bytes(), "application/pdf")})

    # Strong form passes eligibility
    good_form = _sample_form(full_name="Maria Clara", email="different_resume_email@other.com")
    await client.put("/guest/draft", json={"selected_job_id": job.job_id, "form_snapshot": good_form})
    elig = await client.post(f"/guest/jobs/{job.job_id}/eligibility-check", json={"form_snapshot": good_form, "followup_answers": []})
    assert elig.status_code == 200
    assert elig.json()["passed"] is True

    # Guest signs up via email OTP at Submit
    captured_otp = {}

    async def _fake_send_otp(to_email: str, otp_code: str, purpose: str = "reactivate_account") -> bool:
        captured_otp["email"] = to_email
        captured_otp["code"] = otp_code
        captured_otp["purpose"] = purpose
        return True

    with patch("app.services.auth_service.send_otp_email", side_effect=_fake_send_otp):
        otp_req = await client.post("/auth/signup/request-otp", json={"email": "maria.clara@example.com"})
        assert otp_req.status_code == 200
        assert captured_otp["purpose"] == "signup_verify"

    reg_res = await client.post(
        "/auth/signup/verify-and-register",
        json={
            "fullname": "Maria Clara",
            "email": "maria.clara@example.com",
            "password": "StrongPassword123!",
            "otp_code": captured_otp["code"],
        },
    )
    assert reg_res.status_code == 200
    token = reg_res.json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}

    # Attach creates DRAFT (never auto-submitted), keeps account email, transfers consent & resume
    attach_res = await client.post("/guest/attach", headers=headers)
    assert attach_res.status_code == 200
    draft = attach_res.json()
    assert draft["status"] == "DRAFT"
    assert draft["account_email"] == "maria.clara@example.com"
    assert draft["form_snapshot"]["personal_info"]["contact_email"] == "maria.clara@example.com"
    assert draft["ai_consent_given"] is True
    assert draft["resume_file_meta"]["filename"] == "cv.pdf"
    assert (await db_session.execute(select(func.count(JobApplication.id)))).scalar() == 0

    # Guest session cannot be attached twice or to another account
    second_attach = await client.post("/guest/attach", headers=headers)
    assert second_attach.status_code == 404

    # Send draft succeeds
    send_res = await client.post(f"/guest/drafts/{draft['id']}/send", headers=headers)
    assert send_res.status_code == 201
    send_body = send_res.json()
    assert send_body["contact_email"] == "maria.clara@example.com"
    assert send_body["match_score"] is None
    assert not re.search(r"\d+(?:\.\d+)?\s*%", json.dumps(send_body))


@pytest.mark.asyncio
async def test_existing_profile_comparison_no_silent_overwrite_and_recheck_ack_and_closed_job(client, db_session):
    job = await _seed_job(db_session, job_id="JOB-CMP-1", skills="Python, FastAPI, PostgreSQL")
    cand = await _seed_candidate(db_session, email="existing@example.com", fullname="Existing Applicant")

    # Pre-populate saved ApplicantProfile (should NOT be overwritten silently!)
    saved_profile = ApplicantProfile(
        user_id=cand.id,
        personal_info={"full_name": "Existing Applicant", "contact_email": "existing@example.com", "phone": "09170000001", "location": "Manila"},
        education_entries=[{"level": "High School", "institution": "Old High School"}],
        work_experience_entries=[],
        skills=[{"name": "Typing", "proficiency": "Intermediate", "years": 1}],
        certifications_trainings=[],
        languages=[],
        availability={},
        ai_consent_given=False,
        draft_updated_at=datetime.utcnow(),
    )
    db_session.add(saved_profile)
    await db_session.commit()

    # Guest runs through with different details (passes initially)
    await client.post("/guest/session")
    guest_form = _sample_form(full_name="Existing Applicant", email="guest_resume@other.com")
    await client.put("/guest/draft", json={"selected_job_id": job.job_id, "form_snapshot": guest_form})
    elig = await client.post(f"/guest/jobs/{job.job_id}/eligibility-check", json={"form_snapshot": guest_form, "followup_answers": []})
    assert elig.status_code == 200
    assert elig.json()["passed"] is True

    token = create_access_token({"sub": cand.email, "role": "CANDIDATE", "id": cand.id})
    headers = {"Authorization": f"Bearer {token}"}

    attach_res = await client.post("/guest/attach", headers=headers)
    assert attach_res.status_code == 200
    draft = attach_res.json()
    comp = draft["profile_comparison"]
    assert comp["has_existing_profile"] is True
    assert comp["has_differences"] is True
    assert comp["account_email"] == "existing@example.com"

    # Saved profile was NOT silently overwritten on attach!
    await db_session.refresh(saved_profile)
    assert saved_profile.personal_info["phone"] == "09170000001"

    # User chooses "Keep saved" weak skills/edu -> inputs changed -> /send re-checks and requires ack!
    merged_weak = _sample_form(full_name="Existing Applicant", email="existing@example.com", skills=[{"name": "Typing", "proficiency": "Intermediate", "years": 1}])
    merged_weak["education_entries"] = saved_profile.education_entries
    merged_weak["work_experience_entries"] = []
    await client.put(f"/guest/drafts/{draft['id']}", json={"form_snapshot": merged_weak}, headers=headers)

    send_recheck = await client.post(f"/guest/drafts/{draft['id']}/send", headers=headers)
    assert send_recheck.status_code == 409
    detail = send_recheck.json()["detail"]
    assert detail["code"] == "ELIGIBILITY_RECHECK_REQUIRED"
    ev_hash = detail["evaluation"]["inputs_hash"]

    # If job closes meanwhile, draft is kept and /send returns 409 JOB_CLOSED
    job.status = "CLOSED"
    job.is_active = False
    await db_session.commit()
    ack_closed = await client.post(f"/guest/drafts/{draft['id']}/acknowledge", json={"inputs_hash": ev_hash}, headers=headers)
    assert ack_closed.status_code == 400

    # Reopen job, acknowledge below minimum, then /send succeeds
    job.status = "ACTIVE"
    job.is_active = True
    await db_session.commit()
    ack_ok = await client.post(f"/guest/drafts/{draft['id']}/acknowledge", json={"inputs_hash": ev_hash}, headers=headers)
    assert ack_ok.status_code == 200

    send_ok = await client.post(f"/guest/drafts/{draft['id']}/send", headers=headers)
    assert send_ok.status_code == 201
    assert send_ok.json()["below_minimum_proceeded"] is True


@pytest.mark.asyncio
async def test_google_oauth_preserves_guest_sid_and_send_enforces_active_limit(client, db_session, monkeypatch):
    # 1. Google OAuth state preserves guest_sid across redirect & callback
    from app.utils import google_auth

    monkeypatch.setenv("GOOGLE_CLIENT_ID", "test-client-id")
    monkeypatch.setenv("GOOGLE_CLIENT_SECRET", "test-client-secret")

    mock_flow = MagicMock()
    mock_flow.code_verifier = "ver-123"
    mock_flow.authorization_url.return_value = ("https://accounts.google.com/o/oauth2/auth?state=st1", "st1")
    mock_flow.credentials = MagicMock()
    mock_flow.credentials.token = "gtok"
    mock_flow.credentials.refresh_token = None
    mock_flow.credentials.expiry = None
    mock_flow.credentials.scopes = ["openid"]
    mock_flow.credentials.to_json.return_value = "{}"

    with patch("app.utils.google_auth._create_flow", return_value=mock_flow):
        url, state = google_auth.get_candidate_google_auth_url(
            flow_type="candidate_register",
            redirect_uri="http://localhost:8080/api/auth/google/callback",
            return_to="/candidate/guest-attach",
            guest_sid="guest-sid-abc",
        )
        assert state == "st1"
        _, info = google_auth.exchange_code_for_credentials("code123", state)
        assert info["guest_sid"] == "guest-sid-abc"
        assert info["return_to"] == "/candidate/guest-attach"

    # 2. Send-time re-validation enforces 3-active-application limit & duplicate guard
    cand = await _seed_candidate(db_session, email="limit@example.com", fullname="Limit Tester")
    jobs = [await _seed_job(db_session, job_id=f"JOB-LIM-{i}", title=f"Role {i}") for i in range(4)]

    for i in range(3):
        db_session.add(
            JobApplication(
                job_id=jobs[i].id,
                user_id=cand.id,
                candidate_name="Limit Tester",
                candidate_email=cand.email,
                contact_email=cand.email,
                status="SUBMITTED",
            )
        )
    await db_session.commit()

    await client.post("/guest/session")
    form = _sample_form(full_name="Limit Tester", email=cand.email)
    await client.put("/guest/draft", json={"selected_job_id": jobs[3].job_id, "form_snapshot": form})
    await client.post(f"/guest/jobs/{jobs[3].job_id}/eligibility-check", json={"form_snapshot": form, "followup_answers": []})

    token = create_access_token({"sub": cand.email, "role": "CANDIDATE", "id": cand.id})
    headers = {"Authorization": f"Bearer {token}"}
    attach_res = await client.post("/guest/attach", headers=headers)
    assert attach_res.status_code == 200
    draft = attach_res.json()
    assert draft["at_application_limit"] is True

    send_limited = await client.post(f"/guest/drafts/{draft['id']}/send", headers=headers)
    assert send_limited.status_code == 409
    assert send_limited.json()["detail"]["code"] == "ACTIVE_LIMIT_REACHED"
    assert send_limited.json()["detail"]["draft_kept"] is True


@pytest.mark.asyncio
async def test_turnstile_on_all_ai_actions_cross_account_reattach_blocked_and_deactivated_send_blocked(
    client, db_session, monkeypatch
):
    job = await _seed_job(db_session, job_id="JOB-AI-GUARD-1", skills="Python, FastAPI, PostgreSQL")
    cand1 = await _seed_candidate(db_session, email="cand1_guard@example.com", fullname="Candidate One")
    cand2 = await _seed_candidate(db_session, email="cand2_guard@example.com", fullname="Candidate Two")

    await client.post("/guest/session")
    form = _sample_form(full_name="Candidate One", email="resume_different@other.com")
    await client.put("/guest/draft", json={"selected_job_id": job.job_id, "form_snapshot": form})

    # 1. Turnstile enforced on BOTH /guest/recommendations AND /guest/jobs/{job_id}/followups
    monkeypatch.setenv("TURNSTILE_SECRET_KEY", "test-turnstile-secret")

    rec_missing = await client.post("/guest/recommendations", json={"form_snapshot": form})
    assert rec_missing.status_code == 400

    fq_missing = await client.post(
        f"/guest/jobs/{job.job_id}/followups",
        json={"form_snapshot": form, "existing_answers": []},
    )
    assert fq_missing.status_code == 400

    mock_http_resp = MagicMock()
    mock_http_resp.status_code = 200
    mock_http_resp.json.return_value = {"success": True}
    mock_client_ctx = AsyncMock()
    mock_client_ctx.__aenter__.return_value.post = AsyncMock(return_value=mock_http_resp)

    with patch("app.utils.turnstile.httpx.AsyncClient", return_value=mock_client_ctx):
        rec_ok = await client.post(
            "/guest/recommendations",
            json={"form_snapshot": form, "turnstile_token": "valid-ts"},
        )
        assert rec_ok.status_code == 200

        fq_ok = await client.post(
            f"/guest/jobs/{job.job_id}/followups",
            json={"form_snapshot": form, "existing_answers": [], "turnstile_token": "valid-ts"},
        )
        assert fq_ok.status_code == 200

    # 2. Direct candidate login detects active guest session cookie
    login_res = await client.post(
        "/auth/login",
        json={"email": cand1.email, "password": "Password123!"},
    )
    assert login_res.status_code == 200
    assert login_res.json()["has_guest_session"] is True

    # 3. First candidate attaches guest session; second candidate CANNOT reuse same sid
    cand1_headers = {"Authorization": f"Bearer {login_res.json()['access_token']}"}
    cand2_token = create_access_token({"sub": cand2.email, "role": "CANDIDATE", "id": cand2.id})
    cand2_headers = {"Authorization": f"Bearer {cand2_token}"}

    sid_cookie = client.cookies.get(guest_session_service.GUEST_COOKIE_NAME)
    attach1 = await client.post("/guest/attach", headers=cand1_headers)
    assert attach1.status_code == 200
    draft = attach1.json()
    assert draft["account_email"] == cand1.email
    assert draft["form_snapshot"]["personal_info"]["contact_email"] == cand1.email

    # Attempting to attach the previously captured guest cookie to another account fails with 404
    client.cookies.set(guest_session_service.GUEST_COOKIE_NAME, sid_cookie)
    attach2 = await client.post("/guest/attach", headers=cand2_headers)
    assert attach2.status_code == 404

    # 4. Deactivated account cannot send attached draft
    cand1.is_deactivated = True
    await db_session.commit()
    send_deactivated = await client.post(f"/guest/drafts/{draft['id']}/send", headers=cand1_headers)
    assert send_deactivated.status_code in (401, 403)
