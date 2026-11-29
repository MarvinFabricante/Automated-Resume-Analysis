"""
Reusable Structured Applicant Profile & Optional Resume Auto-Fill Service (Phase 3)
-----------------------------------------------------------------------------------
- Persists reusable 8-step profile per authenticated User
- Records explicit AI-processing consent with UTC timestamp before any Gemini call
- Optional resume upload auto-fills form fields via unified `gemini_service.extract_resume_to_form`
  with multimodal image rendering for scanned/image-only PDFs
- Never overwrites fields the applicant already typed unless `overwrite_typed=True`
- Login account email ALWAYS stays the account email (never overwritten by resume email)
- Gracefully allows manual form entry if Gemini or file reading fails
"""

from __future__ import annotations

import asyncio
import base64
import logging
import os
import tempfile
import time
from datetime import datetime
from typing import Any, Dict, List, Optional, Tuple

from fastapi import HTTPException, UploadFile, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.applicant_profile import ApplicantProfile
from app.models.user import User
from app.services import gemini_service
from app.utils.file_validator import validate_file_content

logger = logging.getLogger(__name__)


def _normalize_skills_input(skills_raw: Any) -> List[Dict[str, Any]]:
    out: List[Dict[str, Any]] = []
    seen: set[str] = set()
    for item in (skills_raw or []):
        if isinstance(item, dict):
            name = str(item.get("name") or "").strip()
            if not name or name.lower() in seen:
                continue
            seen.add(name.lower())
            out.append({
                "name": name[:80],
                "normalized_name": str(item.get("normalized_name") or name).strip()[:80],
                "proficiency": str(item.get("proficiency") or "").strip()[:40],
                "years": item.get("years"),
            })
        else:
            name = str(item or "").strip()
            if not name or name.lower() in seen:
                continue
            seen.add(name.lower())
            out.append({"name": name[:80], "normalized_name": name[:80], "proficiency": "", "years": None})
    return out[:60]


async def get_or_create_profile(db: AsyncSession, user_id: int) -> ApplicantProfile:
    res = await db.execute(select(ApplicantProfile).where(ApplicantProfile.user_id == user_id))
    profile = res.scalar_one_or_none()
    if profile:
        return profile

    user_res = await db.execute(select(User).where(User.id == user_id))
    user = user_res.scalar_one_or_none()
    init_personal: Dict[str, Any] = {}
    if user:
        init_personal = {
            "full_name": getattr(user, "fullname", "") or "",
            "contact_email": getattr(user, "email", "") or "",
            "phone": getattr(user, "phone", "") or "",
            "location": "",
            "address": "",
            "summary": "",
            "linkedin_url": "",
            "portfolio_url": "",
        }

    profile = ApplicantProfile(
        user_id=user_id,
        personal_info=init_personal,
        education_entries=[],
        work_experience_entries=[],
        skills=[],
        certifications_trainings=[],
        languages=[],
        availability={},
        expected_salary=None,
        documents=[],
        field_sources={},
        uncertain_fields=[],
        ai_consent_given=False,
        notify_new_openings=False,
        saved_job_ids=[],
        dismissed_tip_modals={},
        draft_step=1,
    )
    db.add(profile)
    await db.commit()
    await db.refresh(profile)
    return profile


async def serialize_profile(db: AsyncSession, profile: ApplicantProfile) -> Dict[str, Any]:
    user_res = await db.execute(select(User).where(User.id == profile.user_id))
    user = user_res.scalar_one_or_none()
    account_email = (getattr(user, "email", "") or "") if user else ""

    personal = dict(profile.personal_info or {})
    if account_email and not personal.get("contact_email"):
        personal["contact_email"] = account_email

    return {
        "id": profile.id,
        "user_id": profile.user_id,
        "account_email": account_email,
        "personal_info": personal,
        "education_entries": list(profile.education_entries or []),
        "work_experience_entries": list(profile.work_experience_entries or []),
        "skills": _normalize_skills_input(profile.skills),
        "certifications_trainings": list(profile.certifications_trainings or []),
        "languages": list(profile.languages or []),
        "availability": dict(profile.availability or {}),
        "expected_salary": profile.expected_salary,
        "documents": list(profile.documents or []),
        "field_sources": dict(profile.field_sources or {}),
        "uncertain_fields": list(profile.uncertain_fields or []),
        "ai_consent_given": bool(profile.ai_consent_given),
        "ai_consent_at": profile.ai_consent_at,
        "ai_consent_version": profile.ai_consent_version or "v1",
        "notify_new_openings": bool(profile.notify_new_openings),
        "saved_job_ids": [str(x) for x in (profile.saved_job_ids or [])],
        "dismissed_tip_modals": dict(profile.dismissed_tip_modals or {}),
        "draft_step": int(profile.draft_step or 1),
        "draft_updated_at": profile.draft_updated_at,
    }


async def upsert_profile(
    db: AsyncSession,
    user_id: int,
    payload: Dict[str, Any],
) -> Dict[str, Any]:
    profile = await get_or_create_profile(db, user_id)

    if payload.get("personal_info") is not None:
        merged_personal = dict(profile.personal_info or {})
        merged_personal.update(payload["personal_info"])
        profile.personal_info = merged_personal
    if payload.get("education_entries") is not None:
        profile.education_entries = list(payload["education_entries"])
    if payload.get("work_experience_entries") is not None:
        profile.work_experience_entries = list(payload["work_experience_entries"])
    if payload.get("skills") is not None:
        profile.skills = _normalize_skills_input(payload["skills"])
    if payload.get("certifications_trainings") is not None:
        profile.certifications_trainings = list(payload["certifications_trainings"])
    if payload.get("languages") is not None:
        profile.languages = list(payload["languages"])
    if payload.get("availability") is not None:
        merged_avail = dict(profile.availability or {})
        merged_avail.update(payload["availability"])
        profile.availability = merged_avail
    if "expected_salary" in payload and payload["expected_salary"] is not None:
        profile.expected_salary = dict(payload["expected_salary"])
    if payload.get("documents") is not None:
        profile.documents = list(payload["documents"])
    if payload.get("field_sources") is not None:
        merged_sources = dict(profile.field_sources or {})
        merged_sources.update(payload["field_sources"])
        profile.field_sources = merged_sources
    if payload.get("uncertain_fields") is not None:
        profile.uncertain_fields = list(payload["uncertain_fields"])
    if payload.get("dismissed_tip_modals") is not None:
        merged_tips = dict(profile.dismissed_tip_modals or {})
        merged_tips.update(payload["dismissed_tip_modals"])
        profile.dismissed_tip_modals = merged_tips
    if payload.get("draft_step") is not None:
        profile.draft_step = max(1, min(10, int(payload["draft_step"])))

    profile.draft_updated_at = datetime.utcnow()
    profile.updated_at = datetime.utcnow()
    await db.commit()
    await db.refresh(profile)
    return await serialize_profile(db, profile)


async def record_ai_consent(
    db: AsyncSession,
    user_id: int,
    consent_given: bool,
    version: str = "v1",
) -> Dict[str, Any]:
    profile = await get_or_create_profile(db, user_id)
    profile.ai_consent_given = bool(consent_given)
    profile.ai_consent_at = datetime.utcnow() if consent_given else None
    profile.ai_consent_version = version or "v1"
    profile.updated_at = datetime.utcnow()
    await db.commit()
    await db.refresh(profile)
    return await serialize_profile(db, profile)


async def set_notify_openings(db: AsyncSession, user_id: int, enabled: bool) -> Dict[str, Any]:
    profile = await get_or_create_profile(db, user_id)
    profile.notify_new_openings = bool(enabled)
    profile.updated_at = datetime.utcnow()
    await db.commit()
    await db.refresh(profile)
    return await serialize_profile(db, profile)


async def toggle_saved_job(db: AsyncSession, user_id: int, job_id: str, save: bool) -> List[str]:
    profile = await get_or_create_profile(db, user_id)
    current = [str(x) for x in (profile.saved_job_ids or [])]
    target = str(job_id).strip()
    if save and target and target not in current:
        current.append(target)
    elif not save and target in current:
        current = [x for x in current if x != target]
    profile.saved_job_ids = current
    profile.updated_at = datetime.utcnow()
    await db.commit()
    return current


def _render_pdf_pages_as_base64_jpegs(file_bytes: bytes, max_pages: int = 3) -> List[str]:
    """Render first N pages of a scanned/image-only PDF as JPEG base64 strings for Gemini multimodal."""
    images: List[str] = []
    try:
        import fitz  # PyMuPDF
        doc = fitz.open(stream=file_bytes, filetype="pdf")
        for idx, page in enumerate(doc):
            if idx >= max_pages:
                break
            pix = page.get_pixmap(dpi=150)
            jpg_bytes = pix.tobytes("jpeg")
            images.append(base64.b64encode(jpg_bytes).decode("ascii"))
        doc.close()
    except Exception as exc:
        logger.debug("Could not render PDF pages for vision extraction: %s", exc)
    return images


def _extract_raw_text_safe(tmp_file_path: str, file_ext: str) -> str:
    try:
        from app.extractors.file.file_extractor import extract_file_content
        return (extract_file_content(tmp_file_path, file_ext) or "").strip()
    except Exception as exc:
        logger.warning("Raw text extraction failed (%s): %s", file_ext, exc)
        return ""


async def _store_uploaded_document(file_bytes: bytes, original_filename: str) -> Tuple[str, Optional[str]]:
    safe_filename = f"{int(time.time())}_{(original_filename or 'document.pdf').replace(' ', '_')}"
    try:
        from app.utils.supabase_storage import upload_resume
        result = await upload_resume(file_bytes=file_bytes, original_filename=original_filename)
        return result["public_url"], result.get("storage_path")
    except Exception as exc:
        logger.debug("Supabase upload skipped, using local uploads fallback: %s", exc)
        upload_dir = "uploads/resumes"
        os.makedirs(upload_dir, exist_ok=True)
        perm_path = os.path.join(upload_dir, safe_filename)
        with open(perm_path, "wb") as f:
            f.write(file_bytes)
        return f"/{perm_path}", None


async def upload_supporting_document(
    db: AsyncSession,
    user_id: int,
    file: UploadFile,
    doc_type: str = "other",
) -> Dict[str, Any]:
    file_bytes = await file.read()
    orig_name = file.filename or "document.pdf"
    if len(file_bytes) == 0:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="The uploaded file is empty.")
    if len(file_bytes) > 10 * 1024 * 1024:
        raise HTTPException(status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, detail="File exceeds 10 MB limit.")

    is_valid, err = validate_file_content(file_bytes, orig_name)
    if not is_valid:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=err)

    url, storage_path = await _store_uploaded_document(file_bytes, orig_name)
    profile = await get_or_create_profile(db, user_id)
    docs = list(profile.documents or [])
    entry = {
        "type": (doc_type or "other").strip().lower(),
        "filename": orig_name,
        "url": url,
        "storage_path": storage_path,
        "uploaded_at": datetime.utcnow().isoformat() + "Z",
    }
    docs.append(entry)
    profile.documents = docs
    profile.updated_at = datetime.utcnow()
    await db.commit()
    return entry


async def autofill_profile_from_resume(
    db: AsyncSession,
    user_id: int,
    file: UploadFile,
    *,
    overwrite_typed: bool = False,
) -> Dict[str, Any]:
    """
    Optional Step-1 resume auto-fill:
    1. Requires recorded AI-processing consent (`ai_consent_given` + `ai_consent_at`).
    2. Validates file size/magic bytes/extension and stores the resume document.
    3. Extracts text (and renders page JPEGs if PDF is scanned/image-only).
    4. Calls `gemini_service.extract_resume_to_form(...)` + `normalize_profile_fields_with_gemini(...)`.
    5. Merges extracted fields into profile WITHOUT overwriting typed fields unless `overwrite_typed=True`.
    6. NEVER overwrites login account email.
    7. If Gemini fails or PDF is unreadable, returns `autofill_ok=False` with a friendly message
       so the applicant can seamlessly continue filling out the form manually.
    """
    profile = await get_or_create_profile(db, user_id)
    if not profile.ai_consent_given or profile.ai_consent_at is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Please confirm your consent for automated resume reading before uploading, or fill in the form manually.",
        )

    orig_name = file.filename or "resume.pdf"
    file_ext = os.path.splitext(orig_name)[1].lower().strip(".")
    if file_ext not in ("pdf", "docx", "doc", "txt", "text"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Please upload a PDF, Word (.docx/.doc), or text (.txt) resume.",
        )

    file_bytes = await file.read()
    if len(file_bytes) == 0:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="The uploaded file appears empty.")
    if len(file_bytes) > 10 * 1024 * 1024:
        raise HTTPException(status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, detail="Resume must be 10 MB or smaller.")

    is_valid, err = validate_file_content(file_bytes, orig_name)
    if not is_valid:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=err)

    # Save document first so it's attached even if auto-fill falls back to manual entry
    file_url, storage_path = await _store_uploaded_document(file_bytes, orig_name)
    docs = [d for d in (profile.documents or []) if isinstance(d, dict) and d.get("type") != "resume"]
    docs.insert(0, {
        "type": "resume",
        "filename": orig_name,
        "url": file_url,
        "storage_path": storage_path,
        "uploaded_at": datetime.utcnow().isoformat() + "Z",
    })
    profile.documents = docs

    # Extract raw text from temp file
    tmp_dir = tempfile.mkdtemp()
    tmp_path = os.path.join(tmp_dir, f"resume.{file_ext}")
    raw_text = ""
    page_images: List[str] = []
    try:
        with open(tmp_path, "wb") as f:
            f.write(file_bytes)
        raw_text = await asyncio.to_thread(_extract_raw_text_safe, tmp_path, file_ext)
        # Image-only / scanned PDF fallback: render page images for Gemini multimodal!
        if file_ext == "pdf" and len(raw_text) < 40:
            page_images = await asyncio.to_thread(_render_pdf_pages_as_base64_jpegs, file_bytes, 3)
    finally:
        try:
            if os.path.exists(tmp_path):
                os.unlink(tmp_path)
            os.rmdir(tmp_dir)
        except OSError:
            pass

    # Call unified Gemini service (Task a)
    task_res = await asyncio.to_thread(
        gemini_service.extract_resume_to_form,
        raw_text,
        filename=orig_name,
        page_images_b64=page_images or None,
        consent_given=bool(profile.ai_consent_given),
        consent_at=profile.ai_consent_at,
    )

    if not task_res.ok or not isinstance(task_res.data, dict):
        profile.updated_at = datetime.utcnow()
        await db.commit()
        await db.refresh(profile)
        return {
            "autofill_ok": False,
            "manual_fallback": True,
            "error_category": task_res.error_category or "extraction_unavailable",
            "message": task_res.user_message or (
                "We attached your resume file, but could not automatically fill the form right now. "
                "Please fill in your details below."
            ),
            "filled_fields": [],
            "skipped_typed_fields": [],
            "uncertain_fields": [],
            "resume_document": docs[0],
            "profile": await serialize_profile(db, profile),
        }

    extracted = task_res.data
    if extracted.get("is_resume") is False:
        return {
            "autofill_ok": False,
            "manual_fallback": True,
            "error_category": "not_a_resume",
            "message": "This file does not look like a resume or CV. Please upload a resume or fill in the form manually.",
            "filled_fields": [],
            "skipped_typed_fields": [],
            "uncertain_fields": [],
            "resume_document": docs[0],
            "profile": await serialize_profile(db, profile),
        }

    # Optional canonical normalization (Task d) — best effort, PII-free
    norm_res = await asyncio.to_thread(
        gemini_service.normalize_profile_fields_with_gemini,
        skills=extracted.get("skills") or [],
        education_entries=extracted.get("education_entries") or [],
        certifications=[c.get("name", "") for c in (extracted.get("certifications_trainings") or []) if isinstance(c, dict)],
    )
    norm_data = norm_res.data if (norm_res.ok and isinstance(norm_res.data, dict)) else {}

    # Preserve login email strictly!
    user_res = await db.execute(select(User).where(User.id == user_id))
    user = user_res.scalar_one_or_none()
    account_email = (getattr(user, "email", "") or "") if user else ""

    existing_sources = dict(profile.field_sources or {})
    existing_personal = dict(profile.personal_info or {})
    filled_fields: List[str] = []
    skipped_typed_fields: List[str] = []

    def _can_fill(field_key: str, current_val: Any) -> bool:
        if overwrite_typed:
            return True
        if existing_sources.get(field_key) == "typed":
            has_val = bool(current_val) if not isinstance(current_val, list) else len(current_val) > 0
            if has_val:
                skipped_typed_fields.append(field_key)
                return False
        return True

    # 1. Personal fields (NEVER overwrite login account email)
    ext_personal = extracted.get("personal") or {}
    for k in ("full_name", "phone", "location", "address", "summary", "linkedin_url", "portfolio_url"):
        val = str(ext_personal.get(k) or "").strip()
        if not val:
            continue
        fk = f"personal.{k}"
        if _can_fill(fk, existing_personal.get(k)):
            existing_personal[k] = val
            existing_sources[fk] = "filled_from_resume"
            filled_fields.append(fk)

    if account_email:
        existing_personal["contact_email"] = account_email
    profile.personal_info = existing_personal

    # 2. Education entries
    ext_edu = list(extracted.get("education_entries") or [])
    if ext_edu and _can_fill("education_entries", profile.education_entries):
        # Enrich with normalized level labels if available
        norm_edus = norm_data.get("normalized_education") or []
        for idx, entry in enumerate(ext_edu):
            if idx < len(norm_edus) and isinstance(norm_edus[idx], dict):
                if not entry.get("level") and norm_edus[idx].get("level_label"):
                    entry["level"] = norm_edus[idx]["level_label"]
        profile.education_entries = ext_edu
        existing_sources["education_entries"] = "filled_from_resume"
        filled_fields.append("education_entries")

    # 3. Work experience entries
    ext_work = list(extracted.get("work_experience_entries") or [])
    if ext_work and _can_fill("work_experience_entries", profile.work_experience_entries):
        profile.work_experience_entries = ext_work
        existing_sources["work_experience_entries"] = "filled_from_resume"
        filled_fields.append("work_experience_entries")

    # 4. Skills
    raw_skills = list(extracted.get("skills") or [])
    canon_skills = list(norm_data.get("canonical_skills") or [])
    merged_skills = _normalize_skills_input(canon_skills or raw_skills)
    if merged_skills and _can_fill("skills", profile.skills):
        profile.skills = merged_skills
        existing_sources["skills"] = "filled_from_resume"
        filled_fields.append("skills")

    # 5. Certifications & trainings
    ext_certs = list(extracted.get("certifications_trainings") or [])
    if ext_certs and _can_fill("certifications_trainings", profile.certifications_trainings):
        profile.certifications_trainings = ext_certs
        existing_sources["certifications_trainings"] = "filled_from_resume"
        filled_fields.append("certifications_trainings")

    # 6. Languages
    ext_langs = list(extracted.get("languages") or [])
    if ext_langs and _can_fill("languages", profile.languages):
        profile.languages = ext_langs
        existing_sources["languages"] = "filled_from_resume"
        filled_fields.append("languages")

    # 7. Availability
    ext_avail = extracted.get("availability") or {}
    if any(ext_avail.get(k) for k in ("start_availability", "work_setup")) and _can_fill("availability", profile.availability):
        merged_av = dict(profile.availability or {})
        for k in ("start_availability", "work_setup", "willing_to_relocate"):
            if ext_avail.get(k) not in (None, ""):
                merged_av[k] = ext_avail[k]
        profile.availability = merged_av
        existing_sources["availability"] = "filled_from_resume"
        filled_fields.append("availability")

    # Track uncertain / blank core fields so the form highlights them clearly
    uncertain = list(extracted.get("uncertain_fields") or [])
    for req_key, cur_val in (
        ("personal.full_name", existing_personal.get("full_name")),
        ("personal.phone", existing_personal.get("phone")),
        ("personal.location", existing_personal.get("location")),
    ):
        if not str(cur_val or "").strip() and req_key not in uncertain:
            uncertain.append(req_key)

    profile.field_sources = existing_sources
    profile.uncertain_fields = uncertain
    profile.draft_updated_at = datetime.utcnow()
    profile.updated_at = datetime.utcnow()
    await db.commit()
    await db.refresh(profile)

    return {
        "autofill_ok": True,
        "manual_fallback": False,
        "used_vision_ocr": bool(page_images),
        "cached": task_res.cached,
        "message": (
            "We filled in matching sections from your resume. "
            "Please review each step and complete any blank or highlighted fields."
        ),
        "filled_fields": filled_fields,
        "skipped_typed_fields": skipped_typed_fields,
        "uncertain_fields": uncertain,
        "resume_document": docs[0],
        "profile": await serialize_profile(db, profile),
    }
