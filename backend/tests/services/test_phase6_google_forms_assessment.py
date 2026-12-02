"""
Phase 6 Automated Tests: Assessment via Google Forms
- Responder link validation (`https://docs.google.com/forms/.../viewform`, `forms.gle/...`, rejects `/edit`, `http://`, external domains)
- Public job listing strips internal Google Form URLs/IDs; `GET /assessments/config` & `POST /assessments/test-connection`
  report service account email, quiz/application-code verification, and clear permission/API error messages
- Assignment (manual by HR & automatic on `Passed initial interview` when `assessment_auto_send=True`)
- Applicant flow (`Assigned -> In progress -> Submitted -> Scored`, prefilled embed URL, `"I have submitted"` immediate check,
  and strict zero-score / zero-answer serialization returning `"Assessment completed"`)
- Google Forms API sync: matches `application_code`, converts quiz points to 0–100, accepts ONLY first chronological response,
  flags 2nd submission as `duplicate` and unknown code as `unmatched` in HR review list
- Open-ended question grading + optional Gemini suggestion (`requires_hr_confirmation=True`)
- Fallbacks: Google Forms CSV export upload & HR manual score entry
- Deadlines & Retention: 24h reminder + HR overdue alert (NO auto-rejection), and retention anonymization scrubbing answers/emails
"""

from datetime import datetime, timedelta
from unittest.mock import patch

import pytest
from sqlalchemy import select

from app.models import Candidate, HR, JobApplication, JobDescription
from app.models.assessment import AssessmentAssignment, AssessmentReviewItem
from app.models.notification import Notification
from app.schemas.gemini_schemas import GeminiTaskResult
from app.services import assessment_service, consent_service, retention_service, status_management_service
from app.utils.auth import create_access_token, hash_password


def _auth_headers(user) -> dict:
    token = create_access_token(
        {
            "sub": user.email,
            "email": user.email,
            "id": user.id,
            "role": user.role,
        }
    )
    return {"Authorization": f"Bearer {token}"}


async def _make_hr(db_session, email: str = "hr.phase6@mariwasa.com") -> HR:
    hr = HR(
        fullname="HR Phase6",
        email=email,
        password=hash_password("TestPass123!"),
        role="HR",
        company_name="Mariwasa Siam Ceramics",
    )
    db_session.add(hr)
    await db_session.commit()
    await db_session.refresh(hr)
    return hr


async def _make_candidate(db_session, email: str, fullname: str = "Cand Phase6") -> Candidate:
    cand = Candidate(
        fullname=fullname,
        email=email,
        password=hash_password("TestPass123!"),
        role="CANDIDATE",
    )
    db_session.add(cand)
    await db_session.commit()
    await db_session.refresh(cand)
    return cand


async def _make_application(
    db_session,
    *,
    job: JobDescription,
    cand: Candidate,
    status_str: str = "Interviewed",
) -> JobApplication:
    app_row = JobApplication(
        job_id=job.id,
        user_id=cand.id,
        candidate_name=cand.fullname,
        candidate_email=cand.email,
        phone="09171234567",
        location="Sto. Tomas, Batangas",
        status=status_str,
        match_score=88.0,
    )
    db_session.add(app_row)
    await db_session.commit()
    await db_session.refresh(app_row)
    return app_row


class _FakeHttp403Error(Exception):
    class resp:
        status = 403


@pytest.mark.asyncio
async def test_link_validation_public_sanitization_and_test_connection(client, db_session):
    hr = await _make_hr(db_session, "hr.link.p6@mariwasa.com")
    cand = await _make_candidate(db_session, "cand.link.p6@example.com")

    # 1. Reject /edit links and non-Google domains on job creation
    bad_edit_job = {
        "job_id": "P6-BAD-01",
        "job_title": "QA Chemist",
        "department": "Quality Assurance",
        "job_type": "Full-Time",
        "location": "Sto. Tomas, Batangas",
        "salary_range": "30k-40k",
        "description": "Test ceramic glazes.",
        "skills_requirements": "Laboratory Testing",
        "assessment_form_url": "https://docs.google.com/forms/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit",
    }
    r_bad = await client.post("/jobs", json=bad_edit_job, headers=_auth_headers(hr))
    assert r_bad.status_code == 422

    bad_domain_job = {**bad_edit_job, "assessment_form_url": "https://evil.example.com/forms/viewform"}
    assert (await client.post("/jobs", json=bad_domain_job, headers=_auth_headers(hr))).status_code == 422

    # 2. Accept valid responder link (and normalize forms.gle/...) + verify public listing hides form URL
    good_job = {
        **bad_edit_job,
        "job_id": "P6-GOOD-01",
        "status": "ACTIVE",
        "is_active": True,
        "assessment_form_url": "https://docs.google.com/forms/d/e/1FAIpQLSeValidResponderSlug12345/viewform?usp=pp_url&entry.987654321=CODE",
        "assessment_form_id": "https://docs.google.com/forms/d/1RealFormEditIdAbcDef123456/edit",
        "assessment_deadline_days": 4,
        "assessment_instructions": "Answer all items within 30 minutes.",
        "assessment_auto_send": True,
    }
    r_ok = await client.post("/jobs", json=good_job, headers=_auth_headers(hr))
    assert r_ok.status_code == 201, r_ok.text
    created_data = r_ok.json()
    assert created_data["assessment_form_id"] == "1RealFormEditIdAbcDef123456"
    assert created_data["assessment_prefill_entry"] == "entry.987654321"

    # Candidate / public GET /jobs NEVER exposes raw Google Form URL or Form ID
    pub_list = await client.get("/jobs", headers=_auth_headers(cand))
    assert pub_list.status_code == 200
    pub_job = next(j for j in pub_list.json() if j["job_id"] == "P6-GOOD-01")
    assert pub_job.get("assessment_form_url") is None
    assert pub_job.get("assessment_form_id") is None

    # 3. GET /assessments/config exposes service account email + setup instructions (no private key)
    cfg = await client.get("/assessments/config", headers=_auth_headers(hr))
    assert cfg.status_code == 200
    assert "service_account_email" in cfg.json()
    assert len(cfg.json()["setup_instructions"]) >= 4

    # 4. POST /assessments/test-connection: happy path + 403 permission error handling
    fake_sa = {
        "service_account_email": "forms-reader@mariwasa-test.iam.gserviceaccount.com",
        "api_configured": True,
        "_credentials_dict": {"client_email": "forms-reader@mariwasa-test.iam.gserviceaccount.com"},
    }
    fake_meta = {
        "info": {"title": "QA Chemist Technical Quiz"},
        "settings": {"quizSettings": {"isQuiz": True}},
        "items": [
            {
                "title": "Application code",
                "questionItem": {
                    "question": {"questionId": "q_code", "textQuestion": {"paragraph": False}}
                },
            },
            {
                "title": "Specific gravity formula",
                "questionItem": {
                    "question": {
                        "questionId": "q_1",
                        "grading": {
                            "pointValue": 10,
                            "correctAnswers": {"answers": [{"value": "B"}]},
                        },
                    }
                },
            },
        ],
    }
    with (
        patch.object(assessment_service, "get_google_forms_service_account_info", return_value=fake_sa),
        patch.object(assessment_service, "_fetch_google_form_metadata_sync", return_value=fake_meta),
    ):
        tc_ok = await client.post(
            "/assessments/test-connection",
            json={
                "form_url": "forms.gle/ShortSlug99",
                "form_id": "1RealFormEditIdAbcDef123456",
            },
            headers=_auth_headers(hr),
        )
        assert tc_ok.status_code == 200
        tc_body = tc_ok.json()
        assert tc_body["ok"] is True
        assert tc_body["normalized_url"] == "https://forms.gle/ShortSlug99"
        assert tc_body["is_quiz"] is True
        assert tc_body["has_application_code_question"] is True

    with (
        patch.object(assessment_service, "get_google_forms_service_account_info", return_value=fake_sa),
        patch.object(
            assessment_service,
            "_fetch_google_form_metadata_sync",
            side_effect=_FakeHttp403Error("403 Permission denied"),
        ),
    ):
        tc_403 = await client.post(
            "/assessments/test-connection",
            json={
                "form_url": "https://forms.gle/ShortSlug99",
                "form_id": "1RealFormEditIdAbcDef123456",
            },
            headers=_auth_headers(hr),
        )
        assert tc_403.status_code == 200
        tc_403_body = tc_403.json()
        assert tc_403_body["ok"] is False
        assert tc_403_body["error_category"] == "permission_denied"
        assert "forms-reader@mariwasa-test.iam.gserviceaccount.com" in tc_403_body["message"]


@pytest.mark.asyncio
async def test_auto_assign_sync_first_response_duplicates_open_ended_and_zero_applicant_scores(
    client, db_session
):
    hr = await _make_hr(db_session, "hr.sync.p6@mariwasa.com")
    cand = await _make_candidate(db_session, "cand.sync.p6@example.com", "Juan Dela Cruz")

    job = JobDescription(
        job_id="P6-SYNC-01",
        job_title="Electrical Maintenance Engineer",
        department="Engineering",
        location="Sto. Tomas, Batangas",
        job_type="Full-Time",
        salary_range="45k-60k",
        description="Maintain plant electrical systems.",
        skills_requirements="PLC",
        status="ACTIVE",
        is_active=True,
        assessment_form_url="https://docs.google.com/forms/d/e/1FAIpQLSeSyncForm12345/viewform",
        assessment_form_id="1SyncFormIdAbcDefGhIjKlMnOpQr",
        assessment_prefill_entry="entry.555666",
        assessment_deadline_days=3,
        assessment_instructions="Keep your Application code unchanged.",
        assessment_auto_send=True,
    )
    db_session.add(job)
    await db_session.commit()
    await db_session.refresh(job)

    app_row = await _make_application(db_session, job=job, cand=cand, status_str="Interviewed")

    # 1. Auto-assigns when HR sets status to "Passed initial interview" (assessment_auto_send=True)
    await status_management_service.apply_application_status_change(
        db=db_session,
        application=app_row,
        new_status="Passed initial interview",
        changed_by=f"HR ({hr.email})",
        change_type="manual",
        send_email=False,
    )

    my_res = await client.get(f"/assessments/my/{app_row.id}", headers=_auth_headers(cand))
    assert my_res.status_code == 200
    my_view = my_res.json()
    assert my_view["status"] == "Assigned"
    app_code = my_view["application_code"]
    assert app_code.startswith("MRC-")
    assert f"entry.555666={app_code}" in my_view["embed_url"]
    assert "embedded=true" in my_view["embed_url"]
    assert "assessment_score" not in my_view
    assert "raw_answers" not in my_view

    # 2. Applicant opens form -> status becomes "In progress"
    st_res = await client.post(f"/assessments/my/{app_row.id}/start", headers=_auth_headers(cand))
    assert st_res.status_code == 200
    assert st_res.json()["status"] == "In progress"

    # 3. Mock Google Forms API with:
    #    - 1st valid submission for `app_code` (earns 16/20 auto MCQ + 1 unscored 5-pt open-ended = 25 max)
    #    - 2nd duplicate submission for `app_code` (later timestamp, higher score 20/20 -> MUST be ignored & flagged duplicate!)
    #    - 3rd submission with unknown code `MRC-99999-XXXX` -> MUST be flagged unmatched!
    fake_form_meta = {
        "info": {"title": "Electrical Maintenance Quiz"},
        "settings": {"quizSettings": {"isQuiz": True}},
        "items": [
            {
                "title": "Application code",
                "questionItem": {
                    "question": {"questionId": "q_code", "textQuestion": {"paragraph": False}}
                },
            },
            {
                "title": "Three-phase power calculation",
                "questionItem": {
                    "question": {
                        "questionId": "q_mcq1",
                        "grading": {
                            "pointValue": 20,
                            "correctAnswers": {"answers": [{"value": "400V"}]},
                        },
                    }
                },
            },
            {
                "title": "Explain lockout-tagout steps before servicing a kiln panel",
                "questionItem": {
                    "question": {
                        "questionId": "q_essay1",
                        "textQuestion": {"paragraph": True},
                        "grading": {"pointValue": 5},
                    }
                },
            },
        ],
    }
    fake_responses = [
        # Intentionally out of order in API list to prove chronological sorting picks the FIRST valid response!
        {
            "responseId": "resp_second_duplicate",
            "createTime": "2026-12-01T08:15:00Z",
            "respondentEmail": cand.email,
            "answers": {
                "q_code": {"textAnswers": {"answers": [{"value": app_code}]}},
                "q_mcq1": {
                    "textAnswers": {"answers": [{"value": "400V"}]},
                    "grade": {"score": 20},
                },
                "q_essay1": {"textAnswers": {"answers": [{"value": "Second attempt answer"}]}},
            },
        },
        {
            "responseId": "resp_first_valid",
            "createTime": "2026-12-01T08:00:00Z",
            "respondentEmail": cand.email,
            "answers": {
                "q_code": {"textAnswers": {"answers": [{"value": app_code}]}},
                "q_mcq1": {
                    "textAnswers": {"answers": [{"value": "400V"}]},
                    "grade": {"score": 16},
                },
                "q_essay1": {
                    "textAnswers": {
                        "answers": [
                            {
                                "value": "Isolate breaker, apply personal lock and tag, verify zero voltage."
                            }
                        ]
                    }
                },
            },
        },
        {
            "responseId": "resp_unknown_code",
            "createTime": "2026-12-01T08:05:00Z",
            "respondentEmail": "stranger@example.com",
            "answers": {
                "q_code": {"textAnswers": {"answers": [{"value": "MRC-99999-ZZZZ"}]}},
                "q_mcq1": {"textAnswers": {"answers": [{"value": "230V"}]}, "grade": {"score": 0}},
            },
        },
    ]

    with patch.object(
        assessment_service,
        "_fetch_google_form_definition_and_responses_sync",
        return_value=(fake_form_meta, fake_responses),
    ):
        # Applicant clicks "I have submitted" -> triggers immediate sync!
        sub_res = await client.post(
            f"/assessments/my/{app_row.id}/confirm-submitted", headers=_auth_headers(cand)
        )
        assert sub_res.status_code == 200
        sub_view = sub_res.json()
        assert sub_view["status"] == "Submitted"  # Open-ended still awaiting HR confirmation
        assert sub_view["completed"] is True
        assert sub_view["completed_label"] == "Assessment completed"
        assert "assessment_score" not in sub_view
        assert "raw_answers" not in sub_view

    # 4. HR inspects candidate assessment & review items
    hr_asg_res = await client.get(
        f"/assessments/applications/{app_row.id}", headers=_auth_headers(hr)
    )
    assert hr_asg_res.status_code == 200
    hr_asg = hr_asg_res.json()["assessment"]
    assert hr_asg["matched_response_id"] == "resp_first_valid"
    assert hr_asg["auto_earned_points"] == 16.0
    assert hr_asg["total_max_points"] == 25.0
    assert hr_asg["has_unscored_open_ended"] is True

    rev_res = await client.get(f"/assessments/jobs/{job.job_id}/review-items", headers=_auth_headers(hr))
    assert rev_res.status_code == 200
    rev_items = rev_res.json()["items"]
    issue_types = {it["response_id"]: it["issue_type"] for it in rev_items}
    assert issue_types["resp_second_duplicate"] == "duplicate"
    assert issue_types["resp_unknown_code"] == "unmatched"

    # HR resolves a review item
    dup_item_id = next(it["id"] for it in rev_items if it["response_id"] == "resp_second_duplicate")
    res_ok = await client.post(
        f"/assessments/review-items/{dup_item_id}/resolve",
        json={"resolution_note": "Duplicate attempt ignored per one-attempt rule."},
        headers=_auth_headers(hr),
    )
    assert res_ok.status_code == 200
    assert res_ok.json()["resolved"] is True

    # 5. HR requests optional Gemini suggestion for open-ended answer, then confirms score (4/5 -> 20/25 = 80.0%)
    await consent_service.record_applicant_consent(db_session, cand.id, consent_given=True)
    fake_gemini = GeminiTaskResult(
        ok=True,
        data={
            "suggested_score": 4.0,
            "max_points": 5.0,
            "rationale": "Covers breaker isolation, personal lock/tag, and zero-energy verification.",
            "confidence": 0.9,
            "requires_hr_confirmation": True,
        },
    )
    with patch.object(assessment_service.gemini_service, "suggest_open_answer_score", return_value=fake_gemini):
        sug_res = await client.post(
            f"/assessments/applications/{app_row.id}/suggest-open-score",
            json={
                "question_id": "q_essay1",
                "question_title": "Explain lockout-tagout steps",
                "applicant_answer": "Isolate breaker, apply personal lock and tag, verify zero voltage.",
                "max_points": 5.0,
            },
            headers=_auth_headers(hr),
        )
        assert sug_res.status_code == 200
        assert sug_res.json()["suggested_score"] == 4.0
        assert sug_res.json()["requires_hr_confirmation"] is True

    grade_res = await client.post(
        f"/assessments/applications/{app_row.id}/grade-open-answers",
        json={"grades": [{"question_id": "q_essay1", "points": 4.0}], "hr_notes": "Verified LOTO answer."},
        headers=_auth_headers(hr),
    )
    assert grade_res.status_code == 200
    graded = grade_res.json()
    assert graded["status"] == "Scored"
    assert graded["total_earned_points"] == 20.0
    assert graded["total_max_points"] == 25.0
    assert graded["assessment_score"] == 80.0

    # 6. Applicant STILL sees ONLY "Assessment completed" and status "Scored" — ZERO scores or answers!
    final_cand_view = (
        await client.get(f"/assessments/my/{app_row.id}", headers=_auth_headers(cand))
    ).json()
    assert final_cand_view["status"] == "Scored"
    assert final_cand_view["completed_label"] == "Assessment completed"
    for forbidden_key in (
        "assessment_score",
        "raw_answers",
        "auto_earned_points",
        "total_earned_points",
        "hr_notes",
    ):
        assert forbidden_key not in final_cand_view


@pytest.mark.asyncio
async def test_csv_fallback_manual_score_deadline_no_autoreject_and_retention_anonymization(
    client, db_session
):
    hr = await _make_hr(db_session, "hr.fallback.p6@mariwasa.com")
    cand1 = await _make_candidate(db_session, "cand1.csv.p6@example.com", "Maria Santos")
    cand2 = await _make_candidate(db_session, "cand2.overdue.p6@example.com", "Pedro Reyes")

    job = JobDescription(
        job_id="P6-CSV-01",
        job_title="Process Control Specialist",
        department="Manufacturing",
        location="Sto. Tomas, Batangas",
        job_type="Full-Time",
        salary_range="35k-50k",
        description="Monitor kiln temperature curves.",
        skills_requirements="Process Control",
        status="ACTIVE",
        is_active=True,
        assessment_form_url="https://forms.gle/ProcessQuizSlug1",
        assessment_deadline_days=2,
        assessment_auto_send=False,
    )
    db_session.add(job)
    await db_session.commit()
    await db_session.refresh(job)

    app1 = await _make_application(db_session, job=job, cand=cand1, status_str="Passed initial interview")
    app2 = await _make_application(db_session, job=job, cand=cand2, status_str="Passed initial interview")

    # HR assigns assessments manually
    r_asg1 = await client.post(
        f"/assessments/applications/{app1.id}/assign", headers=_auth_headers(hr)
    )
    r_asg2 = await client.post(
        f"/assessments/applications/{app2.id}/assign", headers=_auth_headers(hr)
    )
    assert r_asg1.status_code == 200
    assert r_asg2.status_code == 200
    code1 = r_asg1.json()["application_code"]

    # 1. Google Forms CSV export upload fallback (18 / 20 -> 90.0, plus duplicate row & unmatched row)
    csv_body = (
        "Timestamp,Email Address,Score,Application code,What is the target firing temp?\n"
        f"2026/12/01 09:00:00,{cand1.email},18 / 20,{code1},1180C\n"
        f"2026/12/01 09:10:00,{cand1.email},20 / 20,{code1},1185C\n"
        "2026/12/01 09:15:00,unknown@example.com,10 / 20,MRC-00000-BAD1,1000C\n"
    )
    csv_res = await client.post(
        f"/assessments/jobs/{job.job_id}/import-csv",
        files={"file": ("responses.csv", csv_body.encode("utf-8"), "text/csv")},
        headers=_auth_headers(hr),
    )
    assert csv_res.status_code == 200, csv_res.text
    assert csv_res.json()["matched_new"] == 1
    assert csv_res.json()["duplicates_flagged"] == 1
    assert csv_res.json()["unmatched_flagged"] == 1

    asg1_detail = (
        await client.get(f"/assessments/applications/{app1.id}", headers=_auth_headers(hr))
    ).json()["assessment"]
    assert asg1_detail["assessment_score"] == 90.0
    assert asg1_detail["status"] == "Scored"

    # 2. Deadline reminders & expiry on `app2`:
    #    - Set deadline 12 hours away -> sends 24h reminder to candidate
    asg2_row = (
        await db_session.execute(
            select(AssessmentAssignment).where(AssessmentAssignment.application_id == app2.id)
        )
    ).scalar_one()
    asg2_row.deadline_at = datetime.utcnow() + timedelta(hours=12)
    await db_session.commit()

    sweep1 = await assessment_service.process_assessment_deadlines_and_polling(db_session)
    assert sweep1["reminders_sent"] == 1

    #    - Move deadline to 2 hours ago -> alerts HR once, NEVER auto-rejects `app2`!
    asg2_row.deadline_at = datetime.utcnow() - timedelta(hours=2)
    await db_session.commit()

    sweep2 = await assessment_service.process_assessment_deadlines_and_polling(db_session)
    assert sweep2["expired_hr_alerts"] == 1

    await db_session.refresh(app2)
    assert app2.status in ("Assessment", "ASSESSMENT")  # Advanced to Assessment on assign and NOT auto-rejected!

    hr_notifs = (
        await db_session.execute(
            select(Notification).where(Notification.type == "assessment_deadline_expired")
        )
    ).scalars().all()
    assert len(hr_notifs) >= 1

    # 3. Manual score fallback for `app2`
    man_res = await client.post(
        f"/assessments/applications/{app2.id}/manual-score",
        json={"assessment_score": 77.5, "hr_notes": "Completed proctored paper fallback."},
        headers=_auth_headers(hr),
    )
    assert man_res.status_code == 200
    assert man_res.json()["assessment_score"] == 77.5
    assert man_res.json()["scoring_source"] == "manual_hr"

    # 4. Retention anonymization scrubs respondent_email, raw_answers, hr_notes & review items while keeping score
    await retention_service.anonymize_user_and_records(
        db_session, cand1, dry_run=False, force_skip_active_check=True
    )
    await db_session.commit()

    asg1_after = (
        await db_session.execute(
            select(AssessmentAssignment).where(AssessmentAssignment.application_id == app1.id)
        )
    ).scalar_one()
    assert asg1_after.is_anonymized is True
    assert asg1_after.respondent_email is None
    assert asg1_after.raw_answers == []
    assert asg1_after.hr_notes is None
    assert asg1_after.assessment_score == 90.0  # Statistical score preserved!

    dup_rev_after = (
        await db_session.execute(
            select(AssessmentReviewItem).where(AssessmentReviewItem.application_id == app1.id)
        )
    ).scalar_one()
    assert dup_rev_after.respondent_email is None
    assert dup_rev_after.raw_payload is None
    assert dup_rev_after.is_anonymized is True


@pytest.mark.asyncio
async def test_hr_oauth_dual_auth_error_classification_and_edge_cases(client, db_session):
    """
    Verify seamless HR Google OAuth dual-auth for Google Forms API when no service account is configured:
    - Calendar-only HR OAuth reports `oauth_needs_reconnect=True` and `forms_scope_missing` on test-connection
    - HR OAuth with Forms scopes reports `api_configured=True`, `auth_mode="oauth"`, connects via OAuth,
      syncs responses with `grade: {}` (no score key) kept as unscored open-ended, and matches linked User.email
    - Google Cloud `SERVICE_DISABLED` / `accessNotConfigured` error is classified as `api_disabled`
    """
    import json

    hr = await _make_hr(db_session, "hr.oauth.p6@mariwasa.com")
    # 1. Calendar-only Google OAuth -> needs reconnect
    hr.google_credentials = json.dumps(
        {
            "token": "fake-tok",
            "refresh_token": "fake-ref",
            "scopes": [
                "openid",
                "https://www.googleapis.com/auth/calendar",
            ],
        }
    )
    await db_session.commit()

    cfg_cal_only = await client.get("/assessments/config", headers=_auth_headers(hr))
    assert cfg_cal_only.status_code == 200
    cfg_data = cfg_cal_only.json()
    assert cfg_data["oauth_needs_reconnect"] is True
    assert cfg_data["oauth_connected"] is False

    tc_missing_scope = await client.post(
        "/assessments/test-connection",
        json={
            "form_url": "https://docs.google.com/forms/d/e/1FAIpQLScOAuthTest1/viewform",
            "form_id": "1OAuthFormId1234567890",
        },
        headers=_auth_headers(hr),
    )
    assert tc_missing_scope.status_code == 200
    assert tc_missing_scope.json()["error_category"] == "forms_scope_missing"

    # 2. Upgrade HR OAuth to include Forms read-only scopes
    hr.google_credentials = json.dumps(
        {
            "token": "fake-tok-2",
            "refresh_token": "fake-ref-2",
            "scopes": [
                "openid",
                "https://www.googleapis.com/auth/calendar",
                "https://www.googleapis.com/auth/forms.body.readonly",
                "https://www.googleapis.com/auth/forms.responses.readonly",
            ],
        }
    )
    await db_session.commit()

    cfg_oauth = await client.get("/assessments/config", headers=_auth_headers(hr))
    assert cfg_oauth.status_code == 200
    cfg_oauth_data = cfg_oauth.json()
    assert cfg_oauth_data["api_configured"] is True
    assert cfg_oauth_data["oauth_connected"] is True
    assert cfg_oauth_data["oauth_connected_email"] == hr.email
    assert cfg_oauth_data["auth_mode"] == "oauth"

    fake_meta = {
        "info": {"title": "OAuth Synced Quiz"},
        "settings": {"quizSettings": {"isQuiz": True}},
        "items": [
            {
                "title": "Application code",
                "questionItem": {"question": {"questionId": "q_code", "textQuestion": {"paragraph": False}}},
            },
            {
                "title": "MCQ 1",
                "questionItem": {
                    "question": {
                        "questionId": "q_mcq",
                        "grading": {"pointValue": 10, "correctAnswers": {"answers": [{"value": "A"}]}},
                    }
                },
            },
            {
                "title": "Essay 1",
                "questionItem": {
                    "question": {
                        "questionId": "q_essay",
                        "textQuestion": {"paragraph": True},
                        "grading": {"pointValue": 10},
                    }
                },
            },
        ],
    }

    with patch.object(
        assessment_service,
        "_fetch_google_form_metadata_with_oauth_sync",
        return_value=(fake_meta, hr.google_credentials),
    ):
        tc_ok = await client.post(
            "/assessments/test-connection",
            json={
                "form_url": "https://docs.google.com/forms/d/e/1FAIpQLScOAuthTest1/viewform",
                "form_id": "1OAuthFormId1234567890",
            },
            headers=_auth_headers(hr),
        )
        assert tc_ok.status_code == 200
        tc_ok_data = tc_ok.json()
        assert tc_ok_data["ok"] is True
        assert tc_ok_data["api_reachable"] is True
        assert tc_ok_data["auth_mode_used"] == "oauth"
        assert tc_ok_data["form_title"] == "OAuth Synced Quiz"

    # 3. Sync via OAuth: response has NO application code (matches linked User.email even when resume email differs)
    #    and essay has `grade: {}` (no `score` key) -> must remain unscored open-ended!
    cand = await _make_candidate(db_session, "cand.google.login@gmail.com", "OAuth Cand")
    job = JobDescription(
        job_id="P6-OAUTH-01",
        job_title="Tile Technician",
        department="Production",
        job_type="Full-Time",
        location="Sto. Tomas, Batangas",
        salary_range="25k-30k",
        description="Operate kiln.",
        skills_requirements="Kiln Safety",
        assessment_form_url="https://docs.google.com/forms/d/e/1FAIpQLScOAuthTest1/viewform",
        assessment_form_id="1OAuthFormId1234567890",
        assessment_deadline_days=3,
        assessment_auto_send=False,
    )
    db_session.add(job)
    await db_session.commit()
    await db_session.refresh(job)

    app_row = JobApplication(
        job_id=job.id,
        user_id=cand.id,
        candidate_name=cand.fullname,
        candidate_email="cand.resume.different@example.com",
        phone="09171234567",
        location="Batangas",
        status="Passed initial interview",
        match_score=85.0,
    )
    db_session.add(app_row)
    await db_session.commit()
    await db_session.refresh(app_row)

    assign_res = await client.post(
        f"/assessments/applications/{app_row.id}/assign", headers=_auth_headers(hr)
    )
    assert assign_res.status_code == 200

    fake_responses = [
        {
            "responseId": "resp_oauth_1",
            "respondentEmail": "cand.google.login@gmail.com",
            "createTime": "2026-12-01T10:00:00Z",
            "answers": {
                "q_mcq": {"textAnswers": {"answers": [{"value": "A"}]}, "grade": {"score": 10}},
                "q_essay": {"textAnswers": {"answers": [{"value": "Follow lockout/tagout."}]}, "grade": {}},
            },
        }
    ]
    with patch.object(
        assessment_service,
        "_fetch_google_form_definition_and_responses_with_oauth_sync",
        return_value=(fake_meta, fake_responses, hr.google_credentials),
    ):
        sync_res = await client.post(
            f"/assessments/jobs/{job.job_id}/sync", headers=_auth_headers(hr)
        )
        assert sync_res.status_code == 200
        sdata = sync_res.json()
        assert sdata["ok"] is True
        assert sdata["matched_new"] == 1

    asg_detail = (
        await client.get(f"/assessments/applications/{app_row.id}", headers=_auth_headers(hr))
    ).json()["assessment"]
    assert asg_detail["status"] == "Submitted"
    assert asg_detail["has_unscored_open_ended"] is True
    assert asg_detail["auto_earned_points"] == 10.0

    # 4. Classify SERVICE_DISABLED / accessNotConfigured accurately
    cat, msg = assessment_service._classify_google_api_error(
        RuntimeError("HttpError 403: Google Forms API has not been used in project 123 or it is disabled (SERVICE_DISABLED)"),
        "sa@example.iam.gserviceaccount.com",
    )
    assert cat == "api_disabled"
    assert "Google Cloud Console" in msg
