"""
Reusable Structured Applicant Profile & Optional Resume Auto-Fill Service (Phase 2)
-----------------------------------------------------------------------------------
- Persists reusable 8-step profile per authenticated User with autosave
- Verifies stored AI-processing consent (UTC timestamp) BEFORE calling Gemini
- Optional resume upload auto-fills form fields via `gemini_service.extract_resume_to_form`
  (with multimodal page-image fallback for scanned PDFs)
- Marks auto-filled fields as `"filled_from_resume"`
- Leaves uncertain or missing fields blank and tracks them in `uncertain_fields`
- NEVER overwrites typed input (`field_sources[key] == "typed"` or existing user-entered values)
  and NEVER overwrites the login account email
- Never invents values; if Gemini fails, attaches the file and falls back smoothly to manual entry
"""

from __future__ import annotations

import asyncio
import base64
from datetime import datetime
import logging
import os
import tempfile
import time
from typing import Any, Dict, List, Optional, Tuple

from fastapi import HTTPException, UploadFile, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.applicant_profile import ApplicantProfile
from app.models.candidate import Candidate
from app.models.user import User
from app.services import consent_service, gemini_service, resume_ownership_service
from app.utils.file_validator import (
    MAX_RESUME_FILE_BYTES,
    validate_file_content,
    validate_resume_file_size,
)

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
            out.append(
                {
                    "name": name[:80],
                    "normalized_name": str(item.get("normalized_name") or name).strip()[:80],
                    "proficiency": str(item.get("proficiency") or "").strip()[:40],
                    "years": item.get("years"),
                }
            )
        else:
            name = str(item or "").strip()
            if not name or name.lower() in seen:
                continue
            seen.add(name.lower())
            out.append(
                {
                    "name": name[:80],
                    "normalized_name": name[:80],
                    "proficiency": "",
                    "years": None,
                }
            )
    return out[:60]


async def get_or_create_profile(db: AsyncSession, user_id: int) -> ApplicantProfile:
    return await consent_service.get_or_create_applicant_profile(db, user_id)


async def serialize_profile(db: AsyncSession, profile: ApplicantProfile) -> Dict[str, Any]:
    user_res = await db.execute(select(User).where(User.id == profile.user_id))
    user = user_res.scalar_one_or_none()
    account_email = (getattr(user, "email", "") or "") if user else ""
    account_fullname = (getattr(user, "fullname", "") or "").strip() if user else ""
    account_phone = (getattr(user, "phone", "") or "").strip() if user else ""
    account_location = (getattr(user, "location", "") or "").strip() if user else ""
    account_bio = (getattr(user, "bio", "") or "").strip() if user else ""

    personal = dict(profile.personal_info or {})
    sources = dict(profile.field_sources or {})
    account_prefilled_fields: List[str] = []
    if account_email:
        personal["contact_email"] = account_email

    # Real-time account identity sync: pre-populate Full Name from the registered account
    # when empty or stale/mismatched, while explicitly flagging untyped account defaults so
    # resume auto-fill replaces them with the resume's own extracted full name.
    if account_fullname and not resume_ownership_service._is_placeholder_name(account_fullname):
        existing_name = str(personal.get("full_name") or "").strip()
        name_src = sources.get("personal.full_name") or sources.get("personal_info.full_name")
        if not existing_name:
            personal["full_name"] = account_fullname
            sources.pop("personal.full_name", None)
            account_prefilled_fields.append("personal.full_name")
        else:
            det_verdict, _, _ = resume_ownership_service.compare_names_deterministic(
                account_fullname, existing_name
            )
            if det_verdict == "mismatch":
                personal["full_name"] = account_fullname
                sources.pop("personal.full_name", None)
                account_prefilled_fields.append("personal.full_name")
            elif (
                existing_name == account_fullname
                and name_src not in ("typed", "filled_from_resume", "resume")
            ):
                account_prefilled_fields.append("personal.full_name")

    for pi_key, acc_val in (
        ("phone", account_phone),
        ("location", account_location),
        ("summary", account_bio),
    ):
        fk = f"personal.{pi_key}"
        cur_val = str(personal.get(pi_key) or "").strip()
        cur_src = sources.get(fk) or sources.get(f"personal_info.{pi_key}")
        if not cur_val and acc_val:
            personal[pi_key] = acc_val
            account_prefilled_fields.append(fk)
        elif cur_val and acc_val and cur_val == acc_val and cur_src not in ("typed", "filled_from_resume", "resume"):
            account_prefilled_fields.append(fk)

    return {
        "id": profile.id,
        "user_id": profile.user_id,
        "account_email": account_email,
        "account_fullname": account_fullname,
        "account_prefilled_fields": account_prefilled_fields,
        "personal_info": personal,
        "education_entries": list(profile.education_entries or []),
        "work_experience_entries": list(profile.work_experience_entries or []),
        "skills": _normalize_skills_input(profile.skills),
        "certifications_trainings": list(profile.certifications_trainings or []),
        "languages": list(profile.languages or []),
        "availability": dict(profile.availability or {}),
        "expected_salary": profile.expected_salary,
        "documents": list(profile.documents or []),
        "field_sources": sources,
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


async def _sync_legacy_candidate_summary(db: AsyncSession, profile: ApplicantProfile) -> None:
    """Keep legacy `users` / `candidates` summary fields synced with the structured profile."""
    try:
        user_res = await db.execute(select(User).where(User.id == profile.user_id))
        user = user_res.scalar_one_or_none()
        personal = profile.personal_info or {}
        if user:
            if (
                str(personal.get("full_name") or "").strip()
                and resume_ownership_service._is_placeholder_name(getattr(user, "fullname", ""))
            ):
                user.fullname = str(personal["full_name"]).strip()
            if str(personal.get("phone") or "").strip():
                user.phone = str(personal["phone"]).strip()
            if str(personal.get("location") or "").strip():
                user.location = str(personal["location"]).strip()
            if str(personal.get("summary") or "").strip():
                user.bio = str(personal["summary"]).strip()

        cand_res = await db.execute(select(Candidate).where(Candidate.id == profile.user_id))
        cand = cand_res.scalar_one_or_none()
        if cand:
            skill_names = [
                str(s.get("name") if isinstance(s, dict) else s).strip()
                for s in (profile.skills or [])
                if str(s.get("name") if isinstance(s, dict) else s).strip()
            ]
            cand.skills = skill_names
            edu = list(profile.education_entries or [])
            if edu and isinstance(edu[0], dict):
                cand.highest_degree = str(edu[0].get("degree_or_course") or edu[0].get("level") or "").strip() or cand.highest_degree
                cand.university = str(edu[0].get("institution") or "").strip() or cand.university
            work = list(profile.work_experience_entries or [])
            if work and isinstance(work[0], dict):
                cand.current_job_title = str(work[0].get("job_title") or "").strip() or cand.current_job_title
                cand.current_company = str(work[0].get("company") or "").strip() or cand.current_company
            docs = list(profile.documents or [])
            resume_doc = next((d for d in docs if isinstance(d, dict) and d.get("type") == "resume" and d.get("url")), None)
            if resume_doc:
                cand.resume_url = str(resume_doc["url"])
    except Exception as exc:
        logger.debug("Candidate summary sync skipped: %s", exc)


async def upsert_profile(
    db: AsyncSession,
    user_id: int,
    payload: Dict[str, Any],
) -> Dict[str, Any]:
    profile = await get_or_create_profile(db, user_id)
    user_res = await db.execute(select(User).where(User.id == user_id))
    user = user_res.scalar_one_or_none()
    account_email = (getattr(user, "email", "") or "") if user else ""

    existing_sources = {
        (k.replace("personal_info.", "personal.", 1) if str(k).startswith("personal_info.") else str(k)): v
        for k, v in (profile.field_sources or {}).items()
    }
    incoming_sources = payload.get("field_sources")
    if isinstance(incoming_sources, dict):
        # Canonicalize legacy `personal_info.*` keys to `personal.*`
        for k, v in incoming_sources.items():
            canon_k = k.replace("personal_info.", "personal.", 1) if k.startswith("personal_info.") else k
            existing_sources[canon_k] = str(v)

    if payload.get("personal_info") is not None:
        incoming_personal = payload["personal_info"] or {}
        submitted_full_name = str(incoming_personal.get("full_name") or "").strip()
        if user and submitted_full_name:
            name_check = await resume_ownership_service.validate_submitted_name_ownership(
                registered_name=getattr(user, "fullname", "") or "",
                submitted_name=submitted_full_name,
                registered_email=account_email,
                registered_phone=getattr(user, "phone", "") or "",
            )
            resume_ownership_service.raise_for_ownership_failure(name_check)

        old_personal = dict(profile.personal_info or {})
        merged_personal = dict(old_personal)
        account_defaults = {
            "full_name": (getattr(user, "fullname", "") or "").strip() if user else "",
            "phone": (getattr(user, "phone", "") or "").strip() if user else "",
            "location": (getattr(user, "location", "") or "").strip() if user else "",
            "summary": (getattr(user, "bio", "") or "").strip() if user else "",
        }
        incoming_canon_sources = {
            (sk.replace("personal_info.", "personal.", 1) if str(sk).startswith("personal_info.") else str(sk)): str(sv)
            for sk, sv in (incoming_sources or {}).items()
        } if isinstance(incoming_sources, dict) else {}
        for k, v in incoming_personal.items():
            if k == "contact_email":
                continue  # Never overwrite login account email
            str_v = str(v or "")
            canon_k = f"personal.{k}"
            if not str_v.strip():
                existing_sources.pop(canon_k, None)
                existing_sources.pop(f"personal_info.{k}", None)
            elif str_v != str(old_personal.get(k) or ""):
                # Do NOT stamp untyped account defaults (e.g. Google display name prefilled by
                # serialize_profile and echoed back by autosave) as "typed" unless explicitly marked.
                is_untyped_account_default = (
                    bool(account_defaults.get(k))
                    and str_v.strip() == account_defaults[k]
                    and existing_sources.get(canon_k) not in ("typed", "filled_from_resume", "resume")
                    and incoming_canon_sources.get(canon_k) not in ("typed", "filled_from_resume", "resume")
                )
                if not is_untyped_account_default and (not incoming_sources or canon_k not in incoming_canon_sources):
                    existing_sources[canon_k] = "typed"
            merged_personal[k] = v
        if account_email:
            merged_personal["contact_email"] = account_email
        profile.personal_info = merged_personal

    if payload.get("education_entries") is not None:
        new_edu = list(payload["education_entries"])
        if not new_edu:
            existing_sources.pop("education_entries", None)
        elif new_edu != list(profile.education_entries or []):
            if not incoming_sources or "education_entries" not in incoming_sources:
                existing_sources["education_entries"] = "typed"
        profile.education_entries = new_edu

    if payload.get("work_experience_entries") is not None:
        new_work = list(payload["work_experience_entries"])
        if not new_work:
            existing_sources.pop("work_experience_entries", None)
        elif new_work != list(profile.work_experience_entries or []):
            if not incoming_sources or "work_experience_entries" not in incoming_sources:
                existing_sources["work_experience_entries"] = "typed"
        profile.work_experience_entries = new_work

    if payload.get("skills") is not None:
        new_skills = _normalize_skills_input(payload["skills"])
        if not new_skills:
            existing_sources.pop("skills", None)
        elif new_skills != _normalize_skills_input(profile.skills):
            if not incoming_sources or "skills" not in incoming_sources:
                existing_sources["skills"] = "typed"
        profile.skills = new_skills

    if payload.get("certifications_trainings") is not None:
        new_certs = list(payload["certifications_trainings"])
        if not new_certs:
            existing_sources.pop("certifications_trainings", None)
        elif new_certs != list(profile.certifications_trainings or []):
            if not incoming_sources or "certifications_trainings" not in incoming_sources:
                existing_sources["certifications_trainings"] = "typed"
        profile.certifications_trainings = new_certs

    if payload.get("languages") is not None:
        new_langs = list(payload["languages"])
        if not new_langs:
            existing_sources.pop("languages", None)
        elif new_langs != list(profile.languages or []):
            if not incoming_sources or "languages" not in incoming_sources:
                existing_sources["languages"] = "typed"
        profile.languages = new_langs

    if payload.get("availability") is not None:
        old_avail = dict(profile.availability or {})
        merged_avail = dict(old_avail)
        merged_avail.update(payload["availability"])
        if not any(v not in ("", None, False, []) for v in merged_avail.values()):
            existing_sources.pop("availability", None)
        elif merged_avail != old_avail:
            if not incoming_sources or "availability" not in incoming_sources:
                existing_sources["availability"] = "typed"
        profile.availability = merged_avail

    if "expected_salary" in payload and payload["expected_salary"] is not None:
        profile.expected_salary = dict(payload["expected_salary"])

    if payload.get("documents") is not None:
        profile.documents = list(payload["documents"])

    profile.field_sources = existing_sources

    if payload.get("uncertain_fields") is not None:
        canon_uncertain = [
            (u.replace("personal_info.", "personal.", 1) if str(u).startswith("personal_info.") else str(u))
            for u in payload["uncertain_fields"]
            if str(u or "").strip()
        ]
        # Any field now marked `typed` with non-empty data is no longer uncertain
        profile.uncertain_fields = [u for u in canon_uncertain if existing_sources.get(u) != "typed"]

    if payload.get("dismissed_tip_modals") is not None:
        merged_tips = dict(profile.dismissed_tip_modals or {})
        merged_tips.update(payload["dismissed_tip_modals"])
        profile.dismissed_tip_modals = merged_tips

    if payload.get("draft_step") is not None:
        profile.draft_step = max(1, min(8, int(payload["draft_step"])))

    if payload.get("confirmed_details_correct"):
        existing_sources["_confirmed_details_correct"] = "confirmed"
        profile.field_sources = existing_sources

    profile.draft_updated_at = datetime.utcnow()
    profile.updated_at = datetime.utcnow()
    await _sync_legacy_candidate_summary(db, profile)
    await db.commit()
    await db.refresh(profile)
    return await serialize_profile(db, profile)


async def record_ai_consent(
    db: AsyncSession,
    user_id: int,
    consent_given: bool,
    version: str = "v1",
) -> Dict[str, Any]:
    await consent_service.record_applicant_consent(
        db,
        user_id,
        consent_given=consent_given,
        version=version,
    )
    profile = await get_or_create_profile(db, user_id)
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


def _render_pdf_pages_as_base64_jpegs(file_bytes: bytes, max_pages: int = 5) -> List[str]:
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
    size_ok, size_err = validate_resume_file_size(file_bytes, MAX_RESUME_FILE_BYTES)
    if not size_ok:
        raise HTTPException(
            status_code=(
                status.HTTP_413_REQUEST_ENTITY_TOO_LARGE
                if len(file_bytes) > MAX_RESUME_FILE_BYTES
                else status.HTTP_400_BAD_REQUEST
            ),
            detail=size_err,
        )

    is_valid, err = validate_file_content(file_bytes, orig_name)
    if not is_valid:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=err)

    normalized_doc_type = (doc_type or "other").strip().lower()
    ownership = await resume_ownership_service.validate_supporting_document_for_user(
        db,
        user_id,
        file_bytes,
        orig_name,
        doc_type=normalized_doc_type,
    )
    resume_ownership_service.raise_for_ownership_failure(ownership)

    url, storage_path = await _store_uploaded_document(file_bytes, orig_name)
    profile = await get_or_create_profile(db, user_id)
    docs = list(profile.documents or [])
    entry = {
        "type": normalized_doc_type,
        "filename": orig_name,
        "url": url,
        "storage_path": storage_path,
        "uploaded_at": datetime.utcnow().isoformat() + "Z",
    }
    docs.append(entry)
    profile.documents = docs
    profile.draft_updated_at = datetime.utcnow()
    profile.updated_at = datetime.utcnow()
    await _sync_legacy_candidate_summary(db, profile)
    await db.commit()
    await db.refresh(profile)
    return {"document": entry, "documents": docs, "profile": await serialize_profile(db, profile)}


async def delete_supporting_document(
    db: AsyncSession,
    user_id: int,
    doc_index: int,
) -> Dict[str, Any]:
    profile = await get_or_create_profile(db, user_id)
    docs = list(profile.documents or [])
    if doc_index < 0 or doc_index >= len(docs):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found.")
    docs.pop(doc_index)
    profile.documents = docs
    profile.draft_updated_at = datetime.utcnow()
    profile.updated_at = datetime.utcnow()
    await db.commit()
    await db.refresh(profile)
    return {"documents": docs, "profile": await serialize_profile(db, profile)}


async def autofill_profile_from_resume(
    db: AsyncSession,
    user_id: int,
    file: UploadFile,
    *,
    extract_only: bool = False,
) -> Dict[str, Any]:
    """
    Optional resume upload to auto-fill the 8-step application form:
    1. Verifies stored DB consent BEFORE sending applicant data to Gemini.
    2. Validates & stores the uploaded resume document.
    3. Extracts structured fields via `gemini_service.extract_resume_to_form`.
    4. Marks auto-filled fields `"filled_from_resume"`.
    5. NEVER overwrites typed input (`field_sources[key] == "typed"` or existing non-empty data)
       and NEVER overwrites the login account email.
    6. Leaves missing or uncertain fields blank and tracks them in `uncertain_fields`.
    7. If Gemini fails, attaches the file and returns `manual_fallback=True` (HTTP 200) so the
       applicant continues smoothly with the manual form without error.
    """
    profile = await get_or_create_profile(db, user_id)
    if not profile.ai_consent_given or profile.ai_consent_at is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Please confirm your consent for automated resume processing before uploading, or fill out the form manually.",
        )

    orig_name = file.filename or "resume.pdf"
    file_ext = os.path.splitext(orig_name)[1].lower().strip(".")
    if file_ext not in ("pdf", "docx", "doc", "txt", "text"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Please upload a PDF, Word (.docx/.doc), or text (.txt) resume.",
        )

    file_bytes = await file.read()
    size_ok, size_err = validate_resume_file_size(file_bytes, MAX_RESUME_FILE_BYTES)
    if not size_ok:
        raise HTTPException(
            status_code=(
                status.HTTP_413_REQUEST_ENTITY_TOO_LARGE
                if len(file_bytes) > MAX_RESUME_FILE_BYTES
                else status.HTTP_400_BAD_REQUEST
            ),
            detail=size_err,
        )

    is_valid, err = validate_file_content(file_bytes, orig_name)
    if not is_valid:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=err)

    # Extract raw text BEFORE storing the file so unverified or mismatched resumes
    # are never persisted to storage or attached to the candidate's HR-visible profile.
    # For PDFs (<= 10 MB, ANY page count including >10 pages), detect page count and pass native
    # PDF bytes directly to Gemini when text is sparse/scanned so Gemini reads ALL pages accurately!
    tmp_dir = tempfile.mkdtemp()
    tmp_path = os.path.join(tmp_dir, f"resume.{file_ext}")
    raw_text = ""
    page_images: List[str] = []
    pdf_page_count: Optional[int] = None
    attach_pdf_bytes: Optional[bytes] = None
    try:
        with open(tmp_path, "wb") as f:
            f.write(file_bytes)
        if file_ext == "pdf":
            try:
                import fitz
                _doc = fitz.open(stream=file_bytes, filetype="pdf")
                pdf_page_count = len(_doc)
                _doc.close()
            except Exception:
                pdf_page_count = None
        raw_text = await asyncio.to_thread(_extract_raw_text_safe, tmp_path, file_ext)
        if file_ext == "pdf":
            avg_chars_per_page = (len(raw_text) / max(1, pdf_page_count)) if pdf_page_count else len(raw_text)
            if len(raw_text) < 250 or avg_chars_per_page < 120:
                # Native PDF inlineData lets Gemini inspect ALL pages (even >10-page scanned CVs)
                attach_pdf_bytes = file_bytes
                if len(raw_text) < 40:
                    page_images = await asyncio.to_thread(_render_pdf_pages_as_base64_jpegs, file_bytes, 5)
    finally:
        try:
            if os.path.exists(tmp_path):
                os.unlink(tmp_path)
            os.rmdir(tmp_dir)
        except OSError:
            pass

    user_res = await db.execute(select(User).where(User.id == user_id))
    user = user_res.scalar_one_or_none()
    registered_name = (getattr(user, "fullname", "") or "") if user else ""
    account_email = (getattr(user, "email", "") or "") if user else ""
    registered_phone = (getattr(user, "phone", "") or "") if user else ""

    async def _attach_verified_resume_document() -> List[Dict[str, Any]]:
        file_url, storage_path = await _store_uploaded_document(file_bytes, orig_name)
        new_docs = [d for d in (profile.documents or []) if isinstance(d, dict) and d.get("type") != "resume"]
        new_docs.insert(
            0,
            {
                "type": "resume",
                "filename": orig_name,
                "url": file_url,
                "storage_path": storage_path,
                "uploaded_at": datetime.utcnow().isoformat() + "Z",
            },
        )
        profile.documents = new_docs
        return new_docs

    task_res = await gemini_service.extract_resume_to_form_for_user(
        db,
        user_id,
        raw_text,
        filename=orig_name,
        page_images_b64=page_images or None,
        pdf_bytes=attach_pdf_bytes,
        page_count=pdf_page_count,
    )

    if not task_res.ok or not isinstance(task_res.data, dict):
        # Gemini extraction failed — still run deterministic ownership check before attaching
        ownership = await resume_ownership_service.validate_resume_ownership(
            registered_name=registered_name,
            registered_email=account_email,
            registered_phone=registered_phone,
            raw_text=raw_text,
            page_images_b64=page_images or None,
            allow_gemini=False,
        )
        if ownership.status == "mismatch":
            resume_ownership_service.raise_for_ownership_failure(ownership)
        if not ownership.allowed:
            return {
                "ok": False,
                "autofill_ok": False,
                "manual_fallback": True,
                "used_vision_ocr": bool(page_images),
                "cached": False,
                "error_category": "ownership_verification_unavailable",
                "message": ownership.user_message,
                "filled_fields": [],
                "skipped_typed_fields": [],
                "uncertain_fields": [],
                "resume_document": None,
                "profile": await serialize_profile(db, profile),
            }

        docs = await _attach_verified_resume_document()
        profile.updated_at = datetime.utcnow()
        await _sync_legacy_candidate_summary(db, profile)
        await db.commit()
        await db.refresh(profile)
        return {
            "ok": False,
            "autofill_ok": False,
            "manual_fallback": True,
            "used_vision_ocr": bool(page_images),
            "cached": False,
            "error_category": task_res.error_category or "extraction_unavailable",
            "message": task_res.user_message
            or (
                "We attached your resume file, but could not automatically fill the form right now. "
                "Please enter your details manually below."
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
            "ok": False,
            "autofill_ok": False,
            "manual_fallback": True,
            "used_vision_ocr": bool(page_images),
            "cached": task_res.cached,
            "error_category": "not_a_resume",
            "message": "This file does not appear to be a resume or CV. Please upload a resume or fill in the form manually.",
            "filled_fields": [],
            "skipped_typed_fields": [],
            "uncertain_fields": [],
            "resume_document": None,
            "profile": await serialize_profile(db, profile),
        }

    # Resume Ownership Validation Gate (before storing file or populating profile)
    ext_personal_check = extracted.get("personal") or {}
    ownership = await resume_ownership_service.validate_resume_ownership(
        registered_name=registered_name,
        registered_email=account_email,
        registered_phone=registered_phone,
        raw_text=raw_text,
        extracted_name=str(ext_personal_check.get("full_name") or "").strip(),
        extracted_email=str(ext_personal_check.get("email") or "").strip(),
        extracted_phone=str(ext_personal_check.get("phone") or "").strip(),
        page_images_b64=page_images or None,
        allow_gemini=True,
    )
    if ownership.status == "mismatch":
        resume_ownership_service.raise_for_ownership_failure(ownership)
    if not ownership.allowed:
        err_cat = (
            "ownership_verification_unavailable"
            if ownership.status == "verification_unavailable"
            else "ownership_ambiguous"
        )
        return {
            "ok": False,
            "autofill_ok": False,
            "manual_fallback": True,
            "used_vision_ocr": bool(page_images),
            "cached": task_res.cached,
            "error_category": err_cat,
            "message": ownership.user_message,
            "filled_fields": [],
            "skipped_typed_fields": [],
            "uncertain_fields": [],
            "resume_document": None,
            "profile": await serialize_profile(db, profile),
        }

    # Ownership verified — now persist the resume document to storage & profile
    docs = await _attach_verified_resume_document()

    # Best-effort canonical normalization (PII-free, falls back deterministically)
    norm_res = await asyncio.to_thread(
        gemini_service.normalize_profile_fields_with_gemini,
        skills=extracted.get("skills") or [],
        education_entries=extracted.get("education_entries") or [],
        certifications=[
            c.get("name", "")
            for c in (extracted.get("certifications_trainings") or [])
            if isinstance(c, dict)
        ],
    )
    norm_data = norm_res.data if isinstance(norm_res.data, dict) else {}

    # Build canonicalized extraction payload & summary before deciding whether to mutate profile
    ext_personal = extracted.get("personal") or {}
    ext_edu = list(extracted.get("education_entries") or [])
    norm_edus = norm_data.get("normalized_education") or []
    for idx, entry in enumerate(ext_edu):
        if isinstance(entry, dict) and idx < len(norm_edus) and isinstance(norm_edus[idx], dict):
            if not entry.get("level") and norm_edus[idx].get("level_label"):
                entry["level"] = norm_edus[idx]["level_label"]

    ext_work = list(extracted.get("work_experience_entries") or [])
    raw_skills = list(extracted.get("skills") or [])
    canon_skills = list(norm_data.get("canonical_skills") or [])
    merged_skills = _normalize_skills_input(canon_skills or raw_skills)
    ext_certs = list(extracted.get("certifications_trainings") or [])
    ext_langs = list(extracted.get("languages") or [])
    ext_avail_raw = extracted.get("availability") or {}
    clean_avail: Dict[str, Any] = {}
    for k in ("start_availability", "work_setup", "willing_to_relocate"):
        if ext_avail_raw.get(k) not in (None, ""):
            clean_avail[k] = ext_avail_raw[k]

    clean_personal = {
        k: str(ext_personal.get(k) or "").strip()
        for k in ("full_name", "phone", "location", "address", "summary", "linkedin_url", "portfolio_url")
        if str(ext_personal.get(k) or "").strip()
    }
    has_other_extracted = bool(
        clean_personal
        or ext_edu
        or ext_work
        or merged_skills
        or ext_certs
        or ext_langs
        or any(v not in ("", None, False, []) for v in clean_avail.values())
    )
    # If Gemini extracted resume content but left full_name blank on a stylized header,
    # fall back to the name extracted from the resume itself during ownership verification.
    if has_other_extracted and not clean_personal.get("full_name") and (ownership.extracted_name or "").strip():
        clean_personal["full_name"] = ownership.extracted_name.strip()
    canon_uncertain = []
    for u in list(extracted.get("uncertain_fields") or []):
        cu = u.replace("personal_info.", "personal.", 1) if str(u).startswith("personal_info.") else str(u)
        if cu and cu not in canon_uncertain:
            canon_uncertain.append(cu)

    clean_extracted: Dict[str, Any] = {
        "personal_info": clean_personal,
        "education_entries": ext_edu,
        "work_experience_entries": ext_work,
        "skills": merged_skills,
        "certifications_trainings": ext_certs,
        "languages": ext_langs,
        "availability": clean_avail,
        "uncertain_fields": canon_uncertain,
    }
    has_avail_val = any(v not in ("", None, False, []) for v in clean_avail.values())
    total_items = (
        len(clean_personal)
        + len(ext_edu)
        + len(ext_work)
        + len(merged_skills)
        + len(ext_certs)
        + len(ext_langs)
        + (1 if has_avail_val else 0)
    )
    extracted_summary: Dict[str, Any] = {
        "has_personal": bool(clean_personal),
        "personal_fields_count": len(clean_personal),
        "education_count": len(ext_edu),
        "experience_count": len(ext_work),
        "skills_count": len(merged_skills),
        "certifications_count": len(ext_certs),
        "languages_count": len(ext_langs),
        "has_availability": has_avail_val,
        "total_items": total_items,
    }

    if extract_only:
        profile.draft_updated_at = datetime.utcnow()
        profile.updated_at = datetime.utcnow()
        await _sync_legacy_candidate_summary(db, profile)
        await db.commit()
        await db.refresh(profile)
        if total_items == 0:
            return {
                "ok": True,
                "autofill_ok": False,
                "manual_fallback": True,
                "used_vision_ocr": bool(page_images),
                "cached": task_res.cached,
                "error_category": "nothing_extracted",
                "message": "Your resume file is attached, but we couldn't extract details from it. You can fill in the form manually below.",
                "filled_fields": [],
                "skipped_typed_fields": [],
                "uncertain_fields": [],
                "resume_document": docs[0],
                "extracted_data": None,
                "extracted_summary": extracted_summary,
                "profile": await serialize_profile(db, profile),
            }
        return {
            "ok": True,
            "autofill_ok": True,
            "manual_fallback": False,
            "used_vision_ocr": bool(page_images),
            "cached": task_res.cached,
            "error_category": None,
            "message": "We found information in your resume that we can use to fill in parts of this form.",
            "filled_fields": [],
            "skipped_typed_fields": [],
            "uncertain_fields": canon_uncertain,
            "resume_document": docs[0],
            "extracted_data": clean_extracted,
            "extracted_summary": extracted_summary,
            "profile": await serialize_profile(db, profile),
        }

    existing_personal = dict(profile.personal_info or {})
    existing_sources = {
        (k.replace("personal_info.", "personal.", 1) if str(k).startswith("personal_info.") else str(k)): v
        for k, v in (profile.field_sources or {}).items()
    }
    filled_fields: List[str] = []
    skipped_typed_fields: List[str] = []

    def _has_non_empty_value(val: Any) -> bool:
        if val is None:
            return False
        if isinstance(val, str):
            return bool(val.strip())
        if isinstance(val, list):
            return len(val) > 0
        if isinstance(val, dict):
            return any(v not in ("", None, False, []) for v in val.values())
        return True

    account_defaults_autofill = {
        "personal.full_name": (registered_name or "").strip(),
        "personal.phone": (registered_phone or "").strip(),
        "personal.location": (getattr(user, "location", "") or "").strip() if user else "",
        "personal.summary": (getattr(user, "bio", "") or "").strip() if user else "",
    }

    def _can_fill(field_key: str, current_val: Any) -> bool:
        """
        Strict rule: NEVER overwrite non-empty typed input!
        - If current_val is empty ("" / [] / None), allow auto-fill even if a stale
          `typed` flag remained after the user cleared/deleted entries.
        - If current_val is only an untyped account default (e.g. Google display name
          with no `typed` source), allow the resume's extracted value to fill it.
        - If current_val is non-empty and `typed` or not previously auto-filled from resume,
          skip and keep the existing value.
        """
        if not _has_non_empty_value(current_val):
            return True
        src = existing_sources.get(field_key)
        if src is None and field_key in account_defaults_autofill:
            acc_def = account_defaults_autofill[field_key]
            if acc_def and isinstance(current_val, str) and current_val.strip() == acc_def:
                return True
        if src == "typed" or src != "filled_from_resume":
            skipped_typed_fields.append(field_key)
            return False
        return True

    # 1. Personal fields (NEVER overwrite login account email)
    for k in ("full_name", "phone", "location", "address", "summary", "linkedin_url", "portfolio_url"):
        val = str(clean_personal.get(k) or "").strip()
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
    if ext_edu and _can_fill("education_entries", profile.education_entries):
        profile.education_entries = ext_edu
        existing_sources["education_entries"] = "filled_from_resume"
        filled_fields.append("education_entries")

    # 3. Work experience entries
    if ext_work and _can_fill("work_experience_entries", profile.work_experience_entries):
        profile.work_experience_entries = ext_work
        existing_sources["work_experience_entries"] = "filled_from_resume"
        filled_fields.append("work_experience_entries")

    # 4. Skills
    if merged_skills and _can_fill("skills", profile.skills):
        profile.skills = merged_skills
        existing_sources["skills"] = "filled_from_resume"
        filled_fields.append("skills")

    # 5. Certifications & trainings
    if ext_certs and _can_fill("certifications_trainings", profile.certifications_trainings):
        profile.certifications_trainings = ext_certs
        existing_sources["certifications_trainings"] = "filled_from_resume"
        filled_fields.append("certifications_trainings")

    # 6. Languages
    if ext_langs and _can_fill("languages", profile.languages):
        profile.languages = ext_langs
        existing_sources["languages"] = "filled_from_resume"
        filled_fields.append("languages")

    # 7. Availability
    if any(ext_avail_raw.get(k) for k in ("start_availability", "work_setup")) and _can_fill(
        "availability", profile.availability
    ):
        merged_av = dict(profile.availability or {})
        for k in ("start_availability", "work_setup", "willing_to_relocate"):
            if ext_avail_raw.get(k) not in (None, ""):
                merged_av[k] = ext_avail_raw[k]
        profile.availability = merged_av
        existing_sources["availability"] = "filled_from_resume"
        filled_fields.append("availability")

    # Highlight uncertain or still-blank required/key sections
    uncertain: List[str] = []
    for u in list(extracted.get("uncertain_fields") or []):
        canon_u = u.replace("personal_info.", "personal.", 1) if str(u).startswith("personal_info.") else str(u)
        if canon_u and canon_u not in uncertain and existing_sources.get(canon_u) != "typed":
            uncertain.append(canon_u)

    for req_key, cur_val in (
        ("personal.full_name", existing_personal.get("full_name")),
        ("personal.phone", existing_personal.get("phone")),
        ("personal.location", existing_personal.get("location")),
        ("education_entries", profile.education_entries),
        ("skills", profile.skills),
    ):
        if not _has_non_empty_value(cur_val) and req_key not in uncertain:
            uncertain.append(req_key)

    profile.field_sources = existing_sources
    profile.uncertain_fields = uncertain
    profile.draft_updated_at = datetime.utcnow()
    profile.updated_at = datetime.utcnow()
    await _sync_legacy_candidate_summary(db, profile)
    await db.commit()
    await db.refresh(profile)

    return {
        "ok": True,
        "autofill_ok": True,
        "manual_fallback": False,
        "used_vision_ocr": bool(page_images),
        "cached": task_res.cached,
        "error_category": None,
        "message": (
            'Your resume has been read. Auto-filled fields are marked "Filled from your resume", '
            "and missing or unclear fields were left blank for you to complete."
        ),
        "filled_fields": filled_fields,
        "skipped_typed_fields": skipped_typed_fields,
        "uncertain_fields": uncertain,
        "resume_document": docs[0],
        "extracted_data": clean_extracted,
        "extracted_summary": extracted_summary,
        "profile": await serialize_profile(db, profile),
    }
