"""
Part 2 Automated Tests:
- 2A: Per-job `require_resume_upload` migration, toggle, applicant/guest enforcement, HR visibility
- 2B: Opt-in `extract_only=true` auto-fill mode, fallback handling, re-upload, and discard semantics
"""

from __future__ import annotations

import io
import json
from datetime import datetime, timedelta
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import fitz
import pytest
from sqlalchemy import inspect, select, text

from app.models.candidate import Candidate
from app.models.job_application import JobApplication
from app.models.job_description import JobDescription
from app.models.user import User
from app.services import gemini_service, guest_session_service, interview_service
from app.utils.auth import create_access_token, hash_password
from migrations.add_require_resume_upload import upgrade as upgrade_require_resume_upload


def _make_pdf_bytes(text_body: str = "Juan Dela Cruz\njuan@example.com\nPython FastAPI SQL") -> bytes:
    doc = fitz.open()
    page = doc.new_page()
    page.insert_text((72, 72), text_body)
    data = doc.tobytes()
    doc.close()
    return data


def _mock_gemini_response(payload: dict) -> gemini_service.GeminiResponse:
    return gemini_service.GeminiResponse(
        text=json.dumps(payload),
        model="gemini-3.5-flash-lite",
        key_label="key#1 (fp:deadbeef)",
        attempts=1,
        rotations=0,
        latency_ms=35.0,
        finish_reason="STOP",
        usage={"promptTokenCount": 70, "candidatesTokenCount": 55, "totalTokenCount": 125},
    )


async def _seed_user(db_session, *, email: str, fullname: str, role: str = "CANDIDATE") -> tuple[User, dict]:
    if role.upper() == "CANDIDATE":
        u = Candidate(
            fullname=fullname,
            email=email,
            password=hash_password("Password123!"),
            role="CANDIDATE",
        )
    else:
        u = User(
            fullname=fullname,
            email=email,
            password=hash_password("Password123!"),
            role=role,
        )
    db_session.add(u)
    await db_session.commit()
    await db_session.refresh(u)
    tok = create_access_token({"sub": u.email, "role": role.upper(), "id": u.id})
    return u, {"Authorization": f"Bearer {tok}"}


async def _seed_job(
    db_session,
    *,
    job_id: str,
    title: str = "Backend Engineer",
    require_resume_upload: bool = False,
) -> JobDescription:
    job = JobDescription(
        job_id=job_id,
        job_title=title,
        department="Engineering",
        job_type="FULL_TIME",
        location="Batangas",
        salary_range="PHP 45,000 - 65,000",
        description="Develop backend services",
        skills_requirements="Python, FastAPI, SQL",
        experience_requirements="2 years backend development",
        education_requirements="Bachelor's Degree in Computer Science",
        status="ACTIVE",
        is_active=True,
        require_resume_upload=require_resume_upload,
        eligibility_threshold=80.0,
    )
    db_session.add(job)
    await db_session.commit()
    await db_session.refresh(job)
    return job


def _sample_form(full_name: str = "Juan Dela Cruz", email: str = "cand@example.com", documents=None) -> dict:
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
                "company": "Acme Corp",
                "employment_type": "Full-time",
                "location": "Manila",
                "start_date": "2022-01",
                "end_date": "2025-01",
                "is_current": False,
                "duration_months": 36,
                "responsibilities": ["Built FastAPI services and SQL schemas"],
            }
        ],
        "skills": [
            {"name": "Python", "proficiency": "Advanced", "years": 3},
            {"name": "FastAPI", "proficiency": "Advanced", "years": 3},
            {"name": "SQL", "proficiency": "Advanced", "years": 3},
        ],
        "certifications_trainings": [],
        "languages": [{"language": "English", "proficiency": "Fluent"}],
        "availability": {"start_availability": "Immediately", "work_setup": "Hybrid"},
        "expected_salary": {"min": 45000, "max": 65000, "currency": "PHP", "period": "monthly", "negotiable": True},
        "documents": documents if documents is not None else [],
    }


@pytest.fixture(autouse=True)
def isolated_guest_and_storage(tmp_path, monkeypatch):
    guest_dir = str(tmp_path / "guest_uploads")
    monkeypatch.setattr(guest_session_service, "GUEST_TMP_UPLOAD_DIR", guest_dir)
    guest_session_service._MEM_SESSIONS.clear()
    guest_session_service._MEM_RATE_LIMITS.clear()

    async def _no_redis():
        return None

    async def _local_store(file_bytes: bytes, original_filename: str):
        return f"/uploads/resumes/test_{original_filename}", None

    monkeypatch.setattr(guest_session_service, "_redis_get_client", _no_redis)
    monkeypatch.setattr(guest_session_service.structured_profile_service, "_store_uploaded_document", _local_store)
    gemini_service.clear_gemini_service_cache()
    yield
    gemini_service.clear_gemini_service_cache()
    guest_session_service._MEM_SESSIONS.clear()
    guest_session_service._MEM_RATE_LIMITS.clear()


@pytest.mark.asyncio
async def test_migration_and_hr_job_toggle_require_resume_upload(client, db_session):
    # Migration is idempotent and defaults existing jobs to False
    conn = await db_session.connection()
    await upgrade_require_resume_upload(conn)
    await upgrade_require_resume_upload(conn)

    _, hr_headers = await _seed_user(db_session, email="hr_req@example.com", fullname="HR Staff", role="HR")
    _, cand_headers = await _seed_user(db_session, email="cand_req@example.com", fullname="Cand User", role="CANDIDATE")

    # Existing / default-created job has require_resume_upload = False
    r_create_default = await client.post(
        "/jobs/",
        json={
            "job_id": "JOB-REQ-DEF",
            "job_title": "General Staff",
            "department": "Operations",
            "job_type": "Full-Time",
            "location": "Batangas",
            "description": "Operations support",
        },
        headers=hr_headers,
    )
    assert r_create_default.status_code in (200, 201)
    assert r_create_default.json()["require_resume_upload"] is False

    # Job created with require_resume_upload = True
    r_create_req = await client.post(
        "/jobs/",
        json={
            "job_id": "JOB-REQ-TRUE",
            "job_title": "Senior QA Engineer",
            "department": "Engineering",
            "job_type": "Full-Time",
            "location": "Batangas",
            "description": "Lead QA",
            "require_resume_upload": True,
        },
        headers=hr_headers,
    )
    assert r_create_req.status_code in (200, 201)
    assert r_create_req.json()["require_resume_upload"] is True

    # Applicant & Guest start endpoints expose require_resume_upload
    r_app_start = await client.post("/application-flow/jobs/JOB-REQ-TRUE/start", headers=cand_headers)
    assert r_app_start.status_code == 200
    assert r_app_start.json()["job"]["require_resume_upload"] is True

    await client.post("/guest/session")
    r_guest_start = await client.get("/guest/jobs/JOB-REQ-TRUE/start")
    assert r_guest_start.status_code == 200
    assert r_guest_start.json()["job"]["require_resume_upload"] is True

    # HR can toggle it off via PUT /jobs/{job_id}
    r_upd = await client.put(
        "/jobs/JOB-REQ-TRUE",
        json={"require_resume_upload": False},
        headers=hr_headers,
    )
    assert r_upd.status_code == 200
    assert r_upd.json()["require_resume_upload"] is False


@pytest.mark.asyncio
async def test_server_rejects_submit_without_resume_when_required_and_stores_for_hr(client, db_session):
    _, hr_headers = await _seed_user(db_session, email="hr_vis@example.com", fullname="HR Lead", role="HR")
    cand, cand_headers = await _seed_user(db_session, email="juan.req@example.com", fullname="Juan Dela Cruz")
    req_job = await _seed_job(db_session, job_id="JOB-MUST-CV", require_resume_upload=True)
    opt_job = await _seed_job(db_session, job_id="JOB-NO-CV", require_resume_upload=False)

    # 1. Run eligibility check WITHOUT resume document
    form_no_doc = _sample_form("Juan Dela Cruz", "juan.req@example.com", documents=[])
    r_elig = await client.post(
        f"/application-flow/jobs/{req_job.job_id}/eligibility-check",
        json={"form_snapshot": form_no_doc, "followup_answers": [], "followup_questions": []},
        headers=cand_headers,
    )
    assert r_elig.status_code == 200
    elig_data = r_elig.json()

    # Submit to JOB-MUST-CV without resume must be rejected (400)
    r_sub_reject = await client.post(
        "/applications/",
        json={
            "job_id": req_job.job_id,
            "user_id": cand.id,
            "candidate_name": "Juan Dela Cruz",
            "candidate_email": "juan.req@example.com",
            "form_snapshot": form_no_doc,
            "followup_answers": [],
            "followup_questions": [],
            "eligibility_evaluation_id": elig_data["evaluation_id"],
            "eligibility_inputs_hash": elig_data["inputs_hash"],
        },
        headers=cand_headers,
    )
    assert r_sub_reject.status_code == 400
    assert "resume" in r_sub_reject.json()["detail"].lower()

    # Spoofed filename-only resume metadata without a real stored url/storage_path must also be rejected (400)
    form_spoofed_doc = _sample_form(
        "Juan Dela Cruz",
        "juan.req@example.com",
        documents=[{"type": "resume", "filename": "forged_without_upload.pdf"}],
    )
    r_elig_spoof = await client.post(
        f"/application-flow/jobs/{req_job.job_id}/eligibility-check",
        json={"form_snapshot": form_spoofed_doc, "followup_answers": [], "followup_questions": []},
        headers=cand_headers,
    )
    assert r_elig_spoof.status_code == 200
    elig_spoof = r_elig_spoof.json()
    r_sub_spoof = await client.post(
        "/applications/",
        json={
            "job_id": req_job.job_id,
            "user_id": cand.id,
            "candidate_name": "Juan Dela Cruz",
            "candidate_email": "juan.req@example.com",
            "form_snapshot": form_spoofed_doc,
            "followup_answers": [],
            "followup_questions": [],
            "eligibility_evaluation_id": elig_spoof["evaluation_id"],
            "eligibility_inputs_hash": elig_spoof["inputs_hash"],
        },
        headers=cand_headers,
    )
    assert r_sub_spoof.status_code == 400
    assert "resume" in r_sub_spoof.json()["detail"].lower()

    # Meanwhile, submitting to JOB-NO-CV without resume succeeds
    r_elig_opt = await client.post(
        f"/application-flow/jobs/{opt_job.job_id}/eligibility-check",
        json={"form_snapshot": form_no_doc, "followup_answers": [], "followup_questions": []},
        headers=cand_headers,
    )
    elig_opt = r_elig_opt.json()
    r_sub_opt = await client.post(
        "/applications/",
        json={
            "job_id": opt_job.job_id,
            "user_id": cand.id,
            "candidate_name": "Juan Dela Cruz",
            "candidate_email": "juan.req@example.com",
            "form_snapshot": form_no_doc,
            "followup_answers": [],
            "followup_questions": [],
            "eligibility_evaluation_id": elig_opt["evaluation_id"],
            "eligibility_inputs_hash": elig_opt["inputs_hash"],
        },
        headers=cand_headers,
    )
    assert r_sub_opt.status_code == 201

    # 2. Submit to JOB-MUST-CV WITH attached resume document -> succeeds and stores resume_url for HR
    resume_url = "/uploads/resumes/juan_cv.pdf"
    form_with_doc = _sample_form(
        "Juan Dela Cruz",
        "juan.req@example.com",
        documents=[{"type": "resume", "filename": "juan_cv.pdf", "url": resume_url}],
    )
    r_elig_with_doc = await client.post(
        f"/application-flow/jobs/{req_job.job_id}/eligibility-check",
        json={"form_snapshot": form_with_doc, "followup_answers": [], "followup_questions": []},
        headers=cand_headers,
    )
    assert r_elig_with_doc.status_code == 200
    elig_with = r_elig_with_doc.json()

    r_sub_ok = await client.post(
        "/applications/",
        json={
            "job_id": req_job.job_id,
            "user_id": cand.id,
            "candidate_name": "Juan Dela Cruz",
            "candidate_email": "juan.req@example.com",
            "form_snapshot": form_with_doc,
            "followup_answers": [],
            "followup_questions": [],
            "eligibility_evaluation_id": elig_with["evaluation_id"],
            "eligibility_inputs_hash": elig_with["inputs_hash"],
        },
        headers=cand_headers,
    )
    assert r_sub_ok.status_code == 201
    app_data = r_sub_ok.json()
    assert app_data["resume_url"] == resume_url

    # HR candidate profile view (GET /applications/{id}) sees resume_url
    r_hr_app = await client.get(f"/applications/{app_data['id']}", headers=hr_headers)
    assert r_hr_app.status_code == 200
    assert r_hr_app.json()["resume_url"] == resume_url

    # HR interview view helper attaches candidate_resume_url
    mock_interview = SimpleNamespace()
    app_row = (await db_session.execute(select(JobApplication).where(JobApplication.id == app_data["id"]))).scalar_one()
    interview_service._populate_candidate_info(mock_interview, app_override=app_row)
    assert getattr(mock_interview, "candidate_resume_url", None) == resume_url


@pytest.mark.asyncio
async def test_guest_send_rejects_missing_resume_on_required_job_and_accepts_with_resume(client, db_session):
    cand, cand_headers = await _seed_user(db_session, email="guest.req@example.com", fullname="Juan Dela Cruz")
    req_job = await _seed_job(db_session, job_id="JOB-GUEST-REQ", require_resume_upload=True)

    # Guest completes form WITHOUT uploading a resume
    await client.post("/guest/session")
    snap = _sample_form("Juan Dela Cruz", "guest.req@example.com", documents=[])
    await client.put(
        "/guest/draft",
        json={"flow_type": "specific_job", "selected_job_id": req_job.job_id, "form_snapshot": snap},
    )
    r_elig = await client.post(
        f"/guest/jobs/{req_job.job_id}/eligibility-check",
        json={"form_snapshot": snap, "followup_answers": [], "followup_questions": []},
    )
    assert r_elig.status_code == 200

    # Guest signs in and attaches draft
    r_attach = await client.post("/guest/attach", headers=cand_headers)
    assert r_attach.status_code == 200
    draft_id = r_attach.json()["id"]

    # Send must fail with 400 RESUME_REQUIRED
    r_send_fail = await client.post(f"/guest/drafts/{draft_id}/send", headers=cand_headers)
    assert r_send_fail.status_code == 400
    assert r_send_fail.json()["detail"]["code"] == "RESUME_REQUIRED"

    # Spoofed filename-only resume document without url/storage_path must also fail with 400 RESUME_REQUIRED
    snap_spoofed = _sample_form(
        "Juan Dela Cruz",
        "guest.req@example.com",
        documents=[{"type": "resume", "filename": "spoofed_only.pdf"}],
    )
    await client.put(
        f"/guest/drafts/{draft_id}",
        json={"form_snapshot": snap_spoofed},
        headers=cand_headers,
    )
    r_send_spoof = await client.post(f"/guest/drafts/{draft_id}/send", headers=cand_headers)
    assert r_send_spoof.status_code == 400
    assert r_send_spoof.json()["detail"]["code"] == "RESUME_REQUIRED"

    # Now upload/attach a resume onto the draft -> send succeeds
    snap_with_doc = _sample_form(
        "Juan Dela Cruz",
        "guest.req@example.com",
        documents=[{"type": "resume", "filename": "resume.pdf", "url": "/uploads/resumes/resume.pdf"}],
    )
    await client.put(
        f"/guest/drafts/{draft_id}",
        json={"form_snapshot": snap_with_doc},
        headers=cand_headers,
    )
    r_send_ok = await client.post(f"/guest/drafts/{draft_id}/send", headers=cand_headers)
    assert r_send_ok.status_code == 201
    created_app_id = r_send_ok.json()["id"]
    sent_app = (
        await db_session.execute(select(JobApplication).where(JobApplication.id == created_app_id))
    ).scalar_one()
    assert sent_app.resume_url == "/uploads/resumes/resume.pdf"


@pytest.mark.asyncio
async def test_extract_only_autofill_does_not_mutate_profile_and_reupload_and_discard(client, db_session):
    _, cand_headers = await _seed_user(db_session, email="maria@example.com", fullname="Maria Clara")
    await client.post("/applicant-profile/consent", json={"consent_given": True, "version": "v1"}, headers=cand_headers)

    # Pre-save a typed skill so we also test it's untouched
    await client.put(
        "/applicant-profile/me",
        json={
            "skills": [{"name": "Six Sigma", "proficiency": "Intermediate"}],
            "field_sources": {"skills": "typed"},
        },
        headers=cand_headers,
    )

    extraction_json = {
        "is_resume": True,
        "document_type": "resume",
        "personal": {
            "full_name": "Maria Clara",
            "email": "maria@example.com",
            "phone": "09179998888",
            "location": "Lipa, Batangas",
            "summary": "Industrial Engineer",
        },
        "education_entries": [
            {"level": "Bachelor's Degree", "degree_or_course": "BS IE", "institution": "BSU", "start_year": "2018", "end_year": "2022"}
        ],
        "work_experience_entries": [
            {"job_title": "QA Engineer", "company": "Tile Co", "start_date": "2022", "end_date": "2025"}
        ],
        "skills": ["ISO 9001", "CAD"],
        "certifications_trainings": [{"name": "BOSH", "issuer": "DOLE", "year": "2023", "kind": "training"}],
        "languages": [],
        "availability": {"start_availability": "Immediately", "work_setup": "Onsite"},
        "uncertain_fields": [],
    }
    norm_json = {
        "canonical_skills": ["ISO 9001", "CAD"],
        "skill_synonyms_map": {},
        "highest_education_level": 6,
        "highest_education_label": "Bachelor's degree",
        "normalized_education": [],
        "canonical_certifications": ["BOSH"],
        "education_needs_manual_review": False,
    }

    fake_client = MagicMock()
    fake_client.generate_content.side_effect = [
        _mock_gemini_response(extraction_json),
        _mock_gemini_response(norm_json),
    ]

    pdf_bytes = _make_pdf_bytes("Maria Clara\nmaria@example.com\nBS IE BSU\nQA Engineer Tile Co")
    with patch.object(gemini_service, "is_gemini_enabled", return_value=True), \
         patch.object(gemini_service, "get_gemini_client", return_value=fake_client):
        r_ext = await client.post(
            "/applicant-profile/autofill-from-resume",
            data={"extract_only": "true"},
            files={"file": ("maria_cv.pdf", io.BytesIO(pdf_bytes), "application/pdf")},
            headers=cand_headers,
        )

    assert r_ext.status_code == 200
    body = r_ext.json()
    assert body["autofill_ok"] is True
    assert body["resume_document"]["filename"] == "maria_cv.pdf"
    assert body["extracted_data"] is not None
    assert body["extracted_summary"]["education_count"] == 1
    assert body["extracted_summary"]["experience_count"] == 1
    assert body["extracted_summary"]["skills_count"] == 2

    # Nothing was written to profile (except attaching document)!
    prof = body["profile"]
    assert prof["education_entries"] == []
    assert prof["work_experience_entries"] == []
    assert [s["name"] for s in prof["skills"]] == ["Six Sigma"]
    assert prof["personal_info"]["phone"] == ""
    assert any(d.get("type") == "resume" and d.get("filename") == "maria_cv.pdf" for d in prof["documents"])

    # Re-uploading when Gemini fails -> friendly message and file still attached
    failing_client = MagicMock()
    failing_client.generate_content.side_effect = gemini_service.GeminiAllKeysExhaustedError("Exhausted")
    with patch.object(gemini_service, "is_gemini_enabled", return_value=True), \
         patch.object(gemini_service, "get_gemini_client", return_value=failing_client):
        r_fail = await client.post(
            "/applicant-profile/autofill-from-resume",
            data={"extract_only": "true"},
            files={"file": ("maria_cv_v2.pdf", io.BytesIO(pdf_bytes), "application/pdf")},
            headers=cand_headers,
        )
    assert r_fail.status_code == 200
    fail_body = r_fail.json()
    assert fail_body["autofill_ok"] is False
    assert fail_body["manual_fallback"] is True
    assert fail_body["resume_document"]["filename"] == "maria_cv_v2.pdf"

    # Re-uploading a valid readable file after decline/failure returns extracted_data again!
    fake_client2 = MagicMock()
    fake_client2.generate_content.side_effect = [
        _mock_gemini_response(extraction_json),
        _mock_gemini_response(norm_json),
    ]
    with patch.object(gemini_service, "is_gemini_enabled", return_value=True), \
         patch.object(gemini_service, "get_gemini_client", return_value=fake_client2):
        r_ext2 = await client.post(
            "/applicant-profile/autofill-from-resume",
            data={"extract_only": "true"},
            files={"file": ("maria_cv_v3.pdf", io.BytesIO(pdf_bytes), "application/pdf")},
            headers=cand_headers,
        )
    assert r_ext2.status_code == 200
    assert r_ext2.json()["autofill_ok"] is True
    assert r_ext2.json()["extracted_data"] is not None

    # Guest discard_extracted_data=true clears extracted_data while preserving resume attachment
    await client.post("/guest/session")
    await client.post("/guest/consent", json={"consent_given": True})
    fake_guest_client = MagicMock()
    fake_guest_client.generate_content.side_effect = [
        _mock_gemini_response(extraction_json),
        _mock_gemini_response(norm_json),
    ]
    with patch.object(gemini_service, "is_gemini_enabled", return_value=True), \
         patch.object(gemini_service, "get_gemini_client", return_value=fake_guest_client):
        r_g_up = await client.post(
            "/guest/upload",
            files={"file": ("maria_guest.pdf", io.BytesIO(pdf_bytes), "application/pdf")},
        )
    assert r_g_up.status_code == 200
    assert r_g_up.json()["extracted_data"] is not None
    # Guest form remains untouched until user chooses Fill in my form
    assert r_g_up.json()["session"]["form_snapshot"]["education_entries"] == []

    r_discard = await client.put("/guest/draft", json={"discard_extracted_data": True})
    assert r_discard.status_code == 200
    assert r_discard.json()["session"]["extracted_data"] is None
    assert r_discard.json()["session"]["resume_file_meta"]["filename"] == "maria_guest.pdf"

    # Empty extraction (nothing usable found) returns friendly manual fallback and leaves profile untouched
    empty_extraction_json = {
        "is_resume": True,
        "document_type": "resume",
        "personal": {},
        "education_entries": [],
        "work_experience_entries": [],
        "skills": [],
        "certifications_trainings": [],
        "languages": [],
        "availability": {},
        "uncertain_fields": [],
    }
    empty_norm_json = {
        "canonical_skills": [],
        "skill_synonyms_map": {},
        "highest_education_level": 0,
        "highest_education_label": "",
        "normalized_education": [],
        "canonical_certifications": [],
        "education_needs_manual_review": False,
    }
    fake_empty_client = MagicMock()
    fake_empty_client.generate_content.side_effect = [
        _mock_gemini_response(empty_extraction_json),
        _mock_gemini_response(empty_norm_json),
    ]
    with patch.object(gemini_service, "is_gemini_enabled", return_value=True), \
         patch.object(gemini_service, "get_gemini_client", return_value=fake_empty_client):
        r_empty = await client.post(
            "/applicant-profile/autofill-from-resume",
            data={"extract_only": "true"},
            files={"file": ("maria_blank_extract.pdf", io.BytesIO(pdf_bytes), "application/pdf")},
            headers=cand_headers,
        )
    assert r_empty.status_code == 200
    empty_body = r_empty.json()
    assert empty_body["autofill_ok"] is False
    assert empty_body["manual_fallback"] is True
    assert empty_body["error_category"] == "nothing_extracted"
    assert empty_body["extracted_data"] is None
    assert empty_body["resume_document"]["filename"] == "maria_blank_extract.pdf"
    assert [s["name"] for s in empty_body["profile"]["skills"]] == ["Six Sigma"]


@pytest.mark.asyncio
async def test_google_account_default_fullname_is_replaced_by_resume_extracted_name(client, db_session):
    _, cand_headers = await _seed_user(
        db_session,
        email="marvin.google@gmail.com",
        fullname="Marvin Fabricante",
    )
    await client.post(
        "/applicant-profile/consent",
        json={"consent_given": True, "version": "v1"},
        headers=cand_headers,
    )

    # 1. Initial load pre-populates Google account name as an untyped account default
    r_me = await client.get("/applicant-profile/me", headers=cand_headers)
    assert r_me.status_code == 200
    prof_init = r_me.json()
    assert prof_init["personal_info"]["full_name"] == "Marvin Fabricante"
    assert prof_init["account_fullname"] == "Marvin Fabricante"
    assert "personal.full_name" in prof_init["account_prefilled_fields"]
    assert "personal.full_name" not in prof_init["field_sources"]

    # 2. Pre-upload autosave echoing the Google default must NOT stamp personal.full_name as "typed"
    r_autosave = await client.put(
        "/applicant-profile/me",
        json={
            "personal_info": prof_init["personal_info"],
            "field_sources": prof_init["field_sources"],
            "draft_step": 1,
        },
        headers=cand_headers,
    )
    assert r_autosave.status_code == 200
    after_autosave = r_autosave.json()
    assert "personal.full_name" not in after_autosave["field_sources"]
    assert "personal.full_name" in after_autosave["account_prefilled_fields"]

    # 3. Uploading resume extracts full formal name from the resume (NOT Google display name)
    extraction_json = {
        "is_resume": True,
        "document_type": "resume",
        "personal": {
            "full_name": "Marvin Angeles Fabricante",
            "email": "marvin.google@gmail.com",
            "phone": "09171234567",
            "location": "Sto. Tomas, Batangas",
        },
        "education_entries": [],
        "work_experience_entries": [],
        "skills": ["Python"],
        "certifications_trainings": [],
        "languages": [],
        "availability": {},
        "uncertain_fields": [],
    }
    norm_json = {
        "canonical_skills": ["Python"],
        "skill_synonyms_map": {},
        "highest_education_level": 0,
        "highest_education_label": "",
        "normalized_education": [],
        "canonical_certifications": [],
        "education_needs_manual_review": False,
    }
    fake_client = MagicMock()
    fake_client.generate_content.side_effect = [
        _mock_gemini_response(extraction_json),
        _mock_gemini_response(norm_json),
    ]
    pdf_bytes = _make_pdf_bytes(
        "Marvin Angeles Fabricante\nmarvin.google@gmail.com\nSto. Tomas, Batangas\nPython"
    )
    with patch.object(gemini_service, "is_gemini_enabled", return_value=True), \
         patch.object(gemini_service, "get_gemini_client", return_value=fake_client):
        r_ext = await client.post(
            "/applicant-profile/autofill-from-resume",
            data={"extract_only": "true"},
            files={"file": ("marvin_cv.pdf", io.BytesIO(pdf_bytes), "application/pdf")},
            headers=cand_headers,
        )
    assert r_ext.status_code == 200
    body = r_ext.json()
    assert body["autofill_ok"] is True
    assert body["extracted_data"]["personal_info"]["full_name"] == "Marvin Angeles Fabricante"
    assert "personal.full_name" in body["profile"]["account_prefilled_fields"]
    assert "personal.full_name" not in body["profile"]["field_sources"]

    # 4. Also verify extract_only=false fills the resume's full name over the untyped Google default
    fake_client2 = MagicMock()
    fake_client2.generate_content.side_effect = [
        _mock_gemini_response(extraction_json),
        _mock_gemini_response(norm_json),
    ]
    with patch.object(gemini_service, "is_gemini_enabled", return_value=True), \
         patch.object(gemini_service, "get_gemini_client", return_value=fake_client2):
        r_auto = await client.post(
            "/applicant-profile/autofill-from-resume",
            data={"extract_only": "false"},
            files={"file": ("marvin_cv_2.pdf", io.BytesIO(pdf_bytes), "application/pdf")},
            headers=cand_headers,
        )
    assert r_auto.status_code == 200
    auto_body = r_auto.json()
    assert auto_body["profile"]["personal_info"]["full_name"] == "Marvin Angeles Fabricante"
    assert auto_body["profile"]["field_sources"]["personal.full_name"] == "filled_from_resume"
    assert "personal.full_name" not in auto_body["profile"]["account_prefilled_fields"]
