from fastapi.logger import logger
import os
import re
import asyncio
import threading
import requests
from dotenv import load_dotenv
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo
from typing import List, Optional, Union
from sqlalchemy.ext.asyncio import AsyncSession

load_dotenv()

from app.schemas.interview_schema import (
    CandidateRescheduleSchema,
    InterviewCreateSchema,
    InterviewUpdateSchema,
)
from app.repositories.interview_repository import InterviewRepository
from app.services.google_calendar_service import (
    create_real_google_event,
    update_real_google_event,
    delete_real_google_event,
    query_freebusy,
    get_real_google_events,
    get_all_calendars_google_events,
    invalidate_google_calendar_cache,
    GoogleCalendarRateLimitError,
    GoogleCalendarTimeoutError,
    _is_rate_limit_error,
    _is_timeout_error,
)
from app.services import email_service
from app.services.interview_details import (
    validate_interview_details,
    details_for_interview,
    interview_details_text,
    manila_time,
    detect_meeting_platform,
    resolve_meeting_platform,
)

_MANILA_TZ = ZoneInfo("Asia/Manila")


def _now_manila_naive() -> datetime:
    """Return current local Asia/Manila wall-clock time as a naive datetime matching DB timestamps."""
    return datetime.now(_MANILA_TZ).replace(tzinfo=None)


async def _invalidate_interview_caches(application_id: Optional[int] = None) -> None:
    """
    Invalidate all interview, calendar, and application caches BEFORE broadcasting
    WebSocket notifications so clients refetching on the WS event never receive stale data.
    """
    try:
        from app.utils.cache import clear_cache_pattern, invalidate_application_dashboard_caches
        await clear_cache_pattern("app_interviews")
        await clear_cache_pattern("cand_interviews")
        await clear_cache_pattern("calendar_events")
        await clear_cache_pattern("interviews:")
        await invalidate_application_dashboard_caches(application_id)
    except Exception as cache_err:
        logger.debug(f"Could not clear interview caches: {cache_err}")


def _populate_candidate_info(interview, app_override=None, interviewer_override=None):
    """Helper to attach candidate details and interviewer info to the interview model."""
    app = interview.__dict__.get("job_application") if hasattr(interview, "__dict__") else None
    if app is None:
        app = app_override
    if app is None:
        try:
            app = getattr(interview, "job_application", None)
        except Exception:
            app = None
    if app:
        setattr(interview, "candidate_user_id", getattr(app, "user_id", None))
        setattr(interview, "candidate_name", getattr(app, "candidate_name", None))
        setattr(interview, "candidate_email", getattr(app, "candidate_email", None))
        setattr(interview, "candidate_phone", getattr(app, "phone", None))
        setattr(interview, "candidate_resume_url", getattr(app, "resume_url", None))
        real_job_title = None
        try:
            app_dict = getattr(app, "__dict__", {})
            if "job" in app_dict and app_dict["job"] is not None:
                real_job_title = getattr(app_dict["job"], "job_title", None)
            elif hasattr(app, "job"):
                try:
                    if app.job:
                        real_job_title = getattr(app.job, "job_title", None)
                except Exception:
                    pass
        except Exception:
            pass
        if not real_job_title:
            real_job_title = getattr(app, "job_title", None)
        setattr(interview, "job_title", real_job_title)
        setattr(interview, "job_id", getattr(app, "job_id", None) or getattr(app, "job_description_id", None))

    interviewer = interview.__dict__.get("interviewer") if hasattr(interview, "__dict__") else None
    if interviewer is None:
        interviewer = interviewer_override
    if interviewer is None:
        try:
            interviewer = getattr(interview, "interviewer", None)
        except Exception:
            interviewer = None
    if interviewer:
        setattr(interview, "interviewer_id", interviewer.id)
        setattr(interview, "interviewer_name", interviewer.fullname)
        setattr(interview, "interviewer_email", interviewer.email)
    elif getattr(interview, "interviewer_id", None):
        setattr(interview, "interviewer_id", interview.interviewer_id)
        setattr(interview, "interviewer_name", None)
        setattr(interview, "interviewer_email", None)
    else:
        setattr(interview, "interviewer_id", None)
        setattr(interview, "interviewer_name", None)
        setattr(interview, "interviewer_email", None)
    if not hasattr(interview, "meeting_link"):
        setattr(interview, "meeting_link", None)
    if not hasattr(interview, "location"):
        setattr(interview, "location", None)
    # Ensure AI Voice notification fields are attached safely
    if not hasattr(interview, "call_status") or interview.call_status is None:
        setattr(interview, "call_status", "PENDING")
    if not hasattr(interview, "call_attempts") or interview.call_attempts is None:
        setattr(interview, "call_attempts", 0)
    if not hasattr(interview, "sms_backup_sent") or interview.sms_backup_sent is None:
        setattr(interview, "sms_backup_sent", False)
    if not hasattr(interview, "call_language") or interview.call_language is None:
        setattr(interview, "call_language", "bilingual")

    end_dt = getattr(interview, "end_time", None) or getattr(interview, "start_time", None)
    status_upper = (getattr(interview, "status", "") or "").upper()
    is_missed = bool(
        status_upper in {"MISSED", "NO_SHOW"}
        or (
            end_dt is not None
            and end_dt.replace(tzinfo=None) < _now_manila_naive()
            and status_upper not in INACTIVE_INTERVIEW_STATUSES
        )
    )
    setattr(interview, "is_missed", is_missed)
    return interview

IPROG_SMS_DEFAULT_URL = "https://www.iprogsms.com/api/v1/sms_messages"
IPROG_SMS_DEFAULT_BASE_URL = "https://www.iprogsms.com/api/v1"
IPROG_SMS_ALLOWED_PROVIDERS = {0, 1, 2}
_PLACEHOLDER_PHONES = {"", "n/a", "na", "none", "null", "not specified", "not provided", "unknown", "-"}
_sms_thread_state = threading.local()


def _get_iprogsms_base_url() -> str:
    """Resolve the IPROG SMS API v1 base URL from IPROG_SMS_API_URL."""
    api_url = (os.getenv("IPROG_SMS_API_URL") or IPROG_SMS_DEFAULT_URL).strip().rstrip("/")
    if api_url.endswith("/sms_messages"):
        return api_url[: -len("/sms_messages")]
    return api_url or IPROG_SMS_DEFAULT_BASE_URL


def _clean_phone_candidate(raw_phone: Optional[str]) -> Optional[str]:
    """Return a single cleaned phone number or None if blank/placeholder."""
    if not raw_phone:
        return None
    text = str(raw_phone).strip()
    if not text or text.lower() in _PLACEHOLDER_PHONES:
        return None
    # If multiple numbers are concatenated with delimiters (e.g., "0917... / 0918..."), pick the primary one
    if any(sep in text for sep in ("/", "|", ",", ";")):
        try:
            from app.extractors.content.phone_extractor import extract_phone
            extracted = extract_phone(text)
            if extracted:
                return extracted
        except Exception:
            pass
        text = re.split(r"[/|,;]+", text)[0].strip()
    digits = re.sub(r"\D", "", text)
    if len(digits) < 7:
        return None
    return text


def _normalize_ph_digits(digits: str) -> str:
    """Normalize Philippine mobile digit prefixes into 639XXXXXXXXX when applicable."""
    if digits.startswith("0063"):
        digits = digits[2:]
    if digits.startswith("6309") and len(digits) == 13:
        digits = "63" + digits[3:]
    elif len(digits) == 11 and digits.startswith("09"):
        digits = "63" + digits[1:]
    elif len(digits) == 10 and digits.startswith("9"):
        digits = "63" + digits
    return digits


def format_phone_for_iprogsms(phone: str) -> str:
    """Return a valid Philippine mobile recipient; never submit landlines or partial numbers."""
    if not isinstance(phone, str):
        return ""
    for part in re.split(r"[/|,;\n]+", phone):
        cleaned = re.sub(r"^(?:tel|callto):\s*", "", part.strip(), flags=re.I)
        if not re.fullmatch(r"[+()0-9\s.\-–—]+", cleaned):
            continue
        digits = _normalize_ph_digits(re.sub(r"[^0-9]", "", cleaned))
        if re.fullmatch(r"639[0-9]{9}", digits):
            return digits
    return ""


def _sms_phone_candidate(phone: object) -> Optional[str]:
    """Keep a single readable mobile number for storage and display."""
    if not isinstance(phone, str):
        return None
    for part in re.split(r"[/|,;\n]+", phone):
        if format_phone_for_iprogsms(part):
            return part.strip()
    return None


def format_phone_for_iprogsms_detect(phone: str) -> str:
    """Normalize PH phone number into 09XXXXXXXXX format required by /api/v1/phone_numbers/detect."""
    digits = format_phone_for_iprogsms(phone)
    if not digits:
        return ""
    if digits.startswith("639") and len(digits) == 12:
        return "0" + digits[2:]
    return digits


def _extract_iprogsms_error(data: dict, status_code: int, raw_text: str) -> str:
    msg = data.get("message")
    if isinstance(msg, list):
        msg_str = "; ".join(str(m) for m in msg if m)
    elif msg:
        msg_str = str(msg)
    else:
        msg_str = raw_text[:300].strip()
    return msg_str or f"HTTP {status_code}"


def _resolve_iprogsms_provider_id() -> int:
    """Parse and validate IPROG_SMS_PROVIDER against documented values (0, 1, or 2)."""
    raw = (os.getenv("IPROG_SMS_PROVIDER") or "0").strip()
    try:
        provider_id = int(raw)
    except ValueError:
        logger.warning(f"Invalid IPROG_SMS_PROVIDER={raw!r}; defaulting to 0.")
        return 0
    if provider_id not in IPROG_SMS_ALLOWED_PROVIDERS:
        logger.warning(f"Unsupported IPROG_SMS_PROVIDER={provider_id}; defaulting to 0.")
        return 0
    return provider_id


def send_iprogsms_sync(to_phone: str, message: str) -> bool:
    """Send an SMS via the IPROG SMS REST API (POST /api/v1/sms_messages)."""
    _sms_thread_state.last_error = None
    _sms_thread_state.last_message_id = None
    api_token = (os.getenv("IPROG_SMS_API_TOKEN") or "").strip()
    api_url = f"{_get_iprogsms_base_url()}/sms_messages"
    recipient = format_phone_for_iprogsms(to_phone)
    clean_message = (message or "").strip()
    if not api_token or not recipient or not clean_message:
        _sms_thread_state.last_error = "Missing API token, valid recipient phone number, or message."
        logger.warning("IPROG SMS skipped: missing api_token, phone_number, or message.")
        return False

    sms_provider_id = _resolve_iprogsms_provider_id()

    payload = {
        "api_token": api_token,
        "phone_number": recipient,
        "message": clean_message,
        "sms_provider": sms_provider_id,
    }
    sender_name = (os.getenv("IPROG_SMS_SENDER_NAME") or "").strip()
    if sender_name:
        payload["sender_name"] = sender_name

    try:
        resp = requests.post(api_url, json=payload, timeout=15)
        try:
            data = resp.json()
        except ValueError:
            data = {}
        if not isinstance(data, dict):
            data = {}

        api_status = data.get("status")
        accepted = resp.status_code in (200, 201) and (
            (isinstance(api_status, int) and 200 <= api_status < 300)
            or (isinstance(api_status, str) and api_status.lower() in {"success", "ok", "200"})
            or ("message_id" in data and api_status is None)
        )
        if accepted:
            _sms_thread_state.last_message_id = data.get("message_id")
            logger.info(
                f"IPROG SMS queued for {recipient} (message_id={data.get('message_id')})"
            )
            return True

        err_reason = _extract_iprogsms_error(data, resp.status_code, resp.text or "")
        _sms_thread_state.last_error = err_reason
        logger.error(
            f"IPROG SMS API rejected message for {recipient}: http={resp.status_code}, body={resp.text[:300]}"
        )
        return False
    except Exception as exc:
        _sms_thread_state.last_error = str(exc)
        logger.error(f"IPROG SMS request failed for {recipient}: {exc}")
        return False


def detect_phone_network_iprogsms(phone: str) -> dict:
    """Check Philippine mobile carrier via IPROG SMS POST /api/v1/phone_numbers/detect."""
    api_token = (os.getenv("IPROG_SMS_API_TOKEN") or "").strip()
    detect_phone = format_phone_for_iprogsms_detect(phone)
    if not api_token or not detect_phone:
        return {
            "ok": False,
            "phone_number": detect_phone,
            "network": None,
            "is_smart_tnt": None,
            "error": "Missing API token or valid Philippine mobile phone number.",
        }
    url = f"{_get_iprogsms_base_url()}/phone_numbers/detect"
    try:
        resp = requests.post(
            url,
            json={"api_token": api_token, "phone_number": detect_phone},
            timeout=15,
        )
        try:
            data = resp.json()
        except ValueError:
            data = {}
        payload_data = data.get("data") if isinstance(data.get("data"), dict) else {}
        if resp.status_code == 200 and str(data.get("status", "")).lower() in {"success", "ok", "200"}:
            return {
                "ok": True,
                "phone_number": payload_data.get("phone_number") or detect_phone,
                "network": payload_data.get("network"),
                "is_smart_tnt": bool(payload_data.get("is_smart_tnt")),
                "error": None,
            }
        return {
            "ok": False,
            "phone_number": detect_phone,
            "network": None,
            "is_smart_tnt": None,
            "error": _extract_iprogsms_error(data, resp.status_code, resp.text or ""),
        }
    except Exception as exc:
        return {
            "ok": False,
            "phone_number": detect_phone,
            "network": None,
            "is_smart_tnt": None,
            "error": str(exc),
        }


def check_iprogsms_credits() -> dict:
    """Fetch remaining SMS credit balance via IPROG SMS GET /api/v1/account/sms_credits."""
    api_token = (os.getenv("IPROG_SMS_API_TOKEN") or "").strip()
    if not api_token:
        return {"ok": False, "load_balance": None, "error": "Missing IPROG_SMS_API_TOKEN."}
    url = f"{_get_iprogsms_base_url()}/account/sms_credits"
    try:
        resp = requests.get(url, params={"api_token": api_token}, timeout=15)
        try:
            data = resp.json()
        except ValueError:
            data = {}
        payload_data = data.get("data") if isinstance(data.get("data"), dict) else {}
        if resp.status_code == 200 and str(data.get("status", "")).lower() in {"success", "ok", "200"}:
            return {
                "ok": True,
                "load_balance": payload_data.get("load_balance"),
                "error": None,
            }
        return {
            "ok": False,
            "load_balance": None,
            "error": _extract_iprogsms_error(data, resp.status_code, resp.text or ""),
        }
    except Exception as exc:
        return {"ok": False, "load_balance": None, "error": str(exc)}


def check_iprogsms_message_status(message_id: str) -> dict:
    """Query SMS delivery status via IPROG SMS GET /api/v1/sms_messages/status."""
    api_token = (os.getenv("IPROG_SMS_API_TOKEN") or "").strip()
    clean_id = (message_id or "").strip()
    if not api_token or not clean_id:
        return {
            "ok": False,
            "message_id": clean_id,
            "message_status": None,
            "error": "Missing API token or message_id.",
        }
    url = f"{_get_iprogsms_base_url()}/sms_messages/status"
    try:
        resp = requests.get(
            url,
            params={"api_token": api_token, "message_id": clean_id},
            timeout=15,
        )
        try:
            data = resp.json()
        except ValueError:
            data = {}
        api_status = data.get("status")
        if resp.status_code == 200 and (
            (isinstance(api_status, int) and 200 <= api_status < 300)
            or (isinstance(api_status, str) and api_status.lower() in {"success", "ok", "200"})
        ):
            return {
                "ok": True,
                "message_id": clean_id,
                "message_status": data.get("message_status"),
                "error": None,
            }
        return {
            "ok": False,
            "message_id": clean_id,
            "message_status": None,
            "error": _extract_iprogsms_error(data, resp.status_code, resp.text or ""),
        }
    except Exception as exc:
        return {
            "ok": False,
            "message_id": clean_id,
            "message_status": None,
            "error": str(exc),
        }


def validate_iprogsms_content(message: str) -> dict:
    """Validate SMS copy against spam filters via IPROG SMS GET /api/v1/sms_messages/validate_content."""
    api_token = (os.getenv("IPROG_SMS_API_TOKEN") or "").strip()
    clean_message = (message or "").strip()
    if not api_token or not clean_message:
        return {
            "ok": False,
            "passed": False,
            "warnings": [],
            "message": None,
            "error": "Missing API token or message content.",
        }
    url = f"{_get_iprogsms_base_url()}/sms_messages/validate_content"
    try:
        resp = requests.get(
            url,
            params={"api_token": api_token, "message": clean_message},
            timeout=15,
        )
        try:
            data = resp.json()
        except ValueError:
            data = {}
        payload_data = data.get("data") if isinstance(data.get("data"), dict) else {}
        if resp.status_code == 200 and str(data.get("status", "")).lower() in {"success", "ok", "200"}:
            return {
                "ok": True,
                "passed": bool(payload_data.get("passed", True)),
                "warnings": payload_data.get("warnings") or [],
                "message": data.get("message"),
                "error": None,
            }
        return {
            "ok": False,
            "passed": False,
            "warnings": payload_data.get("warnings") or [],
            "message": data.get("message"),
            "error": _extract_iprogsms_error(data, resp.status_code, resp.text or ""),
        }
    except Exception as exc:
        return {
            "ok": False,
            "passed": False,
            "warnings": [],
            "message": None,
            "error": str(exc),
        }


def format_to_e164(phone: Optional[str]) -> Optional[str]:
    """Normalize phone numbers to E.164 format."""
    cleaned_input = _clean_phone_candidate(phone)
    if not cleaned_input:
        return None
    has_plus = cleaned_input.startswith("+")
    digits = re.sub(r"\D", "", cleaned_input)
    if not digits:
        return None
    normalized_digits = _normalize_ph_digits(digits)
    if normalized_digits.startswith("639") and len(normalized_digits) == 12:
        return "+" + normalized_digits
    if has_plus:
        return "+" + digits
    return "+" + normalized_digits


def send_sms_notification_sync(to_phone: str, message: str) -> bool:
    """Send an SMS exclusively via IPROG SMS REST API."""
    return send_iprogsms_sync(to_phone, message)


def _extract_phone_from_parsed_payload(parsed_data: object) -> Optional[str]:
    if not isinstance(parsed_data, dict):
        return None
    for key in ("phone", "candidate_phone", "mobile", "contact_number"):
        val = _sms_phone_candidate(parsed_data.get(key))
        if val:
            return val
    # Only candidate contact sections, never references or arbitrary all_phones lists.
    for key in ("personal", "contact", "personal_information", "contact_information"):
        val = _extract_phone_from_parsed_payload(parsed_data.get(key))
        if val:
            return val
    return None


async def _resolve_candidate_phone(db: AsyncSession, application) -> Optional[str]:
    """
    Resolve candidate phone from JobApplication, falling back to parsed PhysicalResume,
    parsed Candidate Resume, local resume file extraction, and User profile.
    """
    if not application:
        return None

    direct_phone = _sms_phone_candidate(getattr(application, "phone", None))
    if direct_phone:
        return direct_phone

    candidate_email = (getattr(application, "candidate_email", None) or "").strip()
    resume_url = (getattr(application, "resume_url", None) or "").strip()
    resolved_phone: Optional[str] = None

    # 1. Check PhysicalResume records (by resume file_url or candidate_email)
    try:
        from sqlalchemy import select, func
        from app.models.physical_resume import PhysicalResume

        if resume_url:
            pr_stmt = (
                select(PhysicalResume)
                .where(PhysicalResume.file_url == resume_url)
                .order_by(PhysicalResume.created_at.desc())
            )
            pr = (await db.execute(pr_stmt)).scalars().first()
            if pr:
                resolved_phone = _sms_phone_candidate(getattr(pr, "candidate_phone", None)) or _extract_phone_from_parsed_payload(getattr(pr, "parsed_data", None))

        if not resolved_phone and candidate_email and not candidate_email.lower().endswith(".local"):
            pr_stmt = (
                select(PhysicalResume)
                .where(func.lower(PhysicalResume.candidate_email) == candidate_email.lower())
                .order_by(PhysicalResume.created_at.desc())
            )
            pr = (await db.execute(pr_stmt)).scalars().first()
            if pr:
                resolved_phone = _sms_phone_candidate(getattr(pr, "candidate_phone", None)) or _extract_phone_from_parsed_payload(getattr(pr, "parsed_data", None))
    except Exception as e:
        logger.debug(f"PhysicalResume phone lookup skipped: {e}")

    # 2. Check Candidate Resume records (by file_url, authenticated user_id, or Candidate email)
    app_user_id = getattr(application, "user_id", None)
    if not resolved_phone:
        try:
            from sqlalchemy import select, func
            from app.models.resume import Resume
            from app.models.candidate import Candidate

            if resume_url:
                r_stmt = select(Resume).where(Resume.file_url == resume_url).order_by(Resume.created_at.desc())
                r_obj = (await db.execute(r_stmt)).scalars().first()
                if r_obj:
                    resolved_phone = _extract_phone_from_parsed_payload(getattr(r_obj, "parsed_data", None))

            if not resolved_phone and app_user_id:
                r_stmt = (
                    select(Resume)
                    .where(Resume.candidate_id == app_user_id)
                    .order_by(Resume.created_at.desc())
                )
                r_obj = (await db.execute(r_stmt)).scalars().first()
                if r_obj:
                    resolved_phone = _extract_phone_from_parsed_payload(getattr(r_obj, "parsed_data", None))

            if not resolved_phone and candidate_email:
                r_stmt = (
                    select(Resume)
                    .join(Candidate, Resume.candidate_id == Candidate.id)
                    .where(func.lower(Candidate.email) == candidate_email.lower())
                    .order_by(Resume.created_at.desc())
                )
                r_obj = (await db.execute(r_stmt)).scalars().first()
                if r_obj:
                    resolved_phone = _extract_phone_from_parsed_payload(getattr(r_obj, "parsed_data", None))
        except Exception as e:
            logger.debug(f"Resume phone lookup skipped: {e}")

    # 3. Fallback to User profile (by user_id first, then email)
    if not resolved_phone and (app_user_id or candidate_email):
        try:
            from app.repositories.auth_repository import AuthRepository
            cand_user = None
            if app_user_id:
                cand_user = await AuthRepository.get_user_by_id_fresh(db, app_user_id)
            if not cand_user and candidate_email:
                cand_user = await AuthRepository.get_user_by_email(db, candidate_email)
            resolved_phone = _sms_phone_candidate(getattr(cand_user, "phone", None))
        except Exception as e:
            logger.warning(f"Could not resolve fallback candidate phone for {candidate_email}: {e}")

    # 4. Last resort: extract from local resume file if stored on disk
    if not resolved_phone and resume_url and resume_url.startswith("/uploads/"):
        local_path = resume_url.lstrip("/")
        if os.path.isfile(local_path):
            try:
                ext = os.path.splitext(local_path)[1].strip(".")
                from app.extractors.resume_processor import process_resume
                extracted = await asyncio.to_thread(process_resume, local_path, ext)
                resolved_phone = _extract_phone_from_parsed_payload(extracted)
            except Exception as e:
                logger.debug(f"Local resume phone extraction skipped for {local_path}: {e}")

    if resolved_phone:
        try:
            application.phone = resolved_phone
        except Exception:
            pass

    return resolved_phone


async def _resolve_candidate_notification_email(db: AsyncSession, application) -> Optional[str]:
    """
    Resolve the notification email for a candidate's application.
    The login email of the linked user account (user_id) is always the account identity
    and notification target.
    """
    if not application:
        return None
    app_uid = getattr(application, "user_id", None)
    if app_uid:
        try:
            from app.repositories.auth_repository import AuthRepository
            u = await AuthRepository.get_user_by_id_fresh(db, app_uid)
            if u and getattr(u, "email", None):
                return u.email.strip()
        except Exception:
            pass
    return getattr(application, "candidate_email", None)


def _send_sms_with_reason_sync(to_phone: str, message: str) -> tuple[bool, Optional[str], Optional[str]]:
    _sms_thread_state.last_error = None
    _sms_thread_state.last_message_id = None
    sent = bool(send_sms_notification_sync(to_phone, message))
    return (
        sent,
        getattr(_sms_thread_state, "last_error", None),
        getattr(_sms_thread_state, "last_message_id", None),
    )


async def _dispatch_candidate_sms(
    db: AsyncSession,
    interview_id: int,
    phone: Optional[str],
    message: str,
    success_event: str,
    success_desc_prefix: str,
) -> bool:
    """Format phone number, send SMS notification via configured provider, and log actual outcome."""
    recipient = format_phone_for_iprogsms(phone)
    formatted_phone = f"+{recipient}" if recipient else "candidate (no valid Philippine mobile number)"
    if recipient:
        sms_sent, failure_reason, message_id = await asyncio.to_thread(_send_sms_with_reason_sync, formatted_phone, message)
    else:
        sms_sent, failure_reason, message_id = False, "Missing or invalid Philippine mobile number in application, resume, and profile.", None

    event_name = success_event if sms_sent else "SMS_FAILED"
    if sms_sent:
        id_suffix = f" [message_id={message_id}]" if message_id else ""
        # API acceptance is a queue acknowledgement, not proof of handset delivery.
        queued_prefix = success_desc_prefix.replace("delivered", "queued")
        log_desc = f"{queued_prefix} to {formatted_phone}{id_suffix}: {message}"
    elif failure_reason:
        log_desc = f"Failed to deliver SMS notification to {formatted_phone} ({failure_reason}): {message}"
    else:
        log_desc = f"Failed to deliver SMS notification to {formatted_phone}: {message}"

    if not sms_sent:
        logger.warning(f"SMS delivery failed for interview {interview_id} ({formatted_phone}): {failure_reason or 'unknown error'}")

    try:
        await InterviewRepository.add_interview_log(db, interview_id, event_name, log_desc)
        await InterviewRepository.commit_changes(db)
    except Exception as log_err:
        await db.rollback()
        logger.warning(f"Could not persist SMS log ({event_name}): {log_err}")

    return bool(sms_sent)


async def _build_interview_sms_message(
    db: AsyncSession,
    template_key: str,
    *,
    custom_sms_message: Optional[str] = None,
    candidate_name: str,
    job_title: str,
    interview_title: str,
    start_time: datetime,
    end_time: Optional[datetime] = None,
    interviewer_name: Optional[str] = None,
    interviewer_email: Optional[str] = None,
    location: Optional[str] = None,
    meeting_link: Optional[str] = None,
    notes: Optional[str] = None,
    reason: Optional[str] = None,
    candidate_email: Optional[str] = None,
) -> str:
    """Render an SMS notification from custom text or saved template with complete interview details."""
    from app.services.message_template_service import (
        build_interview_template_context,
        get_template,
        render_template,
    )

    tmpl = await get_template(db, template_key)
    ctx = build_interview_template_context(
        candidate_name=candidate_name,
        job_title=job_title,
        interview_title=interview_title,
        start_time=start_time,
        end_time=end_time,
        interviewer_name=interviewer_name,
        interviewer_email=interviewer_email,
        location=location,
        meeting_link=meeting_link,
        notes=notes,
        reason=reason,
        candidate_email=candidate_email,
    )
    body = (custom_sms_message or "").strip() or render_template(tmpl.get("sms_message") or "", ctx)
    details = interview_details_text(start_time, end_time, location=location, meeting_link=meeting_link, instructions=notes)
    return f"{body}\n{details}"



def _get_valid_credentials(user) -> Optional[str]:
    """
    Return valid google_credentials JSON string.
    If the access token has expired and a refresh_token is present,
    automatically refreshes the token with Google so the calendar stays continuously connected.
    If the refresh_token has been permanently revoked/invalid_grant, clears the stale credentials.
    """
    if not user or not getattr(user, "google_credentials", None):
        return None
    try:
        import json
        from datetime import timezone
        from google.oauth2.credentials import Credentials
        from google.auth.transport.requests import Request
        from app.utils.google_auth import CALENDAR_SCOPES, _normalize_scope_list

        creds_data = json.loads(user.google_credentials) if isinstance(user.google_credentials, str) else user.google_credentials
        if not isinstance(creds_data, dict):
            return None

        creds_data = dict(creds_data)
        if not creds_data.get("refresh_token") and getattr(user, "google_refresh_token", None):
            creds_data["refresh_token"] = user.google_refresh_token

        account_email = creds_data.get("account") or getattr(user, "email", None)
        stored_scopes = _normalize_scope_list(creds_data.get("scopes"))
        effective_scopes = stored_scopes or CALENDAR_SCOPES

        try:
            creds = Credentials.from_authorized_user_info(creds_data, effective_scopes)
        except Exception:
            token = creds_data.get("token") or creds_data.get("access_token")
            if token:
                creds = Credentials(
                    token=token,
                    refresh_token=creds_data.get("refresh_token"),
                    token_uri=creds_data.get("token_uri") or "https://oauth2.googleapis.com/token",
                    client_id=creds_data.get("client_id") or os.getenv("GOOGLE_CLIENT_ID"),
                    client_secret=creds_data.get("client_secret") or os.getenv("GOOGLE_CLIENT_SECRET"),
                    scopes=effective_scopes
                )
            else:
                return None
        if not creds:
            return None

        # Auto-refresh expired access token if refresh_token is present, preserving ALL granted scopes
        if creds.expired and creds.refresh_token:
            try:
                creds.refresh(Request())
                refreshed_dict = json.loads(creds.to_json())
                if not refreshed_dict.get("refresh_token") and creds.refresh_token:
                    refreshed_dict["refresh_token"] = creds.refresh_token
                if account_email:
                    refreshed_dict["account"] = account_email
                refreshed_scopes = _normalize_scope_list(refreshed_dict.get("scopes"))
                merged_scopes = list(dict.fromkeys([*stored_scopes, *refreshed_scopes]))
                if merged_scopes:
                    refreshed_dict["scopes"] = merged_scopes
                user.google_credentials = json.dumps(refreshed_dict)
                user.google_access_token = creds.token
                if creds.refresh_token:
                    user.google_refresh_token = creds.refresh_token
                exp = creds.expiry
                if exp and getattr(exp, "tzinfo", None) is not None:
                    exp = exp.astimezone(timezone.utc).replace(tzinfo=None)
                user.google_token_expiry = exp
                return user.google_credentials
            except Exception as ref_err:
                logger.warning(f"Could not auto-refresh Google credentials: {ref_err}")
                err_str = str(ref_err).lower()
                if "invalid_grant" in err_str or "revoked" in err_str or "unauthorized" in err_str:
                    user.google_credentials = None
                    user.google_access_token = None
                    user.google_refresh_token = None
                    user.google_token_expiry = None
                return None

        if creds.valid:
            return user.google_credentials

        return None
    except Exception as e:
        logger.error(f"Error checking credentials: {e}")
        return None


def _extract_google_account_email(user, credentials_json: Optional[str]) -> Optional[str]:
    """Return the connected Google account email from credentials JSON or user.email."""
    if not credentials_json:
        return None
    try:
        import json
        data = json.loads(credentials_json) if isinstance(credentials_json, str) else credentials_json
        if isinstance(data, dict) and data.get("account"):
            return data.get("account")
    except Exception:
        pass
    return getattr(user, "email", None) if user else None


async def _get_fallback_real_hr_credentials(db: AsyncSession, exclude_ids: Optional[List[int]] = None) -> tuple[Optional[str], Optional[object]]:
    """
    Find valid real Google OAuth credentials (containing client_id) from any connected HR account
    so system interviews can still be synchronized to Google Calendar with all participants as attendees
    even if the currently active HR account has not yet completed OAuth consent.
    """
    try:
        from sqlalchemy import select
        from app.models.user import User
        stmt = select(User).where(User.role.in_(["HR", "ADMIN"]), User.google_credentials.isnot(None))
        res = await db.execute(stmt)
        users = res.scalars().all()
        for u in users:
            if exclude_ids and u.id in exclude_ids:
                continue
            raw_creds = getattr(u, "google_credentials", None) or ""
            if '"client_id"' not in raw_creds:
                continue
            valid = _get_valid_credentials(u)
            if valid:
                return valid, u
    except Exception as e:
        logger.debug(f"Fallback HR credentials lookup skipped: {e}")
    return None, None


# ── Working-hours constants ────────────────────────────────────────
WORK_START_HOUR = 9   # 9:00 AM
WORK_END_HOUR = 17    # 5:00 PM
BREAK_START_HOUR = 12 # 12:00 PM
BREAK_END_HOUR = 13   # 1:00 PM
# Monday=0 … Friday=4  (Python weekday convention)
WORK_DAYS = {0, 1, 2, 3, 4}
INACTIVE_INTERVIEW_STATUSES = {"CANCELED", "CANCELLED", "COMPLETED", "REJECTED", "NO_SHOW", "MISSED"}


class AvailableSlotsList(list):
    def __init__(self, *args, message=None, alternative_dates=None, alternative_slots=None, **kwargs):
        super().__init__(*args, **kwargs)
        self.message = message or ""
        self.alternative_dates = alternative_dates or []
        self.alternative_slots = alternative_slots or []


async def get_available_slots(
    db: AsyncSession,
    start_date: datetime,
    end_date: datetime,
    user_id: Optional[Union[int, List[int]]] = None,
    manager_id: Optional[int] = None,
    user_ids: Optional[List[int]] = None,
):
    """
    Finds available 1-hour time slots that satisfy ALL of the following:
      • Falls on a weekday (Monday – Friday).
      • Falls within HR working hours (9:00 AM – 5:00 PM).
      • Not marked busy on any participant's Google Calendar (freebusy for HR, Manager, Panelists).
      • Not occupied by an existing (non-canceled) interview in the DB for any participant.
      • Mutually free for all requested participants (HR and Manager).
    """
    from app.repositories.auth_repository import AuthRepository

    # Normalize user/interviewer IDs (HR, manager, panelists)
    target_ids = []
    if user_ids:
        target_ids.extend(user_ids)
    if isinstance(user_id, (list, tuple, set)):
        target_ids.extend(user_id)
    elif user_id is not None:
        target_ids.append(user_id)
    if manager_id is not None and manager_id not in target_ids:
        target_ids.append(manager_id)

    target_ids = list(dict.fromkeys([int(uid) for uid in target_ids if uid is not None]))

    # Strip timezone info so all comparisons are naive (local time)
    start_date = start_date.replace(tzinfo=None)
    end_date = end_date.replace(tzinfo=None)

    # Pin the loop to the working-hours window for the requested day(s)
    loop_start = start_date.replace(hour=WORK_START_HOUR, minute=0, second=0, microsecond=0)
    loop_end = end_date.replace(hour=WORK_END_HOUR, minute=0, second=0, microsecond=0)

    # ── Fetch Google Calendar busy periods for all participants ──
    google_busy: List[tuple] = []
    for uid in target_ids:
        user = await AuthRepository.get_user_by_id_fresh(db, uid)
        credentials_json = _get_valid_credentials(user)
        if credentials_json:
            calendars = await asyncio.to_thread(
                query_freebusy,
                credentials_json,
                ["primary"],
                loop_start.isoformat() + 'Z',
                loop_end.isoformat() + 'Z',
            )
            if calendars:
                for _email, data in calendars.items():
                    for busy in data.get('busy', []):
                        busy_start = datetime.fromisoformat(busy['start'].replace('Z', '+00:00')).replace(tzinfo=None)
                        busy_end = datetime.fromisoformat(busy['end'].replace('Z', '+00:00')).replace(tzinfo=None)
                        google_busy.append((busy_start, busy_end))

    # ── Fetch existing DB interviews in the range for these interviewers ─
    db_interviews = await InterviewRepository.get_interviews_in_range(
        db, loop_start, loop_end, interviewer_id=target_ids if target_ids else None
    )
    db_busy: List[tuple] = [(iv.start_time, iv.end_time) for iv in db_interviews]

    # Merge both busy lists
    all_busy = google_busy + db_busy

    # ── Generate candidate slots & filter ────────────────────────
    slots = []
    current_time = loop_start
    while current_time < loop_end:
        slot_end = current_time + timedelta(hours=1)

        # Skip weekends
        if current_time.weekday() not in WORK_DAYS:
            next_day = current_time + timedelta(days=1)
            current_time = next_day.replace(hour=WORK_START_HOUR, minute=0, second=0, microsecond=0)
            continue

        # Skip if slot starts before working hours
        if current_time.hour < WORK_START_HOUR:
            current_time = current_time.replace(hour=WORK_START_HOUR, minute=0, second=0, microsecond=0)
            continue

        # Skip if slot overlaps with break time (12:00 PM - 1:00 PM)
        break_start = current_time.replace(hour=BREAK_START_HOUR, minute=0, second=0, microsecond=0)
        break_end = current_time.replace(hour=BREAK_END_HOUR, minute=0, second=0, microsecond=0)
        if current_time < break_end and slot_end > break_start:
            current_time = break_end
            continue

        # If slot_end exceeds working hours boundary for the day, move to next day
        day_end = current_time.replace(hour=WORK_END_HOUR, minute=0, second=0, microsecond=0)
        if slot_end > day_end:
            next_day = current_time + timedelta(days=1)
            current_time = next_day.replace(hour=WORK_START_HOUR, minute=0, second=0, microsecond=0)
            continue

        # Skip slots on today's Manila date whose start time has already passed
        now_manila = _now_manila_naive()
        if current_time.date() == now_manila.date() and current_time <= now_manila:
            current_time += timedelta(minutes=30)
            continue

        # Check against all busy intervals (Google Calendar + DB interviews)
        is_free = True
        for busy_start, busy_end in all_busy:
            if current_time < busy_end and slot_end > busy_start:
                is_free = False
                break

        if is_free:
            slots.append({
                "start_time": current_time,
                "end_time": slot_end
            })

        current_time += timedelta(minutes=30)  # 30-min step for overlapping slot options

    message = None
    alternative_dates = []
    alternative_slots = []

    if not slots:
        # Check upcoming weekdays for alternative dates with available slots
        alt_check_date = loop_end.date() + timedelta(days=1)
        days_checked = 0

        while len(alternative_dates) < 3 and days_checked < 10:
            if alt_check_date.weekday() in WORK_DAYS:
                alt_start = datetime.combine(alt_check_date, datetime.min.time()).replace(hour=WORK_START_HOUR, minute=0, second=0)
                alt_end = datetime.combine(alt_check_date, datetime.min.time()).replace(hour=WORK_END_HOUR, minute=0, second=0)

                # Fetch busy intervals for this alternative day
                alt_google_busy = []
                for uid in target_ids:
                    u = await AuthRepository.get_user_by_id_fresh(db, uid)
                    creds = _get_valid_credentials(u)
                    if creds:
                        cals = await asyncio.to_thread(
                            query_freebusy,
                            creds,
                            ["primary"],
                            alt_start.isoformat() + 'Z',
                            alt_end.isoformat() + 'Z',
                        )
                        if cals:
                            for _em, cdata in cals.items():
                                for b in cdata.get('busy', []):
                                    b_s = datetime.fromisoformat(b['start'].replace('Z', '+00:00')).replace(tzinfo=None)
                                    b_e = datetime.fromisoformat(b['end'].replace('Z', '+00:00')).replace(tzinfo=None)
                                    alt_google_busy.append((b_s, b_e))

                alt_db_ivs = await InterviewRepository.get_interviews_in_range(
                    db, alt_start, alt_end, interviewer_id=target_ids if target_ids else None
                )
                alt_db_busy = [(iv.start_time, iv.end_time) for iv in alt_db_ivs]
                alt_all_busy = alt_google_busy + alt_db_busy

                # Scan slots on this alternative day
                day_slots = []
                curr = alt_start
                while curr < alt_end:
                    s_end = curr + timedelta(hours=1)
                    if s_end.hour > WORK_END_HOUR or (s_end.hour == WORK_END_HOUR and s_end.minute > 0):
                        break

                    b_start = curr.replace(hour=BREAK_START_HOUR, minute=0, second=0)
                    b_end = curr.replace(hour=BREAK_END_HOUR, minute=0, second=0)
                    if curr < b_end and s_end > b_start:
                        curr = b_end
                        continue

                    free = True
                    for bs, be in alt_all_busy:
                        if curr < be and s_end > bs:
                            free = False
                            break

                    if free:
                        day_slots.append({"start_time": curr, "end_time": s_end})
                    curr += timedelta(minutes=30)

                if day_slots:
                    date_str = alt_check_date.isoformat()
                    alternative_dates.append(date_str)
                    alternative_slots.extend(day_slots[:2])

            alt_check_date += timedelta(days=1)
            days_checked += 1

        req_date_str = start_date.strftime("%Y-%m-%d")
        if alternative_dates:
            formatted_alts = ", ".join([datetime.fromisoformat(d).strftime("%A, %b %d, %Y") for d in alternative_dates])
            message = f"The requested date ({req_date_str}) is fully booked. Recommended alternative dates with available slots: {formatted_alts}."
        else:
            message = f"The requested date ({req_date_str}) is fully booked. Please select an alternative date or schedule with another interviewer."

    return AvailableSlotsList(slots, message=message, alternative_dates=alternative_dates, alternative_slots=alternative_slots)


_scheduling_lock: Optional[asyncio.Lock] = None
_scheduling_lock_loop = None


def _get_scheduling_lock() -> asyncio.Lock:
    global _scheduling_lock, _scheduling_lock_loop
    try:
        current_loop = asyncio.get_running_loop()
    except RuntimeError:
        current_loop = None

    if _scheduling_lock is None or _scheduling_lock_loop != current_loop:
        _scheduling_lock = asyncio.Lock()
        _scheduling_lock_loop = current_loop
    return _scheduling_lock


async def get_candidate_shortlisted_applications(
    db: AsyncSession,
    application_id: int,
) -> dict:
    """
    Return all shortlisted (not yet scheduled) applications for the same candidate as
    `application_id`, so the scheduler can offer one combined interview slot with
    each position listed (HR can untick any position).
    """
    from sqlalchemy import func, or_, select
    from app.models.job_application import JobApplication
    from app.models.job_description import JobDescription
    from app.services.status_management_service import normalize_status

    primary = await InterviewRepository.get_job_application(db, application_id)
    if not primary:
        raise ValueError("Application not found")
    from app.services.status_management_service import is_resolved_status, is_withdrawn_status
    if is_withdrawn_status(primary.status) or is_resolved_status(primary.status):
        raise ValueError("Cannot schedule an interview for a withdrawn or resolved application.")

    conditions = []
    if getattr(primary, "user_id", None):
        conditions.append(JobApplication.user_id == primary.user_id)
    norm_email = (primary.candidate_email or "").strip().lower()
    if norm_email and not getattr(primary, "user_id", None):
        conditions.append((JobApplication.user_id.is_(None)) & (func.lower(JobApplication.candidate_email) == norm_email))

    if not conditions:
        return {
            "primary_application_id": application_id,
            "candidate_name": primary.candidate_name,
            "shortlisted_applications": [],
            "can_combine": False,
        }

    apps_res = await db.execute(select(JobApplication).where(or_(*conditions)))
    all_apps = list(apps_res.scalars().all())

    shortlisted_items = []
    for app in all_apps:
        norm = normalize_status(app.status)
        if is_withdrawn_status(norm) or is_resolved_status(norm):
            continue
        if app.id != application_id and norm != "Shortlisted":
            continue
        existing_ivs = await InterviewRepository.get_interviews_for_application(db, app.id)
        has_active_iv = any((iv.status or "").upper() not in INACTIVE_INTERVIEW_STATUSES for iv in existing_ivs)
        if app.id != application_id and has_active_iv:
            continue

        j_title = app.job_title or "Position"
        if app.job_id:
            jt_res = await db.execute(select(JobDescription.job_title).where(JobDescription.id == app.job_id))
            fetched = jt_res.scalar_one_or_none()
            if fetched:
                j_title = fetched

        shortlisted_items.append({
            "application_id": app.id,
            "job_id": app.job_id,
            "job_title": j_title,
            "status": norm,
            "is_primary": app.id == application_id,
        })

    return {
        "primary_application_id": application_id,
        "candidate_name": primary.candidate_name,
        "shortlisted_applications": shortlisted_items,
        "can_combine": len(shortlisted_items) > 1,
    }


async def schedule_interview(db: AsyncSession, data: InterviewCreateSchema, user_id: int):
    async with _get_scheduling_lock():
        # 1. Fetch Candidate
        application = await InterviewRepository.get_job_application(db, data.job_application_id)
        if not application:
            raise ValueError("Application not found")

        from app.services.status_management_service import is_withdrawn_status, is_resolved_status
        if is_withdrawn_status(application.status):
            raise ValueError("Cannot schedule an interview for a withdrawn application.")
        if is_resolved_status(application.status):
            raise ValueError("Cannot schedule an interview for an already resolved application.")

        # ── Application & Candidate Conflict Checks (REQ084 & REQ085) ──────
        # Check whether an active interview already exists for this specific application
        existing_for_app = await InterviewRepository.get_interviews_for_application(db, data.job_application_id)
        active_for_app = [iv for iv in existing_for_app if (iv.status or "").upper() not in INACTIVE_INTERVIEW_STATUSES]
        if active_for_app:
            existing_iv = active_for_app[0]
            raise ValueError(
                f"An active interview is already scheduled for this application (Interview ID: {existing_iv.id})."
            )

        # REQ084: Enforce scheduling conflict detection to prevent overlapping interviews across applications
        req_start = data.start_time.replace(tzinfo=None) if data.start_time.tzinfo else data.start_time
        req_end = data.end_time.replace(tzinfo=None) if data.end_time.tzinfo else data.end_time

        if getattr(application, "user_id", None):
            cand_all_ivs = await InterviewRepository.get_interviews_for_candidate_by_user_id(
                db, application.user_id, fallback_email=application.candidate_email
            )
        elif application.candidate_email:
            cand_all_ivs = await InterviewRepository.get_interviews_for_candidate(db, application.candidate_email)
        else:
            cand_all_ivs = []

        for iv in cand_all_ivs:
            if (iv.status or "").upper() not in INACTIVE_INTERVIEW_STATUSES:
                iv_start = iv.start_time.replace(tzinfo=None) if iv.start_time and iv.start_time.tzinfo else iv.start_time
                iv_end = iv.end_time.replace(tzinfo=None) if iv.end_time and iv.end_time.tzinfo else iv.end_time
                if iv_start and iv_end and (req_start < iv_end and req_end > iv_start):
                    raise ValueError(
                        f"Scheduling conflict (REQ084): Candidate already has an interview scheduled that overlaps with this time slot ({iv_start.strftime('%b %d, %Y %I:%M %p')} - {iv_end.strftime('%I:%M %p')})."
                    )

        # Target interviewer: if specified, use that HR account, else fallback to current user_id
        interviewer_id = data.interviewer_id if data.interviewer_id else user_id

        from app.repositories.auth_repository import AuthRepository
        scheduler_user = await AuthRepository.get_user_by_id_fresh(db, user_id)
        interviewer_user = await AuthRepository.get_user_by_id_fresh(db, interviewer_id) if interviewer_id != user_id else scheduler_user
        user = interviewer_user or scheduler_user
        interviewer_name = getattr(interviewer_user, "fullname", None) or "Mariwasa HR Panel"
        scheduler_email = getattr(scheduler_user, "email", None) if scheduler_user else None
        candidate_email = await _resolve_candidate_notification_email(db, application)
        candidate_name = getattr(application, "candidate_name", None) or "Candidate"
        candidate_phone = await _resolve_candidate_phone(db, application)
        credentials_json = _get_valid_credentials(user) or _get_valid_credentials(scheduler_user)

        # Collect distinct panel recipients (assigned interviewer / additional panelists)
        panel_recipients = []
        if interviewer_user and getattr(interviewer_user, "email", None):
            if not scheduler_user or interviewer_user.email != scheduler_user.email:
                panel_recipients.append(interviewer_user)

        if getattr(data, "panelist_ids", None):
            for pid in data.panelist_ids:
                p_user = await AuthRepository.get_user_by_id_fresh(db, pid)
                if p_user and getattr(p_user, "email", None):
                    if p_user.email not in [pr.email for pr in panel_recipients] and (not scheduler_user or p_user.email != scheduler_user.email):
                        panel_recipients.append(p_user)

        # Resolve real target position title safely without triggering lazy-load on detached instance
        job_name = None
        try:
            app_dict = getattr(application, "__dict__", {})
            if "job" in app_dict and app_dict["job"] is not None:
                job_name = getattr(app_dict["job"], "job_title", None)
        except Exception:
            pass

        if not job_name and getattr(application, "job_id", None):
            from app.repositories.job_description_repository import JobDescriptionRepository
            try:
                job_desc = await JobDescriptionRepository.get_by_id(db, application.job_id)
                if job_desc and getattr(job_desc, "job_title", None):
                    job_name = job_desc.job_title
            except Exception:
                pass

        if not job_name:
            job_name = getattr(application, "job_title", None) or "Job Position"

        # Resolve optional combined applications (same candidate shortlisted for >1 position)
        included_apps = [application]
        included_job_names = [job_name]
        raw_combined_ids = getattr(data, "combined_application_ids", None) or []
        extra_ids = []
        for raw_id in raw_combined_ids:
            try:
                int_id = int(raw_id)
            except (TypeError, ValueError):
                continue
            if int_id != data.job_application_id and int_id not in extra_ids:
                extra_ids.append(int_id)

        primary_norm_email = (application.candidate_email or "").strip().lower()
        for extra_id in extra_ids:
            extra_app = await InterviewRepository.get_job_application(db, extra_id)
            if not extra_app:
                continue
            if is_withdrawn_status(extra_app.status) or is_resolved_status(extra_app.status):
                raise ValueError(f"Application #{extra_id} is withdrawn or resolved and cannot be included in an interview.")
            same_user = (
                getattr(application, "user_id", None)
                and getattr(extra_app, "user_id", None)
                and int(application.user_id) == int(extra_app.user_id)
            )
            same_email = (
                not getattr(application, "user_id", None)
                and not getattr(extra_app, "user_id", None)
                and primary_norm_email
                and (extra_app.candidate_email or "").strip().lower() == primary_norm_email
            )
            if not same_user and not same_email:
                raise ValueError(f"Application #{extra_id} does not belong to the same candidate.")
            extra_ivs = await InterviewRepository.get_interviews_for_application(db, extra_id)
            if any((iv.status or "").upper() not in INACTIVE_INTERVIEW_STATUSES for iv in extra_ivs):
                raise ValueError(f"Application #{extra_id} already has an active scheduled interview.")

            extra_job_title = None
            if getattr(extra_app, "job_id", None):
                from app.repositories.job_description_repository import JobDescriptionRepository
                try:
                    ej = await JobDescriptionRepository.get_by_id(db, extra_app.job_id)
                    if ej and getattr(ej, "job_title", None):
                        extra_job_title = ej.job_title
                except Exception:
                    pass
            if not extra_job_title:
                extra_job_title = getattr(extra_app, "job_title", None) or "Job Position"

            included_apps.append(extra_app)
            if extra_job_title not in included_job_names:
                included_job_names.append(extra_job_title)

        is_combined_interview = len(included_apps) > 1
        combined_app_id_list = [a.id for a in included_apps] if is_combined_interview else None
        if is_combined_interview:
            job_name = " & ".join(included_job_names)

        # 2. Create Interview Record
        start = data.start_time.replace(tzinfo=None)
        end = data.end_time.replace(tzinfo=None)

        # Break time check (12:00 PM – 1:00 PM)
        break_start = start.replace(hour=BREAK_START_HOUR, minute=0, second=0, microsecond=0)
        break_end = start.replace(hour=BREAK_END_HOUR, minute=0, second=0, microsecond=0)
        if start < break_end and end > break_start:
            raise ValueError("Interviews cannot be scheduled during break time (12:00 PM – 1:00 PM).")

        # Double-booking check: verify interviewer is not already booked in this slot
        conflicts = await InterviewRepository.get_interviews_in_range(db, start, end, interviewer_id=interviewer_id)
        if conflicts:
            raise ValueError("The selected time slot conflicts with an existing interview for this HR panelist. Please choose another slot.")

        interview_location = (getattr(data, "location", None) or "").strip() or None
        interview_meeting_link = (getattr(data, "meeting_link", None) or "").strip() or None
        if data.interview_type == "Online":
            interview_location = None
        elif data.interview_type == "Onsite":
            interview_meeting_link = None
        interviewer_email = getattr(interviewer_user, "email", None) if interviewer_user else scheduler_email

        effective_description = data.description or ""
        if is_combined_interview:
            positions_bullet = "Combined interview covering positions: " + ", ".join(included_job_names)
            effective_description = (
                f"{positions_bullet}\n{effective_description}".strip()
                if effective_description
                else positions_bullet
            )

        resolved_platform = (
            resolve_meeting_platform(interview_meeting_link, data.platform)
            if data.interview_type == "Online"
            else None
        )
        requested_stage = (getattr(data, "interview_stage", None) or "initial").strip().lower()
        if requested_stage not in ("initial", "final"):
            requested_stage = "initial"
        if requested_stage == "initial" and "final" in (data.title or "").lower():
            requested_stage = "final"

        interview_data = {
            "job_application_id": data.job_application_id,
            "interviewer_id": interviewer_id,
            "title": data.title,
            "description": effective_description,
            "start_time": start,
            "end_time": end,
            "interview_stage": requested_stage,
            "interview_type": data.interview_type or "Not specified",
            "instructions": data.instructions,
            "platform": resolved_platform,
            "location": interview_location if data.interview_type != "Online" else None,
            "meeting_link": interview_meeting_link if data.interview_type != "Onsite" else None,
            "is_combined": is_combined_interview,
            "combined_application_ids": combined_app_id_list,
        }
        if hasattr(data, "call_language") and data.call_language:
            interview_data["call_language"] = data.call_language
        interview = await InterviewRepository.create_interview(db, interview_data)
        await InterviewRepository.commit_changes(db)

        # Automatically update ALL included applications to Interview Scheduled (or Final Interview) upon booking
        current_app_status = (getattr(application, "status", None) or "PENDING").upper()
        try:
            from app.services.status_management_service import apply_application_status_change, normalize_status
            from app.models.shortlist_roster import ShortlistRosterItem
            from sqlalchemy import select

            target_sched_status = "Final Interview" if requested_stage == "final" else "Interview Scheduled"

            for inc_app in included_apps:
                inc_norm = normalize_status(inc_app.status)
                if requested_stage == "final":
                    if inc_norm in {
                        "Submitted",
                        "Under Review",
                        "Shortlisted",
                        "Interview Scheduled",
                        "Interviewed",
                        "Passed initial interview",
                        "Assessment",
                        "On Hold",
                    }:
                        await apply_application_status_change(
                            db=db,
                            application=inc_app,
                            new_status="Final Interview",
                            changed_by=getattr(scheduler_user, "email", "HR") if scheduler_user else "HR",
                            change_type="auto",
                            reason=f"auto: final interview scheduled for {data.title}",
                            send_email=False,
                            send_notification=False,
                        )
                elif inc_norm in {"Submitted", "Under Review", "Shortlisted", "On Hold"}:
                    if is_combined_interview:
                        sched_reason = f"auto: combined interview scheduled ({job_name})"
                    elif inc_norm in {"Submitted", "Under Review"}:
                        sched_reason = f"auto: interview scheduled directly from {inc_norm} for {data.title}"
                    else:
                        sched_reason = f"auto: interview scheduled for {data.title}"

                    # Avoid sending duplicate status emails — single interview invite email is sent below
                    await apply_application_status_change(
                        db=db,
                        application=inc_app,
                        new_status="Interview Scheduled",
                        changed_by=getattr(scheduler_user, "email", "HR") if scheduler_user else "HR",
                        change_type="auto",
                        reason=sched_reason,
                        send_email=False,
                        send_notification=False,
                    )

                # Always sync any shortlist roster items for this application
                roster_items_stmt = select(ShortlistRosterItem).where(ShortlistRosterItem.application_id == inc_app.id)
                roster_items_res = await db.execute(roster_items_stmt)
                for r_item in roster_items_res.scalars().all():
                    if requested_stage == "final":
                        if r_item.stage not in {"Not selected", "Not Selected", "Offer Accepted"}:
                            r_item.stage = "Final Interview"
                            r_item.updated_at = datetime.utcnow()
                    elif r_item.stage not in {
                        "Interviewed",
                        "Passed initial interview",
                        "Assessment",
                        "Final Interview",
                        "Selected",
                        "Offer Sent",
                        "Offer Accepted",
                        "Not selected",
                        "Not Selected",
                    }:
                        r_item.stage = target_sched_status
                        r_item.updated_at = datetime.utcnow()
            await db.commit()

            await InterviewRepository.add_interview_log(
                db,
                interview.id,
                "STATUS_UPDATE",
                (
                    f"Combined interview scheduled for {len(included_apps)} position(s): {job_name}"
                    if is_combined_interview
                    else f"Candidate application status automatically updated from {current_app_status} to Interview Scheduled upon scheduling"
                ),
            )
            await InterviewRepository.commit_changes(db)
        except Exception as e_status:
            logger.error(f"Error updating application status to Interview Scheduled: {e_status}")

        # 3. Create Google Calendar Event via centralized service if credentials exist
        attendees = []
        if candidate_email and not candidate_email.strip().lower().endswith(".local"):
            attendees.append({"email": candidate_email})

        # Add HR scheduler to Google Calendar attendees
        if scheduler_user and getattr(scheduler_user, "email", None):
            if scheduler_user.email not in [a["email"] for a in attendees]:
                attendees.append({"email": scheduler_user.email})

        # Add Panelists to Google Calendar attendees
        for p_user in panel_recipients:
            if p_user.email not in [a["email"] for a in attendees]:
                attendees.append({"email": p_user.email})

        if credentials_json:
            try:
                cal_desc = f"{interview.description or ''}\n{details_for_interview(interview)}"
                event = await asyncio.to_thread(
                    create_real_google_event,
                    credentials_json,
                    calendar_id='primary',
                    summary=data.title,
                    start_dt=data.start_time.isoformat(),
                    end_dt=data.end_time.isoformat(),
                    description=cal_desc,
                    location=interview_location or '',
                    is_all_day=False,
                    attendees=attendees,
                    create_meet_link=False,
                    interview_id=interview.id,
                )

                if event:
                    interview.google_event_id = event.get('id')
                    await InterviewRepository.commit_changes(db)
            except (GoogleCalendarRateLimitError, GoogleCalendarTimeoutError) as e_cal:
                try:
                    await InterviewRepository.delete_interview(db, interview)
                    application.status = current_app_status
                    await db.commit()
                except Exception as comp_err:
                    logger.error(f"Compensation cleanup error: {comp_err}")
                logger.error(f"Google Calendar API rate limit/timeout: {e_cal}. Rolled back interview {interview.id} (no partial booking).")
                raise ValueError(str(e_cal))
            except Exception as e:
                is_429 = _is_rate_limit_error(e)
                is_timeout = _is_timeout_error(e)
                if is_429 or is_timeout:
                    try:
                        await InterviewRepository.delete_interview(db, interview)
                        application.status = current_app_status
                        await db.commit()
                    except Exception as comp_err:
                        logger.error(f"Compensation cleanup error: {comp_err}")
                    msg = (
                        "Google Calendar API rate limit exceeded (429). The interview could not be scheduled. No booking was created. Please try again later."
                        if is_429
                        else "Google Calendar API request timed out. The interview could not be scheduled. No booking was created. Please try again later."
                    )
                    logger.error(f"{msg} Detail: {e}. Rolled back interview {interview.id} (no partial booking).")
                    raise ValueError(msg)
                print(f"Warning: Could not create event on Google Calendar: {e}")

        # 4. Email Invites: Candidate, HR, and Panel (deduplicated per recipient email)
        notified_emails: set[str] = set()

        # (a) Candidate Invite
        if candidate_email:
            notified_emails.add(candidate_email.strip().lower())
            try:
                email_sent = await email_service.send_interview_invitation_email(
                    to_email=candidate_email,
                    candidate_name=candidate_name,
                    job_title=job_name,
                    interview_title=data.title,
                    start_time=data.start_time,
                    end_time=data.end_time,
                    interviewer_name=interviewer_name,
                    notes="\n".join(filter(None, [data.description, data.instructions])),
                    location=interview_location,
                    meeting_link=interview_meeting_link,
                    interviewer_email=interviewer_email,
                    custom_subject=getattr(data, "custom_email_subject", None),
                    custom_message=getattr(data, "custom_email_message", None),
                    db=db,
                )
                if email_sent:
                    try:
                        await InterviewRepository.add_interview_log(
                            db, interview.id, "EMAIL_SENT", f"Interview invitation email sent to candidate {candidate_email}"
                        )
                        await InterviewRepository.commit_changes(db)
                    except Exception as log_err:
                        await db.rollback()
                        logger.warning(f"Could not persist candidate email log: {log_err}")
            except Exception as e:
                print(f"Warning: Could not send interview invitation email to candidate: {e}")

        # (b) HR Confirmation Invite (skip if already notified with same address)
        if scheduler_email and scheduler_email.strip().lower() not in notified_emails:
            notified_emails.add(scheduler_email.strip().lower())
            try:
                email_sent = await email_service.send_interview_invitation_email(
                    to_email=scheduler_email,
                    candidate_name=candidate_name,
                    job_title=job_name,
                    interview_title=f"[HR Confirmation] {data.title}",
                    start_time=data.start_time,
                    end_time=data.end_time,
                    interviewer_name=interviewer_name,
                    notes=f"HR Copy - Candidate: {candidate_name} ({candidate_email or 'N/A'}). Notes: {data.description or 'None'}",
                    location=interview_location,
                    meeting_link=interview_meeting_link,
                    interviewer_email=interviewer_email,
                )
                if email_sent:
                    try:
                        await InterviewRepository.add_interview_log(
                            db, interview.id, "EMAIL_SENT", f"Interview confirmation email sent to HR {scheduler_email}"
                        )
                        await InterviewRepository.commit_changes(db)
                    except Exception as log_err:
                        await db.rollback()
                        logger.warning(f"Could not persist HR email log: {log_err}")
            except Exception as e:
                print(f"Warning: Could not send interview confirmation email to HR: {e}")

        # (c) Panel Invite(s) (skip duplicates already notified above)
        for p_user in panel_recipients:
            try:
                p_email = getattr(p_user, "email", None)
                p_name = getattr(p_user, "fullname", None) or "Panelist"
                if p_email and p_email.strip().lower() not in notified_emails:
                    notified_emails.add(p_email.strip().lower())
                    email_sent = await email_service.send_interview_invitation_email(
                        to_email=p_email,
                        candidate_name=candidate_name,
                        job_title=job_name,
                        interview_title=f"[Panel Invite] {data.title}",
                        start_time=data.start_time,
                        end_time=data.end_time,
                        interviewer_name=p_name,
                        notes=f"Panel Assignment - Candidate: {candidate_name} ({candidate_email or 'N/A'}). Notes: {data.description or 'None'}",
                        location=interview_location,
                        meeting_link=interview_meeting_link,
                        interviewer_email=interviewer_email,
                    )
                    if email_sent:
                        try:
                            await InterviewRepository.add_interview_log(
                                db, interview.id, "EMAIL_SENT", f"Interview panelist invitation email sent to {p_email}"
                            )
                            await InterviewRepository.commit_changes(db)
                        except Exception as log_err:
                            await db.rollback()
                            logger.warning(f"Could not persist panel email log: {log_err}")
            except Exception as e:
                print(f"Warning: Could not send interview invitation email to panelist: {e}")

        # 5. Send SMS notification, or log why no valid recipient could be found.
        message = await _build_interview_sms_message(
            db,
            "interview_scheduled",
            custom_sms_message=getattr(data, "custom_sms_message", None),
            candidate_name=candidate_name,
            job_title=job_name,
            interview_title=data.title,
            start_time=data.start_time,
            end_time=data.end_time,
            interviewer_name=interviewer_name,
            interviewer_email=interviewer_email,
            location=interview_location,
            meeting_link=interview_meeting_link,
            notes="\n".join(filter(None, [data.description, data.instructions])),
            candidate_email=candidate_email,
        )
        await _dispatch_candidate_sms(
            db,
            interview.id,
            candidate_phone,
            message,
            "SMS_SENT",
            "SMS interview notification queued",
        )

        # 6. Clear caches BEFORE WebSocket notification push so Candidate & HR dashboards refetch live DB state
        await _invalidate_interview_caches(getattr(application, "id", None))

        # In-App Notifications (pushes real-time WebSocket update to candidate & HR)
        try:
            from app.services.notification_service import create_notification
            time_str = data.start_time.strftime('%b %d, %Y at %I:%M %p')

            # Dedicated notification for Candidate
            if candidate_email:
                await create_notification(
                    db=db,
                    title="Interview Scheduled 📅",
                    message=f"Your interview for {job_name} has been scheduled.\n{details_for_interview(interview)}",
                    type="schedule",
                    target_role="CANDIDATE",
                    target_email=candidate_email,
                    sender_role="HR"
                )

            # Operational alert for HR
            await create_notification(
                db=db,
                title="Interview Scheduled",
                message=f"Interview with {candidate_name} for {job_name} scheduled on {time_str}.",
                type="schedule",
                target_role="HR",
                target_email=scheduler_email,
                sender_role="HR"
            )

            # Operational alert for Panelists
            for p_user in panel_recipients:
                p_em = getattr(p_user, "email", None)
                if p_em:
                    await create_notification(
                        db=db,
                        title="Panel Interview Assignment 📅",
                        message=f"You have been assigned as panelist for {candidate_name}'s interview for {job_name} on {time_str}.",
                        type="schedule",
                        target_role="HR",
                        target_email=p_em,
                        sender_role="HR"
                    )
        except Exception as e_notif:
            print(f"Warning: Could not create interview notification: {e_notif}")

        # Attach candidate and interviewer attributes for Pydantic response
        fresh_interview = await InterviewRepository.get_interview_by_id(db, interview.id)
        if fresh_interview:
            interview = fresh_interview
        _populate_candidate_info(interview, app_override=application, interviewer_override=user)
        return interview


async def _validate_interview_time_slot(
    db: AsyncSession,
    interview,
    start: datetime,
    end: datetime,
    interviewer_id: Optional[int],
):
    """Validate weekday, working hours, break window, interviewer conflicts, and candidate conflicts."""
    if start >= end:
        raise ValueError("End time must be after start time.")
    if start.weekday() > 4:
        raise ValueError("Interviews can only be scheduled on weekdays (Monday – Friday).")
    if start.hour < WORK_START_HOUR or end.hour > WORK_END_HOUR or (end.hour == WORK_END_HOUR and end.minute > 0):
        raise ValueError("Interviews must be scheduled within working hours (9:00 AM – 5:00 PM).")

    break_start = start.replace(hour=BREAK_START_HOUR, minute=0, second=0, microsecond=0)
    break_end = start.replace(hour=BREAK_END_HOUR, minute=0, second=0, microsecond=0)
    if start < break_end and end > break_start:
        raise ValueError("Interviews cannot be scheduled during break time (12:00 PM – 1:00 PM).")

    conflicts = await InterviewRepository.get_interviews_in_range_excluding(
        db, start, end, interview.id, interviewer_id=interviewer_id
    )
    if conflicts:
        raise ValueError("The selected time slot conflicts with an existing interview.")

    if interview.job_application_id:
        cand_interviews = await InterviewRepository.get_interviews_for_application(db, interview.job_application_id)
        cand_conflict = [
            iv for iv in cand_interviews
            if iv.id != interview.id
            and (iv.status or "").upper() not in INACTIVE_INTERVIEW_STATUSES
            and iv.start_time < end and iv.end_time > start
        ]
        if cand_conflict:
            raise ValueError("This candidate already has another interview scheduled at the selected time.")


async def update_interview(db: AsyncSession, interview_id: int, data: InterviewUpdateSchema, user_id: int, user_role: Optional[str] = None):
    """
    Modify/reschedule an interview and synchronize the update directly with Google Calendar.
    """
    interview = await InterviewRepository.get_interview_by_id(db, interview_id)
    if not interview:
        raise ValueError("Interview not found")

    # Ownership Verification
    is_admin = user_role in ["ADMIN", "SUPERADMIN"] if user_role else False
    is_owner = not interview.interviewer_id or interview.interviewer_id == user_id
    if not is_owner and not is_admin:
        raise PermissionError("You do not have permission to modify this interview. Only the assigned HR interviewer or an administrator can make changes.")

    venue_fields = {"interview_type", "location", "meeting_link", "instructions", "platform"}
    changes = data.model_dump(exclude_unset=True)
    merged = {key: changes.get(key, getattr(interview, key, None)) for key in venue_fields}
    if venue_fields.intersection(changes):
        kind = merged["interview_type"]
        if kind not in ("Onsite", "Online"):
            kind = "Online" if (merged["meeting_link"] or merged["platform"]) else "Onsite"
        if kind == "Online" and "meeting_link" in changes and "platform" not in changes:
            merged["platform"] = detect_meeting_platform(merged["meeting_link"])
        validate_interview_details(
            kind,
            merged["location"],
            merged["meeting_link"],
            merged["platform"] if kind == "Online" else None,
        )
        merged["interview_type"] = kind
        if kind == "Online":
            merged["location"] = None
            merged["platform"] = resolve_meeting_platform(merged["meeting_link"], merged["platform"])
        else:
            merged["meeting_link"] = None
            merged["platform"] = None
    details_changed = any(value != getattr(interview, key, None) for key, value in merged.items())
    details_changed = details_changed or any(
        key in changes and changes[key] != getattr(interview, key, None)
        for key in ("description", "title", "interviewer_id")
    )

    time_changed = False
    if data.start_time is not None or data.end_time is not None:
        start = (data.start_time or interview.start_time).replace(tzinfo=None)
        end = (data.end_time or interview.end_time).replace(tzinfo=None)
        interviewer_to_check = data.interviewer_id or interview.interviewer_id or user_id
        await _validate_interview_time_slot(db, interview, start, end, interviewer_to_check)

        if start != interview.start_time or end != interview.end_time:
            time_changed = True
        interview.start_time = start
        interview.end_time = end

    if data.title is not None:
        interview.title = data.title
    if data.description is not None:
        interview.description = data.description
    if data.interviewer_id is not None:
        interview.interviewer_id = data.interviewer_id
    if venue_fields.intersection(changes):
        for key, value in merged.items():
            setattr(interview, key, value.strip() if isinstance(value, str) else value)
    if hasattr(data, "call_language") and data.call_language is not None:
        interview.call_language = data.call_language
    status_changed = False
    if data.status is not None:
        old_status = interview.status
        interview.status = data.status
        if old_status != data.status:
            status_changed = True
            await InterviewRepository.add_interview_log(db, interview.id, "STATUS_CHANGE", f"Status changed to {data.status}")

    # If cancelling without rescheduling to a new slot, trigger full cancellation workflow
    if data.status == "CANCELED" and not time_changed:
        await InterviewRepository.update_interview(db, interview)
        return await cancel_interview(
            db,
            interview.id,
            user_id=user_id,
            user_role=user_role,
            reason=data.description,
            custom_email_subject=getattr(data, "custom_email_subject", None),
            custom_email_message=getattr(data, "custom_email_message", None),
            custom_sms_message=getattr(data, "custom_sms_message", None),
        )

    await InterviewRepository.add_interview_log(db, interview.id, "UPDATED", "Interview details modified")
    interview = await InterviewRepository.update_interview(db, interview)

    # Keep application(s) in Interview Scheduled and sync roster stage when rescheduling an active interview
    if (interview.status or "").upper() not in INACTIVE_INTERVIEW_STATUSES:
        try:
            from sqlalchemy import select
            from app.models.shortlist_roster import ShortlistRosterItem
            from app.services.status_management_service import (
                apply_application_status_change,
                is_resolved_status,
                is_withdrawn_status,
                normalize_status,
            )
            resched_app_ids = []
            if getattr(interview, "job_application_id", None):
                resched_app_ids.append(int(interview.job_application_id))
            for cid in (getattr(interview, "combined_application_ids", None) or []):
                try:
                    cid_int = int(cid)
                    if cid_int not in resched_app_ids:
                        resched_app_ids.append(cid_int)
                except (TypeError, ValueError):
                    continue
            for aid in resched_app_ids:
                a_obj = await InterviewRepository.get_job_application(db, aid)
                if not a_obj:
                    continue
                if is_withdrawn_status(a_obj.status):
                    raise ValueError("Cannot reschedule an interview for a withdrawn application.")
                if is_resolved_status(a_obj.status):
                    continue
                a_norm = normalize_status(a_obj.status)
                if a_norm in {"Submitted", "Under Review", "Shortlisted", "On Hold"}:
                    await apply_application_status_change(
                        db=db,
                        application=a_obj,
                        new_status="Interview Scheduled",
                        changed_by="HR",
                        change_type="auto",
                        reason="auto: interview rescheduled",
                        send_email=False,
                        send_notification=False,
                    )
                ri_res = await db.execute(
                    select(ShortlistRosterItem).where(ShortlistRosterItem.application_id == aid)
                )
                for ri in ri_res.scalars().all():
                    if ri.stage not in {"Interviewed", "Passed initial interview", "Not selected", "Not Selected"}:
                        ri.stage = "Interview Scheduled"
                        ri.updated_at = datetime.utcnow()
            await db.commit()
        except ValueError:
            raise
        except Exception as sync_err:
            logger.warning(f"Could not sync status/roster on reschedule for interview {interview.id}: {sync_err}")

    # Synchronize modification to Google Calendar if linked
    from app.repositories.auth_repository import AuthRepository
    scheduler_user = await AuthRepository.get_user_by_id_fresh(db, user_id)
    interviewer_to_sync = interview.interviewer_id or user_id
    user = await AuthRepository.get_user_by_id_fresh(db, interviewer_to_sync)
    credentials_json = _get_valid_credentials(user)
    if not credentials_json and interviewer_to_sync != user_id:
        user_fallback = await AuthRepository.get_user_by_id_fresh(db, user_id)
        credentials_json = _get_valid_credentials(user_fallback)
    if not credentials_json and scheduler_user:
        credentials_json = _get_valid_credentials(scheduler_user)

    application = await InterviewRepository.get_job_application(db, interview.job_application_id)

    # Collect panel recipients
    panel_recipients = []
    panelist_ids = list(getattr(data, "panelist_ids", None) or [])
    if interview.interviewer_id and interview.interviewer_id not in panelist_ids:
        panelist_ids.append(interview.interviewer_id)

    for pid in panelist_ids:
        p_user = await AuthRepository.get_user_by_id_fresh(db, pid)
        if p_user and getattr(p_user, "email", None):
            if not scheduler_user or p_user.email != getattr(scheduler_user, "email", None):
                panel_recipients.append(p_user)

    if credentials_json:
        if time_changed:
            old_event_id = interview.google_event_id
            if old_event_id:
                try:
                    await asyncio.to_thread(
                        delete_real_google_event,
                        credentials_json=credentials_json,
                        calendar_id="primary",
                        event_id=old_event_id,
                    )
                    await InterviewRepository.add_interview_log(
                        db, interview.id, "CALENDAR_SYNC", f"Removed old Google Calendar event {old_event_id}"
                    )
                except Exception as del_err:
                    print(f"Warning: Could not remove old Google Calendar event {old_event_id}: {del_err}")
                interview.google_event_id = None

            # Create new Google Calendar event for the rescheduled slot with updated attendees
            attendees = []
            notification_email = await _resolve_candidate_notification_email(db, application) if application else None
            if notification_email and not notification_email.strip().lower().endswith(".local"):
                attendees.append({"email": notification_email})
            if scheduler_user and getattr(scheduler_user, "email", None):
                attendees.append({"email": scheduler_user.email})
            for p_user in panel_recipients:
                if p_user.email not in [a["email"] for a in attendees]:
                    attendees.append({"email": p_user.email})

            try:
                cal_desc = f"{interview.description or ''}\n{details_for_interview(interview)}"
                new_event = await asyncio.to_thread(
                    create_real_google_event,
                    credentials_json,
                    calendar_id="primary",
                    summary=interview.title,
                    start_dt=interview.start_time.isoformat(),
                    end_dt=interview.end_time.isoformat(),
                    description=cal_desc,
                    location=getattr(interview, "location", None) or "",
                    is_all_day=False,
                    attendees=attendees,
                    create_meet_link=False,
                    interview_id=interview.id,
                )
                if new_event:
                    interview.google_event_id = new_event.get("id")
                    await InterviewRepository.add_interview_log(
                        db, interview.id, "CALENDAR_SYNC", f"Created new Google Calendar event {interview.google_event_id}"
                    )
                    await InterviewRepository.commit_changes(db)
            except Exception as create_err:
                print(f"Warning: Could not create new Google Calendar event: {create_err}")
        elif interview.google_event_id:
            try:
                summary_val = f"[CANCELED] {interview.title}" if interview.status == "CANCELED" else interview.title
                cal_status = "cancelled" if interview.status == "CANCELED" else "confirmed"
                await asyncio.to_thread(
                    update_real_google_event,
                    credentials_json=credentials_json,
                    calendar_id="primary",
                    event_id=interview.google_event_id,
                    summary=summary_val,
                    start_dt=interview.start_time.isoformat(),
                    end_dt=interview.end_time.isoformat(),
                    description=f"{interview.description or ''}\n{details_for_interview(interview)}",
                    location=interview.location or "",
                    status=cal_status,
                )
            except Exception as e:
                print(f"Warning: Could not modify Google Calendar event: {e}")

    # If rescheduled time changed, notify candidate, HR, and panel
    if (time_changed or details_changed) and application:
        # Resolve real target position title safely without triggering lazy-load on detached instance
        job_name = None
        try:
            app_dict = getattr(application, "__dict__", {})
            if "job" in app_dict and app_dict["job"] is not None:
                job_name = getattr(app_dict["job"], "job_title", None)
        except Exception:
            pass

        if not job_name and getattr(application, "job_id", None):
            from app.repositories.job_description_repository import JobDescriptionRepository
            try:
                job_desc = await JobDescriptionRepository.get_by_id(db, application.job_id)
                if job_desc and getattr(job_desc, "job_title", None):
                    job_name = job_desc.job_title
            except Exception:
                pass

        if not job_name:
            job_name = getattr(application, "job_title", None) or "Job Position"

        interviewer_name = user.fullname if user and getattr(user, 'fullname', None) else "Mariwasa HR Panel"
        interviewer_email = getattr(user, "email", None) if user else (getattr(scheduler_user, "email", None) if scheduler_user else None)
        iv_location = getattr(interview, "location", None)
        iv_meeting_link = getattr(interview, "meeting_link", None)

        # Deduplicate reschedule emails per recipient email address
        notified_resched_emails: set[str] = set()

        # 1. Candidate Reschedule Notification Email (always to account login email when linked)
        cand_notif_email = await _resolve_candidate_notification_email(db, application)
        if cand_notif_email:
            notified_resched_emails.add(cand_notif_email.strip().lower())
            try:
                email_sent = await email_service.send_interview_rescheduled_email(
                    to_email=cand_notif_email,
                    candidate_name=application.candidate_name or "Candidate",
                    job_title=job_name,
                    interview_title=interview.title,
                    start_time=interview.start_time,
                    end_time=interview.end_time,
                    interviewer_name=interviewer_name,
                    notes="\n".join(filter(None, [interview.description, getattr(interview, "instructions", None)])),
                    location=iv_location,
                    meeting_link=iv_meeting_link,
                    interviewer_email=interviewer_email,
                    custom_subject=getattr(data, "custom_email_subject", None),
                    custom_message=getattr(data, "custom_email_message", None),
                    db=db,
                )
                if email_sent:
                    await InterviewRepository.add_interview_log(
                        db, interview.id, "EMAIL_RESCHEDULED", f"Reschedule notification email sent to {cand_notif_email}"
                    )
                    await InterviewRepository.commit_changes(db)
            except Exception as e:
                print(f"Warning: Could not send reschedule email: {e}")

        # 2. HR Update / Confirmation Email (skip if already sent to this email)
        if scheduler_user and getattr(scheduler_user, "email", None) and scheduler_user.email.strip().lower() not in notified_resched_emails:
            notified_resched_emails.add(scheduler_user.email.strip().lower())
            try:
                email_sent = await email_service.send_interview_rescheduled_email(
                    to_email=scheduler_user.email,
                    candidate_name=application.candidate_name or "Candidate",
                    job_title=job_name,
                    interview_title=f"[HR Update] {interview.title}",
                    start_time=interview.start_time,
                    end_time=interview.end_time,
                    interviewer_name=interviewer_name,
                    notes=f"HR Copy - Candidate: {application.candidate_name or 'Candidate'} ({application.candidate_email or 'N/A'}). Notes: {interview.description or 'None'}",
                    location=iv_location,
                    meeting_link=iv_meeting_link,
                    interviewer_email=interviewer_email,
                )
                if email_sent:
                    await InterviewRepository.add_interview_log(
                        db, interview.id, "EMAIL_RESCHEDULED", f"Reschedule update email sent to HR {scheduler_user.email}"
                    )
                    await InterviewRepository.commit_changes(db)
            except Exception as e:
                print(f"Warning: Could not send reschedule email to HR: {e}")

        # 3. Panelist Update Email(s) (skip duplicates already notified)
        for p_user in panel_recipients:
            p_email = getattr(p_user, "email", None)
            if not p_email or p_email.strip().lower() in notified_resched_emails:
                continue
            notified_resched_emails.add(p_email.strip().lower())
            try:
                email_sent = await email_service.send_interview_rescheduled_email(
                    to_email=p_email,
                    candidate_name=application.candidate_name or "Candidate",
                    job_title=job_name,
                    interview_title=f"[Panel Update] {interview.title}",
                    start_time=interview.start_time,
                    end_time=interview.end_time,
                    interviewer_name=p_user.fullname or interviewer_name,
                    notes=f"Panel Update - Candidate: {application.candidate_name or 'Candidate'} ({application.candidate_email or 'N/A'}). Notes: {interview.description or 'None'}",
                    location=iv_location,
                    meeting_link=iv_meeting_link,
                    interviewer_email=interviewer_email,
                )
                if email_sent:
                    await InterviewRepository.add_interview_log(
                        db, interview.id, "EMAIL_RESCHEDULED", f"Reschedule update email sent to panelist {p_email}"
                    )
                    await InterviewRepository.commit_changes(db)
            except Exception as e:
                print(f"Warning: Could not send reschedule email to panelist: {e}")

        # 4. SMS Notification to Candidate
        candidate_phone = await _resolve_candidate_phone(db, application)
        message = await _build_interview_sms_message(
            db,
            "interview_rescheduled",
            custom_sms_message=getattr(data, "custom_sms_message", None),
            candidate_name=application.candidate_name or "Candidate",
            job_title=job_name,
            interview_title=interview.title,
            start_time=interview.start_time,
            end_time=interview.end_time,
            interviewer_name=interviewer_name,
            interviewer_email=interviewer_email,
            location=iv_location,
            meeting_link=iv_meeting_link,
            notes="\n".join(filter(None, [interview.description, getattr(interview, "instructions", None)])),
            candidate_email=cand_notif_email,
        )
        await _dispatch_candidate_sms(
            db,
            interview.id,
            candidate_phone,
            message,
            "SMS_RESCHEDULED",
            "Reschedule SMS notification queued",
        )

        # 5. In-App Notifications for Candidate, HR, and Panel (clear caches first for instant real-time UI sync)
        await _invalidate_interview_caches(getattr(application, "id", None))
        try:
            from app.services.notification_service import create_notification
            time_str = interview.start_time.strftime('%b %d, %Y at %I:%M %p')

            if cand_notif_email:
                await create_notification(
                    db=db,
                    title="Interview Rescheduled 📅",
                    message=f"Your interview for {job_name} has been updated.\n{details_for_interview(interview)}",
                    type="schedule",
                    target_role="CANDIDATE",
                    target_email=cand_notif_email,
                    sender_role="HR"
                )

            await create_notification(
                db=db,
                title="Interview Rescheduled",
                message=f"Interview with {application.candidate_name} for {job_name} rescheduled to {time_str}.",
                type="schedule",
                target_role="HR",
                sender_role="HR"
            )

            for p_user in panel_recipients:
                if getattr(p_user, "email", None):
                    await create_notification(
                        db=db,
                        title="Panel Interview Rescheduled 📅",
                        message=f"Panel interview with {application.candidate_name} for {job_name} has been rescheduled to {time_str}.",
                        type="schedule",
                        target_role="PANELIST",
                        target_email=p_user.email,
                        sender_role="HR"
                    )
        except Exception as e_notif:
            print(f"Warning: Could not create interview reschedule notification: {e_notif}")
    elif status_changed and application:
        # Handle status-only updates (e.g. Mark Completed / No Show) cleanly and broadcast real-time update
        st_up = (interview.status or "").upper()
        if st_up == "COMPLETED":
            try:
                from app.services.status_management_service import (
                    apply_application_status_change,
                    normalize_status,
                )
                if normalize_status(application.status) == "Interview Scheduled":
                    await apply_application_status_change(
                        db=db,
                        application=application,
                        new_status="Interviewed",
                        changed_by=getattr(scheduler_user, "email", None) or "HR",
                        change_type="auto",
                        reason=f"Interview marked as completed ({interview.title})",
                        send_email=False,
                        send_notification=False,
                    )
            except Exception as comp_err:
                logger.warning(f"Could not advance application status on completed interview {interview.id}: {comp_err}")

        await _invalidate_interview_caches(getattr(application, "id", None))
        try:
            from app.services.notification_service import create_notification
            cand_notif_email = await _resolve_candidate_notification_email(db, application)
            job_name = getattr(application, "job_title", None) or "Position"
            if cand_notif_email:
                label = "Completed" if st_up == "COMPLETED" else st_up.replace("_", " ").title()
                await create_notification(
                    db=db,
                    title=f"Interview {label}",
                    message=f"Your interview session ({interview.title}) for {job_name} has been marked as {label}.",
                    type="schedule",
                    target_role="CANDIDATE",
                    target_email=cand_notif_email,
                    sender_role="HR",
                )
        except Exception as st_notif_err:
            logger.warning(f"Could not send interview status update notification: {st_notif_err}")

    fresh_interview = await InterviewRepository.get_interview_by_id(db, interview.id)
    if fresh_interview:
        interview = fresh_interview
    _populate_candidate_info(interview, app_override=application, interviewer_override=user)
    return interview


async def delete_interview(db: AsyncSession, interview_id: int, user_id: int, user_role: Optional[str] = None):
    """
    Delete an interview and delete its corresponding event from Google Calendar.
    """
    interview = await InterviewRepository.get_interview_by_id(db, interview_id)
    if not interview:
        raise ValueError("Interview not found")

    # Ownership Verification
    is_admin = user_role in ["ADMIN", "SUPERADMIN"] if user_role else False
    is_owner = not interview.interviewer_id or interview.interviewer_id == user_id
    if not is_owner and not is_admin:
        raise PermissionError("You do not have permission to delete this interview. Only the assigned HR interviewer or an administrator can make changes.")

    from app.repositories.auth_repository import AuthRepository
    interviewer_to_sync = interview.interviewer_id or user_id
    user = await AuthRepository.get_user_by_id_fresh(db, interviewer_to_sync)
    credentials_json = _get_valid_credentials(user)
    if not credentials_json and interviewer_to_sync != user_id:
        user_fallback = await AuthRepository.get_user_by_id_fresh(db, user_id)
        credentials_json = _get_valid_credentials(user_fallback)

    if credentials_json and interview.google_event_id:
        try:
            await asyncio.to_thread(
                delete_real_google_event,
                credentials_json=credentials_json,
                calendar_id="primary",
                event_id=interview.google_event_id,
            )
        except Exception as e:
            print(f"Warning: Could not delete Google Calendar event: {e}")

    iv_was_active = (interview.status or "").upper() not in INACTIVE_INTERVIEW_STATUSES
    deleted_iv_snapshot = interview
    actor_email = getattr(user, "email", None) or "HR"
    application_before_delete = await InterviewRepository.get_job_application(db, interview.job_application_id) if interview.job_application_id else None
    cand_notif_email = await _resolve_candidate_notification_email(db, application_before_delete) if application_before_delete else None
    deleted_title = interview.title or "Interview Session"
    await InterviewRepository.delete_interview(db, interview)
    if iv_was_active:
        try:
            await _revert_applications_after_interview_cancelled(
                db=db,
                interview=deleted_iv_snapshot,
                actor_email=actor_email,
                reason="Interview deleted by HR",
                exclude_interview_id=interview_id,
            )
        except Exception as rev_err:
            logger.warning(f"Could not revert application status after deleting interview {interview_id}: {rev_err}")
    await _invalidate_interview_caches(getattr(application_before_delete, "id", None))
    if cand_notif_email:
        try:
            from app.services.notification_service import create_notification
            await create_notification(
                db=db,
                title="Interview Schedule Removed",
                message=f"Your scheduled interview ({deleted_title}) has been removed by HR.",
                type="schedule",
                target_role="CANDIDATE",
                target_email=cand_notif_email,
                sender_role="HR",
            )
        except Exception as del_notif_err:
            logger.warning(f"Could not send delete interview notification: {del_notif_err}")
    return True


async def get_all_interviews(db: AsyncSession):
    """Fetch all interviews for the scheduling module."""
    interviews = await InterviewRepository.get_all_interviews(db)
    return [_populate_candidate_info(iv) for iv in interviews]


async def get_calendar_feed(
    db: AsyncSession,
    user_id: int,
    time_min: str = None,
    time_max: str = None,
    hr_id: Optional[int] = None,
    bypass_cache: bool = False,
):
    """
    Unified calendar feed:
      1. Returns all database interviews with candidate information.
      2. Google Calendar events are strictly per-user: ONLY the currently authenticated user's own
         linked Google Calendar events (or the explicitly selected hr_id's linked Google Calendar)
         are fetched and displayed—never shared or leaked from other users' Google accounts.
      3. Pushes any unsynced active interviews belonging to this user to their own Google Calendar.
    """
    from app.repositories.auth_repository import AuthRepository
    sync_user_id = hr_id if hr_id else user_id
    user = await AuthRepository.get_user_by_id_fresh(db, sync_user_id) if sync_user_id else None
    credentials_json = _get_valid_credentials(user)
    if user:
        try:
            await db.commit()
            await AuthRepository.invalidate_user_cache(user)
        except Exception:
            pass

    # Fetch DB interviews
    db_interviews = await InterviewRepository.get_all_interviews(db)
    if hr_id:
        db_interviews = [iv for iv in db_interviews if iv.interviewer_id == hr_id]

    is_real_oauth_creds = bool(credentials_json and '"client_id"' in credentials_json)

    # Auto-push any active DB interviews assigned to this user (or unassigned) that do not have a google_event_id yet
    # strictly using THIS user's own Google Calendar credentials (never another user's credentials).
    if is_real_oauth_creds and user:
        for iv in db_interviews:
            iv_status = (getattr(iv, "status", "") or "").upper()
            is_users_interview = (not getattr(iv, "interviewer_id", None)) or (iv.interviewer_id == user.id)
            if is_users_interview and not getattr(iv, "google_event_id", None) and iv_status not in INACTIVE_INTERVIEW_STATUSES:
                try:
                    _populate_candidate_info(iv)
                    attendees = []
                    cand_em = await _resolve_candidate_notification_email(db, iv.job_application) if iv.job_application else None
                    if cand_em and not cand_em.strip().lower().endswith(".local"):
                        attendees.append({"email": cand_em})
                    iv_em = getattr(iv, "interviewer_email", None)
                    if iv_em and iv_em not in [a["email"] for a in attendees]:
                        attendees.append({"email": iv_em})
                    if getattr(user, "email", None) and user.email not in [a["email"] for a in attendees]:
                        attendees.append({"email": user.email})
                    user_em = _extract_google_account_email(user, credentials_json) or getattr(user, "email", None)
                    if user_em and user_em not in [a["email"] for a in attendees]:
                        attendees.append({"email": user_em})

                    cal_desc = getattr(iv, "description", None) or ""
                    if getattr(iv, "meeting_link", None):
                        cal_desc = f"{cal_desc}\n{details_for_interview(iv)}".strip()

                    created_ev = await asyncio.to_thread(
                        create_real_google_event,
                        credentials_json,
                        calendar_id="primary",
                        summary=iv.title,
                        start_dt=iv.start_time.isoformat(),
                        end_dt=iv.end_time.isoformat(),
                        description=cal_desc,
                        location=getattr(iv, "location", None) or "",
                        is_all_day=False,
                        attendees=attendees,
                        create_meet_link=False,
                        interview_id=iv.id,
                    )
                    if created_ev and created_ev.get("id"):
                        iv.google_event_id = created_ev.get("id")
                        await InterviewRepository.add_interview_log(
                            db, iv.id, "CALENDAR_SYNC", f"Synchronized interview to Google Calendar ({iv.google_event_id})"
                        )
                        await InterviewRepository.commit_changes(db)
                except Exception as push_err:
                    logger.warning(f"Could not auto-push interview {iv.id} to Google Calendar: {push_err}")

    interviews_map = {iv.google_event_id: iv for iv in db_interviews if iv.google_event_id}

    google_events = []
    seen_google_event_keys = set()

    # Strictly per-user Google Calendar events: ONLY fetch from the current user's (or selected hr_id's)
    # own Google credentials. Never pull events from other HR users' Google Calendars.
    creds_sources = []
    if credentials_json and user:
        creds_sources.append((credentials_json, user, True))

    for source_creds, source_user, _is_primary_source in creds_sources:
        try:
            source_is_real = '"client_id"' in source_creds
            if source_is_real:
                raw_events = await asyncio.to_thread(
                    get_all_calendars_google_events,
                    credentials_json=source_creds,
                    max_results=150,
                    time_min=time_min,
                    time_max=time_max,
                    bypass_cache=bypass_cache,
                )
            else:
                raw_events = await asyncio.to_thread(
                    get_real_google_events,
                    credentials_json=source_creds,
                    calendar_id="primary",
                    max_results=150,
                    time_min=time_min,
                    time_max=time_max,
                    bypass_cache=bypass_cache,
                )
            if raw_events:
                for ev in raw_events:
                    ev_id = ev.get("id")
                    if ev_id in interviews_map:
                        # Match: Check if modified on Google Calendar directly
                        linked_iv = interviews_map[ev_id]
                        g_start_str = ev.get("start_datetime")
                        g_end_str = ev.get("end_datetime")

                        if g_start_str and g_end_str and not ev.get("is_all_day"):
                            try:
                                clean_start = g_start_str.replace("Z", "+00:00")
                                clean_end = g_end_str.replace("Z", "+00:00")
                                dt_start = datetime.fromisoformat(clean_start).replace(tzinfo=None)
                                dt_end = datetime.fromisoformat(clean_end).replace(tzinfo=None)

                                has_time_diff = abs((dt_start - linked_iv.start_time).total_seconds()) > 60
                                if has_time_diff:
                                    linked_iv.start_time = dt_start
                                    linked_iv.end_time = dt_end
                                    await InterviewRepository.add_interview_log(
                                        db, linked_iv.id, "GOOGLE_SYNC", f"Synchronized time update from Google Calendar ({dt_start})"
                                    )
                                    await InterviewRepository.commit_changes(db)
                            except Exception as parse_err:
                                print(f"Error parsing date during sync: {parse_err}")
                    else:
                        # Check if this Google event is a copy of an active DB interview (by title + start time)
                        # or an orphaned interview event from a deleted application.
                        is_duplicate_iv = False
                        ev_summary = (ev.get("summary") or "").strip().lower()
                        g_start_str = ev.get("start_datetime")
                        if g_start_str and not ev.get("is_all_day"):
                            try:
                                dt_start = datetime.fromisoformat(g_start_str.replace("Z", "+00:00")).replace(tzinfo=None)
                                for iv in db_interviews:
                                    if (iv.title or "").strip().lower() == ev_summary and abs((dt_start - iv.start_time).total_seconds()) < 60:
                                        if not iv.google_event_id:
                                            iv.google_event_id = ev_id
                                            await InterviewRepository.commit_changes(db)
                                        is_duplicate_iv = True
                                        break
                            except Exception:
                                pass
                        if not is_duplicate_iv and is_real_oauth_creds and ev_summary.startswith("interview with "):
                            # Orphaned interview event on Google Calendar whose application/interview was deleted from the DB
                            is_duplicate_iv = True
                        if not is_duplicate_iv:
                            # Deduplicate holidays/shared events across multiple connected HR calendars
                            dedup_key = (ev.get("summary"), ev.get("start_datetime"), ev.get("end_datetime")) if ev.get("is_holiday") else (ev_id, ev.get("start_datetime"))
                            if dedup_key not in seen_google_event_keys:
                                seen_google_event_keys.add(dedup_key)
                                ev_copy = dict(ev)
                                if source_user:
                                    ev_copy["interviewer_id"] = getattr(source_user, "id", None)
                                    ev_copy["interviewer_name"] = getattr(source_user, "fullname", None)
                                    ev_copy["interviewer_email"] = _extract_google_account_email(source_user, source_creds) or getattr(source_user, "email", None)
                                google_events.append(ev_copy)
        except Exception as e:
            print(f"Warning: Could not fetch Google Calendar events: {e}")

    formatted_interviews = [_populate_candidate_info(iv) for iv in db_interviews]
    connected_email = _extract_google_account_email(user, credentials_json)
    return {
        "interviews": formatted_interviews,
        "google_events": google_events,
        "google_connected": bool(credentials_json),
        "google_account": connected_email if credentials_json else None,
    }


async def get_google_calendar_status(db: AsyncSession, user_id: int):
    from app.repositories.auth_repository import AuthRepository
    user = await AuthRepository.get_user_by_id_fresh(db, user_id)
    if not user or not user.google_credentials:
        return {
            "connected": False,
            "email": None,
            "message": "Google Calendar is not connected. Connect your Google account to sync schedules."
        }
    valid_creds = _get_valid_credentials(user)
    try:
        await db.commit()
        await AuthRepository.invalidate_user_cache(user)
    except Exception:
        pass
    if not valid_creds:
        return {
            "connected": False,
            "email": user.email,
            "expired": True,
            "message": "Google Calendar connection expired or revoked. Please reconnect your account."
        }
    connected_email = _extract_google_account_email(user, valid_creds)
    return {
        "connected": True,
        "email": connected_email,
        "message": "Google Calendar is connected and synchronizing."
    }


async def get_calendar_events(db: AsyncSession, user_id: int):
    from app.repositories.auth_repository import AuthRepository
    user = await AuthRepository.get_user_by_id_fresh(db, user_id)
    credentials_json = _get_valid_credentials(user)
    
    if credentials_json:
        events = await asyncio.to_thread(
            get_real_google_events,
            credentials_json,
            calendar_id="primary",
            max_results=50
        )
        return events or []
    return []


async def _revert_applications_after_interview_cancelled(
    db: AsyncSession,
    interview,
    actor_email: str,
    reason: Optional[str] = None,
    exclude_interview_id: Optional[int] = None,
) -> None:
    """
    When an interview is cancelled or deleted, return affected applications that are still in
    'Interview Scheduled' (and have no other active interview) back to their previous status
    ('Shortlisted' if in a shortlist roster or previously shortlisted, otherwise 'Under Review'),
    while keeping shortlist roster membership intact and syncing roster stage to 'Shortlisted'.
    """
    from sqlalchemy import select
    from app.models.shortlist_roster import ShortlistRosterItem
    from app.models.status_history import ApplicationStatusHistory
    from app.services.status_management_service import (
        apply_application_status_change,
        is_resolved_status,
        is_withdrawn_status,
        normalize_status,
    )

    affected_ids = []
    if getattr(interview, "job_application_id", None):
        affected_ids.append(int(interview.job_application_id))
    for cid in (getattr(interview, "combined_application_ids", None) or []):
        try:
            cid_int = int(cid)
            if cid_int not in affected_ids:
                affected_ids.append(cid_int)
        except (TypeError, ValueError):
            continue

    for app_id in affected_ids:
        app = await InterviewRepository.get_job_application(db, app_id)
        if not app:
            continue
        if is_withdrawn_status(app.status) or is_resolved_status(app.status):
            continue
        cur_norm = normalize_status(app.status)
        if cur_norm not in ("Interview Scheduled", "Final Interview"):
            continue

        # Only revert if no OTHER active interview remains for this application
        app_ivs = await InterviewRepository.get_interviews_for_application(db, app_id)
        has_other_active = any(
            iv.id != (exclude_interview_id or interview.id)
            and (iv.status or "").upper() not in INACTIVE_INTERVIEW_STATUSES
            for iv in app_ivs
        )
        if has_other_active:
            continue

        # Check shortlist roster membership (keep roster membership!)
        ri_res = await db.execute(
            select(ShortlistRosterItem).where(ShortlistRosterItem.application_id == app_id)
        )
        roster_items = list(ri_res.scalars().all())

        target_prev = None
        if cur_norm == "Final Interview":
            # Revert a canceled Final Interview back to its prior post-initial stage (Assessment or Passed initial interview)
            hist_res = await db.execute(
                select(ApplicationStatusHistory)
                .where(ApplicationStatusHistory.application_id == app_id)
                .order_by(ApplicationStatusHistory.created_at.desc(), ApplicationStatusHistory.id.desc())
            )
            for h in hist_res.scalars().all():
                if normalize_status(h.new_status) == "Final Interview" and h.old_status:
                    prev_norm = normalize_status(h.old_status)
                    if prev_norm in ("Assessment", "Passed initial interview", "Interviewed", "Shortlisted", "Under Review"):
                        target_prev = prev_norm
                        break
            if not target_prev:
                target_prev = "Passed initial interview"
        else:
            target_prev = "Shortlisted" if roster_items else None
            if not target_prev:
                # Inspect status history to find the status immediately prior to Interview Scheduled
                hist_res = await db.execute(
                    select(ApplicationStatusHistory)
                    .where(ApplicationStatusHistory.application_id == app_id)
                    .order_by(ApplicationStatusHistory.created_at.desc(), ApplicationStatusHistory.id.desc())
                )
                for h in hist_res.scalars().all():
                    if normalize_status(h.new_status) == "Interview Scheduled" and h.old_status:
                        prev_norm = normalize_status(h.old_status)
                        if prev_norm == "Shortlisted":
                            target_prev = "Shortlisted"
                        elif prev_norm in ("Under Review", "Submitted"):
                            target_prev = "Under Review"
                        break
                if not target_prev:
                    target_prev = "Under Review"

        revert_reason = (
            f"Interview cancelled ({reason.strip()}); returned to {target_prev}"
            if reason and reason.strip()
            else f"Interview cancelled; returned to {target_prev}"
        )
        await apply_application_status_change(
            db=db,
            application=app,
            new_status=target_prev,
            changed_by=actor_email or "HR",
            change_type="auto",
            reason=revert_reason,
            send_email=False,
            send_notification=False,
        )

        # Keep roster membership intact and move roster stage back to Shortlisted
        if roster_items:
            now_ts = datetime.utcnow()
            for ri in roster_items:
                ri.stage = "Shortlisted"
                ri.updated_at = now_ts
            await db.commit()


async def cancel_interview(
    db: AsyncSession,
    interview_id: int,
    user_id: int,
    user_role: Optional[str] = None,
    reason: Optional[str] = None,
    panelist_ids: Optional[List[int]] = None,
    custom_email_subject: Optional[str] = None,
    custom_email_message: Optional[str] = None,
    custom_sms_message: Optional[str] = None,
):
    """
    Cancel an interview:
    1. Remove corresponding Google Calendar event from all participant calendars.
    2. Notify participants (candidate, HR interviewer, panel).
    3. Update interview status to CANCELED.
    """
    interview = await InterviewRepository.get_interview_by_id(db, interview_id)
    if not interview:
        raise ValueError("Interview not found")

    # Ownership Verification
    is_admin = user_role in ["ADMIN", "SUPERADMIN"] if user_role else False
    is_owner = not interview.interviewer_id or interview.interviewer_id == user_id
    if not is_owner and not is_admin:
        raise PermissionError("You do not have permission to cancel this interview. Only the assigned HR interviewer or an administrator can make changes.")

    # 1. Update status to CANCELED and persist cleanly
    interview.status = "CANCELED"
    await InterviewRepository.add_interview_log(db, interview.id, "STATUS_CHANGE", "Status changed to CANCELED")
    interview = await InterviewRepository.update_interview(db, interview)

    # 1b. Revert affected application(s) from Interview Scheduled back to Shortlisted or Under Review (keep roster membership)
    from app.repositories.auth_repository import AuthRepository
    scheduler_user = await AuthRepository.get_user_by_id_fresh(db, user_id)
    try:
        await _revert_applications_after_interview_cancelled(
            db=db,
            interview=interview,
            actor_email=getattr(scheduler_user, "email", None) or "HR",
            reason=reason,
            exclude_interview_id=interview.id,
        )
    except Exception as rev_err:
        logger.warning(f"Could not revert application status on interview cancellation {interview.id}: {rev_err}")

    # 2. Synchronize removal to Google Calendar
    interviewer_to_sync = interview.interviewer_id or user_id
    user = await AuthRepository.get_user_by_id_fresh(db, interviewer_to_sync)
    credentials_json = _get_valid_credentials(user)
    if not credentials_json and interviewer_to_sync != user_id:
        user_fallback = await AuthRepository.get_user_by_id_fresh(db, user_id)
        credentials_json = _get_valid_credentials(user_fallback)
    if not credentials_json and scheduler_user:
        credentials_json = _get_valid_credentials(scheduler_user)

    old_event_id = interview.google_event_id
    if credentials_json and old_event_id:
        try:
            await asyncio.to_thread(
                delete_real_google_event,
                credentials_json=credentials_json,
                calendar_id="primary",
                event_id=old_event_id,
            )
            await InterviewRepository.add_interview_log(
                db, interview.id, "CALENDAR_SYNC", f"Removed Google Calendar event {old_event_id} due to cancellation"
            )
        except Exception as e:
            print(f"Warning: Could not remove Google Calendar event on cancellation: {e}")
        interview.google_event_id = None
        await InterviewRepository.commit_changes(db)

    # 3. Notify participants
    application = await InterviewRepository.get_job_application(db, interview.job_application_id)
    if application:
        job_name = None
        try:
            app_dict = getattr(application, "__dict__", {})
            if "job" in app_dict and app_dict["job"] is not None:
                job_name = getattr(app_dict["job"], "job_title", None)
        except Exception:
            pass

        if not job_name and getattr(application, "job_id", None):
            from app.repositories.job_description_repository import JobDescriptionRepository
            try:
                job_desc = await JobDescriptionRepository.get_by_id(db, application.job_id)
                if job_desc and getattr(job_desc, "job_title", None):
                    job_name = job_desc.job_title
            except Exception:
                pass

        if not job_name:
            job_name = getattr(application, "job_title", None) or "Job Position"

        interviewer_name = user.fullname if user and getattr(user, "fullname", None) else "Mariwasa HR Panel"
        interviewer_email = getattr(user, "email", None) if user else (getattr(scheduler_user, "email", None) if scheduler_user else None)
        iv_location = getattr(interview, "location", None)

        panel_recipients = []
        for pid in (panelist_ids or []):
            p_user = await AuthRepository.get_user_by_id_fresh(db, pid)
            if p_user and getattr(p_user, "email", None):
                if not scheduler_user or p_user.email != getattr(scheduler_user, "email", None):
                    panel_recipients.append(p_user)

        if interview.interviewer_id and interview.interviewer_id != user_id:
            p_user = await AuthRepository.get_user_by_id_fresh(db, interview.interviewer_id)
            if p_user and getattr(p_user, "email", None):
                if p_user.email not in [p.email for p in panel_recipients]:
                    panel_recipients.append(p_user)

        # Also inspect interview logs to discover all previously notified panel members
        try:
            import re
            from sqlalchemy import select
            from app.models.interview import InterviewLog
            logs_res = await db.execute(select(InterviewLog).filter(InterviewLog.interview_id == interview.id))
            logs = logs_res.scalars().all()
            if not logs:
                logs = getattr(interview, "logs", []) or []
            for log in logs:
                details = getattr(log, "details", "") or ""
                if "panelist" in details.lower() and "@" in details:
                    emails_found = re.findall(r"[\w\.-]+@[\w\.-]+", details)
                    for em in emails_found:
                        if scheduler_user and em == getattr(scheduler_user, "email", None):
                            continue
                        if application and em == getattr(application, "candidate_email", None):
                            continue
                        if em not in [p.email for p in panel_recipients]:
                            found_user = await AuthRepository.get_user_by_email(db, em)
                            if found_user:
                                panel_recipients.append(found_user)
                            else:
                                class PanelObj:
                                    def __init__(self, email_val):
                                        self.email = email_val
                                        self.fullname = "Panel Interviewer"
                                panel_recipients.append(PanelObj(em))
        except Exception:
            pass

        # Deduplicate cancellation emails per recipient email address
        notified_cancel_emails: set[str] = set()

        # (a) Candidate Notification (Email + SMS) — always to account login email when linked
        cand_notif_email = await _resolve_candidate_notification_email(db, application)
        if cand_notif_email:
            notified_cancel_emails.add(cand_notif_email.strip().lower())
            try:
                email_sent = await email_service.send_interview_cancellation_email(
                    to_email=cand_notif_email,
                    candidate_name=application.candidate_name or "Candidate",
                    job_title=job_name,
                    interview_title=interview.title,
                    start_time=interview.start_time,
                    interviewer_name=interviewer_name,
                    reason=reason or "Interview has been cancelled.",
                    end_time=interview.end_time,
                    location=iv_location,
                    interviewer_email=interviewer_email,
                    custom_subject=custom_email_subject,
                    custom_message=custom_email_message,
                    db=db,
                )
                if email_sent:
                    await InterviewRepository.add_interview_log(
                        db, interview.id, "EMAIL_CANCELED", f"Cancellation email sent to candidate {cand_notif_email}"
                    )
                    await InterviewRepository.commit_changes(db)
            except Exception as e:
                print(f"Warning: Could not send cancellation email to candidate: {e}")

        # (b) HR Notification (skip if already sent to this email)
        if scheduler_user and getattr(scheduler_user, "email", None) and scheduler_user.email.strip().lower() not in notified_cancel_emails:
            notified_cancel_emails.add(scheduler_user.email.strip().lower())
            try:
                email_sent = await email_service.send_interview_cancellation_email(
                    to_email=scheduler_user.email,
                    candidate_name=application.candidate_name or "Candidate",
                    job_title=job_name,
                    interview_title=f"[HR Update] {interview.title}",
                    start_time=interview.start_time,
                    interviewer_name=interviewer_name,
                    reason=reason or "Interview cancelled by HR."
                )
                if email_sent:
                    await InterviewRepository.add_interview_log(
                        db, interview.id, "EMAIL_CANCELED", f"Cancellation email sent to HR {scheduler_user.email}"
                    )
                    await InterviewRepository.commit_changes(db)
            except Exception as e:
                print(f"Warning: Could not send cancellation email to HR: {e}")

        # (c) Panelist Notification (skip duplicates already notified)
        for p_user in panel_recipients:
            p_email = getattr(p_user, "email", None)
            if not p_email or p_email.strip().lower() in notified_cancel_emails:
                continue
            notified_cancel_emails.add(p_email.strip().lower())
            try:
                email_sent = await email_service.send_interview_cancellation_email(
                    to_email=p_email,
                    candidate_name=application.candidate_name or "Candidate",
                    job_title=job_name,
                    interview_title=f"[Panel Update] {interview.title}",
                    start_time=interview.start_time,
                    interviewer_name=p_user.fullname or interviewer_name,
                    reason=reason or "Interview cancelled."
                )
                if email_sent:
                    await InterviewRepository.add_interview_log(
                        db, interview.id, "EMAIL_CANCELED", f"Cancellation email sent to panelist {p_email}"
                    )
                    await InterviewRepository.commit_changes(db)
            except Exception as e:
                print(f"Warning: Could not send cancellation email to panelist: {e}")

        candidate_phone = await _resolve_candidate_phone(db, application)
        message = await _build_interview_sms_message(
            db,
            "interview_canceled",
            custom_sms_message=custom_sms_message,
            candidate_name=application.candidate_name or "Candidate",
            job_title=job_name,
            interview_title=interview.title,
            start_time=interview.start_time,
            end_time=interview.end_time,
            interviewer_name=interviewer_name,
            interviewer_email=interviewer_email,
            location=iv_location,
            reason=reason or "",
            candidate_email=cand_notif_email,
        )
        await _dispatch_candidate_sms(
            db,
            interview.id,
            candidate_phone,
            message,
            "SMS_CANCELED",
            "Cancellation SMS notification queued",
        )

        # (d) Clear caches BEFORE WebSocket notification push so Candidate & HR dashboards update instantaneously
        await _invalidate_interview_caches(getattr(application, "id", None))

        # In-App Notifications
        try:
            from app.services.notification_service import create_notification
            time_str = interview.start_time.strftime('%b %d, %Y at %I:%M %p')

            if cand_notif_email:
                await create_notification(
                    db=db,
                    title="Interview Canceled ❌",
                    message=f"Your interview for {job_name} originally scheduled for {time_str} has been canceled.",
                    type="schedule",
                    target_role="CANDIDATE",
                    target_email=cand_notif_email,
                    sender_role="HR"
                )

            await create_notification(
                db=db,
                title="Interview Canceled",
                message=f"Interview with {application.candidate_name} for {job_name} has been canceled.",
                type="schedule",
                target_role="HR",
                sender_role="HR"
            )

            for p_user in panel_recipients:
                if getattr(p_user, "email", None):
                    await create_notification(
                        db=db,
                        title="Panel Interview Canceled ❌",
                        message=f"Panel interview with {application.candidate_name} for {job_name} on {time_str} has been canceled.",
                        type="schedule",
                        target_role="PANELIST",
                        target_email=p_user.email,
                        sender_role="HR"
                    )
        except Exception as e_notif:
            print(f"Warning: Could not create interview cancellation notification: {e_notif}")

    fresh_interview = await InterviewRepository.get_interview_by_id(db, interview.id)
    if fresh_interview:
        interview = fresh_interview
    return _populate_candidate_info(interview, app_override=application, interviewer_override=user)


async def update_interview_status(db: AsyncSession, interview_id: int, status: str, user_id: Optional[int] = None, user_role: Optional[str] = None):
    interview = await InterviewRepository.get_interview_by_id(db, interview_id)
    if not interview:
        raise ValueError("Interview not found")

    # Ownership Verification
    if user_id is not None:
        is_admin = user_role in ["ADMIN", "SUPERADMIN"] if user_role else False
        is_owner = not interview.interviewer_id or interview.interviewer_id == user_id
        if not is_owner and not is_admin:
            raise PermissionError("You do not have permission to change the status of this interview. Only the assigned HR interviewer or an administrator can make changes.")

    if status == "CANCELED":
        return await cancel_interview(db, interview_id, user_id=user_id or (interview.interviewer_id or 0), user_role=user_role)

    interview.status = status
    await InterviewRepository.add_interview_log(db, interview.id, "STATUS_CHANGE", f"Status changed to {status}")
    updated = await InterviewRepository.update_interview(db, interview)
    application = await InterviewRepository.get_job_application(db, interview.job_application_id) if interview.job_application_id else None
    if application and (status or "").upper() == "COMPLETED":
        try:
            from app.services.status_management_service import apply_application_status_change, normalize_status
            if normalize_status(application.status) == "Interview Scheduled":
                await apply_application_status_change(
                    db=db,
                    application=application,
                    new_status="Interviewed",
                    changed_by="HR",
                    change_type="auto",
                    reason=f"Interview marked as completed ({interview.title})",
                    send_email=False,
                    send_notification=False,
                )
        except Exception as comp_err:
            logger.warning(f"Could not advance application status on completed interview {interview.id}: {comp_err}")
    await _invalidate_interview_caches(getattr(application, "id", None))
    if application:
        try:
            from app.services.notification_service import create_notification
            cand_notif_email = await _resolve_candidate_notification_email(db, application)
            if cand_notif_email:
                label = (status or "").replace("_", " ").title()
                await create_notification(
                    db=db,
                    title=f"Interview {label}",
                    message=f"Your interview session ({interview.title}) has been updated to {label}.",
                    type="schedule",
                    target_role="CANDIDATE",
                    target_email=cand_notif_email,
                    sender_role="HR",
                )
        except Exception as st_err:
            logger.warning(f"Could not broadcast status notification for interview {interview.id}: {st_err}")
    return _populate_candidate_info(updated, app_override=application)


async def candidate_reschedule_interview(
    db: AsyncSession,
    interview_id: int,
    data: CandidateRescheduleSchema,
    candidate_email: Optional[str],
    candidate_user_id: Optional[int] = None,
):
    """
    Allow the candidate who owns the interview's application to reschedule a missed
    or active interview into an available slot on the interviewer's calendar.
    """
    interview = await InterviewRepository.get_interview_by_id(db, interview_id)
    if not interview:
        raise ValueError("Interview not found")

    application = await InterviewRepository.get_job_application(db, interview.job_application_id)
    if not application:
        raise PermissionError("You do not have permission to reschedule this interview.")

    app_uid = getattr(application, "user_id", None)
    cand_notif_email = await _resolve_candidate_notification_email(db, application)
    norm_req_email = (candidate_email or "").strip().lower()
    owns_by_uid = bool(candidate_user_id and app_uid and int(app_uid) == int(candidate_user_id))
    owns_by_email = bool(
        norm_req_email
        and (
            (application.candidate_email or "").strip().lower() == norm_req_email
            or (cand_notif_email or "").strip().lower() == norm_req_email
        )
    )
    if not (owns_by_uid or (app_uid is None and owns_by_email)):
        raise PermissionError("You do not have permission to reschedule this interview.")

    from app.services.status_management_service import is_resolved_status, is_withdrawn_status
    if is_withdrawn_status(application.status) or is_resolved_status(application.status):
        raise ValueError("Interviews for withdrawn or resolved applications cannot be rescheduled.")

    status_upper = (interview.status or "").upper()
    if status_upper in {"COMPLETED", "CANCELED", "CANCELLED"}:
        raise ValueError("Completed or canceled interviews cannot be rescheduled.")

    start = data.start_time.replace(tzinfo=None)
    end = data.end_time.replace(tzinfo=None)
    if start <= _now_manila_naive():
        raise ValueError("Cannot reschedule an interview to a past date or time.")

    await _validate_interview_time_slot(db, interview, start, end, interview.interviewer_id)

    # Also verify against interviewer's Google Calendar / available slots for that day
    if interview.interviewer_id:
        day_start = start.replace(hour=WORK_START_HOUR, minute=0, second=0, microsecond=0)
        day_end = start.replace(hour=WORK_END_HOUR, minute=0, second=0, microsecond=0)
        free_slots = await get_available_slots(db, day_start, day_end, user_ids=[interview.interviewer_id])
        if not any(
            s["start_time"] <= start and s["end_time"] >= end
            for s in (free_slots or [])
        ):
            raise ValueError("The selected time is not available on the interviewer's schedule.")

    old_time_str = interview.start_time.strftime("%b %d, %Y at %I:%M %p") if interview.start_time else "previous slot"
    interview.start_time = start
    interview.end_time = end
    interview.status = "SCHEDULED"
    interview.candidate_response = "CONFIRMED"

    reason_note = f" (Reason: {data.reason.strip()})" if data.reason and data.reason.strip() else ""
    await InterviewRepository.add_interview_log(
        db,
        interview.id,
        "CANDIDATE_RESCHEDULED",
        f"Candidate rescheduled from {old_time_str} to {start.strftime('%b %d, %Y at %I:%M %p')}{reason_note}",
    )
    interview = await InterviewRepository.update_interview(db, interview)

    from app.repositories.auth_repository import AuthRepository
    interviewer_user = (
        await AuthRepository.get_user_by_id_fresh(db, interview.interviewer_id)
        if interview.interviewer_id
        else None
    )
    interviewer_name = interviewer_user.fullname if interviewer_user and getattr(interviewer_user, "fullname", None) else "Mariwasa HR Panel"
    credentials_json = _get_valid_credentials(interviewer_user) if interviewer_user else None

    if credentials_json and interview.google_event_id:
        try:
            await asyncio.to_thread(
                update_real_google_event,
                credentials_json=credentials_json,
                calendar_id="primary",
                event_id=interview.google_event_id,
                summary=interview.title,
                start_dt=interview.start_time.isoformat(),
                end_dt=interview.end_time.isoformat(),
                description=f"{interview.description or ''}\n{details_for_interview(interview)}",
                location=interview.location or "",
                status="confirmed",
            )
        except Exception as cal_err:
            logger.warning(f"Could not sync candidate reschedule to Google Calendar: {cal_err}")

    job_name = getattr(application, "job_title", None) or "Job Position"
    time_str = interview.start_time.strftime("%b %d, %Y at %I:%M %p")
    await _invalidate_interview_caches(getattr(application, "id", None))
    try:
        from app.services.notification_service import create_notification
        await create_notification(
            db=db,
            title="Interview Rescheduled by Candidate",
            message=f"{application.candidate_name} rescheduled their interview for {job_name} to {time_str}{reason_note}.",
            type="schedule",
            target_role="HR",
            target_email=interviewer_user.email if interviewer_user else None,
            sender_role="CANDIDATE",
        )
    except Exception as notif_err:
        logger.warning(f"Could not create candidate reschedule notification: {notif_err}")

    interviewer_email = getattr(interviewer_user, "email", None) if interviewer_user else None
    iv_location = getattr(interview, "location", None)
    iv_meeting_link = getattr(interview, "meeting_link", None)

    if interviewer_user and getattr(interviewer_user, "email", None):
        try:
            await email_service.send_interview_rescheduled_email(
                to_email=interviewer_user.email,
                candidate_name=application.candidate_name or "Candidate",
                job_title=job_name,
                interview_title=f"[Candidate Rescheduled] {interview.title}",
                start_time=interview.start_time,
                end_time=interview.end_time,
                interviewer_name=interviewer_name,
                notes=f"Candidate rescheduled from {old_time_str}.{reason_note}",
                location=iv_location,
                meeting_link=iv_meeting_link,
                interviewer_email=interviewer_email,
            )
        except Exception as email_err:
            logger.warning(f"Could not send reschedule email to interviewer: {email_err}")

    if cand_notif_email:
        try:
            await email_service.send_interview_rescheduled_email(
                to_email=cand_notif_email,
                candidate_name=application.candidate_name or "Candidate",
                job_title=job_name,
                interview_title=interview.title,
                start_time=interview.start_time,
                end_time=interview.end_time,
                interviewer_name=interviewer_name,
                notes=f"Your interview reschedule from {old_time_str} is confirmed.{reason_note}",
                location=iv_location,
                meeting_link=iv_meeting_link,
                interviewer_email=interviewer_email,
                template_key="candidate_rescheduled",
                db=db,
            )
        except Exception as email_err:
            logger.warning(f"Could not send reschedule confirmation email to candidate: {email_err}")

    candidate_phone = await _resolve_candidate_phone(db, application)
    message = await _build_interview_sms_message(
        db,
        "candidate_rescheduled",
        candidate_name=application.candidate_name or "Candidate",
        job_title=job_name,
        interview_title=interview.title,
        start_time=interview.start_time,
        end_time=interview.end_time,
        interviewer_name=interviewer_name,
        interviewer_email=interviewer_email,
        location=iv_location,
        meeting_link=iv_meeting_link,
        notes=data.reason.strip() if data.reason and data.reason.strip() else "",
        candidate_email=cand_notif_email,
    )
    await _dispatch_candidate_sms(
        db,
        interview.id,
        candidate_phone,
        message,
        "SMS_RESCHEDULED",
        "Candidate reschedule confirmation SMS queued",
    )

    fresh_interview = await InterviewRepository.get_interview_by_id(db, interview.id)
    if fresh_interview:
        interview = fresh_interview
    _populate_candidate_info(interview, app_override=application, interviewer_override=interviewer_user)
    return interview


async def get_interviews_for_application(db: AsyncSession, application_id: int):
    interviews = await InterviewRepository.get_interviews_for_application(db, application_id)
    return [_populate_candidate_info(iv) for iv in interviews]


async def get_interviews_for_candidate(db: AsyncSession, email: str, user_id: Optional[int] = None):
    if user_id:
        interviews = await InterviewRepository.get_interviews_for_candidate_by_user_id(
            db, user_id, fallback_email=email
        )
    else:
        interviews = await InterviewRepository.get_interviews_for_candidate(db, email)
    return [_populate_candidate_info(iv) for iv in interviews]

import sys
interview_service = sys.modules[__name__]


