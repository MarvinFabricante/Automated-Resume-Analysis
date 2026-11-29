"""
Phase 1 Tests: Unified Gemini Service Layer (100% Mocked — Zero Live API Calls)
Covers:
- Tasks (a)-(f) with Pydantic structured output validation
- Consent requirement enforcement
- Prompt injection & PII minimization
- Caching by SHA-256 input hash
- Failure modes: timeout, HTTP 429 rate limit, malformed JSON, missing key
- Admin AI service check (no secrets exposed)
- Deterministic scoring reproducibility (same structured inputs -> same score)
"""

from datetime import datetime, timezone
from unittest.mock import MagicMock, patch
import json
import pytest

from app.services import gemini_service
from app.services.job_matching_service import evaluate_structured_profile_deterministic
from app.utils.gemini_client import (
    GeminiAllKeysExhaustedError,
    GeminiConfigurationError,
    GeminiRateLimitError,
    GeminiResponse,
    GeminiTransientError,
)


def _mock_response(payload_obj, model="gemini-3.5-flash-lite"):
    return GeminiResponse(
        text=json.dumps(payload_obj),
        model=model,
        key_label="key#1 (fp:deadbeef)",
        attempts=1,
        rotations=0,
        latency_ms=42.5,
        finish_reason="STOP",
        usage={"promptTokenCount": 50, "candidatesTokenCount": 40, "totalTokenCount": 90},
    )


class _DummyJob:
    job_id = "JOB-TEST-01"
    job_title = "Quality Control Analyst"
    department = "Quality Assurance"
    location = "Sto. Tomas, Batangas"
    description = "Inspect ceramic tile batches using ISO 9001 quality control methods."
    skills_requirements = "Quality Control, ISO 9001, Statistical Process Control"
    experience_requirements = "2 years in quality assurance"
    education_requirements = "Bachelor's degree"
    certifications_requirements = "None"
    scoring_weights = None
    eligibility_threshold = 80.0


@pytest.fixture(autouse=True)
def _reset_cache():
    gemini_service.clear_gemini_service_cache()
    yield
    gemini_service.clear_gemini_service_cache()


def test_resume_to_form_requires_recorded_consent():
    res = gemini_service.extract_resume_to_form(
        "Juan Dela Cruz - Quality Control Analyst",
        consent_given=False,
        consent_at=None,
    )
    assert res.ok is False
    assert res.error_category == "consent_required"
    assert "consent" in (res.user_message or "").lower()


def test_resume_to_form_structured_extraction_and_caching():
    mock_payload = {
        "is_resume": True,
        "document_type": "resume",
        "personal": {
            "full_name": "Maria Santos",
            "email": "maria@example.com",
            "phone": "+63 917 000 1111",
            "location": "Batangas",
            "address": "",
            "summary": "QA analyst with 3 years experience.",
            "linkedin_url": "",
            "portfolio_url": "",
        },
        "education_entries": [
            {
                "level": "Bachelor's degree",
                "degree_or_course": "BS Industrial Engineering",
                "field_of_study": "Industrial Engineering",
                "institution": "Batangas State University",
                "start_year": "2016",
                "end_year": "2020",
                "is_current": False,
                "honors": "",
            }
        ],
        "work_experience_entries": [
            {
                "job_title": "QA Inspector",
                "company": "Acme Ceramics",
                "employment_type": "Full-Time",
                "location": "Batangas",
                "start_date": "2021-01",
                "end_date": "2024-01",
                "is_current": False,
                "duration_months": 36,
                "responsibilities": ["Performed ISO 9001 batch audits"],
            }
        ],
        "skills": ["Quality Control", "ISO 9001"],
        "certifications_trainings": [],
        "languages": [{"language": "English", "proficiency": "Fluent"}],
        "availability": {"start_availability": "", "work_setup": "", "willing_to_relocate": None},
        "uncertain_fields": ["personal.address"],
    }

    fake_client = MagicMock()
    fake_client.generate_content.return_value = _mock_response(mock_payload)

    with patch.object(gemini_service, "is_gemini_enabled", return_value=True), \
         patch.object(gemini_service, "get_gemini_client", return_value=fake_client), \
         patch.object(gemini_service, "_cache_enabled", return_value=True):
        now = datetime.now(timezone.utc)
        res1 = gemini_service.extract_resume_to_form(
            "Maria Santos Resume text with enough length for extraction test.",
            consent_given=True,
            consent_at=now,
        )
        res2 = gemini_service.extract_resume_to_form(
            "Maria Santos Resume text with enough length for extraction test.",
            consent_given=True,
            consent_at=now,
        )

    assert res1.ok is True
    assert res1.cached is False
    assert res1.data["personal"]["full_name"] == "Maria Santos"
    assert res1.data["personal"]["address"] == ""
    assert "personal.address" in res1.data["uncertain_fields"]
    # Second identical call hits SHA-256 cache (only 1 live client call)
    assert res2.ok is True
    assert res2.cached is True
    assert fake_client.generate_content.call_count == 1
    # Verify temperature=0.0
    assert fake_client.generate_content.call_args.kwargs["temperature"] == 0.0


def test_job_recommendations_strips_percentages_and_sends_no_pii():
    fake_client = MagicMock()
    fake_client.generate_content.return_value = _mock_response({
        "recommendations": [
            {
                "job_id": "JOB-1",
                "reasons": [
                    "Your ISO 9001 and quality inspection background aligns 92% with this role.",
                    "You hold a Bachelor's degree relevant to manufacturing quality.",
                ],
            }
        ]
    })

    with patch.object(gemini_service, "is_gemini_enabled", return_value=True), \
         patch.object(gemini_service, "get_gemini_client", return_value=fake_client):
        res = gemini_service.generate_job_recommendations_reasons(
            {
                "full_name": "SECRET_NAME_DO_NOT_SEND",
                "email": "secret@private.com",
                "phone": "09179998888",
                "skills": ["ISO 9001", "Quality Control"],
                "years_experience": 3,
            },
            [{"job_id": "JOB-1", "job_title": "QA Analyst", "skills_requirements": "ISO 9001"}],
        )

    assert res.ok is True
    sent_prompt = fake_client.generate_content.call_args.args[0]
    assert "SECRET_NAME_DO_NOT_SEND" not in sent_prompt
    assert "secret@private.com" not in sent_prompt
    assert "09179998888" not in sent_prompt
    # Percentages stripped from reasons
    for r in res.data["recommendations"][0]["reasons"]:
        assert "%" not in r


def test_gemini_failure_categories_friendly_and_no_raw_errors():
    cases = [
        (GeminiTransientError("Request timeout on upstream"), "timeout"),
        (GeminiRateLimitError("HTTP 429 RESOURCE_EXHAUSTED"), "rate_limited"),
        (GeminiAllKeysExhaustedError("exhausted", last_error=GeminiRateLimitError("429")), "rate_limited"),
        (GeminiConfigurationError("no key"), "not_configured"),
    ]
    for exc, expected_cat in cases:
        fake_client = MagicMock()
        fake_client.generate_content.side_effect = exc
        with patch.object(gemini_service, "is_gemini_enabled", return_value=True), \
             patch.object(gemini_service, "get_gemini_client", return_value=fake_client):
            res = gemini_service.normalize_profile_fields_with_gemini(
                skills=["Excel"], education_entries=[], certifications=[]
            )
        assert res.ok is False
        assert res.error_category == expected_cat
        assert res.user_message
        assert "RESOURCE_EXHAUSTED" not in res.user_message

    # Malformed JSON
    bad_client = MagicMock()
    bad_client.generate_content.return_value = GeminiResponse(
        text="NOT JSON AT ALL {{{",
        model="gemini-3.5-flash-lite",
        key_label="key#1 (fp:aaaa)",
        attempts=1,
        rotations=0,
        latency_ms=10.0,
    )
    with patch.object(gemini_service, "is_gemini_enabled", return_value=True), \
         patch.object(gemini_service, "get_gemini_client", return_value=bad_client):
        res = gemini_service.normalize_profile_fields_with_gemini(
            skills=["Excel"], education_entries=[], certifications=[]
        )
    assert res.ok is False
    assert res.error_category == "invalid_json"

    # Missing key
    with patch.object(gemini_service, "is_gemini_enabled", return_value=False):
        res = gemini_service.normalize_profile_fields_with_gemini(
            skills=["Excel"], education_entries=[], certifications=[]
        )
    assert res.ok is False
    assert res.error_category == "not_configured"


def test_assessment_generation_rejects_sensitive_questions_and_scores_open_answers():
    # Reject sensitive personal attribute questions via Pydantic validator
    bad_client = MagicMock()
    bad_client.generate_content.return_value = _mock_response({
        "title": "QA Assessment",
        "instructions": "Answer honestly.",
        "recommended_time_limit_minutes": 30,
        "recommended_passing_score": 70,
        "questions": [
            {
                "id": "q1",
                "question_type": "short_answer",
                "prompt": "What is your marital status and pregnancy plan?",
                "points": 10,
            }
        ],
    })
    with patch.object(gemini_service, "is_gemini_enabled", return_value=True), \
         patch.object(gemini_service, "get_gemini_client", return_value=bad_client):
        res = gemini_service.generate_job_assessment_draft(job_title="QA Analyst")
    assert res.ok is False
    assert res.error_category == "validation_error"

    # Open answer scoring clamps to [0, max_points] and requires HR confirmation
    score_client = MagicMock()
    score_client.generate_content.return_value = _mock_response({
        "suggested_score": 15.0,  # exceeds max 10 -> must clamp
        "max_points": 10.0,
        "rationale": "Strong root-cause analysis.",
        "confidence": 0.9,
        "requires_hr_confirmation": False,  # must be forced True
    })
    with patch.object(gemini_service, "is_gemini_enabled", return_value=True), \
         patch.object(gemini_service, "get_gemini_client", return_value=score_client):
        res = gemini_service.suggest_open_answer_score(
            question_text="How do you handle a defective batch?",
            rubric="Check quarantine and root cause.",
            sample_answer="Quarantine immediately and run root-cause analysis.",
            max_points=10.0,
            applicant_answer="Quarantine the lot, log NCR, and investigate root cause.",
        )
    assert res.ok is True
    assert res.data["suggested_score"] == 10.0
    assert res.data["requires_hr_confirmation"] is True


def test_admin_health_check_never_exposes_secrets():
    fake_client = MagicMock()
    fake_client.key_manager.key_count = 2
    fake_client.models = ["gemini-3.5-flash-lite"]
    fake_client.generate_content.return_value = _mock_response({"ping": "ok"})

    with patch.object(gemini_service, "is_gemini_enabled", return_value=True), \
         patch.object(gemini_service, "get_gemini_client", return_value=fake_client):
        hc = gemini_service.run_gemini_health_check()

    dumped = json.dumps(hc.model_dump())
    assert hc.ok is True
    assert hc.key_present is True
    assert hc.model_valid is True
    assert "AIza" not in dumped


def test_deterministic_scoring_same_inputs_same_score():
    profile = {
        "personal_info": {"full_name": "Test Applicant", "contact_email": "test@example.com", "phone": "09171234567", "location": "Batangas"},
        "education_entries": [{"level": "Bachelor's degree", "degree_or_course": "BS Industrial Engineering", "institution": "BSU"}],
        "work_experience_entries": [
            {
                "job_title": "Quality Control Analyst",
                "company": "Ceramic Corp",
                "start_date": "2022-01",
                "end_date": "2025-01",
                "duration_months": 36,
                "responsibilities": ["ISO 9001 quality control and SPC"],
            }
        ],
        "skills": [{"name": "Quality Control"}, {"name": "ISO 9001"}, {"name": "Statistical Process Control"}],
        "certifications_trainings": [],
    }
    job = _DummyJob()
    r1 = evaluate_structured_profile_deterministic(profile, job)
    r2 = evaluate_structured_profile_deterministic(profile, job)
    assert r1["match_percentage"] == r2["match_percentage"]
    assert r1["deterministic_only"] is True
    assert r1["match_percentage"] >= 80.0
    assert r1["eligible_to_apply"] is True
