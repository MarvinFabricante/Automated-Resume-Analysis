import pytest
import io
from unittest.mock import patch, AsyncMock
from app.models.job_description import JobDescription, JobType


@pytest.mark.asyncio
async def test_match_resume_data_endpoint(client, db_session):
    job = JobDescription(
        job_id="JOB-MATCH-CTRL-01",
        job_title="Python Developer",
        department="Engineering",
        job_type=JobType.FULL_TIME,
        location="Taguig",
        description="FastAPI and Python development",
        skills_requirements="Python, FastAPI, SQL",
        experience_requirements="2 years"
    )
    db_session.add(job)
    await db_session.commit()

    match_payload = {
        "fullname": "John Matcher",
        "email": "matcher@example.com",
        "skills": "Python, FastAPI, SQL, Docker",
        "years_experience": 3,
        "highest_degree": "Bachelor of Science in CS",
        "location": "Taguig, Metro Manila"
    }

    # 1. Applicant / unauthenticated caller NEVER receives match percentages
    res = await client.post("/matching/match-data", json=match_payload)
    assert res.status_code == 200
    data = res.json()
    assert "results" in data
    assert len(data["results"]) >= 1
    matched_job = next((j for j in data["results"] if j["job_id"] == "JOB-MATCH-CTRL-01"), None)
    assert matched_job is not None
    assert matched_job["match_percentage"] is None

    # 2. HR caller continues to receive numeric match_percentage
    from app.models import HR
    from app.utils.auth import create_access_token, hash_password
    hr = HR(
        fullname="HR Matcher",
        email="hr.matcher@mariwasa.com",
        password=hash_password("TestPass123!"),
        role="HR",
        company_name="Mariwasa Siam Ceramics",
    )
    db_session.add(hr)
    await db_session.commit()
    hr_token = create_access_token({"sub": hr.email, "email": hr.email, "id": hr.id, "role": "HR"})
    hr_res = await client.post(
        "/matching/match-data",
        json=match_payload,
        headers={"Authorization": f"Bearer {hr_token}"},
    )
    assert hr_res.status_code == 200
    hr_matched = next((j for j in hr_res.json()["results"] if j["job_id"] == "JOB-MATCH-CTRL-01"), None)
    assert hr_matched is not None
    assert hr_matched["match_percentage"] > 0


@pytest.mark.asyncio
async def test_match_resume_to_single_job_endpoint(client, db_session):
    job = JobDescription(
        job_id="JOB-SINGLE-MATCH-01",
        job_title="DevOps Lead",
        department="Infrastructure",
        job_type=JobType.FULL_TIME,
        location="Remote",
        description="Kubernetes, Terraform, AWS",
        skills_requirements="Kubernetes, Terraform, AWS",
        experience_requirements="3 years"
    )
    db_session.add(job)
    await db_session.commit()

    match_payload = {
        "fullname": "Cloud Engineer",
        "skills": "Kubernetes, AWS",
        "years_experience": 4
    }

    # Match single job
    res = await client.post("/matching/match-data/JOB-SINGLE-MATCH-01", json=match_payload)
    assert res.status_code == 200
    result = res.json()
    assert result["job_id"] == "JOB-SINGLE-MATCH-01"
    assert result["job_title"] == "DevOps Lead"

    # Non-existent job
    res_none = await client.post("/matching/match-data/NON-EXISTENT-JOB-999", json=match_payload)
    assert res_none.status_code == 404


@pytest.mark.asyncio
async def test_match_resume_file_endpoint(client, db_session):
    job = JobDescription(
        job_id="JOB-FILE-MATCH-01",
        job_title="Data Analyst",
        department="Business Intelligence",
        job_type=JobType.FULL_TIME,
        location="Makati",
        description="SQL, Excel, Tableau",
        skills_requirements="SQL, Excel, Tableau"
    )
    db_session.add(job)
    await db_session.commit()

    files = {"file": ("analyst_resume.pdf", io.BytesIO(b"dummy pdf bytes"), "application/pdf")}
    mock_extracted = {
        "fullname": "Analyst Applicant",
        "skills": "SQL, Excel, Tableau",
        "years_experience": 2
    }

    with patch("app.services.resume_service.parse_resume_file", new_callable=AsyncMock) as mock_parse:
        mock_parse.return_value = mock_extracted

        res = await client.post("/matching/match-resume", files=files)
        assert res.status_code == 200
        assert "results" in res.json()


@pytest.mark.asyncio
async def test_inactive_job_excluded_from_matching_endpoints(client, db_session):
    active_job = JobDescription(
        job_id="JOB-MATCH-ACT-01",
        job_title="Active Site Reliability Engineer",
        department="Engineering",
        job_type=JobType.FULL_TIME,
        location="Taguig",
        description="Kubernetes and Python monitoring",
        skills_requirements="Python, Kubernetes, Prometheus",
        experience_requirements="3 years",
        is_active=True
    )
    inactive_job = JobDescription(
        job_id="JOB-MATCH-INACT-02",
        job_title="Archived Infrastructure Engineer",
        department="Engineering",
        job_type=JobType.FULL_TIME,
        location="Taguig",
        description="Should never be matched while inactive",
        skills_requirements="Python, Kubernetes, Prometheus",
        experience_requirements="3 years",
        is_active=False
    )
    db_session.add_all([active_job, inactive_job])
    await db_session.commit()

    match_payload = {
        "fullname": "SRE Candidate",
        "skills": "Python, Kubernetes, Prometheus",
        "years_experience": 4
    }

    res_all = await client.post("/matching/match-data", json=match_payload)
    assert res_all.status_code == 200
    returned_ids = {item["job_id"] for item in res_all.json()["results"]}
    assert "JOB-MATCH-ACT-01" in returned_ids
    assert "JOB-MATCH-INACT-02" not in returned_ids

    res_inactive_single = await client.post("/matching/match-data/JOB-MATCH-INACT-02", json=match_payload)
    assert res_inactive_single.status_code == 404

    res_active_single = await client.post("/matching/match-data/JOB-MATCH-ACT-01", json=match_payload)
    assert res_active_single.status_code == 200
    assert res_active_single.json()["job_id"] == "JOB-MATCH-ACT-01"
