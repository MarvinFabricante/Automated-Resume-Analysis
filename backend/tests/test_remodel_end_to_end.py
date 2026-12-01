"""
Comprehensive End-to-End Backend Tests for Mariwasa Full-Recruitment Remodel (Phases 1-6).
All Gemini calls are strictly mocked — ZERO live API calls.
"""

from datetime import datetime, timedelta
import json
from unittest.mock import MagicMock, patch
import pytest

from app.models.job_description import JobDescription, JobType
from app.models.user import User
from app.services import gemini_service
from app.utils.auth import create_access_token
from app.utils.gemini_client import GeminiRateLimitError, GeminiResponse


FORBIDDEN_SCORE_KEYS = {
    "match_score",
    "match_percentage",
    "skills_score",
    "experience_score",
    "education_score",
    "certifications_score",
    "completeness_score",
    "applied_weights",
    "internal_score",
    "minimum_match_score",
    "eligibility_threshold",
}


def _assert_no_score_keys_recursive(obj, path="root"):
    if isinstance(obj, dict):
        for k, v in obj.items():
            assert k not in FORBIDDEN_SCORE_KEYS, f"Forbidden score key '{k}' leaked to applicant at {path}.{k}"
            _assert_no_score_keys_recursive(v, f"{path}.{k}")
    elif isinstance(obj, list):
        for idx, item in enumerate(obj):
            _assert_no_score_keys_recursive(item, f"{path}[{idx}]")


def _auth_header(user: User) -> dict:
    token = create_access_token({"sub": user.email, "role": user.role, "id": user.id})
    return {"Authorization": f"Bearer {token}"}


def _strong_profile(email="applicant@example.com"):
    return {
        "personal_info": {
            "full_name": "Ana Reyes",
            "contact_email": email,
            "phone": "+63 917 123 4567",
            "location": "Sto. Tomas, Batangas",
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
            }
        ],
        "work_experience_entries": [
            {
                "job_title": "Quality Control Analyst",
                "company": "Batangas Ceramics Inc.",
                "start_date": "2021-01",
                "end_date": "2025-01",
                "duration_months": 48,
                "responsibilities": ["ISO 9001 quality control and statistical process control"],
            }
        ],
        "skills": [
            {"name": "Quality Control"},
            {"name": "ISO 9001"},
            {"name": "Statistical Process Control"},
        ],
        "certifications_trainings": [],
        "languages": [{"language": "English", "proficiency": "Fluent"}],
        "availability": {"start_availability": "Immediately", "work_setup": "Onsite"},
    }


def _weak_profile(email="weak@example.com"):
    return {
        "personal_info": {
            "full_name": "Pedro Cruz",
            "contact_email": email,
            "phone": "+63 918 555 0000",
            "location": "Cebu",
        },
        "education_entries": [
            {"level": "High School", "degree_or_course": "High School Diploma", "institution": "Cebu HS"}
        ],
        "work_experience_entries": [],
        "skills": [{"name": "Cooking"}],
        "certifications_trainings": [],
        "languages": [],
        "availability": {},
    }


async def _seed_users_and_jobs(db_session):
    cand = User(fullname="Ana Reyes", email="applicant@example.com", password="x", role="CANDIDATE")
    weak = User(fullname="Pedro Cruz", email="weak@example.com", password="x", role="CANDIDATE")
    hr = User(fullname="HR Staff", email="hr@mariwasa.com", password="x", role="HR")
    admin = User(fullname="Admin User", email="admin@mariwasa.com", password="x", role="ADMIN")
    db_session.add_all([cand, weak, hr, admin])
    await db_session.flush()

    active_job = JobDescription(
        job_id="JOB-QA-100",
        job_title="Quality Control Analyst",
        department="Quality Assurance",
        job_type=JobType.FULL_TIME,
        location="Sto. Tomas, Batangas",
        salary_range="₱25,000 - ₱35,000",
        description="Inspect ceramic tiles using ISO 9001 and SPC.",
        skills_requirements="Quality Control, ISO 9001, Statistical Process Control",
        experience_requirements="2 years in quality assurance",
        education_requirements="Bachelor's degree",
        certifications_requirements="None",
        is_active=True,
        status="ACTIVE",
        eligibility_threshold=80.0,
        assessment_enabled=False,
    )
    draft_job = JobDescription(
        job_id="JOB-DRAFT-200",
        job_title="Draft Plant Engineer",
        department="Engineering",
        job_type=JobType.FULL_TIME,
        location="Batangas",
        description="Plant engineering role.",
        skills_requirements="Quality Control, ISO 9001",
        experience_requirements="1 year",
        education_requirements="Bachelor's degree",
        certifications_requirements="None",
        is_active=False,
        status="DRAFT",
        eligibility_threshold=80.0,
        assessment_enabled=True,
    )
    db_session.add_all([active_job, draft_job])
    await db_session.commit()
    return cand, weak, hr, admin, active_job, draft_job


@pytest.mark.asyncio
async def test_consent_and_resume_autofill_preserves_typed_and_account_email(client, db_session):
    cand, _, _, _, _, _ = await _seed_users_and_jobs(db_session)
    hdr = _auth_header(cand)

    # 1. Without consent -> blocked with 400
    r_no_consent = await client.post(
        "/applicant-profile/autofill-from-resume",
        headers=hdr,
        files={"file": ("resume.txt", b"Resume text for Ana Reyes with QA skills", "text/plain")},
    )
    assert r_no_consent.status_code == 400
    assert "consent" in r_no_consent.json()["detail"].lower()

    # 2. Save a typed phone first + record consent
    await client.put(
        "/applicant-profile/me",
        headers=hdr,
        json={
            "personal_info": {"phone": "+63 917 TYPED"},
            "field_sources": {"personal.phone": "typed"},
        },
    )
    r_cons = await client.post("/applicant-profile/consent", headers=hdr, json={"consent_given": True})
    assert r_cons.status_code == 200
    assert r_cons.json()["ai_consent_given"] is True
    assert r_cons.json()["ai_consent_at"] is not None

    # 3. Mock Gemini extraction -> typed phone NOT overwritten, login email NEVER overwritten
    fake_extract = gemini_service.GeminiTaskResult(
        ok=True,
        data={
            "is_resume": True,
            "document_type": "resume",
            "personal": {
                "full_name": "Ana M. Reyes",
                "email": "different_resume_email@gmail.com",
                "phone": "+63 999 FROM_RESUME",
                "location": "Batangas",
                "address": "",
                "summary": "",
                "linkedin_url": "",
                "portfolio_url": "",
            },
            "education_entries": [{"level": "Bachelor's degree", "degree_or_course": "BS IE", "institution": "BSU"}],
            "work_experience_entries": [],
            "skills": ["Quality Control", "ISO 9001"],
            "certifications_trainings": [],
            "languages": [],
            "availability": {},
            "uncertain_fields": ["personal.address"],
        },
    )
    with patch.object(gemini_service, "extract_resume_to_form", return_value=fake_extract), \
         patch.object(gemini_service, "normalize_profile_fields_with_gemini", return_value=gemini_service.GeminiTaskResult(ok=False)):
        r_auto = await client.post(
            "/applicant-profile/autofill-from-resume",
            headers=hdr,
            files={"file": ("resume.txt", b"Ana M. Reyes QA resume text content", "text/plain")},
        )
    assert r_auto.status_code == 200
    body = r_auto.json()
    assert body["autofill_ok"] is True
    assert body["profile"]["personal_info"]["phone"] == "+63 917 TYPED"
    assert "personal.phone" in body["skipped_typed_fields"]
    # Account login email preserved!
    assert body["profile"]["personal_info"]["contact_email"] == "applicant@example.com"
    assert body["profile"]["field_sources"]["personal.full_name"] == "filled_from_resume"

    # 4. Image-only / unreadable PDF when Gemini fails -> manual_fallback=True (NOT rejected with 400!)
    with patch.object(gemini_service, "extract_resume_to_form", return_value=gemini_service.GeminiTaskResult(ok=False, error_category="timeout", user_message="Service busy")):
        r_img = await client.post(
            "/applicant-profile/autofill-from-resume",
            headers=hdr,
            files={"file": ("scanned.pdf", b"%PDF-1.4\n%%EOF", "application/pdf")},
        )
    assert r_img.status_code == 200
    assert r_img.json()["autofill_ok"] is False
    assert r_img.json()["manual_fallback"] is True


@pytest.mark.asyncio
async def test_eligibility_gate_79_blocked_80_passes_bypass_rejected_recheck_limit_and_no_pct(client, db_session):
    cand, weak, hr, admin, active_job, _ = await _seed_users_and_jobs(db_session)
    cand_hdr = _auth_header(cand)
    weak_hdr = _auth_header(weak)
    admin_hdr = _auth_header(admin)

    # 1. Direct API bypass to POST /applications without passing eligibility check -> REJECTED (400)
    r_bypass = await client.post(
        "/applications",
        headers=cand_hdr,
        json={
            "job_id": active_job.job_id,
            "candidate_name": "Ana Reyes",
            "candidate_email": cand.email,
            "skills": ["Quality Control"],
        },
    )
    assert r_bypass.status_code == 400

    # 2. Score 79% -> BLOCKED with exact neutral message & ZERO percentages
    with patch.object(gemini_service, "is_gemini_enabled", return_value=False), \
         patch("app.services.eligibility_flow_service.evaluate_structured_profile_deterministic", return_value={
             "match_percentage": 79.0,
             "skills_status": "Partially meets",
             "skills_score": 75.0,
             "missing_skills": ["Statistical Process Control"],
             "experience_status": "Meets requirement",
             "education_status": "Meets requirement",
             "certifications_status": "Not required",
             "completeness_score": 100.0,
             "eligible_to_apply": False,
             "meets_threshold": False,
         }):
        r_79 = await client.post(
            f"/application-flow/jobs/{active_job.job_id}/eligibility-check",
            headers=weak_hdr,
            json={"form_snapshot": _weak_profile(weak.email), "followup_answers": []},
        )
    assert r_79.status_code == 200
    b79 = r_79.json()
    assert b79["passed"] is False
    assert b79["can_submit"] is False
    assert "does not meet the main requirements" in b79["message"]
    assert "%" not in json.dumps(b79)
    _assert_no_score_keys_recursive(b79)

    # Re-check limit enforcement (default max_rechecks=2 -> total 3 attempts; 4th attempt rejected!)
    with patch.object(gemini_service, "is_gemini_enabled", return_value=False), \
         patch("app.services.eligibility_flow_service.evaluate_structured_profile_deterministic", return_value={
             "match_percentage": 50.0, "missing_skills": ["ISO 9001"], "eligible_to_apply": False,
         }):
        r_att2 = await client.post(
            f"/application-flow/jobs/{active_job.job_id}/eligibility-check",
            headers=weak_hdr,
            json={"form_snapshot": _weak_profile(weak.email), "followup_answers": []},
        )
        r_att3 = await client.post(
            f"/application-flow/jobs/{active_job.job_id}/eligibility-check",
            headers=weak_hdr,
            json={"form_snapshot": _weak_profile(weak.email), "followup_answers": []},
        )
        r_att4 = await client.post(
            f"/application-flow/jobs/{active_job.job_id}/eligibility-check",
            headers=weak_hdr,
            json={"form_snapshot": _weak_profile(weak.email), "followup_answers": []},
        )
    assert r_att2.status_code == 200 and r_att2.json()["rechecks_remaining"] == 1
    assert r_att3.status_code == 200 and r_att3.json()["rechecks_remaining"] == 0 and r_att3.json()["can_recheck"] is False
    assert r_att4.status_code == 400

    # Admin sees not-eligible attempts list; HR pool has ZERO applications from weak candidate!
    r_audit = await client.get("/admins/not-eligible-attempts", headers=admin_hdr)
    assert r_audit.status_code == 200
    assert r_audit.json()["count"] == 3
    r_hr_apps = await client.get("/applications/")
    assert len(r_hr_apps.json()) == 0

    # 3. Score 80% -> PASSES
    strong = _strong_profile(cand.email)
    with patch.object(gemini_service, "is_gemini_enabled", return_value=False), \
         patch("app.services.eligibility_flow_service.evaluate_structured_profile_deterministic", return_value={
             "match_percentage": 80.0,
             "skills_score": 85.0,
             "experience_score": 80.0,
             "education_score": 100.0,
             "certifications_score": 100.0,
             "completeness_score": 100.0,
             "matched_skills": ["Quality Control", "ISO 9001"],
             "missing_skills": [],
             "eligible_to_apply": True,
             "meets_threshold": True,
         }):
        r_80 = await client.post(
            f"/application-flow/jobs/{active_job.job_id}/eligibility-check",
            headers=cand_hdr,
            json={"form_snapshot": strong, "followup_answers": []},
        )
    assert r_80.status_code == 200
    b80 = r_80.json()
    assert b80["passed"] is True
    assert b80["can_submit"] is True
    _assert_no_score_keys_recursive(b80)

    # 4. Editing form/answers AFTER the check invalidates inputs_hash -> server REJECTS!
    tampered = json.loads(json.dumps(strong))
    tampered["skills"].append({"name": "Fake Added Skill"})
    r_tampered = await client.post(
        "/applications",
        headers=cand_hdr,
        json={
            "job_id": active_job.job_id,
            "candidate_name": "Ana Reyes",
            "candidate_email": cand.email,
            "eligibility_evaluation_id": b80["evaluation_id"],
            "eligibility_inputs_hash": b80["inputs_hash"],
            "form_snapshot": tampered,
            "followup_answers": [],
        },
    )
    assert r_tampered.status_code == 400
    assert "modified" in r_tampered.json()["detail"].lower()

    # 5. Submitting unmodified passing check -> SUCCEEDS, and applicant response has ZERO percentages!
    r_sub = await client.post(
        "/applications",
        headers=cand_hdr,
        json={
            "job_id": active_job.job_id,
            "candidate_name": "Ana Reyes",
            "candidate_email": cand.email,
            "eligibility_evaluation_id": b80["evaluation_id"],
            "eligibility_inputs_hash": b80["inputs_hash"],
            "form_snapshot": strong,
            "followup_answers": [],
        },
    )
    assert r_sub.status_code == 201
    _assert_no_score_keys_recursive(r_sub.json())

    # GET /applications/my as candidate -> ZERO score keys!
    r_my = await client.get("/applications/my", headers=cand_hdr)
    assert r_my.status_code == 200
    _assert_no_score_keys_recursive(r_my.json())

    # HR still sees match_score = 80.0!
    r_hr_view = await client.get(f"/applications/{r_sub.json()['id']}", headers=_auth_header(hr))
    assert r_hr_view.status_code == 200
    assert r_hr_view.json()["match_score"] == 80.0


@pytest.mark.asyncio
async def test_gemini_failure_never_rejects_sets_pending_eligibility(client, db_session):
    _, weak, _, _, active_job, _ = await _seed_users_and_jobs(db_session)
    hdr = _auth_header(weak)

    with patch.object(gemini_service, "is_gemini_enabled", return_value=True), \
         patch.object(
             gemini_service,
             "normalize_profile_fields_with_gemini",
             return_value=gemini_service.GeminiTaskResult(ok=False, error_category="rate_limited", user_message="Busy"),
         ):
        r_chk = await client.post(
            f"/application-flow/jobs/{active_job.job_id}/eligibility-check",
            headers=hdr,
            json={"form_snapshot": _weak_profile(weak.email), "followup_answers": []},
        )
    assert r_chk.status_code == 200
    body = r_chk.json()
    assert body["status"] == "PENDING_AI"
    assert body["can_submit"] is True

    r_sub = await client.post(
        "/applications",
        headers=hdr,
        json={
            "job_id": active_job.job_id,
            "candidate_name": "Pedro Cruz",
            "candidate_email": weak.email,
            "eligibility_evaluation_id": body["evaluation_id"],
            "eligibility_inputs_hash": body["inputs_hash"],
            "form_snapshot": _weak_profile(weak.email),
            "followup_answers": [],
        },
    )
    assert r_sub.status_code == 201
    assert r_sub.json()["status"] == "Eligibility check pending"


@pytest.mark.asyncio
async def test_general_recommendations_active_only_no_pct_and_empty_message(client, db_session):
    cand, weak, _, _, active_job, draft_job = await _seed_users_and_jobs(db_session)

    # Strong profile -> gets ONLY Active job, ZERO percentages, Draft job excluded
    with patch.object(gemini_service, "is_gemini_enabled", return_value=False):
        r_good = await client.post(
            "/application-flow/recommendations",
            headers=_auth_header(cand),
            json={"form_snapshot": _strong_profile(cand.email)},
        )
    assert r_good.status_code == 200
    bg = r_good.json()
    assert bg["total_count"] == 1
    assert bg["recommendations"][0]["job_id"] == active_job.job_id
    assert len(bg["recommendations"][0]["reasons"]) >= 1
    assert "%" not in json.dumps(bg)
    _assert_no_score_keys_recursive(bg)

    # Weak profile -> respectful empty message
    with patch.object(gemini_service, "is_gemini_enabled", return_value=False):
        r_empty = await client.post(
            "/application-flow/recommendations",
            headers=_auth_header(weak),
            json={"form_snapshot": _weak_profile(weak.email)},
        )
    assert r_empty.status_code == 200
    be = r_empty.json()
    assert be["total_count"] == 0
    assert "couldn't find an open position" in be["empty_message"].lower()


@pytest.mark.asyncio
async def test_phase6_assessment_approval_keys_hidden_decision_and_offer_flow(client, db_session):
    cand, _, hr, admin, active_job, draft_job = await _seed_users_and_jobs(db_session)
    cand_hdr = _auth_header(cand)
    hr_hdr = _auth_header(hr)

    # 1. Draft job with assessment_enabled=True CANNOT go Active before HR approves assessment
    r_act_fail = await client.patch(
        f"/admins/jobs/{draft_job.job_id}/status",
        headers=_auth_header(admin),
        json={"status": "ACTIVE"},
    )
    assert r_act_fail.status_code == 400
    assert "approve" in r_act_fail.json()["detail"].lower()

    # 2. Generate assessment (mocked Gemini) -> Approve -> Now activating succeeds!
    fake_assess = gemini_service.GeminiTaskResult(
        ok=True,
        data={
            "title": "Plant Engineer Assessment",
            "instructions": "Answer honestly.",
            "recommended_time_limit_minutes": 30,
            "recommended_passing_score": 70.0,
            "questions": [
                {
                    "id": "q1",
                    "question_type": "mcq",
                    "prompt": "Which standard covers quality management?",
                    "options": ["ISO 9001", "ISO 1234", "HTML5", "SMTP"],
                    "correct_option_index": 0,
                    "points": 50,
                },
                {
                    "id": "q2",
                    "question_type": "short_answer",
                    "prompt": "How do you investigate a recurring defect on the line?",
                    "sample_answer": "Quarantine, collect data, run 5-Whys root cause analysis.",
                    "rubric": "Mentions containment and root cause analysis.",
                    "points": 50,
                },
            ],
        },
    )
    with patch.object(gemini_service, "generate_job_assessment_draft", return_value=fake_assess):
        r_gen = await client.post(f"/assessments/jobs/{draft_job.job_id}/generate", headers=hr_hdr, json={})
    assert r_gen.status_code == 200
    assert r_gen.json()["is_approved"] is False

    r_app = await client.post(f"/assessments/jobs/{draft_job.job_id}/approve", headers=hr_hdr)
    assert r_app.status_code == 200
    assert r_app.json()["is_approved"] is True

    r_act_ok = await client.patch(
        f"/admins/jobs/{draft_job.job_id}/status",
        headers=_auth_header(admin),
        json={"status": "ACTIVE"},
    )
    assert r_act_ok.status_code == 200

    # 3. Candidate passes eligibility & applies to draft_job (now Active)
    strong = _strong_profile(cand.email)
    with patch.object(gemini_service, "is_gemini_enabled", return_value=False):
        r_chk = await client.post(
            f"/application-flow/jobs/{draft_job.job_id}/eligibility-check",
            headers=cand_hdr,
            json={"form_snapshot": strong, "followup_answers": []},
        )
    chk = r_chk.json()
    assert chk["can_submit"] is True
    r_sub = await client.post(
        "/applications",
        headers=cand_hdr,
        json={
            "job_id": draft_job.job_id,
            "candidate_name": "Ana Reyes",
            "candidate_email": cand.email,
            "eligibility_evaluation_id": chk["evaluation_id"],
            "eligibility_inputs_hash": chk["inputs_hash"],
            "form_snapshot": strong,
            "followup_answers": [],
        },
    )
    app_id = r_sub.json()["id"]

    # 4. HR sends assessment -> Candidate fetches it -> ANSWER KEYS STRICTLY HIDDEN!
    r_send = await client.post(f"/assessments/applications/{app_id}/send", headers=hr_hdr, json={})
    assert r_send.status_code == 200

    r_take = await client.get(f"/assessments/applications/{app_id}/take", headers=cand_hdr)
    assert r_take.status_code == 200
    take_str = json.dumps(r_take.json())
    assert "correct_option_index" not in take_str
    assert "sample_answer" not in take_str
    assert "rubric" not in take_str

    # Start -> Autosave -> Submit (mock Gemini open-answer scoring) -> One attempt enforced!
    assert (await client.post(f"/assessments/applications/{app_id}/start", headers=cand_hdr, json={"honesty_confirmed": True})).status_code == 200
    assert (await client.patch(f"/assessments/applications/{app_id}/autosave", headers=cand_hdr, json={"answers": {"q1": {"selected_option": 0}}})).status_code == 200

    with patch.object(
        gemini_service,
        "suggest_open_answer_score",
        return_value=gemini_service.GeminiTaskResult(
            ok=True,
            data={"suggested_score": 45.0, "max_points": 50.0, "rationale": "Clear containment and root cause.", "confidence": 0.9, "requires_hr_confirmation": True},
        ),
    ):
        r_asub = await client.post(
            f"/assessments/applications/{app_id}/submit",
            headers=cand_hdr,
            json={"answers": {"q1": {"selected_option": 0}, "q2": {"text_answer": "Quarantine and 5-Whys root cause."}}},
        )
    assert r_asub.status_code == 200
    # Second attempt blocked!
    assert (await client.post(f"/assessments/applications/{app_id}/start", headers=cand_hdr, json={"honesty_confirmed": True})).status_code == 400

    # HR reviews & confirms score (50 MCQ + 45 open = 95/100)
    r_rev = await client.post(
        f"/assessments/applications/{app_id}/review",
        headers=hr_hdr,
        json={"open_confirmed_scores": {"q2": {"score": 45.0, "max_points": 50.0, "hr_comment": "Great answer"}}, "hr_notes": "Recommend for Final Interview"},
    )
    assert r_rev.status_code == 200
    assert r_rev.json()["percentage_score"] == 95.0

    # 5. HR Decision = Selected -> Send Offer -> Applicant Accepts!
    r_dec = await client.post(
        f"/applications/{app_id}/decision",
        headers=hr_hdr,
        json={"decision": "SELECTED", "note": "Top finalist", "message": "Welcome to Mariwasa!"},
    )
    assert r_dec.status_code == 200
    assert r_dec.json()["status"].upper() == "SELECTED"
    assert r_dec.json()["status_display"] == "Selected"

    r_offer = await client.post(
        f"/offers/applications/{app_id}",
        headers=hr_hdr,
        json={
            "position_title": "Draft Plant Engineer",
            "salary": "₱38,000 / month",
            "start_date": "2027-01-15",
            "expiry_date": (datetime.utcnow() + timedelta(days=7)).isoformat(),
            "notes": "Includes HMO and allowances.",
        },
    )
    assert r_offer.status_code == 200
    assert r_offer.json()["status"] == "OFFER_SENT"

    r_acc = await client.post(
        f"/offers/applications/{app_id}/respond",
        headers=cand_hdr,
        json={"action": "ACCEPT", "applicant_note": "Excited to join!"},
    )
    assert r_acc.status_code == 200
    assert r_acc.json()["status"] == "ACCEPTED"
