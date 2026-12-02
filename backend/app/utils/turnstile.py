"""
Cloudflare Turnstile verification helper for guest upload and AI actions.
"""

from __future__ import annotations

import logging
import os
from typing import Optional

import httpx
from fastapi import HTTPException, status

logger = logging.getLogger(__name__)

DEFAULT_TURNSTILE_VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify"


def is_turnstile_enabled() -> bool:
    return bool((os.getenv("TURNSTILE_SECRET_KEY") or "").strip())


def get_turnstile_site_key() -> str:
    return (os.getenv("TURNSTILE_SITE_KEY") or "").strip()


async def verify_turnstile_token(
    token: Optional[str],
    remote_ip: Optional[str] = None,
) -> None:
    """
    Verify a Cloudflare Turnstile token when `TURNSTILE_SECRET_KEY` is configured.
    In local environments without `TURNSTILE_SECRET_KEY`, skips verification cleanly.
    """
    secret = (os.getenv("TURNSTILE_SECRET_KEY") or "").strip()
    if not secret:
        return

    clean_token = (token or "").strip()
    if not clean_token:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Please complete the security verification check and try again.",
        )

    verify_url = (os.getenv("TURNSTILE_VERIFY_URL") or DEFAULT_TURNSTILE_VERIFY_URL).strip()
    payload = {"secret": secret, "response": clean_token}
    if remote_ip:
        payload["remoteip"] = remote_ip

    try:
        async with httpx.AsyncClient(timeout=6.0) as client:
            resp = await client.post(verify_url, data=payload)
            data = resp.json() if resp.status_code == 200 else {}
    except Exception as exc:
        logger.warning("Turnstile verification request error: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Security verification service is temporarily unavailable. Please try again.",
        )

    if not isinstance(data, dict) or data.get("success") is not True:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Security verification failed or expired. Please complete the check again.",
        )
