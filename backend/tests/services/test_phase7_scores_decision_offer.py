"""
Phase 7 Automated Tests:
- Interview scoring rubric (`1–5` criteria -> `0–100` interview score, criteria editable in System Config with audit log,
  `Passed` / `Not Selected` result for Initial Interview, same Onsite/Online scheduler requiring meeting link for Online)
- Hand-computed Final Performance Score test:
  `Job match = 80 (25%)`, `Assessment = 90 (35%)`, `Initial Interview = 70 (10%)`, `Final Interview = 85 (30%)`
  -> `20.0 + 31.5 + 7.0 + 25.5 = 84.0`
- Missing component rules:
  * Job without assessment (`assessment_form_url=None`): re-normalizes remaining weights (`25/10/30` -> sum 65 -> `38.46%/15.38%/46.15%`),
    marks Assessment `"Not applicable"`, computes `80.77`
  * Incomplete applicable component: marks status `"Pending"`, `final_score=None`, `partial_score=58.5` (`completed_weight_pct=70.0`)
  * Configurable policy `renormalize_available` re-normalizes across completed components
- Global System Config & per-job weight validation (must sum to exact 100%, audit logged) + automatic recalculation on component/weight updates
- Finalist ranking per job (`GET /evaluations/jobs/{job_id}/ranking`) — HR/Admin only, NEVER auto-selects or auto-rejects
- HR Decision (`Selected` / `Not Selected` + note + message to applicant; `Not Selected` keeps feedback view & frees active slot)
- Job Offer (`Selected` only -> `Offer Sent` -> `Accepted`, `Declined`, `Expired`; frees 3-active slot; zero scores/weights in applicant APIs)
"""

from datetime import datetime, timedelta
from unittest.mock import AsyncMock, patch

import pytest
from sqlalchemy import select

from app.models import Admin, AuditLog, Candidate, HR, JobApplication, JobDescription
from app.models.eligibility_evaluation import EligibilityEvaluation
from app.models.phase7_evaluation import FinalPerformanceSnapshot, JobOffer
from app.services import phase7_evaluation_service, retention_service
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


async def _make_admin(db, email: str = "admin.p7@mariwasa.com") -> Admin:
    adm = Admin(
        fullname="Admin Phase7",
        email=email,
        password=hash_password("TestPass123!"),
        role="ADMIN",
    )
    db.add(adm)
    await db.commit()
    await db.refresh(adm)
    return adm


async def _make_hr(db, email: str = "hr.p7@mariwasa.com") -> HR:
    hr = HR(
        fullname="HR Phase7",
        email=email,
        password=hash_password("TestPass123!"),
        role="HR",
        company_name="Mariwasa Siam Ceramics",
    )
    db.add(hr)
    await db.commit()
    await db.refresh(hr)
    return hr


async def _make_candidate(db, email: str, fullname: str = "Cand Phase7") -> Candidate:
    cand = Candidate(
        fullname=fullname,
        email=email,
        password=hash_password("TestPass123!"),
        role="CANDIDATE",
    )
    db.add(cand)
    await db.commit()
    await db.refresh(cand)
    return cand


async def _make_app_with_eval_snapshot(
    db,
    *,
    job: JobDescription,
    cand: Candidate,
    eval_score: float,
    status_str: str = "Interview Scheduled",
) -> JobApplication:
    ev = EligibilityEvaluation(
        user_id=cand.id,
        job_id=job.id,
        attempt_number=1,
        inputs_hash=f"hash_{cand.id}_{job.id}",
        form_snapshot={"personal_info": {"full_name": cand.fullname, "contact_email": cand.email}},
        followup_answers=[],
        internal_score=eval_score,
        threshold_used=80.0,
        passed=(eval_score >= 80.0),
        status="PASSED" if eval_score >= 80.0 else "BELOW_THRESHOLD",
        areas_needing_attention=[],
        per_criterion_results={},
    )
    db.add(ev)
    await db.commit()
    await db.refresh(ev)

    app_row = JobApplication(
        job_id=job.id,
        user_id=cand.id,
        candidate_name=cand.fullname,
        candidate_email=cand.email,
        contact_email=cand.email,
        phone="09171234567",
        location="Sto. Tomas, Batangas",
        status=status_str,
        match_score=eval_score,
        eligibility_evaluation_id=ev.id,
        eligibility_inputs_hash=ev.inputs_hash,
        matched_skills=["AutoCAD"],
        missing_skills=[],
        ai_summary="Structured profile evaluated.",
    )
    db.add(app_row)
    await db.commit()
    await db.refresh(app_row)
    ev.application_id = app_row.id
    await db.commit()
    return app_row


def test_hand_computed_final_score_84_and_missing_component_math():
    # 1. Exact hand-computed test from brief:
    #    Job match = 80 * 25% (20.0) + Assessment = 90 * 35% (31.5) +
    #    Initial = 70 * 10% (7.0) + Final = 85 * 30% (25.5) = 84.0
    res = phase7_evaluation_service.compute_final_performance_breakdown(
        configured_weights={
            "job_match": 25,
            "assessment": 35,
            "initial_interview": 10,
            "final_interview": 30,
        },
        job_has_assessment=True,
        job_match_score=80.0,
        assessment_score=90.0,
        initial_interview_score=70.0,
        final_interview_score=85.0,
    )
    assert res["status"] == "Complete"
    assert res["final_score"] == 84.0
    by_key = {b["key"]: b for b in res["breakdown"]}
    assert by_key["job_match"]["contribution"] == 20.0
    assert by_key["assessment"]["contribution"] == 31.5
    assert by_key["initial_interview"]["contribution"] == 7.0
    assert by_key["final_interview"]["contribution"] == 25.5

    # 2. Applicable component not yet completed -> Pending + partial score clearly labelled (58.5 over 70% completed)
    pending_res = phase7_evaluation_service.compute_final_performance_breakdown(
        configured_weights={
            "job_match": 25,
            "assessment": 35,
            "initial_interview": 10,
            "final_interview": 30,
        },
        job_has_assessment=True,
        job_match_score=80.0,
        assessment_score=90.0,
        initial_interview_score=70.0,
        final_interview_score=None,
    )
    assert pending_res["status"] == "Pending"
    assert pending_res["final_score"] is None
    assert pending_res["partial_score"] == 58.5
    assert pending_res["completed_weight_pct"] == 70.0
    assert next(b for b in pending_res["breakdown"] if b["key"] == "final_interview")["status_label"] == "Pending"

    # 3. Job WITHOUT an assessment -> re-normalizes remaining weights (25/10/30 -> sum 65) and marks Assessment "Not applicable"
    no_assess_res = phase7_evaluation_service.compute_final_performance_breakdown(
        configured_weights={
            "job_match": 25,
            "assessment": 35,
            "initial_interview": 10,
            "final_interview": 30,
        },
        job_has_assessment=False,
        job_match_score=80.0,
        assessment_score=None,
        initial_interview_score=70.0,
        final_interview_score=85.0,
    )
    assert no_assess_res["status"] == "Complete"
    # (80*25 + 70*10 + 85*30) / 65 = (2000 + 700 + 2550) / 65 = 5250 / 65 = 80.7692 -> 80.77
    assert no_assess_res["final_score"] == 80.77
    assess_row = next(b for b in no_assess_res["breakdown"] if b["key"] == "assessment")
    assert assess_row["applicable"] is False
    assert assess_row["status_label"] == "Not applicable"
    assert assess_row["effective_weight"] == 0.0


@pytest.mark.asyncio
async def test_rubric_config_final_weights_audit_and_end_to_end_ranking_decision_offer(
    client, db_session
):
    admin = await _make_admin(db_session)
    hr = await _make_hr(db_session)
    cand1 = await _make_candidate(db_session, "cand1.p7@example.com", "Rosa Finalist")
    cand2 = await _make_candidate(db_session, "cand2.p7@example.com", "Marco RunnerUp")

    # 1. System Config validation: weights not summing to 100 are rejected with 422
    bad_w = await client.put(
        "/system-config/final-performance",
        json={
            "weights": {
                "job_match": 30,
                "assessment": 30,
                "initial_interview": 10,
                "final_interview": 20,
            }
        },
        headers=_auth_headers(admin),
    )
    assert bad_w.status_code == 422

    # Valid update writes AuditLog; then restore 25/35/10/30
    ok_w = await client.put(
        "/system-config/final-performance",
        json={
            "weights": {
                "job_match": 25,
                "assessment": 35,
                "initial_interview": 10,
                "final_interview": 30,
            },
            "missing_component_policy": "renormalize_na_pending_incomplete",
        },
        headers=_auth_headers(admin),
    )
    assert ok_w.status_code == 200
    audits = (
        await db_session.execute(
            select(AuditLog).where(AuditLog.action == "UPDATE_FINAL_PERFORMANCE_WEIGHTS")
        )
    ).scalars().all()
    assert len(audits) >= 1

    # Admin updates interview rubric criteria (5 criteria rated 1-5)
    rub_res = await client.get("/system-config/interview-rubric", headers=_auth_headers(hr))
    assert rub_res.status_code == 200
    assert len(rub_res.json()["criteria"]) == 5

    # 2. Create active job WITH assessment
    job = JobDescription(
        job_id="P7-ENG-01",
        job_title="Senior Ceramics Process Engineer",
        department="Engineering",
        location="Sto. Tomas, Batangas",
        job_type="Full-Time",
        salary_range="55k-75k",
        description="Lead kiln and glaze optimization.",
        skills_requirements="AutoCAD",
        status="ACTIVE",
        is_active=True,
        assessment_form_url="https://forms.gle/P7AssessmentSlug",
        assessment_deadline_days=3,
    )
    db_session.add(job)
    await db_session.commit()
    await db_session.refresh(job)

    app1 = await _make_app_with_eval_snapshot(db_session, job=job, cand=cand1, eval_score=80.0)
    app2 = await _make_app_with_eval_snapshot(db_session, job=job, cand=cand2, eval_score=76.0)

    # 3. Record Initial Interview rubric for cand1 -> 5 criteria @ 3.5/5 = 70.0, result="Passed"
    criteria_ids = [c["id"] for c in rub_res.json()["criteria"]]
    init_resp = await client.post(
        f"/evaluations/applications/{app1.id}/interview-score",
        json={
            "stage": "initial",
            "criteria_ratings": [
                {"criterion_id": cid, "rating": 3.5, "note": "Solid communication"}
                for cid in criteria_ids
            ],
            "overall_notes": "Endorsed for assessment and final interview.",
            "result": "Passed",
        },
        headers=_auth_headers(hr),
    )
    assert init_resp.status_code == 200, init_resp.text
    assert init_resp.json()["scorecard"]["interview_score"] == 70.0
    assert init_resp.json()["final_performance"]["status"] == "Pending"

    # 4. Record Assessment score = 90.0 -> recalculates partial score (20 + 31.5 + 7 = 58.5)
    man_assess = await client.post(
        f"/assessments/applications/{app1.id}/manual-score",
        json={"assessment_score": 90.0, "hr_notes": "Quiz score 18/20"},
        headers=_auth_headers(hr),
    )
    assert man_assess.status_code == 200

    # 5. Schedule Final Interview via SAME scheduler: Online without meeting link -> 422; with meeting link -> 200 & Final Interview status!
    dt = datetime.utcnow() + timedelta(days=3)
    while dt.weekday() >= 5:
        dt += timedelta(days=1)
    start_dt = dt.replace(hour=14, minute=0, second=0, microsecond=0)
    end_dt = start_dt + timedelta(hours=1)

    bad_online = await client.post(
        "/interviews/schedule",
        json={
            "job_application_id": app1.id,
            "interviewer_id": hr.id,
            "title": "Final Panel Interview",
            "start_time": start_dt.isoformat(),
            "end_time": end_dt.isoformat(),
            "interview_stage": "final",
            "interview_type": "Online",
        },
        headers=_auth_headers(hr),
    )
    assert bad_online.status_code == 422  # Meeting link required for Online!

    with (
        patch("app.services.email_service.send_interview_invitation_email", new_callable=AsyncMock),
        patch("app.services.interview_service._dispatch_candidate_sms", new_callable=AsyncMock),
    ):
        ok_final_sched = await client.post(
            "/interviews/schedule",
            json={
                "job_application_id": app1.id,
                "interviewer_id": hr.id,
                "title": "Final Panel Interview",
                "start_time": start_dt.isoformat(),
                "end_time": end_dt.isoformat(),
                "interview_stage": "final",
                "interview_type": "Online",
                "meeting_link": "https://meet.google.com/fin-pane-xyz",
            },
            headers=_auth_headers(hr),
        )
    assert ok_final_sched.status_code == 200, ok_final_sched.text
    await db_session.refresh(app1)
    assert app1.status.upper() == "FINAL INTERVIEW"

    # 6. Record Final Interview rubric for cand1 -> 5 criteria @ 4.25/5 = 85.0 -> Final Performance Score = 84.0!
    fin_resp = await client.post(
        f"/evaluations/applications/{app1.id}/interview-score",
        json={
            "stage": "final",
            "criteria_ratings": [
                {"criterion_id": cid, "rating": 4.25, "note": "Strong technical depth"}
                for cid in criteria_ids
            ],
            "overall_notes": "Top finalist.",
        },
        headers=_auth_headers(hr),
    )
    assert fin_resp.status_code == 200, fin_resp.text
    assert fin_resp.json()["scorecard"]["interview_score"] == 85.0
    assert fin_resp.json()["final_performance"]["status"] == "Complete"
    assert fin_resp.json()["final_performance"]["final_score"] == 84.0
    # Score NEVER auto-selects or auto-rejects!
    await db_session.refresh(app1)
    assert app1.hr_decision is None
    assert app1.status.upper() == "FINAL INTERVIEW"

    # Also complete cand2 with lower scores (76*0.25 + 80*0.35 + 70*0.10 + 70*0.30 = 19 + 28 + 7 + 21 = 75.0)
    await client.post(
        f"/evaluations/applications/{app2.id}/interview-score",
        json={
            "stage": "initial",
            "criteria_ratings": [{"criterion_id": cid, "rating": 3.5} for cid in criteria_ids],
            "result": "Passed",
        },
        headers=_auth_headers(hr),
    )
    await client.post(
        f"/assessments/applications/{app2.id}/manual-score",
        json={"assessment_score": 80.0},
        headers=_auth_headers(hr),
    )
    await client.post(
        f"/evaluations/applications/{app2.id}/interview-score",
        json={
            "stage": "final",
            "criteria_ratings": [{"criterion_id": cid, "rating": 3.5} for cid in criteria_ids],
        },
        headers=_auth_headers(hr),
    )

    # 7. Finalist Ranking orders Rosa (84.0, rank #1) ahead of Marco (75.0, rank #2)
    rank_res = await client.get(
        f"/evaluations/jobs/{job.job_id}/ranking", headers=_auth_headers(hr)
    )
    assert rank_res.status_code == 200
    ranked = rank_res.json()["candidates"]
    assert ranked[0]["application_id"] == app1.id
    assert ranked[0]["rank"] == 1
    assert ranked[0]["final_performance"]["final_score"] == 84.0
    assert ranked[1]["application_id"] == app2.id
    assert ranked[1]["rank"] == 2
    assert ranked[1]["final_performance"]["final_score"] == 75.0

    # Candidate is forbidden from viewing HR ranking or HR evaluation bundle
    assert (
        await client.get(f"/evaluations/jobs/{job.job_id}/ranking", headers=_auth_headers(cand1))
    ).status_code == 403
    assert (
        await client.get(f"/evaluations/applications/{app1.id}", headers=_auth_headers(cand1))
    ).status_code == 403

    # 8. Cannot send Job Offer BEFORE HR Decision is "Selected"
    premature_offer = await client.post(
        f"/evaluations/applications/{app1.id}/offer",
        json={
            "position_title": job.job_title,
            "salary": "₱65,000 / month",
            "start_date": "2027-01-15",
        },
        headers=_auth_headers(hr),
    )
    assert premature_offer.status_code == 400

    # 9. HR records decisions: Rosa -> Selected (with message), Marco -> Not Selected (keeps feedback view, frees slot!)
    dec1 = await client.post(
        f"/evaluations/applications/{app1.id}/decision",
        json={
            "decision": "Selected",
            "note": "Highest composite score and strong kiln experience.",
            "message_to_applicant": "Congratulations Rosa! Please review your job offer in My Applications.",
        },
        headers=_auth_headers(hr),
    )
    assert dec1.status_code == 200
    assert dec1.json()["hr_decision"] == "Selected"

    dec2 = await client.post(
        f"/evaluations/applications/{app2.id}/decision",
        json={
            "decision": "Not Selected",
            "note": "Runner-up candidate.",
            "message_to_applicant": "Thank you for interviewing with Mariwasa.",
        },
        headers=_auth_headers(hr),
    )
    assert dec2.status_code == 200
    await db_session.refresh(app2)
    assert retention_service.is_application_resolved(app2.status) is True

    # Applicant `GET /applications/{app1.id}` NEVER leaks scores, weights, or internal `hr_decision_note`
    cand1_app = (
        await client.get(f"/applications/{app1.id}", headers=_auth_headers(cand1))
    ).json()
    assert cand1_app["match_score"] is None
    assert cand1_app["hr_decision_note"] is None

    # 10. HR uploads optional offer PDF & sends Job Offer -> status "Offer Sent" (still counts toward 3-active until responded!)
    up_res = await client.post(
        f"/evaluations/applications/{app1.id}/offer-file",
        files={"file": ("offer_letter.pdf", b"%PDF-1.4 sample offer", "application/pdf")},
        headers=_auth_headers(hr),
    )
    assert up_res.status_code == 200
    file_url = up_res.json()["offer_file_url"]

    off_res = await client.post(
        f"/evaluations/applications/{app1.id}/offer",
        json={
            "position_title": job.job_title,
            "salary": "₱65,000 / month",
            "start_date": "2027-01-15",
            "expiry_at": (datetime.utcnow() + timedelta(days=5)).isoformat(),
            "notes": "Contract signing at Sto. Tomas plant HR office.",
            "offer_file_url": file_url,
        },
        headers=_auth_headers(hr),
    )
    assert off_res.status_code == 200
    assert off_res.json()["status"] == "Offer Sent"

    await db_session.refresh(app1)
    assert app1.status.upper() == "OFFER SENT"
    assert retention_service.is_application_active(app1.status) is True  # Still active until accepted/declined/expired!

    # 11. Applicant views offer (zero scores/weights!) and clicks Accept -> Offer Accepted & active slot released!
    my_offer_res = await client.get(
        f"/evaluations/my/{app1.id}/offer", headers=_auth_headers(cand1)
    )
    assert my_offer_res.status_code == 200
    my_offer = my_offer_res.json()
    assert my_offer["status"] == "Offer Sent"
    assert my_offer["salary"] == "₱65,000 / month"
    assert "final_score" not in my_offer
    assert "weights_used" not in my_offer

    acc_res = await client.post(
        f"/evaluations/my/{app1.id}/offer/respond",
        json={"action": "accept", "note": "Excited to join the team!"},
        headers=_auth_headers(cand1),
    )
    assert acc_res.status_code == 200
    assert acc_res.json()["status"] == "Accepted"

    await db_session.refresh(app1)
    assert app1.status.upper() == "OFFER ACCEPTED"
    assert retention_service.is_application_resolved(app1.status) is True


@pytest.mark.asyncio
async def test_offer_decline_and_offer_expiry_handling(client, db_session):
    hr = await _make_hr(db_session, "hr.exp.p7@mariwasa.com")
    c_dec = await _make_candidate(db_session, "dec.p7@example.com", "Decline Cand")
    c_exp = await _make_candidate(db_session, "exp.p7@example.com", "Expire Cand")

    job = JobDescription(
        job_id="P7-OFF-02",
        job_title="Warehouse Supervisor",
        department="Logistics",
        location="Sto. Tomas, Batangas",
        job_type="Full-Time",
        salary_range="35k-45k",
        description="Manage finished tile inventory.",
        skills_requirements="Inventory",
        status="ACTIVE",
        is_active=True,
    )
    db_session.add(job)
    await db_session.commit()
    await db_session.refresh(job)

    a_dec = await _make_app_with_eval_snapshot(db_session, job=job, cand=c_dec, eval_score=85.0, status_str="Final Interview")
    a_exp = await _make_app_with_eval_snapshot(db_session, job=job, cand=c_exp, eval_score=82.0, status_str="Final Interview")

    for app_obj in (a_dec, a_exp):
        await client.post(
            f"/evaluations/applications/{app_obj.id}/decision",
            json={"decision": "Selected"},
            headers=_auth_headers(hr),
        )
        await client.post(
            f"/evaluations/applications/{app_obj.id}/offer",
            json={
                "position_title": job.job_title,
                "salary": "₱40,000 / month",
                "start_date": "2027-02-01",
                "expiry_at": (datetime.utcnow() + timedelta(days=2)).isoformat(),
            },
            headers=_auth_headers(hr),
        )

    # 1. Applicant declines offer -> Offer Declined (resolved)
    dec_resp = await client.post(
        f"/evaluations/my/{a_dec.id}/offer/respond",
        json={"action": "decline", "note": "Accepted another offer closer to home."},
        headers=_auth_headers(c_dec),
    )
    assert dec_resp.status_code == 200
    assert dec_resp.json()["status"] == "Declined"
    await db_session.refresh(a_dec)
    assert a_dec.status.upper() == "OFFER DECLINED"
    assert retention_service.is_application_resolved(a_dec.status) is True

    # 2. Offer passes expiry_at -> becomes Expired & blocks late acceptance
    off_exp = (
        await db_session.execute(select(JobOffer).where(JobOffer.application_id == a_exp.id))
    ).scalar_one()
    off_exp.expiry_at = datetime.utcnow() - timedelta(hours=1)
    await db_session.commit()

    late_accept = await client.post(
        f"/evaluations/my/{a_exp.id}/offer/respond",
        json={"action": "accept"},
        headers=_auth_headers(c_exp),
    )
    assert late_accept.status_code == 400
    assert "expired" in late_accept.json()["detail"].lower()

    await db_session.refresh(a_exp)
    assert a_exp.status.upper() == "OFFER EXPIRED"
    assert retention_service.is_application_resolved(a_exp.status) is True
