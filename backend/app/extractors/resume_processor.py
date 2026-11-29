import logging
import os
from .file.file_extractor import extract_file_content
from .content.content_extractor import extract_content, format_resume_display
from .readability_checker import evaluate_resume_readability, inspect_file_readability_signals
from .resume_validator import fast_precheck_non_resume, validate_resume_document

logger = logging.getLogger(__name__)


def _apply_gemini_verification_and_enrichment(
    raw_text: str,
    extracted_data: dict,
    validation: dict,
    file_signals: dict,
    file_path: str,
) -> dict:
    """
    Quota-efficient Gemini verification + semantic extraction enhancement.
    - Obvious non-resumes (hard vetoes) are skipped locally with 0 API calls.
    - Repeat uploads / Step 1 -> Step 4 HR imports hit SHA-256 cache with 0 API calls.
    - Uses 1 single combined Flash-Lite call (thinking_budget=0) to verify is_resume AND
      enrich ai_summary, inferred_skills, career_domain, seniority_level, and missing fields.
    - Gracefully preserves local deterministic results whenever Gemini is disabled, budgeted out,
      or temporarily unavailable.
    """
    try:
        from app.services.gemini_service import (
            gemini_classify_wrong_document,
            gemini_verify_and_enhance_resume,
            should_invoke_gemini_for_resume,
        )
        from .resume_validator import _build_rejection_message
    except Exception:
        return validation

    should_call, decision_reason = should_invoke_gemini_for_resume(validation, extracted_data)
    validation["verified_by"] = "local_deterministic"
    validation["gemini_decision"] = decision_reason

    # Map Gemini document_type onto canonical local rejection labels
    type_map = {
        "thesis_manuscript": ("academic_paper", "detected_thesis_manuscript"),
        "academic_paper": ("academic_paper", "detected_academic_paper"),
        "manual_or_guide": ("manual_or_guide", "detected_manual_or_guide"),
        "financial_document": ("financial_document", "detected_financial_document"),
        "certificate_or_official_record": ("certificate_or_official_record", "detected_certificate_or_official_record"),
        "legal_or_correspondence": ("legal_or_correspondence", "detected_legal_or_correspondence"),
        "cover_letter": ("cover_letter", "detected_cover_letter"),
        "presentation_or_slides": ("presentation_or_slides", "detected_presentation_or_slides"),
        "school_or_course_document": ("school_or_course_document", "detected_school_or_course_document"),
        "job_posting": ("job_posting", "detected_job_posting"),
        "misc_non_resume": ("misc_non_resume", "detected_misc_non_resume"),
    }

    if not should_call:
        # For generic catch-all rejections (not obvious theses/manuals/invoices), use the ultra-compact
        # Redis-cached wrong-document classifier so the user sees an accurate AI-predicted document type.
        if not validation.get("is_resume") and validation.get("reason_code") in (
            "detected_misc_non_resume",
            "insufficient_resume_evidence",
            "non_resume_signals_misc_non_resume",
            "non_resume_signals_non_resume_document",
        ):
            wrong_doc_res = gemini_classify_wrong_document(
                raw_text=raw_text,
                local_validation=validation,
                page_count=file_signals.get("page_count"),
                filename=os.path.basename(file_path),
            )
            if wrong_doc_res and not wrong_doc_res.get("is_resume"):
                g_doc_type = str(wrong_doc_res.get("document_type") or "misc_non_resume")
                g_pred_label = str(wrong_doc_res.get("predicted_label") or "").strip()
                g_reason = str(wrong_doc_res.get("reason") or "").strip()
                mapped_type, mapped_reason = type_map.get(g_doc_type, ("misc_non_resume", "detected_misc_non_resume"))
                validation["verified_by"] = "gemini"
                validation["gemini_decision"] = "wrong_doc_classified"
                validation["gemini_cached"] = bool(wrong_doc_res.get("cached"))
                validation["gemini_model"] = wrong_doc_res.get("gemini_model")
                validation["detected_document_type"] = mapped_type
                validation["reason_code"] = mapped_reason
                if g_pred_label:
                    validation["predicted_document_label"] = g_pred_label
                validation["gemini_reason"] = g_reason
                validation["message"] = _build_rejection_message(
                    mapped_type,
                    mapped_reason,
                    ai_reason=g_reason,
                    verified_by="AI",
                    predicted_label=g_pred_label or None,
                )
        return validation

    gemini_res = gemini_verify_and_enhance_resume(
        raw_text=raw_text,
        local_validation=validation,
        extracted_data=extracted_data,
        page_count=file_signals.get("page_count"),
        filename=os.path.basename(file_path),
    )
    if not gemini_res:
        validation["gemini_decision"] = "fallback_local_unavailable"
        return validation

    g_is_resume = bool(gemini_res.get("is_resume"))
    g_conf = float(gemini_res.get("confidence") or 0.0)
    g_doc_type = str(gemini_res.get("document_type") or "misc_non_resume")
    g_pred_label = str(gemini_res.get("predicted_label") or "").strip()
    g_reason = str(gemini_res.get("reason") or "").strip()

    local_conf = float(validation.get("confidence") or 0.0)
    local_neg = float(validation.get("negative_score") or 0.0)
    local_core_headings = (validation.get("metrics") or {}).get("core_headings") or []
    reject_conf_threshold = 0.60 if (local_conf < 0.78 or local_neg >= 2.0 or len(local_core_headings) < 2) else 0.70

    # Case 1: Gemini rejects a disguised/tricky non-resume that slipped past local heuristics
    if not g_is_resume and g_conf >= reject_conf_threshold:
        mapped_type, mapped_reason = type_map.get(g_doc_type, ("misc_non_resume", "gemini_rejected_non_resume"))
        validation["is_resume"] = False
        validation["verified_by"] = "gemini"
        validation["gemini_cached"] = bool(gemini_res.get("cached"))
        validation["gemini_model"] = gemini_res.get("gemini_model")
        validation["detected_document_type"] = mapped_type
        validation["reason_code"] = mapped_reason
        validation["confidence"] = round(max(local_conf, g_conf), 2)
        if g_pred_label:
            validation["predicted_document_label"] = g_pred_label
        base_msg = _build_rejection_message(
            mapped_type,
            mapped_reason,
            ai_reason=g_reason,
            verified_by="AI",
            predicted_label=g_pred_label or None,
        )
        validation["message"] = base_msg
        validation["gemini_reason"] = g_reason
        neg_sigs = list(validation.get("negative_signals") or [])
        neg_sigs.append(f"gemini_rejected:{g_doc_type}(conf={g_conf:.2f})")
        validation["negative_signals"] = neg_sigs
        return validation

    # Case 2: Local rejected softly or with conflicting resume signals & Gemini strongly confirms valid resume
    local_is_resume = bool(validation.get("is_resume"))
    local_reason_code = str(validation.get("reason_code") or "")
    can_gemini_rescue = (
        not local_is_resume
        and g_is_resume
        and g_conf >= 0.85
        and local_reason_code not in (
            "password_protected",
            "unreadable_or_empty",
            "blank_form",
            "document_too_long",
            "detected_thesis_manuscript",
        )
        and (
            float(validation.get("negative_score") or 0.0) < 4.5
            or float(validation.get("score") or 0.0) > 0.0
            or (
                float(validation.get("positive_score") or 0.0) >= 10.0
                and len(local_core_headings) >= 2
            )
        )
    )
    if can_gemini_rescue:
        validation["is_resume"] = True
        validation["verified_by"] = "gemini_rescue"
        validation["gemini_cached"] = bool(gemini_res.get("cached"))
        validation["gemini_model"] = gemini_res.get("gemini_model")
        validation["detected_document_type"] = g_doc_type if g_doc_type in ("resume", "cv", "biodata") else "resume"
        validation["reason_code"] = "gemini_verified_resume"
        validation["confidence"] = round(g_conf, 2)
        validation["gemini_reason"] = g_reason
        validation["message"] = "Valid resume document verified."
        pos_sigs = list(validation.get("positive_signals") or [])
        pos_sigs.append(f"gemini_verified:{g_doc_type}(conf={g_conf:.2f})")
        validation["positive_signals"] = pos_sigs

    # Case 3: Document is a confirmed resume -> apply Gemini accuracy corrections & semantic enrichments
    if validation.get("is_resume"):
        if validation.get("verified_by") == "local_deterministic":
            validation["verified_by"] = "local+gemini"
        validation["gemini_cached"] = bool(gemini_res.get("cached"))
        validation["gemini_model"] = gemini_res.get("gemini_model")
        if g_reason:
            validation["gemini_reason"] = g_reason

        extracted_data["ai_extraction_enhanced"] = True
        extracted_data["ai_gemini_model"] = gemini_res.get("gemini_model")
        extracted_data["ai_extraction_cached"] = bool(gemini_res.get("cached"))

        corrections_applied: list[str] = []

        try:
            from .content.email_extractor import _clean_email, is_valid_email
            from .content.phone_extractor import _clean_phone, is_valid_phone
            from .content.name_extractor import is_valid_name
            from app.services.requirement_rules import is_no_value
        except Exception:
            _clean_email = lambda x: x.strip()
            is_valid_email = lambda x: "@" in x and "." in x
            _clean_phone = lambda x: x.strip()
            is_valid_phone = lambda x: len(x) >= 7
            is_valid_name = lambda x: bool(x and len(x.split()) >= 2)
            is_no_value = lambda x: not str(x or "").strip()

        if gemini_res.get("career_domain"):
            extracted_data["career_domain"] = gemini_res["career_domain"]
        if gemini_res.get("seniority_level"):
            extracted_data["seniority_level"] = gemini_res["seniority_level"]

        if gemini_res.get("ai_summary"):
            extracted_data["ai_summary"] = gemini_res["ai_summary"]
            if not (extracted_data.get("summary") or "").strip():
                extracted_data["summary"] = gemini_res["ai_summary"]

        # 3a. Prune obvious false-positive skills flagged by Gemini, then merge missed + inferred skills
        existing_list = list(extracted_data.get("skills_list") or [])
        false_positives = {
            str(fp).strip().lower()
            for fp in (gemini_res.get("false_positive_skills") or [])
            if str(fp).strip()
        }
        skills_changed = False
        if false_positives and existing_list:
            filtered = [s for s in existing_list if str(s).strip().lower() not in false_positives]
            if len(filtered) < len(existing_list):
                existing_list = filtered
                skills_changed = True
                corrections_applied.append("pruned_false_positive_skills")

        extracted_skills = list(gemini_res.get("extracted_skills") or [])
        inferred_skills = list(gemini_res.get("inferred_skills") or [])
        extracted_data["ai_extracted_skills"] = extracted_skills
        extracted_data["ai_inferred_skills"] = inferred_skills

        combined_new_skills = extracted_skills + inferred_skills
        if combined_new_skills:
            seen_lower = {str(s).strip().lower() for s in existing_list if str(s).strip()}
            added_skills = []
            for sk in combined_new_skills:
                clean_sk = str(sk).strip()
                if clean_sk and not is_no_value(clean_sk) and clean_sk.lower() not in seen_lower and clean_sk.lower() not in false_positives:
                    seen_lower.add(clean_sk.lower())
                    existing_list.append(clean_sk)
                    added_skills.append(clean_sk)
            if added_skills:
                skills_changed = True
                if extracted_skills:
                    corrections_applied.append("extracted_skills")
                if inferred_skills:
                    corrections_applied.append("inferred_skills")

        if skills_changed:
            extracted_data["skills_list"] = existing_list
            extracted_data["skills_array"] = existing_list
            if isinstance(extracted_data.get("skills"), list):
                extracted_data["skills"] = existing_list
            else:
                extracted_data["skills"] = " | ".join(existing_list)

        # 3b. Merge missed certifications & licenses
        gemini_certs = list(gemini_res.get("extracted_certifications") or [])
        if gemini_certs:
            existing_certs = list(extracted_data.get("certifications_list") or [])
            seen_certs = {str(c).strip().lower() for c in existing_certs if str(c).strip()}
            added_certs = []
            for cert in gemini_certs:
                clean_cert = str(cert).strip()
                if clean_cert and not is_no_value(clean_cert) and clean_cert.lower() not in seen_certs:
                    seen_certs.add(clean_cert.lower())
                    existing_certs.append(clean_cert)
                    added_certs.append(clean_cert)
            if added_certs:
                extracted_data["certifications_list"] = existing_certs
                cert_str = " | ".join(existing_certs)
                extracted_data["certifications"] = cert_str
                extracted_data["candidate_certifications"] = cert_str
                corrections_applied.append("certifications")

        # 3c. Audit & correct personal/contact fields (fill missing OR replace invalid/garbled local values)
        corr_name = (gemini_res.get("corrected_fullname") or "").strip()
        if corr_name and not is_no_value(corr_name) and is_valid_name(corr_name):
            local_name = (extracted_data.get("fullname") or "").strip()
            if not local_name or not is_valid_name(local_name) or local_name.lower() != corr_name.lower():
                extracted_data["fullname"] = corr_name
                extracted_data["name"] = corr_name
                extracted_data["candidate_name"] = corr_name
                corrections_applied.append("fullname")

        corr_email = _clean_email(gemini_res.get("corrected_email") or "")
        if corr_email and is_valid_email(corr_email):
            local_email = (extracted_data.get("email") or "").strip()
            if not local_email or not is_valid_email(local_email):
                extracted_data["email"] = corr_email
                extracted_data["candidate_email"] = corr_email
                emails_list = list(extracted_data.get("emails") or [])
                if corr_email not in emails_list:
                    emails_list.insert(0, corr_email)
                extracted_data["emails"] = emails_list
                extracted_data["all_emails"] = emails_list
                corrections_applied.append("email")

        corr_phone = _clean_phone(gemini_res.get("corrected_phone") or "")
        if corr_phone and is_valid_phone(corr_phone):
            local_phone = (extracted_data.get("phone") or "").strip()
            if not local_phone or not is_valid_phone(local_phone):
                extracted_data["phone"] = corr_phone
                extracted_data["candidate_phone"] = corr_phone
                phones_list = list(extracted_data.get("phones") or [])
                if corr_phone not in phones_list:
                    phones_list.insert(0, corr_phone)
                extracted_data["phones"] = phones_list
                extracted_data["all_phones"] = phones_list
                corrections_applied.append("phone")

        corr_location = (gemini_res.get("corrected_location") or "").strip()
        if corr_location and not is_no_value(corr_location):
            local_loc = (extracted_data.get("location") or "").strip()
            if not local_loc or local_loc.lower() == "philippines":
                extracted_data["location"] = corr_location
                corrections_applied.append("location")

        # 3d. Audit & correct job title, company, years_experience, and structured work_experiences
        corr_title = (gemini_res.get("corrected_job_title") or "").strip()
        if corr_title and not is_no_value(corr_title):
            local_title = (extracted_data.get("job_title") or "").strip()
            if not local_title or local_title.lower() != corr_title.lower():
                extracted_data["job_title"] = corr_title
                extracted_data["candidate_job_title"] = corr_title
                corrections_applied.append("job_title")

        corr_company = (gemini_res.get("corrected_company") or "").strip()
        if corr_company and not is_no_value(corr_company):
            local_company = (extracted_data.get("company") or "").strip()
            if not local_company or local_company.lower() != corr_company.lower():
                extracted_data["company"] = corr_company
                extracted_data["candidate_company"] = corr_company
                corrections_applied.append("company")

        corr_years = gemini_res.get("corrected_years_experience")
        if isinstance(corr_years, int) and 0 <= corr_years <= 50:
            local_years = int(extracted_data.get("years_experience") or 0)
            if local_years != corr_years:
                extracted_data["years_experience"] = corr_years
                extracted_data["years_experience_float"] = float(corr_years)
                if not extracted_data.get("total_experience_months") and corr_years > 0:
                    extracted_data["total_experience_months"] = corr_years * 12
                corrections_applied.append("years_experience")

        gemini_work = gemini_res.get("work_experiences") or []
        local_work = extracted_data.get("work_experiences") or []
        if gemini_work and (not local_work or all(not (w.get("job_title") or w.get("role")) for w in local_work)):
            extracted_data["work_experiences"] = gemini_work
            if not (extracted_data.get("experience") or "").strip():
                exp_parts = []
                for w in gemini_work:
                    seg = f"{w.get('job_title', '')} at {w.get('company_name', '')}".strip(" at")
                    dates = f"{w.get('start_date', '')} - {w.get('end_date', '')}".strip(" -")
                    if dates:
                        seg = f"{seg} ({dates})"
                    if seg:
                        exp_parts.append(seg)
                if exp_parts:
                    extracted_data["experience"] = " | ".join(exp_parts)
            if not (extracted_data.get("job_title") or "").strip() and gemini_work[0].get("job_title"):
                extracted_data["job_title"] = gemini_work[0]["job_title"]
                extracted_data["candidate_job_title"] = gemini_work[0]["job_title"]
            if not (extracted_data.get("company") or "").strip() and gemini_work[0].get("company_name"):
                extracted_data["company"] = gemini_work[0]["company_name"]
                extracted_data["candidate_company"] = gemini_work[0]["company_name"]
            corrections_applied.append("work_experiences")

        # 3e. Audit & correct degree, institution, highest attainment, and structured education_entries
        corr_deg = (gemini_res.get("corrected_degree") or "").strip()
        if corr_deg and not is_no_value(corr_deg):
            local_deg = (extracted_data.get("degree") or "").strip()
            if not local_deg or local_deg.lower() != corr_deg.lower():
                extracted_data["degree"] = corr_deg
                extracted_data["candidate_degree"] = corr_deg
                corrections_applied.append("degree")

        corr_inst = (gemini_res.get("corrected_institution") or "").strip()
        if corr_inst and not is_no_value(corr_inst):
            local_inst = (extracted_data.get("institution") or extracted_data.get("college") or "").strip()
            if not local_inst or local_inst.lower() != corr_inst.lower():
                extracted_data["institution"] = corr_inst
                extracted_data["college"] = corr_inst
                corrections_applied.append("institution")

        corr_att = (gemini_res.get("corrected_highest_attainment") or "").strip()
        if corr_att:
            attainment_to_highest = {
                "Doctorate": "DOCTORATE",
                "Master's Degree": "MASTER",
                "Bachelor's Degree": "BACHELOR",
                "Associate Degree": "ASSOCIATE",
                "Vocational / Technical": "DIPLOMA/VOCATIONAL",
                "Senior High School": "SENIOR HIGH SCHOOL",
                "High School": "HIGH SCHOOL",
                "Elementary": "ELEMENTARY",
            }
            local_att = (extracted_data.get("highest_educational_attainment") or "").strip()
            if not local_att or local_att.lower() == "unknown" or local_att.lower() != corr_att.lower():
                extracted_data["highest_educational_attainment"] = corr_att
                mapped_hd = attainment_to_highest.get(corr_att)
                if mapped_hd:
                    extracted_data["highest_degree"] = mapped_hd
                corrections_applied.append("highest_educational_attainment")

        gemini_edu = gemini_res.get("education_entries") or []
        local_edu = extracted_data.get("education_entries") or []
        if gemini_edu and not local_edu:
            extracted_data["education_entries"] = gemini_edu
            if not (extracted_data.get("education") or "").strip():
                edu_parts = []
                for e in gemini_edu:
                    seg = " - ".join(p for p in (e.get("degree_or_course"), e.get("institution_name"), e.get("year")) if p)
                    if seg:
                        edu_parts.append(seg)
                if edu_parts:
                    extracted_data["education"] = " | ".join(edu_parts)
            if not (extracted_data.get("degree") or "").strip() and gemini_edu[0].get("degree_or_course"):
                extracted_data["degree"] = gemini_edu[0]["degree_or_course"]
                extracted_data["candidate_degree"] = gemini_edu[0]["degree_or_course"]
            if not (extracted_data.get("institution") or "").strip() and gemini_edu[0].get("institution_name"):
                extracted_data["institution"] = gemini_edu[0]["institution_name"]
                extracted_data["college"] = gemini_edu[0]["institution_name"]
            corrections_applied.append("education_entries")

        if not (extracted_data.get("education") or "").strip() and (extracted_data.get("degree") or extracted_data.get("institution")):
            extracted_data["education"] = " - ".join(
                p for p in (extracted_data.get("degree"), extracted_data.get("institution")) if p
            )

        extracted_data["ai_corrections_applied"] = corrections_applied

        # 3f. Re-synchronize completeness flags & formatted display when Gemini corrected/filled fields
        if corrections_applied:
            _refresh_completeness_and_display(extracted_data)

    return validation


def _refresh_completeness_and_display(extracted_data: dict) -> None:
    """
    Non-destructively re-compute completeness flags/score and regenerate `formatted_display`
    after Gemini audits, corrects, or gap-fills extracted resume fields.
    """
    has_name = bool((extracted_data.get("fullname") or "").strip())
    has_email = bool((extracted_data.get("email") or "").strip())
    has_phone = bool((extracted_data.get("phone") or "").strip())
    has_personal = has_name and (has_email or has_phone)

    has_work = bool(
        (extracted_data.get("work_experiences") or [])
        or (extracted_data.get("experience_details") or [])
        or ((extracted_data.get("job_title") or "").strip() and (extracted_data.get("company") or "").strip())
    )
    has_edu = bool(
        (extracted_data.get("education_entries") or [])
        or (extracted_data.get("education_details") or [])
        or (extracted_data.get("degree") or "").strip()
        or (extracted_data.get("institution") or "").strip()
        or (extracted_data.get("education") or "").strip()
    )
    has_skills = bool(
        (extracted_data.get("skills_list") or [])
        or (isinstance(extracted_data.get("skills"), str) and extracted_data["skills"].strip())
    )

    missing_sections: list[str] = []
    missing_fields: list[str] = []
    if not has_personal:
        missing_sections.append("Contact Information" if has_name else "Personal Information")
        if not has_name:
            missing_fields.append("fullname")
        if not has_email:
            missing_fields.append("email")
        if not has_phone:
            missing_fields.append("phone")
    if not has_work:
        missing_sections.append("Work Experience")
        missing_fields.extend(["work_experiences", "job_title", "company", "experience"])
    if not has_edu:
        missing_sections.append("Education")
        missing_fields.extend(["education_entries", "degree", "institution", "education"])
    if not has_skills:
        missing_sections.append("Skills")
        missing_fields.extend(["skills_list", "skills"])

    core_flags = {
        "personal_info": has_personal,
        "work_experience": has_work,
        "education": has_edu,
        "skills": has_skills,
    }
    present_core = sum(1 for v in core_flags.values() if v)
    completeness_score = round((present_core / 4.0) * 100.0, 1)
    is_incomplete = len(missing_sections) > 0

    extracted_data["completeness_flags"] = core_flags
    extracted_data["missing_sections"] = missing_sections
    extracted_data["missing_fields"] = list(dict.fromkeys(missing_fields))
    extracted_data["completeness_score"] = completeness_score
    extracted_data["is_incomplete"] = is_incomplete
    extracted_data["is_complete"] = not is_incomplete
    extracted_data["completeness_status"] = "Incomplete" if is_incomplete else "Complete"

    try:
        extracted_data["formatted_display"] = format_resume_display(extracted_data)
    except Exception:
        pass


def process_resume(file_path: str, file_extension: str) -> dict:
    """
    Main entry point for resume processing.

    Pipeline:
    1. Reject disguised executable binaries immediately.
    2. Inspect file readability signals (encryption, page count, text layer, layout).
    3. Extract raw text from file (PDF/DOCX/TXT).
    4. Run Philippine rule-based NLP extractors for comprehensive structured data.
    5. Run strict resume-vs-non-resume document gatekeeper (`validate_resume_document`).
    6. Attach non-blocking applicant readability check (never stored as a penalty).
    7. Extract profile image if available (PDF/DOCX) ONLY for validated resumes.

    NOTE: Resume extraction is entirely deterministic rule- and NLP-based (zero external LLM dependencies).
    """
    logger.info(f"Processing resume file at: {file_path}")

    # Security gate: reject disguised executables before any extraction
    try:
        from app.utils.file_validator import is_executable_binary
        with open(file_path, "rb") as _f:
            _hdr = _f.read(64)
        is_exe, _ = is_executable_binary(_hdr)
        if is_exe:
            logger.warning(f"Executable binary rejected in process_resume: {file_path}")
            return {}
    except Exception:
        pass

    file_signals = inspect_file_readability_signals(file_path, file_extension)

    if file_signals.get("password_protected"):
        logger.warning(f"Resume file appears password-protected: {file_path}")
        readability = evaluate_resume_readability(
            file_path=file_path,
            file_extension=file_extension,
            raw_text="",
            extracted_data={},
            file_signals=file_signals,
        )
        validation = validate_resume_document(
            raw_text="",
            extracted_data={},
            file_signals=file_signals,
            page_count=file_signals.get("page_count"),
            filename=os.path.basename(file_path),
        )
        return {
            "fullname": "",
            "name": "",
            "candidate_name": "",
            "email": "",
            "candidate_email": "",
            "phone": "",
            "candidate_phone": "",
            "location": "",
            "skills": [],
            "skills_list": [],
            "skills_array": [],
            "work_experiences": [],
            "education_entries": [],
            "certifications": "",
            "certifications_list": [],
            "raw_text": "",
            "is_incomplete": True,
            "is_complete": False,
            "completeness_status": "Incomplete",
            "readability_check": readability,
            "is_valid_resume": validation["is_resume"],
            "resume_validation": validation,
        }

    # ── Ultra-fast pre-extraction gate (runs BEFORE expensive dual-engine PDF/OCR extraction) ──
    # Immediately rejects huge thesis manuscripts, manuals, books, or unmistakable cover-page non-resumes
    # in milliseconds so they never get scanned by pdfminer.six, 250-DPI OCR, or spaCy NER.
    pre_sample_text = (file_signals.get("fast_sample_text") or "").strip()
    pre_page_count = file_signals.get("page_count")
    if pre_sample_text or (isinstance(pre_page_count, int) and pre_page_count >= 15):
        early_rejection = fast_precheck_non_resume(
            raw_text=pre_sample_text,
            file_signals=file_signals,
            page_count=pre_page_count,
            filename=os.path.basename(file_path),
            is_partial_sample=True,
        )
        if early_rejection is not None:
            early_rejection["verified_by"] = "local_fast_prefilter"
            early_rejection["gemini_decision"] = "skipped_local_fast_prefilter"
            if early_rejection.get("reason_code") == "detected_misc_non_resume" and len(pre_sample_text) >= 40:
                try:
                    from app.services.gemini_service import gemini_classify_wrong_document
                    from .resume_validator import _build_rejection_message
                    wrong_doc_res = gemini_classify_wrong_document(
                        raw_text=pre_sample_text,
                        local_validation=early_rejection,
                        page_count=pre_page_count,
                        filename=os.path.basename(file_path),
                    )
                    if wrong_doc_res and not wrong_doc_res.get("is_resume"):
                        g_pred_label = str(wrong_doc_res.get("predicted_label") or "").strip()
                        g_reason = str(wrong_doc_res.get("reason") or "").strip()
                        g_doc_type = str(wrong_doc_res.get("document_type") or "misc_non_resume")
                        early_rejection["verified_by"] = "gemini"
                        early_rejection["gemini_decision"] = "wrong_doc_classified"
                        early_rejection["gemini_cached"] = bool(wrong_doc_res.get("cached"))
                        early_rejection["gemini_model"] = wrong_doc_res.get("gemini_model")
                        early_rejection["detected_document_type"] = g_doc_type
                        if g_pred_label:
                            early_rejection["predicted_document_label"] = g_pred_label
                        early_rejection["gemini_reason"] = g_reason
                        early_rejection["message"] = _build_rejection_message(
                            g_doc_type,
                            f"detected_{g_doc_type}",
                            ai_reason=g_reason,
                            verified_by="AI",
                            predicted_label=g_pred_label or None,
                        )
                except Exception:
                    pass
            if early_rejection.get("verified_by") == "local_fast_prefilter":
                try:
                    from app.services.gemini_service import record_local_prefilter_skip
                    record_local_prefilter_skip()
                except Exception:
                    pass
            logger.warning(
                f"Pre-extraction fast-rejected non-resume document ({early_rejection['detected_document_type']}, "
                f"reason={early_rejection['reason_code']}, pages={pre_page_count}, score={early_rejection['score']}): {file_path}"
            )
            readability = evaluate_resume_readability(
                file_path=file_path,
                file_extension=file_extension,
                raw_text=pre_sample_text,
                extracted_data={},
                file_signals=file_signals,
            )
            return {
                "fullname": "",
                "name": "",
                "candidate_name": "",
                "email": "",
                "candidate_email": "",
                "phone": "",
                "candidate_phone": "",
                "location": "",
                "skills": [],
                "skills_list": [],
                "skills_array": [],
                "work_experiences": [],
                "education_entries": [],
                "certifications": "",
                "certifications_list": [],
                "raw_text": pre_sample_text,
                "is_incomplete": True,
                "is_complete": False,
                "completeness_status": "Incomplete",
                "readability_check": readability,
                "is_valid_resume": False,
                "resume_validation": early_rejection,
            }

    text = extract_file_content(file_path, file_extension)
    if not text or not text.strip():
        logger.warning(f"extract_file_content returned empty text for: {file_path}")
        readability = evaluate_resume_readability(
            file_path=file_path,
            file_extension=file_extension,
            raw_text="",
            extracted_data={},
            file_signals=file_signals,
        )
        validation = validate_resume_document(
            raw_text="",
            extracted_data={},
            file_signals=file_signals,
            page_count=file_signals.get("page_count"),
            filename=os.path.basename(file_path),
        )
        return {
            "fullname": "",
            "name": "",
            "candidate_name": "",
            "email": "",
            "candidate_email": "",
            "phone": "",
            "candidate_phone": "",
            "location": "",
            "skills": [],
            "skills_list": [],
            "skills_array": [],
            "work_experiences": [],
            "education_entries": [],
            "certifications": "",
            "certifications_list": [],
            "raw_text": "",
            "is_incomplete": True,
            "is_complete": False,
            "completeness_status": "Incomplete",
            "readability_check": readability,
            "is_valid_resume": validation["is_resume"],
            "resume_validation": validation,
        }

    logger.info(f"Successfully extracted {len(text)} characters of text from {file_path}")

    # ── Fast pre-screen: immediately reject unmistakable non-resumes (e.g. 20-page manuals, invoices, theses)
    #    before spending time on heavy spaCy NER / structured extraction.
    fast_rejection = fast_precheck_non_resume(
        raw_text=text,
        file_signals=file_signals,
        page_count=file_signals.get("page_count"),
        filename=os.path.basename(file_path),
    )
    if fast_rejection is not None:
        fast_rejection["verified_by"] = "local_fast_prefilter"
        fast_rejection["gemini_decision"] = "skipped_local_fast_prefilter"
        if fast_rejection.get("reason_code") == "detected_misc_non_resume":
            try:
                from app.services.gemini_service import gemini_classify_wrong_document
                from .resume_validator import _build_rejection_message
                wrong_doc_res = gemini_classify_wrong_document(
                    raw_text=text,
                    local_validation=fast_rejection,
                    page_count=file_signals.get("page_count"),
                    filename=os.path.basename(file_path),
                )
                if wrong_doc_res and not wrong_doc_res.get("is_resume"):
                    g_pred_label = str(wrong_doc_res.get("predicted_label") or "").strip()
                    g_reason = str(wrong_doc_res.get("reason") or "").strip()
                    g_doc_type = str(wrong_doc_res.get("document_type") or "misc_non_resume")
                    fast_rejection["verified_by"] = "gemini"
                    fast_rejection["gemini_decision"] = "wrong_doc_classified"
                    fast_rejection["gemini_cached"] = bool(wrong_doc_res.get("cached"))
                    fast_rejection["gemini_model"] = wrong_doc_res.get("gemini_model")
                    fast_rejection["detected_document_type"] = g_doc_type
                    if g_pred_label:
                        fast_rejection["predicted_document_label"] = g_pred_label
                    fast_rejection["gemini_reason"] = g_reason
                    fast_rejection["message"] = _build_rejection_message(
                        g_doc_type,
                        f"detected_{g_doc_type}",
                        ai_reason=g_reason,
                        verified_by="AI",
                        predicted_label=g_pred_label or None,
                    )
            except Exception:
                pass
        if fast_rejection.get("verified_by") == "local_fast_prefilter":
            try:
                from app.services.gemini_service import record_local_prefilter_skip
                record_local_prefilter_skip()
            except Exception:
                pass
        logger.warning(
            f"Fast-rejected non-resume document ({fast_rejection['detected_document_type']}, "
            f"reason={fast_rejection['reason_code']}, score={fast_rejection['score']}): {file_path}"
        )
        readability = evaluate_resume_readability(
            file_path=file_path,
            file_extension=file_extension,
            raw_text=text,
            extracted_data={},
            file_signals=file_signals,
        )
        return {
            "fullname": "",
            "name": "",
            "candidate_name": "",
            "email": "",
            "candidate_email": "",
            "phone": "",
            "candidate_phone": "",
            "location": "",
            "skills": [],
            "skills_list": [],
            "skills_array": [],
            "work_experiences": [],
            "education_entries": [],
            "certifications": "",
            "certifications_list": [],
            "raw_text": text,
            "is_incomplete": True,
            "is_complete": False,
            "completeness_status": "Incomplete",
            "readability_check": readability,
            "is_valid_resume": False,
            "resume_validation": fast_rejection,
        }

    # ── Step 2: Comprehensive rule-based NLP extraction ──────────────────────
    extracted_data = extract_content(text)

    # Attach raw text, multi-page metadata, and formatted display report
    detected_pages = file_signals.get("page_count")
    if not isinstance(detected_pages, int) or detected_pages < 1:
        detected_pages = 1
    extracted_data["page_count"] = detected_pages
    extracted_data["pages_parsed"] = detected_pages
    extracted_data["is_multi_page"] = detected_pages > 1
    extracted_data["raw_text"] = text
    extracted_data["formatted_display"] = format_resume_display(extracted_data)

    # Standardize cross-system aliases for database models and frontend views
    fullname = extracted_data.get("fullname", "")
    extracted_data["name"] = fullname
    extracted_data["candidate_name"] = fullname

    email = extracted_data.get("email", "")
    extracted_data["candidate_email"] = email

    phone = extracted_data.get("phone", "")
    extracted_data["candidate_phone"] = phone

    degree = extracted_data.get("degree", "")
    extracted_data["candidate_degree"] = degree

    certifications = extracted_data.get("certifications", "")
    extracted_data["candidate_certifications"] = certifications

    summary = extracted_data.get("summary", "")
    extracted_data["ai_summary"] = summary

    company = extracted_data.get("company", "")
    extracted_data["candidate_company"] = company

    job_title = extracted_data.get("job_title", "")
    extracted_data["candidate_job_title"] = job_title

    # Propagate completeness evaluation to top-level (TC-RES-013 / REQ006)
    is_incomplete = extracted_data.get("is_incomplete", False)
    extracted_data["is_incomplete"] = is_incomplete
    extracted_data["is_complete"] = extracted_data.get("is_complete", not is_incomplete)
    extracted_data["completeness_status"] = extracted_data.get("completeness_status", "Incomplete" if is_incomplete else "Complete")
    extracted_data["missing_sections"] = extracted_data.get("missing_sections", [])
    extracted_data["missing_fields"] = extracted_data.get("missing_fields", [])
    extracted_data["completeness_flags"] = extracted_data.get("completeness_flags", {})
    extracted_data["completeness_score"] = extracted_data.get("completeness_score", 100.0 if not is_incomplete else 0.0)
    extracted_data["is_vague"] = extracted_data.get("is_vague", False)
    extracted_data["needs_clarification"] = extracted_data.get("needs_clarification", False)
    extracted_data["clarification_reasons"] = extracted_data.get("clarification_reasons", [])
    extracted_data["clarification_questions"] = extracted_data.get("clarification_questions", [])
    extracted_data["followup_questions"] = extracted_data.get("followup_questions", extracted_data["clarification_questions"])

    # Ensure list representations for array consumers
    if "skills_list" in extracted_data and not isinstance(extracted_data.get("skills"), list):
        # Keep string for string consumers, but ensure array is accessible
        extracted_data["skills_array"] = extracted_data["skills_list"]

    # ── Step 2.5: Strict Resume-Only Document Gatekeeper (Local + Quota-Gated Gemini) ──
    validation = validate_resume_document(
        raw_text=text,
        extracted_data=extracted_data,
        file_signals=file_signals,
        page_count=file_signals.get("page_count"),
        filename=os.path.basename(file_path),
    )
    validation = _apply_gemini_verification_and_enrichment(
        raw_text=text,
        extracted_data=extracted_data,
        validation=validation,
        file_signals=file_signals,
        file_path=file_path,
    )
    extracted_data["is_valid_resume"] = validation["is_resume"]
    extracted_data["resume_validation"] = validation
    # Refresh local display aliases in case Gemini corrected/gap-filled fields
    fullname = extracted_data.get("fullname", "")
    email = extracted_data.get("email", "")
    phone = extracted_data.get("phone", "")
    is_incomplete = extracted_data.get("is_incomplete", False)

    if not validation["is_resume"]:
        logger.warning(
            f"Document rejected as non-resume ({validation['detected_document_type']}, "
            f"reason={validation['reason_code']}, verified_by={validation.get('verified_by', 'local')}, "
            f"score={validation['score']}, pos={validation['positive_score']}, neg={validation['negative_score']}): {file_path}"
        )

    # ── Step 3: Extract profile image ONLY for validated resumes ─────────────
    ext = file_extension.lower().strip('.')
    image_path = None
    if validation["is_resume"]:
        if ext == 'pdf':
            try:
                from .file.pdf_extractor import extract_image_from_pdf
                image_path = extract_image_from_pdf(file_path)
            except Exception as e:
                logger.warning(f"Error extracting image from PDF: {e}")
        elif ext in ('docx', 'doc'):
            try:
                from .file.docx_extractor import extract_image_from_docx
                image_path = extract_image_from_docx(file_path)
            except Exception as e:
                logger.warning(f"Error extracting image from DOCX: {e}")

    if image_path:
        if image_path.startswith("http://") or image_path.startswith("https://"):
            extracted_data['profile_image_url'] = image_path
        else:
            extracted_data['profile_image_url'] = f"/{image_path.lstrip('/')}"

    # Detailed diagnostics logging
    skills_count = len(extracted_data.get("skills_list", []))
    exp_count = len(extracted_data.get("work_experiences", []))
    edu_count = len(extracted_data.get("education_entries", []))
    certs_count = len(extracted_data.get("certifications_list", []))

    logger.info(
        f"Resume extraction complete for [{fullname or 'Unknown'}]: "
        f"Status={extracted_data.get('completeness_status')}, Incomplete={is_incomplete}, "
        f"MissingSections={extracted_data.get('missing_sections')}, "
        f"Email='{email}', Phone='{phone}', Location='{extracted_data.get('location', '')}', "
        f"Skills={skills_count}, WorkExperiences={exp_count} ({extracted_data.get('total_experience_months', 0)} mos), "
        f"EducationEntries={edu_count} ({extracted_data.get('highest_educational_attainment', 'Unknown')}), "
        f"Certifications={certs_count}"
    )

    # Attach non-blocking applicant readability check (ephemeral guidance only; never stored as a penalty)
    extracted_data["readability_check"] = evaluate_resume_readability(
        file_path=file_path,
        file_extension=file_extension,
        raw_text=text,
        extracted_data=extracted_data,
        file_signals=file_signals,
    )

    return extracted_data

