import sys
import os
import unittest
from unittest.mock import MagicMock

sys.path.insert(0, os.path.abspath('backend'))

from fastapi import HTTPException
from app.models.job_application import JobApplication
from app.models.job_description import JobDescription
from app.services.candidate_comparison_service import (
    compare_candidates_service,
    normalize_email,
    normalize_phone,
)

def run_coro(coro):
    """Drive an async coroutine synchronously without event loop IOCP conflicts."""
    g = coro.__await__()
    v = None
    while True:
        try:
            nxt = g.send(v)
            if hasattr(nxt, '__await__'):
                v = run_coro(nxt)
            else:
                v = nxt
        except StopIteration as e:
            return e.value


class MockDB:
    def __init__(self, results=None):
        self.results = list(results or [])
        self.idx = 0

    async def execute(self, stmt):
        if self.idx < len(self.results):
            res = self.results[self.idx]
            self.idx += 1
            return res
        res = MagicMock()
        res.scalars.return_value.all.return_value = []
        res.scalar_one_or_none.return_value = None
        return res


class TestCandidateComparison(unittest.TestCase):

    def test_1_same_applicant_twice_rejected_422(self):
        """1. Comparing the same application/applicant twice is rejected with 422."""
        async def _test():
            mock_db = MockDB()
            await compare_candidates_service(
                db=mock_db,
                application_ids=[101, 101],
                reference_job_id=1
            )

        with self.assertRaises(HTTPException) as ctx:
            run_coro(_test())
        self.assertEqual(ctx.exception.status_code, 422)
        self.assertIn("cannot compare the same application", ctx.exception.detail.lower())

    def test_2_same_person_duplicate_email_or_phone_rejected_422(self):
        """2. Comparing two applications from the same person (same email or phone) is rejected with 422."""
        app1 = JobApplication(
            id=101,
            job_id=1,
            candidate_name="Maria Santos",
            candidate_email="maria.santos@example.com",
            phone="0918-111-2233",
            skills=["Machine operation"],
            status="SUBMITTED"
        )
        app2 = JobApplication(
            id=102,
            job_id=2,
            candidate_name="Maria C. Santos",
            candidate_email="  MARIA.SANTOS@EXAMPLE.COM  ",
            phone="09181112233",
            skills=["Quality inspection"],
            status="SUBMITTED"
        )

        res_apps = MagicMock()
        res_apps.scalars.return_value.all.return_value = [app1, app2]
        mock_db = MockDB([res_apps])

        async def _test():
            await compare_candidates_service(
                db=mock_db,
                application_ids=[101, 102]
            )

        with self.assertRaises(HTTPException) as ctx:
            run_coro(_test())
        self.assertEqual(ctx.exception.status_code, 422)
        self.assertIn("duplicate email", ctx.exception.detail.lower())

    def test_3_two_different_applicants_accepted_200(self):
        """3. Comparing two different applicants is accepted (200)."""
        job = JobDescription(
            id=1,
            job_title="Maintenance Technician",
            department="Engineering",
            skills_requirements="Hydraulics, Pneumatics, PLC",
            description="Machinery maintenance"
        )
        app1 = JobApplication(
            id=101,
            job_id=1,
            candidate_name="Candidate Alpha",
            candidate_email="alpha@example.com",
            phone="09190000001",
            skills=["Hydraulics", "Pneumatics"],
            status="SUBMITTED"
        )
        app2 = JobApplication(
            id=102,
            job_id=1,
            candidate_name="Candidate Beta",
            candidate_email="beta@example.com",
            phone="09190000002",
            skills=["PLC", "Electrical"],
            status="SUBMITTED"
        )

        res_apps = MagicMock()
        res_apps.scalars.return_value.all.return_value = [app1, app2]
        res_job = MagicMock()
        res_job.scalar_one_or_none.return_value = job
        res_all_jobs = MagicMock()
        res_all_jobs.scalars.return_value.all.return_value = [job]

        mock_db = MockDB([res_apps, res_job, res_all_jobs])

        async def _test():
            return await compare_candidates_service(
                db=mock_db,
                application_ids=[101, 102],
                reference_job_id=1
            )

        result = run_coro(_test())
        self.assertEqual(len(result["candidates"]), 2)
        self.assertEqual(result["reference_job"]["job_title"], "Maintenance Technician")
        self.assertFalse(result["is_cross_job"])
        self.assertIsNone(result["note"])

    def test_4_cross_job_comparison_calculates_against_reference_job(self):
        """4. Cross-job comparison calculates scores against the reference job."""
        job_target = JobDescription(
            id=1,
            job_title="Ceramic Kiln Supervisor",
            department="Production",
            skills_requirements="Kiln Operation, Team Leadership, Safety",
            description="Kiln supervisory role"
        )
        job_other = JobDescription(
            id=2,
            job_title="Forklift Operator",
            department="Logistics",
            skills_requirements="Forklift operation, Inventory",
            description="Logistics operation"
        )
        app1 = JobApplication(
            id=101,
            job_id=1,
            candidate_name="Kiln Lead",
            candidate_email="kiln.lead@example.com",
            phone="09191110001",
            skills=["Kiln Operation", "Safety"],
            relevance="5 years kiln experience",
            status="SUBMITTED"
        )
        app2 = JobApplication(
            id=102,
            job_id=2,
            candidate_name="Forklift Lead",
            candidate_email="forklift.lead@example.com",
            phone="09191110002",
            skills=["Forklift operation", "Team Leadership"],
            relevance="Warehouse team leader",
            status="SUBMITTED"
        )

        res_apps = MagicMock()
        res_apps.scalars.return_value.all.return_value = [app1, app2]
        res_job = MagicMock()
        res_job.scalar_one_or_none.return_value = job_target
        res_all_jobs = MagicMock()
        res_all_jobs.scalars.return_value.all.return_value = [job_target, job_other]

        mock_db = MockDB([res_apps, res_job, res_all_jobs])

        async def _test():
            return await compare_candidates_service(
                db=mock_db,
                application_ids=[101, 102],
                reference_job_id=1
            )

        result = run_coro(_test())
        self.assertTrue(result["is_cross_job"])
        self.assertIn("Ceramic Kiln Supervisor", result["note"])
        self.assertIn("transferable skills", result["note"])
        self.assertEqual(result["reference_job"]["id"], 1)

        c1 = next(c for c in result["candidates"] if c["application_id"] == 101)
        c2 = next(c for c in result["candidates"] if c["application_id"] == 102)
        self.assertEqual(c1["applied_job_title"], "Ceramic Kiln Supervisor")
        self.assertEqual(c2["applied_job_title"], "Forklift Operator")

    def test_5_cross_job_comparison_includes_transferable_skills(self):
        """5. Cross-job comparison includes transferable skills in the result."""
        job_ref = JobDescription(
            id=1,
            job_title="Operations Supervisor",
            department="Operations",
            skills_requirements="Team Leadership, Safety Compliance, Lean Manufacturing",
            description="Shift supervisor in tile plant"
        )
        job_pack = JobDescription(
            id=2,
            job_title="Packaging Line Lead",
            department="Packaging",
            skills_requirements="Packaging machinery, Team Leadership",
            description="Packing supervisor"
        )
        app1 = JobApplication(
            id=101,
            job_id=1,
            candidate_name="Operations Lead",
            candidate_email="ops.lead@example.com",
            phone="09192220001",
            skills=["Team Leadership", "Safety Compliance"],
            relevance="Plant supervisor",
            status="SUBMITTED"
        )
        app2 = JobApplication(
            id=102,
            job_id=2,
            candidate_name="Packaging Lead",
            candidate_email="pack.lead@example.com",
            phone="09192220002",
            skills=["Packaging machinery", "Team Leadership"],
            relevance="Packaging line supervisor",
            status="SUBMITTED"
        )

        res_apps = MagicMock()
        res_apps.scalars.return_value.all.return_value = [app1, app2]
        res_job = MagicMock()
        res_job.scalar_one_or_none.return_value = job_ref
        res_all_jobs = MagicMock()
        res_all_jobs.scalars.return_value.all.return_value = [job_ref, job_pack]

        mock_db = MockDB([res_apps, res_job, res_all_jobs])

        async def _test():
            return await compare_candidates_service(
                db=mock_db,
                application_ids=[101, 102],
                reference_job_id=1
            )

        result = run_coro(_test())
        c2 = next(c for c in result["candidates"] if c["application_id"] == 102)
        self.assertIn("transferable_skills", c2)
        self.assertIsInstance(c2["transferable_skills"], list)
        self.assertIn("matched_skills", c2)
        self.assertIsInstance(c2["matched_skills"], list)

    def test_6_more_than_three_candidates_rejected_422(self):
        """6. Comparing more than 3 candidates is strictly rejected with 422."""
        async def _test():
            mock_db = MockDB()
            await compare_candidates_service(
                db=mock_db,
                application_ids=[101, 102, 103, 104],
                reference_job_id=1,
            )

        with self.assertRaises(HTTPException) as ctx:
            run_coro(_test())
        self.assertEqual(ctx.exception.status_code, 422)
        self.assertIn("up to 3 candidates", ctx.exception.detail.lower())

    def test_7_three_candidates_gemini_grounded_ranking_and_no_missing_skill_leak(self):
        """
        7. Up to 3 candidates accepted; Gemini receives ACTUAL skills (never missing_skills as candidate skills),
           full filtered job requirements, returns rich detailed analysis, and ranks the stronger candidate #1.
        """
        from unittest.mock import AsyncMock, patch

        job = JobDescription(
            id=10,
            job_title="Senior QA Automation Engineer",
            department="Quality Assurance",
            location="Quezon City, Metro Manila",
            skills_requirements="Playwright, Cypress, Python, SQL, CI/CD, API Testing",
            experience_requirements="3+ years in software quality assurance and test automation",
            education_requirements="Bachelor's Degree in Computer Science or Information Technology",
            certifications_requirements="ISTQB or equivalent QA certification (optional)",
            description="Lead end-to-end automated testing across web and ERP platforms using Playwright, Cypress, and CI/CD pipelines.",
        )
        app_strong = JobApplication(
            id=201,
            job_id=10,
            candidate_name="Caselyn Parayaoan",
            candidate_email="caselyn@example.com",
            phone="09668807703",
            skills=["Playwright", "Cypress", "Python", "SQL", "Azure DevOps CI/CD", "Postman API Testing"],
            degree="Bachelor of Science in Computer Science",
            highest_educational_attainment="Bachelor's Degree",
            total_experience_months=60,
            relevance="5 years as QA Software Tester specializing in Playwright and Cypress",
            status="SUBMITTED",
        )
        app_mid = JobApplication(
            id=202,
            job_id=10,
            candidate_name="Marco Reyes",
            candidate_email="marco@example.com",
            phone="09171234567",
            skills=["Manual Testing", "SQL", "JIRA"],
            degree="Bachelor of Science in Information Technology",
            highest_educational_attainment="Bachelor's Degree",
            total_experience_months=24,
            relevance="2 years as Manual QA Tester",
            status="SUBMITTED",
        )
        app_weak = JobApplication(
            id=203,
            job_id=10,
            candidate_name="Dante Cruz",
            candidate_email="dante@example.com",
            phone="09189876543",
            skills=["Microsoft Word", "Data Entry"],
            degree="High School Diploma",
            highest_educational_attainment="High School",
            total_experience_months=12,
            relevance="1 year administrative clerk",
            status="SUBMITTED",
        )

        res_apps = MagicMock()
        res_apps.scalars.return_value.all.return_value = [app_weak, app_mid, app_strong]
        res_job = MagicMock()
        res_job.scalar_one_or_none.return_value = job
        res_all_jobs = MagicMock()
        res_all_jobs.scalars.return_value.all.return_value = [job]
        mock_db = MockDB([res_apps, res_job, res_all_jobs])

        captured_cands = []

        async def _fake_gemini_compare(job_payload, cands, nlp_baseline=None):
            captured_cands.extend(cands)
            return {
                "recommended_candidate": "Caselyn Parayaoan",
                "overall_summary": (
                    "Caselyn Parayaoan is clearly the strongest candidate for Senior QA Automation Engineer, "
                    "bringing 5 years of direct Playwright, Cypress, Python, SQL, and CI/CD automation experience "
                    "compared to Marco Reyes (2 years manual QA) and Dante Cruz (unrelated administrative background)."
                ),
                "decision_rationale": (
                    "Caselyn satisfies all core automation requirements and exceeds the 3-year tenure threshold, "
                    "whereas Marco lacks automated testing frameworks and Dante lacks both QA skills and the required degree."
                ),
                "criterion_comparison": {
                    "skills_fit": "Caselyn matches all 6 required skills (Playwright, Cypress, Python, SQL, CI/CD, API Testing); Marco matches SQL only; Dante matches none.",
                    "experience_fit": "Caselyn brings 5 years of QA automation vs Marco's 2 years of manual QA and Dante's 1 year clerical work.",
                    "education_fit": "Both Caselyn (BSCS) and Marco (BSIT) meet the degree requirement; Dante holds a High School diploma.",
                    "certifications_fit": "Certifications are optional for this opening; Caselyn's hands-on CI/CD and automation depth offsets the absence of ISTQB.",
                },
                "comparative_insights": [
                    "Caselyn Parayaoan covers 100% of the automation stack (Playwright, Cypress, Python, CI/CD).",
                    "Marco Reyes would require substantial ramp-up on test automation frameworks.",
                    "Dante Cruz does not meet minimum technical or educational requirements for Senior QA Automation Engineer.",
                ],
                "rankings": [
                    {
                        "rank": 1,
                        "candidate_name": "Caselyn Parayaoan",
                        "match_score": 94,
                        "fit_verdict": "Top Recommendation",
                        "key_differentiator": "5 years of hands-on Playwright, Cypress, Python, and Azure DevOps CI/CD automation directly aligned with this role.",
                        "reasoning": "Caselyn ranks #1 decisively because she already performs end-to-end Playwright and Cypress automation in CI/CD pipelines and exceeds the 3-year experience requirement.",
                        "score_breakdown_explanation": "Skills 95% (all required tools covered), Experience 95% (5 years direct QA), Education 100% (BSCS), Certifications 100% (optional).",
                        "detailed_strengths": ["Direct Playwright and Cypress automation experience", "5 years QA tenure exceeding 3-year requirement", "Strong API testing and SQL proficiency"],
                        "detailed_gaps": ["No formal ISTQB certification listed (optional)"],
                        "interview_questions": ["Walk us through how you architected Playwright test suites inside Azure DevOps CI/CD pipelines."],
                    },
                    {
                        "rank": 2,
                        "candidate_name": "Marco Reyes",
                        "match_score": 56,
                        "fit_verdict": "Moderate Fit",
                        "key_differentiator": "Solid manual QA and SQL foundation with a relevant BSIT degree, but lacks test automation tooling.",
                        "reasoning": "Marco ranks #2 ahead of Dante due to relevant QA experience and BSIT degree, but trails Caselyn significantly on Playwright, Cypress, Python, and CI/CD.",
                        "score_breakdown_explanation": "Skills 40% (SQL and Manual QA only), Experience 60% (2 years manual QA), Education 100% (BSIT), Certifications 100% (optional).",
                        "detailed_strengths": ["2 years manual QA testing", "Relevant BSIT degree"],
                        "detailed_gaps": ["Missing Playwright, Cypress, Python, and CI/CD automation skills", "Below 3-year experience requirement"],
                        "interview_questions": ["Have you written any automated regression scripts or worked with CI/CD pipelines?"],
                    },
                    {
                        "rank": 3,
                        "candidate_name": "Dante Cruz",
                        "match_score": 12,
                        "fit_verdict": "Below Requirements",
                        "key_differentiator": "Administrative data entry background with no software testing or automation skills.",
                        "reasoning": "Dante ranks #3 because his profile lacks software QA skills, automation tools, relevant experience, and the required Bachelor's degree.",
                        "score_breakdown_explanation": "Skills 0%, Experience 10%, Education 25%, Certifications 100% (optional).",
                        "detailed_strengths": ["Basic office documentation familiarity"],
                        "detailed_gaps": ["Missing all required QA and automation skills", "Does not meet Bachelor's degree requirement"],
                        "interview_questions": ["Do you have any formal training or project work in software quality assurance?"],
                    },
                ],
                "gemini_model": "gemini-3.5-flash-lite",
                "ai_powered": True,
            }

        async def _test():
            with patch("app.services.gemini_service.should_invoke_gemini_for_match", return_value=(True, "allowed")), \
                 patch("app.services.gemini_service.async_gemini_compare_candidates", side_effect=_fake_gemini_compare):
                return await compare_candidates_service(
                    db=mock_db,
                    application_ids=[203, 202, 201],
                    reference_job_id=10,
                )

        result = run_coro(_test())
        self.assertEqual(result["max_candidates"], 3)
        self.assertEqual(len(result["candidates"]), 3)
        # Critical bug regression: Dante's actual skills passed to Gemini must NOT contain Playwright/Cypress!
        dante_sent = next(c for c in captured_cands if c["candidate_name"] == "Dante Cruz")
        self.assertNotIn("Playwright", dante_sent["skills"])
        self.assertIn("Playwright", dante_sent["missing_skills"])

        # Stronger candidate MUST come out Rank #1 with strictly highest calibrated score
        cands = result["candidates"]
        self.assertEqual(cands[0]["name"], "Caselyn Parayaoan")
        self.assertEqual(cands[0]["ai_rank"], 1)
        self.assertGreater(cands[0]["match_score"], cands[1]["match_score"])
        self.assertGreater(cands[1]["match_score"], cands[2]["match_score"])
        self.assertEqual(cands[0]["fit_verdict"], "Top Recommendation")
        self.assertTrue(len(cands[0]["interview_questions"]) >= 1)
        self.assertEqual(result["ai_comparison"]["recommended_candidate"], "Caselyn Parayaoan")
        self.assertTrue(result["ai_comparison"]["ai_powered"])
        self.assertIn("skills_fit", result["ai_comparison"]["criterion_comparison"])


if __name__ == "__main__":
    unittest.main()
