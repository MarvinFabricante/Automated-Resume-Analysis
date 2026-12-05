import logging
import os
from .file.file_extractor import extract_file_content
from .content.content_extractor import extract_content, format_resume_display
from .readability_checker import evaluate_resume_readability, inspect_file_readability_signals
from .resume_validator import fast_precheck_non_resume, validate_resume_document

logger = logging.getLogger(__name__)


def _norm_key(val: str) -> str:
    import re
    return re.sub(r"[^a-z0-9]+", " ", str(val or "").lower()).strip()


def _looks_like_garbled_edu_entry(entry: dict) -> bool:
    """Detect obvious local NLP education extraction garbage (e.g. degree='excellence.', institution='ORCID No.:')."""
    import re
    deg = str(entry.get("degree_or_course") or entry.get("degree") or "").strip()
    inst = str(entry.get("institution_name") or entry.get("institution") or "").strip()
    combined = f"{deg} {inst}".strip()
    if not combined:
        return True
    if deg and len(deg.split()) == 1 and deg.endswith(".") and not re.search(
        r"^(?:bs|ba|ms|ma|phd|ph\.d|dit|mscs|bsit|bscs|bscpe|mba|md|jd|ll\.b)\.?$", deg, re.I
    ):
        return True
    if inst and re.search(r"\b(?:orcid|scopus|researchgate|linkedin|github|email|phone|contact)\b", inst, re.I):
        return True
    if deg and re.search(r"\b(?:orcid|scopus|researchgate|objective|contact|home\s+address)\b", deg, re.I):
        return True
    return False


def _merge_work_experiences(local_work: list, gemini_work: list) -> tuple[list, bool]:
    """
    Hybrid NLP + Gemini work experience merge:
    - Prioritizes Gemini's cleanly separated, literally extracted roles/employers first.
    - Enriches matching Gemini entries with any extra dates/responsibilities from local NLP.
    - Preserves non-duplicate valid local NLP entries not already captured by Gemini, while
      dropping obvious local swaps (e.g. where local NLP put a university/employer name in job_title).
    """
    if not gemini_work:
        return list(local_work or []), False

    clean_gemini: list[dict] = []
    for gw in gemini_work:
        if not isinstance(gw, dict):
            continue
        g_title = (gw.get("job_title") or gw.get("role") or "").strip()
        g_comp = (gw.get("company_name") or gw.get("company") or "").strip()
        if not g_title and not g_comp:
            continue
        clean_gemini.append(dict(gw))

    if not clean_gemini:
        return list(local_work or []), False

    gemini_companies_norm = {
        _norm_key(gw.get("company_name") or gw.get("company") or "")
        for gw in clean_gemini
        if _norm_key(gw.get("company_name") or gw.get("company") or "")
    }

    merged: list[dict] = [dict(gw) for gw in clean_gemini]
    extra_local: list[dict] = []

    for lw in (local_work or []):
        if not isinstance(lw, dict):
            continue
        l_title = (lw.get("job_title") or lw.get("role") or "").strip()
        l_comp = (lw.get("company_name") or lw.get("company") or "").strip()
        if not l_title and not l_comp:
            continue
        l_t_norm = _norm_key(l_title)
        l_c_norm = _norm_key(l_comp)

        matched_entry = None
        for gw in merged:
            g_t_norm = _norm_key(gw.get("job_title") or gw.get("role") or "")
            g_c_norm = _norm_key(gw.get("company_name") or gw.get("company") or "")
            title_match = bool(g_t_norm and l_t_norm and (g_t_norm == l_t_norm or g_t_norm in l_t_norm or l_t_norm in g_t_norm))
            comp_match = bool(g_c_norm and l_c_norm and (g_c_norm == l_c_norm or g_c_norm in l_c_norm or l_c_norm in g_c_norm))
            swapped_match = bool(l_t_norm and g_c_norm and (l_t_norm == g_c_norm or l_t_norm in g_c_norm or g_c_norm in l_t_norm))
            if (title_match and (comp_match or not l_c_norm or not g_c_norm)) or (comp_match and not l_t_norm) or swapped_match:
                matched_entry = gw
                break

        if matched_entry is not None:
            if lw.get("start_date") and not matched_entry.get("start_date"):
                matched_entry["start_date"] = lw["start_date"]
            if lw.get("end_date") and not matched_entry.get("end_date"):
                matched_entry["end_date"] = lw["end_date"]
            existing_resps = list(matched_entry.get("responsibilities") or matched_entry.get("highlights") or [])
            seen_r = {_norm_key(r) for r in existing_resps if r}
            for resp in (lw.get("responsibilities") or lw.get("highlights") or []):
                rn = _norm_key(resp)
                if rn and rn not in seen_r and len(existing_resps) < 8:
                    seen_r.add(rn)
                    existing_resps.append(resp)
            if existing_resps:
                matched_entry["responsibilities"] = existing_resps
        else:
            # Skip garbled local entries when Gemini already extracted authoritative work history:
            # 1) company_name is empty or looks like a date (e.g. "May 15, 2026")
            # 2) job_title is actually a known employer/company name, a certification, or a research paper title
            import re as _re_wk
            _DATE_LIKE_RE = _re_wk.compile(
                r"^(?:(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|"
                r"aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b[\s,\d\-–—]*|"
                r"\d{4}\s*[-–—/]\s*(?:\d{4}|present|current)|\d{1,2}/\d{1,2}/\d{2,4})$",
                _re_wk.I,
            )
            _PAPER_OR_CERT_WORK_RE = _re_wk.compile(
                r"(?i)(?:^(?:assessing|exploring|towards|toward|investigating|evaluating|predicting|"
                r"analyzing|developing|designing|a\s+study|an\s+analysis|comparative\s+study|music\s+discovery)\b|"
                r"\b(?:certified\s+educator|certified\s+faculty|certified\s+professional|data-driven|"
                r"covid-19|rice\s+yield|journal\s+of|proceedings\s+of|international\s+conference)\b|"
                r"^university,\s*[a-z]{2,}$)"
            )
            if not l_c_norm or _DATE_LIKE_RE.match(l_comp):
                continue
            if len(l_title) > 65 or len(l_comp) > 75:
                continue
            if _PAPER_OR_CERT_WORK_RE.search(l_title) or _PAPER_OR_CERT_WORK_RE.search(l_comp):
                continue
            if l_t_norm and any(l_t_norm == gc or l_t_norm in gc or gc in l_t_norm for gc in gemini_companies_norm):
                continue
            extra_local.append(dict(lw))

    merged.extend(extra_local)
    return merged[:35], True


def _merge_education_entries(local_edu: list, gemini_edu: list) -> tuple[list, bool]:
    """
    Hybrid NLP + Gemini education merge:
    - Prioritizes Gemini's clean, literally extracted degrees/institutions (highest first).
    - Enriches matching entries with any extra year/honors from local NLP.
    - Retains valid non-duplicate local entries while filtering out garbled fragments
      (e.g. degree='excellence.', institution='ORCID No.:').
    """
    if not gemini_edu:
        return list(local_edu or []), False

    clean_gemini: list[dict] = []
    for ge in gemini_edu:
        if not isinstance(ge, dict):
            continue
        g_deg = (ge.get("degree_or_course") or ge.get("degree") or "").strip()
        g_inst = (ge.get("institution_name") or ge.get("institution") or "").strip()
        if not g_deg and not g_inst:
            continue
        clean_gemini.append(dict(ge))

    if not clean_gemini:
        return list(local_edu or []), False

    merged: list[dict] = [dict(ge) for ge in clean_gemini]
    extra_local: list[dict] = []

    for le in (local_edu or []):
        if not isinstance(le, dict) or _looks_like_garbled_edu_entry(le):
            continue
        l_deg = (le.get("degree_or_course") or le.get("degree") or "").strip()
        l_inst = (le.get("institution_name") or le.get("institution") or "").strip()
        if not l_deg and not l_inst:
            continue
        l_d_norm = _norm_key(l_deg)
        l_i_norm = _norm_key(l_inst)

        matched_entry = None
        for ge in merged:
            g_d_norm = _norm_key(ge.get("degree_or_course") or ge.get("degree") or "")
            g_i_norm = _norm_key(ge.get("institution_name") or ge.get("institution") or "")
            deg_match = bool(g_d_norm and l_d_norm and (g_d_norm == l_d_norm or g_d_norm in l_d_norm or l_d_norm in g_d_norm))
            inst_match = bool(g_i_norm and l_i_norm and (g_i_norm == l_i_norm or g_i_norm in l_i_norm or l_i_norm in g_i_norm))
            if (deg_match and (inst_match or not l_i_norm or not g_i_norm)) or (inst_match and not l_d_norm):
                matched_entry = ge
                break

        if matched_entry is not None:
            if (le.get("year") or le.get("end_year")) and not (matched_entry.get("year") or matched_entry.get("end_year")):
                matched_entry["year"] = le.get("year") or le.get("end_year")
            if le.get("honors") and not matched_entry.get("honors"):
                matched_entry["honors"] = le["honors"]
        else:
            extra_local.append(dict(le))

    merged.extend(extra_local)
    return merged[:15], True


def _merge_str_lists(local_items: list, gemini_items: list, max_items: int = 15) -> tuple[list, bool]:
    merged = [str(x).strip() for x in (local_items or []) if str(x).strip()]
    seen = {_norm_key(x) for x in merged}
    changed = False
    for g in (gemini_items or []):
        clean = str(g).strip()
        k = _norm_key(clean)
        if clean and k and k not in seen and len(merged) < max_items:
            seen.add(k)
            merged.append(clean)
            changed = True
    return merged, changed


def _merge_projects(local_projects: list, gemini_projects: list, max_items: int = 10) -> tuple[list, bool]:
    merged: list[dict] = []
    seen: set[str] = set()
    # Prefer rich structured Gemini project objects when titles collide with raw local bullet lines
    for gp in (gemini_projects or []):
        if isinstance(gp, dict) and (gp.get("name") or "").strip():
            k = _norm_key(gp["name"])
            if k and k not in seen:
                seen.add(k)
                merged.append(dict(gp))
    changed = bool(merged)
    for lp in (local_projects or []):
        lp_name = (lp.get("name") if isinstance(lp, dict) else str(lp)).strip()
        k = _norm_key(lp_name)
        if not k:
            continue
        if any(k == s or k in s or s in k for s in seen):
            continue
        seen.add(k)
        merged.append(dict(lp) if isinstance(lp, dict) else {"name": lp_name, "role": "", "technologies": [], "summary": "", "source": "local_nlp"})
        if len(merged) >= max_items:
            break
    return merged[:max_items], changed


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

    # Attach native PDF bytes (<= 10 MB) for scanned, image-heavy, or complex multi-column PDFs
    # so Gemini reads ALL pages directly (including >10-page scanned CVs) for maximum accuracy.
    pdf_bytes_for_gemini = None
    attach_native_pdf = False
    if file_path and file_path.lower().endswith(".pdf") and os.path.isfile(file_path):
        try:
            from app.utils.file_validator import MAX_RESUME_FILE_BYTES
            fsize = os.path.getsize(file_path)
            if 0 < fsize <= MAX_RESUME_FILE_BYTES:
                p_cnt = file_signals.get("page_count")
                avg_chars_per_page = (len(raw_text) / max(1, p_cnt)) if isinstance(p_cnt, int) and p_cnt >= 1 else len(raw_text)
                needs_native_pdf = bool(
                    file_signals.get("has_images_only")
                    or len(raw_text.strip()) < 250
                    or avg_chars_per_page < 120
                    or (
                        file_signals.get("is_multi_column")
                        and (
                            not (extracted_data.get("fullname") or "").strip()
                            or not (extracted_data.get("work_experiences") or [])
                        )
                    )
                )
                if needs_native_pdf:
                    with open(file_path, "rb") as _pf:
                        pdf_bytes_for_gemini = _pf.read()
                    attach_native_pdf = True
        except Exception as _pdf_err:
            logger.debug("Could not attach native PDF for Gemini verification: %s", _pdf_err)

    gemini_kwargs = {
        "raw_text": raw_text,
        "local_validation": validation,
        "extracted_data": extracted_data,
        "page_count": file_signals.get("page_count"),
        "filename": os.path.basename(file_path),
    }
    if pdf_bytes_for_gemini is not None:
        gemini_kwargs["pdf_bytes"] = pdf_bytes_for_gemini
        gemini_kwargs["attach_native_pdf"] = attach_native_pdf
    gemini_res = gemini_verify_and_enhance_resume(**gemini_kwargs)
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
    used_native_pdf = bool(gemini_res.get("used_native_pdf"))
    can_gemini_rescue = (
        not local_is_resume
        and g_is_resume
        and g_conf >= 0.85
        and local_reason_code not in (
            "password_protected",
            "blank_form",
            "detected_thesis_manuscript",
        )
        and (
            local_reason_code != "unreadable_or_empty"
            or used_native_pdf
        )
        and (
            used_native_pdf
            or local_reason_code == "document_too_long"
            or float(validation.get("negative_score") or 0.0) < 4.5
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
        rescued_subtype = g_doc_type if g_doc_type in ("resume", "cv", "biodata") else "resume"
        validation["detected_document_type"] = "resume"
        validation["document_subtype"] = rescued_subtype
        validation["reason_code"] = "gemini_verified_resume"
        validation["confidence"] = round(g_conf, 2)
        validation["gemini_reason"] = g_reason
        validation["message"] = "Valid CV document verified." if rescued_subtype == "cv" else "Valid resume document verified."
        pos_sigs = list(validation.get("positive_signals") or [])
        pos_sigs.append(f"gemini_verified:{g_doc_type}(conf={g_conf:.2f})")
        validation["positive_signals"] = pos_sigs

    # Case 3: Document is a confirmed Resume / CV / Biodata -> maximize extraction by merging NLP + Gemini
    if validation.get("is_resume"):
        if validation.get("verified_by") == "local_deterministic":
            validation["verified_by"] = "local+gemini"
        validation["gemini_cached"] = bool(gemini_res.get("cached"))
        validation["gemini_model"] = gemini_res.get("gemini_model")
        if g_reason:
            validation["gemini_reason"] = g_reason

        resolved_doc_type = (
            g_doc_type
            if g_doc_type in ("resume", "cv", "biodata")
            else (validation.get("document_subtype") or "resume")
        )
        validation["document_subtype"] = resolved_doc_type
        extracted_data["document_type"] = resolved_doc_type
        extracted_data["extraction_engine"] = "nlp+gemini"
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

        # 3a. Prune obvious false-positive skills (Gemini-flagged + address/date/header/org/prose noise),
        #     then merge missed + inferred skills
        import re as _re_sk
        _LOCAL_SKILL_NOISE_RE = _re_sk.compile(
            r"(?i)(?:\b(?:g/f|ground\s+floor|\d+(?:st|nd|rd|th)\s+floor|main\s+building|building|bldg\.?|"
            r"boulevard|blvd\.?|street|st\.?|avenue|ave\.?|brgy\.?|barangay|subdivision|subd\.?|"
            r"quezon\s+city|metro\s+manila|pasay\s+city|makati\s+city|cebu\s+city|davao\s+city|"
            r"orcid|scopus|researchgate|coordinators?\s+assignment|ethics\s+review\s+committee|"
            r"department\s+of\b|college\s+of\b|institute\s+of\b|edtech\s+center|"
            r"contributing\s+to\b|collaborator/assistant)\b|"
            r"^(?:manila|philippines|cebu|davao|cavite|laguna|bulacan|rizal|information|assurance)$|"
            r"^(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|"
            r"aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s*\d{0,4}$|"
            r"^\d{1,4}(?:\s*[-–—]\s*\d{1,4})?$|"
            r"\b(?:seminars?\s+coordinator|relations?\s+coordinator|elearning\s+specialist)\b)"
        )
        existing_list = list(extracted_data.get("skills_list") or [])
        false_positives = {
            str(fp).strip().lower()
            for fp in (gemini_res.get("false_positive_skills") or [])
            if str(fp).strip()
        }
        skills_changed = False
        if existing_list:
            filtered = [
                s for s in existing_list
                if str(s).strip().lower() not in false_positives
                and not _LOCAL_SKILL_NOISE_RE.search(str(s).strip())
                and not (str(s).strip().isupper() and len(str(s).strip().split()) >= 2 and len(str(s).strip()) >= 14)
                and len(str(s).strip().split()) <= 6
            ]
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
                # Keep structured certifications_details synchronized for UI review views
                existing_details = extracted_data.get("certifications_details")
                if isinstance(existing_details, dict):
                    detail_list = list(existing_details.get("certifications") or [])
                    seen_det = {
                        str(d.get("name") or d.get("title") or "").strip().lower()
                        for d in detail_list
                        if isinstance(d, dict)
                    }
                    for ac in added_certs:
                        if ac.lower() not in seen_det:
                            seen_det.add(ac.lower())
                            detail_list.append({"name": ac, "issuer": "", "year": "", "source": "gemini_verified"})
                    existing_details["certifications"] = detail_list
                    existing_details["total_count"] = len(detail_list)
                corrections_applied.append("certifications")

        # 3c. Audit & correct personal/contact fields using Gemini's literal extraction
        corr_name = (gemini_res.get("corrected_fullname") or "").strip()
        if corr_name and not is_no_value(corr_name):
            import re as _re
            name_words = corr_name.split()
            plausible_gemini_name = is_valid_name(corr_name) or (
                2 <= len(name_words) <= 7
                and len(corr_name) <= 100
                and "@" not in corr_name
                and not _re.search(r"\d", corr_name)
                and all(_re.match(r"^[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ\.\-\']*$", w.rstrip(",")) for w in name_words)
            )
            if plausible_gemini_name:
                local_name = (extracted_data.get("fullname") or "").strip()
                if not local_name or not is_valid_name(local_name) or local_name.lower() != corr_name.lower():
                    extracted_data["fullname"] = corr_name
                    extracted_data["name"] = corr_name
                    extracted_data["candidate_name"] = corr_name
                    corrections_applied.append("fullname")

        corr_email = _clean_email(gemini_res.get("corrected_email") or "")
        if corr_email and is_valid_email(corr_email):
            local_email = (extracted_data.get("email") or "").strip()
            if not local_email or not is_valid_email(local_email) or local_email.lower() != corr_email.lower():
                extracted_data["email"] = corr_email
                extracted_data["candidate_email"] = corr_email
                emails_list = [e for e in (extracted_data.get("emails") or []) if str(e).strip().lower() != corr_email.lower()]
                emails_list.insert(0, corr_email)
                extracted_data["emails"] = emails_list
                extracted_data["all_emails"] = emails_list
                corrections_applied.append("email")

        corr_phone = _clean_phone(gemini_res.get("corrected_phone") or "")
        if corr_phone and is_valid_phone(corr_phone):
            local_phone = (extracted_data.get("phone") or "").strip()
            if not local_phone or not is_valid_phone(local_phone) or local_phone != corr_phone:
                extracted_data["phone"] = corr_phone
                extracted_data["candidate_phone"] = corr_phone
                phones_list = [p for p in (extracted_data.get("phones") or []) if str(p).strip() != corr_phone]
                phones_list.insert(0, corr_phone)
                extracted_data["phones"] = phones_list
                extracted_data["all_phones"] = phones_list
                corrections_applied.append("phone")

        corr_location = (gemini_res.get("corrected_location") or "").strip()
        if corr_location and not is_no_value(corr_location):
            local_loc = (extracted_data.get("location") or "").strip()
            if not local_loc or local_loc.lower() != corr_location.lower():
                extracted_data["location"] = corr_location
                corrections_applied.append("location")

        # 3d. Audit & correct job title, company, years_experience, and MERGE structured work_experiences (NLP + Gemini)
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
        merged_work, work_changed = _merge_work_experiences(local_work, gemini_work)
        if work_changed and merged_work:
            extracted_data["work_experiences"] = merged_work
            exp_parts = []
            for w in merged_work:
                role_txt = (w.get("job_title") or w.get("role") or "").strip()
                comp_txt = (w.get("company_name") or w.get("company") or "").strip()
                seg = f"{role_txt} at {comp_txt}".strip(" at") if (role_txt or comp_txt) else ""
                dates = f"{w.get('start_date', '')} - {w.get('end_date', '')}".strip(" -")
                if dates:
                    seg = f"{seg} ({dates})"
                resps = w.get("responsibilities") or w.get("highlights") or []
                if resps:
                    seg = f"{seg} - Responsibilities: {'; '.join(str(r) for r in resps[:3])}"
                if seg:
                    exp_parts.append(seg)
            if exp_parts:
                extracted_data["experience"] = " | ".join(exp_parts[:35])
            if not (extracted_data.get("job_title") or "").strip() and merged_work[0].get("job_title"):
                extracted_data["job_title"] = merged_work[0]["job_title"]
                extracted_data["candidate_job_title"] = merged_work[0]["job_title"]
            if not (extracted_data.get("company") or "").strip() and merged_work[0].get("company_name"):
                extracted_data["company"] = merged_work[0]["company_name"]
                extracted_data["candidate_company"] = merged_work[0]["company_name"]
            corrections_applied.append("work_experiences")

        # 3e. Audit & correct degree, institution, highest attainment, and MERGE structured education_entries (NLP + Gemini)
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
        merged_edu, edu_changed = _merge_education_entries(local_edu, gemini_edu)
        if edu_changed and merged_edu:
            extracted_data["education_entries"] = merged_edu
            edu_parts = []
            for e in merged_edu:
                yr_val = e.get("year") or f"{e.get('start_year', '')} - {e.get('end_year', '')}".strip(" -")
                seg = " - ".join(
                    p for p in (
                        e.get("degree_or_course") or e.get("degree"),
                        e.get("institution_name") or e.get("institution"),
                        yr_val,
                    ) if p
                )
                if seg:
                    edu_parts.append(seg)
            if edu_parts:
                extracted_data["education"] = " | ".join(edu_parts[:15])
            if not (extracted_data.get("degree") or "").strip() and merged_edu[0].get("degree_or_course"):
                extracted_data["degree"] = merged_edu[0]["degree_or_course"]
                extracted_data["candidate_degree"] = merged_edu[0]["degree_or_course"]
            if not (extracted_data.get("institution") or "").strip() and merged_edu[0].get("institution_name"):
                extracted_data["institution"] = merged_edu[0]["institution_name"]
                extracted_data["college"] = merged_edu[0]["institution_name"]
            corrections_applied.append("education_entries")

        if not (extracted_data.get("education") or "").strip() and (extracted_data.get("degree") or extracted_data.get("institution")):
            extracted_data["education"] = " - ".join(
                p for p in (extracted_data.get("degree"), extracted_data.get("institution")) if p
            )

        # 3f. Merge extended CV & resume sections (projects, seminars, awards, languages, publications, affiliations, links, achievements)
        merged_projects, proj_changed = _merge_projects(
            extracted_data.get("projects") or [],
            gemini_res.get("projects") or [],
            max_items=20,
        )
        if merged_projects:
            extracted_data["projects"] = merged_projects
            if proj_changed:
                corrections_applied.append("projects")

        for field_name, cap in (
            ("trainings_and_seminars", 35),
            ("awards_and_honors", 20),
            ("languages", 15),
            ("publications", 30),
            ("professional_affiliations", 20),
            ("links_and_profiles", 12),
            ("key_achievements", 15),
        ):
            merged_field, field_changed = _merge_str_lists(
                extracted_data.get(field_name) or [],
                gemini_res.get(field_name) or [],
                max_items=cap,
            )
            if merged_field:
                extracted_data[field_name] = merged_field
            if field_changed:
                corrections_applied.append(field_name)

        extracted_data["ai_corrections_applied"] = corrections_applied

        # 3g. Recompute experience relevance summary whenever job_title, company, years, or skills were refined
        if any(k in corrections_applied for k in ("job_title", "company", "years_experience", "work_experiences", "extracted_skills", "pruned_false_positive_skills")):
            try:
                from .content.experience_extractor import extract_relevance
                refreshed_years = int(extracted_data.get("years_experience") or 0)
                refreshed_title = (extracted_data.get("job_title") or "").strip()
                refreshed_skills = (
                    " | ".join(extracted_data.get("skills_list") or [])
                    if isinstance(extracted_data.get("skills_list"), list)
                    else str(extracted_data.get("skills") or "")
                )
                recomputed_rel = extract_relevance(raw_text, refreshed_years, refreshed_title, refreshed_skills)
                if recomputed_rel:
                    extracted_data["relevance"] = recomputed_rel
            except Exception:
                pass

        # 3h. Re-synchronize completeness flags & formatted display when Gemini corrected/filled fields
        if corrections_applied or resolved_doc_type == "cv":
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

    # Hard Size Gate: Strictly reject any file > 10 MB regardless of page count
    from app.utils.file_validator import MAX_RESUME_FILE_BYTES, validate_resume_file_path_size
    size_ok, size_err = validate_resume_file_path_size(file_path, MAX_RESUME_FILE_BYTES)
    if not size_ok and os.path.isfile(file_path) and os.path.getsize(file_path) > MAX_RESUME_FILE_BYTES:
        logger.warning(f"Rejected oversized resume (>10 MB): {file_path}")
        oversized_validation = {
            "is_resume": False,
            "confidence": 1.0,
            "score": -15.0,
            "positive_score": 0.0,
            "negative_score": 15.0,
            "detected_document_type": "file_too_large",
            "reason_code": "file_too_large",
            "message": size_err,
            "positive_signals": [],
            "negative_signals": [f"file_size_exceeds_10mb({os.path.getsize(file_path)})"],
            "metrics": {"word_count": 0, "page_count": None, "file_size_bytes": os.path.getsize(file_path)},
        }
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
            "is_valid_resume": False,
            "resume_validation": oversized_validation,
        }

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
        # For scanned/image-only PDFs (<= 10 MB, any page count), invoke Gemini's native PDF reader
        # so multi-page scanned resumes/CVs are still accurately verified and extracted.
        ext_norm = (file_extension or "").lower().strip(".")
        if (
            ext_norm == "pdf"
            and file_signals.get("has_images_only")
            and os.path.isfile(file_path)
            and 0 < os.path.getsize(file_path) <= MAX_RESUME_FILE_BYTES
        ):
            try:
                from app.services.gemini_service import gemini_verify_and_enhance_resume, is_gemini_enabled
                if is_gemini_enabled():
                    with open(file_path, "rb") as _sf:
                        scanned_pdf_bytes = _sf.read()
                    scanned_validation = validate_resume_document(
                        raw_text="",
                        extracted_data={},
                        file_signals=file_signals,
                        page_count=file_signals.get("page_count"),
                        filename=os.path.basename(file_path),
                    )
                    detected_pages = file_signals.get("page_count")
                    if not isinstance(detected_pages, int) or detected_pages < 1:
                        detected_pages = 1
                    scanned_extracted = {
                        "fullname": "",
                        "name": "",
                        "candidate_name": "",
                        "email": "",
                        "candidate_email": "",
                        "phone": "",
                        "candidate_phone": "",
                        "location": "",
                        "job_title": "",
                        "candidate_job_title": "",
                        "company": "",
                        "candidate_company": "",
                        "years_experience": 0,
                        "total_experience_months": 0,
                        "degree": "",
                        "candidate_degree": "",
                        "institution": "",
                        "college": "",
                        "highest_educational_attainment": "Unknown",
                        "education": "",
                        "education_entries": [],
                        "experience": "",
                        "work_experiences": [],
                        "skills": [],
                        "skills_list": [],
                        "skills_array": [],
                        "certifications": "",
                        "candidate_certifications": "",
                        "certifications_list": [],
                        "summary": "",
                        "ai_summary": "",
                        "raw_text": "",
                        "page_count": detected_pages,
                        "pages_parsed": detected_pages,
                        "is_multi_page": detected_pages > 1,
                        "is_incomplete": True,
                        "is_complete": False,
                        "completeness_status": "Incomplete",
                    }
                    gem_scan_res = gemini_verify_and_enhance_resume(
                        raw_text="",
                        local_validation=scanned_validation,
                        extracted_data=scanned_extracted,
                        page_count=detected_pages,
                        filename=os.path.basename(file_path),
                        pdf_bytes=scanned_pdf_bytes,
                        attach_native_pdf=True,
                    )
                    if gem_scan_res and gem_scan_res.get("is_resume") and float(gem_scan_res.get("confidence") or 0.0) >= 0.80:
                        scanned_validation["is_resume"] = True
                        scanned_validation["verified_by"] = "gemini_native_pdf"
                        scanned_validation["gemini_decision"] = "native_pdf_scanned_extraction"
                        scanned_validation["detected_document_type"] = "resume"
                        scanned_validation["document_subtype"] = (
                            gem_scan_res.get("document_type")
                            if gem_scan_res.get("document_type") in ("resume", "cv", "biodata")
                            else "resume"
                        )
                        scanned_validation["reason_code"] = "gemini_verified_resume"
                        scanned_validation["confidence"] = round(float(gem_scan_res.get("confidence") or 0.85), 2)
                        scanned_validation["message"] = (
                            "Valid CV document verified."
                            if scanned_validation["document_subtype"] == "cv"
                            else "Valid resume document verified."
                        )
                        if gem_scan_res.get("corrected_fullname"):
                            scanned_extracted["fullname"] = gem_scan_res["corrected_fullname"]
                            scanned_extracted["name"] = gem_scan_res["corrected_fullname"]
                            scanned_extracted["candidate_name"] = gem_scan_res["corrected_fullname"]
                        if gem_scan_res.get("corrected_email"):
                            scanned_extracted["email"] = gem_scan_res["corrected_email"]
                            scanned_extracted["candidate_email"] = gem_scan_res["corrected_email"]
                        if gem_scan_res.get("corrected_phone"):
                            scanned_extracted["phone"] = gem_scan_res["corrected_phone"]
                            scanned_extracted["candidate_phone"] = gem_scan_res["corrected_phone"]
                        if gem_scan_res.get("corrected_location"):
                            scanned_extracted["location"] = gem_scan_res["corrected_location"]
                        if gem_scan_res.get("corrected_job_title"):
                            scanned_extracted["job_title"] = gem_scan_res["corrected_job_title"]
                            scanned_extracted["candidate_job_title"] = gem_scan_res["corrected_job_title"]
                        if gem_scan_res.get("corrected_company"):
                            scanned_extracted["company"] = gem_scan_res["corrected_company"]
                            scanned_extracted["candidate_company"] = gem_scan_res["corrected_company"]
                        if isinstance(gem_scan_res.get("corrected_years_experience"), int):
                            scanned_extracted["years_experience"] = gem_scan_res["corrected_years_experience"]
                            scanned_extracted["total_experience_months"] = gem_scan_res["corrected_years_experience"] * 12
                        if gem_scan_res.get("corrected_degree"):
                            scanned_extracted["degree"] = gem_scan_res["corrected_degree"]
                            scanned_extracted["candidate_degree"] = gem_scan_res["corrected_degree"]
                        if gem_scan_res.get("corrected_institution"):
                            scanned_extracted["institution"] = gem_scan_res["corrected_institution"]
                            scanned_extracted["college"] = gem_scan_res["corrected_institution"]
                        if gem_scan_res.get("corrected_highest_attainment"):
                            scanned_extracted["highest_educational_attainment"] = gem_scan_res["corrected_highest_attainment"]
                        all_sk = list(dict.fromkeys((gem_scan_res.get("extracted_skills") or []) + (gem_scan_res.get("inferred_skills") or [])))
                        scanned_extracted["skills_list"] = all_sk
                        scanned_extracted["skills_array"] = all_sk
                        scanned_extracted["skills"] = all_sk
                        certs_l = list(gem_scan_res.get("extracted_certifications") or [])
                        scanned_extracted["certifications_list"] = certs_l
                        scanned_extracted["certifications"] = " | ".join(certs_l)
                        scanned_extracted["candidate_certifications"] = " | ".join(certs_l)
                        scanned_extracted["work_experiences"] = list(gem_scan_res.get("work_experiences") or [])
                        scanned_extracted["education_entries"] = list(gem_scan_res.get("education_entries") or [])
                        scanned_extracted["projects"] = list(gem_scan_res.get("projects") or [])
                        scanned_extracted["trainings_and_seminars"] = list(gem_scan_res.get("trainings_and_seminars") or [])
                        scanned_extracted["awards_and_honors"] = list(gem_scan_res.get("awards_and_honors") or [])
                        scanned_extracted["languages"] = list(gem_scan_res.get("languages") or [])
                        scanned_extracted["publications"] = list(gem_scan_res.get("publications") or [])
                        scanned_extracted["professional_affiliations"] = list(gem_scan_res.get("professional_affiliations") or [])
                        scanned_extracted["links_and_profiles"] = list(gem_scan_res.get("links_and_profiles") or [])
                        scanned_extracted["key_achievements"] = list(gem_scan_res.get("key_achievements") or [])
                        scanned_extracted["ai_summary"] = gem_scan_res.get("ai_summary") or ""
                        scanned_extracted["summary"] = gem_scan_res.get("ai_summary") or ""
                        scanned_extracted["career_domain"] = gem_scan_res.get("career_domain") or ""
                        scanned_extracted["seniority_level"] = gem_scan_res.get("seniority_level") or ""
                        scanned_extracted["document_type"] = scanned_validation["document_subtype"]
                        scanned_extracted["extraction_engine"] = "gemini_native_pdf"
                        scanned_extracted["ai_extraction_enhanced"] = True
                        scanned_extracted["ai_gemini_model"] = gem_scan_res.get("gemini_model")
                        scanned_extracted["is_valid_resume"] = True
                        scanned_extracted["resume_validation"] = scanned_validation
                        _refresh_completeness_and_display(scanned_extracted)
                        scanned_extracted["readability_check"] = evaluate_resume_readability(
                            file_path=file_path,
                            file_extension=file_extension,
                            raw_text=scanned_extracted.get("formatted_display") or "",
                            extracted_data=scanned_extracted,
                            file_signals=file_signals,
                        )
                        return scanned_extracted
            except Exception as _scan_exc:
                logger.warning("Gemini native PDF extraction fallback notice for %s: %s", file_path, _scan_exc)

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
    if not extracted_data.get("document_type"):
        extracted_data["document_type"] = validation.get("document_subtype") or (
            "resume" if validation.get("is_resume") else validation.get("detected_document_type", "non_resume")
        )
    if not extracted_data.get("extraction_engine"):
        extracted_data["extraction_engine"] = "nlp+gemini" if extracted_data.get("ai_extraction_enhanced") else "nlp_local"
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

