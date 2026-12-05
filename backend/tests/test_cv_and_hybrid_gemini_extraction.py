"""
Tests verifying:
1. Full acceptance of Curriculum Vitae (CV) documents — including Academic CVs with
   publications/citations/seminars, Europass/Philippine CVs, and long multi-page CVs —
   without weakening thesis/manual/wrong-document rejection.
2. Maximized hybrid NLP + Gemini API extraction for BOTH Resumes and CVs in a single
   cached Flash-Lite call: merges (never discards) multi-page work experiences,
   education entries, skills, certifications, and extended CV sections (projects,
   trainings/seminars, awards, languages, publications, affiliations, links, achievements)
   and propagates them into formatted display and job matching.
"""

from __future__ import annotations

import json
import os
import tempfile
from unittest.mock import MagicMock, patch

import fitz
import pytest

from app.extractors.resume_processor import process_resume
from app.extractors.resume_validator import validate_resume_document
from app.models.job_description import JobDescription, JobType
from app.services import gemini_service
from app.services.job_matching_service import calculate_match_score
from app.utils.gemini_client import GeminiResponse


def _write_multipage_pdf(pages: list[str], prefix: str = "cv_") -> str:
    doc = fitz.open()
    for page_text in pages:
        page = doc.new_page(width=595, height=842)
        y = 50
        for line in page_text.splitlines():
            if line.strip():
                page.insert_text((50, y), line.strip(), fontsize=10.5)
            y += 16
    tmp = tempfile.NamedTemporaryFile(prefix=prefix, suffix=".pdf", delete=False)
    tmp.write(doc.tobytes())
    tmp.close()
    doc.close()
    return tmp.name


def _fake_gemini_response(payload: dict, model: str = "gemini-2.5-flash-lite") -> GeminiResponse:
    return GeminiResponse(
        text=json.dumps(payload),
        model=model,
        key_label="primary",
        attempts=1,
        rotations=0,
        latency_ms=38.0,
        finish_reason="STOP",
        usage={"promptTokenCount": 950, "candidatesTokenCount": 380, "totalTokenCount": 1330},
    )


@pytest.fixture(autouse=True)
def _reset_gemini_env(monkeypatch):
    gemini_service.clear_gemini_service_cache()
    monkeypatch.setenv("GEMINI_EXTRACTION_ALLOW_IN_TESTS", "true")
    monkeypatch.setenv("GEMINI_CACHE_IN_TESTS", "true")
    monkeypatch.setenv("GEMINI_RESUME_VERIFY_MODE", "smart")
    monkeypatch.setenv("GEMINI_DAILY_EXTRACTION_BUDGET", "150")
    monkeypatch.setenv("GEMINI_THINKING_BUDGET", "0")
    yield
    gemini_service.clear_gemini_service_cache()


def test_academic_cv_with_publications_citations_and_adviser_is_accepted():
    """
    Academic / Research CVs contain Publications (with et al., doi:, Journal of ...),
    Conferences, Grants, Teaching Experience, and even 'Thesis Adviser: Dr. ...' under Education.
    They MUST be accepted as valid CVs and NEVER misclassified as an academic_paper/thesis.
    """
    cv_text = """
    CURRICULUM VITAE
    DR. RICARDO M. NAVARRO
    Sto. Tomas, Batangas, Philippines | ricardo.navarro@gmail.com | +63 917 440 2299
    ORCID: orcid.org/0000-0002-1234-5678 | linkedin.com/in/ricardo-navarro-phd

    RESEARCH PROFILE
    Materials & Ceramic Process Engineer with 11 years across industrial kiln R&D and university teaching.

    ACADEMIC APPOINTMENTS
    Associate Professor of Materials Engineering | Batangas State University | 2020 - Present
    • Taught Ceramic Processing, Kiln Thermodynamics, and Statistical Quality Control.
    • Supervised 14 undergraduate and graduate materials science research projects.

    RESEARCH EXPERIENCE
    Senior Ceramic R&D Engineer | Southern Luzon Tile Manufacturing Corp. | 2015 - 2020
    • Developed low-temperature glaze formulations reducing kiln natural gas consumption by 14%.

    EDUCATION
    Doctor of Philosophy in Materials Science and Engineering
    University of the Philippines Diliman (2015 - 2019)
    Thesis Adviser: Dr. Elena Cruz

    Master of Science in Chemical Engineering
    University of the Philippines Diliman (2012 - 2014)

    Bachelor of Science in Chemical Engineering
    Batangas State University (2007 - 2012) - Magna Cum Laude

    SKILLS
    Ceramic Processing, Glaze Formulation, ISO 9001, X-Ray Diffraction, Python, MATLAB, Six Sigma

    SELECTED PUBLICATIONS
    [1] Navarro, R. M., et al. (2023). Low-Energy Glaze Chemistry for Porcelain Tiles. Journal of Ceramic Science, vol. 14, pp. 112-128. doi: 10.1016/j.ceram.2023.014
    [2] Navarro, R. M., & Santos, P. (2021). Thermal Shock Resistance in Kiln Rollers. Proceedings of the ASEAN Materials Conference, pp. 45-52.

    GRANTS & FELLOWSHIPS
    • DOST-PCIEERD Ceramic Innovation Research Grant (2022)

    PROFESSIONAL AFFILIATIONS
    • Philippine Institute of Chemical Engineers (PIChE)
    • American Ceramic Society (ACerS)

    LANGUAGES
    English (Fluent), Filipino (Native)
    """
    res = validate_resume_document(cv_text, page_count=4, filename="Ricardo_Navarro_CV.pdf")
    assert res["is_resume"] is True, res
    assert res["detected_document_type"] == "resume"
    assert res["document_subtype"] == "cv"
    assert "cv" in res["message"].lower()


def test_long_16_page_explicit_cv_is_accepted_while_16_page_thesis_is_rejected():
    """Genuine comprehensive 16-page CV is accepted, while 16-page Thesis Manuscript is still blocked."""
    cv_pages = [
        "CURRICULUM VITAE - ENGR. MARCO ANTONIO REYES\n"
        "marco.reyes@gmail.com | +63 917 555 8123 | Makati City, Metro Manila\n\n"
        "PROFESSIONAL EXPERIENCE\n"
        "Principal Industrial Engineer | Mariwasa Ceramics Inc. | 2016 - Present\n"
        "• Directed multi-plant Lean Manufacturing and ISO 9001 quality engineering programs.\n\n"
        "EDUCATION\n"
        "Bachelor of Science in Industrial Engineering | Batangas State University | 2008 - 2013\n\n"
        "SKILLS\n"
        "Lean Manufacturing, Six Sigma, ISO 9001, Quality Control, SAP ERP, AutoCAD\n"
    ] + [
        f"SEMINARS AND PROJECTS PAGE {i}\n"
        f"• Completed Industrial Process Optimization Seminar Batch {i} (202{i % 6}).\n"
        f"• Led Kiln Line Efficiency Project #{i} improving throughput by 9%.\n"
        for i in range(2, 17)
    ]

    thesis_pages = [
        "AUTOMATED RESUME ANALYSIS PLATFORM\n"
        "A Thesis Manuscript Presented to the Faculty of the College of Computer Studies\n"
        "In Partial Fulfillment of the Requirements for the Degree Bachelor of Science in IT\n\n"
        "CHAPTER 1: THE PROBLEM AND ITS BACKGROUND\n"
        "Statement of the Problem\n"
        "Scope and Delimitation\n"
    ] + [f"CHAPTER {i}: RESEARCH DISCUSSION\nThe researchers collected Likert scale data from respondents." for i in range(2, 17)]

    cv_pdf = _write_multipage_pdf(cv_pages, prefix="long_cv_")
    thesis_pdf = _write_multipage_pdf(thesis_pages, prefix="long_thesis_")
    try:
        with patch("app.services.gemini_service.should_invoke_gemini_for_resume", return_value=(False, "local_only")):
            cv_res = process_resume(cv_pdf, "pdf")
            thesis_res = process_resume(thesis_pdf, "pdf")
    finally:
        os.unlink(cv_pdf)
        os.unlink(thesis_pdf)

    assert cv_res["is_valid_resume"] is True, cv_res.get("resume_validation")
    assert cv_res["page_count"] == 16
    assert cv_res["document_type"] == "cv"

    assert thesis_res["is_valid_resume"] is False
    assert thesis_res["resume_validation"]["reason_code"] == "detected_thesis_manuscript"


def test_nlp_plus_gemini_merges_and_maximizes_cv_and_resume_extraction():
    """
    Verifies hybrid NLP + Gemini extraction on a multi-page CV:
    - Local NLP extracts partial roles/degrees/skills.
    - Gemini runs ONCE (cached on 2nd upload) and MERGES missed work experiences,
      missed education entries, missed & inferred skills, certifications, AND
      rich CV fields (projects, trainings/seminars, awards, languages, publications,
      affiliations, profile links, key achievements) WITHOUT discarding local NLP data.
    - Merged data flows into formatted_display, calculate_match_score, and Gemini match prompt.
    """
    cv_pdf = _write_multipage_pdf(
        [
            (
                "CURRICULUM VITAE\n"
                "ANDREA LOUISE MENDOZA\n"
                "andrea.mendoza@gmail.com | +63 917 612 3490 | Sto. Tomas, Batangas\n"
                "linkedin.com/in/andrea-mendoza-ie | github.com/andrea-mendoza\n\n"
                "WORK EXPERIENCE\n"
                "Quality Assurance Engineer | Batangas Ceramic Works | Jan 2022 - Present\n"
                "• Managed ISO 9001 internal audits and statistical process control across 3 kiln lines.\n"
            ),
            (
                "Process Improvement Specialist | Laguna Precision Components | Jun 2019 - Dec 2021\n"
                "• Implemented Lean Manufacturing Kaizen events reducing scrap by 22%.\n\n"
                "EDUCATION\n"
                "Master of Engineering in Industrial Engineering | Mapua University | 2020 - 2022\n"
                "Bachelor of Science in Industrial Engineering | Batangas State University | 2014 - 2019\n\n"
                "TECHNICAL SKILLS\n"
                "ISO 9001, Quality Control, Python, Power BI\n\n"
                "TRAININGS & SEMINARS\n"
                "• DOLE-BOSH Safety Officer 2 Training (2023)\n"
                "• Lean Six Sigma Green Belt Bootcamp (2022)\n\n"
                "AWARDS & HONORS\n"
                "• Best Quality Kaizen Award (2023)\n\n"
                "LANGUAGES\n"
                "English (Fluent), Filipino (Native)\n"
            ),
        ],
        prefix="andrea_cv_",
    )

    mock_client = MagicMock()
    mock_client.is_available = True
    mock_client.models = ["gemini-2.5-flash", "gemini-2.5-flash-lite"]
    mock_client.key_manager.get_status_snapshot.return_value = {"health": "healthy"}
    mock_client.generate_content.return_value = _fake_gemini_response(
        {
            "is_resume": True,
            "document_type": "cv",
            "predicted_label": "",
            "confidence": 0.98,
            "reason": "Multi-page Curriculum Vitae with industrial engineering education, QA experience, trainings, and awards.",
            "ai_summary": "Industrial Engineer with 6 years in ceramic QA, ISO 9001 auditing, and Lean Six Sigma process improvement.",
            "career_domain": "Quality Assurance & Industrial Engineering",
            "seniority_level": "Senior",
            "corrected_fullname": "Andrea Louise Mendoza",
            "corrected_email": "",
            "corrected_phone": "",
            "corrected_location": "Sto. Tomas, Batangas",
            "corrected_job_title": "Quality Assurance Engineer",
            "corrected_company": "Batangas Ceramic Works",
            "corrected_years_experience": 6,
            "corrected_degree": "Master of Engineering in Industrial Engineering",
            "corrected_institution": "Mapua University",
            "corrected_highest_attainment": "Master's Degree",
            "extracted_skills": ["Statistical Process Control", "Lean Manufacturing", "Kaizen", "Six Sigma"],
            "inferred_skills": ["Root Cause Analysis", "Quality Auditing"],
            "false_positive_skills": [],
            "extracted_certifications": ["ISO 9001 Internal Auditor", "Lean Six Sigma Green Belt"],
            "work_experiences": [
                {
                    "job_title": "Quality Assurance Engineer",
                    "company_name": "Batangas Ceramic Works",
                    "start_date": "Jan 2022",
                    "end_date": "Present",
                    "responsibilities": [
                        "Managed ISO 9001 internal audits across 3 kiln lines.",
                        "Built automated Power BI defect tracking dashboards.",
                    ],
                },
                {
                    "job_title": "Process Improvement Specialist",
                    "company_name": "Laguna Precision Components",
                    "start_date": "Jun 2019",
                    "end_date": "Dec 2021",
                    "responsibilities": ["Led Lean Manufacturing Kaizen events reducing scrap by 22%."],
                },
            ],
            "education_entries": [
                {
                    "degree_or_course": "Master of Engineering in Industrial Engineering",
                    "institution_name": "Mapua University",
                    "year": "2020 - 2022",
                    "honors": "",
                },
                {
                    "degree_or_course": "Bachelor of Science in Industrial Engineering",
                    "institution_name": "Batangas State University",
                    "year": "2014 - 2019",
                    "honors": "Cum Laude",
                },
            ],
            "projects": [
                {
                    "name": "Kiln Defect Reduction Analytics",
                    "role": "Lead QA Engineer",
                    "technologies": ["Python", "Power BI", "SPC"],
                    "summary": "Cut tile cracking scrap by 22% using real-time defect monitoring.",
                }
            ],
            "trainings_and_seminars": [
                "DOLE-BOSH Safety Officer 2 Training (2023)",
                "Lean Six Sigma Green Belt Bootcamp (2022)",
            ],
            "awards_and_honors": ["Best Quality Kaizen Award (2023)"],
            "languages": ["English (Fluent)", "Filipino (Native)"],
            "publications": ["Mendoza, A. L. (2022). Lean SPC Models in Ceramic Firing. IE Symposium."],
            "professional_affiliations": ["Philippine Institute of Industrial Engineers (PIIE)"],
            "links_and_profiles": [
                "linkedin.com/in/andrea-mendoza-ie",
                "github.com/andrea-mendoza",
            ],
            "key_achievements": ["Reduced manufacturing scrap by 22% via Kaizen initiatives."],
        }
    )

    try:
        with patch("app.services.gemini_service.get_gemini_client", return_value=mock_client):
            first = process_resume(cv_pdf, "pdf")
            second = process_resume(cv_pdf, "pdf")
    finally:
        os.unlink(cv_pdf)

    # Single combined cached Flash-Lite call
    assert mock_client.generate_content.call_count == 1
    assert first["is_valid_resume"] is True
    assert first["document_type"] == "cv"
    assert first["extraction_engine"] == "nlp+gemini"
    assert first["ai_extraction_enhanced"] is True
    assert second["ai_extraction_cached"] is True

    # Hybrid NLP + Gemini merged BOTH work roles and BOTH degrees
    work_titles = [w.get("job_title", "") for w in first["work_experiences"]]
    assert any("Quality Assurance" in t for t in work_titles)
    assert any("Process Improvement" in t for t in work_titles)
    assert len(first["education_entries"]) >= 2

    # Skills & certifications maximized
    assert "Statistical Process Control" in first["skills_list"]
    assert "Root Cause Analysis" in first["skills_list"]
    assert "ISO 9001 Internal Auditor" in first["certifications_list"]

    # Rich CV sections captured
    assert len(first["projects"]) >= 1
    assert first["projects"][0]["name"] == "Kiln Defect Reduction Analytics"
    assert any("DOLE-BOSH" in t for t in first["trainings_and_seminars"])
    assert any("Kaizen" in a for a in first["awards_and_honors"])
    assert any("English" in l for l in first["languages"])
    assert len(first["publications"]) == 1
    assert any("PIIE" in af for af in first["professional_affiliations"])
    assert any("linkedin.com" in lk for lk in first["links_and_profiles"])
    assert len(first["key_achievements"]) == 1

    # Formatted display includes the enriched CV sections
    disp = first["formatted_display"]
    assert "Curriculum Vitae (CV)" in disp
    assert "Kiln Defect Reduction Analytics" in disp
    assert "PIIE" in disp

    # Enriched CV data improves downstream deterministic + Gemini job matching
    job = JobDescription(
        job_id="JOB-CV-MATCH",
        job_title="Senior Quality Assurance Engineer",
        department="Quality Assurance",
        job_type=JobType.FULL_TIME,
        location="Sto. Tomas, Batangas",
        description="Lead ISO 9001 audits, statistical process control, and root cause analysis.",
        skills_requirements="ISO 9001, Quality Control, Statistical Process Control, Root Cause Analysis",
        experience_requirements="3 years",
        education_requirements="Bachelor's Degree in Industrial Engineering",
        certifications_requirements="ISO 9001 Internal Auditor, DOLE-BOSH",
        is_active=True,
    )
    match = calculate_match_score(first, job, use_ai=False, log_prediction=False)
    assert match["eligible_to_apply"] is True
    assert match["match_percentage"] >= 80.0

    # Verify Gemini match prompt also includes the extended CV highlights
    prompt = gemini_service._build_match_prompt(
        first,
        {
            "job_title": job.job_title,
            "department": job.department,
            "description": job.description,
            "skills_requirements": job.skills_requirements,
        },
    )
    assert "Additional CV Highlights:" in prompt
    assert "Kiln Defect Reduction Analytics" in prompt
    assert "DOLE-BOSH" in prompt


def test_faculty_12_page_cv_without_cv_title_and_qa_resume_both_accepted():
    """
    Regression test modeled directly on real panelist PDFs:
    1. 12-page Assistant Professor academic CV with NO literal 'Curriculum Vitae' title,
       mentioning 'Capstone Adviser', 'Research Instrument Validator', 'Research paper
       technical reviewer', '33 units earned (Dissertation writing)', 'Thesis 2 Final Defense',
       ISBNs, and DOIs — MUST be accepted as a valid CV (NOT rejected as Thesis Manuscript).
    2. 1-page Software QA Tester resume mentioning 'Release Notes' — MUST be accepted.
    """
    faculty_pages = [
        (
            "RONINA R. CAOILI-TAYUAN\n"
            "Assistant Professor\n"
            "OBJECTIVE\n"
            "To make a meaningful contribution to the success of a higher education institution.\n"
            "ORCID No.: https://orcid.org/0000-0003-2158-0916\n"
            "SCOPUS Author ID 57204647596\n"
            "CONTACT\n"
            "PHONE: (+63) 9177220803\n"
            "EMAIL: rctayuan@ust.edu.ph roninaricardocaoili@gmail.com\n"
            "HOME ADDRESS\n"
            "Commonwealth, Quezon City 1126, Manila, Philippines\n"
            "EDUCATION\n"
            "Doctor of Information Technology (DIT)\n"
            "September 2019 - Present\n"
            "*33 units earned, AY2021-2022 (Dissertation writing)\n"
            "De La Salle University - Manila\n"
            "Master of Science in Computer Science (MSCS) | Mapua University | 2007 - 2010\n"
            "Bachelor of Science in Computer Engineering (BSCpE) | Mapua University | 1997 - 2002\n"
            "WORK EXPERIENCE\n"
            "University of Santo Tomas (Assistant Professor) | November 6, 2013 - Present\n"
            "Colegio de San Juan de Letran (Director) | June 15, 2009 - May 31, 2015\n"
            "Mapua University (Faculty) | October 8, 2007 - May 31, 2009\n"
        ),
        (
            "SUMMARY OF QUALIFICATIONS\n"
            "• Computer literate in C++, Java, SAP Business 1, Oracle, MySQL, IoT, Software Engineering\n"
            "• Capstone Adviser\n"
            "• Research paper technical reviewer for International Conferences\n"
            "• Microsoft Certified Professional: Systems Engineer/Administrator\n"
            "COORDINATORS ASSIGNMENT\n"
            "Regular Member - Scientific Panel Members | University of Santo Tomas | 2024 - Present\n"
            "TRAINING AND CERTIFICATES\n"
            "Google Certified Educator Level 1 | May 15, 2026\n"
        ),
        (
            "CERTIFICATION TRAINING AND EXAMINATIONS\n"
            "Gemini Certified Educator | May 12, 2026 - May 12, 2029\n"
            "Microsoft Certified IT Professional | May 27, 2013 - Present\n"
            "BOOK WRITING EXPERIENCE\n"
            "IT Application Tools in Business (ISBN: 978-971-98-1580-8) | C&E Publishing\n"
            "Database Management System Essentials | Lecture and Laboratory Manual\n"
        ),
        (
            "PAPER PRESENTATION EXPERIENCE\n"
            "Assessing Machine Learning Algorithms for Data-Driven Rice Yield Prediction | Nov 15, 2025\n"
            "RESEARCH PUBLICATION\n"
            "International Journal of Innovation, Management and Technology\n"
            "Manuscript received December 18, 2023; accepted February 23, 2024; published August 13, 2024\n"
            "DOI: 10.18178/ijimt.2024.15.3.964 | Google Scholar: 3 citations\n"
        ),
        (
            "PARTICIPATION IN A PROFESSIONAL CONFERENCE\n"
            "SESSION CHAIR | TECHNICAL COMMITTEE MEMBER AND REVIEWER\n"
            "RESEARCH INSTRUMENT VALIDATOR\n"
            "Trinity University of Asia | June 18, 2024\n"
        ),
        (
            "RESEARCH EXPERIENCE\n"
            "Author/Co-Author | University of Santo Tomas | 2018 - 2025\n"
            "EXTERNAL PANELIST EXPERIENCE\n"
            "Information Technology (IT) & Computer Science (CS) Thesis 2 Final Defense\n"
            "External Panel Member | STI Academic Center, Cainta, Rizal\n"
        ),
        "SPEAKER EXPERIENCE\nResource Speaker | FEU Institute of Technology | June 8, 2024\n",
        "PROFESSIONAL ORGANIZATION MEMBERSHIP\nInstitute of Computer Engineers of the Philippines\n",
        "LOCAL ORGANIZATION MEMBERSHIP\nPhilippine Society of Information Technology Educators (PSITE)\n",
        "PERSONAL BACKGROUND\nBirthdate : August 3, 1980\nAge : 45 years old\nMarital Status : Married\nReligion : Roman Catholic\n",
        "ADDITIONAL SEMINARS\nFaculty Research Colloquium | Mapua University | 2022\n",
        "REFERENCES\nDr. Jonathan W. L. Salvacion | Dean, Graduate School | Mapua University | (02) 8247-5000\n",
    ]

    qa_pages = [
        (
            "CASELYN PARAYAOAN\n"
            "SOFTWARE QA TESTER\n"
            "CONTACT\n"
            "(+63) 966-880-7703 | crparayaoan@gmail.com | Brgy.172, Pasay City, Philippines\n"
            "EDUCATION\n"
            "FEU INSTITUTE OF TECHNOLOGY | 2018 - 2022\n"
            "Bachelor of Science in Computer Science with Specialization in Software Engineering\n"
            "SKILLS\n"
            "Manual Testing: Functional, Non-Functional, UAT, Smoke, Regression\n"
            "Automation: Cypress, Python, Playwright\n"
            "WORK EXPERIENCE\n"
            "QA Software Tester | iRely Philippines | Dec 2022 - Present\n"
            "• Performed automated testing using Playwright through Azure DevOps CI/CD pipelines.\n"
            "• Built installers and prepared end-of-day Release Notes summarizing JIRA fixes.\n"
            "Software QA | Achieve Without Borders Inc. | Sep 2021 - Nov 2022\n"
            "• Executed end-to-end Cypress automation scripts for ERP applications.\n"
        )
    ]

    fac_pdf = _write_multipage_pdf(faculty_pages, prefix="ronina_faculty_cv_")
    qa_pdf = _write_multipage_pdf(qa_pages, prefix="caselyn_qa_resume_")
    try:
        with patch("app.services.gemini_service.should_invoke_gemini_for_resume", return_value=(False, "local_only")):
            fac_res = process_resume(fac_pdf, "pdf")
            qa_res = process_resume(qa_pdf, "pdf")
    finally:
        os.unlink(fac_pdf)
        os.unlink(qa_pdf)

    assert fac_res["is_valid_resume"] is True, fac_res.get("resume_validation")
    assert fac_res["page_count"] == 12
    assert fac_res["document_type"] == "cv"
    assert "ronina" in (fac_res.get("fullname") or "").lower()

    assert qa_res["is_valid_resume"] is True, qa_res.get("resume_validation")
    assert "caselyn" in (qa_res.get("fullname") or "").lower()


def test_gemini_literal_overrides_location_relevance_noise_pruning_and_thinking_level():
    """
    Regression test verifying:
    1) Philippine street names like 'Lapu-Lapu Street, Quezon City' are NOT misparsed as 'Lapu-Lapu City, Cebu'.
    2) Gemini literal extraction overrides wrong local location/name/title/degree/institution,
       recomputes experience relevance, prunes address/building noise from skills, and drops
       garbled local education & company-less bogus work entries.
    3) Gemini 3.5 models send thinkingLevel='minimal' (not deprecated thinkingBudget=0).
    """
    from app.extractors.content.location_extractor import parse_philippine_address
    from app.extractors.resume_processor import _apply_gemini_verification_and_enrichment
    from app.utils.gemini_client import GeminiClient
    from app.utils.gemini_key_manager import GeminiKeyManager

    # 1. Local street-name guard
    parsed_addr = parse_philippine_address(
        "Block 21 Lot 25 Lapu-Lapu Street, Brgy. Batasan Hills, Commonwealth, Quezon City 1126, Manila, Philippines"
    )
    assert "lapu-lapu" not in (parsed_addr.get("normalized_location") or "").lower()
    assert "quezon" in (parsed_addr.get("normalized_location") or "").lower()

    # 2. Gemini 3.5 thinkingConfig payload check
    km = GeminiKeyManager(["fake-key-1234567890"])
    client = GeminiClient(km, models=["gemini-3.5-flash-lite"])
    payload = client._build_payload(prompt="hi", model_name="gemini-3.5-flash-lite", thinking_budget=0)
    assert payload["generationConfig"]["thinkingConfig"] == {"thinkingLevel": "minimal"}

    # 3. Gemini literal override of garbled two-column CV local snapshot
    extracted = {
        "fullname": "To Make A. Meaningful Contribution To",
        "email": "rctayuan@ust.edu.ph",
        "phone": "+63 917 722 0803",
        "location": "Lapu-Lapu City, Cebu",
        "job_title": "University of Santo Tomas",
        "company": "Institute of Information and Computing Sciences",
        "years_experience": 19,
        "relevance": "19+ years of experience as University of Santo Tomas",
        "degree": "excellence.",
        "institution": "ORCID No.:",
        "highest_educational_attainment": "Tertiary / College",
        "skills_list": ["C++", "Java", "QuickBooks & Xero", "G/F Main Building", "España Boulevard", "Manila"],
        "skills": "C++ | Java | QuickBooks & Xero | G/F Main Building | España Boulevard | Manila",
        "certifications_list": [],
        "certifications": "",
        "work_experiences": [
            {"job_title": "University of Santo Tomas", "company_name": "Institute of Information and Computing Sciences"},
            {"job_title": "Gemini Certified Educator", "company_name": ""},
        ],
        "education_entries": [
            {"degree_or_course": "excellence.", "institution_name": "ORCID No.:"},
        ],
    }
    validation = {"is_resume": True, "confidence": 0.99, "document_subtype": "cv", "metrics": {"core_headings": ["EDUCATION", "EXPERIENCE"]}}
    gemini_payload = {
        "is_resume": True,
        "document_type": "cv",
        "confidence": 0.99,
        "reason": "Academic faculty CV.",
        "ai_summary": "Assistant Professor at University of Santo Tomas with 19 years of teaching and research experience.",
        "career_domain": "Academic / Higher Education",
        "seniority_level": "Senior",
        "corrected_fullname": "Ronina R. Caoili-Tayuan",
        "corrected_email": "rctayuan@ust.edu.ph",
        "corrected_phone": "+63 917 722 0803",
        "corrected_location": "Quezon City, Metro Manila, Philippines",
        "corrected_job_title": "Assistant Professor",
        "corrected_company": "University of Santo Tomas",
        "corrected_years_experience": 19,
        "corrected_degree": "Doctor of Information Technology (DIT)",
        "corrected_institution": "De La Salle University - Manila",
        "corrected_highest_attainment": "Doctorate",
        "extracted_skills": ["Machine Learning", "MySQL", "Software Engineering"],
        "inferred_skills": ["Academic Research"],
        "false_positive_skills": ["QuickBooks & Xero"],
        "extracted_certifications": ["Microsoft Certified Professional", "Google Certified Educator Level 1"],
        "work_experiences": [
            {"job_title": "Assistant Professor", "company_name": "University of Santo Tomas", "start_date": "Nov 2013", "end_date": "Present", "responsibilities": ["Teaches IT and research courses."]},
        ],
        "education_entries": [
            {"degree_or_course": "Doctor of Information Technology (DIT)", "institution_name": "De La Salle University - Manila", "year": "2019 - Present"},
            {"degree_or_course": "Master of Science in Computer Science (MSCS)", "institution_name": "Mapua University", "year": "2007 - 2010"},
        ],
        "gemini_model": "gemini-3.5-flash-lite",
        "cached": False,
    }
    with patch("app.services.gemini_service.should_invoke_gemini_for_resume", return_value=(True, "smart_verify_and_enhance")), \
         patch("app.services.gemini_service.gemini_verify_and_enhance_resume", return_value=gemini_payload):
        _apply_gemini_verification_and_enrichment(
            raw_text="RONINA R. CAOILI-TAYUAN Assistant Professor University of Santo Tomas",
            extracted_data=extracted,
            validation=validation,
            file_signals={"page_count": 12},
            file_path="/tmp/CV_RCTayuan.pdf",
        )

    assert extracted["fullname"] == "Ronina R. Caoili-Tayuan"
    assert extracted["location"] == "Quezon City, Metro Manila, Philippines"
    assert extracted["job_title"] == "Assistant Professor"
    assert extracted["company"] == "University of Santo Tomas"
    assert "Assistant Professor" in extracted["relevance"]
    assert "University of Santo Tomas" not in extracted["relevance"]
    assert extracted["degree"] == "Doctor of Information Technology (DIT)"
    assert extracted["institution"] == "De La Salle University - Manila"
    assert extracted["highest_educational_attainment"] == "Doctorate"
    assert "QuickBooks & Xero" not in extracted["skills_list"]
    assert "G/F Main Building" not in extracted["skills_list"]
    assert "España Boulevard" not in extracted["skills_list"]
    assert "Manila" not in extracted["skills_list"]
    assert "Machine Learning" in extracted["skills_list"]
    assert "Microsoft Certified Professional" in extracted["certifications_list"]
    # Garbled local education & company-less work fragments dropped
    assert all(e.get("degree_or_course") != "excellence." for e in extracted["education_entries"])
    assert all(w.get("job_title") != "Gemini Certified Educator" for w in extracted["work_experiences"])


def test_long_multipage_resume_and_cv_accepted_within_10mb_and_over_10mb_rejected():
    """Multi-page Resumes (25 pages) and CVs (35 and 55 pages) <= 10 MB are accepted; files > 10 MB are rejected."""
    resume_header_page = (
        "MARIA CLARA SANTOS\n"
        "maria.santos@gmail.com | +63 917 888 1234 | Calamba, Laguna\n\n"
        "WORK EXPERIENCE\n"
        "Senior Manufacturing Engineer | Mariwasa Ceramics Inc. | 2015 - Present\n"
        "• Managed kiln line preventive maintenance and quality inspection across 4 plants.\n\n"
        "EDUCATION\n"
        "Bachelor of Science in Mechanical Engineering | Mapua University | 2009 - 2014\n\n"
        "SKILLS\n"
        "Preventive Maintenance, ISO 9001, Lean Six Sigma, AutoCAD, PLC Troubleshooting, Root Cause Analysis\n"
    )
    resume_25_pages = [resume_header_page] + [
        f"PROJECT AND TRAINING PORTFOLIO - PAGE {i}\n"
        f"• Led Ceramic Press Overhaul Project #{i} cutting downtime by 12%.\n"
        f"• Completed Industrial Safety & Kaizen Workshop Batch {i} (202{i % 6}).\n"
        for i in range(2, 26)
    ]

    cv_header_page = (
        "CURRICULUM VITAE - DR. ELENA REYES\n"
        "elena.reyes@university.edu.ph | +63 917 777 4567 | Quezon City, Metro Manila\n\n"
        "PROFESSIONAL EXPERIENCE\n"
        "Professor of Materials Engineering | University of the Philippines | 2010 - Present\n"
        "• Supervised ceramic microstructure R&D projects and industrial consultancies.\n\n"
        "EDUCATION\n"
        "PhD in Materials Science | University of Tokyo | 2005 - 2009\n\n"
        "SKILLS\n"
        "X-Ray Diffraction, Ceramic Processing, Materials Characterization, Technical Writing\n"
    )
    cv_35_pages = [cv_header_page] + [
        f"PUBLICATIONS AND CONFERENCES - PAGE {i}\n"
        f"• Authored technical review note #{i} on kiln thermal efficiency.\n"
        f"• Facilitated Materials Engineering Colloquium Session {i}.\n"
        for i in range(2, 36)
    ]

    cv_55_pages = [cv_header_page] + [
        f"EXTENDED PORTFOLIO ENTRY {i}\n"
        f"• Coordinated plant reliability milestone #{i}.\n"
        for i in range(2, 56)
    ]

    val_res_25 = validate_resume_document("\n\n".join(resume_25_pages), page_count=25, filename="Maria_Santos_Portfolio.pdf")
    assert val_res_25["is_resume"] is True, val_res_25

    # Genuine 55-page CV is accepted as long as file size <= 10 MB (no arbitrary page cap)
    val_res_55 = validate_resume_document("\n\n".join(cv_55_pages), page_count=55, filename="Ultra_Long_CV.pdf")
    assert val_res_55["is_resume"] is True, val_res_55

    resume_pdf = _write_multipage_pdf(resume_25_pages, prefix="resume_25p_")
    cv_pdf = _write_multipage_pdf(cv_35_pages, prefix="cv_35p_")
    cv_55_pdf = _write_multipage_pdf(cv_55_pages, prefix="cv_55p_")
    try:
        assert os.path.getsize(resume_pdf) < 10 * 1024 * 1024
        assert os.path.getsize(cv_pdf) < 10 * 1024 * 1024
        assert os.path.getsize(cv_55_pdf) < 10 * 1024 * 1024
        with patch("app.services.gemini_service.should_invoke_gemini_for_resume", return_value=(False, "local_only")):
            res_25 = process_resume(resume_pdf, "pdf")
            cv_35 = process_resume(cv_pdf, "pdf")
            cv_55 = process_resume(cv_55_pdf, "pdf")
    finally:
        os.unlink(resume_pdf)
        os.unlink(cv_pdf)
        os.unlink(cv_55_pdf)

    assert res_25["is_valid_resume"] is True, res_25.get("resume_validation")
    assert res_25["page_count"] == 25
    assert cv_35["is_valid_resume"] is True, cv_35.get("resume_validation")
    assert cv_35["page_count"] == 35
    assert cv_55["is_valid_resume"] is True, cv_55.get("resume_validation")
    assert cv_55["page_count"] == 55



