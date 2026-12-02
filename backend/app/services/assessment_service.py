"""
Phase 6 Service: Assessment via Google Forms
- Validates Google Forms responder links (`https://docs.google.com/forms/...` or `https://forms.gle/...`)
- Connects to Google Forms API v1 via service account (with friendly permission & API error diagnostics)
- Assigns assessment to an application with a unique `application_code`, prefill/embed URLs, and deadline
- Applicant flow: `Assigned -> In progress -> Submitted -> Scored` ("I have submitted" triggers immediate sync;
  applicants NEVER see answers, points, or numeric scores — only "Assessment completed")
- Response sync: matches by `application_code` (and respondent email if collected), accepts ONLY the FIRST valid
  response per application, logs duplicates and unmatched responses in `AssessmentReviewItem` for HR review,
  and converts quiz points to a 0–100 `assessment_score`
- Open-ended questions: HR grades/confirms points (with optional Gemini suggestion + rationale)
- Fallbacks: HR manual score entry (0–100 or earned/max) and Google Forms CSV export upload
- Deadlines: 24h applicant reminder + HR notification on expiry (NO auto-rejection)
"""

from __future__ import annotations

import asyncio
import csv
import io
import json
import logging
import os
import re
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.assessment import AssessmentAssignment, AssessmentReviewItem
from app.models.job_application import JobApplication
from app.models.job_description import JobDescription
from app.models.user import User
from app.schemas.assessment_schema import (
    extract_form_id_from_url_or_raw,
    extract_prefill_entry_from_url,
    validate_google_form_responder_url,
)
from app.services import audit_service, consent_service, gemini_service
from app.services.notification_service import create_notification

logger = logging.getLogger(__name__)

GOOGLE_FORMS_SCOPES = [
    "https://www.googleapis.com/auth/forms.body.readonly",
    "https://www.googleapis.com/auth/forms.responses.readonly",
]

SETUP_INSTRUCTIONS = [
    "In Google Forms, open Settings and turn on 'Make this a quiz' with answer keys and point values.",
    "Turn on 'Collect email addresses' / require sign-in if possible.",
    "Add a Required Short-Answer question titled 'Application code' (0 points in quiz key).",
    "Click Share / Add collaborators and grant Editor access to the system service account email shown above.",
    "Copy the Responder link (Send -> Link: docs.google.com/forms/.../viewform or forms.gle/...) and paste it below.",
]


def _to_naive_utc(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    if dt.tzinfo is not None:
        return dt.astimezone(timezone.utc).replace(tzinfo=None)
    return dt


def _parse_iso_dt(raw: Optional[str]) -> Optional[datetime]:
    if not raw:
        return None
    s = str(raw).strip()
    if not s:
        return None
    try:
        if s.endswith("Z"):
            s = s[:-1] + "+00:00"
        return _to_naive_utc(datetime.fromisoformat(s))
    except Exception:
        for fmt in ("%Y/%m/%d %I:%M:%S %p %Z", "%Y/%m/%d %H:%M:%S", "%m/%d/%Y %H:%M:%S", "%Y-%m-%d %H:%M:%S"):
            try:
                return datetime.strptime(s, fmt)
            except Exception:
                continue
    return None


def get_google_forms_service_account_info() -> Dict[str, Any]:
    """
    Resolve Google service account configuration from environment without exposing secrets.
    Checks:
      1. `GOOGLE_FORMS_SERVICE_ACCOUNT_JSON` (inline JSON)
      2. `GOOGLE_SERVICE_ACCOUNT_FILE` or `GOOGLE_APPLICATION_CREDENTIALS` (file path)
      3. `GOOGLE_SERVICE_ACCOUNT_EMAIL` (display email fallback)
    """
    inline_json = (os.getenv("GOOGLE_FORMS_SERVICE_ACCOUNT_JSON") or "").strip()
    file_path = (
        os.getenv("GOOGLE_SERVICE_ACCOUNT_FILE")
        or os.getenv("GOOGLE_APPLICATION_CREDENTIALS")
        or ""
    ).strip()
    configured_email = (os.getenv("GOOGLE_SERVICE_ACCOUNT_EMAIL") or "").strip()

    info_dict: Optional[Dict[str, Any]] = None
    if inline_json:
        try:
            parsed = json.loads(inline_json)
            if isinstance(parsed, dict) and parsed.get("client_email") and parsed.get("private_key"):
                info_dict = parsed
        except Exception as exc:
            logger.warning("Invalid GOOGLE_FORMS_SERVICE_ACCOUNT_JSON: %s", type(exc).__name__)

    if info_dict is None and file_path and os.path.isfile(file_path):
        try:
            with open(file_path, "r", encoding="utf-8") as fh:
                parsed = json.load(fh)
            if isinstance(parsed, dict) and parsed.get("client_email") and parsed.get("private_key"):
                info_dict = parsed
        except Exception as exc:
            logger.warning("Failed reading service account file: %s", type(exc).__name__)

    email = (
        (info_dict.get("client_email") if info_dict else None)
        or configured_email
        or "service-account-not-configured@setup-in-env.local"
    )
    return {
        "service_account_email": str(email),
        "api_configured": info_dict is not None,
        "_credentials_dict": info_dict,
    }


def get_assessment_setup_config() -> Dict[str, Any]:
    sa = get_google_forms_service_account_info()
    sa_ok = bool(sa["api_configured"])
    return {
        "service_account_email": sa["service_account_email"],
        "api_configured": sa_ok,
        "service_account_configured": sa_ok,
        "oauth_connected": False,
        "oauth_connected_email": None,
        "oauth_needs_reconnect": False,
        "auth_mode": "service_account" if sa_ok else "none",
        "setup_instructions": list(SETUP_INSTRUCTIONS),
    }


async def get_assessment_setup_config_for_user(
    db: Optional[AsyncSession] = None,
    current_user: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """
    Return Google Forms API configuration status combining Service Account (env)
    AND connected HR Google OAuth credentials (with Forms read-only scopes).
    """
    from app.utils.google_auth import has_google_forms_scopes

    sa = get_google_forms_service_account_info()
    sa_ok = bool(sa["api_configured"])

    oauth_connected = False
    oauth_email: Optional[str] = None
    oauth_needs_reconnect = False

    if db is not None:
        uid = current_user.get("id") if isinstance(current_user, dict) else None
        if uid:
            u_obj = (await db.execute(select(User).where(User.id == int(uid)))).scalar_one_or_none()
            if u_obj and getattr(u_obj, "google_credentials", None):
                if has_google_forms_scopes(u_obj.google_credentials):
                    oauth_connected = True
                    oauth_email = u_obj.email
                else:
                    oauth_needs_reconnect = True

        if not oauth_connected:
            hr_users = (
                await db.execute(
                    select(User).where(
                        User.role == "HR",
                        User.google_credentials.isnot(None),
                    )
                )
            ).scalars().all()
            for hu in hr_users:
                if has_google_forms_scopes(hu.google_credentials):
                    oauth_connected = True
                    oauth_email = hu.email
                    break

    if sa_ok and oauth_connected:
        auth_mode = "both"
    elif sa_ok:
        auth_mode = "service_account"
    elif oauth_connected:
        auth_mode = "oauth"
    else:
        auth_mode = "none"

    instructions = list(SETUP_INSTRUCTIONS)
    if oauth_connected and not sa_ok:
        instructions = [
            "In Google Forms, open Settings and turn on 'Make this a quiz' with answer keys and point values.",
            "Turn on 'Collect email addresses' / require sign-in if possible.",
            "Add a Required Short-Answer question titled 'Application code' (0 points in quiz key).",
            f"Make sure the Google Form is owned by or shared (Editor access) with your connected Google account ({oauth_email}).",
            "Copy the Responder link (Send -> Link: docs.google.com/forms/.../viewform or forms.gle/...) and paste it below.",
        ]

    return {
        "service_account_email": sa["service_account_email"],
        "api_configured": bool(sa_ok or oauth_connected),
        "service_account_configured": sa_ok,
        "oauth_connected": oauth_connected,
        "oauth_connected_email": oauth_email,
        "oauth_needs_reconnect": oauth_needs_reconnect,
        "auth_mode": auth_mode,
        "setup_instructions": instructions,
    }


async def _find_hr_oauth_forms_users(
    db: Optional[AsyncSession],
    preferred_user_id: Optional[int] = None,
    preferred_email: Optional[str] = None,
) -> List[User]:
    """Return HR users who have Google OAuth credentials with Forms read-only scopes, preferred user first."""
    if db is None:
        return []
    from app.utils.google_auth import has_google_forms_scopes

    rows = (
        await db.execute(
            select(User).where(
                User.role == "HR",
                User.google_credentials.isnot(None),
            )
        )
    ).scalars().all()

    eligible = [u for u in rows if has_google_forms_scopes(u.google_credentials)]
    pref_em = (preferred_email or "").strip().lower()

    def _priority(u: User) -> Tuple[int, int]:
        if preferred_user_id is not None and int(u.id) == int(preferred_user_id):
            return (0, u.id)
        if pref_em and (u.email or "").strip().lower() == pref_em:
            return (1, u.id)
        return (2, u.id)

    eligible.sort(key=_priority)
    return eligible


async def _user_has_calendar_only_oauth(
    db: Optional[AsyncSession],
    user_id: Optional[int],
) -> bool:
    if db is None or not user_id:
        return False
    from app.utils.google_auth import has_google_forms_scopes

    u_obj = (await db.execute(select(User).where(User.id == int(user_id)))).scalar_one_or_none()
    return bool(u_obj and u_obj.google_credentials and not has_google_forms_scopes(u_obj.google_credentials))


def _build_forms_api_client():
    """Build synchronous `googleapiclient` Google Forms v1 service from service-account credentials."""
    sa = get_google_forms_service_account_info()
    creds_dict = sa.get("_credentials_dict")
    if not creds_dict:
        return None
    from google.oauth2 import service_account
    from googleapiclient.discovery import build

    creds = service_account.Credentials.from_service_account_info(
        creds_dict, scopes=GOOGLE_FORMS_SCOPES
    )
    return build("forms", "v1", credentials=creds, cache_discovery=False)


def _fetch_google_form_metadata_sync(form_id: str) -> Dict[str, Any]:
    """Fetch form structure (`forms.get`) synchronously (called via `asyncio.to_thread`)."""
    service = _build_forms_api_client()
    if service is None:
        raise RuntimeError("GOOGLE_FORMS_API_NOT_CONFIGURED")
    return service.forms().get(formId=form_id).execute()


def _fetch_google_form_metadata_with_oauth_sync(credentials_json: str, form_id: str) -> Tuple[Dict[str, Any], Optional[str]]:
    """Fetch form structure using an HR user's OAuth credentials."""
    from app.utils.google_auth import get_forms_service_from_oauth

    service, updated_creds = get_forms_service_from_oauth(credentials_json)
    if service is None:
        raise RuntimeError("GOOGLE_FORMS_OAUTH_NOT_CONFIGURED")
    meta = service.forms().get(formId=form_id).execute()
    return meta, updated_creds


def _fetch_google_form_definition_and_responses_sync(form_id: str) -> Tuple[Dict[str, Any], List[Dict[str, Any]]]:
    """Fetch form structure and all responses (`forms.get` + `forms.responses.list`) synchronously."""
    service = _build_forms_api_client()
    if service is None:
        raise RuntimeError("GOOGLE_FORMS_API_NOT_CONFIGURED")
    form_meta = service.forms().get(formId=form_id).execute()
    responses_all: List[Dict[str, Any]] = []
    page_token: Optional[str] = None
    while True:
        req = service.forms().responses().list(formId=form_id, pageToken=page_token)
        batch = req.execute() or {}
        responses_all.extend(batch.get("responses") or [])
        page_token = batch.get("nextPageToken")
        if not page_token:
            break
    return form_meta, responses_all


def _fetch_google_form_definition_and_responses_with_oauth_sync(
    credentials_json: str, form_id: str
) -> Tuple[Dict[str, Any], List[Dict[str, Any]], Optional[str]]:
    """Fetch form structure and all responses using an HR user's OAuth credentials."""
    from app.utils.google_auth import get_forms_service_from_oauth

    service, updated_creds = get_forms_service_from_oauth(credentials_json)
    if service is None:
        raise RuntimeError("GOOGLE_FORMS_OAUTH_NOT_CONFIGURED")
    form_meta = service.forms().get(formId=form_id).execute()
    responses_all: List[Dict[str, Any]] = []
    page_token: Optional[str] = None
    while True:
        req = service.forms().responses().list(formId=form_id, pageToken=page_token)
        batch = req.execute() or {}
        responses_all.extend(batch.get("responses") or [])
        page_token = batch.get("nextPageToken")
        if not page_token:
            break
    return form_meta, responses_all, updated_creds


def _classify_google_api_error(
    exc: Exception,
    service_account_email: str,
    oauth_email: Optional[str] = None,
) -> Tuple[str, str]:
    msg_str = str(exc)
    msg_lower = msg_str.lower()
    if "GOOGLE_FORMS_API_NOT_CONFIGURED" in msg_str or "GOOGLE_FORMS_OAUTH_NOT_CONFIGURED" in msg_str:
        return (
            "api_not_configured",
            (
                "Google Forms API is not connected yet. Connect an HR Google account (or configure a service account in .env) "
                "to enable automatic response syncing — you can also upload the Google Forms CSV export or enter scores manually."
            ),
        )
    if "GOOGLE_OAUTH_EXPIRED" in msg_str or "invalid_grant" in msg_lower or "refresherror" in msg_lower:
        return (
            "oauth_expired",
            (
                "Your Google OAuth connection has expired or been revoked. "
                "Click 'Reconnect Google' to re-authorize Google Forms access."
            ),
        )
    if (
        "accessnotconfigured" in msg_lower
        or "service_disabled" in msg_lower
        or "has not been used in project" in msg_lower
        or "forms.googleapis.com" in msg_lower and "disabled" in msg_lower
    ):
        return (
            "api_disabled",
            (
                "The Google Forms API is not enabled in your Google Cloud project yet. "
                "Enable 'Google Forms API' in Google Cloud Console (APIs & Services -> Library -> Google Forms API) and retry."
            ),
        )
    status_code = getattr(getattr(exc, "resp", None), "status", None)
    if status_code == 401 or "401" in msg_str:
        return (
            "oauth_expired",
            (
                "Google authentication expired. Please click 'Reconnect Google' to refresh Google Forms permissions."
            ),
        )
    actor_hint = oauth_email or service_account_email
    if status_code == 403 or "403" in msg_str or "permission" in msg_lower:
        return (
            "permission_denied",
            (
                f"Google Forms denied access. Please share the Google Form (Editor permission) "
                f"with {actor_hint} and try again."
            ),
        )
    if status_code == 404 or "404" in msg_str:
        return (
            "not_found",
            (
                "Google Form not found via API. Check the Form ID (from the /forms/d/<FORM_ID>/edit URL, NOT /d/e/...) "
                f"and ensure {actor_hint} has Editor access."
            ),
        )
    return (
        "api_error",
        "Could not reach Google Forms API right now. Please try again shortly, or use CSV upload / manual score entry.",
    )


def _is_application_code_title(title: Optional[str]) -> bool:
    t = re.sub(r"\s+", " ", str(title or "").strip().lower())
    return "application code" in t or t in {"application id", "applicant code", "app code"}


def _parse_form_questions_map(form_meta: Dict[str, Any]) -> Tuple[bool, bool, Dict[str, Dict[str, Any]]]:
    """
    Inspect Google Form `items` to extract:
    - `is_quiz`: bool
    - `has_app_code_question`: bool
    - `questions_by_id`: {questionId: {title, max_points, has_correct_answers, is_open_ended, is_app_code}}
    """
    is_quiz = bool(((form_meta.get("settings") or {}).get("quizSettings") or {}).get("isQuiz"))
    has_app_code = False
    questions_by_id: Dict[str, Dict[str, Any]] = {}

    for item in (form_meta.get("items") or []):
        if not isinstance(item, dict):
            continue
        item_title = str(item.get("title") or "").strip()
        q_items: List[Tuple[str, Dict[str, Any]]] = []
        if isinstance(item.get("questionItem"), dict):
            q_obj = item["questionItem"].get("question")
            if isinstance(q_obj, dict):
                q_items.append((item_title, q_obj))
        elif isinstance(item.get("questionGroupItem"), dict):
            for sub_q in (item["questionGroupItem"].get("questions") or []):
                if isinstance(sub_q, dict):
                    sub_title = str((sub_q.get("rowQuestion") or {}).get("title") or item_title).strip()
                    q_items.append((sub_title, sub_q))

        for title_str, q_obj in q_items:
            qid = str(q_obj.get("questionId") or "").strip()
            if not qid:
                continue
            is_code_q = _is_application_code_title(title_str)
            if is_code_q:
                has_app_code = True
            grading = q_obj.get("grading") if isinstance(q_obj.get("grading"), dict) else {}
            point_val = float(grading.get("pointValue") or 0.0)
            correct_answers = (grading.get("correctAnswers") or {}).get("answers") or []
            has_correct = bool(correct_answers)
            is_text_q = isinstance(q_obj.get("textQuestion"), dict)
            is_paragraph = bool((q_obj.get("textQuestion") or {}).get("paragraph")) if is_text_q else False
            is_open_ended = (not is_code_q) and is_text_q and (is_paragraph or not has_correct) and point_val > 0

            questions_by_id[qid] = {
                "question_id": qid,
                "title": title_str or f"Question {qid}",
                "max_points": 0.0 if is_code_q else point_val,
                "has_correct_answers": has_correct,
                "is_open_ended": is_open_ended,
                "is_app_code": is_code_q,
            }

    return is_quiz, has_app_code, questions_by_id


async def test_google_form_connection(
    *,
    form_url: str,
    form_id: Optional[str] = None,
    db: Optional[AsyncSession] = None,
    current_user: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Validate responder link and test live Google Forms API access (Service Account or HR Google OAuth)."""
    sa = get_google_forms_service_account_info()
    sa_email = sa["service_account_email"]
    sa_ok = bool(sa["api_configured"])

    try:
        normalized_url = validate_google_form_responder_url(form_url)
    except ValueError as val_err:
        return {
            "ok": False,
            "link_valid": False,
            "normalized_url": None,
            "extracted_form_id": None,
            "detected_prefill_entry": None,
            "api_reachable": False,
            "service_account_email": sa_email,
            "error_category": "invalid_url",
            "message": str(val_err),
        }

    if not normalized_url:
        return {
            "ok": False,
            "link_valid": False,
            "normalized_url": None,
            "extracted_form_id": None,
            "detected_prefill_entry": None,
            "api_reachable": False,
            "service_account_email": sa_email,
            "error_category": "invalid_url",
            "message": "Please enter a Google Form responder link.",
        }

    prefill_entry = extract_prefill_entry_from_url(normalized_url)
    resolved_form_id = extract_form_id_from_url_or_raw(form_id) or extract_form_id_from_url_or_raw(normalized_url)

    uid = current_user.get("id") if isinstance(current_user, dict) else None
    uemail = (current_user.get("sub") or current_user.get("email")) if isinstance(current_user, dict) else None
    oauth_users = await _find_hr_oauth_forms_users(db, preferred_user_id=uid, preferred_email=uemail)

    if not sa_ok and not oauth_users:
        needs_reconnect = await _user_has_calendar_only_oauth(db, uid)
        if needs_reconnect:
            return {
                "ok": True,
                "link_valid": True,
                "normalized_url": normalized_url,
                "extracted_form_id": resolved_form_id,
                "detected_prefill_entry": prefill_entry,
                "api_reachable": False,
                "service_account_email": sa_email,
                "error_category": "forms_scope_missing",
                "message": (
                    "Responder link is valid. Click 'Reconnect Google for Forms' above to grant read-only Google Forms permission "
                    "to your connected Google account so scores sync automatically."
                ),
            }
        return {
            "ok": True,
            "link_valid": True,
            "normalized_url": normalized_url,
            "extracted_form_id": resolved_form_id,
            "detected_prefill_entry": prefill_entry,
            "api_reachable": False,
            "service_account_email": sa_email,
            "error_category": "api_not_configured",
            "message": (
                "Responder link is valid. Connect your HR Google account (or configure a Google service account in .env) "
                "to enable automatic Forms API syncing — CSV upload and manual score entry also work."
            ),
        }

    if not resolved_form_id:
        return {
            "ok": True,
            "link_valid": True,
            "normalized_url": normalized_url,
            "extracted_form_id": None,
            "detected_prefill_entry": prefill_entry,
            "api_reachable": False,
            "service_account_email": sa_email,
            "error_category": "missing_form_id",
            "message": (
                "Responder link is valid. Provide the Google Form ID (from /forms/d/<FORM_ID>/edit) "
                "to enable automatic API response syncing, or use CSV upload / manual score entry."
            ),
        }

    meta: Optional[Dict[str, Any]] = None
    last_exc: Optional[Exception] = None
    used_oauth_email: Optional[str] = None
    auth_used: Optional[str] = None

    # 1. Try Service Account first if configured
    if sa_ok:
        try:
            meta = await asyncio.to_thread(_fetch_google_form_metadata_sync, resolved_form_id)
            auth_used = "service_account"
        except Exception as exc:
            last_exc = exc

    # 2. Try HR Google OAuth credentials (primary if no SA, or fallback if SA got 403/404)
    if meta is None and oauth_users:
        for hu in oauth_users:
            try:
                meta, refreshed_json = await asyncio.to_thread(
                    _fetch_google_form_metadata_with_oauth_sync, hu.google_credentials, resolved_form_id
                )
                used_oauth_email = hu.email
                auth_used = "oauth"
                if refreshed_json and refreshed_json != hu.google_credentials and db is not None:
                    hu.google_credentials = refreshed_json
                    await db.commit()
                break
            except Exception as exc:
                last_exc = exc
                used_oauth_email = hu.email

    if meta is not None:
        is_quiz, has_code_q, _ = _parse_form_questions_map(meta)
        form_title = str((meta.get("info") or {}).get("title") or "Untitled Form")
        warnings: List[str] = []
        if not is_quiz:
            warnings.append("Quiz mode is currently OFF in Google Forms Settings.")
        if not has_code_q:
            warnings.append("No 'Application code' short-answer question was detected.")
        suffix = f" Note: {' '.join(warnings)}" if warnings else " Quiz mode and 'Application code' field verified."
        via_label = f" via {used_oauth_email}" if auth_used == "oauth" and used_oauth_email else ""
        return {
            "ok": True,
            "link_valid": True,
            "normalized_url": normalized_url,
            "extracted_form_id": resolved_form_id,
            "detected_prefill_entry": prefill_entry,
            "api_reachable": True,
            "is_quiz": is_quiz,
            "has_application_code_question": has_code_q,
            "form_title": form_title,
            "service_account_email": sa_email,
            "auth_mode_used": auth_used,
            "error_category": None,
            "message": f"Connected to '{form_title}'{via_label}.{suffix}",
        }

    err_cat, err_msg = _classify_google_api_error(
        last_exc or RuntimeError("GOOGLE_FORMS_API_NOT_CONFIGURED"),
        sa_email,
        oauth_email=used_oauth_email,
    )
    return {
        "ok": False,
        "link_valid": True,
        "normalized_url": normalized_url,
        "extracted_form_id": resolved_form_id,
        "detected_prefill_entry": prefill_entry,
        "api_reachable": False,
        "service_account_email": sa_email,
        "error_category": err_cat,
        "message": err_msg,
    }


def build_applicant_form_urls(
    form_url: str,
    prefill_entry: Optional[str],
    application_code: str,
    candidate_email: Optional[str] = None,
) -> Tuple[str, str]:
    """
    Build (`embed_url`, `open_in_new_tab_url`) for the applicant's Take Assessment screen,
    prefilling `application_code` when `prefill_entry` (e.g. `entry.123456`) is known
    and binding `authuser` to the candidate's registered Google account email so Google
    automatically selects the right account instead of asking to switch accounts.
    """
    parsed = urlparse(form_url)
    base_params = [
        (k, v)
        for (k, v) in parse_qsl(parsed.query or "", keep_blank_values=True)
        if not k.startswith("entry.") and k.lower() not in ("authuser", "emailaddress")
    ]

    clean_entry = (prefill_entry or "").strip()
    if not clean_entry:
        clean_entry = extract_prefill_entry_from_url(form_url) or ""

    tab_params = list(base_params)
    is_google_docs = (parsed.netloc or "").lower() == "docs.google.com"
    clean_email = (candidate_email or "").strip().lower()
    if is_google_docs and clean_email:
        tab_params.append(("authuser", clean_email))
        tab_params.append(("emailAddress", clean_email))

    if clean_entry:
        if ("usp", "pp_url") not in tab_params:
            tab_params.append(("usp", "pp_url"))
        tab_params.append((clean_entry, application_code))

    open_tab_url = urlunparse(parsed._replace(query=urlencode(tab_params)))

    embed_params = list(tab_params)
    if is_google_docs and ("embedded", "true") not in embed_params:
        embed_params.append(("embedded", "true"))
    embed_url = urlunparse(parsed._replace(query=urlencode(embed_params)))
    return embed_url, open_tab_url


def _generate_unique_application_code(application_id: int) -> str:
    token = secrets.token_hex(2).upper()
    return f"MRC-{application_id:05d}-{token}"


async def _auto_advance_application_stage(
    db: AsyncSession,
    *,
    application_id: int,
    target_stage: str,
    allowed_from: tuple[str, ...],
    actor_email: str = "SYSTEM",
    reason: str,
    send_notification: bool = False,
) -> None:
    """Safely auto-advance an application along post-interview pipeline stages without overwriting later stages."""
    from app.services.status_management_service import normalize_status, apply_application_status_change

    app_res = await db.execute(select(JobApplication).where(JobApplication.id == application_id))
    app_obj = app_res.scalar_one_or_none()
    if not app_obj:
        return
    if normalize_status(app_obj.status) in allowed_from:
        await apply_application_status_change(
            db=db,
            application=app_obj,
            new_status=target_stage,
            changed_by=actor_email,
            change_type="auto",
            reason=reason,
            send_email=False,
            send_notification=send_notification,
        )


async def _auto_advance_completed_assignments(
    db: AsyncSession,
    assignments: List[AssessmentAssignment],
    *,
    actor_email: str = "SYSTEM",
    reason: str = "auto: Google Form assessment response submitted",
) -> None:
    """Move any Submitted/Scored assessment assignments from Assessment/Passed initial into Final Interview."""
    try:
        completed_app_ids = {
            int(a.application_id)
            for a in assignments
            if a.application_id and (a.status or "") in ("Submitted", "Scored")
        }
        for aid in completed_app_ids:
            await _auto_advance_application_stage(
                db,
                application_id=aid,
                target_stage="Final Interview",
                allowed_from=("Passed initial interview", "Assessment"),
                actor_email=actor_email,
                reason=reason,
                send_notification=True,
            )
    except Exception as adv_err:
        logger.warning(f"Auto-advance to Final Interview failed: {adv_err}")


async def assign_assessment_to_application(
    db: AsyncSession,
    *,
    application_id: int,
    actor_email: str = "HR",
    actor_id: Optional[int] = None,
    deadline_days_override: Optional[int] = None,
    instructions_override: Optional[str] = None,
) -> AssessmentAssignment:
    """
    Assign the job's Google Form assessment to `application_id` (idempotent if already assigned).
    Generates a unique `application_code` and notifies the applicant.
    """
    app_res = await db.execute(select(JobApplication).where(JobApplication.id == application_id))
    application = app_res.scalar_one_or_none()
    if not application:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Application not found.")

    existing_res = await db.execute(
        select(AssessmentAssignment).where(AssessmentAssignment.application_id == application_id)
    )
    existing = existing_res.scalar_one_or_none()
    if existing is not None:
        if (existing.status or "") in ("Submitted", "Scored"):
            await _auto_advance_application_stage(
                db,
                application_id=application.id,
                target_stage="Final Interview",
                allowed_from=("Passed initial interview", "Assessment"),
                actor_email=actor_email or "SYSTEM",
                reason="auto: assessment already completed",
            )
        else:
            await _auto_advance_application_stage(
                db,
                application_id=application.id,
                target_stage="Assessment",
                allowed_from=("Passed initial interview",),
                actor_email=actor_email or "SYSTEM",
                reason="auto: assessment assigned after passing initial interview",
            )
        return existing

    job_res = await db.execute(select(JobDescription).where(JobDescription.id == application.job_id))
    job = job_res.scalar_one_or_none()
    if not job or not getattr(job, "assessment_form_url", None):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This job does not have a Google Form assessment attached yet. Attach a Google Form link in Job Postings first.",
        )

    now = datetime.utcnow()
    days = (
        int(deadline_days_override)
        if deadline_days_override is not None
        else int(getattr(job, "assessment_deadline_days", None) or 3)
    )
    deadline_at = now + timedelta(days=max(1, days))
    instructions = (
        instructions_override
        if instructions_override is not None
        else (getattr(job, "assessment_instructions", None) or "")
    )
    form_url = str(job.assessment_form_url).strip()
    form_id = (
        extract_form_id_from_url_or_raw(getattr(job, "assessment_form_id", None))
        or extract_form_id_from_url_or_raw(form_url)
    )
    prefill_entry = (
        (getattr(job, "assessment_prefill_entry", None) or "").strip()
        or extract_prefill_entry_from_url(form_url)
    )

    code = _generate_unique_application_code(application.id)
    for _ in range(5):
        dup = (
            await db.execute(select(AssessmentAssignment.id).where(AssessmentAssignment.application_code == code))
        ).scalar_one_or_none()
        if dup is None:
            break
        code = _generate_unique_application_code(application.id)

    assignment = AssessmentAssignment(
        application_id=application.id,
        job_id=job.id,
        user_id=getattr(application, "user_id", None),
        application_code=code,
        form_url=form_url,
        form_id=form_id,
        prefill_entry=prefill_entry,
        instructions=instructions,
        deadline_at=deadline_at,
        status="Assigned",
        assigned_at=now,
        assigned_by=actor_email,
    )
    db.add(assignment)
    await db.commit()
    await db.refresh(assignment)

    # Notify applicant using their login email when linked
    target_email = application.candidate_email
    if getattr(application, "user_id", None):
        u_res = await db.execute(select(User.email).where(User.id == application.user_id))
        acc_email = u_res.scalar_one_or_none()
        if acc_email:
            target_email = acc_email.strip()

    if target_email:
        await create_notification(
            db=db,
            title="Assessment Assigned",
            message=(
                f"An online assessment is ready for your application to '{job.job_title}'. "
                f"Please complete it before {deadline_at.strftime('%Y-%m-%d %H:%M')} UTC from My Applications."
            ),
            type="assessment_assigned",
            target_role="CANDIDATE",
            target_email=target_email,
            sender_role="HR",
        )

    await audit_service.record_activity(
        db=db,
        user_id=actor_id,
        action="ASSIGN_ASSESSMENT",
        target=f"Application #{application.id} ({job.job_title})",
        details=f"{actor_email} assigned Google Form assessment (code={code}, deadline={deadline_at.isoformat()}).",
    )
    await _auto_advance_application_stage(
        db,
        application_id=application.id,
        target_stage="Assessment",
        allowed_from=("Passed initial interview",),
        actor_email=actor_email or "SYSTEM",
        reason="auto: moved to Assessment upon Google Form assignment",
    )
    return assignment


def serialize_assessment_for_applicant(
    assignment: AssessmentAssignment,
    job: Optional[JobDescription] = None,
    candidate_email: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Serialize an `AssessmentAssignment` for the applicant:
    NEVER includes `assessment_score`, points, `raw_answers`, or HR notes.
    Once `Submitted` or `Scored`, sets `completed=True` and `completed_label="Assessment completed"`.
    """
    resolved_email = (
        (candidate_email or "").strip().lower()
        or (getattr(assignment, "respondent_email", None) or "").strip().lower()
        or None
    )
    embed_url, open_tab_url = build_applicant_form_urls(
        assignment.form_url,
        assignment.prefill_entry,
        assignment.application_code,
        candidate_email=resolved_email,
    )
    st = assignment.status or "Assigned"
    is_done = st in ("Submitted", "Scored")
    eff_deadline = _to_naive_utc(assignment.deadline_at)
    past_deadline = bool(eff_deadline and datetime.utcnow() >= eff_deadline and not is_done)

    return {
        "assignment_id": assignment.id,
        "application_id": assignment.application_id,
        "job_id": assignment.job_id,
        "job_code": str(getattr(job, "job_id", "") or ""),
        "job_title": str(getattr(job, "job_title", "") or ""),
        "application_code": assignment.application_code,
        "status": st,
        "completed": is_done,
        "completed_label": "Assessment completed" if is_done else None,
        "instructions": assignment.instructions or "",
        "deadline_at": assignment.deadline_at,
        "is_past_deadline": past_deadline,
        "assigned_at": assignment.assigned_at,
        "started_at": assignment.started_at,
        "submitted_at": assignment.applicant_submitted_at or assignment.synced_at,
        "candidate_email": resolved_email,
        "embed_url": embed_url,
        "open_in_new_tab_url": open_tab_url,
    }


def serialize_assessment_for_hr(assignment: AssessmentAssignment) -> Dict[str, Any]:
    eff_deadline = _to_naive_utc(assignment.deadline_at)
    st = assignment.status or "Assigned"
    past_deadline = bool(
        eff_deadline and datetime.utcnow() >= eff_deadline and st in ("Assigned", "In progress")
    )
    return {
        "id": assignment.id,
        "application_id": assignment.application_id,
        "job_id": assignment.job_id,
        "application_code": assignment.application_code,
        "form_url": assignment.form_url,
        "form_id": assignment.form_id,
        "instructions": assignment.instructions,
        "deadline_at": assignment.deadline_at,
        "is_past_deadline": past_deadline,
        "status": st,
        "assigned_at": assignment.assigned_at,
        "started_at": assignment.started_at,
        "applicant_submitted_at": assignment.applicant_submitted_at,
        "synced_at": assignment.synced_at,
        "scored_at": assignment.scored_at,
        "matched_response_id": assignment.matched_response_id,
        "respondent_email": assignment.respondent_email,
        "raw_answers": list(assignment.raw_answers or []),
        "has_unscored_open_ended": bool(assignment.has_unscored_open_ended),
        "auto_earned_points": assignment.auto_earned_points,
        "auto_max_points": assignment.auto_max_points,
        "total_earned_points": assignment.total_earned_points,
        "total_max_points": assignment.total_max_points,
        "assessment_score": assignment.assessment_score,
        "scoring_source": assignment.scoring_source,
        "hr_notes": assignment.hr_notes,
        "scored_by": assignment.scored_by,
        "last_sync_error": assignment.last_sync_error,
        "is_anonymized": bool(assignment.is_anonymized),
    }


async def _verify_applicant_owns_assignment(
    db: AsyncSession,
    application_id: int,
    current_user: dict,
) -> Tuple[AssessmentAssignment, JobApplication, Optional[JobDescription]]:
    uid = current_user.get("id")
    uemail = (current_user.get("sub") or current_user.get("email") or "").strip().lower()

    app_res = await db.execute(select(JobApplication).where(JobApplication.id == application_id))
    application = app_res.scalar_one_or_none()
    if not application:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Application not found.")

    owns = False
    if uid and getattr(application, "user_id", None) and int(application.user_id) == int(uid):
        owns = True
    elif uemail and (application.candidate_email or "").strip().lower() == uemail:
        owns = True
    if not owns:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied.")

    asg_res = await db.execute(
        select(AssessmentAssignment).where(AssessmentAssignment.application_id == application_id)
    )
    assignment = asg_res.scalar_one_or_none()
    if not assignment:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No assessment has been assigned to this application yet.",
        )

    job_res = await db.execute(select(JobDescription).where(JobDescription.id == assignment.job_id))
    job = job_res.scalar_one_or_none()
    return assignment, application, job


async def mark_assessment_started(
    db: AsyncSession,
    *,
    application_id: int,
    current_user: dict,
) -> Dict[str, Any]:
    assignment, _, job = await _verify_applicant_owns_assignment(db, application_id, current_user)
    if assignment.status == "Assigned":
        assignment.status = "In progress"
        assignment.started_at = assignment.started_at or datetime.utcnow()
        await db.commit()
        await db.refresh(assignment)
    return serialize_assessment_for_applicant(assignment, job)


async def applicant_confirm_submitted(
    db: AsyncSession,
    *,
    application_id: int,
    current_user: dict,
) -> Dict[str, Any]:
    """
    Triggered when applicant clicks 'I have submitted':
    1. Records `applicant_submitted_at` and advances status at least to 'Submitted'.
    2. Immediately attempts a live Google Forms API sync for this job so if the quiz
       response is already in Google Forms, it matches & scores right away.
    3. Returns applicant-safe status ('Assessment completed', zero scores/answers).
    """
    assignment, _, job = await _verify_applicant_owns_assignment(db, application_id, current_user)
    now = datetime.utcnow()
    assignment.applicant_submitted_at = assignment.applicant_submitted_at or now
    if assignment.status in ("Assigned", "In progress"):
        assignment.status = "Submitted"
    await db.commit()

    # Attempt immediate sync (never blocks or exposes errors to the applicant)
    if job is not None:
        try:
            await sync_job_google_form_responses(db, job.id, raise_on_api_error=False)
        except Exception as exc:
            logger.debug("Immediate assessment sync deferred to background poll: %s", exc)

    await db.refresh(assignment)
    return serialize_assessment_for_applicant(assignment, job)


async def _record_review_item_idempotent(
    db: AsyncSession,
    *,
    job_pk: int,
    application_id: Optional[int],
    response_id: str,
    submitted_code: Optional[str],
    respondent_email: Optional[str],
    submitted_at: Optional[datetime],
    issue_type: str,
    raw_payload: Dict[str, Any],
) -> bool:
    existing = (
        await db.execute(
            select(AssessmentReviewItem.id).where(
                AssessmentReviewItem.job_id == job_pk,
                AssessmentReviewItem.response_id == response_id,
            )
        )
    ).scalar_one_or_none()
    if existing is not None:
        return False

    item = AssessmentReviewItem(
        job_id=job_pk,
        application_id=application_id,
        response_id=response_id,
        submitted_code=(submitted_code or "")[:128] or None,
        respondent_email=(respondent_email or "")[:255] or None,
        submitted_at=submitted_at,
        issue_type=issue_type,
        raw_payload=raw_payload,
        resolved=False,
    )
    db.add(item)
    return True


def _apply_parsed_submission_to_assignment(
    assignment: AssessmentAssignment,
    *,
    response_id: str,
    respondent_email: Optional[str],
    submitted_at: Optional[datetime],
    raw_answers: List[Dict[str, Any]],
    auto_earned: float,
    auto_max: float,
    total_max: float,
    has_unscored_open: bool,
    scoring_source: str,
) -> None:
    now = datetime.utcnow()
    assignment.matched_response_id = response_id
    assignment.respondent_email = (respondent_email or "").strip()[:255] or None
    assignment.applicant_submitted_at = assignment.applicant_submitted_at or submitted_at or now
    assignment.synced_at = now
    assignment.raw_answers = raw_answers
    assignment.auto_earned_points = round(auto_earned, 2)
    assignment.auto_max_points = round(auto_max, 2)
    assignment.total_earned_points = round(auto_earned, 2)
    assignment.total_max_points = round(total_max, 2)
    assignment.has_unscored_open_ended = bool(has_unscored_open)
    assignment.scoring_source = scoring_source
    assignment.last_sync_error = None

    if has_unscored_open or total_max <= 0:
        assignment.status = "Submitted"
        if total_max > 0 and not has_unscored_open:
            assignment.assessment_score = round((auto_earned / total_max) * 100.0, 2)
            assignment.status = "Scored"
            assignment.scored_at = now
    else:
        assignment.assessment_score = round(
            max(0.0, min(100.0, (auto_earned / total_max) * 100.0)), 2
        )
        assignment.status = "Scored"
        assignment.scored_at = now


async def sync_job_google_form_responses(
    db: AsyncSession,
    job_id_or_pk: str | int,
    *,
    raise_on_api_error: bool = False,
    actor_user_id: Optional[int] = None,
    actor_email: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Fetch Google Form responses for `job_id_or_pk` via Google Forms API (Service Account or HR Google OAuth),
    match by `application_code` (and respondent email when unambiguous), accept ONLY the FIRST valid response
    per application, flag duplicates & unmatched responses in `AssessmentReviewItem`, and convert quiz points to 0–100.
    """
    if isinstance(job_id_or_pk, int) or str(job_id_or_pk).isdigit():
        q = await db.execute(select(JobDescription).where(JobDescription.id == int(job_id_or_pk)))
        job = q.scalars().first()
    else:
        q = await db.execute(select(JobDescription).where(JobDescription.job_id == str(job_id_or_pk)))
        job = q.scalars().first()
    if not job:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Job not found.")

    asg_res = await db.execute(
        select(AssessmentAssignment).where(AssessmentAssignment.job_id == job.id)
    )
    assignments = list(asg_res.scalars().all())
    if not assignments:
        return {
            "ok": True,
            "matched_new": 0,
            "duplicates_flagged": 0,
            "unmatched_flagged": 0,
            "message": "No assigned assessments for this job.",
        }

    form_id = (
        extract_form_id_from_url_or_raw(getattr(job, "assessment_form_id", None))
        or extract_form_id_from_url_or_raw(getattr(job, "assessment_form_url", None))
        or next((a.form_id for a in assignments if a.form_id), None)
    )
    sa = get_google_forms_service_account_info()
    if not form_id:
        msg = "Form ID is not set on this job. Add the Form ID (from /forms/d/<FORM_ID>/edit) or upload the Google Forms CSV export."
        if raise_on_api_error:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=msg)
        return {"ok": False, "error_category": "missing_form_id", "message": msg}

    form_meta: Optional[Dict[str, Any]] = None
    raw_responses: List[Dict[str, Any]] = []
    last_exc: Optional[Exception] = None
    used_oauth_email: Optional[str] = None

    # 1. Try Service Account first (also supports unit tests patching `_fetch_google_form_definition_and_responses_sync`)
    try:
        form_meta, raw_responses = await asyncio.to_thread(
            _fetch_google_form_definition_and_responses_sync, form_id
        )
    except Exception as exc:
        last_exc = exc

    # 2. Fallback to connected HR Google OAuth credentials with Forms scopes
    if form_meta is None:
        preferred_email = actor_email or next((a.assigned_by for a in assignments if a.assigned_by and "@" in a.assigned_by), None)
        oauth_users = await _find_hr_oauth_forms_users(
            db, preferred_user_id=actor_user_id, preferred_email=preferred_email
        )
        for hu in oauth_users:
            try:
                form_meta, raw_responses, refreshed_json = await asyncio.to_thread(
                    _fetch_google_form_definition_and_responses_with_oauth_sync,
                    hu.google_credentials,
                    form_id,
                )
                used_oauth_email = hu.email
                if refreshed_json and refreshed_json != hu.google_credentials:
                    hu.google_credentials = refreshed_json
                break
            except Exception as exc:
                last_exc = exc
                used_oauth_email = hu.email

    if form_meta is None:
        if (
            last_exc is not None
            and "GOOGLE_FORMS_API_NOT_CONFIGURED" in str(last_exc)
            and await _user_has_calendar_only_oauth(db, actor_user_id)
        ):
            err_cat = "forms_scope_missing"
            err_msg = (
                "Your Google account is connected for Calendar only. Click 'Reconnect Google for Forms' "
                "to grant read-only Google Forms access so responses sync automatically."
            )
        else:
            err_cat, err_msg = _classify_google_api_error(
                last_exc or RuntimeError("GOOGLE_FORMS_API_NOT_CONFIGURED"),
                sa["service_account_email"],
                oauth_email=used_oauth_email,
            )
        for a in assignments:
            if a.status in ("Assigned", "In progress", "Submitted") and not a.matched_response_id:
                a.last_sync_error = err_msg
        await db.commit()
        if raise_on_api_error:
            raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=err_msg)
        return {"ok": False, "error_category": err_cat, "message": err_msg}

    # Clear stale sync errors once API call succeeded
    for a in assignments:
        if a.last_sync_error:
            a.last_sync_error = None

    _, _, questions_by_id = _parse_form_questions_map(form_meta)

    by_code: Dict[str, AssessmentAssignment] = {
        a.application_code.strip().upper(): a for a in assignments if a.application_code
    }
    # Map lowercase candidate email AND linked account User.email -> assignment (used if code missing & email is unique on this job)
    app_ids = [a.application_id for a in assignments]
    apps_rows = (
        await db.execute(select(JobApplication).where(JobApplication.id.in_(app_ids)))
    ).scalars().all()
    user_ids = list({int(app_obj.user_id) for app_obj in apps_rows if getattr(app_obj, "user_id", None)})
    user_email_by_id: Dict[int, str] = {}
    if user_ids:
        u_rows = (await db.execute(select(User.id, User.email).where(User.id.in_(user_ids)))).all()
        user_email_by_id = {int(uid_row): str(em_row).strip().lower() for uid_row, em_row in u_rows if em_row}

    email_to_asg: Dict[str, List[AssessmentAssignment]] = {}
    asg_by_app_id = {a.application_id: a for a in assignments}
    for app_obj in apps_rows:
        asg_obj = asg_by_app_id.get(app_obj.id)
        if not asg_obj:
            continue
        emails_for_app = set()
        em = (app_obj.candidate_email or "").strip().lower()
        if em:
            emails_for_app.add(em)
        if getattr(app_obj, "user_id", None):
            u_em = user_email_by_id.get(int(app_obj.user_id))
            if u_em:
                emails_for_app.add(u_em)
        for email_key in emails_for_app:
            email_to_asg.setdefault(email_key, []).append(asg_obj)

    # Sort responses chronologically so FIRST valid submission per application always wins
    sorted_responses = sorted(
        raw_responses,
        key=lambda r: _parse_iso_dt(r.get("createTime") or r.get("lastSubmittedTime")) or datetime.min,
    )

    matched_new = 0
    duplicates_flagged = 0
    unmatched_flagged = 0

    for resp in sorted_responses:
        resp_id = str(resp.get("responseId") or "").strip()
        if not resp_id:
            continue
        resp_email = str(resp.get("respondentEmail") or "").strip().lower() or None
        submitted_dt = _parse_iso_dt(resp.get("createTime") or resp.get("lastSubmittedTime"))
        answers_dict = resp.get("answers") or {}

        submitted_code = ""
        parsed_answers: List[Dict[str, Any]] = []
        auto_earned = 0.0
        auto_max = 0.0
        total_max = 0.0
        has_unscored_open = False

        # Iterate over form questions so max_points includes unanswered quiz questions too
        all_qids = list(questions_by_id.keys()) + [
            qid for qid in answers_dict.keys() if qid not in questions_by_id
        ]
        for qid in all_qids:
            q_meta = questions_by_id.get(
                qid,
                {
                    "question_id": qid,
                    "title": f"Question {qid}",
                    "max_points": 0.0,
                    "has_correct_answers": False,
                    "is_open_ended": False,
                    "is_app_code": False,
                },
            )
            ans_entry = answers_dict.get(qid) or {}
            text_vals = [
                str(tv.get("value") or "")
                for tv in ((ans_entry.get("textAnswers") or {}).get("answers") or [])
                if tv.get("value") is not None
            ]
            if not text_vals and isinstance(ans_entry.get("fileUploadAnswers"), dict):
                file_items = ans_entry["fileUploadAnswers"].get("answers") or []
                text_vals = [
                    f"[File: {fi.get('fileName') or fi.get('fileId') or 'uploaded'}]"
                    for fi in file_items
                    if isinstance(fi, dict)
                ]
            answer_str = ", ".join(text_vals).strip()

            if q_meta["is_app_code"]:
                if answer_str:
                    submitted_code = answer_str.strip().upper()
                continue

            q_max = float(q_meta.get("max_points") or 0.0)
            grade_obj = ans_entry.get("grade") if isinstance(ans_entry.get("grade"), dict) else None
            has_grade_score = grade_obj is not None and grade_obj.get("score") is not None
            earned_val = float(grade_obj.get("score") or 0.0) if has_grade_score else 0.0
            is_open = bool(q_meta.get("is_open_ended"))

            total_max += q_max
            if is_open and not has_grade_score:
                has_unscored_open = True
            else:
                auto_earned += earned_val
                auto_max += q_max
                if is_open and has_grade_score:
                    is_open = False  # Already graded in Google Forms

            parsed_answers.append(
                {
                    "question_id": qid,
                    "question_title": q_meta["title"],
                    "answer_text": answer_str,
                    "auto_points": earned_val if not is_open else None,
                    "max_points": q_max,
                    "is_open_ended": is_open,
                    "hr_points": None,
                }
            )

        # Fallback totalScore from response if form items didn't expose per-question grading
        if total_max <= 0 and resp.get("totalScore") is not None:
            raw_total = float(resp["totalScore"])
            auto_earned = raw_total
            auto_max = max(raw_total, 100.0)
            total_max = auto_max

        target_asg = by_code.get(submitted_code) if submitted_code else None
        if target_asg is None and not submitted_code and resp_email:
            candidates_for_email = email_to_asg.get(resp_email) or []
            if len(candidates_for_email) == 1:
                target_asg = candidates_for_email[0]

        if target_asg is None:
            added = await _record_review_item_idempotent(
                db,
                job_pk=job.id,
                application_id=None,
                response_id=resp_id,
                submitted_code=submitted_code or None,
                respondent_email=resp_email,
                submitted_at=submitted_dt,
                issue_type="unmatched",
                raw_payload={"answers": parsed_answers},
            )
            if added:
                unmatched_flagged += 1
            continue

        if target_asg.matched_response_id:
            if target_asg.matched_response_id == resp_id:
                continue  # Already ingested idempotently
            added_dup = await _record_review_item_idempotent(
                db,
                job_pk=job.id,
                application_id=target_asg.application_id,
                response_id=resp_id,
                submitted_code=submitted_code or target_asg.application_code,
                respondent_email=resp_email,
                submitted_at=submitted_dt,
                issue_type="duplicate",
                raw_payload={"answers": parsed_answers},
            )
            if added_dup:
                duplicates_flagged += 1
            continue

        _apply_parsed_submission_to_assignment(
            target_asg,
            response_id=resp_id,
            respondent_email=resp_email,
            submitted_at=submitted_dt,
            raw_answers=parsed_answers,
            auto_earned=auto_earned,
            auto_max=auto_max,
            total_max=total_max,
            has_unscored_open=has_unscored_open,
            scoring_source="google_forms_api",
        )
        matched_new += 1

    await db.commit()
    await _auto_advance_completed_assignments(db, assignments)
    try:
        from app.services import phase7_evaluation_service
        await phase7_evaluation_service.recalculate_job_final_snapshots(db, job.id)
    except Exception:
        pass
    return {
        "ok": True,
        "matched_new": matched_new,
        "duplicates_flagged": duplicates_flagged,
        "unmatched_flagged": unmatched_flagged,
        "message": (
            f"Synced responses: {matched_new} matched, {duplicates_flagged} duplicate(s), "
            f"{unmatched_flagged} unmatched."
        ),
    }


def _parse_csv_score_cell(raw_score: str) -> Optional[Tuple[float, float]]:
    """Parse Google Forms CSV Score column e.g. '18 / 20' or '18.5/25' -> (earned, max)."""
    m = re.match(r"^\s*(\d+(?:\.\d+)?)\s*/\s*(\d+(?:\.\d+)?)\s*$", str(raw_score or ""))
    if not m:
        return None
    earned = float(m.group(1))
    max_pts = float(m.group(2))
    if max_pts <= 0:
        return None
    return earned, max_pts


async def import_google_forms_csv(
    db: AsyncSession,
    *,
    job_id_or_pk: str | int,
    csv_content: str,
    actor_email: str = "HR",
    actor_id: Optional[int] = None,
) -> Dict[str, Any]:
    """
    Fallback CSV importer for Google Forms exported responses:
    - Matches by 'Application code' column (and Email Address if unambiguous)
    - Accepts ONLY the FIRST valid response per application (chronological row order)
    - Flags duplicate and unmatched rows in `AssessmentReviewItem`
    - Converts 'earned / max' quiz score to 0–100 `assessment_score`
    """
    if isinstance(job_id_or_pk, int) or str(job_id_or_pk).isdigit():
        q = await db.execute(select(JobDescription).where(JobDescription.id == int(job_id_or_pk)))
        job = q.scalars().first()
    else:
        q = await db.execute(select(JobDescription).where(JobDescription.job_id == str(job_id_or_pk)))
        job = q.scalars().first()
    if not job:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Job not found.")

    reader = csv.DictReader(io.StringIO(csv_content.lstrip("\ufeff")))
    headers = list(reader.fieldnames or [])
    if not headers:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="CSV file is empty or missing headers.")

    code_col = next((h for h in headers if _is_application_code_title(h)), None)
    score_col = next((h for h in headers if h.strip().lower() in ("score", "total score", "quiz score")), None)
    email_col = next((h for h in headers if h.strip().lower() in ("email address", "username", "email")), None)
    ts_col = next((h for h in headers if h.strip().lower() in ("timestamp", "submitted at")), None)

    asg_res = await db.execute(select(AssessmentAssignment).where(AssessmentAssignment.job_id == job.id))
    assignments = list(asg_res.scalars().all())
    by_code = {a.application_code.strip().upper(): a for a in assignments if a.application_code}

    app_ids = [a.application_id for a in assignments]
    apps_rows = (
        (await db.execute(select(JobApplication).where(JobApplication.id.in_(app_ids)))).scalars().all()
        if app_ids
        else []
    )
    asg_by_app_id = {a.application_id: a for a in assignments}
    csv_user_ids = list({int(app_obj.user_id) for app_obj in apps_rows if getattr(app_obj, "user_id", None)})
    csv_user_email_by_id: Dict[int, str] = {}
    if csv_user_ids:
        u_rows = (await db.execute(select(User.id, User.email).where(User.id.in_(csv_user_ids)))).all()
        csv_user_email_by_id = {int(uid_row): str(em_row).strip().lower() for uid_row, em_row in u_rows if em_row}

    email_to_asg: Dict[str, List[AssessmentAssignment]] = {}
    for app_obj in apps_rows:
        asg_obj = asg_by_app_id.get(app_obj.id)
        if not asg_obj:
            continue
        emails_for_app = set()
        em = (app_obj.candidate_email or "").strip().lower()
        if em:
            emails_for_app.add(em)
        if getattr(app_obj, "user_id", None):
            u_em = csv_user_email_by_id.get(int(app_obj.user_id))
            if u_em:
                emails_for_app.add(u_em)
        for email_key in emails_for_app:
            email_to_asg.setdefault(email_key, []).append(asg_obj)

    meta_cols = {c for c in (code_col, score_col, email_col, ts_col) if c}
    question_cols = [h for h in headers if h not in meta_cols]

    matched_new = 0
    duplicates_flagged = 0
    unmatched_flagged = 0

    for row_idx, row in enumerate(reader, start=1):
        raw_code = str(row.get(code_col) or "").strip().upper() if code_col else ""
        raw_email = str(row.get(email_col) or "").strip().lower() if email_col else ""
        raw_ts = str(row.get(ts_col) or "").strip() if ts_col else ""
        raw_score_str = str(row.get(score_col) or "").strip() if score_col else ""
        submitted_dt = _parse_iso_dt(raw_ts)
        resp_id = f"csv:{raw_ts}:{raw_code or raw_email or row_idx}"

        parsed_score = _parse_csv_score_cell(raw_score_str)
        earned_pts = parsed_score[0] if parsed_score else 0.0
        max_pts = parsed_score[1] if parsed_score else 0.0

        answers_list = [
            {
                "question_id": f"csv_q_{qi}",
                "question_title": q_col,
                "answer_text": str(row.get(q_col) or "").strip(),
                "auto_points": None,
                "max_points": 0.0,
                "is_open_ended": False,
                "hr_points": None,
            }
            for qi, q_col in enumerate(question_cols, start=1)
        ]

        target_asg = by_code.get(raw_code) if raw_code else None
        if target_asg is None and not raw_code and raw_email:
            c_list = email_to_asg.get(raw_email) or []
            if len(c_list) == 1:
                target_asg = c_list[0]

        if target_asg is None:
            if await _record_review_item_idempotent(
                db,
                job_pk=job.id,
                application_id=None,
                response_id=resp_id,
                submitted_code=raw_code or None,
                respondent_email=raw_email or None,
                submitted_at=submitted_dt,
                issue_type="unmatched",
                raw_payload={"score": raw_score_str, "answers": answers_list},
            ):
                unmatched_flagged += 1
            continue

        if target_asg.matched_response_id:
            if target_asg.matched_response_id == resp_id:
                continue
            if await _record_review_item_idempotent(
                db,
                job_pk=job.id,
                application_id=target_asg.application_id,
                response_id=resp_id,
                submitted_code=raw_code or target_asg.application_code,
                respondent_email=raw_email or None,
                submitted_at=submitted_dt,
                issue_type="duplicate",
                raw_payload={"score": raw_score_str, "answers": answers_list},
            ):
                duplicates_flagged += 1
            continue

        _apply_parsed_submission_to_assignment(
            target_asg,
            response_id=resp_id,
            respondent_email=raw_email or None,
            submitted_at=submitted_dt,
            raw_answers=answers_list,
            auto_earned=earned_pts,
            auto_max=max_pts,
            total_max=max_pts,
            has_unscored_open=(parsed_score is None),
            scoring_source="csv_import",
        )
        matched_new += 1

    await db.commit()
    await _auto_advance_completed_assignments(db, assignments)
    try:
        from app.services import phase7_evaluation_service
        await phase7_evaluation_service.recalculate_job_final_snapshots(db, job.id)
    except Exception:
        pass
    await audit_service.record_activity(
        db=db,
        user_id=actor_id,
        action="IMPORT_ASSESSMENT_CSV",
        target=f"Job: {job.job_id} ({job.job_title})",
        details=(
            f"{actor_email} imported Google Forms CSV ({matched_new} matched, "
            f"{duplicates_flagged} duplicates, {unmatched_flagged} unmatched)."
        ),
    )
    return {
        "ok": True,
        "matched_new": matched_new,
        "duplicates_flagged": duplicates_flagged,
        "unmatched_flagged": unmatched_flagged,
        "message": (
            f"CSV processed: {matched_new} matched, {duplicates_flagged} duplicate(s), "
            f"{unmatched_flagged} unmatched."
        ),
    }


async def suggest_open_ended_score_for_hr(
    db: AsyncSession,
    *,
    application_id: int,
    question_title: str,
    applicant_answer: str,
    max_points: float,
    rubric: str = "",
) -> Dict[str, Any]:
    """Optional Gemini score suggestion + rationale for an open-ended Google Form answer (HR confirms)."""
    app_res = await db.execute(select(JobApplication).where(JobApplication.id == application_id))
    application = app_res.scalar_one_or_none()
    if not application:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Application not found.")

    consent_given = True
    if getattr(application, "user_id", None):
        c_status = await consent_service.get_applicant_consent(db, int(application.user_id))
        consent_given = bool(
            c_status.get("ai_consent_given")
            if isinstance(c_status, dict)
            else getattr(c_status, "ai_consent_given", False)
        )

    res = await asyncio.to_thread(
        gemini_service.suggest_open_answer_score,
        question_text=question_title,
        applicant_answer=applicant_answer,
        max_points=max_points,
        rubric=rubric,
        consent_given=consent_given,
    )
    if not res.ok or not isinstance(res.data, dict):
        return {
            "ok": False,
            "suggested_score": None,
            "max_points": max_points,
            "rationale": res.user_message or "AI suggestion is unavailable right now; please enter the score manually.",
            "requires_hr_confirmation": True,
        }
    return {
        "ok": True,
        **res.data,
    }


async def grade_open_ended_answers(
    db: AsyncSession,
    *,
    application_id: int,
    grades: List[Dict[str, Any]],
    hr_notes: Optional[str],
    actor_email: str,
    actor_id: Optional[int] = None,
) -> Dict[str, Any]:
    """HR enters or confirms open-ended question points and finalizes the 0–100 assessment score."""
    asg_res = await db.execute(
        select(AssessmentAssignment).where(AssessmentAssignment.application_id == application_id)
    )
    assignment = asg_res.scalar_one_or_none()
    if not assignment:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Assessment assignment not found.")

    grade_map = {str(g["question_id"]): float(g["points"]) for g in grades}
    updated_answers: List[Dict[str, Any]] = []
    total_earned = 0.0
    total_max = 0.0
    still_unscored = False

    for ans in list(assignment.raw_answers or []):
        row = dict(ans)
        qid = str(row.get("question_id") or "")
        q_max = float(row.get("max_points") or 0.0)
        total_max += q_max
        if row.get("is_open_ended"):
            if qid in grade_map:
                pts = max(0.0, min(q_max if q_max > 0 else grade_map[qid], grade_map[qid]))
                row["hr_points"] = round(pts, 2)
                row["hr_confirmed"] = True
                total_earned += pts
            elif row.get("hr_points") is not None:
                total_earned += float(row["hr_points"])
            else:
                still_unscored = True
        else:
            total_earned += float(row.get("auto_points") or 0.0)
        updated_answers.append(row)

    now = datetime.utcnow()
    assignment.raw_answers = updated_answers
    assignment.total_earned_points = round(total_earned, 2)
    assignment.total_max_points = round(total_max, 2)
    assignment.has_unscored_open_ended = still_unscored
    if hr_notes is not None:
        assignment.hr_notes = hr_notes
    assignment.scored_by = actor_email

    if not still_unscored and total_max > 0:
        assignment.assessment_score = round(
            max(0.0, min(100.0, (total_earned / total_max) * 100.0)), 2
        )
        assignment.status = "Scored"
        assignment.scored_at = now

    await db.commit()
    await db.refresh(assignment)

    await audit_service.record_activity(
        db=db,
        user_id=actor_id,
        action="SCORE_ASSESSMENT",
        target=f"Application #{application_id}",
        details=f"HR ({actor_email}) confirmed open-ended assessment grading -> score={assignment.assessment_score}.",
    )
    if (assignment.status or "") in ("Submitted", "Scored"):
        await _auto_advance_application_stage(
            db,
            application_id=application_id,
            target_stage="Final Interview",
            allowed_from=("Passed initial interview", "Assessment"),
            actor_email=actor_email or "SYSTEM",
            reason="auto: assessment graded and completed",
            send_notification=True,
        )
    try:
        from app.services import phase7_evaluation_service
        await phase7_evaluation_service.recalculate_application_final_snapshot(db, application_id)
    except Exception:
        pass
    return serialize_assessment_for_hr(assignment)


async def set_manual_assessment_score(
    db: AsyncSession,
    *,
    application_id: int,
    assessment_score: Optional[float],
    earned_points: Optional[float],
    max_points: Optional[float],
    hr_notes: Optional[str],
    actor_email: str,
    actor_id: Optional[int] = None,
) -> Dict[str, Any]:
    """Manual fallback: HR enters or adjusts the 0–100 assessment score directly (or earned / max points)."""
    asg_res = await db.execute(
        select(AssessmentAssignment).where(AssessmentAssignment.application_id == application_id)
    )
    assignment = asg_res.scalar_one_or_none()
    if not assignment:
        # Allow HR to record manual score even if assignment row wasn't created yet
        app_res = await db.execute(select(JobApplication).where(JobApplication.id == application_id))
        app_obj = app_res.scalar_one_or_none()
        if not app_obj:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Application not found.")
        assignment = AssessmentAssignment(
            application_id=app_obj.id,
            job_id=app_obj.job_id,
            user_id=getattr(app_obj, "user_id", None),
            application_code=_generate_unique_application_code(app_obj.id),
            form_url="https://docs.google.com/forms/manual-entry",
            status="Scored",
            assigned_at=datetime.utcnow(),
            assigned_by=actor_email,
        )
        db.add(assignment)

    if earned_points is not None and max_points is not None and max_points > 0:
        computed = round(max(0.0, min(100.0, (float(earned_points) / float(max_points)) * 100.0)), 2)
        assignment.total_earned_points = round(float(earned_points), 2)
        assignment.total_max_points = round(float(max_points), 2)
    elif assessment_score is not None:
        computed = round(max(0.0, min(100.0, float(assessment_score))), 2)
    else:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Provide either assessment_score (0–100) or earned_points and max_points.",
        )

    now = datetime.utcnow()
    assignment.assessment_score = computed
    assignment.has_unscored_open_ended = False
    assignment.scoring_source = "manual_hr"
    assignment.status = "Scored"
    assignment.scored_at = now
    assignment.scored_by = actor_email
    if hr_notes is not None:
        assignment.hr_notes = hr_notes

    await db.commit()
    await db.refresh(assignment)

    await audit_service.record_activity(
        db=db,
        user_id=actor_id,
        action="MANUAL_ASSESSMENT_SCORE",
        target=f"Application #{application_id}",
        details=f"HR ({actor_email}) set manual assessment score={computed}.",
    )
    await _auto_advance_application_stage(
        db,
        application_id=application_id,
        target_stage="Final Interview",
        allowed_from=("Passed initial interview", "Assessment"),
        actor_email=actor_email or "SYSTEM",
        reason="auto: manual assessment score recorded",
        send_notification=True,
    )
    try:
        from app.services import phase7_evaluation_service
        await phase7_evaluation_service.recalculate_application_final_snapshot(db, application_id)
    except Exception:
        pass
    return serialize_assessment_for_hr(assignment)


async def list_review_items_for_job(
    db: AsyncSession,
    job_id_or_pk: str | int,
    *,
    include_resolved: bool = False,
) -> List[Dict[str, Any]]:
    if isinstance(job_id_or_pk, int) or str(job_id_or_pk).isdigit():
        q = await db.execute(select(JobDescription).where(JobDescription.id == int(job_id_or_pk)))
        job = q.scalars().first()
    else:
        q = await db.execute(select(JobDescription).where(JobDescription.job_id == str(job_id_or_pk)))
        job = q.scalars().first()
    if not job:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Job not found.")

    stmt = select(AssessmentReviewItem).where(AssessmentReviewItem.job_id == job.id)
    if not include_resolved:
        stmt = stmt.where(AssessmentReviewItem.resolved.is_(False))
    stmt = stmt.order_by(AssessmentReviewItem.id.desc())
    rows = list((await db.execute(stmt)).scalars().all())
    return [
        {
            "id": r.id,
            "job_id": r.job_id,
            "application_id": r.application_id,
            "response_id": r.response_id,
            "submitted_code": r.submitted_code,
            "respondent_email": r.respondent_email,
            "submitted_at": r.submitted_at,
            "issue_type": r.issue_type,
            "raw_payload": r.raw_payload,
            "resolved": r.resolved,
            "resolution_note": r.resolution_note,
            "resolved_by": r.resolved_by,
            "resolved_at": r.resolved_at,
        }
        for r in rows
    ]


async def resolve_review_item(
    db: AsyncSession,
    *,
    review_item_id: int,
    resolution_note: Optional[str],
    actor_email: str,
) -> Dict[str, Any]:
    r_res = await db.execute(
        select(AssessmentReviewItem).where(AssessmentReviewItem.id == review_item_id)
    )
    item = r_res.scalar_one_or_none()
    if not item:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Review item not found.")
    item.resolved = True
    item.resolution_note = resolution_note
    item.resolved_by = actor_email
    item.resolved_at = datetime.utcnow()
    await db.commit()
    await db.refresh(item)
    return {"id": item.id, "resolved": True, "resolved_at": item.resolved_at}


async def process_assessment_deadlines_and_polling(db: AsyncSession) -> Dict[str, Any]:
    """
    Periodic Celery sweep:
    1. Polls Google Forms API for jobs that have pending (`Assigned` / `In progress` / `Submitted`)
       assessments within deadline (+ 24h grace window for late sync) when API is configured.
    2. Sends a 24-hour pre-deadline reminder to applicants who haven't submitted yet.
    3. Notifies HR once when an assessment passes its deadline without a submission
       (NEVER auto-rejects the applicant — HR decides).
    """
    now = datetime.utcnow()
    sa = get_google_forms_service_account_info()

    pending_res = await db.execute(
        select(AssessmentAssignment).where(
            AssessmentAssignment.status.in_(["Assigned", "In progress", "Submitted"]),
            AssessmentAssignment.matched_response_id.is_(None),
        )
    )
    pending = list(pending_res.scalars().all())
    if not pending:
        return {"polled_jobs": 0, "reminders_sent": 0, "expired_hr_alerts": 0}

    # 1. Poll Google Forms API per distinct job (until deadline + 24h grace)
    polled_jobs = 0
    oauth_users = await _find_hr_oauth_forms_users(db)
    if sa["api_configured"] or oauth_users:
        active_job_ids = {
            a.job_id
            for a in pending
            if a.deadline_at is None or _to_naive_utc(a.deadline_at) + timedelta(hours=24) >= now
        }
        for jid in active_job_ids:
            try:
                await sync_job_google_form_responses(db, jid, raise_on_api_error=False)
                polled_jobs += 1
            except Exception as exc:
                logger.warning("Background Google Forms poll failed for job_pk=%s: %s", jid, exc)

    # Re-read pending unsubmitted assignments (`Assigned` / `In progress`) for reminders & expiry
    unsub_res = await db.execute(
        select(AssessmentAssignment).where(
            AssessmentAssignment.status.in_(["Assigned", "In progress"]),
            AssessmentAssignment.matched_response_id.is_(None),
        )
    )
    unsubmitted = list(unsub_res.scalars().all())

    reminders_sent = 0
    expired_hr_alerts = 0

    for asg in unsubmitted:
        eff_dl = _to_naive_utc(asg.deadline_at)
        if eff_dl is None:
            continue

        app_obj = (
            await db.execute(select(JobApplication).where(JobApplication.id == asg.application_id))
        ).scalar_one_or_none()
        job_obj = (
            await db.execute(select(JobDescription).where(JobDescription.id == asg.job_id))
        ).scalar_one_or_none()
        job_title = getattr(job_obj, "job_title", "Position")
        cand_name = getattr(app_obj, "candidate_name", "Applicant")

        if now >= eff_dl:
            if asg.expired_notified_at is None:
                asg.expired_notified_at = now
                await db.commit()
                await create_notification(
                    db=db,
                    title="Assessment Deadline Passed",
                    message=(
                        f"{cand_name} has not submitted the assessment for '{job_title}' by the deadline "
                        f"({eff_dl.strftime('%Y-%m-%d %H:%M')} UTC). Please review and decide next steps."
                    ),
                    type="assessment_deadline_expired",
                    target_role="HR",
                    sender_role="SYSTEM",
                )
                expired_hr_alerts += 1
            continue

        rem_sec = (eff_dl - now).total_seconds()
        if 0 < rem_sec <= 86400 and asg.reminder_sent_at is None:
            asg.reminder_sent_at = now
            await db.commit()
            target_email = getattr(app_obj, "candidate_email", None)
            if app_obj and getattr(app_obj, "user_id", None):
                u_em = (
                    await db.execute(select(User.email).where(User.id == app_obj.user_id))
                ).scalar_one_or_none()
                if u_em:
                    target_email = u_em.strip()
            if target_email:
                await create_notification(
                    db=db,
                    title="Assessment Reminder",
                    message=(
                        f"Reminder: Your assessment for '{job_title}' is due by "
                        f"{eff_dl.strftime('%Y-%m-%d %H:%M')} UTC."
                    ),
                    type="assessment_reminder",
                    target_role="CANDIDATE",
                    target_email=target_email,
                    sender_role="SYSTEM",
                )
                reminders_sent += 1

    return {
        "polled_jobs": polled_jobs,
        "reminders_sent": reminders_sent,
        "expired_hr_alerts": expired_hr_alerts,
    }


# ---------------------------------------------------------------------------
# Native In-App Embedded Google Form Rendering & Submission (Zero Iframe Sign-In)
# ---------------------------------------------------------------------------

def _is_email_question_title(title: Optional[str]) -> bool:
    t = re.sub(r"\s+", " ", str(title or "").strip().lower())
    return t in {"email", "email address", "your email", "e-mail", "e-mail address"}


async def _fetch_form_meta_for_assignment(
    db: AsyncSession,
    assignment: AssessmentAssignment,
) -> Tuple[Optional[Dict[str, Any]], Optional[str]]:
    """
    Fetch the live Google Form structure via Google Forms API using HR OAuth
    credentials (preferred) or the configured Service Account.
    """
    form_id = (assignment.form_id or "").strip() or extract_google_form_id(assignment.form_url or "")
    if not form_id:
        return None, "missing_form_id"

    hr_users = await _find_hr_oauth_forms_users(db)
    last_err = None
    for hr_u in hr_users:
        try:
            meta, updated_creds = await asyncio.to_thread(
                _fetch_google_form_metadata_with_oauth_sync,
                hr_u.google_credentials,
                form_id,
            )
            if updated_creds and updated_creds != hr_u.google_credentials:
                hr_u.google_credentials = updated_creds
                await db.commit()
            if isinstance(meta, dict):
                return meta, None
        except Exception as exc:
            last_err = str(exc)

    sa = get_google_forms_service_account_info()
    if sa.get("configured"):
        try:
            meta = await asyncio.to_thread(_fetch_google_form_metadata_sync, form_id)
            if isinstance(meta, dict):
                return meta, None
        except Exception as exc:
            last_err = str(exc)

    return None, last_err or "google_forms_api_unavailable"


def _fetch_public_viewform_schema_sync(form_url: str) -> Optional[Dict[str, Any]]:
    """
    Fallback reader for public Google Forms (`viewform` URL) when Google Forms API
    cannot access the form (e.g. form not yet shared with HR OAuth account).
    Parses `FB_PUBLIC_LOAD_DATA_` into the same sanitized native question list so
    candidates can always complete the assessment natively inside the app without
    hitting cross-origin Google iframe sign-in blockers.
    """
    if not form_url or "docs.google.com/forms" not in form_url.lower():
        return None
    try:
        import requests as _requests
        resp = _requests.get(
            form_url,
            timeout=12,
            headers={"User-Agent": "Mozilla/5.0 (compatible; MariwasaAssessmentLoader/1.0)"},
        )
        if resp.status_code != 200 or not resp.text:
            return None
        match = re.search(
            r"FB_PUBLIC_LOAD_DATA_\s*=\s*(\[.*?\]);\s*</script>",
            resp.text,
            re.DOTALL,
        )
        if not match:
            return None
        data = json.loads(match.group(1))
        if not isinstance(data, list) or len(data) < 2 or not isinstance(data[1], list):
            return None

        form_body = data[1]
        form_desc = str(form_body[0] or "").strip() if len(form_body) > 0 else ""
        raw_items = form_body[1] if len(form_body) > 1 and isinstance(form_body[1], list) else []
        form_title = (
            str(form_body[8] or "").strip()
            if len(form_body) > 8 and form_body[8]
            else "Position Assessment"
        )

        questions: List[Dict[str, Any]] = []
        type_map = {
            0: "SHORT_TEXT",
            1: "PARAGRAPH",
            2: "RADIO",
            3: "DROP_DOWN",
            4: "CHECKBOX",
            5: "SCALE",
            9: "DATE",
            10: "TIME",
        }

        for item in raw_items:
            if not isinstance(item, list) or len(item) < 4:
                continue
            item_title = str(item[1] or "").strip()
            item_desc = str(item[2] or "").strip()
            item_type = item[3]
            sub_entries = item[4] if len(item) > 4 and isinstance(item[4], list) else []

            if item_type in (6, 8):
                if item_title or item_desc:
                    questions.append(
                        {"kind": "section", "title": item_title, "description": item_desc}
                    )
                continue

            if item_type == 7 and sub_entries:
                # Multiple-choice / Checkbox Grid
                if item_title or item_desc:
                    questions.append(
                        {"kind": "section", "title": item_title, "description": item_desc}
                    )
                for sub in sub_entries:
                    if not isinstance(sub, list) or len(sub) < 3:
                        continue
                    qid = str(sub[0])
                    raw_opts = sub[1] if isinstance(sub[1], list) else []
                    options = [
                        str(o[0]).strip()
                        for o in raw_opts
                        if isinstance(o, list) and len(o) > 0 and str(o[0] or "").strip()
                    ]
                    required = bool(sub[2])
                    row_title = (
                        str(sub[3][0]).strip()
                        if len(sub) > 3 and isinstance(sub[3], list) and sub[3]
                        else item_title
                    )
                    is_cb_grid = bool(
                        len(sub) > 11 and isinstance(sub[11], list) and sub[11] and sub[11][0] == 1
                    )
                    questions.append(
                        {
                            "kind": "question",
                            "question_id": qid,
                            "title": row_title or item_title or "Question",
                            "description": "",
                            "required": required,
                            "question_type": "CHECKBOX" if is_cb_grid else "RADIO",
                            "options": options,
                            "has_other": False,
                        }
                    )
                continue

            if item_type not in type_map or not sub_entries:
                continue
            if _is_application_code_title(item_title) or _is_email_question_title(item_title):
                continue

            first_sub = sub_entries[0]
            if not isinstance(first_sub, list) or len(first_sub) < 1:
                continue
            qid = str(first_sub[0])
            raw_opts = first_sub[1] if len(first_sub) > 1 and isinstance(first_sub[1], list) else []
            required = bool(first_sub[2]) if len(first_sub) > 2 else False
            q_type = type_map[item_type]

            q_desc: Dict[str, Any] = {
                "kind": "question",
                "question_id": qid,
                "title": item_title or "Question",
                "description": item_desc,
                "required": required,
                "question_type": q_type,
            }

            if q_type in ("RADIO", "CHECKBOX", "DROP_DOWN"):
                options: List[str] = []
                has_other = False
                for opt in raw_opts:
                    if not isinstance(opt, list) or not opt:
                        continue
                    is_other_flag = len(opt) > 4 and opt[4] == 1
                    if is_other_flag:
                        has_other = True
                    else:
                        val = str(opt[0] or "").strip()
                        if val:
                            options.append(val)
                q_desc["options"] = options
                q_desc["has_other"] = has_other
            elif q_type == "SCALE":
                nums = [
                    int(opt[0])
                    for opt in raw_opts
                    if isinstance(opt, list) and opt and str(opt[0]).lstrip("-").isdigit()
                ]
                labels = first_sub[3] if len(first_sub) > 3 and isinstance(first_sub[3], list) else []
                q_desc["low"] = min(nums) if nums else 1
                q_desc["high"] = max(nums) if nums else 5
                q_desc["low_label"] = str(labels[0] or "").strip() if len(labels) > 0 else ""
                q_desc["high_label"] = str(labels[1] or "").strip() if len(labels) > 1 else ""

            questions.append(q_desc)

        if not any(q.get("kind") == "question" for q in questions):
            return None

        return {
            "form_title": form_title,
            "form_description": form_desc,
            "questions": questions,
        }
    except Exception as exc:
        logger.debug("Public viewform parse skipped: %s", exc)
        return None


def _build_sanitized_native_questions(form_meta: Dict[str, Any]) -> List[Dict[str, Any]]:
    """
    Convert Google Form `items` into clean, applicant-safe question descriptors.
    Strictly strips ALL grading keys, correct answers, and point values.
    Skips auto-linked `Application code` and standalone `Email` questions so
    the candidate's registered account identity is automatically attached.
    """
    out: List[Dict[str, Any]] = []
    for item in (form_meta.get("items") or []):
        if not isinstance(item, dict):
            continue
        item_title = str(item.get("title") or "").strip()
        item_desc = str(item.get("description") or "").strip()

        if isinstance(item.get("pageBreakItem"), dict) or isinstance(item.get("textItem"), dict):
            if item_title or item_desc:
                out.append(
                    {
                        "kind": "section",
                        "title": item_title,
                        "description": item_desc,
                    }
                )
            continue

        if isinstance(item.get("questionItem"), dict):
            q_obj = item["questionItem"].get("question")
            if not isinstance(q_obj, dict):
                continue
            qid = str(q_obj.get("questionId") or "").strip()
            if not qid:
                continue
            if _is_application_code_title(item_title) or _is_email_question_title(item_title):
                continue

            q_desc: Dict[str, Any] = {
                "kind": "question",
                "question_id": qid,
                "title": item_title or "Question",
                "description": item_desc,
                "required": bool(q_obj.get("required")),
            }

            if isinstance(q_obj.get("choiceQuestion"), dict):
                cq = q_obj["choiceQuestion"]
                ctype = str(cq.get("type") or "RADIO").upper()
                options: List[str] = []
                has_other = False
                for opt in (cq.get("options") or []):
                    if not isinstance(opt, dict):
                        continue
                    if opt.get("isOther"):
                        has_other = True
                    else:
                        val = str(opt.get("value") or "").strip()
                        if val:
                            options.append(val)
                q_desc.update(
                    {
                        "question_type": ctype if ctype in ("RADIO", "CHECKBOX", "DROP_DOWN") else "RADIO",
                        "options": options,
                        "has_other": has_other,
                    }
                )
            elif isinstance(q_obj.get("textQuestion"), dict):
                tq = q_obj["textQuestion"]
                q_desc["question_type"] = "PARAGRAPH" if tq.get("paragraph") else "SHORT_TEXT"
            elif isinstance(q_obj.get("scaleQuestion"), dict):
                sq = q_obj["scaleQuestion"]
                q_desc.update(
                    {
                        "question_type": "SCALE",
                        "low": int(sq.get("low") or 1),
                        "high": int(sq.get("high") or 5),
                        "low_label": str(sq.get("lowLabel") or "").strip(),
                        "high_label": str(sq.get("highLabel") or "").strip(),
                    }
                )
            elif isinstance(q_obj.get("dateQuestion"), dict):
                q_desc["question_type"] = "DATE"
            elif isinstance(q_obj.get("timeQuestion"), dict):
                q_desc["question_type"] = "TIME"
            else:
                q_desc["question_type"] = "SHORT_TEXT"

            out.append(q_desc)
            continue

        if isinstance(item.get("questionGroupItem"), dict):
            grp = item["questionGroupItem"]
            grid = grp.get("grid") if isinstance(grp.get("grid"), dict) else {}
            cols = grid.get("columns") if isinstance(grid.get("columns"), dict) else {}
            ctype = str(cols.get("type") or "RADIO").upper()
            options = [
                str(opt.get("value") or "").strip()
                for opt in (cols.get("options") or [])
                if isinstance(opt, dict) and str(opt.get("value") or "").strip()
            ]
            if item_title or item_desc:
                out.append({"kind": "section", "title": item_title, "description": item_desc})
            for sub_q in (grp.get("questions") or []):
                if not isinstance(sub_q, dict):
                    continue
                qid = str(sub_q.get("questionId") or "").strip()
                if not qid:
                    continue
                row_title = str((sub_q.get("rowQuestion") or {}).get("title") or "").strip() or item_title
                out.append(
                    {
                        "kind": "question",
                        "question_id": qid,
                        "title": row_title,
                        "description": "",
                        "required": bool(sub_q.get("required")),
                        "question_type": "CHECKBOX" if ctype == "CHECKBOX" else "RADIO",
                        "options": options,
                        "has_other": False,
                    }
                )

    return out


async def get_native_form_schema_for_applicant(
    db: AsyncSession,
    application_id: int,
    current_user: dict,
) -> Dict[str, Any]:
    """Return the sanitized Google Form questions for native in-app rendering."""
    asg, app_obj, _ = await _verify_applicant_owns_assignment(db, application_id, current_user)
    acct_email = (
        (current_user.get("sub") or current_user.get("email") or "").strip().lower()
        or (getattr(app_obj, "candidate_email", "") or "").strip().lower()
        or (getattr(asg, "respondent_email", "") or "").strip().lower()
    )

    form_meta, err = await _fetch_form_meta_for_assignment(db, asg)
    if not form_meta:
        # Fallback: load public viewform schema so the form still renders natively inside the app
        # with zero Google iframe sign-in blockers and auto-linked candidate account identity.
        pub_schema = await asyncio.to_thread(_fetch_public_viewform_schema_sync, asg.form_url or "")
        if pub_schema:
            return {
                "available": True,
                "form_title": pub_schema["form_title"],
                "form_description": pub_schema["form_description"],
                "candidate_email": acct_email,
                "application_code": asg.application_code,
                "questions": pub_schema["questions"],
                "fallback_reason": None,
            }
        return {
            "available": False,
            "form_title": "",
            "form_description": "",
            "candidate_email": acct_email,
            "application_code": asg.application_code,
            "questions": [],
            "fallback_reason": err or "google_forms_api_unavailable",
        }

    info = form_meta.get("info") if isinstance(form_meta.get("info"), dict) else {}
    questions = _build_sanitized_native_questions(form_meta)
    if not any(q.get("kind") == "question" for q in questions):
        return {
            "available": False,
            "form_title": str(info.get("title") or "").strip(),
            "form_description": str(info.get("description") or "").strip(),
            "candidate_email": acct_email,
            "application_code": asg.application_code,
            "questions": [],
            "fallback_reason": "no_renderable_questions",
        }

    return {
        "available": True,
        "form_title": str(info.get("title") or info.get("documentTitle") or "Position Assessment").strip(),
        "form_description": str(info.get("description") or "").strip(),
        "candidate_email": acct_email,
        "application_code": asg.application_code,
        "questions": questions,
        "fallback_reason": None,
    }


async def submit_native_assessment_for_applicant(
    db: AsyncSession,
    application_id: int,
    answers: Dict[str, List[str]],
    current_user: dict,
) -> Dict[str, Any]:
    """
    Grade and persist an applicant's native in-app assessment submission against
    the live Google Form definition, strictly bound to the authenticated candidate's
    account email and application code.
    """
    asg, app_obj, job = await _verify_applicant_owns_assignment(db, application_id, current_user)
    if (asg.status or "") in ("Submitted", "Scored"):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="You have already submitted this assessment.",
        )

    acct_email = (
        (current_user.get("sub") or current_user.get("email") or "").strip().lower()
        or (getattr(app_obj, "candidate_email", "") or "").strip().lower()
        or (getattr(asg, "respondent_email", "") or "").strip().lower()
    )

    form_meta, err = await _fetch_form_meta_for_assignment(db, asg)

    # Build full question map including correct answers when Forms API is available,
    # or record all submitted answers cleanly for HR review when using public viewform fallback.
    raw_answers: List[Dict[str, Any]] = []
    auto_earned = 0.0
    auto_max = 0.0
    total_max = 0.0
    has_unscored_open = False

    if not form_meta:
        pub_schema = await asyncio.to_thread(_fetch_public_viewform_schema_sync, asg.form_url or "")
        if not pub_schema:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Could not verify assessment form right now. Please try again or use 'Open in a new tab'.",
            )
        for item in pub_schema["questions"]:
            if item.get("kind") != "question":
                continue
            qid = str(item.get("question_id") or "").strip()
            title_str = str(item.get("title") or "Question").strip()
            if not qid:
                continue
            submitted_vals = [
                str(v).strip()
                for v in (answers.get(qid) or [])
                if str(v or "").strip()
            ]
            if item.get("required") and not submitted_vals:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Please answer the required question: {title_str}",
                )
            raw_answers.append(
                {
                    "question_id": qid,
                    "title": title_str,
                    "answer_text": ", ".join(submitted_vals),
                    "max_points": 0.0,
                    "auto_points": None,
                    "is_open_ended": True,
                    "hr_points": None,
                }
            )
        has_unscored_open = True
    else:
        def _grade_single_question(title_str: str, q_obj: Dict[str, Any]) -> None:
            nonlocal auto_earned, auto_max, total_max, has_unscored_open
            qid = str(q_obj.get("questionId") or "").strip()
            if not qid:
                return
            if _is_application_code_title(title_str) or _is_email_question_title(title_str):
                return

            submitted_vals = [
                str(v).strip()
                for v in (answers.get(qid) or [])
                if str(v or "").strip()
            ]
            if q_obj.get("required") and not submitted_vals:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Please answer the required question: {title_str or 'Required question'}",
                )

            grading = q_obj.get("grading") if isinstance(q_obj.get("grading"), dict) else {}
            point_val = float(grading.get("pointValue") or 0.0)
            correct_list = [
                str(a.get("value") or "").strip()
                for a in ((grading.get("correctAnswers") or {}).get("answers") or [])
                if isinstance(a, dict) and str(a.get("value") or "").strip()
            ]
            has_correct = bool(correct_list)
            is_text_q = isinstance(q_obj.get("textQuestion"), dict)
            is_paragraph = bool((q_obj.get("textQuestion") or {}).get("paragraph")) if is_text_q else False
            is_open_ended = is_text_q and (is_paragraph or not has_correct) and point_val > 0

            total_max += point_val
            auto_pts: Optional[float] = None

            if is_open_ended:
                has_unscored_open = True
            elif point_val > 0 and has_correct:
                auto_max += point_val
                cq = q_obj.get("choiceQuestion") if isinstance(q_obj.get("choiceQuestion"), dict) else {}
                is_checkbox = str(cq.get("type") or "").upper() == "CHECKBOX"
                norm_sub = {v.lower() for v in submitted_vals}
                norm_corr = {c.lower() for c in correct_list}
                if is_checkbox:
                    matched = bool(norm_sub) and norm_sub == norm_corr
                else:
                    matched = any(v in norm_corr for v in norm_sub)
                auto_pts = point_val if matched else 0.0
                auto_earned += auto_pts

            raw_answers.append(
                {
                    "question_id": qid,
                    "title": title_str or f"Question {qid}",
                    "answer_text": ", ".join(submitted_vals),
                    "max_points": point_val,
                    "auto_points": auto_pts,
                    "is_open_ended": is_open_ended,
                    "hr_points": None,
                }
            )

        for item in (form_meta.get("items") or []):
            if not isinstance(item, dict):
                continue
            item_title = str(item.get("title") or "").strip()
            if isinstance(item.get("questionItem"), dict):
                q_obj = item["questionItem"].get("question")
                if isinstance(q_obj, dict):
                    _grade_single_question(item_title, q_obj)
            elif isinstance(item.get("questionGroupItem"), dict):
                for sub_q in (item["questionGroupItem"].get("questions") or []):
                    if isinstance(sub_q, dict):
                        sub_title = str((sub_q.get("rowQuestion") or {}).get("title") or item_title).strip()
                        _grade_single_question(sub_title, sub_q)

    now = datetime.utcnow()
    response_id = f"native-{asg.id}-{secrets.token_hex(4)}"
    _apply_parsed_submission_to_assignment(
        asg,
        response_id=response_id,
        respondent_email=acct_email,
        submitted_at=now,
        raw_answers=raw_answers,
        auto_earned=auto_earned,
        auto_max=auto_max,
        total_max=total_max,
        has_unscored_open=has_unscored_open,
        scoring_source="google_forms_api",
    )

    if app_obj is not None and asg.assessment_score is not None and hasattr(app_obj, "assessment_score"):
        try:
            app_obj.assessment_score = asg.assessment_score
        except Exception:
            pass

    await db.commit()
    await db.refresh(asg)

    await _auto_advance_application_stage(
        db,
        application_id=application_id,
        target_stage="Final Interview",
        allowed_from=("Passed initial interview", "Assessment"),
        actor_email="applicant",
        reason="auto: applicant completed and submitted assessment",
        send_notification=True,
    )

    try:
        cand_name = getattr(app_obj, "candidate_name", None) or acct_email or "A candidate"
        job_title = getattr(job, "job_title", None) or f"Job #{asg.job_id}"
        await create_notification(
            db=db,
            title="Assessment Submitted",
            message=f"{cand_name} completed the assessment for '{job_title}' ({asg.status}).",
            type="assessment_submitted",
            target_role="HR",
            sender_role="CANDIDATE",
        )
    except Exception:
        pass

    return serialize_assessment_for_applicant(asg, job, candidate_email=acct_email)
