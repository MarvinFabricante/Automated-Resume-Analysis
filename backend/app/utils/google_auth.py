import os
import json
from google.auth.transport.requests import Request
from google.oauth2.credentials import Credentials
from google_auth_oauthlib.flow import Flow
from googleapiclient.discovery import build

# Prevent oauthlib from crashing when Google's granular consent returns
# a reordered or partial subset of requested scopes.
os.environ.setdefault("OAUTHLIB_RELAX_TOKEN_SCOPE", "1")

# Candidate and standard authentication scopes: ONLY identity and basic profile.
# Completely excludes Google Calendar scopes to ensure zero calendar permissions,
# preventing conflicts with Google Cloud Console test-user restrictions.
CANDIDATE_AUTH_SCOPES = [
    'openid',
    'https://www.googleapis.com/auth/userinfo.email',
    'https://www.googleapis.com/auth/userinfo.profile'
]

# Scopes for authorized HR staff who manage interview schedules & Google Calendar events.
CALENDAR_SCOPES = [
    'openid',
    'https://www.googleapis.com/auth/userinfo.email',
    'https://www.googleapis.com/auth/userinfo.profile',
    'https://www.googleapis.com/auth/calendar',
    'https://www.googleapis.com/auth/calendar.events'
]

# Read-only Google Forms scopes for HR assessment setup & response syncing.
FORMS_SCOPES = [
    'https://www.googleapis.com/auth/forms.body.readonly',
    'https://www.googleapis.com/auth/forms.responses.readonly',
]

# Combined scopes requested when HR connects/links their Google account (Calendar + Forms).
HR_GOOGLE_SCOPES = CALENDAR_SCOPES + FORMS_SCOPES

# Legacy alias for backwards compatibility with calendar services
SCOPES = CALENDAR_SCOPES

_BACKEND_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
CREDENTIALS_FILE = os.path.join(_BACKEND_DIR, 'credentials.json')

import redis

# Multi-worker store for PKCE code_verifier, flow_type, role, and scopes, keyed by OAuth state.
# Uses Redis so any Uvicorn worker process can exchange the code, falling back to in-memory dict.
_pending_flows: dict[str, dict] = {}
_redis_sync_client = None

def _get_redis_client():
    global _redis_sync_client
    if _redis_sync_client is None:
        redis_url = os.getenv("REDIS_URL", "redis://localhost:6379/0")
        try:
            client = redis.Redis.from_url(redis_url, decode_responses=True, socket_timeout=2)
            client.ping()
            _redis_sync_client = client
        except Exception:
            _redis_sync_client = False
    return _redis_sync_client if _redis_sync_client is not False else None

def _save_pending_flow(state: str, flow_info: dict):
    _pending_flows[state] = flow_info
    client = _get_redis_client()
    if client:
        try:
            client.setex(f"oauth_flow:{state}", 900, json.dumps(flow_info))
        except Exception as e:
            print(f"Warning: Failed to cache OAuth state in Redis: {e}")

def _pop_pending_flow(state: str) -> dict:
    flow_info = None
    client = _get_redis_client()
    if client:
        try:
            raw = client.get(f"oauth_flow:{state}")
            if raw:
                client.delete(f"oauth_flow:{state}")
                flow_info = json.loads(raw)
        except Exception as e:
            print(f"Warning: Failed to retrieve OAuth state from Redis: {e}")
    if not flow_info:
        flow_info = _pending_flows.pop(state, {})
    else:
        _pending_flows.pop(state, None)
    return flow_info or {}


def _client_config():
    client_id = os.getenv("GOOGLE_CLIENT_ID")
    client_secret = os.getenv("GOOGLE_CLIENT_SECRET")
    if client_id and client_secret:
        return {
            "web": {
                "client_id": client_id,
                "client_secret": client_secret,
                "auth_uri": "https://accounts.google.com/o/oauth2/auth",
                "token_uri": "https://oauth2.googleapis.com/token",
                "redirect_uris": [],
            }
        }
    return None


def _get_redirect_uri(base_origin: str = None) -> str:
    """
    Build the Google OAuth redirect URI dynamically.
    If base_origin is provided, constructs redirect URI from it.
    Uses PUBLIC_BASE_URL (e.g. Cloudflare tunnel URL) when available,
    otherwise falls back to localhost for local development.
    The redirect goes through nginx's /api/ proxy which strips the prefix,
    so the backend sees /auth/google/callback.
    """
    if base_origin:
        clean = base_origin.rstrip("/")
        if clean.endswith(":8000"):
            return f"{clean}/auth/google/callback"
        return f"{clean}/api/auth/google/callback"

    public_url = (os.getenv("PUBLIC_BASE_URL") or os.getenv("APP_PUBLIC_URL") or "").rstrip("/")
    if public_url:
        return f"{public_url}/api/auth/google/callback"
    return os.getenv("GOOGLE_REDIRECT_URI", "http://localhost:8000/auth/google/callback")


def _create_flow(scopes: list[str], redirect_uri: str):
    config = _client_config()
    if config:
        return Flow.from_client_config(
            config,
            scopes=scopes,
            redirect_uri=redirect_uri
        )
    return Flow.from_client_secrets_file(
        CREDENTIALS_FILE,
        scopes=scopes,
        redirect_uri=redirect_uri
    )


def get_candidate_google_auth_url(
    flow_type: str = "candidate_login",
    redirect_uri: str = None,
    user_id: int = None,
    return_to: str = None,
    guest_sid: str = None,
    login_hint: str = None,
):
    """
    Generate Google OAuth URL specifically for candidate login or registration.
    Uses CANDIDATE_AUTH_SCOPES (openid, email, profile) ONLY.
    Does NOT request calendar permissions or interact with Google Calendar Console services,
    avoiding 403 access_denied / unverified app blocks for non-test users.
    """
    chosen_redirect_uri = redirect_uri or _get_redirect_uri()
    flow = _create_flow(
        scopes=CANDIDATE_AUTH_SCOPES,
        redirect_uri=chosen_redirect_uri
    )
    auth_kwargs = {
        "access_type": "online",
        "prompt": "select_account",
    }
    if login_hint and str(login_hint).strip():
        auth_kwargs["login_hint"] = str(login_hint).strip()
    auth_url, state = flow.authorization_url(**auth_kwargs)
    _save_pending_flow(state, {
        "verifier": flow.code_verifier,
        "flow_type": flow_type,
        "role": "candidate",
        "scopes": CANDIDATE_AUTH_SCOPES,
        "redirect_uri": chosen_redirect_uri,
        "user_id": user_id,
        "return_to": return_to,
        "guest_sid": guest_sid,
    })
    return auth_url, state


def _normalize_scope_list(raw_scopes) -> list[str]:
    if not raw_scopes:
        return []
    if isinstance(raw_scopes, str):
        items = raw_scopes.split()
    elif isinstance(raw_scopes, (list, tuple, set)):
        items = list(raw_scopes)
    else:
        return []
    return list(dict.fromkeys(str(s).strip() for s in items if str(s).strip()))


def _merge_refreshed_credentials_json(
    refreshed_json: str,
    original_creds_data: dict,
    fallback_refresh_token: str = None,
) -> str:
    """
    Preserve existing refresh_token, account email, and full granted scopes
    (both Calendar and Forms) whenever an access token is refreshed.
    """
    try:
        refreshed = json.loads(refreshed_json) if isinstance(refreshed_json, str) else dict(refreshed_json)
        if not isinstance(refreshed, dict):
            return refreshed_json
        orig = original_creds_data if isinstance(original_creds_data, dict) else {}
        effective_rt = (
            refreshed.get("refresh_token")
            or orig.get("refresh_token")
            or fallback_refresh_token
        )
        if effective_rt:
            refreshed["refresh_token"] = effective_rt
        effective_account = refreshed.get("account") or orig.get("account")
        if effective_account:
            refreshed["account"] = effective_account
        orig_scopes = _normalize_scope_list(orig.get("scopes"))
        new_scopes = _normalize_scope_list(refreshed.get("scopes"))
        merged_scopes = list(dict.fromkeys([*orig_scopes, *new_scopes]))
        if merged_scopes:
            refreshed["scopes"] = merged_scopes
        return json.dumps(refreshed)
    except Exception:
        return refreshed_json


def get_hr_google_auth_url(
    flow_type: str = "hr_login",
    redirect_uri: str = None,
    user_id: int = None,
    return_to: str = None,
    login_hint: str = None,
    force_consent: bool = False,
):
    """
    Generate Google OAuth URL specifically for HR staff.
    Uses HR_GOOGLE_SCOPES (Calendar + read-only Google Forms) to allow Google Calendar
    interview scheduling AND seamless Google Forms API assessment syncing.
    Avoids forcing prompt='consent' during normal sign-in so already-authorized HR
    accounts skip redundant Google confirmation checkboxes and sign straight in.
    """
    chosen_redirect_uri = redirect_uri or _get_redirect_uri()
    flow = _create_flow(
        scopes=HR_GOOGLE_SCOPES,
        redirect_uri=chosen_redirect_uri
    )
    auth_kwargs = {
        "access_type": "offline",
        "include_granted_scopes": "true",
    }
    if force_consent:
        auth_kwargs["prompt"] = "consent"
    elif not login_hint:
        auth_kwargs["prompt"] = "select_account"
    if login_hint:
        auth_kwargs["login_hint"] = login_hint
    auth_url, state = flow.authorization_url(**auth_kwargs)
    _save_pending_flow(state, {
        "verifier": flow.code_verifier,
        "flow_type": flow_type,
        "role": "hr",
        "scopes": HR_GOOGLE_SCOPES,
        "redirect_uri": chosen_redirect_uri,
        "user_id": user_id,
        "return_to": return_to,
        "login_hint": login_hint,
    })
    return auth_url, state


def get_admin_google_auth_url(
    flow_type: str = "admin_login",
    redirect_uri: str = None,
    user_id: int = None,
    return_to: str = None,
):
    """
    Generate Google OAuth URL specifically for System Administrators.
    Uses CANDIDATE_AUTH_SCOPES (identity and profile).
    """
    chosen_redirect_uri = redirect_uri or _get_redirect_uri()
    flow = _create_flow(
        scopes=CANDIDATE_AUTH_SCOPES,
        redirect_uri=chosen_redirect_uri
    )
    auth_url, state = flow.authorization_url(
        access_type='online',
        prompt='select_account'
    )
    _save_pending_flow(state, {
        "verifier": flow.code_verifier,
        "flow_type": flow_type,
        "role": "admin",
        "scopes": CANDIDATE_AUTH_SCOPES,
        "redirect_uri": chosen_redirect_uri,
        "user_id": user_id,
        "return_to": return_to,
    })
    return auth_url, state


def get_google_auth_url(
    role: str = "auto",
    flow_type: str = "login",
    redirect_uri: str = None,
    frontend_origin: str = None,
    user_id: int = None,
    return_to: str = None,
    guest_sid: str = None,
    login_hint: str = None,
):
    """
    Generate Google OAuth URL based on the requested role and flow.
    - If role is 'auto' (default for login): uses CANDIDATE_AUTH_SCOPES (identity and profile)
      so any user (Candidate, HR, Admin) can authenticate without calendar permissions
      or Google Console access_denied restrictions. Role is automatically resolved on callback.
    - If role is explicitly 'hr' or flow is 'hr_login': requests HR_GOOGLE_SCOPES for Google Calendar + Forms sync.
    - If role is explicitly 'admin': requests admin authentication scopes.
    - Candidate flows: uses CANDIDATE_AUTH_SCOPES.
    """
    norm_role = (role or "auto").strip().lower()
    norm_flow = (flow_type or "login").strip().lower()

    if norm_flow in ["candidate_register", "register"]:
        return get_candidate_google_auth_url(flow_type="candidate_register", redirect_uri=redirect_uri, user_id=user_id, return_to=return_to, guest_sid=guest_sid)
    elif norm_role == "hr" or norm_flow == "hr_login":
        return get_hr_google_auth_url(flow_type="hr_login", redirect_uri=redirect_uri, user_id=user_id, return_to=return_to, login_hint=login_hint, force_consent=False)
    elif norm_role == "admin" or norm_flow == "admin_login":
        return get_admin_google_auth_url(flow_type="admin_login", redirect_uri=redirect_uri, user_id=user_id, return_to=return_to)
    elif norm_role == "candidate":
        return get_candidate_google_auth_url(flow_type="candidate_login", redirect_uri=redirect_uri, user_id=user_id, return_to=return_to, guest_sid=guest_sid)
    else:
        # Universal login with automatic role detection
        chosen_redirect_uri = redirect_uri or _get_redirect_uri()
        flow = _create_flow(
            scopes=CANDIDATE_AUTH_SCOPES,
            redirect_uri=chosen_redirect_uri
        )
        auth_kwargs = {
            "access_type": "online",
        }
        if login_hint:
            auth_kwargs["login_hint"] = login_hint
        else:
            auth_kwargs["prompt"] = "select_account"
        auth_url, state = flow.authorization_url(**auth_kwargs)
        _save_pending_flow(state, {
            "verifier": flow.code_verifier,
            "flow_type": norm_flow,
            "role": "auto",
            "scopes": CANDIDATE_AUTH_SCOPES,
            "redirect_uri": chosen_redirect_uri,
            "user_id": user_id,
            "return_to": return_to,
            "guest_sid": guest_sid,
            "login_hint": login_hint,
        })
        return auth_url, state


def exchange_code_for_credentials(code: str, state: str):
    os.environ["OAUTHLIB_RELAX_TOKEN_SCOPE"] = "1"
    flow_info = _pop_pending_flow(state)
    redirect_uri = flow_info.get("redirect_uri") or _get_redirect_uri()
    scopes = flow_info.get("scopes", CANDIDATE_AUTH_SCOPES)
    code_verifier = flow_info.get("verifier")
    flow_type = flow_info.get("flow_type", "login")
    role = flow_info.get("role", "auto")
    user_id = flow_info.get("user_id")

    flow = _create_flow(
        scopes=scopes,
        redirect_uri=redirect_uri
    )
    if code_verifier:
        flow.code_verifier = code_verifier
    flow.fetch_token(code=code)
    creds = flow.credentials
    return creds, {
        "flow_type": flow_type,
        "role": role,
        "scopes": scopes,
        "redirect_uri": redirect_uri,
        "user_id": user_id,
        "return_to": flow_info.get("return_to"),
        "guest_sid": flow_info.get("guest_sid"),
        "login_hint": flow_info.get("login_hint"),
    }


def is_google_credentials_expired(credentials_json: str) -> bool:
    """
    Check if Google OAuth credentials have permanently expired beyond refresh capability.
    If a valid refresh_token is present, credentials can be refreshed automatically.
    """
    if not credentials_json:
        return True
    try:
        from datetime import datetime, timezone
        creds_data = json.loads(credentials_json) if isinstance(credentials_json, str) else credentials_json
        if not isinstance(creds_data, dict):
            return True
        # If refresh_token is present, credentials are not permanently expired
        if creds_data.get("refresh_token"):
            return False
        expiry_val = creds_data.get('expiry')
        if expiry_val:
            clean_exp = str(expiry_val).replace("Z", "+00:00")
            exp_dt = datetime.fromisoformat(clean_exp)
            now_dt = datetime.now(timezone.utc) if exp_dt.tzinfo else datetime.utcnow()
            return exp_dt <= now_dt
        try:
            creds = Credentials.from_authorized_user_info(creds_data, SCOPES)
        except Exception:
            token = creds_data.get("token") or creds_data.get("access_token")
            creds = Credentials(token=token, scopes=SCOPES) if token else None
        return bool(creds and creds.expired)
    except Exception:
        return True


def get_calendar_service(credentials_json: str):
    """
    Build a Google Calendar API service client.
    Automatically refreshes expired access tokens if a refresh_token is present.
    """
    if not credentials_json:
        return None, None
    try:
        creds_data = json.loads(credentials_json) if isinstance(credentials_json, str) else credentials_json
        if isinstance(creds_data, dict):
            if not creds_data.get("refresh_token") and is_google_credentials_expired(credentials_json):
                print("Google OAuth credentials invalid or expired without refresh token.")
                return None, credentials_json
            if creds_data.get("refresh_token") and not creds_data.get("client_id") and os.getenv("GOOGLE_CLIENT_ID"):
                creds_data = dict(creds_data)
                creds_data["client_id"] = os.getenv("GOOGLE_CLIENT_ID")
                creds_data["client_secret"] = os.getenv("GOOGLE_CLIENT_SECRET", "")
                creds_data.setdefault("token_uri", "https://oauth2.googleapis.com/token")
        stored_scopes = _normalize_scope_list(creds_data.get("scopes")) if isinstance(creds_data, dict) else []
        effective_scopes = stored_scopes or SCOPES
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
                creds = None

        if not creds:
            return None, credentials_json

        # Auto-refresh if access token expired and refresh_token exists
        was_refreshed = False
        if creds.expired and creds.refresh_token:
            try:
                creds.refresh(Request())
                was_refreshed = True
            except Exception as ref_err:
                print(f"Error auto-refreshing Google credentials: {ref_err}")
                return None, credentials_json

        if creds.valid:
            service = build('calendar', 'v3', credentials=creds)
            out_json = (
                _merge_refreshed_credentials_json(creds.to_json(), creds_data)
                if was_refreshed
                else creds.to_json()
            )
            return service, out_json

        print("Google OAuth credentials invalid or expired without refresh token.")
        return None, credentials_json
    except Exception as e:
        print(f"Error building calendar service: {e}")
        return None, credentials_json


def has_google_forms_scopes(credentials_json: str) -> bool:
    """Return True if stored Google OAuth credentials include read access to Google Forms body & responses."""
    if not credentials_json:
        return False
    try:
        creds_data = json.loads(credentials_json) if isinstance(credentials_json, str) else credentials_json
        if not isinstance(creds_data, dict):
            return False
        scopes = creds_data.get("scopes") or []
        if isinstance(scopes, str):
            scopes = scopes.split()
        scope_set = {str(s).strip() for s in scopes}
        has_body = (
            "https://www.googleapis.com/auth/forms.body.readonly" in scope_set
            or "https://www.googleapis.com/auth/forms.body" in scope_set
        )
        has_responses = (
            "https://www.googleapis.com/auth/forms.responses.readonly" in scope_set
        )
        return has_body and has_responses
    except Exception:
        return False


def get_forms_service_from_oauth(credentials_json: str):
    """
    Build a Google Forms API v1 service client from a user's stored Google OAuth credentials.
    Automatically refreshes expired access tokens if a refresh_token is present.
    Returns `(service, refreshed_credentials_json)`.
    Raises `RuntimeError("GOOGLE_OAUTH_EXPIRED")` if refresh fails or token is expired without refresh_token.
    """
    if not credentials_json:
        return None, None
    creds_data = json.loads(credentials_json) if isinstance(credentials_json, str) else dict(credentials_json)
    if not isinstance(creds_data, dict):
        return None, credentials_json
    if not has_google_forms_scopes(creds_data):
        return None, credentials_json
    if not creds_data.get("refresh_token") and is_google_credentials_expired(credentials_json):
        raise RuntimeError("GOOGLE_OAUTH_EXPIRED")

    if creds_data.get("refresh_token") and not creds_data.get("client_id") and os.getenv("GOOGLE_CLIENT_ID"):
        creds_data = dict(creds_data)
        creds_data["client_id"] = os.getenv("GOOGLE_CLIENT_ID")
        creds_data["client_secret"] = os.getenv("GOOGLE_CLIENT_SECRET", "")
        creds_data.setdefault("token_uri", "https://oauth2.googleapis.com/token")

    stored_scopes = creds_data.get("scopes") or FORMS_SCOPES
    try:
        creds = Credentials.from_authorized_user_info(creds_data, stored_scopes)
    except Exception:
        token = creds_data.get("token") or creds_data.get("access_token")
        if not token:
            return None, credentials_json
        creds = Credentials(
            token=token,
            refresh_token=creds_data.get("refresh_token"),
            token_uri=creds_data.get("token_uri") or "https://oauth2.googleapis.com/token",
            client_id=creds_data.get("client_id") or os.getenv("GOOGLE_CLIENT_ID"),
            client_secret=creds_data.get("client_secret") or os.getenv("GOOGLE_CLIENT_SECRET"),
            scopes=stored_scopes,
        )

    was_refreshed = False
    if creds.expired and creds.refresh_token:
        try:
            creds.refresh(Request())
            was_refreshed = True
        except Exception as ref_err:
            raise RuntimeError(f"GOOGLE_OAUTH_EXPIRED: {ref_err}") from ref_err

    if not creds.valid:
        raise RuntimeError("GOOGLE_OAUTH_EXPIRED")

    service = build("forms", "v1", credentials=creds, cache_discovery=False)
    out_json = (
        _merge_refreshed_credentials_json(creds.to_json(), creds_data)
        if was_refreshed
        else creds.to_json()
    )
    return service, out_json
