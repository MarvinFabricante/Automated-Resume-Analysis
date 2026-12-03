"""
Phase 2 Backend Tests: Structured 8-Step Application Form, Optional Resume Auto-Fill,
Consent Gate, Non-Overwrite of Typed Input, Uncertain Field Highlighting & Manual Fallback.
(100% Mocked Gemini — Zero Live API Calls)
"""

from __future__ import annotations

import io
import json
from unittest.mock import MagicMock, patch
import pytest

from app.models.candidate import Candidate
from app.services import gemini_service
from app.utils.auth import create_access_token, hash_password


def _mock_gemini_response(payload_obj: dict) -> gemini_service.GeminiResponse:
    return gemini_service.GeminiResponse(
        text=json.dumps(payload_obj),
        model="gemini-3.5-flash-lite",
        key_label="key#1 (fp:deadbeef)",
        attempts=1,
        rotations=0,
        latency_ms=35.0,
        finish_reason="STOP",
        usage={"promptTokenCount": 70, "candidatesTokenCount": 55, "totalTokenCount": 125},
    )


async def _create_candidate_and_headers(db_session, email: str, fullname: str = "") -> tuple[Candidate, dict]:
    user = Candidate(
        fullname=fullname or "Applicant User",
        email=email,
        password=hash_password("Pass1234!"),
        role="CANDIDATE",
    )
    db_session.add(user)
    await db_session.commit()
    await db_session.refresh(user)
    token = create_access_token({"sub": user.email, "role": "CANDIDATE", "id": user.id})
    return user, {"Authorization": f"Bearer {token}"}


@pytest.fixture(autouse=True)
def _clear_cache():
    gemini_service.clear_gemini_service_cache()
    yield
    gemini_service.clear_gemini_service_cache()


@pytest.mark.asyncio
async def test_manual_8_step_form_autosave_works_without_any_resume(client, db_session):
    _, headers = await _create_candidate_and_headers(db_session, "noresume@example.com", "Carlo Ramos")

    # Initial GET creates clean 8-step profile bound to login email
    r_init = await client.get("/applicant-profile/me", headers=headers)
    assert r_init.status_code == 200
    init_data = r_init.json()
    assert init_data["account_email"] == "noresume@example.com"
    assert init_data["documents"] == []

    # Autosave manual 8-step entries with zero resume uploaded
    manual_payload = {
        "personal_info": {
            "full_name": "Carlo Ramos",
            "contact_email": "spoofed@other.com",  # Must NOT overwrite login email
            "phone": "09171112233",
            "location": "Sto. Tomas, Batangas",
            "summary": "Warehouse & inventory associate.",
        },
        "education_entries": [
            {
                "level": "Vocational / TESDA",
                "degree_or_course": "Forklift Operation NC II",
                "institution": "TESDA Batangas",
                "start_year": "2022",
                "end_year": "2023",
            }
        ],
        "work_experience_entries": [],
        "skills": [{"name": "Inventory Control", "proficiency": "Intermediate"}],
        "certifications_trainings": [
            {"name": "TESDA Forklift NC II", "issuer": "TESDA", "year": "2023", "kind": "certification"}
        ],
        "languages": [{"language": "Filipino", "proficiency": "Native / Bilingual"}],
        "availability": {"start_availability": "Immediately", "work_setup": "Onsite"},
        "draft_step": 8,
        "confirmed_details_correct": True,
    }
    r_put = await client.put("/applicant-profile/me", json=manual_payload, headers=headers)
    assert r_put.status_code == 200
    saved = r_put.json()

    assert saved["personal_info"]["contact_email"] == "noresume@example.com"
    assert saved["personal_info"]["phone"] == "09171112233"
    assert saved["field_sources"]["personal.phone"] == "typed"
    assert saved["field_sources"]["education_entries"] == "typed"
    assert saved["field_sources"]["skills"] == "typed"
    assert saved["field_sources"]["_confirmed_details_correct"] == "confirmed"
    assert saved["draft_step"] == 8


@pytest.mark.asyncio
async def test_resume_autofill_requires_consent_marks_provenance_highlights_uncertain_and_never_overwrites_typed(
    client, db_session
):
    _, headers = await _create_candidate_and_headers(db_session, "typedguard@example.com", "Maria Clara")

    resume_bytes = (
        b"Maria Clara\nEmail: typedguard@example.com\n"
        b"Education: BS Industrial Engineering - Batangas State University (2018-2022)\n"
        b"Work Experience: QA Analyst at Ceramic Works Inc. (2022-2025)\n"
        b"Skills: ISO 9001, Statistical Process Control\n"
    )

    # 1. Uploading before recording AI consent is rejected cleanly with 0 Gemini calls
    fake_client = MagicMock()
    with patch.object(gemini_service, "get_gemini_client", return_value=fake_client):
        r_no_consent = await client.post(
            "/applicant-profile/autofill-from-resume",
            files={"file": ("resume.txt", io.BytesIO(resume_bytes), "text/plain")},
            headers=headers,
        )
    assert r_no_consent.status_code == 400
    assert "consent" in r_no_consent.json()["detail"].lower()
    assert fake_client.generate_content.call_count == 0

    # 2. Applicant types City/Province and one Skill BEFORE uploading resume
    await client.put(
        "/applicant-profile/me",
        json={
            "personal_info": {"full_name": "Maria Clara", "location": "Quezon City"},
            "skills": [{"name": "Six Sigma Yellow Belt", "proficiency": "Advanced"}],
            "field_sources": {"personal.location": "typed", "skills": "typed"},
        },
        headers=headers,
    )

    # 3. Record AI-processing consent via modal endpoint
    r_consent = await client.post(
        "/applicant-profile/consent",
        json={"consent_given": True, "version": "v1"},
        headers=headers,
    )
    assert r_consent.status_code == 200
    assert r_consent.json()["ai_consent_given"] is True

    # 4. Run optional resume auto-fill (phone is missing/uncertain in resume; location & skills differ)
    extraction_json = {
        "is_resume": True,
        "document_type": "resume",
        "personal": {
            "full_name": "Maria Clara",
            "email": "different@gmail.com",
            "phone": "",  # Missing -> must stay blank and be highlighted in uncertain_fields!
            "location": "Lipa City, Batangas",  # Must NOT overwrite typed "Quezon City"!
            "address": "Brgy. San Carlos",
            "summary": "Industrial engineer focused on QA.",
        },
        "education_entries": [
            {
                "level": "Bachelor's Degree",
                "degree_or_course": "BS Industrial Engineering",
                "institution": "Batangas State University",
                "start_year": "2018",
                "end_year": "2022",
            }
        ],
        "work_experience_entries": [
            {
                "job_title": "QA Analyst",
                "company": "Ceramic Works Inc.",
                "start_date": "2022-01",
                "end_date": "2025-01",
                "duration_months": 36,
                "responsibilities": ["Inspected tile batches"],
            }
        ],
        "skills": ["ISO 9001", "Statistical Process Control"],
        "certifications_trainings": [],
        "languages": [{"language": "English", "proficiency": "Fluent"}],
        "availability": {"start_availability": "Within 2 weeks", "work_setup": "Onsite"},
        "uncertain_fields": ["personal.phone"],
    }
    normalization_json = {
        "canonical_skills": ["ISO 9001", "Statistical Process Control"],
        "skill_synonyms_map": {},
        "highest_education_level": 6,
        "highest_education_label": "Bachelor's degree",
        "normalized_education": [],
        "canonical_certifications": [],
        "education_needs_manual_review": False,
    }
    fake_client.generate_content.side_effect = [
        _mock_gemini_response(extraction_json),
        _mock_gemini_response(normalization_json),
    ]

    with patch.object(gemini_service, "is_gemini_enabled", return_value=True), \
         patch.object(gemini_service, "get_gemini_client", return_value=fake_client):
        r_auto = await client.post(
            "/applicant-profile/autofill-from-resume",
            files={"file": ("resume.txt", io.BytesIO(resume_bytes), "text/plain")},
            headers=headers,
        )

    assert r_auto.status_code == 200
    body = r_auto.json()
    assert body["ok"] is True
    assert body["autofill_ok"] is True

    prof = body["profile"]
    # Typed inputs were NEVER overwritten
    assert prof["personal_info"]["location"] == "Quezon City"
    assert [s["name"] for s in prof["skills"]] == ["Six Sigma Yellow Belt"]
    assert "personal.location" in body["skipped_typed_fields"]
    assert "skills" in body["skipped_typed_fields"]

    # Login email stayed locked
    assert prof["personal_info"]["contact_email"] == "typedguard@example.com"

    # Blank sections were filled and marked "filled_from_resume"
    assert prof["personal_info"]["address"] == "Brgy. San Carlos"
    assert prof["field_sources"]["personal.address"] == "filled_from_resume"
    assert prof["field_sources"]["education_entries"] == "filled_from_resume"
    assert prof["field_sources"]["work_experience_entries"] == "filled_from_resume"
    assert len(prof["education_entries"]) == 1
    assert len(prof["work_experience_entries"]) == 1

    # Missing phone stayed blank (not invented) and is highlighted in uncertain_fields
    assert prof["personal_info"]["phone"] == ""
    assert "personal.phone" in prof["uncertain_fields"]


@pytest.mark.asyncio
async def test_autofill_gemini_failure_attaches_file_and_falls_back_to_manual_form(client, db_session):
    _, headers = await _create_candidate_and_headers(db_session, "fallback@example.com", "Pedro Penduko")

    await client.post(
        "/applicant-profile/consent",
        json={"consent_given": True, "version": "v1"},
        headers=headers,
    )

    failing_client = MagicMock()
    failing_client.generate_content.side_effect = gemini_service.GeminiAllKeysExhaustedError("All keys exhausted")

    resume_bytes = (
        b"Pedro Penduko\nEmail: fallback@example.com\n"
        b"Mechanical Technician with 4 years plant maintenance experience."
    )
    with patch.object(gemini_service, "is_gemini_enabled", return_value=True), \
         patch.object(gemini_service, "get_gemini_client", return_value=failing_client):
        r_fail = await client.post(
            "/applicant-profile/autofill-from-resume",
            files={"file": ("pedro_resume.txt", io.BytesIO(resume_bytes), "text/plain")},
            headers=headers,
        )

    # Never blocks or returns 500: returns 200 with manual_fallback=True and keeps file attached
    assert r_fail.status_code == 200
    data = r_fail.json()
    assert data["ok"] is False
    assert data["manual_fallback"] is True
    assert len(data["profile"]["documents"]) == 1
    assert data["profile"]["documents"][0]["filename"] == "pedro_resume.txt"


@pytest.mark.asyncio
async def test_supporting_document_upload_and_remove(client, db_session):
    _, headers = await _create_candidate_and_headers(db_session, "docs@example.com", "Liza Soberano")

    r_up = await client.post(
        "/applicant-profile/documents",
        data={"doc_type": "certificate"},
        files={"file": ("bosh_cert.txt", io.BytesIO(b"BOSH SO2 Certificate"), "text/plain")},
        headers=headers,
    )
    assert r_up.status_code == 200
    assert len(r_up.json()["documents"]) == 1
    assert r_up.json()["documents"][0]["type"] == "certificate"

    r_del = await client.delete("/applicant-profile/documents/0", headers=headers)
    assert r_del.status_code == 200
    assert r_del.json()["documents"] == []


@pytest.mark.asyncio
async def test_resume_autofill_fills_empty_sections_even_after_deletion_or_stale_typed_flag(
    client, db_session
):
    _, headers = await _create_candidate_and_headers(db_session, "stale@example.com", "Samuel Moscoso")

    await client.post(
        "/applicant-profile/consent",
        json={"consent_given": True, "version": "v1"},
        headers=headers,
    )

    # 1. Applicant has manually typed education & skills, AND an empty work_experience_entries
    #    with a stale `"typed"` provenance flag in field_sources (e.g. added then removed).
    r_put_1 = await client.put(
        "/applicant-profile/me",
        json={
            "personal_info": {"full_name": "Samuel Moscoso", "phone": "09260488030", "location": "Taytay, Rizal"},
            "education_entries": [
                {
                    "level": "Bachelor's Degree",
                    "degree_or_course": "BS Computer Science",
                    "institution": "STI Ortigas-Cainta",
                    "start_year": "2022",
                    "end_year": "Present",
                }
            ],
            "work_experience_entries": [],
            "skills": [{"name": "Customer Support", "proficiency": "Intermediate"}],
            "field_sources": {
                "education_entries": "typed",
                "work_experience_entries": "typed",
                "skills": "typed",
            },
        },
        headers=headers,
    )
    assert r_put_1.status_code == 200
    # Clearing/saving empty work_experience_entries also clears stale provenance
    assert "work_experience_entries" not in r_put_1.json()["field_sources"]

    # Simulate a stale `"typed"` flag lingering on an empty section via another direct DB/payload state
    # by testing both: (a) clean cleared state, and (b) explicit stale flag in DB before autofill.
    from sqlalchemy import select as sa_select
    from app.models.applicant_profile import ApplicantProfile
    from app.models.user import User

    u_row = (await db_session.execute(sa_select(User).where(User.email == "stale@example.com"))).scalar_one()
    p_row = (
        await db_session.execute(sa_select(ApplicantProfile).where(ApplicantProfile.user_id == u_row.id))
    ).scalar_one()
    p_row.field_sources = {**(p_row.field_sources or {}), "work_experience_entries": "typed"}
    await db_session.commit()

    resume_bytes = (
        b"Samuel Moscoso\nEmail: stale@example.com\n"
        b"Education: BS Computer Science - UP Manila (2009-2013)\n"
        b"Experience: Senior Engineer at Iress (2022-Present)\n"
        b"Skills: Python, AWS, SQL\n"
        b"Certifications: AWS Certified Developer\n"
    )
    extraction_json = {
        "is_resume": True,
        "document_type": "resume",
        "personal": {
            "full_name": "Samuel Moscoso",
            "email": "stale@example.com",
            "phone": "09260488030",
            "location": "Binangonan, Rizal",
            "address": "",
            "summary": "Backend engineer",
        },
        "education_entries": [
            {
                "level": "Bachelor's Degree",
                "degree_or_course": "BS Computer Science",
                "institution": "UP Manila",
                "start_year": "2009",
                "end_year": "2013",
            }
        ],
        "work_experience_entries": [
            {
                "job_title": "Senior Engineer",
                "company": "Iress",
                "start_date": "2022",
                "end_date": "Present",
                "is_current": True,
                "responsibilities": ["Architect solutions"],
            }
        ],
        "skills": ["Python", "AWS", "SQL"],
        "certifications_trainings": [
            {"name": "AWS Certified Developer", "issuer": "AWS", "year": "2023", "kind": "certification"}
        ],
        "languages": [],
        "availability": {"start_availability": "", "work_setup": ""},
        "uncertain_fields": [],
    }
    normalization_json = {
        "canonical_skills": ["Python", "AWS", "SQL"],
        "skill_synonyms_map": {},
        "highest_education_level": 6,
        "highest_education_label": "Bachelor's degree",
        "normalized_education": [],
        "canonical_certifications": ["AWS Certified Developer"],
        "education_needs_manual_review": False,
    }

    fake_client = MagicMock()
    fake_client.generate_content.side_effect = [
        _mock_gemini_response(extraction_json),
        _mock_gemini_response(normalization_json),
    ]
    with patch.object(gemini_service, "is_gemini_enabled", return_value=True), \
         patch.object(gemini_service, "get_gemini_client", return_value=fake_client):
        r_auto_1 = await client.post(
            "/applicant-profile/autofill-from-resume",
            files={"file": ("samuel_cv.txt", io.BytesIO(resume_bytes), "text/plain")},
            headers=headers,
        )

    assert r_auto_1.status_code == 200
    prof1 = r_auto_1.json()["profile"]
    # Non-empty typed education & skills MUST NOT be overwritten
    assert prof1["education_entries"][0]["institution"] == "STI Ortigas-Cainta"
    assert [s["name"] for s in prof1["skills"]] == ["Customer Support"]
    # Empty work_experience_entries (even with stale `"typed"`) & certifications MUST auto-fill
    assert len(prof1["work_experience_entries"]) == 1
    assert prof1["work_experience_entries"][0]["job_title"] == "Senior Engineer"
    assert prof1["field_sources"]["work_experience_entries"] == "filled_from_resume"
    assert len(prof1["certifications_trainings"]) == 1
    assert prof1["field_sources"]["certifications_trainings"] == "filled_from_resume"

    # 2. Applicant deletes all education, work experience, skills, and certifications, then re-uploads same resume
    r_clear = await client.put(
        "/applicant-profile/me",
        json={
            "education_entries": [],
            "work_experience_entries": [],
            "skills": [],
            "certifications_trainings": [],
        },
        headers=headers,
    )
    assert r_clear.status_code == 200
    cleared_sources = r_clear.json()["field_sources"]
    for cleared_key in ("education_entries", "work_experience_entries", "skills", "certifications_trainings"):
        assert cleared_key not in cleared_sources

    fake_client.generate_content.side_effect = [
        _mock_gemini_response(extraction_json),
        _mock_gemini_response(normalization_json),
    ]
    with patch.object(gemini_service, "is_gemini_enabled", return_value=True), \
         patch.object(gemini_service, "get_gemini_client", return_value=fake_client):
        r_auto_2 = await client.post(
            "/applicant-profile/autofill-from-resume",
            files={"file": ("samuel_cv.txt", io.BytesIO(resume_bytes), "text/plain")},
            headers=headers,
        )

    assert r_auto_2.status_code == 200
    prof2 = r_auto_2.json()["profile"]
    assert prof2["education_entries"][0]["institution"] == "UP Manila"
    assert len(prof2["work_experience_entries"]) == 1
    assert [s["name"] for s in prof2["skills"]] == ["Python", "AWS", "SQL"]
    assert len(prof2["certifications_trainings"]) == 1
