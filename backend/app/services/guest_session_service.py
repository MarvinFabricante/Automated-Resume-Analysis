"""
Part 1 Guest Session Service:
- Temporary Redis-backed guest sessions (with in-memory TTL fallback for tests without Redis)
- Temporary virus-safe file storage outside web root (`GUEST_TMP_UPLOAD_DIR`) with matching TTL
- Strict guest file validation (PDF/DOCX allow-list, size, magic bytes, PDF pages, DOCX zip safety, text cap)
- Per-session & per-action rate limiting + AI resume analysis cap (configurable in System Config)
- Zero PostgreSQL writes while guest (recommendations, follow-ups, eligibility check, below-min ack)
- One-time attach to authenticated CANDIDATE account -> creates ApplicationDraft (never auto-submitted)
- Field-by-field saved profile comparison (no silent overwrite; account email always stays account email)
- Server re-validation at send time (job open/active/not full, 3-active limit, account active, eligibility inputs_hash)
"""

from __future__ import annotations

import asyncio
import copy
import io
import json
import logging
import os
import secrets
import tempfile
import time
import uuid
import zipfile
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.application_draft import ApplicationDraft
from app.models.eligibility_evaluation import EligibilityEvaluation
from app.models.job_application import JobApplication
from app.models.job_description import JobDescription
from app.models.user import User
from app.schemas.job_application_schema import JobApplicationCreate
from app.services import (
    eligibility_flow_service,
    gemini_service,
    job_application_service,
    structured_profile_service,
)
from app.services.job_matching_service import (
    _normalize_skill,
    evaluate_structured_profile_deterministic,
    get_current_matching_config,
    structured_profile_to_match_input,
)
from app.services.requirement_confirmation import evaluate_requirements
from app.services.requirement_rules import normalize_requirement_text
from app.services.retention_service import is_application_active
from app.services.status_management_service import is_withdrawn_status
from app.services.system_config_service import get_matching_parameters, system_config_service
from app.utils.cache import invalidate_application_dashboard_caches
from app.utils.file_validator import (
    MAX_RESUME_FILE_BYTES,
    validate_file_content,
    validate_resume_file_size,
)
from app.utils.redis_client import get_async_redis

logger = logging.getLogger(__name__)

GUEST_COOKIE_NAME = "mariwasa_guest_sid"
GUEST_TMP_UPLOAD_DIR = os.getenv("GUEST_TMP_UPLOAD_DIR", "/tmp/mariwasa_guest_uploads")
GUEST_ALLOWED_EXTENSIONS = {"pdf", "docx"}
GUEST_MAX_FILE_BYTES = int(os.getenv("GUEST_MAX_FILE_BYTES", str(MAX_RESUME_FILE_BYTES)))  # Strict 10 MB cap
# No page-count rejection cap: multi-page resumes/CVs (>10 pages, 20+, 50+, etc.) are accepted as long as <= 10 MB.
GUEST_MAX_PDF_PAGES = None
GUEST_MAX_TEXT_CHARS = int(os.getenv("GUEST_MAX_TEXT_CHARS", "500000"))
GUEST_MAX_DOCX_UNCOMPRESSED_BYTES = int(os.getenv("GUEST_MAX_DOCX_UNCOMPRESSED_BYTES", str(60 * 1024 * 1024)))

# In-memory TTL fallback used only if Redis is unavailable (e.g. isolated test runs)
_MEM_SESSIONS: Dict[str, Tuple[float, Dict[str, Any]]] = {}
_MEM_RATE_LIMITS: Dict[str, Tuple[float, int]] = {}
_MEM_LOCK = asyncio.Lock()


def _session_key(sid: str) -> str:
    return f"guest:session:{sid}"


def _rate_key(sid: str, action: str) -> str:
    return f"guest:rl:{sid}:{action}"


def _empty_guest_form_snapshot() -> Dict[str, Any]:
    return {
        "personal_info": {
            "full_name": "",
            "contact_email": "",
            "phone": "",
            "location": "",
            "address": "",
            "summary": "",
            "linkedin_url": "",
            "portfolio_url": "",
        },
        "education_entries": [],
        "work_experience_entries": [],
        "skills": [],
        "certifications_trainings": [],
        "languages": [],
        "availability": {
            "start_availability": "",
            "work_setup": "",
            "preferred_schedule": "",
            "willing_to_relocate": None,
            "notice_period": "",
        },
        "expected_salary": {
            "min": None,
            "max": None,
            "currency": "PHP",
            "period": "monthly",
            "negotiable": True,
        },
        "documents": [],
    }


def _new_guest_session_payload(sid: str, ttl_hours: int) -> Dict[str, Any]:
    now_iso = datetime.utcnow().isoformat() + "Z"
    exp_ts = time.time() + ttl_hours * 3600
    exp_iso = datetime.utcfromtimestamp(exp_ts).isoformat() + "Z"
    return {
        "sid": sid,
        "role": "GUEST",
        "created_at": now_iso,
        "last_active_at": now_iso,
        "expires_at": exp_iso,
        "ttl_hours": ttl_hours,
        "ai_calls_used": 0,
        "ai_consent_given": False,
        "ai_consent_at": None,
        "ai_consent_version": "guest-v1",
        "flow_type": "general",
        "selected_job_id": None,
        "draft_step": 1,
        "form_snapshot": _empty_guest_form_snapshot(),
        "extracted_data": None,
        "field_sources": {},
        "uncertain_fields": [],
        "resume_file_meta": None,
        "followup_questions": [],
        "followup_answers": [],
        "eligibility_snapshot": None,
        "acknowledged_below_minimum": False,
        "acknowledged_at": None,
    }


async def _redis_get_client():
    try:
        r = get_async_redis()
        await r.ping()
        return r
    except Exception:
        return None


def _sweep_mem_expired() -> int:
    now = time.time()
    expired_keys = 0
    for k in list(_MEM_SESSIONS.keys()):
        exp_ts, _ = _MEM_SESSIONS[k]
        if now >= exp_ts:
            _MEM_SESSIONS.pop(k, None)
            expired_keys += 1
    for rk in list(_MEM_RATE_LIMITS.keys()):
        exp_ts, _ = _MEM_RATE_LIMITS[rk]
        if now >= exp_ts:
            _MEM_RATE_LIMITS.pop(rk, None)
    return expired_keys


async def save_guest_session(
    sid: str,
    data: Dict[str, Any],
    *,
    ttl_hours: int = 24,
) -> Dict[str, Any]:
    ttl_seconds = max(60, int(ttl_hours) * 3600)
    now = time.time()
    now_iso = datetime.utcfromtimestamp(now).isoformat() + "Z"
    exp_ts = now + ttl_seconds
    exp_iso = datetime.utcfromtimestamp(exp_ts).isoformat() + "Z"
    payload = dict(data)
    payload["sid"] = sid
    payload["role"] = "GUEST"
    payload["ttl_hours"] = int(ttl_hours)
    payload["last_active_at"] = now_iso
    payload["expires_at"] = exp_iso

    r = await _redis_get_client()
    if r is not None:
        try:
            await r.setex(_session_key(sid), ttl_seconds, json.dumps(payload))
            # Refresh sidecar expiry if temp file exists
            _touch_temp_file_expiry(payload.get("resume_file_meta"), exp_ts)
            return payload
        except Exception as exc:
            logger.debug("Redis save_guest_session fallback to memory: %s", exc)

    async with _MEM_LOCK:
        _sweep_mem_expired()
        _MEM_SESSIONS[sid] = (exp_ts, payload)
    _touch_temp_file_expiry(payload.get("resume_file_meta"), exp_ts)
    return payload


async def create_guest_session(ttl_hours: int = 24) -> Tuple[str, Dict[str, Any]]:
    sid = secrets.token_urlsafe(32)
    payload = _new_guest_session_payload(sid, ttl_hours)
    saved = await save_guest_session(sid, payload, ttl_hours=ttl_hours)
    return sid, saved


async def get_guest_session(
    sid: Optional[str],
    *,
    refresh_ttl_hours: Optional[int] = None,
) -> Optional[Dict[str, Any]]:
    clean_sid = (sid or "").strip()
    if not clean_sid:
        return None

    data: Optional[Dict[str, Any]] = None
    r = await _redis_get_client()
    if r is not None:
        try:
            raw = await r.get(_session_key(clean_sid))
            if raw:
                text_val = raw.decode("utf-8") if isinstance(raw, (bytes, bytearray)) else str(raw)
                data = json.loads(text_val)
        except Exception as exc:
            logger.debug("Redis get_guest_session fallback to memory: %s", exc)

    if data is None:
        async with _MEM_LOCK:
            _sweep_mem_expired()
            entry = _MEM_SESSIONS.get(clean_sid)
            if entry and time.time() < entry[0]:
                data = copy.deepcopy(entry[1])

    if not isinstance(data, dict):
        return None

    if refresh_ttl_hours is not None:
        data = await save_guest_session(clean_sid, data, ttl_hours=refresh_ttl_hours)
    return data


async def pop_and_invalidate_guest_session(sid: Optional[str]) -> Optional[Dict[str, Any]]:
    """Atomically read and delete a guest session so it can never be attached twice."""
    clean_sid = (sid or "").strip()
    if not clean_sid:
        return None

    data: Optional[Dict[str, Any]] = None
    r = await _redis_get_client()
    if r is not None:
        key = _session_key(clean_sid)
        try:
            raw = None
            try:
                raw = await r.getdel(key)
            except Exception:
                async with r.pipeline(transaction=True) as pipe:
                    pipe.get(key)
                    pipe.delete(key)
                    res = await pipe.execute()
                    raw = res[0] if res else None
            if raw:
                text_val = raw.decode("utf-8") if isinstance(raw, (bytes, bytearray)) else str(raw)
                data = json.loads(text_val)
        except Exception as exc:
            logger.debug("Redis pop_and_invalidate_guest_session fallback: %s", exc)

    async with _MEM_LOCK:
        _sweep_mem_expired()
        mem_entry = _MEM_SESSIONS.pop(clean_sid, None)
        if data is None and mem_entry and time.time() < mem_entry[0]:
            data = mem_entry[1]

    return data if isinstance(data, dict) else None


def _unlink_temp_resume_meta(resume_meta: Optional[Dict[str, Any]]) -> bool:
    if not isinstance(resume_meta, dict):
        return False
    deleted = False
    tmp_path = str(resume_meta.get("temp_path") or "").strip()
    if tmp_path and os.path.isfile(tmp_path):
        try:
            os.unlink(tmp_path)
            deleted = True
        except OSError:
            pass
    sidecar = f"{tmp_path}.meta.json" if tmp_path else ""
    if sidecar and os.path.isfile(sidecar):
        try:
            os.unlink(sidecar)
        except OSError:
            pass
    return deleted


def _touch_temp_file_expiry(resume_meta: Optional[Dict[str, Any]], exp_ts: float) -> None:
    if not isinstance(resume_meta, dict):
        return
    tmp_path = str(resume_meta.get("temp_path") or "").strip()
    sidecar = f"{tmp_path}.meta.json" if tmp_path else ""
    if sidecar and os.path.isfile(sidecar):
        try:
            with open(sidecar, "r", encoding="utf-8") as fh:
                meta = json.load(fh)
            meta["expires_at"] = exp_ts
            with open(sidecar, "w", encoding="utf-8") as fh:
                json.dump(meta, fh)
        except Exception:
            pass


async def discard_guest_session(sid: Optional[str]) -> bool:
    """Delete guest session from store and remove any temp uploaded resume file."""
    data = await pop_and_invalidate_guest_session(sid)
    if not data:
        return False
    _unlink_temp_resume_meta(data.get("resume_file_meta"))
    return True


def cleanup_expired_guest_artifacts(ttl_hours: int = 24) -> Dict[str, int]:
    """
    Remove expired temporary guest files on disk and expired in-memory sessions.
    Redis session keys expire natively via TTL; this Celery job cleans temporary files
    and logs counts only (never personal data).
    """
    expired_keys = _sweep_mem_expired()
    expired_files_deleted = 0
    now = time.time()
    ttl_sec = max(60, int(ttl_hours) * 3600)

    sync_redis = None
    try:
        from app.utils.redis_client import get_sync_redis
        cand_r = get_sync_redis()
        cand_r.ping()
        sync_redis = cand_r
    except Exception:
        sync_redis = None

    if os.path.isdir(GUEST_TMP_UPLOAD_DIR):
        for fname in os.listdir(GUEST_TMP_UPLOAD_DIR):
            fpath = os.path.join(GUEST_TMP_UPLOAD_DIR, fname)
            if not os.path.isfile(fpath) or fname.endswith(".meta.json"):
                continue
            sidecar = f"{fpath}.meta.json"
            is_expired = False
            if os.path.isfile(sidecar):
                try:
                    with open(sidecar, "r", encoding="utf-8") as fh:
                        meta = json.load(fh)
                    exp_ts = float(meta.get("expires_at") or 0)
                    file_sid = str(meta.get("sid") or "").strip()
                    if exp_ts <= now:
                        is_expired = True
                    elif sync_redis is not None and file_sid:
                        try:
                            if not sync_redis.exists(_session_key(file_sid)) and file_sid not in _MEM_SESSIONS:
                                is_expired = True
                        except Exception:
                            pass
                except Exception:
                    is_expired = True
            else:
                try:
                    if now - os.path.getmtime(fpath) >= ttl_sec:
                        is_expired = True
                except OSError:
                    is_expired = True

            if is_expired:
                try:
                    os.unlink(fpath)
                    expired_files_deleted += 1
                except OSError:
                    pass
                if os.path.isfile(sidecar):
                    try:
                        os.unlink(sidecar)
                    except OSError:
                        pass

        # Clean orphaned sidecars whose main file is gone
        for fname in os.listdir(GUEST_TMP_UPLOAD_DIR):
            if not fname.endswith(".meta.json"):
                continue
            sidecar = os.path.join(GUEST_TMP_UPLOAD_DIR, fname)
            base_file = sidecar[: -len(".meta.json")]
            if not os.path.exists(base_file):
                try:
                    os.unlink(sidecar)
                except OSError:
                    pass

    return {
        "expired_keys": expired_keys,
        "expired_files_deleted": expired_files_deleted,
    }


async def enforce_guest_session_rate_limit(
    sid: str,
    action: str,
    *,
    limit: int,
    window_seconds: int = 3600,
) -> None:
    """Enforce per-guest-session rate limit in Redis (or in-memory fallback)."""
    r = await _redis_get_client()
    key = _rate_key(sid, action)
    if r is not None:
        try:
            count = await r.incr(key)
            if count == 1:
                await r.expire(key, window_seconds)
            if count > limit:
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail="You've reached the temporary request limit for this guest session. Please wait a little while or sign in to continue.",
                )
            return
        except HTTPException:
            raise
        except Exception as exc:
            logger.debug("Redis rate limit fallback: %s", exc)

    now = time.time()
    async with _MEM_LOCK:
        _sweep_mem_expired()
        exp_ts, count = _MEM_RATE_LIMITS.get(key, (now + window_seconds, 0))
        if now >= exp_ts:
            exp_ts, count = (now + window_seconds, 0)
        count += 1
        _MEM_RATE_LIMITS[key] = (exp_ts, count)
        if count > limit:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="You've reached the temporary request limit for this guest session. Please wait a little while or sign in to continue.",
            )


def _validate_docx_archive(file_bytes: bytes) -> None:
    try:
        with zipfile.ZipFile(io.BytesIO(file_bytes)) as zf:
            infos = zf.infolist()
            names = {info.filename for info in infos}
            if "word/document.xml" not in names:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="This Word file does not look like a valid .docx document.",
                )
            total_uncompressed = sum(max(0, int(info.file_size)) for info in infos)
            if total_uncompressed > GUEST_MAX_DOCX_UNCOMPRESSED_BYTES:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="The uploaded DOCX file expands beyond the allowed size limit.",
                )
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="The uploaded DOCX file appears corrupted or unreadable.",
        )


def _count_pdf_pages(file_bytes: bytes) -> int:
    try:
        import fitz

        doc = fitz.open(stream=file_bytes, filetype="pdf")
        try:
            return len(doc)
        finally:
            doc.close()
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="The uploaded PDF file appears corrupted or unreadable.",
        )


def _save_temp_guest_file(sid: str, file_bytes: bytes, ext: str, exp_ts: float) -> str:
    os.makedirs(GUEST_TMP_UPLOAD_DIR, mode=0o700, exist_ok=True)
    rand_name = f"{uuid.uuid4().hex}.{ext}"
    tmp_path = os.path.join(GUEST_TMP_UPLOAD_DIR, rand_name)
    with open(tmp_path, "wb") as fh:
        fh.write(file_bytes)
    try:
        os.chmod(tmp_path, 0o600)
    except OSError:
        pass
    sidecar = f"{tmp_path}.meta.json"
    with open(sidecar, "w", encoding="utf-8") as fh:
        json.dump({"sid": sid, "expires_at": exp_ts}, fh)
    return tmp_path


async def validate_and_process_guest_upload(
    db: AsyncSession,
    sid: str,
    file_bytes: bytes,
    filename: str,
) -> Dict[str, Any]:
    """
    Validate guest resume strictly (consent, AI cap, PDF/DOCX allow-list, size, magic bytes,
    page & text limits, virus-safe temp storage outside web root) and extract structured data
    into the guest session WITHOUT touching PostgreSQL applicant/HR tables.
    """
    ttl_hours = await system_config_service.get_guest_session_ttl_hours(db)
    max_ai_calls = await system_config_service.get_guest_max_ai_calls(db)
    session = await get_guest_session(sid, refresh_ttl_hours=ttl_hours)
    if not session:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Your temporary guest session has expired. Please start again.",
        )

    if not session.get("ai_consent_given") or not session.get("ai_consent_at"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Please accept the privacy notice and consent checkbox before uploading your resume.",
        )

    await enforce_guest_session_rate_limit(sid, "upload", limit=10, window_seconds=3600)

    ai_used = int(session.get("ai_calls_used") or 0)
    if ai_used >= max_ai_calls:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=(
                f"You've reached the guest limit of {max_ai_calls} resume analyses for this session. "
                "You can fill in or edit your details manually, or sign in to continue."
            ),
        )

    orig_name = os.path.basename(filename or "resume.pdf")
    ext = os.path.splitext(orig_name)[1].lower().strip(".")
    if ext not in GUEST_ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Only PDF (.pdf) and Word (.docx) resumes are accepted for guest uploads.",
        )

    size_ok, size_err = validate_resume_file_size(file_bytes, GUEST_MAX_FILE_BYTES)
    if not size_ok:
        raise HTTPException(
            status_code=(
                status.HTTP_413_REQUEST_ENTITY_TOO_LARGE
                if len(file_bytes) > GUEST_MAX_FILE_BYTES
                else status.HTTP_400_BAD_REQUEST
            ),
            detail=size_err,
        )

    is_valid, err = validate_file_content(file_bytes, orig_name)
    if not is_valid:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=err)

    page_count: Optional[int] = None
    if ext == "docx":
        _validate_docx_archive(file_bytes)
    elif ext == "pdf":
        # Validate PDF structure & record page_count metadata (no page limit as long as file <= 10 MB)
        page_count = await asyncio.to_thread(_count_pdf_pages, file_bytes)

    # Extract text safely in an isolated temp path
    tmp_extract_dir = tempfile.mkdtemp()
    tmp_extract_path = os.path.join(tmp_extract_dir, f"extract.{ext}")
    raw_text = ""
    page_images: List[str] = []
    attach_pdf_bytes: Optional[bytes] = None
    try:
        with open(tmp_extract_path, "wb") as fh:
            fh.write(file_bytes)
        raw_text = await asyncio.to_thread(
            structured_profile_service._extract_raw_text_safe,
            tmp_extract_path,
            ext,
        )
        if ext == "pdf":
            avg_chars_per_page = (len(raw_text) / max(1, page_count)) if page_count else len(raw_text)
            if len(raw_text) < 250 or avg_chars_per_page < 120:
                attach_pdf_bytes = file_bytes
                if len(raw_text) < 40:
                    page_images = await asyncio.to_thread(
                        structured_profile_service._render_pdf_pages_as_base64_jpegs,
                        file_bytes,
                        5,
                    )
    finally:
        try:
            if os.path.exists(tmp_extract_path):
                os.unlink(tmp_extract_path)
            os.rmdir(tmp_extract_dir)
        except OSError:
            pass

    if len(raw_text) > GUEST_MAX_TEXT_CHARS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"The uploaded document contains too much text (maximum {GUEST_MAX_TEXT_CHARS:,} characters).",
        )

    # Delete any previous guest temp file for this session and store the new file safely outside web root
    _unlink_temp_resume_meta(session.get("resume_file_meta"))
    exp_ts = time.time() + ttl_hours * 3600
    saved_tmp_path = await asyncio.to_thread(_save_temp_guest_file, sid, file_bytes, ext, exp_ts)
    resume_meta = {
        "type": "resume",
        "filename": orig_name,
        "ext": ext,
        "size_bytes": len(file_bytes),
        "page_count": page_count,
        "temp_path": saved_tmp_path,
        "uploaded_at": datetime.utcnow().isoformat() + "Z",
    }

    consent_dt = datetime.utcnow()
    try:
        consent_dt = datetime.fromisoformat(str(session["ai_consent_at"]).replace("Z", ""))
    except Exception:
        pass

    session["ai_calls_used"] = ai_used + 1
    session["resume_file_meta"] = resume_meta

    task_res = await asyncio.to_thread(
        gemini_service.extract_resume_to_form,
        raw_text,
        consent_given=True,
        consent_at=consent_dt,
        filename=orig_name,
        page_images_b64=page_images or None,
        pdf_bytes=attach_pdf_bytes,
        page_count=page_count,
    )

    if not task_res.ok or not isinstance(task_res.data, dict):
        session["extracted_data"] = None
        await save_guest_session(sid, session, ttl_hours=ttl_hours)
        return {
            "ok": False,
            "autofill_ok": False,
            "manual_fallback": True,
            "error_category": task_res.error_category or "extraction_unavailable",
            "message": task_res.user_message
            or "We kept your resume file, but could not read details automatically right now. Please enter your details manually.",
            "extracted_summary": None,
            "extracted_data": None,
            "resume_document": {
                "type": "resume",
                "filename": orig_name,
                "url": "",
                "uploaded_at": resume_meta["uploaded_at"],
            },
            "ai_calls_used": session["ai_calls_used"],
            "ai_calls_remaining": max(0, max_ai_calls - session["ai_calls_used"]),
            "session": sanitize_guest_session_for_client(session, max_ai_calls=max_ai_calls),
        }

    extracted = task_res.data
    if extracted.get("is_resume") is False:
        _unlink_temp_resume_meta(resume_meta)
        session["resume_file_meta"] = None
        session["extracted_data"] = None
        await save_guest_session(sid, session, ttl_hours=ttl_hours)
        return {
            "ok": False,
            "autofill_ok": False,
            "manual_fallback": True,
            "error_category": "not_a_resume",
            "message": "This file does not appear to be a resume or CV. Please upload a resume or fill in the form manually.",
            "extracted_summary": None,
            "extracted_data": None,
            "resume_document": None,
            "ai_calls_used": session["ai_calls_used"],
            "ai_calls_remaining": max(0, max_ai_calls - session["ai_calls_used"]),
            "session": sanitize_guest_session_for_client(session, max_ai_calls=max_ai_calls),
        }

    # Build canonicalized extraction payload (in-memory/Redis; also fills empty fields if caller applies)
    ext_personal = extracted.get("personal") or {}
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

    edu_entries = list(extracted.get("education_entries") or [])
    norm_edus = norm_data.get("normalized_education") or []
    for idx, entry in enumerate(edu_entries):
        if isinstance(entry, dict) and idx < len(norm_edus) and isinstance(norm_edus[idx], dict):
            if not entry.get("level") and norm_edus[idx].get("level_label"):
                entry["level"] = norm_edus[idx]["level_label"]

    raw_skills = list(extracted.get("skills") or [])
    canon_skills = list(norm_data.get("canonical_skills") or [])
    norm_skills = structured_profile_service._normalize_skills_input(canon_skills or raw_skills)

    clean_extracted = {
        "personal_info": {
            k: str(ext_personal.get(k) or "").strip()
            for k in ("full_name", "phone", "location", "address", "summary", "linkedin_url", "portfolio_url")
            if str(ext_personal.get(k) or "").strip()
        },
        "education_entries": edu_entries,
        "work_experience_entries": list(extracted.get("work_experience_entries") or []),
        "skills": norm_skills,
        "certifications_trainings": list(extracted.get("certifications_trainings") or []),
        "languages": list(extracted.get("languages") or []),
        "availability": extracted.get("availability") or {},
        "uncertain_fields": list(extracted.get("uncertain_fields") or []),
    }
    if str(ext_personal.get("email") or "").strip():
        clean_extracted["personal_info"]["contact_email"] = str(ext_personal.get("email")).strip()

    has_avail_val = any(
        v not in ("", None, False, [])
        for v in (clean_extracted.get("availability") or {}).values()
    )
    total_items = (
        len(clean_extracted["personal_info"])
        + len(clean_extracted["education_entries"])
        + len(clean_extracted["work_experience_entries"])
        + len(clean_extracted["skills"])
        + len(clean_extracted["certifications_trainings"])
        + len(clean_extracted["languages"])
        + (1 if has_avail_val else 0)
    )
    summary = {
        "has_personal": bool(clean_extracted["personal_info"]),
        "personal_fields_count": len(clean_extracted["personal_info"]),
        "education_count": len(clean_extracted["education_entries"]),
        "experience_count": len(clean_extracted["work_experience_entries"]),
        "skills_count": len(clean_extracted["skills"]),
        "certifications_count": len(clean_extracted["certifications_trainings"]),
        "languages_count": len(clean_extracted["languages"]),
        "has_availability": has_avail_val,
        "total_items": total_items,
    }

    if total_items == 0:
        session["extracted_data"] = None
        await save_guest_session(sid, session, ttl_hours=ttl_hours)
        return {
            "ok": True,
            "autofill_ok": False,
            "manual_fallback": True,
            "error_category": "nothing_extracted",
            "message": "Your resume file is attached, but we couldn't extract details from it. You can fill in the form manually below.",
            "extracted_summary": summary,
            "extracted_data": None,
            "resume_document": {
                "type": "resume",
                "filename": orig_name,
                "url": "",
                "uploaded_at": resume_meta["uploaded_at"],
            },
            "ai_calls_used": session["ai_calls_used"],
            "ai_calls_remaining": max(0, max_ai_calls - session["ai_calls_used"]),
            "session": sanitize_guest_session_for_client(session, max_ai_calls=max_ai_calls),
        }

    session["extracted_data"] = clean_extracted
    await save_guest_session(sid, session, ttl_hours=ttl_hours)

    return {
        "ok": True,
        "autofill_ok": True,
        "manual_fallback": False,
        "error_category": None,
        "message": "Resume uploaded and analyzed.",
        "extracted_summary": summary,
        "extracted_data": clean_extracted,
        "resume_document": {
            "type": "resume",
            "filename": orig_name,
            "url": "",
            "uploaded_at": resume_meta["uploaded_at"],
        },
        "ai_calls_used": session["ai_calls_used"],
        "ai_calls_remaining": max(0, max_ai_calls - session["ai_calls_used"]),
        "session": sanitize_guest_session_for_client(session, max_ai_calls=max_ai_calls),
    }


def sanitize_guest_session_for_client(
    session: Dict[str, Any],
    *,
    max_ai_calls: int = 3,
) -> Dict[str, Any]:
    """Never expose server temp_path or internal scores/weights to the guest client."""
    out = copy.deepcopy(session)
    rm = out.get("resume_file_meta")
    if isinstance(rm, dict):
        out["resume_file_meta"] = {
            "type": rm.get("type", "resume"),
            "filename": rm.get("filename"),
            "size_bytes": rm.get("size_bytes"),
            "uploaded_at": rm.get("uploaded_at"),
        }
    elig = out.get("eligibility_snapshot")
    if isinstance(elig, dict):
        elig_clean = dict(elig)
        elig_clean.pop("internal_score", None)
        elig_clean.pop("threshold_used", None)
        elig_clean.pop("per_criterion_results", None)
        out["eligibility_snapshot"] = elig_clean
    out["ai_calls_remaining"] = max(0, int(max_ai_calls) - int(out.get("ai_calls_used") or 0))
    out["max_ai_calls"] = int(max_ai_calls)
    return out


async def run_guest_recommendations(
    db: AsyncSession,
    sid: str,
    form_snapshot: Optional[Dict[str, Any]],
) -> Dict[str, Any]:
    from app.repositories.job_description_repository import JobDescriptionRepository
    from app.schemas.gemini_schemas import strip_percentages_and_scores

    ttl_hours = await system_config_service.get_guest_session_ttl_hours(db)
    session = await get_guest_session(sid, refresh_ttl_hours=ttl_hours)
    if not session:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Your temporary guest session has expired. Please start again.",
        )

    await enforce_guest_session_rate_limit(sid, "recommendations", limit=15, window_seconds=3600)

    if isinstance(form_snapshot, dict) and form_snapshot:
        session["form_snapshot"] = form_snapshot
    snap = session.get("form_snapshot") or _empty_guest_form_snapshot()
    match_input = structured_profile_to_match_input(snap, followup_answers=[])

    try:
        matching_config = await get_matching_parameters(db)
    except Exception:
        matching_config = get_current_matching_config()

    all_active_jobs = await JobDescriptionRepository.get_all_active(
        db, skip=0, limit=200, include_inactive=False, include_archived=False
    )

    now_utc = datetime.utcnow()
    ranked_candidates: List[Dict[str, Any]] = []
    for job in all_active_jobs:
        job_status = (
            getattr(job, "status", None)
            or ("ACTIVE" if getattr(job, "is_active", True) else "ARCHIVED")
        ).strip().upper()
        if job_status != "ACTIVE" or getattr(job, "is_active", True) is False:
            continue
        closing_at = eligibility_flow_service._to_naive_utc(getattr(job, "closing_at", None))
        if closing_at is not None and now_utc >= closing_at:
            continue
        max_apps = getattr(job, "max_applications", None)
        if max_apps is not None and int(max_apps) > 0:
            submitted_count = await eligibility_flow_service.count_submitted_applications(db, job.id)
            if submitted_count >= int(max_apps):
                continue

        det = evaluate_structured_profile_deterministic(
            snap,
            job,
            followup_answers=[],
            normalized_overlay=None,
            matching_config=matching_config,
        )
        req_rows = evaluate_requirements(
            match_input,
            job,
            normalize=_normalize_skill,
            related_terms=(matching_config or {}).get("related_terms"),
        )
        score = float(det.get("match_percentage") or 0.0)
        matched_skills = list(det.get("matched_skills") or [])
        possible_rows = [r for r in req_rows if r.get("status") == "Possible match"]
        possible_evidence = []
        for pr in possible_rows:
            for ev_item in (pr.get("evidence") or []):
                val = str(ev_item or "").strip()
                if val and val not in possible_evidence:
                    possible_evidence.append(val)

        has_skill_reqs = bool(normalize_requirement_text(getattr(job, "skills_requirements", None)))
        if has_skill_reqs:
            is_suitable = ((len(matched_skills) > 0 or len(possible_rows) > 0) and score >= 25.0) or score >= 55.0
        else:
            is_suitable = score >= 40.0

        if not is_suitable:
            continue

        ranked_candidates.append(
            {
                "job": job,
                "score": score,
                "matched_skills": matched_skills,
                "possible_count": len(possible_rows),
                "possible_evidence": possible_evidence,
                "det": det,
            }
        )

    session["flow_type"] = "general"
    await save_guest_session(sid, session, ttl_hours=ttl_hours)

    if not ranked_candidates:
        return {
            "recommendations": [],
            "empty_message": eligibility_flow_service.NO_SUITABLE_JOBS_MESSAGE,
            "notify_new_openings": False,
            "active_applications_count": 0,
            "max_active_applications": 3,
            "at_application_limit": False,
        }

    ranked_candidates.sort(
        key=lambda item: (
            round(item["score"], 2),
            len(item["matched_skills"]),
            item["possible_count"],
            int(getattr(item["job"], "id", 0) or 0),
        ),
        reverse=True,
    )
    top_items = ranked_candidates[:10]

    ai_reasons_by_job_id: Dict[str, List[str]] = {}
    if session.get("ai_consent_given"):
        profile_summary = {
            "skills": list(match_input.get("skills_list") or []),
            "highest_education_label": match_input.get("highest_educational_attainment") or match_input.get("degree") or "",
            "degree": match_input.get("degree") or "",
            "education_entries": list(match_input.get("education_entries") or []),
            "work_experience_entries": list(match_input.get("work_experiences") or []),
            "years_experience": match_input.get("years_experience") or 0,
            "certifications": [
                c.get("name") if isinstance(c, dict) else str(c)
                for c in (snap.get("certifications_trainings") or [])
            ],
            "languages": [
                l.get("language") if isinstance(l, dict) else str(l)
                for l in (snap.get("languages") or [])
            ],
        }
        jobs_for_gemini = [
            {
                "job_id": str(getattr(it["job"], "job_id", None) or it["job"].id),
                "job_title": it["job"].job_title,
                "department": getattr(it["job"], "department", "") or "",
                "skills_requirements": getattr(it["job"], "skills_requirements", "") or "",
                "experience_requirements": getattr(it["job"], "experience_requirements", "") or "",
                "education_requirements": getattr(it["job"], "education_requirements", "") or "",
                "certifications_requirements": getattr(it["job"], "certifications_requirements", "") or "",
                "matched_skills": it["matched_skills"] or it["possible_evidence"],
            }
            for it in top_items
        ]
        try:
            gem_res = await asyncio.to_thread(
                gemini_service.generate_job_recommendations_reasons,
                profile_summary,
                jobs_for_gemini,
                consent_given=True,
            )
            raw_recs = (gem_res.data or {}).get("recommendations") if gem_res and isinstance(gem_res.data, dict) else []
            for rec in (raw_recs or []):
                if not isinstance(rec, dict):
                    continue
                jid = str(rec.get("job_id") or "").strip()
                cleaned_list = []
                for r_txt in (rec.get("reasons") or [])[:2]:
                    clean_r = strip_percentages_and_scores(str(r_txt or "")).strip()
                    if clean_r:
                        if clean_r[-1] not in ".!?":
                            clean_r = f"{clean_r}."
                        cleaned_list.append(clean_r)
                if jid and cleaned_list:
                    ai_reasons_by_job_id[jid] = cleaned_list[:2]
        except Exception as exc:
            logger.debug("Guest recommendation reason generation fell back to deterministic: %s", exc)

    recommendations_out = []
    for it in top_items:
        job_obj = it["job"]
        job_str_id = str(getattr(job_obj, "job_id", None) or job_obj.id)
        reasons = ai_reasons_by_job_id.get(job_str_id) or eligibility_flow_service._build_plain_fit_reasons_for_job(
            job_obj,
            it["det"],
            it["possible_evidence"],
            match_input,
        )
        recommendations_out.append(
            {
                "job": eligibility_flow_service.serialize_job_for_applicant(job_obj),
                "reasons": reasons[:2],
                "is_saved": False,
            }
        )

    return {
        "recommendations": recommendations_out,
        "empty_message": None,
        "notify_new_openings": False,
        "active_applications_count": 0,
        "max_active_applications": 3,
        "at_application_limit": False,
    }


async def run_guest_eligibility_check(
    db: AsyncSession,
    sid: str,
    job_identifier: str,
    form_snapshot: Dict[str, Any],
    followup_answers: Optional[List[Dict[str, Any]]] = None,
    followup_questions: Optional[List[Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    """
    Execute Soft Eligibility Check for a guest strictly in Redis/memory (zero PostgreSQL rows created).
    """
    ttl_hours = await system_config_service.get_guest_session_ttl_hours(db)
    session = await get_guest_session(sid, refresh_ttl_hours=ttl_hours)
    if not session:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Your temporary guest session has expired. Please start again.",
        )

    await enforce_guest_session_rate_limit(sid, "eligibility", limit=30, window_seconds=3600)

    job = await eligibility_flow_service.resolve_job(db, job_identifier)
    await eligibility_flow_service.check_job_accepting_applications(db, job)

    try:
        matching_config = await get_matching_parameters(db)
    except Exception:
        matching_config = get_current_matching_config()

    threshold_used = await eligibility_flow_service.get_effective_job_threshold(db, job)
    canonical_form = eligibility_flow_service.canonicalize_form_snapshot(form_snapshot)
    augmented_form, norm_answers = eligibility_flow_service._apply_followup_answers_to_snapshot(
        form_snapshot, followup_answers or []
    )
    inputs_hash = eligibility_flow_service.compute_inputs_hash(
        form_snapshot, norm_answers, job, threshold_used
    )

    eval_result = evaluate_structured_profile_deterministic(
        augmented_form,
        job,
        followup_answers=norm_answers,
        normalized_overlay=None,
        matching_config=matching_config,
        threshold_override=threshold_used,
    )

    internal_score = round(float(eval_result.get("match_percentage") or 0.0), 1)
    passed = bool(internal_score >= threshold_used)
    areas = [] if passed else eligibility_flow_service.build_plain_areas_needing_attention(eval_result, job)

    per_criterion_snapshot = {
        "match_percentage": internal_score,
        "skills_score": eval_result.get("skills_score"),
        "experience_score": eval_result.get("experience_score"),
        "education_score": eval_result.get("education_score"),
        "certifications_score": eval_result.get("certifications_score"),
        "completeness_score": eval_result.get("completeness_score"),
        "applied_weights": eval_result.get("applied_weights"),
        "matched_skills": eval_result.get("matched_skills") or [],
        "missing_skills": eval_result.get("missing_skills") or [],
        "requirement_evaluations": eval_result.get("requirement_evaluations") or [],
        "criteria_evaluations": eval_result.get("criteria_evaluations") or {},
        "skills_reason": eval_result.get("skills_reason"),
        "experience_reason": eval_result.get("experience_reason"),
        "education_reason": eval_result.get("education_reason"),
        "certifications_reason": eval_result.get("certifications_reason"),
        "experience_gaps": eval_result.get("experience_gaps"),
        "required_degree": eval_result.get("required_degree"),
        "candidate_degree": eval_result.get("candidate_degree"),
        "required_certifications": eval_result.get("required_certifications"),
        "candidate_certifications": eval_result.get("candidate_certifications"),
        "ai_summary": eval_result.get("ai_summary"),
        "strengths": eval_result.get("strengths") or [],
        "weaknesses": eval_result.get("weaknesses") or [],
        "recommendations": eval_result.get("recommendations") or [],
    }

    prev_attempt = int((session.get("eligibility_snapshot") or {}).get("attempt_number") or 0)
    attempt_number = prev_attempt + 1

    elig_snapshot = {
        "job_pk": job.id,
        "job_id": str(getattr(job, "job_id", None) or job.id),
        "inputs_hash": inputs_hash,
        "attempt_number": attempt_number,
        "passed": passed,
        "status": "PASSED" if passed else "BELOW_THRESHOLD",
        "internal_score": internal_score,
        "threshold_used": threshold_used,
        "per_criterion_results": per_criterion_snapshot,
        "areas_needing_attention": areas,
        "evaluated_at": datetime.utcnow().isoformat() + "Z",
    }

    session["selected_job_id"] = str(getattr(job, "job_id", None) or job.id)
    session["form_snapshot"] = canonical_form
    session["followup_questions"] = list(followup_questions or [])
    session["followup_answers"] = norm_answers
    session["eligibility_snapshot"] = elig_snapshot
    session["acknowledged_below_minimum"] = False
    session["acknowledged_at"] = None
    await save_guest_session(sid, session, ttl_hours=ttl_hours)

    return {
        "evaluation_id": 0,
        "inputs_hash": inputs_hash,
        "attempt_number": attempt_number,
        "passed": passed,
        "status": elig_snapshot["status"],
        "neutral_message": None if passed else eligibility_flow_service.NEUTRAL_BELOW_MESSAGE,
        "areas_needing_attention": areas,
        "requires_acknowledgement": not passed,
        "confirmation_prompt": None if passed else eligibility_flow_service.SUBMIT_ANYWAY_CONFIRMATION,
        "choices": (
            ["continue_to_submit"]
            if passed
            else ["review_answers", "submit_anyway", "see_other_positions"]
        ),
    }


async def acknowledge_guest_below_threshold(
    db: AsyncSession,
    sid: str,
    inputs_hash: str,
) -> Dict[str, Any]:
    ttl_hours = await system_config_service.get_guest_session_ttl_hours(db)
    session = await get_guest_session(sid, refresh_ttl_hours=ttl_hours)
    if not session:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Your temporary guest session has expired. Please start again.",
        )

    elig = session.get("eligibility_snapshot")
    if not isinstance(elig, dict) or not elig.get("inputs_hash"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Please run the eligibility check before confirming submission.",
        )

    if (inputs_hash or "").strip() != str(elig.get("inputs_hash") or "").strip():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Your details changed after the eligibility check. Please run the check again.",
        )

    now_iso = datetime.utcnow().isoformat() + "Z"
    session["acknowledged_below_minimum"] = True
    session["acknowledged_at"] = now_iso
    await save_guest_session(sid, session, ttl_hours=ttl_hours)

    return {
        "evaluation_id": 0,
        "inputs_hash": elig["inputs_hash"],
        "acknowledged_below_minimum": True,
        "acknowledged_at": now_iso,
    }


def _is_non_empty(val: Any) -> bool:
    if val is None:
        return False
    if isinstance(val, str):
        return bool(val.strip())
    if isinstance(val, (list, tuple, set)):
        return len(val) > 0
    if isinstance(val, dict):
        return any(_is_non_empty(v) for v in val.values())
    return True


def _canonical_cmp(val: Any) -> str:
    return json.dumps(val, sort_keys=True, default=str)


def build_profile_comparison(
    existing_profile_dict: Dict[str, Any],
    guest_form_snapshot: Dict[str, Any],
    account_email: str,
    *,
    profile_updated_at: Optional[datetime] = None,
) -> Dict[str, Any]:
    """
    Compare an authenticated user's existing ApplicantProfile against the newly
    attached guest form snapshot field by field.
    Account email NEVER changes; it always remains `account_email`.
    """
    saved_pi = dict(existing_profile_dict.get("personal_info") or {})
    guest_pi = dict((guest_form_snapshot or {}).get("personal_info") or {})

    # Determine whether the user truly had a saved profile prior to attach
    has_saved_data = any([
        _is_non_empty(saved_pi.get("phone")),
        _is_non_empty(saved_pi.get("location")),
        _is_non_empty(saved_pi.get("address")),
        _is_non_empty(saved_pi.get("summary")),
        _is_non_empty(saved_pi.get("linkedin_url")),
        _is_non_empty(saved_pi.get("portfolio_url")),
        _is_non_empty(existing_profile_dict.get("education_entries")),
        _is_non_empty(existing_profile_dict.get("work_experience_entries")),
        _is_non_empty(existing_profile_dict.get("skills")),
        _is_non_empty(existing_profile_dict.get("certifications_trainings")),
        _is_non_empty(existing_profile_dict.get("languages")),
        _is_non_empty(existing_profile_dict.get("availability")),
        profile_updated_at is not None and _is_non_empty(saved_pi.get("full_name")),
    ])

    comparisons: List[Dict[str, Any]] = []
    personal_specs = [
        ("personal.full_name", "Full Name", "full_name"),
        ("personal.phone", "Phone Number", "phone"),
        ("personal.location", "Location / City", "location"),
        ("personal.address", "Street Address", "address"),
        ("personal.summary", "Professional Summary", "summary"),
        ("personal.linkedin_url", "LinkedIn URL", "linkedin_url"),
        ("personal.portfolio_url", "Portfolio / Website", "portfolio_url"),
    ]
    for fkey, label, pi_key in personal_specs:
        s_val = str(saved_pi.get(pi_key) or "").strip()
        g_val = str(guest_pi.get(pi_key) or "").strip()
        is_diff = s_val != g_val and (_is_non_empty(s_val) or _is_non_empty(g_val))
        comparisons.append({
            "key": fkey,
            "label": label,
            "kind": "scalar",
            "saved_value": s_val,
            "guest_value": g_val,
            "is_different": is_diff,
            "default_choice": "keep_saved" if _is_non_empty(s_val) else "use_new",
        })

    list_specs = [
        ("education_entries", "Education", "list"),
        ("work_experience_entries", "Work Experience", "list"),
        ("skills", "Skills", "list"),
        ("certifications_trainings", "Certifications & Trainings", "list"),
        ("languages", "Languages", "list"),
        ("availability", "Availability", "object"),
        ("expected_salary", "Expected Salary", "object"),
    ]
    for fkey, label, kind in list_specs:
        s_val = existing_profile_dict.get(fkey)
        g_val = (guest_form_snapshot or {}).get(fkey)
        if kind == "list":
            s_norm = list(s_val or [])
            g_norm = list(g_val or [])
        else:
            s_norm = dict(s_val or {})
            g_norm = dict(g_val or {})
        is_diff = _canonical_cmp(s_norm) != _canonical_cmp(g_norm) and (_is_non_empty(s_norm) or _is_non_empty(g_norm))
        comparisons.append({
            "key": fkey,
            "label": label,
            "kind": kind,
            "saved_value": s_norm,
            "guest_value": g_norm,
            "is_different": is_diff,
            "default_choice": "keep_saved" if _is_non_empty(s_norm) else "use_new",
        })

    has_differences = any(c["is_different"] for c in comparisons)
    return {
        "has_existing_profile": has_saved_data,
        "has_differences": bool(has_saved_data and has_differences),
        "account_email": account_email,
        "fields": comparisons,
    }


def _parse_iso_dt(raw: Any) -> Optional[datetime]:
    if not raw:
        return None
    if isinstance(raw, datetime):
        return raw.replace(tzinfo=None) if raw.tzinfo else raw
    try:
        dt = datetime.fromisoformat(str(raw).replace("Z", "+00:00"))
        return dt.astimezone(timezone.utc).replace(tzinfo=None) if dt.tzinfo else dt
    except Exception:
        return None


async def _promote_guest_temp_resume(resume_meta: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    """Move a guest temporary resume file into durable application storage and delete the temp copy."""
    if not isinstance(resume_meta, dict):
        return None
    tmp_path = str(resume_meta.get("temp_path") or "").strip()
    orig_name = str(resume_meta.get("filename") or "resume.pdf")
    if tmp_path and os.path.isfile(tmp_path):
        try:
            with open(tmp_path, "rb") as fh:
                file_bytes = fh.read()
            url, storage_path = await structured_profile_service._store_uploaded_document(
                file_bytes, orig_name
            )
            return {
                "type": "resume",
                "filename": orig_name,
                "url": url,
                "storage_path": storage_path,
                "uploaded_at": resume_meta.get("uploaded_at") or (datetime.utcnow().isoformat() + "Z"),
            }
        finally:
            _unlink_temp_resume_meta(resume_meta)
    if resume_meta.get("url"):
        return {
            "type": "resume",
            "filename": orig_name,
            "url": resume_meta.get("url"),
            "storage_path": resume_meta.get("storage_path"),
            "uploaded_at": resume_meta.get("uploaded_at"),
        }
    return None


async def serialize_draft_response(
    db: AsyncSession,
    draft: ApplicationDraft,
    *,
    user_id: int,
    account_email: str,
    profile_comparison: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    job_obj = None
    if draft.job_id is not None:
        job_obj = await eligibility_flow_service.resolve_job(db, draft.job_id)

    from app.repositories.job_application_repository import JobApplicationRepository
    max_active = await system_config_service.get_max_active_applications(db)
    cand_apps = await JobApplicationRepository.get_by_user_id(db, user_id, fallback_email=account_email)
    active_apps = [a for a in cand_apps if is_application_active(getattr(a, "status", None))]

    already_applied = False
    reapplication_cooldown = None
    if job_obj is not None:
        existing_active = await job_application_service.check_duplicate(
            db, job_obj.id, account_email or "", user_id=user_id
        )
        already_applied = existing_active is not None
        if not already_applied:
            reapplication_cooldown = await job_application_service.get_not_selected_cooldown_status(
                db,
                job_obj.id,
                user_id=user_id,
                candidate_email=account_email,
                job_title=job_obj.job_title,
            )

    elig = copy.deepcopy(draft.eligibility_snapshot) if isinstance(draft.eligibility_snapshot, dict) else None
    if isinstance(elig, dict):
        elig.pop("internal_score", None)
        elig.pop("threshold_used", None)
        elig.pop("per_criterion_results", None)

    return {
        "id": draft.id,
        "user_id": draft.user_id,
        "job_id": str(getattr(job_obj, "job_id", None) or draft.job_id) if draft.job_id else None,
        "job_pk": draft.job_id,
        "job": eligibility_flow_service.serialize_job_for_applicant(job_obj) if job_obj else None,
        "status": draft.status,
        "flow_type": draft.flow_type,
        "account_email": account_email,
        "form_snapshot": draft.form_snapshot or _empty_guest_form_snapshot(),
        "extracted_data": draft.extracted_data,
        "field_sources": draft.field_sources or {},
        "uncertain_fields": draft.uncertain_fields or [],
        "resume_file_meta": draft.resume_file_meta,
        "followup_questions": draft.followup_questions or [],
        "followup_answers": draft.followup_answers or [],
        "eligibility_snapshot": elig,
        "eligibility_evaluation_id": draft.eligibility_evaluation_id,
        "eligibility_inputs_hash": draft.eligibility_inputs_hash,
        "acknowledged_below_minimum": bool(draft.acknowledged_below_minimum),
        "acknowledged_at": draft.acknowledged_at.isoformat() if draft.acknowledged_at else None,
        "ai_consent_given": bool(draft.ai_consent_given),
        "ai_consent_at": draft.ai_consent_at.isoformat() if draft.ai_consent_at else None,
        "already_applied": already_applied,
        "reapplication_cooldown": reapplication_cooldown,
        "active_applications_count": len(active_apps),
        "max_active_applications": max_active,
        "at_application_limit": len(active_apps) >= max_active,
        "profile_comparison": profile_comparison,
        "created_at": draft.created_at.isoformat() if draft.created_at else None,
        "updated_at": draft.updated_at.isoformat() if draft.updated_at else None,
    }


async def attach_guest_session_to_account(
    db: AsyncSession,
    sid: Optional[str],
    *,
    user_id: int,
    account_email: str,
) -> Dict[str, Any]:
    """
    Attach a valid guest session to an authenticated CANDIDATE account:
    1. Atomically pop & invalidate the guest session so it cannot be reused.
    2. Never overwrite an existing ApplicantProfile silently.
    3. Transfer guest AI consent timestamp if granted and user hasn't consented yet.
    4. Promote temp resume file into durable storage and delete temp file.
    5. Force `personal_info.contact_email = account_email`.
    6. Create or update the single DRAFT for (user_id, job_id) — never auto-submitted.
    """
    session = await pop_and_invalidate_guest_session(sid)
    if not session:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No active guest session found to attach, or it has already expired.",
        )

    profile = await structured_profile_service.get_or_create_profile(db, user_id)
    existing_profile_dict = await structured_profile_service.serialize_profile(db, profile)

    guest_consent = bool(session.get("ai_consent_given"))
    guest_consent_dt = _parse_iso_dt(session.get("ai_consent_at"))
    if guest_consent and guest_consent_dt and (not profile.ai_consent_given or profile.ai_consent_at is None):
        profile.ai_consent_given = True
        profile.ai_consent_at = guest_consent_dt
        profile.ai_consent_version = str(session.get("ai_consent_version") or "guest-v1")
        profile.updated_at = datetime.utcnow()

    promoted_resume = await _promote_guest_temp_resume(session.get("resume_file_meta"))

    raw_snap = copy.deepcopy(session.get("form_snapshot") or _empty_guest_form_snapshot())
    pi = dict(raw_snap.get("personal_info") or {})
    resume_email_detected = str(pi.get("contact_email") or "").strip() or None
    # Login identity decides account email — never overwrite with resume email
    pi["contact_email"] = account_email
    raw_snap["personal_info"] = pi

    docs = list(raw_snap.get("documents") or [])
    if promoted_resume:
        docs = [d for d in docs if isinstance(d, dict) and d.get("type") != "resume"]
        docs.insert(0, promoted_resume)
    raw_snap["documents"] = docs

    selected_job_identifier = session.get("selected_job_id")
    job_pk: Optional[int] = None
    if selected_job_identifier:
        job_obj = await eligibility_flow_service.resolve_job(db, selected_job_identifier)
        if job_obj:
            job_pk = job_obj.id

    comparison = build_profile_comparison(
        existing_profile_dict,
        raw_snap,
        account_email,
        profile_updated_at=profile.draft_updated_at,
    )

    # Duplicate draft guard: at most one DRAFT per (user_id, job_id)
    draft: Optional[ApplicationDraft] = None
    if job_pk is not None:
        res = await db.execute(
            select(ApplicationDraft).where(
                ApplicationDraft.user_id == user_id,
                ApplicationDraft.job_id == job_pk,
                ApplicationDraft.status == "DRAFT",
            )
        )
        draft = res.scalar_one_or_none()
    else:
        res = await db.execute(
            select(ApplicationDraft)
            .where(
                ApplicationDraft.user_id == user_id,
                ApplicationDraft.job_id.is_(None),
                ApplicationDraft.status == "DRAFT",
            )
            .order_by(ApplicationDraft.updated_at.desc())
            .limit(1)
        )
        draft = res.scalar_one_or_none()

    elig_snap = session.get("eligibility_snapshot")
    elig_hash = elig_snap.get("inputs_hash") if isinstance(elig_snap, dict) else None
    ack_bool = bool(session.get("acknowledged_below_minimum"))
    ack_dt = _parse_iso_dt(session.get("acknowledged_at")) if ack_bool else None

    if promoted_resume and resume_email_detected and resume_email_detected.lower() != account_email.lower():
        promoted_resume["resume_email"] = resume_email_detected

    if draft is None:
        draft = ApplicationDraft(
            user_id=user_id,
            job_id=job_pk,
            status="DRAFT",
            flow_type=str(session.get("flow_type") or ("specific_job" if job_pk else "general")),
            form_snapshot=raw_snap,
            extracted_data=session.get("extracted_data"),
            field_sources=session.get("field_sources") or {},
            uncertain_fields=session.get("uncertain_fields") or [],
            resume_file_meta=promoted_resume,
            followup_questions=session.get("followup_questions") or [],
            followup_answers=session.get("followup_answers") or [],
            eligibility_snapshot=elig_snap,
            eligibility_evaluation_id=None,
            eligibility_inputs_hash=elig_hash,
            acknowledged_below_minimum=ack_bool,
            acknowledged_at=ack_dt,
            ai_consent_given=guest_consent,
            ai_consent_at=guest_consent_dt,
            ai_consent_version=str(session.get("ai_consent_version") or "guest-v1"),
        )
        db.add(draft)
    else:
        draft.flow_type = str(session.get("flow_type") or draft.flow_type)
        draft.form_snapshot = raw_snap
        draft.extracted_data = session.get("extracted_data")
        draft.field_sources = session.get("field_sources") or {}
        draft.uncertain_fields = session.get("uncertain_fields") or []
        if promoted_resume:
            draft.resume_file_meta = promoted_resume
        draft.followup_questions = session.get("followup_questions") or []
        draft.followup_answers = session.get("followup_answers") or []
        draft.eligibility_snapshot = elig_snap
        draft.eligibility_evaluation_id = None
        draft.eligibility_inputs_hash = elig_hash
        draft.acknowledged_below_minimum = ack_bool
        draft.acknowledged_at = ack_dt
        draft.ai_consent_given = guest_consent or draft.ai_consent_given
        draft.ai_consent_at = guest_consent_dt or draft.ai_consent_at
        draft.updated_at = datetime.utcnow()

    await db.commit()
    await db.refresh(draft)

    return await serialize_draft_response(
        db,
        draft,
        user_id=user_id,
        account_email=account_email,
        profile_comparison=comparison,
    )


async def get_draft_for_user(
    db: AsyncSession,
    draft_id: int,
    user_id: int,
) -> ApplicationDraft:
    res = await db.execute(select(ApplicationDraft).where(ApplicationDraft.id == draft_id))
    draft = res.scalar_one_or_none()
    if not draft:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Draft not found.")
    if int(draft.user_id) != int(user_id):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")
    return draft


async def update_draft_for_user(
    db: AsyncSession,
    *,
    draft_id: int,
    user_id: int,
    account_email: str,
    form_snapshot: Optional[Dict[str, Any]] = None,
    followup_answers: Optional[List[Dict[str, Any]]] = None,
    followup_questions: Optional[List[Dict[str, Any]]] = None,
    field_sources: Optional[Dict[str, Any]] = None,
    uncertain_fields: Optional[List[str]] = None,
    job_id: Optional[str] = None,
    save_to_profile: bool = False,
    discard_extracted_data: bool = False,
) -> Dict[str, Any]:
    draft = await get_draft_for_user(db, draft_id, user_id)
    if draft.status != "DRAFT":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="This draft has already been finalized.")

    if discard_extracted_data:
        draft.extracted_data = None

    if job_id:
        job_obj = await eligibility_flow_service.resolve_job(db, job_id)
        if job_obj:
            draft.job_id = job_obj.id

    if isinstance(form_snapshot, dict):
        snap = copy.deepcopy(form_snapshot)
        pi = dict(snap.get("personal_info") or {})
        pi["contact_email"] = account_email
        snap["personal_info"] = pi
        if draft.resume_file_meta and isinstance(draft.resume_file_meta, dict) and draft.resume_file_meta.get("url"):
            docs = [d for d in (snap.get("documents") or []) if isinstance(d, dict) and d.get("type") != "resume"]
            docs.insert(0, draft.resume_file_meta)
            snap["documents"] = docs
        draft.form_snapshot = snap

    if followup_answers is not None:
        draft.followup_answers = list(followup_answers)
    if followup_questions is not None:
        draft.followup_questions = list(followup_questions)
    if field_sources is not None:
        draft.field_sources = dict(field_sources)
    if uncertain_fields is not None:
        draft.uncertain_fields = list(uncertain_fields)

    # Reset stale acknowledgement if form inputs changed relative to existing hash
    if draft.job_id is not None and draft.eligibility_inputs_hash:
        job_obj = await eligibility_flow_service.resolve_job(db, draft.job_id)
        if job_obj:
            thr = await eligibility_flow_service.get_effective_job_threshold(db, job_obj)
            new_hash = eligibility_flow_service.compute_inputs_hash(
                draft.form_snapshot or {}, draft.followup_answers or [], job_obj, thr
            )
            if new_hash != draft.eligibility_inputs_hash:
                draft.eligibility_evaluation_id = None
                draft.acknowledged_below_minimum = False
                draft.acknowledged_at = None

    if save_to_profile and isinstance(draft.form_snapshot, dict):
        upsert_payload = {
            k: draft.form_snapshot.get(k)
            for k in (
                "personal_info",
                "education_entries",
                "work_experience_entries",
                "skills",
                "certifications_trainings",
                "languages",
                "availability",
                "expected_salary",
            )
            if draft.form_snapshot.get(k) is not None
        }
        if upsert_payload:
            await structured_profile_service.upsert_profile(db, user_id, upsert_payload)

    draft.updated_at = datetime.utcnow()
    await db.commit()
    await db.refresh(draft)

    profile = await structured_profile_service.get_or_create_profile(db, user_id)
    existing_profile_dict = await structured_profile_service.serialize_profile(db, profile)
    comp = build_profile_comparison(
        existing_profile_dict,
        draft.form_snapshot or {},
        account_email,
        profile_updated_at=profile.draft_updated_at,
    )
    return await serialize_draft_response(
        db,
        draft,
        user_id=user_id,
        account_email=account_email,
        profile_comparison=comp,
    )


async def _ensure_draft_eligibility_evaluation(
    db: AsyncSession,
    draft: ApplicationDraft,
    job: JobDescription,
    *,
    user_id: int,
    account_email: str,
) -> Tuple[EligibilityEvaluation, bool]:
    """
    Ensure a DB `EligibilityEvaluation` exists matching the draft's current canonical `form_snapshot`
    and `followup_answers`.
    Returns `(evaluation, newly_rechecked_below_threshold)`.
    """
    threshold_used = await eligibility_flow_service.get_effective_job_threshold(db, job)
    snap = copy.deepcopy(draft.form_snapshot or _empty_guest_form_snapshot())
    pi = dict(snap.get("personal_info") or {})
    pi["contact_email"] = account_email
    snap["personal_info"] = pi
    answers = list(draft.followup_answers or [])
    questions = list(draft.followup_questions or [])

    expected_hash = eligibility_flow_service.compute_inputs_hash(snap, answers, job, threshold_used)

    # 1. Existing DB evaluation with matching hash & job
    if draft.eligibility_evaluation_id:
        res = await db.execute(
            select(EligibilityEvaluation).where(EligibilityEvaluation.id == draft.eligibility_evaluation_id)
        )
        ev = res.scalar_one_or_none()
        if (
            ev
            and int(ev.job_id) == int(job.id)
            and int(ev.user_id or user_id) == int(user_id)
            and ev.inputs_hash == expected_hash
            and ev.application_id is None
        ):
            return ev, False

    # 2. Guest evaluation snapshot carried over with identical hash -> materialize DB row now
    guest_elig = draft.eligibility_snapshot if isinstance(draft.eligibility_snapshot, dict) else None
    if (
        guest_elig
        and guest_elig.get("inputs_hash") == expected_hash
        and int(guest_elig.get("job_pk") or 0) == int(job.id)
    ):
        canonical_form = eligibility_flow_service.canonicalize_form_snapshot(snap)
        _, norm_answers = eligibility_flow_service._apply_followup_answers_to_snapshot(snap, answers)
        passed = bool(guest_elig.get("passed"))
        ack_ok = bool(draft.acknowledged_below_minimum and draft.acknowledged_at is not None) if not passed else False
        ack_at = draft.acknowledged_at if ack_ok else None

        ev = EligibilityEvaluation(
            user_id=user_id,
            job_id=job.id,
            inputs_hash=expected_hash,
            attempt_number=int(guest_elig.get("attempt_number") or 1),
            per_criterion_results=guest_elig.get("per_criterion_results") or {},
            internal_score=float(guest_elig.get("internal_score") or 0.0),
            threshold_used=float(guest_elig.get("threshold_used") or threshold_used),
            passed=passed,
            status="PASSED" if passed else "BELOW_THRESHOLD",
            acknowledged_below_minimum=ack_ok,
            acknowledged_at=ack_at,
            form_snapshot=canonical_form,
            followup_questions=questions,
            followup_answers=norm_answers,
            areas_needing_attention=list(guest_elig.get("areas_needing_attention") or []),
            candidate_name=str(pi.get("full_name") or "").strip() or None,
            candidate_email=account_email,
        )
        db.add(ev)
        await db.commit()
        await db.refresh(ev)

        draft.eligibility_evaluation_id = ev.id
        draft.eligibility_inputs_hash = ev.inputs_hash
        await db.commit()
        await db.refresh(draft)
        return ev, False

    # 3. Inputs changed (e.g. merged with saved profile or edited after attach) -> run fresh check!
    fresh = await eligibility_flow_service.run_eligibility_check(
        db,
        user_id=user_id,
        account_email=account_email,
        job_identifier=job.id,
        form_snapshot=snap,
        followup_answers=answers,
        followup_questions=questions,
    )
    ev_res = await db.execute(
        select(EligibilityEvaluation).where(EligibilityEvaluation.id == int(fresh["evaluation_id"]))
    )
    ev = ev_res.scalar_one()

    draft.eligibility_evaluation_id = ev.id
    draft.eligibility_inputs_hash = ev.inputs_hash
    draft.acknowledged_below_minimum = False
    draft.acknowledged_at = None
    draft.eligibility_snapshot = {
        "job_pk": job.id,
        "job_id": str(getattr(job, "job_id", None) or job.id),
        "inputs_hash": ev.inputs_hash,
        "attempt_number": ev.attempt_number,
        "passed": ev.passed,
        "status": ev.status,
        "areas_needing_attention": list(ev.areas_needing_attention or []),
        "neutral_message": fresh.get("neutral_message"),
        "confirmation_prompt": fresh.get("confirmation_prompt"),
    }
    await db.commit()
    await db.refresh(draft)
    return ev, (not ev.passed)


async def acknowledge_draft_below_threshold(
    db: AsyncSession,
    *,
    draft_id: int,
    user_id: int,
    account_email: str,
    inputs_hash: Optional[str] = None,
) -> Dict[str, Any]:
    draft = await get_draft_for_user(db, draft_id, user_id)
    if draft.job_id is None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Please choose a job first.")
    job = await eligibility_flow_service.resolve_job(db, draft.job_id)
    await eligibility_flow_service.check_job_accepting_applications(db, job)

    ev, _ = await _ensure_draft_eligibility_evaluation(
        db, draft, job, user_id=user_id, account_email=account_email
    )
    target_hash = (inputs_hash or ev.inputs_hash).strip()
    ack = await eligibility_flow_service.acknowledge_below_threshold_evaluation(
        db,
        user_id=user_id,
        account_email=account_email,
        evaluation_id=ev.id,
        inputs_hash=target_hash,
    )
    draft.acknowledged_below_minimum = True
    draft.acknowledged_at = ack["acknowledged_at"]
    await db.commit()
    return ack


async def send_application_draft(
    db: AsyncSession,
    *,
    draft_id: int,
    user_id: int,
    account_email: str,
) -> Dict[str, Any]:
    """
    Re-validate every requirement server-side and send the attached draft as a real JobApplication:
    - Account active (not deactivated/anonymized)
    - Job still ACTIVE, not closed/expired, not full (keeps draft if closed/full!)
    - Duplicate guard (no existing active application for this job)
    - 3-active-application limit
    - Eligibility check inputs_hash match & below-minimum acknowledgement if below threshold
    """
    user_res = await db.execute(select(User).where(User.id == user_id))
    user = user_res.scalar_one_or_none()
    if not user or getattr(user, "is_deactivated", False) or getattr(user, "is_anonymized", False):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This account is deactivated and cannot submit applications.",
        )

    draft = await get_draft_for_user(db, draft_id, user_id)
    if draft.status != "DRAFT":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="This draft has already been submitted.")
    if draft.job_id is None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Please select a position before sending.")

    job = await eligibility_flow_service.resolve_job(db, draft.job_id)
    if not job:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "JOB_CLOSED",
                "message": "This position is no longer available. Your draft has been kept so you can choose another position.",
                "draft_kept": True,
            },
        )

    try:
        await eligibility_flow_service.check_job_accepting_applications(db, job)
    except HTTPException as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "JOB_FULL" if "maximum" in str(exc.detail).lower() or "full" in str(exc.detail).lower() else "JOB_CLOSED",
                "message": str(exc.detail),
                "draft_kept": True,
            },
        )

    from app.repositories.job_application_repository import JobApplicationRepository
    existing_app = await job_application_service.check_duplicate(
        db, job.id, account_email or "", user_id=user_id
    )
    if existing_app is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "ALREADY_APPLIED",
                "message": "You already have an active application for this position.",
                "draft_kept": True,
            },
        )

    cooldown_info = await job_application_service.get_not_selected_cooldown_status(
        db,
        job.id,
        user_id=user_id,
        candidate_email=account_email,
        job_title=job.job_title,
    )
    if cooldown_info is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                **cooldown_info,
                "draft_kept": True,
            },
        )

    max_active = await system_config_service.get_max_active_applications(db)
    cand_apps = await JobApplicationRepository.get_by_user_id(db, user_id, fallback_email=account_email)
    active_apps = [a for a in cand_apps if is_application_active(getattr(a, "status", None))]
    if len(active_apps) >= max_active:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "ACTIVE_LIMIT_REACHED",
                "message": f"You already have {len(active_apps)} active applications (maximum: {max_active}). Your draft has been kept.",
                "draft_kept": True,
            },
        )

    if bool(getattr(job, "require_resume_upload", False)) and not eligibility_flow_service.has_valid_attached_resume(
        form_snapshot=draft.form_snapshot,
        resume_file_meta=draft.resume_file_meta,
    ):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "code": "RESUME_REQUIRED",
                "message": "This position requires a resume/CV upload. Please upload your resume before sending your application.",
                "draft_kept": True,
            },
        )

    ev, newly_rechecked_below = await _ensure_draft_eligibility_evaluation(
        db, draft, job, user_id=user_id, account_email=account_email
    )

    if newly_rechecked_below or (not ev.passed and (not ev.acknowledged_below_minimum or ev.acknowledged_at is None)):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "ELIGIBILITY_RECHECK_REQUIRED" if newly_rechecked_below else "BELOW_THRESHOLD_ACK_REQUIRED",
                "message": (
                    "Your updated details were re-checked and do not meet the minimum requirements for this position. Please confirm if you still want to submit."
                    if newly_rechecked_below
                    else "Please confirm that you want to submit below the minimum requirements."
                ),
                "evaluation": {
                    "evaluation_id": ev.id,
                    "inputs_hash": ev.inputs_hash,
                    "attempt_number": ev.attempt_number,
                    "passed": ev.passed,
                    "status": ev.status,
                    "neutral_message": eligibility_flow_service.NEUTRAL_BELOW_MESSAGE,
                    "areas_needing_attention": list(ev.areas_needing_attention or []),
                    "requires_acknowledgement": True,
                    "confirmation_prompt": eligibility_flow_service.SUBMIT_ANYWAY_CONFIRMATION,
                    "choices": ["review_answers", "submit_anyway", "see_other_positions"],
                },
                "draft_kept": True,
            },
        )

    snap = copy.deepcopy(draft.form_snapshot or _empty_guest_form_snapshot())
    pi = dict(snap.get("personal_info") or {})
    pi["contact_email"] = account_email
    snap["personal_info"] = pi

    cand_name = str(pi.get("full_name") or getattr(user, "fullname", "") or account_email.split("@")[0]).strip()
    resume_meta = draft.resume_file_meta if isinstance(draft.resume_file_meta, dict) else {}
    resume_url = str(resume_meta.get("url") or "").strip() or None
    if not resume_url:
        for d in (snap.get("documents") or []):
            if isinstance(d, dict) and d.get("type") == "resume" and d.get("url"):
                resume_url = str(d["url"]).strip()
                break

    app_in = JobApplicationCreate(
        job_id=str(getattr(job, "job_id", None) or job.id),
        user_id=user_id,
        applicant_id=user_id,
        candidate_name=cand_name,
        candidate_email=account_email,
        contact_email=account_email,
        resume_email=resume_meta.get("resume_email"),
        phone=str(pi.get("phone") or "").strip() or None,
        location=str(pi.get("location") or "").strip() or None,
        resume_url=resume_url,
        source="Online",
        form_snapshot=snap,
        field_sources=draft.field_sources or {},
        followup_questions=draft.followup_questions or [],
        followup_answers=ev.followup_answers or draft.followup_answers or [],
        clarification_responses=ev.followup_answers or draft.followup_answers or [],
        eligibility_evaluation_id=ev.id,
        eligibility_inputs_hash=ev.inputs_hash,
    )

    created_app = await job_application_service.create_job_application(
        db,
        app_in,
        job.id,
        duplicate_policy="block",
        current_user={"id": user_id, "sub": account_email, "email": account_email, "role": "CANDIDATE"},
    )

    draft.status = "SUBMITTED"
    draft.updated_at = datetime.utcnow()
    await db.commit()
    await invalidate_application_dashboard_caches(created_app.id if created_app else None)

    return eligibility_flow_service.sanitize_application_for_applicant(created_app)
