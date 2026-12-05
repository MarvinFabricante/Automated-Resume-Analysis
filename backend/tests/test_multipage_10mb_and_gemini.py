"""
Tests for >10-page Resume/CV support (any page count within strict <=10 MB cap),
strict rejection of >10 MB files across all upload/parse paths, and Gemini
accuracy maximization (120k-char full-document context, native PDF inlineData,
high output token budget, and long-CV Gemini invocation).
"""
from __future__ import annotations

import io
import json
import os
import tempfile
from datetime import datetime
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import fitz
import pytest
from fastapi import HTTPException, UploadFile

from app.extractors.resume_processor import process_resume
from app.extractors.resume_validator import validate_resume_document
from app.services import gemini_service
from app.utils.file_validator import MAX_RESUME_FILE_BYTES, validate_resume_file_size


def _make_multipage_resume_pdf(num_pages: int = 15, extra_tail_skill: str = "Kubernetes") -> bytes:
    doc = fitz.open()
    page1 = doc.new_page()
    page1.insert_text(
        (50, 60),
        (
            "JUAN DELA CRUZ\n"
            "juan.delacruz@example.com | +63 917 555 0199 | Calamba, Laguna\n\n"
            "PROFESSIONAL SUMMARY\n"
            "Principal Systems & Manufacturing Automation Engineer with 14+ years of experience.\n\n"
            "WORK EXPERIENCE\n"
            "Lead Automation Engineer | Mariwasa Ceramics Inc. | 2018 - Present\n"
            "- Architected SCADA and PLC kiln telemetry platforms across 4 factories.\n\n"
            "EDUCATION\n"
            "Bachelor of Science in Electronics Engineering | University of the Philippines | 2006 - 2011\n\n"
            "SKILLS\n"
            "Python, FastAPI, PLC Programming, SCADA, AutoCAD, ISO 9001\n"
        ),
        fontsize=10,
    )
    for p in range(2, num_pages):
        pg = doc.new_page()
        pg.insert_text(
            (50, 60),
            (
                f"PROJECT & ENGINEERING PORTFOLIO - PAGE {p}\n"
                f"- Delivered Kiln Control Upgrade Phase {p} reducing energy waste by 11%.\n"
                f"- Trained 20 plant operators on Industrial Automation Safety Module {p}.\n"
            ),
            fontsize=10,
        )
    last_pg = doc.new_page()
    last_pg.insert_text(
        (50, 60),
        (
            f"ADDITIONAL CERTIFICATIONS & SKILLS - PAGE {num_pages}\n"
            f"CERTIFICATIONS\n"
            f"Registered Electronics Engineer (PRC License #0098123)\n"
            f"Certified Lean Six Sigma Black Belt\n"
            f"ADDITIONAL TECHNICAL SKILLS\n"
            f"{extra_tail_skill}, Terraform, Prometheus, Industrial IoT\n"
        ),
        fontsize=10,
    )
    pdf_bytes = doc.tobytes()
    doc.close()
    return pdf_bytes


def test_file_size_validator_strict_10mb_boundary():
    assert MAX_RESUME_FILE_BYTES == 10 * 1024 * 1024

    # Empty file rejected
    ok_empty, err_empty = validate_resume_file_size(b"")
    assert ok_empty is False
    assert "empty" in err_empty.lower()

    # Exactly 10 MB accepted
    ok_exact, err_exact = validate_resume_file_size(b"%PDF-1.4" + b"0" * (MAX_RESUME_FILE_BYTES - 8))
    assert ok_exact is True
    assert err_exact == ""

    # 10 MB + 1 byte strictly rejected
    ok_over, err_over = validate_resume_file_size(b"%PDF-1.4" + b"0" * (MAX_RESUME_FILE_BYTES - 7))
    assert ok_over is False
    assert "10 mb" in err_over.lower()


def test_process_resume_accepts_15_and_60_page_resumes_under_10mb_and_rejects_over_10mb():
    pdf_15 = _make_multipage_resume_pdf(num_pages=15, extra_tail_skill="Kubernetes")
    pdf_60 = _make_multipage_resume_pdf(num_pages=60, extra_tail_skill="Docker Swarm")
    assert len(pdf_15) < MAX_RESUME_FILE_BYTES
    assert len(pdf_60) < MAX_RESUME_FILE_BYTES

    with tempfile.NamedTemporaryFile(suffix=".pdf", delete=False) as f15, \
         tempfile.NamedTemporaryFile(suffix=".pdf", delete=False) as f60, \
         tempfile.NamedTemporaryFile(suffix=".pdf", delete=False) as fover:
        f15.write(pdf_15)
        f60.write(pdf_60)
        # >10 MB file (10 MB + 4096 bytes)
        fover.write(pdf_15 + b"\x00" * (MAX_RESUME_FILE_BYTES - len(pdf_15) + 4096))
        p15, p60, pover = f15.name, f60.name, fover.name

    try:
        with patch("app.services.gemini_service.should_invoke_gemini_for_resume", return_value=(False, "test_local")):
            r15 = process_resume(p15, "pdf")
            r60 = process_resume(p60, "pdf")
            rover = process_resume(pover, "pdf")
    finally:
        for p in (p15, p60, pover):
            if os.path.exists(p):
                os.unlink(p)

    assert r15["is_valid_resume"] is True, r15.get("resume_validation")
    assert r15["page_count"] == 15
    assert "Kubernetes" in r15["raw_text"]

    assert r60["is_valid_resume"] is True, r60.get("resume_validation")
    assert r60["page_count"] == 60
    assert "Docker Swarm" in r60["raw_text"]

    assert rover["is_valid_resume"] is False
    assert rover["resume_validation"]["reason_code"] == "file_too_large"
    assert "10 mb" in rover["resume_validation"]["message"].lower()


@pytest.mark.asyncio
async def test_all_upload_services_reject_over_10mb_with_413():
    from app.services import physical_resume_service, resume_service, structured_profile_service

    oversized_bytes = b"%PDF-1.4\n" + (b"A" * (MAX_RESUME_FILE_BYTES + 1024))

    def _make_upload():
        return UploadFile(filename="huge_cv.pdf", file=io.BytesIO(oversized_bytes))

    # 1. resume_service.parse_resume_file (/candidate/parse-resume & /matching/match-resume)
    with pytest.raises(HTTPException) as exc1:
        await resume_service.parse_resume_file(MagicMock(), _make_upload())
    assert exc1.value.status_code == 413

    # 2. physical_resume_service.store_physical_resume (/hr/physical-resumes/upload)
    with pytest.raises(HTTPException) as exc2:
        await physical_resume_service.store_physical_resume(MagicMock(), _make_upload(), 1, {})
    assert exc2.value.status_code == 413

    # 3. structured_profile_service.upload_supporting_document (/applicant-profile/documents)
    with pytest.raises(HTTPException) as exc3:
        await structured_profile_service.upload_supporting_document(MagicMock(), 1, _make_upload())
    assert exc3.value.status_code == 413

    # 4. structured_profile_service.autofill_profile_from_resume (/applicant-profile/autofill-from-resume)
    fake_profile = SimpleNamespace(ai_consent_given=True, ai_consent_at=datetime.utcnow())
    with patch.object(structured_profile_service, "get_or_create_profile", return_value=fake_profile):
        with pytest.raises(HTTPException) as exc4:
            await structured_profile_service.autofill_profile_from_resume(MagicMock(), 1, _make_upload())
    assert exc4.value.status_code == 413


def test_gemini_verify_sends_full_long_cv_text_and_high_output_tokens_and_native_pdf():
    """Verify Gemini receives >10-page CV text up to 120k chars (including page 20 tail), >=8192 output tokens, and native PDF when scanned."""
    gemini_service.clear_gemini_service_cache()

    # Build ~35,000-char 20-page CV text with a unique skill on page 20
    pages = [
        "JUAN DELA CRUZ\njuan.delacruz@example.com | +63 917 555 0199\nWORK EXPERIENCE\nSenior Engineer | Mariwasa | 2018-Present\nEDUCATION\nBS Mechanical Engineering\nSKILLS\nPython, AutoCAD\n"
    ] + [
        f"PAGE {i} EXPERIENCE DETAILS: " + ("Managed industrial kiln automation and process engineering initiatives. " * 22)
        for i in range(2, 20)
    ] + [
        "PAGE 20 SPECIALIZED CREDENTIALS: Certified Kubernetes Administrator (CKA) and Terraform Specialist."
    ]
    full_text = "\n\n".join(pages)
    assert len(full_text) > 25000

    captured_calls = []

    def _fake_generate(prompt, **kwargs):
        captured_calls.append({"prompt": prompt, "kwargs": kwargs})
        return SimpleNamespace(
            text=json.dumps({
                "is_resume": True,
                "document_type": "cv",
                "predicted_label": "",
                "confidence": 0.98,
                "reason": "Comprehensive 20-page engineering CV.",
                "ai_summary": "Experienced Senior Engineer with kiln automation and cloud credentials.",
                "career_domain": "Engineering",
                "seniority_level": "Senior",
                "corrected_fullname": "Juan Dela Cruz",
                "corrected_email": "juan.delacruz@example.com",
                "corrected_phone": "+63 917 555 0199",
                "corrected_location": "Calamba, Laguna",
                "corrected_job_title": "Senior Engineer",
                "corrected_company": "Mariwasa",
                "corrected_years_experience": 8,
                "corrected_degree": "BS Mechanical Engineering",
                "corrected_institution": "University of the Philippines",
                "corrected_highest_attainment": "Bachelor's Degree",
                "extracted_skills": ["Python", "AutoCAD", "Kubernetes", "Terraform"],
                "inferred_skills": ["Industrial Automation"],
                "false_positive_skills": [],
                "extracted_certifications": ["Certified Kubernetes Administrator (CKA)"],
                "work_experiences": [],
                "education_entries": [],
            }),
            model="gemini-3.5-flash-lite",
            key_label="key_1",
            usage={"promptTokenCount": 5000, "candidatesTokenCount": 400, "totalTokenCount": 5400},
            latency_ms=420.0,
        )

    fake_client = MagicMock()
    fake_client.generate_content.side_effect = _fake_generate
    fake_client.models = ["gemini-3.5-flash-lite", "gemini-3.5-flash"]

    with patch.object(gemini_service, "is_gemini_enabled", return_value=True), \
         patch.object(gemini_service, "get_gemini_client", return_value=fake_client):
        res = gemini_service.gemini_verify_and_enhance_resume(
            raw_text=full_text,
            local_validation={"is_resume": True, "confidence": 0.9, "reason_code": "valid_resume"},
            extracted_data={"fullname": "Juan Dela Cruz", "skills_list": ["Python"]},
            page_count=20,
            filename="Juan_20page_CV.pdf",
        )

    assert res is not None
    assert res["is_resume"] is True
    assert "Kubernetes" in res["extracted_skills"]
    assert "Certified Kubernetes Administrator (CKA)" in res["extracted_certifications"]
    assert len(captured_calls) == 1
    # Confirm page 20 tail was sent verbatim (NOT truncated at 16,000 chars!)
    assert "Certified Kubernetes Administrator (CKA)" in captured_calls[0]["prompt"]
    assert captured_calls[0]["kwargs"]["max_output_tokens"] >= 8192
    assert captured_calls[0]["kwargs"]["timeout"] >= 60.0

    # Also verify native PDF multimodal attachment for scanned <= 10 MB PDFs in extract_resume_to_form
    captured_calls.clear()
    fake_form_client = MagicMock()

    def _fake_form_generate(prompt, **kwargs):
        captured_calls.append({"prompt": prompt, "kwargs": kwargs})
        return SimpleNamespace(
            text=json.dumps({
                "is_resume": True,
                "document_type": "cv",
                "personal": {"full_name": "Juan Dela Cruz", "email": "juan@example.com", "phone": "09175550199", "location": "Laguna"},
                "education_entries": [],
                "work_experience_entries": [],
                "skills": ["Kubernetes", "AutoCAD"],
                "certifications_trainings": [{"name": "PRC License", "kind": "license"}],
                "languages": [],
                "availability": {},
                "uncertain_fields": [],
            }),
            model="gemini-3.5-flash-lite",
            key_label="key_1",
            usage={},
            latency_ms=350.0,
        )

    fake_form_client.generate_content.side_effect = _fake_form_generate
    fake_form_client.models = ["gemini-3.5-flash-lite"]
    sample_pdf_bytes = _make_multipage_resume_pdf(num_pages=14)

    with patch.object(gemini_service, "is_gemini_enabled", return_value=True), \
         patch.object(gemini_service, "get_gemini_client", return_value=fake_form_client):
        form_res = gemini_service.extract_resume_to_form(
            "",
            consent_given=True,
            consent_at=datetime.utcnow(),
            filename="scanned_14p_cv.pdf",
            pdf_bytes=sample_pdf_bytes,
            page_count=14,
        )

    assert form_res.ok is True
    assert form_res.data["personal"]["full_name"] == "Juan Dela Cruz"
    inline_parts = captured_calls[0]["kwargs"].get("inline_parts") or []
    assert len(inline_parts) == 1
    assert inline_parts[0]["inlineData"]["mimeType"] == "application/pdf"
    assert captured_calls[0]["kwargs"]["max_output_tokens"] >= 8192


def test_should_invoke_gemini_always_enables_gemini_for_multipage_resumes_in_borderline_mode(monkeypatch):
    monkeypatch.setenv("GEMINI_EXTRACTION_ALLOW_IN_TESTS", "true")
    with patch.object(gemini_service, "is_gemini_enabled", return_value=True), \
         patch.object(gemini_service, "_get_resume_verify_mode", return_value="borderline"), \
         patch.object(gemini_service, "_effective_verify_mode", return_value="borderline"):
        should_call, reason = gemini_service.should_invoke_gemini_for_resume(
            local_validation={
                "is_resume": True,
                "confidence": 0.95,
                "score": 18.0,
                "positive_score": 18.0,
                "negative_score": 0.0,
                "reason_code": "valid_resume",
                "metrics": {"page_count": 14, "core_headings": ["EDUCATION", "EXPERIENCE", "SKILLS"], "pillar_count": 5},
            },
            extracted_data={
                "fullname": "Maria Clara",
                "summary": "Experienced engineer",
                "skills_list": ["Python", "SQL", "AutoCAD"],
                "page_count": 14,
            },
        )
    assert should_call is True
    assert reason == "long_multipage_accuracy_boost"
