"""
Comprehensive Tests for Candidate Resume & Identity Ownership Validation
------------------------------------------------------------------------
Covers:
- Deterministic name matching (exact, middle names, initials, comma inversion,
  accents, honorifics/suffixes, compound Filipino surnames, clear mismatches)
- Gemini semantic verification for ambiguous variations & mismatch confirmation
- Safe handling of ambiguous results and Gemini API failures
- Server-side enforcement across all candidate upload & submission endpoints:
  * POST /applicant-profile/autofill-from-resume
  * POST /applicant-profile/documents (doc_type="resume")
  * PUT  /applicant-profile/me
  * POST /candidate/parse-resume (candidate blocked, HR allowed)
  * POST /resumes/upload
  * POST /applications/
(100% Mocked Gemini — Zero Live API Calls)
"""

from __future__ import annotations

import io
import json
from unittest.mock import AsyncMock, MagicMock, patch
import pytest
from sqlalchemy import select

from app.models.candidate import Candidate
from app.models.hr import HR
from app.models.job_description import JobDescription, JobType
from app.models.notification import Notification
from app.services import gemini_service, resume_ownership_service
from app.utils.auth import create_access_token, hash_password


def _mock_gemini_response(payload_obj: dict) -> gemini_service.GeminiResponse:
    return gemini_service.GeminiResponse(
        text=json.dumps(payload_obj),
        model="gemini-3.5-flash-lite",
        key_label="key#1 (fp:deadbeef)",
        attempts=1,
        rotations=0,
        latency_ms=28.0,
        finish_reason="STOP",
        usage={"promptTokenCount": 60, "candidatesTokenCount": 40, "totalTokenCount": 100},
    )


async def _create_candidate(db_session, email: str, fullname: str, phone: str = "") -> tuple[Candidate, dict]:
    user = Candidate(
        fullname=fullname,
        email=email,
        password=hash_password("Pass1234!"),
        role="CANDIDATE",
        phone=phone or None,
    )
    db_session.add(user)
    await db_session.commit()
    await db_session.refresh(user)
    token = create_access_token({"sub": user.email, "role": "CANDIDATE", "id": user.id})
    return user, {"Authorization": f"Bearer {token}"}


async def _create_hr(db_session, email: str, fullname: str) -> tuple[HR, dict]:
    user = HR(
        fullname=fullname,
        email=email,
        password=hash_password("Pass1234!"),
        role="HR",
        company_name="Mariwasa",
        department="Human Resources",
        position="Recruiter",
    )
    db_session.add(user)
    await db_session.commit()
    await db_session.refresh(user)
    token = create_access_token({"sub": user.email, "role": "HR", "id": user.id})
    return user, {"Authorization": f"Bearer {token}"}


@pytest.fixture(autouse=True)
def _clear_gemini_cache():
    gemini_service.clear_gemini_service_cache()
    yield
    gemini_service.clear_gemini_service_cache()


# ---------------------------------------------------------------------------
# 1. Deterministic Name Matching Unit Tests
# ---------------------------------------------------------------------------

@pytest.mark.parametrize(
    "registered,candidate",
    [
        ("Marvin Fabricante", "Marvin Fabricante"),
        ("Marvin Fabricante", "MARVIN FABRICANTE"),
        ("Marvin Fabricante", "Fabricante, Marvin"),
        ("Marvin Fabricante", "Marvin A. Fabricante"),
        ("Marvin Fabricante", "Marvin Antonio Fabricante"),
        ("Marvin Antonio Fabricante", "Marvin Fabricante"),
        ("Marvin A. Fabricante", "Marvin Antonio Fabricante"),
        ("Marvin Fabricante", "Engr. Marvin A. Fabricante, Jr."),
        ("Juan Dela Cruz", "Juan De La Cruz"),
        ("José Peña", "Jose Pena"),
        ("Maria Clara Santos", "Ma. Clara Santos"),
        ("Marvin Fabricante", "Marvin Fabricant"),  # minor typo
    ],
)
def test_deterministic_name_variations_match(registered, candidate):
    verdict, conf, _ = resume_ownership_service.compare_names_deterministic(registered, candidate)
    assert verdict == "match", f"Expected match for {registered!r} vs {candidate!r}, got {verdict}"
    assert conf >= 0.88


@pytest.mark.parametrize(
    "registered,candidate",
    [
        ("Marvin Fabricante", "Sheena Policarpio"),
        ("Marvin Fabricante", "Juan Dela Cruz"),
        ("Ana Reyes", "Carlos Mendoza"),
    ],
)
def test_deterministic_clear_mismatches(registered, candidate):
    verdict, conf, _ = resume_ownership_service.compare_names_deterministic(registered, candidate)
    assert verdict == "mismatch", f"Expected mismatch for {registered!r} vs {candidate!r}, got {verdict}"
    assert conf >= 0.85


@pytest.mark.parametrize(
    "registered,candidate",
    [
        ("Marvin Fabricante", "M. Fabricante"),
        ("Marvin Fabricante", "Marv Fabricante"),
        ("Marvin Fabricante", "Marvin Santos"),
        ("Marvin Fabricante", ""),
        ("Marvin A. Fabricante", "Marvin B. Fabricante"),
    ],
)
def test_deterministic_ambiguous_cases(registered, candidate):
    verdict, _, _ = resume_ownership_service.compare_names_deterministic(registered, candidate)
    assert verdict == "ambiguous", f"Expected ambiguous for {registered!r} vs {candidate!r}, got {verdict}"


# ---------------------------------------------------------------------------
# 2. Gemini-Enhanced Ownership Validation & Failure Handling
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_gemini_verifies_nickname_variation_as_match():
    fake_client = MagicMock()
    fake_client.generate_content.return_value = _mock_gemini_response(
        {
            "verdict": "match",
            "confidence": 0.93,
            "extracted_owner_name": "Marv Fabricante",
            "extracted_email": "marvin@example.com",
            "extracted_phone": "",
            "reasoning": "Common nickname 'Marv' with matching surname 'Fabricante' and registered email.",
            "matched_signals": ["surname:Fabricante", "nickname:Marv->Marvin", "email:marvin@example.com"],
            "mismatch_signals": [],
        }
    )
    with patch.object(gemini_service, "is_gemini_enabled", return_value=True), \
         patch.object(gemini_service, "get_gemini_client", return_value=fake_client):
        res = await resume_ownership_service.validate_resume_ownership(
            registered_name="Marvin Fabricante",
            registered_email="marvin@example.com",
            extracted_name="Marv Fabricante",
            extracted_email="marvin@example.com",
            raw_text="Marv Fabricante\nEmail: marvin@example.com\nSoftware Engineer\nSkills: Python, FastAPI",
        )
    assert res.allowed is True
    assert res.status == "verified"
    assert res.source == "gemini"


@pytest.mark.asyncio
async def test_gemini_confirms_clear_mismatch_for_other_person():
    fake_client = MagicMock()
    fake_client.generate_content.return_value = _mock_gemini_response(
        {
            "verdict": "mismatch",
            "confidence": 0.98,
            "extracted_owner_name": "Sheena Policarpio",
            "extracted_email": "sheena.p@gmail.com",
            "extracted_phone": "",
            "reasoning": "Resume clearly belongs to Sheena Policarpio, not Marvin Fabricante.",
            "matched_signals": [],
            "mismatch_signals": ["name:Sheena Policarpio vs Marvin Fabricante"],
        }
    )
    with patch.object(gemini_service, "is_gemini_enabled", return_value=True), \
         patch.object(gemini_service, "get_gemini_client", return_value=fake_client):
        res = await resume_ownership_service.validate_resume_ownership(
            registered_name="Marvin Fabricante",
            registered_email="marvin@example.com",
            extracted_name="Sheena Policarpio",
            raw_text="Sheena Policarpio\nHR Specialist\nEmail: sheena.p@gmail.com",
        )
    assert res.allowed is False
    assert res.status == "mismatch"
    assert res.error_code == "RESUME_OWNERSHIP_MISMATCH"
    assert "Sheena Policarpio" in res.user_message
    assert "Marvin Fabricante" in res.user_message


@pytest.mark.asyncio
async def test_gemini_failure_still_rejects_clear_mismatch_and_handles_ambiguity_safely():
    failing_client = MagicMock()
    failing_client.generate_content.side_effect = gemini_service.GeminiAllKeysExhaustedError("Keys exhausted")

    with patch.object(gemini_service, "is_gemini_enabled", return_value=True), \
         patch.object(gemini_service, "get_gemini_client", return_value=failing_client):
        # 1. Clear mismatch is STILL rejected even when Gemini fails
        mismatch_res = await resume_ownership_service.validate_resume_ownership(
            registered_name="Marvin Fabricante",
            registered_email="marvin@example.com",
            extracted_name="Sheena Policarpio",
            raw_text="Sheena Policarpio\nAccountant",
        )
        assert mismatch_res.allowed is False
        assert mismatch_res.status == "mismatch"
        assert mismatch_res.error_code == "RESUME_OWNERSHIP_MISMATCH"

        # 2. Ambiguous name (with matching email) when Gemini fails -> verification_unavailable
        unavail_res = await resume_ownership_service.validate_resume_ownership(
            registered_name="Marvin Fabricante",
            registered_email="marvin@example.com",
            extracted_name="M. Fabricante",
            extracted_email="marvin@example.com",
            raw_text="M. Fabricante\nEmail: marvin@example.com\nTechnician",
        )
        assert unavail_res.allowed is False
        assert unavail_res.status == "verification_unavailable"
        assert unavail_res.error_code == "OWNERSHIP_VERIFICATION_UNAVAILABLE"

        # 3. Clear match (name + registered email) still succeeds with 0 Gemini calls
        match_res = await resume_ownership_service.validate_resume_ownership(
            registered_name="Marvin Fabricante",
            registered_email="marvin@example.com",
            extracted_name="Marvin A. Fabricante",
            extracted_email="marvin@example.com",
            raw_text="Marvin A. Fabricante\nEmail: marvin@example.com\nSoftware Engineer",
        )
        assert match_res.allowed is True
        assert match_res.status == "verified"
        assert match_res.source == "deterministic"

        # 4. Matching name but missing/different registered email -> rejected as mismatch
        missing_email_res = await resume_ownership_service.validate_resume_ownership(
            registered_name="Marvin Fabricante",
            registered_email="marvin@example.com",
            extracted_name="Marvin Fabricante",
            extracted_email="other@gmail.com",
            raw_text="Marvin Fabricante\nEmail: other@gmail.com\nSoftware Engineer",
        )
        assert missing_email_res.allowed is False
        assert missing_email_res.status == "mismatch"
        assert "marvin@example.com" in missing_email_res.user_message


# ---------------------------------------------------------------------------
# 3. End-to-End API Enforcement Tests
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_autofill_rejects_other_persons_resume_and_does_not_store_or_attach(client, db_session):
    _, headers = await _create_candidate(db_session, "marvin@example.com", "Marvin Fabricante")

    await client.post(
        "/applicant-profile/consent",
        json={"consent_given": True, "version": "v1"},
        headers=headers,
    )

    sheena_resume = (
        b"Sheena Policarpio\n"
        b"Email: sheena.policarpio@gmail.com\n"
        b"Education: BS Accountancy - University of Batangas (2017-2021)\n"
        b"Experience: Senior Accountant at ABC Corp (2021-2025)\n"
        b"Skills: Financial Reporting, SAP, Excel\n"
    )

    extraction_json = {
        "is_resume": True,
        "document_type": "resume",
        "personal": {
            "full_name": "Sheena Policarpio",
            "email": "sheena.policarpio@gmail.com",
            "phone": "09179998877",
            "location": "Batangas City",
        },
        "education_entries": [],
        "work_experience_entries": [],
        "skills": ["Financial Reporting", "SAP"],
        "certifications_trainings": [],
        "languages": [],
        "availability": {},
        "uncertain_fields": [],
    }
    ownership_json = {
        "verdict": "mismatch",
        "confidence": 0.99,
        "extracted_owner_name": "Sheena Policarpio",
        "extracted_email": "sheena.policarpio@gmail.com",
        "extracted_phone": "09179998877",
        "reasoning": "Belongs to Sheena Policarpio, not Marvin Fabricante.",
        "matched_signals": [],
        "mismatch_signals": ["name_mismatch"],
    }

    fake_client = MagicMock()
    fake_client.generate_content.side_effect = [
        _mock_gemini_response(extraction_json),
        _mock_gemini_response(ownership_json),
    ]

    with patch.object(gemini_service, "is_gemini_enabled", return_value=True), \
         patch.object(gemini_service, "get_gemini_client", return_value=fake_client), \
         patch("app.services.structured_profile_service._store_uploaded_document", new_callable=AsyncMock) as mock_store:
        resp = await client.post(
            "/applicant-profile/autofill-from-resume",
            files={"file": ("sheena_resume.txt", io.BytesIO(sheena_resume), "text/plain")},
            headers=headers,
        )

    assert resp.status_code == 422
    detail = resp.json()["detail"]
    assert "Sheena Policarpio" in detail
    assert "Marvin Fabricante" in detail
    # Must NEVER store the rejected file
    mock_store.assert_not_called()

    # Profile must remain clean with 0 attached documents
    prof_resp = await client.get("/applicant-profile/me", headers=headers)
    assert prof_resp.status_code == 200
    assert prof_resp.json()["documents"] == []


@pytest.mark.asyncio
async def test_autofill_accepts_own_resume_with_middle_initial(client, db_session):
    _, headers = await _create_candidate(db_session, "marvin.ok@example.com", "Marvin Fabricante")

    await client.post(
        "/applicant-profile/consent",
        json={"consent_given": True, "version": "v1"},
        headers=headers,
    )

    marvin_resume = (
        b"Marvin A. Fabricante\n"
        b"Email: marvin.ok@example.com\n"
        b"Education: BS Computer Science (2018-2022)\n"
        b"Experience: Software Engineer at Tech Corp (2022-2025)\n"
        b"Skills: Python, FastAPI, React\n"
    )
    extraction_json = {
        "is_resume": True,
        "document_type": "resume",
        "personal": {
            "full_name": "Marvin A. Fabricante",
            "email": "marvin.ok@example.com",
            "phone": "09171234567",
            "location": "Sto. Tomas, Batangas",
        },
        "education_entries": [],
        "work_experience_entries": [],
        "skills": ["Python", "FastAPI"],
        "certifications_trainings": [],
        "languages": [],
        "availability": {},
        "uncertain_fields": [],
    }
    norm_json = {
        "canonical_skills": ["Python", "FastAPI"],
        "skill_synonyms_map": {},
        "highest_education_level": 6,
        "highest_education_label": "Bachelor's degree",
        "normalized_education": [],
        "canonical_certifications": [],
        "education_needs_manual_review": False,
    }
    fake_client = MagicMock()
    fake_client.generate_content.side_effect = [
        _mock_gemini_response(extraction_json),
        _mock_gemini_response(norm_json),
    ]

    with patch.object(gemini_service, "is_gemini_enabled", return_value=True), \
         patch.object(gemini_service, "get_gemini_client", return_value=fake_client), \
         patch(
             "app.services.structured_profile_service._store_uploaded_document",
             new_callable=AsyncMock,
             return_value=("/uploads/resumes/marvin.txt", None),
         ):
        resp = await client.post(
            "/applicant-profile/autofill-from-resume",
            files={"file": ("marvin_resume.txt", io.BytesIO(marvin_resume), "text/plain")},
            headers=headers,
        )

    assert resp.status_code == 200
    body = resp.json()
    assert body["ok"] is True
    assert body["autofill_ok"] is True
    assert body["resume_document"] is not None
    assert len(body["profile"]["documents"]) == 1


@pytest.mark.asyncio
async def test_autofill_ambiguous_resume_does_not_attach_or_falsely_accuse(client, db_session):
    _, headers = await _create_candidate(db_session, "marvin.ambig@example.com", "Marvin Fabricante")

    await client.post(
        "/applicant-profile/consent",
        json={"consent_given": True, "version": "v1"},
        headers=headers,
    )

    nameless_resume = (
        b"Email: marvin.ambig@example.com\n"
        b"Summary: Experienced plant technician with 5 years in manufacturing.\n"
        b"Skills: Preventive Maintenance, Troubleshooting, PLC\n"
    )
    extraction_json = {
        "is_resume": True,
        "document_type": "resume",
        "personal": {"full_name": "", "email": "marvin.ambig@example.com", "phone": ""},
        "education_entries": [],
        "work_experience_entries": [],
        "skills": ["Preventive Maintenance"],
        "certifications_trainings": [],
        "languages": [],
        "availability": {},
        "uncertain_fields": ["personal.full_name"],
    }
    ownership_json = {
        "verdict": "ambiguous",
        "confidence": 0.3,
        "extracted_owner_name": "",
        "extracted_email": "",
        "extracted_phone": "",
        "reasoning": "No candidate name found in resume.",
        "matched_signals": [],
        "mismatch_signals": [],
    }
    fake_client = MagicMock()
    fake_client.generate_content.side_effect = [
        _mock_gemini_response(extraction_json),
        _mock_gemini_response(ownership_json),
    ]

    with patch.object(gemini_service, "is_gemini_enabled", return_value=True), \
         patch.object(gemini_service, "get_gemini_client", return_value=fake_client), \
         patch("app.services.structured_profile_service._store_uploaded_document", new_callable=AsyncMock) as mock_store:
        resp = await client.post(
            "/applicant-profile/autofill-from-resume",
            files={"file": ("nameless.txt", io.BytesIO(nameless_resume), "text/plain")},
            headers=headers,
        )

    assert resp.status_code == 200
    body = resp.json()
    assert body["ok"] is False
    assert body["error_category"] == "ownership_ambiguous"
    assert body["resume_document"] is None
    assert body["profile"]["documents"] == []
    mock_store.assert_not_called()


@pytest.mark.asyncio
async def test_supporting_resume_document_upload_rejects_other_person(client, db_session):
    _, headers = await _create_candidate(db_session, "russfabricante@gmail.com", "Russ Fabricante")

    other_resume = (
        b"Caselyn Parayaoan\n"
        b"Email: caselyn.parayaoan@gmail.com\n"
        b"Education: BS Accountancy - Batangas State University (2018-2022)\n"
        b"Work Experience: Accountant at XYZ Corp (2022-2025)\n"
        b"Skills: Excel, Auditing, Financial Reporting\n"
    )
    with patch.object(gemini_service, "is_gemini_enabled", return_value=False):
        # 1. Uploaded with doc_type="resume" -> rejected
        resp_res = await client.post(
            "/applicant-profile/documents",
            data={"doc_type": "resume"},
            files={"file": ("Caselyn_Parayaoan_Resume.txt", io.BytesIO(other_resume), "text/plain")},
            headers=headers,
        )
        assert resp_res.status_code == 422
        assert "russfabricante@gmail.com" in resp_res.json()["detail"]

        # 2. Uploaded with doc_type="other" ("Other Supporting Document" bypass attempt!) -> STILL rejected!
        resp_other = await client.post(
            "/applicant-profile/documents",
            data={"doc_type": "other"},
            files={"file": ("Caselyn_Parayaoan_Resume.txt", io.BytesIO(other_resume), "text/plain")},
            headers=headers,
        )
        assert resp_other.status_code == 422
        assert "russfabricante@gmail.com" in resp_other.json()["detail"]

    # Confirm 0 documents were saved to the profile
    prof = await client.get("/applicant-profile/me", headers=headers)
    assert prof.status_code == 200
    assert prof.json()["documents"] == []


@pytest.mark.asyncio
async def test_profile_update_rejects_other_persons_full_name(client, db_session):
    _, headers = await _create_candidate(db_session, "marvin.prof@example.com", "Marvin Fabricante")

    with patch.object(gemini_service, "is_gemini_enabled", return_value=False):
        r_bad = await client.put(
            "/applicant-profile/me",
            json={"personal_info": {"full_name": "Sheena Policarpio"}},
            headers=headers,
        )
        assert r_bad.status_code == 422
        assert "Marvin Fabricante" in r_bad.json()["detail"]

        r_ok = await client.put(
            "/applicant-profile/me",
            json={"personal_info": {"full_name": "Marvin A. Fabricante"}},
            headers=headers,
        )
        assert r_ok.status_code == 200
        assert r_ok.json()["personal_info"]["full_name"] == "Marvin A. Fabricante"


@pytest.mark.asyncio
async def test_parse_resume_blocks_candidate_mismatch_but_allows_hr(client, db_session):
    _, cand_headers = await _create_candidate(db_session, "marvin.parse@example.com", "Marvin Fabricante")
    _, hr_headers = await _create_hr(db_session, "hr.staff@example.com", "HR Recruiter")

    sheena_resume = (
        b"Sheena Policarpio\n"
        b"Email: sheena.policarpio@gmail.com\n"
        b"Phone: 09171112233\n"
        b"Objective: Seeking an accounting role.\n"
        b"Education: BS Accountancy - Batangas State University (2018-2022)\n"
        b"Work Experience: Accounting Associate at Mariwasa (2022-2025)\n"
        b"Skills: Financial Reporting, Tax Compliance, SAP, Excel\n"
    )
    fake_extracted = {
        "is_valid_resume": True,
        "fullname": "Sheena Policarpio",
        "email": "sheena.policarpio@gmail.com",
        "phone": "09171112233",
        "skills": ["Financial Reporting", "SAP"],
        "raw_text": sheena_resume.decode("utf-8"),
    }

    with patch("app.services.resume_service.process_resume", return_value=fake_extracted), \
         patch.object(gemini_service, "is_gemini_enabled", return_value=False), \
         patch("app.utils.supabase_storage.upload_resume", new_callable=AsyncMock) as mock_sb_upload:
        # Candidate uploading someone else's resume -> 422, no upload, no HR notification
        r_cand = await client.post(
            "/candidate/parse-resume",
            files={"file": ("sheena_resume.txt", io.BytesIO(sheena_resume), "text/plain")},
            headers=cand_headers,
        )
        assert r_cand.status_code == 422
        assert "Sheena Policarpio" in r_cand.json()["detail"]
        mock_sb_upload.assert_not_called()

        notif_res = await db_session.execute(select(Notification))
        assert notif_res.scalars().all() == []

        # HR uploading physical resume of Sheena Policarpio -> allowed (200)
        mock_sb_upload.return_value = {
            "public_url": "https://example.supabase.co/storage/v1/object/public/resumes/sheena.txt",
            "storage_path": "resumes/sheena.txt",
            "filename": "sheena.txt",
        }
        r_hr = await client.post(
            "/candidate/parse-resume",
            files={"file": ("sheena_resume.txt", io.BytesIO(sheena_resume), "text/plain")},
            headers=hr_headers,
        )
        assert r_hr.status_code == 200
        assert r_hr.json()["fullname"] == "Sheena Policarpio"


@pytest.mark.asyncio
async def test_direct_application_api_blocks_impersonated_candidate_name(client, db_session):
    _, cand_headers = await _create_candidate(db_session, "marvin.app@example.com", "Marvin Fabricante")
    job = JobDescription(
        job_id="JOB-OWN-1",
        job_title="Software Engineer",
        department="IT",
        job_type=JobType.FULL_TIME,
        location="Sto. Tomas, Batangas",
        description="Build web applications",
        is_active=True,
    )
    db_session.add(job)
    await db_session.commit()
    await db_session.refresh(job)

    with patch.object(gemini_service, "is_gemini_enabled", return_value=False):
        resp = await client.post(
            "/applications/",
            json={
                "job_id": str(job.id),
                "candidate_name": "Sheena Policarpio",
                "candidate_email": "sheena.policarpio@gmail.com",
                "phone": "09171234567",
                "location": "Batangas",
                "skills": ["Python"],
            },
            headers=cand_headers,
        )
    assert resp.status_code == 422
    assert "Marvin Fabricante" in resp.json()["detail"]


@pytest.mark.asyncio
async def test_realtime_account_sync_and_clear_documents_on_new_job_application(client, db_session):
    from app.models.applicant_profile import ApplicantProfile

    cand, headers = await _create_candidate(
        db_session,
        "russfabricante@gmail.com",
        "Marvin Fabricante",
        phone="09171234567",
    )
    # Seed stale mismatched name + previously attached document on ApplicantProfile
    stale_profile = ApplicantProfile(
        user_id=cand.id,
        personal_info={"full_name": "Sheena May V. Policarpio", "phone": ""},
        documents=[{"type": "other", "filename": "Caselyn_Parayaoan_Resume.pdf", "url": "/uploads/old.pdf"}],
        field_sources={"personal.full_name": "filled_from_resume"},
        draft_step=7,
    )
    job = JobDescription(
        job_id="JOB-FRESH-1",
        job_title="Junior Full-Stack Developer",
        department="IT",
        job_type=JobType.FULL_TIME,
        location="Sto. Tomas, Batangas",
        description="Full stack dev",
        is_active=True,
    )
    db_session.add_all([stale_profile, job])
    await db_session.commit()
    await db_session.refresh(job)

    # 1. GET /applicant-profile/me immediately replaces stale mismatched name with live account name & phone
    r_me = await client.get("/applicant-profile/me", headers=headers)
    assert r_me.status_code == 200
    me_data = r_me.json()
    assert me_data["personal_info"]["full_name"] == "Marvin Fabricante"
    assert me_data["personal_info"]["contact_email"] == "russfabricante@gmail.com"
    assert me_data["personal_info"]["phone"] == "09171234567"
    assert "personal.full_name" not in me_data["field_sources"]

    # 2. Starting a new job application returns empty documents [] and draft_step == 1
    r_start = await client.post(f"/application-flow/jobs/{job.id}/start", headers=headers)
    assert r_start.status_code == 200
    start_prof = r_start.json()["profile"]
    assert start_prof["documents"] == []
    assert start_prof["draft_step"] == 1
    assert start_prof["personal_info"]["full_name"] == "Marvin Fabricante"

    # 3. Updating Account Settings (including Complete Address) syncs immediately to ApplicantProfile & GET /candidate/profile
    r_upd = await client.put(
        f"/candidate/profile/{cand.id}",
        json={
            "fullname": "Marvin A. Fabricante",
            "phone": "09189990000",
            "location": "Sto. Tomas, Batangas",
            "address": "123 Maharlika Highway, Brgy. San Antonio, Sto. Tomas, Batangas",
        },
        headers=headers,
    )
    assert r_upd.status_code == 200
    assert r_upd.json()["address"] == "123 Maharlika Highway, Brgy. San Antonio, Sto. Tomas, Batangas"
    r_me2 = await client.get("/applicant-profile/me", headers=headers)
    assert r_me2.status_code == 200
    assert r_me2.json()["personal_info"]["full_name"] == "Marvin A. Fabricante"
    assert r_me2.json()["personal_info"]["phone"] == "09189990000"
    assert r_me2.json()["personal_info"]["location"] == "Sto. Tomas, Batangas"
    assert r_me2.json()["personal_info"]["address"] == "123 Maharlika Highway, Brgy. San Antonio, Sto. Tomas, Batangas"
    r_prof_get = await client.get(f"/candidate/profile/{cand.id}", headers=headers)
    assert r_prof_get.status_code == 200
    assert r_prof_get.json()["address"] == "123 Maharlika Highway, Brgy. San Antonio, Sto. Tomas, Batangas"

