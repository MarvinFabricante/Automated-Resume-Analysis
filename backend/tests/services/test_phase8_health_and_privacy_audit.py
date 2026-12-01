"""
Phase 8 Automated Verification Suite:
1. `GET /health` endpoint checks DB, Redis, Gemini key-pool readiness, and Google Forms readiness
   without exposing any raw API keys, private keys, or secrets.
2. End-to-end applicant response privacy audit across Jobs, Applications, Assessments, and Job Offers
   ensuring zero numeric scores, match percentages, weights, internal thresholds, or raw Google Form URLs leak.
"""

from __future__ import annotations

import json
from datetime import datetime, timedelta
from typing import AsyncGenerator

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.models.assessment import AssessmentAssignment
from app.models.candidate import Candidate
from app.models.job_application import JobApplication
from app.models.job_description import JobDescription, JobType
from app.models.phase7_evaluation import JobOffer
from app.models.user import User
from app.utils.auth import create_access_token
from app.utils.database import Base, get_db
from main import app


@pytest_asyncio.fixture
async def db_session() -> AsyncGenerator[AsyncSession, None]:
    engine = create_async_engine("sqlite+aiosqlite:///:memory:", future=True)
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    maker = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with maker() as session:
        yield session
    await engine.dispose()


@pytest_asyncio.fixture
async def client(db_session: AsyncSession) -> AsyncGenerator[AsyncClient, None]:
    async def _override_get_db():
        yield db_session

    app.dependency_overrides[get_db] = _override_get_db
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        yield ac
    app.dependency_overrides.pop(get_db, None)


def _headers(user: User) -> dict:
    token = create_access_token(
        {"sub": user.email, "email": user.email, "role": user.role, "id": user.id}
    )
    return {"Authorization": f"Bearer {token}"}


@pytest.mark.asyncio
async def test_health_endpoint_reports_readiness_without_leaking_secrets(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
):
    fake_gemini_secret = "AIzaSyFAKE_SUPER_SECRET_KEY_999999"
    fake_private_key = "-----BEGIN PRIVATE KEY-----\\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC\\n-----END PRIVATE KEY-----\\n"
    fake_sa_json = json.dumps(
        {
            "type": "service_account",
            "project_id": "mariwasa-test",
            "private_key_id": "secret_pk_id_12345",
            "private_key": fake_private_key,
            "client_email": "forms-reader@mariwasa-test.iam.gserviceaccount.com",
        }
    )

    monkeypatch.setenv("GEMINI_API_KEYS", fake_gemini_secret)
    monkeypatch.setenv("GOOGLE_FORMS_SERVICE_ACCOUNT_JSON", fake_sa_json)

    # Reset cached Gemini client so it picks up the monkeypatched key in test memory
    from app.services import gemini_service

    gemini_service._client_instance = None
    try:
        res = await client.get("/health")
        assert res.status_code == 200, res.text
        body = res.json()
        raw_text = json.dumps(body)

        assert body["status"] in ("healthy", "degraded")
        assert body["checks"]["database"]["ok"] is True
        assert "ok" in body["checks"]["redis"]
        assert body["checks"]["gemini"]["configured"] is True
        assert body["checks"]["gemini"]["total_keys"] >= 1
        assert body["checks"]["google_forms"]["api_configured"] is True

        # Strictly ZERO secret leakage
        assert fake_gemini_secret not in raw_text
        assert "SUPER_SECRET_KEY" not in raw_text
        assert "BEGIN PRIVATE KEY" not in raw_text
        assert "secret_pk_id_12345" not in raw_text
    finally:
        gemini_service._client_instance = None


@pytest.mark.asyncio
async def test_applicant_endpoints_never_expose_scores_percentages_weights_or_internal_notes(
    client: AsyncClient, db_session: AsyncSession
):
    cand = Candidate(
        email="phase8.cand@example.com",
        password="x",
        role="CANDIDATE",
        fullname="Juan Dela Cruz",
    )
    db_session.add(cand)
    await db_session.commit()
    await db_session.refresh(cand)

    job = JobDescription(
        job_id="P8-PRIV-01",
        job_title="Ceramics Kiln Technician",
        department="Manufacturing",
        location="Sto. Tomas, Batangas",
        job_type=JobType.FULL_TIME,
        description="Operate kiln lines.",
        skills_requirements="Kiln Operation, Safety",
        experience_requirements="2 years",
        education_requirements="Bachelor's Degree",
        status="ACTIVE",
        is_active=True,
        max_applications=25,
        submitted_applications_count=12,
        eligibility_threshold=70.0,
        scoring_weights={"skills_weight": 0.4, "experience_weight": 0.3, "education_weight": 0.15, "certifications_weight": 0.1, "completeness_weight": 0.05},
        final_score_weights={"initial_interview": 25.0, "assessment": 35.0, "job_match": 10.0, "final_interview": 30.0},
        assessment_form_url="https://docs.google.com/forms/d/e/1FAIpQLSecretFormResponderUrl/viewform",
        assessment_form_id="1SecretEditFormIdAbc",
        assessment_prefill_entry="entry.987654",
    )
    db_session.add(job)
    await db_session.commit()
    await db_session.refresh(job)

    app_row = JobApplication(
        job_id=job.id,
        user_id=cand.id,
        candidate_name="Juan Dela Cruz",
        candidate_email=cand.email,
        status="OFFER SENT",
        match_score=87.5,
        skills_score=90.0,
        experience_score=85.0,
        education_score=100.0,
        certifications_score=70.0,
        completeness_score=100.0,
        ai_summary="Strong 87.5% match for kiln operations.",
        hr_decision="Selected",
        hr_decision_note="CONFIDENTIAL_INTERNAL_HR_DECISION_NOTE",
        hr_decision_by="hr.secret@mariwasa.com",
    )
    db_session.add(app_row)
    await db_session.commit()
    await db_session.refresh(app_row)

    assess = AssessmentAssignment(
        application_id=app_row.id,
        job_id=job.id,
        user_id=cand.id,
        application_code="APP-P8PRIV-01",
        form_url=job.assessment_form_url,
        prefill_entry="entry.987654",
        status="Scored",
        total_earned_points=18.0,
        total_max_points=20.0,
        assessment_score=90.0,
        raw_answers=[{"question": "Secret Quiz Q1", "answer": "Secret Answer", "correct": True}],
        hr_notes="CONFIDENTIAL_ASSESSMENT_NOTE",
    )
    offer = JobOffer(
        application_id=app_row.id,
        job_id=job.id,
        user_id=cand.id,
        position_title="Ceramics Kiln Technician",
        salary="PHP 30,000 / month",
        start_date="2027-02-01",
        expiry_at=datetime.utcnow() + timedelta(days=7),
        notes="Please bring government IDs on day one.",
        status="Offer Sent",
        sent_by="hr@mariwasa.com",
    )
    db_session.add_all([assess, offer])
    await db_session.commit()

    # 1. Public/Applicant Job Detail
    job_res = await client.get(f"/jobs/{job.job_id}", headers=_headers(cand))
    assert job_res.status_code == 200
    jd = job_res.json()
    assert jd["scoring_weights"] is None
    assert jd["final_score_weights"] is None
    assert jd["eligibility_threshold"] is None
    assert jd["max_applications"] is None
    assert jd["assessment_form_url"] is None
    assert jd["job_has_assessment"] is True

    # 2. Applicant Applications List & Single Application
    for url in ("/applications/my", f"/applications/{app_row.id}"):
        r = await client.get(url, headers=_headers(cand))
        assert r.status_code == 200
        payload = r.json()
        item = payload[0] if isinstance(payload, list) else payload
        assert item["match_score"] is None
        assert item["skills_score"] is None
        assert item["experience_score"] is None
        assert item["education_score"] is None
        assert item["hr_decision_note"] is None
        assert "CONFIDENTIAL_INTERNAL_HR_DECISION_NOTE" not in json.dumps(item)
        assert "87.5" not in json.dumps(item)

    # 3. Applicant Assessment Endpoint
    ar = await client.get(f"/assessments/my/{app_row.id}", headers=_headers(cand))
    assert ar.status_code == 200
    ar_text = json.dumps(ar.json())
    assert "90.0" not in ar_text
    assert "Secret Answer" not in ar_text
    assert "CONFIDENTIAL_ASSESSMENT_NOTE" not in ar_text

    # 4. Applicant Offer Endpoint
    or_res = await client.get(f"/evaluations/my/{app_row.id}/offer", headers=_headers(cand))
    assert or_res.status_code == 200
    or_text = json.dumps(or_res.json())
    assert "score" not in or_text.lower()
    assert "weight" not in or_text.lower()
