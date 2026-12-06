import os
import shutil
import time
import tempfile
from typing import Optional
from fastapi import UploadFile, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession
from app.extractors.resume_processor import process_resume
from app.models.resume import Resume
from app.schemas.resume_schema import ResumeCreate, ResumeUpdate
from app.services.notification_service import create_notification
from app.services import resume_ownership_service
from app.repositories.resume_repository import ResumeRepository
from app.utils.file_validator import (
    MAX_RESUME_FILE_BYTES,
    validate_file_content,
    validate_resume_file_size,
)

import logging
logger = logging.getLogger(__name__)


async def parse_resume_file(
    db: AsyncSession,
    file: UploadFile,
    current_user: Optional[dict] = None,
) -> dict:
    """
    Saves the uploaded file to Supabase Storage and parses it using the extractors.
    Falls back to local storage if Supabase is unavailable.
    """
    file_extension = os.path.splitext(file.filename)[1].strip('.')
    timestamp = int(time.time())
    safe_filename = f"{timestamp}_{file.filename.replace(' ', '_')}"

    # Read file bytes for validation and processing
    file_bytes = await file.read()
    await file.seek(0)  # Reset file pointer for potential local processing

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

    # Security: Content check (magic bytes) to reject disguised executables (.exe renamed to .pdf, etc.)
    is_valid, validation_err = validate_file_content(file_bytes, file.filename)
    if not is_valid:
        logger.warning(f"File content validation failed for '{file.filename}': {validation_err}")
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=validation_err
        )

    if file_extension.lower() not in ("pdf", "docx", "doc", "txt", "text"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported file format (.{file_extension or 'unknown'}). Supported resume formats are PDF, DOCX, DOC, and TXT."
        )

    # Write to a temporary file for the resume processor (it needs a file path)
    tmp_dir = tempfile.mkdtemp()
    tmp_file_path = os.path.join(tmp_dir, safe_filename)

    try:
        with open(tmp_file_path, "wb") as buffer:
            buffer.write(file_bytes)

        # Process / parse the resume from the temp file
        logger.info(f"Processing resume: {safe_filename}")
        extracted_data = process_resume(tmp_file_path, file_extension)

        if not extracted_data:
            logger.warning("process_resume returned empty data (Parsing Failed)")
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Only resume or CV documents are accepted. We could not read this file as a valid resume."
            )

        # Strict Resume-Only Gate: Reject non-resume documents BEFORE saving to storage or notifying HR
        if extracted_data.get("is_valid_resume") is False:
            validation = extracted_data.get("resume_validation") or {}
            rejection_msg = validation.get("message") or (
                "Only resume or CV documents are accepted. The uploaded file does not appear to be a valid resume."
            )
            logger.warning(
                f"Rejected non-resume upload '{file.filename}': "
                f"type={validation.get('detected_document_type')}, "
                f"reason={validation.get('reason_code')}, "
                f"score={validation.get('score')}"
            )
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=rejection_msg
            )

        logger.info(f"Successfully extracted data for {extracted_data.get('fullname', 'unknown')}")

        # Resume Ownership Validation Gate for authenticated candidates
        # (HR / Admin callers remain unrestricted so HR can upload physical resumes of applicants)
        if (
            current_user
            and (current_user.get("role") or "CANDIDATE").upper() == "CANDIDATE"
            and current_user.get("id")
        ):
            reg_user = await resume_ownership_service.get_registered_user(db, int(current_user["id"]))
            if reg_user:
                raw_text = str(extracted_data.get("raw_text") or "").strip()
                if not raw_text:
                    try:
                        from app.extractors.file.file_extractor import extract_file_content
                        raw_text = (extract_file_content(tmp_file_path, file_extension) or "").strip()
                    except Exception:
                        raw_text = ""
                ownership = await resume_ownership_service.validate_resume_ownership(
                    registered_name=getattr(reg_user, "fullname", "") or "",
                    registered_email=getattr(reg_user, "email", "") or "",
                    registered_phone=getattr(reg_user, "phone", "") or "",
                    raw_text=raw_text,
                    extracted_name=str(extracted_data.get("fullname") or "").strip(),
                    extracted_email=str(extracted_data.get("email") or "").strip(),
                    extracted_phone=str(extracted_data.get("phone") or "").strip(),
                    allow_gemini=True,
                )
                resume_ownership_service.raise_for_ownership_failure(ownership)

        # Upload to Supabase Storage
        supabase_url = None
        storage_path = None
        try:
            from app.utils.supabase_storage import upload_resume
            result = await upload_resume(
                file_bytes=file_bytes,
                original_filename=file.filename,
            )
            supabase_url = result["public_url"]
            storage_path = result["storage_path"]
            logger.info(f"Resume uploaded to Supabase: {supabase_url}")
        except Exception as e:
            logger.warning(f"Supabase upload failed, falling back to local: {e}")
            # Fallback: save locally
            upload_dir = "uploads/resumes"
            os.makedirs(upload_dir, exist_ok=True)
            permanent_path = os.path.join(upload_dir, safe_filename)
            with open(permanent_path, "wb") as f:
                f.write(file_bytes)
            supabase_url = f"/{permanent_path}"

        if extracted_data:
            extracted_data["file_url"] = supabase_url
            extracted_data["filename"] = safe_filename
            if storage_path:
                extracted_data["storage_path"] = storage_path

            # Ensure extracted profile image is uploaded to Supabase resume_images bucket
            if extracted_data.get("profile_image_url") and not extracted_data["profile_image_url"].startswith("http"):
                try:
                    local_rel_path = extracted_data["profile_image_url"].lstrip("/")
                    if os.path.exists(local_rel_path):
                        from app.utils.supabase_storage import upload_resume_image
                        with open(local_rel_path, "rb") as f_img:
                            img_bytes = f_img.read()
                        img_result = await upload_resume_image(
                            file_bytes=img_bytes,
                            original_filename=os.path.basename(local_rel_path)
                        )
                        extracted_data["profile_image_url"] = img_result["public_url"]
                        logger.info(f"Uploaded extracted resume image to Supabase: {img_result['public_url']}")
                except Exception as e_img:
                    logger.warning(f"Failed to upload extracted resume image to Supabase: {e_img}")

        # Trigger notification for HR only when uploaded by a candidate/public user
        # (skip when HR/Admin pre-parses inside Step 1 of Import Resumes)
        caller_role = (current_user.get("role") or "").upper() if isinstance(current_user, dict) else ""
        if caller_role not in ("HR", "ADMIN"):
            name = extracted_data.get("fullname", "A candidate") if extracted_data else "A candidate"
            await create_notification(
                db=db,
                title="Resume Parsed",
                message=f"{name}'s resume has been uploaded and parsed.",
                type="upload",
                target_role="HR",
                sender_role="CANDIDATE"
            )

        return extracted_data or {}

    except HTTPException:
        raise
    except Exception as e:
        import traceback
        logger.error(f"Error in parse_resume_file: {e}")
        traceback.print_exc()
        return {}
    finally:
        # Clean up temp file
        try:
            os.unlink(tmp_file_path)
            os.rmdir(tmp_dir)
        except OSError:
            pass


async def create_resume(db: AsyncSession, resume_in: ResumeCreate) -> Resume:
    """Create a new resume and trigger notification."""
    resume_data = resume_in.model_dump()
    new_resume = await ResumeRepository.create(db, resume_data)

    await create_notification(
        db=db,
        title="Resume Saved",
        message="A candidate saved their parsed resume to their profile.",
        type="upload",
        target_role="HR",
        sender_role="CANDIDATE"
    )

    return new_resume


async def get_resume(db: AsyncSession, resume_id: int) -> Resume | None:
    """Get a resume by ID."""
    return await ResumeRepository.get_by_id(db, resume_id)


async def get_resumes_by_candidate(db: AsyncSession, candidate_id: int) -> list[Resume]:
    """Get all resumes for a candidate."""
    return await ResumeRepository.get_by_candidate_id(db, candidate_id)


async def update_resume(db: AsyncSession, resume_id: int, resume_in: ResumeUpdate) -> Resume | None:
    """Update a resume."""
    resume = await ResumeRepository.get_by_id(db, resume_id)
    if not resume:
        return None

    update_data = resume_in.model_dump(exclude_unset=True)
    return await ResumeRepository.update(db, resume, update_data)


async def delete_resume(db: AsyncSession, resume_id: int) -> bool:
    """Delete a resume and its file from Supabase Storage."""
    resume = await ResumeRepository.get_by_id(db, resume_id)
    if not resume:
        return False

    # Try to delete from Supabase if the URL is a Supabase URL
    if resume.file_url and "supabase" in (resume.file_url or ""):
        try:
            from app.utils.supabase_storage import delete_resume as sb_delete
            # Extract storage path from the URL
            # URL format: https://<ref>.supabase.co/storage/v1/object/public/<bucket>/<path>
            url = resume.file_url
            bucket_marker = "/object/public/resume%20storage/"
            if bucket_marker in url:
                storage_path = url.split(bucket_marker, 1)[1].split("?")[0]
                await sb_delete(storage_path)
                logger.info(f"Deleted resume file from Supabase: {storage_path}")
        except Exception as e:
            logger.warning(f"Failed to delete resume from Supabase: {e}")

    await ResumeRepository.delete(db, resume)
    return True


import sys
resume_service = sys.modules[__name__]
