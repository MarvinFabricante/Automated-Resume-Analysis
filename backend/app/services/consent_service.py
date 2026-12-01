"""
Applicant AI-Processing Consent Persistence Service (Phase 1)
-------------------------------------------------------------
Stores and verifies explicit applicant consent (with UTC timestamp and version)
in `applicant_profiles` BEFORE any applicant resume or profile data is sent to Gemini.
"""

from __future__ import annotations

from datetime import datetime
from typing import Any, Dict

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.applicant_profile import ApplicantProfile
from app.models.user import User


async def get_or_create_applicant_profile(db: AsyncSession, user_id: int) -> ApplicantProfile:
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
        ai_consent_at=None,
        ai_consent_version="v1",
        notify_new_openings=False,
        saved_job_ids=[],
        dismissed_tip_modals={},
        draft_step=1,
    )
    db.add(profile)
    await db.commit()
    await db.refresh(profile)
    return profile


async def get_applicant_consent(db: AsyncSession, user_id: int) -> Dict[str, Any]:
    res = await db.execute(select(ApplicantProfile).where(ApplicantProfile.user_id == user_id))
    profile = res.scalar_one_or_none()
    if not profile:
        return {
            "user_id": int(user_id),
            "ai_consent_given": False,
            "ai_consent_at": None,
            "ai_consent_version": "v1",
        }
    return {
        "user_id": int(profile.user_id),
        "ai_consent_given": bool(profile.ai_consent_given),
        "ai_consent_at": profile.ai_consent_at,
        "ai_consent_version": profile.ai_consent_version or "v1",
    }


async def record_applicant_consent(
    db: AsyncSession,
    user_id: int,
    *,
    consent_given: bool,
    version: str = "v1",
) -> Dict[str, Any]:
    profile = await get_or_create_applicant_profile(db, user_id)
    profile.ai_consent_given = bool(consent_given)
    profile.ai_consent_at = datetime.utcnow() if consent_given else None
    profile.ai_consent_version = (version or "v1").strip()[:32] or "v1"
    await db.commit()
    await db.refresh(profile)
    return {
        "user_id": int(profile.user_id),
        "ai_consent_given": bool(profile.ai_consent_given),
        "ai_consent_at": profile.ai_consent_at,
        "ai_consent_version": profile.ai_consent_version or "v1",
    }
