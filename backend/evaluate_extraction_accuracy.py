import os
import sys
import json
import logging

# Ensure backend root is in sys.path
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from app.extractors.resume_processor import process_resume

logging.basicConfig(level=logging.WARNING)

BENCHMARKS = [
    {
        "id": "R2_Clean_Two_Column_2MB",
        "file": "backend/tests/fixtures/R2_Clean_Two_Column_2MB.pdf",
        "ext": ".pdf",
        "ground_truth": {
            "name": "Maria Santos",
            "email": "maria.santos@email.ph",
            "phone": "+63 918 555 0192",
            "normalized_phone": "+639185550192",
            "location_contains": "Pasig",
            "headline": "Production & QA Specialist",
            "degree_contains": "Industrial Engineering",
            "school_contains": "Polytechnic University of the Philippines",
            "expected_titles": ["Quality & Production Line Lead", "Production Technician"],
            "expected_companies": ["Amkor Technology PH", "Toshiba Information Equipment"],
            "expected_skills": [
                "Six Sigma Yellow Belt",
                "Statistical Process Control",
                "ISO 9001:2015 Auditing",
                "Lean Manufacturing & 5S",
                "SAP ERP Inventory Module",
                "Root Cause Analysis (8D)",
                "GMP & Cleanroom Protocol"
            ]
        }
    },
    {
        "id": "01_single_column",
        "file": "backend/tests/fixtures/fixture_01_single_column.pdf",
        "ext": ".pdf",
        "ground_truth": {
            "name": "Juan Dela Cruz",
            "email": "juan.delacruz@email.ph",
            "phone": "+63 917 123 4567",
            "location_contains": "Pasig",
            "degree_contains": "Chemical Engineering",
            "school_contains": "Mapua",
            "expected_titles": ["Process Engineer", "Junior Quality Specialist"],
            "expected_companies": ["Mariwasa", "San Miguel"],
            "expected_skills": ["Statistical Process Control", "ISO 9001:2015 Auditing", "Root Cause Analysis", "Kaizen", "Six Sigma", "Lean Manufacturing"]
        }
    },
    {
        "id": "02_left_sidebar",
        "file": "backend/tests/fixtures/fixture_02_left_sidebar.pdf",
        "ext": ".pdf",
        "ground_truth": {
            "name": "Maria Teresa Cruz",
            "email": "maria.cruz@techcorp.ph",
            "phone": "+63 920 987 6543",
            "location_contains": "Muntinlupa",
            "degree_contains": "Electronics Engineering",
            "school_contains": "De La Salle",
            "expected_titles": ["Quality Assurance Specialist", "QC Inspector"],
            "expected_companies": ["Amkor Technology Philippines", "Toshiba Information Equipment"],
            "expected_skills": ["ISO 9001:2015 Auditing", "Statistical Process Control", "Root Cause Analysis (8D)", "Lean Manufacturing & 5S", "Quality Control"]
        }
    },
    {
        "id": "03_right_sidebar",
        "file": "backend/tests/fixtures/fixture_03_right_sidebar.pdf",
        "ext": ".pdf",
        "ground_truth": {
            "name": "Eduardo Ramos",
            "email": "eduardo.ramos@outlook.ph",
            "phone": "+63 919 444 3322",
            "location_contains": "Batangas",
            "degree_contains": "Mechanical Engineering",
            "school_contains": "Santo Tomas",
            "expected_titles": ["Operations Supervisor", "Production Team Lead"],
            "expected_companies": ["Mariwasa Siam Ceramics", "Holcim Philippines"],
            "expected_skills": ["Preventive Maintenance", "Lean Manufacturing & 5S", "Root Cause Analysis", "Total Productive Maintenance"]
        }
    },
    {
        "id": "04_banner_two_column",
        "file": "backend/tests/fixtures/fixture_04_banner_two_column.pdf",
        "ext": ".pdf",
        "ground_truth": {
            "name": "Carlos Manalo",
            "email": "carlos.manalo@gmail.com",
            "phone": "+63 918 777 8899",
            "location_contains": "Quezon City",
            "degree_contains": "Industrial Engineering",
            "school_contains": "Polytechnic University of the Philippines",
            "expected_titles": ["Maintenance Line Lead", "Production Assistant"],
            "expected_companies": ["Sunpower Philippines", "Panasonic Manufacturing PH"],
            "expected_skills": ["Statistical Process Control", "Lean Manufacturing & 5S", "ISO 9001:2015 Auditing", "SAP ERP", "Root Cause Analysis"]
        }
    },
    {
        "id": "05_skills_table",
        "file": "backend/tests/fixtures/fixture_05_skills_table.docx",
        "ext": ".docx",
        "ground_truth": {
            "name": "Angela Bautista",
            "email": "angela.bautista@gmail.com",
            "phone": "+63 917 654 3210",
            "location_contains": "Makati",
            "degree_contains": "Business Administration",
            "school_contains": "Ateneo",
            "expected_titles": ["Supply Chain Lead", "Procurement Specialist"],
            "expected_companies": ["Ayala Corporation", "Megaworld Corp"],
            "expected_skills": ["SAP ERP", "Supply Chain Management", "ISO 9001:2015 Auditing", "Root Cause Analysis"]
        }
    },
    {
        "id": "06_docx_text_boxes",
        "file": "backend/tests/fixtures/fixture_06_docx_text_boxes.docx",
        "ext": ".docx",
        "ground_truth": {
            "name": "Ramon Diaz",
            "email": "ramon.diaz@yahoo.ph",
            "phone": "+63 928 111 2233",
            "location_contains": "Pasig",
            "degree_contains": "Civil Engineering",
            "school_contains": "University of the Philippines",
            "expected_titles": ["Plant Facility Engineer", "Site Engineer"],
            "expected_companies": ["Mariwasa", "DMCI"],
            "expected_skills": ["AutoCAD", "Project Management", "Structural Analysis", "Occupational Safety (COSH)", "Lean Construction"]
        }
    },
    {
        "id": "07_filipino_biodata",
        "file": "backend/tests/fixtures/fixture_07_filipino_biodata.pdf",
        "ext": ".pdf",
        "ground_truth": {
            "name": "Mark Anthony Reyes",
            "email": "mark.reyes@biodata.ph",
            "phone": "+63 915 222 3344",
            "location_contains": "Pasig",
            "degree_contains": "Electrical Engineering",
            "school_contains": "Technological University of the Philippines",
            "expected_titles": ["Electrical Technician", "Apprentice Electrician"],
            "expected_companies": ["Mariwasa Siam Ceramics", "Manila Electric Company"],
            "expected_skills": ["Electrical Wiring & Installation", "Programmable Logic Controllers (PLC)", "Variable Frequency Drives (VFD)", "Preventive Maintenance", "Occupational Safety (BOSH)"]
        }
    },
    {
        "id": "08_resume_with_photo",
        "file": "backend/tests/fixtures/fixture_08_resume_with_photo.pdf",
        "ext": ".pdf",
        "ground_truth": {
            "name": "Patricia Joy Mendoza",
            "email": "patricia.mendoza@email.ph",
            "phone": "+63 922 888 9900",
            "location_contains": "Taguig",
            "degree_contains": "Information Technology",
            "school_contains": "Far Eastern University",
            "expected_titles": ["QA Test Lead", "QA Analyst"],
            "expected_companies": ["Accenture", "IBM"],
            "expected_skills": ["Quality Assurance", "Test Automation", "Selenium", "Python", "JIRA", "Agile Methodologies"]
        }
    },
    {
        "id": "09_comma_separated_skills",
        "file": "backend/tests/fixtures/fixture_09_comma_separated_skills.txt",
        "ext": ".txt",
        "ground_truth": {
            "name": "Ferdinand Santos",
            "email": "ferdinand.santos@email.ph",
            "phone": "+63 927 555 4321",
            "location_contains": "Cebu",
            "degree_contains": "Computer Engineering",
            "school_contains": "San Carlos",
            "expected_titles": ["Senior Automation Engineer", "Control Systems Engineer"],
            "expected_companies": ["Lexmark International Philippines", "Cebu Mitsumi"],
            "expected_skills": ["PLC Programming", "SCADA", "Python", "C++", "Industrial Robotics", "Lean Manufacturing", "Six Sigma"]
        }
    }
]

def score_fixture(extracted: dict, gt: dict) -> dict:
    scores = {}

    # 1. Name match (case-insensitive substring or match)
    extracted_name = (extracted.get("name") or extracted.get("candidate_name") or "").strip().lower()
    gt_name = gt.get("name", "").strip().lower()
    scores["name"] = 1.0 if (gt_name in extracted_name or extracted_name in gt_name) else 0.0

    # 2. Email match
    extracted_email = (extracted.get("email") or extracted.get("candidate_email") or "").strip().lower()
    gt_email = gt.get("email", "").strip().lower()
    scores["email"] = 1.0 if gt_email == extracted_email else 0.0

    # 3. Phone match
    extracted_phone = (extracted.get("phone") or extracted.get("candidate_phone") or extracted.get("normalized_phone") or "").replace(" ", "").replace("-", "")
    gt_phone = gt.get("phone", "").replace(" ", "").replace("-", "")
    gt_norm = gt.get("normalized_phone", "").replace(" ", "").replace("-", "")
    scores["phone"] = 1.0 if (gt_phone in extracted_phone or (gt_norm and gt_norm in extracted_phone) or extracted_phone in gt_phone) else 0.0

    # 4. Location match
    extracted_loc = (extracted.get("location") or "").lower()
    gt_loc = gt.get("location_contains", "").lower()
    scores["location"] = 1.0 if gt_loc in extracted_loc else 0.0

    # 5. Education / Degree match
    all_edu_text = " ".join([
        str(extracted.get("degree") or ""),
        str(extracted.get("candidate_degree") or ""),
        str(extracted.get("college") or ""),
        str(extracted.get("education") or "")
    ]).lower()
    for e in extracted.get("education_entries", []):
        all_edu_text += " " + json.dumps(e).lower()

    gt_deg = gt.get("degree_contains", "").lower()
    gt_school = gt.get("school_contains", "").lower()
    deg_ok = 1.0 if gt_deg in all_edu_text else 0.0
    school_ok = 1.0 if gt_school in all_edu_text else 0.0
    scores["education"] = (deg_ok + school_ok) / 2.0

    # 6. Experience match
    exps = extracted.get("work_experiences", [])
    all_exp_text = " ".join([json.dumps(x) for x in exps]).lower() + " " + (extracted.get("experience") or "").lower()
    expected_titles = gt.get("expected_titles", [])
    expected_companies = gt.get("expected_companies", [])
    
    t_found = sum(1 for t in expected_titles if t.lower() in all_exp_text)
    c_found = sum(1 for c in expected_companies if c.lower() in all_exp_text)
    total_exp_checks = len(expected_titles) + len(expected_companies)
    scores["experience"] = (t_found + c_found) / total_exp_checks if total_exp_checks > 0 else 1.0

    # 7. Skills match
    extracted_skills = [s.lower() for s in (extracted.get("skills_list") or extracted.get("skills") or []) if isinstance(s, str)]
    all_skills_str = " ".join(extracted_skills).lower()
    expected_skills = gt.get("expected_skills", [])
    s_found = sum(1 for s in expected_skills if s.lower() in all_skills_str or any(s.lower() in es or es in s.lower() for es in extracted_skills))
    scores["skills"] = s_found / len(expected_skills) if expected_skills else 1.0

    # Overall average
    weights = {"name": 1, "email": 1, "phone": 1, "location": 0.5, "education": 1.5, "experience": 2.0, "skills": 2.0}
    weighted_sum = sum(scores[k] * weights[k] for k in weights)
    total_weight = sum(weights.values())
    scores["overall"] = weighted_sum / total_weight

    return scores

def main():
    print("=" * 80)
    print("RESUME INFORMATION EXTRACTION ACCURACY BENCHMARK")
    print("=" * 80)

    results = []
    field_totals = {"name": 0.0, "email": 0.0, "phone": 0.0, "location": 0.0, "education": 0.0, "experience": 0.0, "skills": 0.0, "overall": 0.0}

    for bench in BENCHMARKS:
        fid = bench["id"]
        filepath = bench["file"]
        ext = bench["ext"]
        gt = bench["ground_truth"]

        if not os.path.exists(filepath):
            print(f"Skipping {fid}: file not found {filepath}")
            continue

        extracted = process_resume(filepath, ext)
        score = score_fixture(extracted, gt)
        results.append((fid, score))

        for k in field_totals:
            field_totals[k] += score[k]

    n = len(results)
    print(f"\nTested {n} fixtures across realistic layout topologies:\n")
    print(f"{'Fixture ID':<26} | {'Name':<6} | {'Email':<6} | {'Phone':<6} | {'Loc':<6} | {'Edu':<6} | {'Exp':<6} | {'Skills':<6} | {'Overall':<7}")
    print("-" * 88)

    for fid, s in results:
        print(f"{fid:<26} | {s['name']*100:5.1f}% | {s['email']*100:5.1f}% | {s['phone']*100:5.1f}% | {s['location']*100:5.1f}% | {s['education']*100:5.1f}% | {s['experience']*100:5.1f}% | {s['skills']*100:5.1f}% | {s['overall']*100:6.1f}%")

    print("-" * 88)
    print(f"{'AVERAGE ACCURACY':<26} | {field_totals['name']/n*100:5.1f}% | {field_totals['email']/n*100:5.1f}% | {field_totals['phone']/n*100:5.1f}% | {field_totals['location']/n*100:5.1f}% | {field_totals['education']/n*100:5.1f}% | {field_totals['experience']/n*100:5.1f}% | {field_totals['skills']/n*100:5.1f}% | {field_totals['overall']/n*100:6.1f}%")
    print("=" * 88)

if __name__ == "__main__":
    main()
