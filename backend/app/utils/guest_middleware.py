"""
Server-side Guest Role Permission Matrix Middleware.

When a request carries a guest session cookie (`mariwasa_guest_sid`) and does NOT
carry an authenticated `Authorization: Bearer ...` header, only explicitly permitted
guest endpoints are allowed. All other endpoints return HTTP 403 Forbidden.
"""

from __future__ import annotations

import re
from fastapi import Request
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware

from app.services.guest_session_service import GUEST_COOKIE_NAME

_JOB_DETAIL_RE = re.compile(r"^/jobs/[^/]+/?$")


def is_guest_allowed_request(method: str, path: str) -> bool:
    m = (method or "GET").upper()
    p = path or "/"

    if m == "OPTIONS":
        return True

    # Guest flow endpoints (authenticated attach/draft routes inside /guest/* enforce JWT via Depends)
    if p == "/guest" or p.startswith("/guest/"):
        return True

    # Authentication endpoints (so guest can sign in, register via OTP, or complete Google OAuth)
    if p == "/auth" or p.startswith("/auth/"):
        return True

    # Public read-only endpoints allowed for guests
    if m == "GET":
        if p in (
            "/",
            "/health",
            "/jobs",
            "/jobs/",
            "/system-config/resume-tips",
            "/system-config/resume-tips/template",
        ):
            return True
        if _JOB_DETAIL_RE.match(p):
            return True

    return False


class GuestPermissionMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        guest_sid = request.cookies.get(GUEST_COOKIE_NAME)
        auth_header = (request.headers.get("authorization") or "").strip()

        # If caller has a guest cookie and no Bearer token, enforce the guest allow-list strictly.
        if guest_sid and not auth_header.lower().startswith("bearer "):
            if not is_guest_allowed_request(request.method, request.url.path):
                return JSONResponse(
                    status_code=403,
                    content={
                        "detail": "Guest sessions cannot access this resource. Please sign in or create an account to continue.",
                        "code": "GUEST_FORBIDDEN",
                    },
                )

        return await call_next(request)
