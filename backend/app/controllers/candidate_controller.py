from fastapi import APIRouter, Depends, HTTPException, status, File, UploadFile, Request
import shutil
import os
from typing import Optional
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.exc import IntegrityError

from app.utils.database import get_db
from app.utils.auth import get_optional_current_user
from app.schemas.candidate_schema import CandidateCreate, CandidateResponse, CandidateUpdate
from app.services import candidate_service, resume_service
from app.utils.limiter import limiter
from app.services import auth_service
from app.utils.cache import cache_response, clear_cache_pattern, delete_cache


router = APIRouter(prefix="/candidate", tags=["Candidates"])



@router.get("/profile/{candidate_id}", response_model=CandidateResponse)
async def get_profile(candidate_id: int, db: AsyncSession = Depends(get_db)):
    profile = await candidate_service.get_candidate_profile(db, candidate_id)
    if not profile:
        raise HTTPException(status_code=404, detail="Candidate not found")

    apps_count = 0
    interviews_count = 0
    offers_count = 0
    try:
        from app.models.job_application import JobApplication
        from app.models.interview import Interview
        from sqlalchemy import select, func, or_, and_

        cand_app_filter = JobApplication.user_id == candidate_id

        apps_res = await db.execute(
            select(func.count(JobApplication.id)).where(cand_app_filter)
        )
        apps_count = apps_res.scalar() or 0

        offers_res = await db.execute(
            select(func.count(JobApplication.id)).where(
                cand_app_filter,
                JobApplication.status.in_(["ACCEPTED", "OFFER"])
            )
        )
        offers_count = offers_res.scalar() or 0

        interviews_res = await db.execute(
            select(func.count(Interview.id))
            .join(JobApplication, Interview.job_application_id == JobApplication.id)
            .where(cand_app_filter)
        )
        interviews_count = interviews_res.scalar() or 0
    except Exception as e:
        print(f"Error computing candidate profile stats: {e}")

    data = CandidateResponse.from_orm(profile)
    data.applications_count = apps_count
    data.offers_count = offers_count
    data.interviews_count = interviews_count
    try:
        from sqlalchemy import select
        from app.models.applicant_profile import ApplicantProfile

        ap_res = await db.execute(
            select(ApplicantProfile.personal_info).where(ApplicantProfile.user_id == candidate_id)
        )
        ap_personal = ap_res.scalar_one_or_none()
        if isinstance(ap_personal, dict):
            addr = str(ap_personal.get("address") or "").strip()
            if addr:
                data.address = addr
    except Exception:
        pass
    return data

@router.put("/profile/{candidate_id}", response_model=CandidateResponse)
async def update_profile(candidate_id: int, profile_in: CandidateUpdate, db: AsyncSession = Depends(get_db)):
    try:
        updated_profile = await candidate_service.update_candidate_profile(db, candidate_id, profile_in)
        if not updated_profile:
            raise HTTPException(status_code=404, detail="Candidate not found")
        await clear_cache_pattern(f"candidate_profile:*\"candidate_id\": {candidate_id}*")
        return updated_profile
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@router.post("/upload-profile-image/{candidate_id}")
async def upload_profile_image(
    candidate_id: int,
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
):
    file_bytes = await file.read()
    image_url = None

    # 1. Upload to Supabase Storage (bucket: profile_images, path: profiles/)
    try:
        from app.utils.supabase_storage import upload_profile_image as sb_upload_profile_image
        result = await sb_upload_profile_image(
            file_bytes=file_bytes,
            original_filename=file.filename or f"candidate_{candidate_id}.png",
            user_role="candidate",
            user_id=candidate_id,
        )
        image_url = result["public_url"]
        print(f"Uploaded candidate {candidate_id} profile image to Supabase: {image_url}")
    except Exception as e:
        print(f"Supabase profile upload failed, falling back to local: {e}")
        upload_dir = "uploads/profile_images"
        if not os.path.exists(upload_dir):
            os.makedirs(upload_dir)
        file_extension = os.path.splitext(file.filename or "")[1] or ".png"
        file_name = f"candidate_{candidate_id}{file_extension}"
        file_path = os.path.join(upload_dir, file_name)
        with open(file_path, "wb") as buffer:
            buffer.write(file_bytes)
        import time
        image_url = f"/{file_path}?t={int(time.time())}"

    # Update database and clear cache
    await candidate_service.update_candidate_profile(db, candidate_id, CandidateUpdate(profile_image_url=image_url))
    await clear_cache_pattern(f"candidate_profile:*\"candidate_id\": {candidate_id}*")
    return {"image_url": image_url}


@router.post("/register", response_model=CandidateResponse, status_code=status.HTTP_200_OK)
@limiter.limit("10/minute")
async def register_candidate(
    request: Request,
    candidate_in: CandidateCreate, 
    db: AsyncSession = Depends(get_db)
):
    try:
        return await candidate_service.create_candidate_profile(db, candidate_in)
        
    except (auth_service.DeactivatedAccountExistsError, auth_service.DuplicateEmailError) as e:
        await db.rollback()
        detail = (auth_service.deactivated_account_detail(str(e))
                  if isinstance(e, auth_service.DeactivatedAccountExistsError) else str(e))
        raise HTTPException(status_code=409, detail=detail)
    except HTTPException:
        raise
    except IntegrityError as e:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="A user with this email already exists."
        )
        
    except Exception as e:
        await db.rollback()
        print(f"Registration Error: {str(e)}") 
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="An unexpected error occurred while creating your account."
        )



@router.post("/parse-resume", tags=["Candidates"])
@limiter.limit("60/minute")
async def parse_resume(
    request: Request,
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
    current_user: Optional[dict] = Depends(get_optional_current_user),
):
    """
    Parse an uploaded resume and return extracted data.
    When called by an authenticated candidate, enforces resume ownership validation
    before storing the file or notifying HR.
    """
    extracted_data = await resume_service.parse_resume_file(db, file, current_user=current_user)
    if not extracted_data:
        raise HTTPException(status_code=400, detail="Failed to parse resume or unsupported file type.")
    
    # Invalidate HR stats cache
    from app.utils.cache import invalidate_application_dashboard_caches
    await invalidate_application_dashboard_caches()
    
    return extracted_data
