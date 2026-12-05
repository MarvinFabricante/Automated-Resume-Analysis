from fastapi import APIRouter, Depends, HTTPException, status, File, UploadFile
from fastapi.responses import StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession
from typing import List, Optional
import io

from app.utils.database import get_db
from app.utils.auth import get_optional_current_user
from app.schemas.resume_schema import ResumeCreate, ResumeResponse, ResumeUpdate
from app.services import resume_service, resume_ownership_service
from app.utils.cache import cache_response, clear_cache_pattern


router = APIRouter(prefix="/resumes", tags=["Resumes"])


@router.get("/ats-template", tags=["Resumes"])
async def download_ats_resume_template():
    """
    Public endpoint: download a one-page, ATS-friendly DOCX resume template
    (single column, standard font, no tables or images, fictional placeholder content).
    """
    from app.services.ats_template_service import build_ats_friendly_resume_docx
    docx_bytes = build_ats_friendly_resume_docx()
    return StreamingResponse(
        io.BytesIO(docx_bytes),
        media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        headers={
            "Content-Disposition": 'attachment; filename="ATS_Friendly_Resume_Guide_Template.docx"'
        },
    )

@router.post("/", response_model=ResumeResponse, status_code=status.HTTP_201_CREATED)
async def create_resume(
    resume_in: ResumeCreate,
    db: AsyncSession = Depends(get_db),
    current_user: Optional[dict] = Depends(get_optional_current_user),
):
    """
    Store a new resume in the database.
    Enforces account ownership when called by an authenticated candidate.
    """
    if (
        current_user
        and (current_user.get("role") or "CANDIDATE").upper() == "CANDIDATE"
        and current_user.get("id")
    ):
        auth_uid = int(current_user["id"])
        if resume_in.candidate_id and int(resume_in.candidate_id) != auth_uid:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You can only save resumes to your own candidate account.",
            )
        reg_user = await resume_ownership_service.get_registered_user(db, auth_uid)
        parsed = resume_in.parsed_data if isinstance(resume_in.parsed_data, dict) else {}
        submitted_name = str(
            parsed.get("fullname")
            or parsed.get("full_name")
            or (parsed.get("personal") or {}).get("full_name")
            or (parsed.get("personal_info") or {}).get("full_name")
            or ""
        ).strip()
        if reg_user and submitted_name:
            name_check = await resume_ownership_service.validate_submitted_name_ownership(
                registered_name=getattr(reg_user, "fullname", "") or "",
                submitted_name=submitted_name,
                registered_email=getattr(reg_user, "email", "") or "",
                registered_phone=getattr(reg_user, "phone", "") or "",
            )
            resume_ownership_service.raise_for_ownership_failure(name_check)

    result = await resume_service.create_resume(db, resume_in)
    await clear_cache_pattern("cand_resumes*")
    await clear_cache_pattern("storage_resumes*")
    return result

@router.get("/{resume_id}", response_model=ResumeResponse)
@cache_response("resume", ttl=600)
async def get_resume(resume_id: int, db: AsyncSession = Depends(get_db)):
    """
    Retrieve a specific resume by ID.
    """
    resume = await resume_service.get_resume(db, resume_id)
    if not resume:
        raise HTTPException(status_code=404, detail="Resume not found")
    return resume

@router.get("/candidate/{candidate_id}", response_model=List[ResumeResponse])
@cache_response("cand_resumes", ttl=600)
async def get_resumes_by_candidate(candidate_id: int, db: AsyncSession = Depends(get_db)):
    """
    Retrieve all resumes for a specific candidate.
    """
    return await resume_service.get_resumes_by_candidate(db, candidate_id)

@router.put("/{resume_id}", response_model=ResumeResponse)
async def update_resume(resume_id: int, resume_in: ResumeUpdate, db: AsyncSession = Depends(get_db)):
    """
    Update an existing resume.
    """
    updated_resume = await resume_service.update_resume(db, resume_id, resume_in)
    if not updated_resume:
        raise HTTPException(status_code=404, detail="Resume not found")
    await clear_cache_pattern(f"resume:*resume_id\": {resume_id}*")
    await clear_cache_pattern("cand_resumes*")
    return updated_resume

@router.delete("/{resume_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_resume(resume_id: int, db: AsyncSession = Depends(get_db)):
    """
    Hard-deleting applicant resumes via API is prohibited. Resume files are purged automatically by the retention job.
    """
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Resumes cannot be hard-deleted via API. Files are retained for audit and purged automatically under the data retention policy.",
    )


# ── Supabase Storage Endpoints ──────────────────────────────────────


@router.post("/upload", tags=["Resumes"])
async def upload_resume_file(
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
    current_user: Optional[dict] = Depends(get_optional_current_user),
):
    """
    Upload a resume file to Supabase Storage and return the public URL.
    Does NOT parse the file — use /candidate/parse-resume for parsing.
    When called by an authenticated candidate, enforces resume ownership validation
    before uploading to storage.
    """
    file_bytes = await file.read()
    orig_filename = file.filename or ""

    from app.utils.file_validator import validate_file_content, validate_resume_file_size, MAX_RESUME_FILE_BYTES
    size_ok, size_err = validate_resume_file_size(file_bytes, MAX_RESUME_FILE_BYTES)
    if not size_ok:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE if len(file_bytes) > MAX_RESUME_FILE_BYTES else status.HTTP_400_BAD_REQUEST,
            detail=size_err,
        )

    # Security: Content check (magic bytes) to reject disguised executables (.exe renamed to .pdf, etc.)
    is_valid, validation_err = validate_file_content(file_bytes, orig_filename)
    if not is_valid:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=validation_err
        )

    import os
    file_ext = os.path.splitext(orig_filename)[1].lower().strip(".")
    if file_ext not in ("pdf", "docx", "doc", "txt", "text"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported file format (.{file_ext or 'unknown'}). Only resume files in PDF, DOCX, DOC, or TXT format are accepted."
        )

    # Strict Resume-Only Gate: Reject random non-resume PDFs/DOCX/TXT before storing
    from app.extractors.resume_validator import validate_resume_file_bytes
    is_resume, resume_check = validate_resume_file_bytes(file_bytes, orig_filename)
    if not is_resume:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=resume_check.get("message") or "Only resume or CV documents are accepted."
        )

    # Resume Ownership Gate for authenticated candidates (prevents direct API bypass)
    if (
        current_user
        and (current_user.get("role") or "CANDIDATE").upper() == "CANDIDATE"
        and current_user.get("id")
    ):
        ownership = await resume_ownership_service.validate_resume_bytes_for_user(
            db, int(current_user["id"]), file_bytes, orig_filename
        )
        resume_ownership_service.raise_for_ownership_failure(ownership)

    try:
        from app.utils.supabase_storage import upload_resume
        result = await upload_resume(
            file_bytes=file_bytes,
            original_filename=orig_filename,
        )
        response_data = {
            "message": "Resume uploaded successfully",
            "public_url": result["public_url"],
            "storage_path": result["storage_path"],
            "filename": result["filename"],
        }
        await clear_cache_pattern("storage_resumes*")
        return response_data
    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail=f"Failed to upload resume: {str(e)}"
        )


@router.get("/download/{storage_path:path}", tags=["Resumes"])
async def download_resume_file(storage_path: str):
    """
    Download a resume file from Supabase Storage.
    The storage_path should be the path within the bucket (e.g. resumes/1234_file.pdf).
    """
    try:
        from app.utils.supabase_storage import download_resume
        file_bytes = await download_resume(storage_path)

        # Determine content type from filename
        import os
        filename = os.path.basename(storage_path)
        ext = os.path.splitext(filename)[1].lower()
        mime_map = {
            ".pdf": "application/pdf",
            ".doc": "application/msword",
            ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            ".txt": "text/plain",
        }
        content_type = mime_map.get(ext, "application/octet-stream")

        return StreamingResponse(
            io.BytesIO(file_bytes),
            media_type=content_type,
            headers={
                "Content-Disposition": f'attachment; filename="{filename}"'
            },
        )
    except Exception as e:
        raise HTTPException(
            status_code=404,
            detail=f"Resume file not found: {str(e)}"
        )


@router.get("/storage/list", tags=["Resumes"])
@cache_response("storage_resumes", ttl=300)
async def list_stored_resumes():
    """
    List all resume files stored in Supabase Storage.
    """
    try:
        from app.utils.supabase_storage import list_resumes, get_public_url
        files = await list_resumes()

        result = []
        for f in files:
            file_info = {
                "name": f.get("name"),
                "id": f.get("id"),
                "created_at": f.get("created_at"),
                "updated_at": f.get("updated_at"),
                "metadata": f.get("metadata"),
            }
            # Add public URL if it's a file (has an id)
            if f.get("id"):
                file_info["public_url"] = get_public_url(f"resumes/{f['name']}")
            result.append(file_info)

        return {"files": result, "count": len(result)}
    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail=f"Failed to list resumes: {str(e)}"
        )


@router.get("/storage/profile-images/list", tags=["Resumes"])
@cache_response("storage_profile_images", ttl=300)
async def list_stored_profile_images():
    """
    List all profile images stored in Supabase Storage (bucket: profile_images, path: profiles/).
    """
    try:
        from app.utils.supabase_storage import list_profile_images, get_profile_image_url, SUPABASE_PROFILE_PATH
        files = await list_profile_images()

        result = []
        for f in files:
            file_info = {
                "name": f.get("name"),
                "id": f.get("id"),
                "created_at": f.get("created_at"),
                "updated_at": f.get("updated_at"),
                "metadata": f.get("metadata"),
            }
            if f.get("id") and f.get("name") != ".emptyFolderPlaceholder":
                file_info["public_url"] = get_profile_image_url(f"{SUPABASE_PROFILE_PATH}/{f['name']}")
                result.append(file_info)

        return {"files": result, "count": len(result)}
    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail=f"Failed to list profile images: {str(e)}"
        )


@router.get("/storage/resume-images/list", tags=["Resumes"])
@cache_response("storage_resume_images", ttl=300)
async def list_stored_resume_images():
    """
    List all resume images stored in Supabase Storage (bucket: resume_images, path: resumeimages/).
    """
    try:
        from app.utils.supabase_storage import list_resume_images, get_resume_image_url, SUPABASE_RESUME_IMAGES_PATH
        files = await list_resume_images()

        result = []
        for f in files:
            file_info = {
                "name": f.get("name"),
                "id": f.get("id"),
                "created_at": f.get("created_at"),
                "updated_at": f.get("updated_at"),
                "metadata": f.get("metadata"),
            }
            if f.get("id") and f.get("name") != ".emptyFolderPlaceholder":
                file_info["public_url"] = get_resume_image_url(f"{SUPABASE_RESUME_IMAGES_PATH}/{f['name']}")
                result.append(file_info)

        return {"files": result, "count": len(result)}
    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail=f"Failed to list resume images: {str(e)}"
        )


@router.get("/storage/profile-images/download/{storage_path:path}", tags=["Resumes"])
async def download_profile_image_file(storage_path: str):
    """
    Download a profile image file from Supabase Storage bucket profile_images.
    """
    try:
        from app.utils.supabase_storage import download_profile_image
        file_bytes = await download_profile_image(storage_path)

        import os
        filename = os.path.basename(storage_path)
        ext = os.path.splitext(filename)[1].lower()
        mime_map = {
            ".png": "image/png",
            ".jpg": "image/jpeg",
            ".jpeg": "image/jpeg",
            ".webp": "image/webp",
        }
        content_type = mime_map.get(ext, "application/octet-stream")

        return StreamingResponse(
            io.BytesIO(file_bytes),
            media_type=content_type,
            headers={"Content-Disposition": f'inline; filename="{filename}"'},
        )
    except Exception as e:
        raise HTTPException(
            status_code=404,
            detail=f"Profile image not found: {str(e)}"
        )


@router.get("/storage/resume-images/download/{storage_path:path}", tags=["Resumes"])
async def download_resume_image_file(storage_path: str):
    """
    Download a resume image file from Supabase Storage bucket resume_images.
    """
    try:
        from app.utils.supabase_storage import download_resume_image
        file_bytes = await download_resume_image(storage_path)

        import os
        filename = os.path.basename(storage_path)
        ext = os.path.splitext(filename)[1].lower()
        mime_map = {
            ".png": "image/png",
            ".jpg": "image/jpeg",
            ".jpeg": "image/jpeg",
            ".webp": "image/webp",
        }
        content_type = mime_map.get(ext, "application/octet-stream")

        return StreamingResponse(
            io.BytesIO(file_bytes),
            media_type=content_type,
            headers={"Content-Disposition": f'inline; filename="{filename}"'},
        )
    except Exception as e:
        raise HTTPException(
            status_code=404,
            detail=f"Resume image not found: {str(e)}"
        )

