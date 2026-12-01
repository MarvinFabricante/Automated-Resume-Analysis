import os
import pytest
from app.extractors.resume_processor import process_resume

FIXTURE_PATH = os.path.join(os.path.dirname(__file__), "fixtures", "R2_Clean_Two_Column_2MB.pdf")


def test_r2_clean_two_column_extraction_end_to_end():
    """
    Verifies that R2_Clean_Two_Column_2MB.pdf is accurately parsed without column interleaving,
    confirming all expected fields match ground truth.
    """
    assert os.path.exists(FIXTURE_PATH), f"Fixture not found at {FIXTURE_PATH}"

    result = process_resume(FIXTURE_PATH, ".pdf")

    # 1. Contact & Personal Info
    assert result.get("name") == "Maria Santos"
    assert result.get("candidate_name") == "Maria Santos"
    assert result.get("email") == "maria.santos@email.ph"
    assert result.get("candidate_email") == "maria.santos@email.ph"
    assert result.get("phone") == "+63 918 555 0192"
    assert result.get("candidate_phone") == "+63 918 555 0192"
    assert result.get("normalized_phone") == "+639185550192"
    assert "Pasig City" in result.get("location", "")
    assert "Metro Manila" in result.get("location", "")

    # 2. Tagline / Headline (Not a job entry)
    assert result.get("headline") == "Production & QA Specialist"
    assert result.get("tagline") == "Production & QA Specialist"

    # 3. Work Experience (2 entries with dates and locations)
    experiences = result.get("work_experiences", [])
    assert len(experiences) == 2, f"Expected 2 work experiences, got {len(experiences)}"

    exp1 = experiences[0]
    assert exp1["title"] == "Quality & Production Line Lead"
    assert exp1["company"] == "Amkor Technology PH"
    assert "2023-08" in exp1["start_date"]
    assert exp1["end_date"] == "Present"
    assert exp1["location"] == "Muntinlupa City"
    # Ensure email did not leak into title or company
    assert "maria.santos" not in exp1["title"].lower()
    assert "maria.santos" not in exp1["company"].lower()

    exp2 = experiences[1]
    assert exp2["title"] == "Production Technician"
    assert exp2["company"] == "Toshiba Information Equipment"
    assert "2022-07" in exp2["start_date"]
    assert "2023-08" in exp2["end_date"]
    assert exp2["location"] == "Laguna Technopark"

    # 4. Total Experience
    assert result.get("years_experience") == 4
    assert result.get("total_experience_months") == 53

    # 5. Education
    degree = result.get("degree", "")
    assert "Industrial Engineering" in degree
    assert "Polytechnic University of the Philippines" in result.get("college", "")

    edu_details = result.get("education_details", [])
    assert len(edu_details) >= 1
    edu1 = edu_details[0]
    assert "Industrial Engineering" in edu1.get("degree", "")
    assert edu1.get("institution") == "Polytechnic University of the Philippines"
    assert "2018" in edu1.get("year", "")
    assert "2022" in edu1.get("year", "")

    # 6. Skills (7 core section skills + detected bullet skills)
    skills = result.get("skills_list") or result.get("skills") or []
    skills_lower = [s.lower() for s in skills]

    required_section_skills = [
        "Six Sigma Yellow Belt",
        "Statistical Process Control",
        "ISO 9001:2015 Auditing",
        "Lean Manufacturing & 5S",
        "SAP ERP Inventory Module",
        "Root Cause Analysis (8D)",
        "GMP & Cleanroom Protocol"
    ]
    for req in required_section_skills:
        assert any(req.lower() in s or s in req.lower() for s in skills_lower), f"Missing core skill: {req}"

    # Also check detected bullet skills
    assert any("smt" in s for s in skills_lower)
    assert any("first-article" in s or "fai" in s for s in skills_lower)
    assert any("esd" in s for s in skills_lower)

    # 7. Confidence Scores
    confidence = result.get("confidence", {})
    assert confidence.get("name", 0) >= 0.90
    assert confidence.get("email", 0) >= 0.90
    assert confidence.get("phone", 0) >= 0.90
    assert confidence.get("education", 0) >= 0.90
    assert confidence.get("experience", 0) >= 0.90
    assert confidence.get("skills", 0) >= 0.90
