import sys
from sqlalchemy.ext.asyncio import AsyncSession
from app.schemas.candidate_schema import CandidateCreate, CandidateUpdate
from app.repositories.candidate_repository import CandidateRepository
from app.services.notification_service import create_notification


async def get_candidate_profile(db: AsyncSession, candidate_id: int):
    """
    Fetches a candidate profile by ID.
    """
    return await CandidateRepository.get_by_id(db, candidate_id)


async def update_candidate_profile(db: AsyncSession, candidate_id: int, candidate_update: CandidateUpdate):
    """
    Updates an existing candidate profile.
    """
    candidate = await CandidateRepository.get_by_id(db, candidate_id)

    if not candidate:
        return None

    update_data = candidate_update.dict(exclude_unset=True)
    # Profile/resume review must never change the login identity.
    update_data.pop("email", None)
    incoming_address = update_data.pop("address", None)
    has_address_update = "address" in candidate_update.model_fields_set

    updated = await CandidateRepository.update(db, candidate, update_data)

    # Real-time sync of Account Settings changes into the reusable ApplicantProfile form
    synced_address = None
    try:
        from datetime import datetime
        from sqlalchemy import select
        from app.models.applicant_profile import ApplicantProfile
        from app.services import consent_service

        prof_res = await db.execute(
            select(ApplicantProfile).where(ApplicantProfile.user_id == candidate_id)
        )
        profile = prof_res.scalar_one_or_none()
        if profile is None and has_address_update:
            profile = await consent_service.get_or_create_applicant_profile(db, candidate_id)

        if profile:
            personal = dict(profile.personal_info or {})
            changed = False
            if "fullname" in update_data and str(update_data["fullname"] or "").strip():
                personal["full_name"] = str(update_data["fullname"]).strip()
                changed = True
            if "phone" in update_data and update_data["phone"] is not None:
                personal["phone"] = str(update_data["phone"]).strip()
                changed = True
            if "location" in update_data and update_data["location"] is not None:
                personal["location"] = str(update_data["location"]).strip()
                changed = True
            if has_address_update:
                personal["address"] = str(incoming_address or "").strip()
                changed = True
            if "bio" in update_data and update_data["bio"] is not None:
                personal["summary"] = str(update_data["bio"]).strip()
                changed = True
            if changed:
                profile.personal_info = personal
                profile.updated_at = datetime.utcnow()
                await db.commit()
            synced_address = str(personal.get("address") or "").strip() or None
    except Exception:
        pass

    setattr(updated, "address", synced_address)
    return updated


async def create_candidate_profile(db: AsyncSession, candidate_in: CandidateCreate):
    """
    Creates a new Candidate profile.
    SQLAlchemy handles the polymorphic 'users' table entry automatically.
    """
    from app.services.auth_service import register_user
    new_candidate = await register_user(
        db, candidate_in.email, candidate_in.password, "CANDIDATE", candidate_in.fullname,
        candidate_fields={"resume_url": candidate_in.resume_url, "experience_years": candidate_in.experience_years or 0},
    )

    # Trigger notification for HR and Admin
    await create_notification(
        db=db,
        title="New Candidate Registration",
        message=f"{new_candidate.fullname} has joined the platform.",
        type="registration",
        target_role="HR",
        sender_role="CANDIDATE"
    )

    return new_candidate


candidate_service = sys.modules[__name__]
