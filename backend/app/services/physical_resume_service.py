import os
import time
import tempfile
import logging
from typing import Optional, List, Dict, Any, Tuple
from datetime import datetime, timedelta
from fastapi import UploadFile, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func, or_, and_, desc

from app.models.physical_resume import PhysicalResume
from app.models.job_description import JobDescription
from app.models.user import User
from app.services.audit_service import record_activity
from app.services.notification_service import create_notification
from app.utils.cache import clear_cache_pattern

logger = logging.getLogger(__name__)

ALLOWED_EXTENSIONS = {".pdf", ".docx", ".doc", ".txt", ".png", ".jpg", ".jpeg", ".webp"}

def _format_size(size_bytes: Optional[int]) -> str:
    if not size_bytes:
        return "Unknown size"
    if size_bytes < 1024:
        return f"{size_bytes} B"
    elif size_bytes < 1024 * 1024:
        return f"{size_bytes / 1024:.1f} KB"
    else:
        return f"{size_bytes / (1024 * 1024):.2f} MB"

def _get_mime_type(filename: str) -> str:
    ext = os.path.splitext(filename)[1].lower()
    mime_map = {
        ".pdf": "application/pdf",
        ".doc": "application/msword",
        ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        ".txt": "text/plain",
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".webp": "image/webp",
    }
    return mime_map.get(ext, "application/octet-stream")


async def sync_physical_resume_to_job_application(
    db: AsyncSession,
    physical_resume: PhysicalResume,
    data: Optional[Dict[str, Any]] = None,
) -> Optional[Any]:
    """
    Ensure a PhysicalResume with a target_job_id has a corresponding JobApplication row
    so it appears in Applicants Directory and All Candidate Database.
    """
    if not physical_resume.target_job_id:
        return None

    data = data or {}
    parsed_data = physical_resume.parsed_data if isinstance(physical_resume.parsed_data, dict) else {}

    from app.models.job_application import JobApplication
    from app.services.job_matching_service import calculate_match_score
    from app.services.requirement_rules import clean_list_items, normalize_requirement_text

    cand_email = (physical_resume.candidate_email or "").strip() or f"imported_{physical_resume.id}@walkin.mariwasa.local"
    app_stmt = select(JobApplication).where(
        and_(
            JobApplication.job_id == physical_resume.target_job_id,
            func.lower(JobApplication.candidate_email) == cand_email.lower(),
        )
    )
    app_res = await db.execute(app_stmt)
    existing_app = app_res.scalar_one_or_none()

    extracted = parsed_data or {}
    user_skills = data.get("skills")
    if isinstance(user_skills, str):
        skills_val = clean_list_items(user_skills)
    elif isinstance(user_skills, list):
        skills_val = clean_list_items(user_skills)
    else:
        skills_val = clean_list_items(extracted.get("skills_list") or extracted.get("skills") or [])

    clean_degree = (
        normalize_requirement_text(data.get("degree"))
        or normalize_requirement_text(extracted.get("degree"))
        or normalize_requirement_text(extracted.get("highest_degree"))
    )
    clean_experience = (
        normalize_requirement_text(data.get("experience"))
        or normalize_requirement_text(extracted.get("experience"))
    )
    clean_certs_list = clean_list_items(
        extracted.get("certifications_list") or extracted.get("certifications") or []
    )
    clean_certs_str = (
        ", ".join(clean_certs_list)
        if clean_certs_list
        else normalize_requirement_text(extracted.get("certifications"))
    )

    match_profile = dict(extracted)
    match_profile["skills_list"] = skills_val
    match_profile["skills"] = ", ".join(skills_val) if isinstance(skills_val, list) else str(skills_val or "")
    match_profile["degree"] = clean_degree or ""
    if not normalize_requirement_text(match_profile.get("highest_degree")):
        match_profile["highest_degree"] = clean_degree or ""
    match_profile["experience"] = clean_experience or ""
    match_profile["certifications"] = clean_certs_str or ""

    match_res = None
    target_job_title = physical_resume.target_job_title
    try:
        job_stmt = select(JobDescription).where(JobDescription.id == physical_resume.target_job_id)
        job_res = await db.execute(job_stmt)
        target_job_obj = job_res.scalar_one_or_none()
        if target_job_obj:
            target_job_title = target_job_title or target_job_obj.job_title
            match_res = calculate_match_score(match_profile, target_job_obj)
    except Exception as m_err:
        logger.warning(f"Could not calculate match for imported resume: {m_err}")

    match_score = (
        (
            match_res.get("match_score")
            if match_res.get("match_score") is not None
            else match_res.get("match_percentage")
        )
        if match_res
        else 0.0
    )
    if match_score is None:
        match_score = 0.0

    import_origin = data.get("import_origin") or "Walk-in"
    imported_by = data.get("imported_by") or "HR"

    if existing_app:
        # Re-importing a newer resume version for the same candidate & position refreshes the application record.
        if physical_resume.candidate_name:
            existing_app.candidate_name = physical_resume.candidate_name
        if physical_resume.candidate_phone:
            existing_app.phone = physical_resume.candidate_phone
        if data.get("location") or extracted.get("location"):
            existing_app.location = data.get("location") or extracted.get("location")
        existing_app.resume_url = physical_resume.file_url
        if skills_val:
            existing_app.skills = skills_val
        if clean_degree:
            existing_app.degree = clean_degree
            existing_app.highest_educational_attainment = (
                normalize_requirement_text(extracted.get("highest_educational_attainment")) or clean_degree
            )
        if clean_certs_str:
            existing_app.certifications = clean_certs_str
            existing_app.candidate_certifications = (
                (match_res.get("candidate_certifications") if match_res else None) or clean_certs_str
            )
        if extracted.get("work_experiences"):
            existing_app.work_experiences = extracted.get("work_experiences")
        if extracted.get("total_experience_months"):
            existing_app.total_experience_months = extracted.get("total_experience_months")
        if extracted.get("education_entries"):
            existing_app.education_entries = extracted.get("education_entries")
        if match_res:
            existing_app.match_score = match_score
            existing_app.skills_score = match_res.get("skills_score")
            existing_app.experience_score = match_res.get("experience_score")
            existing_app.education_score = match_res.get("education_score")
            existing_app.certifications_score = match_res.get("certifications_score")
            existing_app.completeness_score = match_res.get("completeness_score")
            existing_app.applied_weights = match_res.get("applied_weights")
            existing_app.skills_reason = match_res.get("skills_reason")
            existing_app.experience_reason = match_res.get("experience_reason")
            existing_app.education_reason = match_res.get("education_reason")
            existing_app.certifications_reason = match_res.get("certifications_reason")
            existing_app.matched_skills = match_res.get("matched_skills") or []
            existing_app.missing_skills = match_res.get("missing_skills") or []
            existing_app.strengths = match_res.get("strengths") or []
            existing_app.weaknesses = match_res.get("weaknesses") or []
            existing_app.recommendations = match_res.get("recommendations") or []
            existing_app.requirement_evaluations = match_res.get("requirement_evaluations") or []
            existing_app.ai_summary = match_res.get("ai_summary")
        existing_app.source = "Imported"
        existing_app.import_origin = import_origin
        existing_app.imported_by = imported_by
        existing_app.updated_at = datetime.utcnow()
        await db.commit()
        await db.refresh(existing_app)
        try:
            from app.tasks import analyze_application_task
            analyze_application_task.delay(existing_app.id)
        except Exception as task_err:
            logger.warning(f"Could not enqueue analyze_application_task for updated imported app #{existing_app.id}: {task_err}")
        return existing_app

    job_app = JobApplication(
        job_id=physical_resume.target_job_id,
        candidate_name=physical_resume.candidate_name,
        candidate_email=cand_email,
        contact_email=cand_email,
        resume_email=cand_email,
        phone=physical_resume.candidate_phone,
        location=data.get("location") or extracted.get("location"),
        job_title=normalize_requirement_text(extracted.get("job_title")) or target_job_title,
        company=normalize_requirement_text(extracted.get("company")),
        relevance=clean_experience or normalize_requirement_text(extracted.get("relevance")),
        work_experiences=extracted.get("work_experiences") or [],
        total_experience_months=extracted.get("total_experience_months") or 0,
        degree=clean_degree,
        college=normalize_requirement_text(extracted.get("college") or extracted.get("institution")),
        education_entries=extracted.get("education_entries") or [],
        highest_educational_attainment=(
            normalize_requirement_text(extracted.get("highest_educational_attainment")) or clean_degree
        ),
        certifications=clean_certs_str,
        candidate_certifications=(match_res.get("candidate_certifications") if match_res else None) or clean_certs_str,
        skills=skills_val,
        relevant_experience=match_res.get("relevant_experience") if match_res else None,
        experience_gaps=match_res.get("experience_gaps") if match_res else None,
        match_score=match_score,
        skills_score=match_res.get("skills_score") if match_res else None,
        experience_score=match_res.get("experience_score") if match_res else None,
        education_score=match_res.get("education_score") if match_res else None,
        certifications_score=match_res.get("certifications_score") if match_res else None,
        completeness_score=match_res.get("completeness_score") if match_res else None,
        applied_weights=match_res.get("applied_weights") if match_res else None,
        skills_reason=match_res.get("skills_reason") if match_res else None,
        experience_reason=match_res.get("experience_reason") if match_res else None,
        education_reason=match_res.get("education_reason") if match_res else None,
        certifications_reason=match_res.get("certifications_reason") if match_res else None,
        required_degree=match_res.get("required_degree") if match_res else None,
        candidate_degree=match_res.get("candidate_degree") if match_res else None,
        required_certifications=match_res.get("required_certifications") if match_res else None,
        resume_url=physical_resume.file_url,
        matched_skills=match_res.get("matched_skills") if match_res else [],
        missing_skills=match_res.get("missing_skills") if match_res else [],
        strengths=match_res.get("strengths") if match_res else [],
        weaknesses=match_res.get("weaknesses") if match_res else [],
        recommendations=match_res.get("recommendations") if match_res else [],
        requirement_evaluations=match_res.get("requirement_evaluations") if match_res else [],
        ai_summary=match_res.get("ai_summary") if match_res else None,
        source="Imported",
        import_origin=import_origin,
        imported_by=imported_by,
        status="SUBMITTED",
        created_at=physical_resume.created_at or datetime.utcnow(),
        updated_at=datetime.utcnow(),
    )
    db.add(job_app)
    await db.commit()
    await db.refresh(job_app)
    logger.info(f"Auto-created JobApplication #{job_app.id} for imported resume #{physical_resume.id}")

    try:
        from app.services.status_management_service import record_status_history
        await record_status_history(
            db=db,
            application_id=job_app.id,
            old_status="None",
            new_status="Submitted",
            changed_by=imported_by,
            change_type="import",
            reason=f"Resume imported via {import_origin}",
            can_undo=False,
        )
    except Exception as hist_err:
        logger.warning(f"Could not record status history for imported application: {hist_err}")

    if physical_resume.target_job_id:
        try:
            from app.services.job_description_service import sync_job_submitted_count
            await sync_job_submitted_count(db, physical_resume.target_job_id)
            await db.commit()
        except Exception as cnt_err:
            logger.warning(f"Could not sync submitted count for job #{physical_resume.target_job_id}: {cnt_err}")

    try:
        from app.tasks import analyze_application_task
        analyze_application_task.delay(job_app.id)
    except Exception as task_err:
        logger.warning(f"Could not enqueue analyze_application_task for imported app #{job_app.id}: {task_err}")

    return job_app


async def store_physical_resume(
    db: AsyncSession,
    file: UploadFile,
    hr_id: Optional[int],
    data: Dict[str, Any]
) -> PhysicalResume:
    """
    Stores a physically submitted resume:
    1. Saves file to disk (uploads/physical_resumes/) & Supabase Storage (if configured).
    2. Runs resume text extraction if PDF/DOCX to index skills/data.
    3. Records physical filing details (cabinet/box, submission date, notes).
    4. Audits & sends notifications.
    """
    orig_filename = file.filename or "physical_resume.pdf"
    ext = os.path.splitext(orig_filename)[1].lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported file type '{ext}'. Allowed types: PDF, DOCX, DOC, TXT, PNG, JPG, JPEG, WEBP."
        )

    file_bytes = await file.read()
    file_size = len(file_bytes)

    from app.utils.file_validator import (
        MAX_RESUME_FILE_BYTES,
        validate_file_content,
        validate_resume_file_size,
    )
    size_ok, size_err = validate_resume_file_size(file_bytes, MAX_RESUME_FILE_BYTES)
    if not size_ok:
        raise HTTPException(
            status_code=413 if file_size > MAX_RESUME_FILE_BYTES else 400,
            detail=size_err,
        )

    # Security: Content check (magic bytes) to reject disguised executables (.exe renamed to .pdf, etc.)
    is_valid, validation_err = validate_file_content(file_bytes, orig_filename)
    if not is_valid:
        raise HTTPException(status_code=400, detail=validation_err)

    mime_type = _get_mime_type(orig_filename)
    timestamp = int(time.time())
    safe_name = f"{timestamp}_{orig_filename.replace(' ', '_')}"

    # Strict Resume-Only Gate & Auto-Parse BEFORE saving to disk/Supabase/database
    parsed_data = None
    if ext in {".pdf", ".docx", ".doc", ".txt"}:
        tmp_dir = tempfile.mkdtemp()
        tmp_path = os.path.join(tmp_dir, safe_name)
        try:
            with open(tmp_path, "wb") as tmp_f:
                tmp_f.write(file_bytes)
            from app.extractors.resume_processor import process_resume
            extracted = process_resume(tmp_path, ext.strip("."))
            if not extracted:
                raise HTTPException(
                    status_code=400,
                    detail="Only resume or CV documents are accepted. We could not read this file as a valid resume."
                )
            if extracted.get("is_valid_resume") is False:
                validation = extracted.get("resume_validation") or {}
                raise HTTPException(
                    status_code=400,
                    detail=validation.get("message") or (
                        "Only resume or CV documents are accepted. The uploaded file does not appear to be a valid resume."
                    )
                )
            parsed_data = extracted
            logger.info(f"Auto-extracted data from physical resume: {list(extracted.keys())}")
        finally:
            try:
                if os.path.exists(tmp_path):
                    os.unlink(tmp_path)
                if os.path.isdir(tmp_dir):
                    os.rmdir(tmp_dir)
            except OSError:
                pass
    else:
        # Image scan (.png/.jpg/.jpeg/.webp): verify via OCR that the scan is actually a resume
        from app.extractors.resume_validator import validate_resume_file_bytes
        is_resume_img, img_check = validate_resume_file_bytes(file_bytes, orig_filename)
        if not is_resume_img:
            raise HTTPException(
                status_code=400,
                detail=img_check.get("message") or (
                    "Only resume or CV documents are accepted. The uploaded image does not appear to be a readable resume."
                )
            )

    # 1. Save locally to uploads/physical_resumes/
    upload_dir = "uploads/physical_resumes"
    os.makedirs(upload_dir, exist_ok=True)
    local_file_path = os.path.join(upload_dir, safe_name)
    with open(local_file_path, "wb") as f:
        f.write(file_bytes)

    local_url = f"/{local_file_path}"
    file_url = local_url
    storage_path = None

    # 2. Try Supabase Storage upload if available
    try:
        from app.utils.supabase_storage import upload_resume
        sb_result = await upload_resume(
            file_bytes=file_bytes,
            original_filename=f"physical_{orig_filename}",
        )
        if sb_result and "public_url" in sb_result:
            file_url = sb_result["public_url"]
            storage_path = sb_result.get("storage_path")
            logger.info(f"Physical resume uploaded to Supabase Storage: {file_url}")
    except Exception as sb_err:
        logger.warning(f"Supabase upload skipped/failed for physical resume, using local storage: {sb_err}")

    # Resolve target job title if job_id provided
    target_job_id = data.get("target_job_id")
    target_job_title = data.get("target_job_title")
    if target_job_id and not target_job_title:
        try:
            job_stmt = select(JobDescription.job_title).where(JobDescription.id == int(target_job_id))
            job_res = await db.execute(job_stmt)
            job_row = job_res.scalar_one_or_none()
            if job_row:
                target_job_title = job_row
        except Exception as e:
            logger.warning(f"Error fetching job title for ID {target_job_id}: {e}")

    # Parse submission date
    submission_date = data.get("submission_date")
    if isinstance(submission_date, str):
        try:
            submission_date = datetime.fromisoformat(submission_date.replace("Z", "+00:00"))
        except Exception:
            submission_date = datetime.utcnow()
    elif not submission_date:
        submission_date = datetime.utcnow()

    parsed_email = ((parsed_data or {}).get("email") or "").strip() if isinstance(parsed_data, dict) else ""
    parsed_phone = ((parsed_data or {}).get("phone") or "").strip() if isinstance(parsed_data, dict) else ""

    # 4. Create PhysicalResume DB record
    physical_resume = PhysicalResume(
        hr_id=hr_id,
        candidate_name=(data.get("candidate_name") or "").strip(),
        candidate_email=(data.get("candidate_email") or "").strip() or parsed_email or None,
        candidate_phone=(data.get("candidate_phone") or "").strip() or parsed_phone or None,
        target_job_id=int(target_job_id) if target_job_id else None,
        target_job_title=target_job_title,
        physical_location=(data.get("physical_location") or "").strip() or "General HR Archive",
        submission_date=submission_date,
        filename=orig_filename,
        file_url=file_url,
        storage_path=storage_path,
        file_size=file_size,
        file_type=mime_type,
        status=data.get("status") or "RECEIVED",
        notes=(data.get("notes") or "").strip() or None,
        parsed_data=parsed_data,
        created_at=datetime.utcnow(),
        updated_at=datetime.utcnow(),
    )

    db.add(physical_resume)
    await db.commit()
    await db.refresh(physical_resume)

    # Automatically create JobApplication so imported resumes enter the screening flow (Item 3)
    if physical_resume.target_job_id:
        try:
            await sync_physical_resume_to_job_application(db, physical_resume, data=data)
        except Exception as app_create_err:
            logger.warning(f"Could not auto-create JobApplication for imported resume: {app_create_err}")

    # 5. Record activity and send notification
    try:
        await record_activity(
            db=db,
            user_id=hr_id,
            action="STORE_PHYSICAL_RESUME",
            target=f"PhysicalResume #{physical_resume.id}",
            details=f"Imported resume for {physical_resume.candidate_name}. Filing reference: {physical_resume.physical_location}"
        )
        await create_notification(
            db=db,
            title="Resume Imported",
            message=f"Resume for {physical_resume.candidate_name} ({data.get('import_origin') or 'Walk-in'}) imported and added to applicants.",
            type="physical_resume",
            target_role="HR",
            sender_role="HR"
        )
    except Exception as log_err:
        logger.warning(f"Failed to record activity or notification for physical resume: {log_err}")

    await clear_cache_pattern("physical_resumes*")
    await clear_cache_pattern("job_applications*")
    await clear_cache_pattern("applications*")
    await clear_cache_pattern("all_apps*")
    await clear_cache_pattern("job_apps*")
    await clear_cache_pattern("shortlist*")
    await clear_cache_pattern("dashboard*")
    await clear_cache_pattern("hr_*")
    try:
        from app.utils.cache import invalidate_application_dashboard_caches
        await invalidate_application_dashboard_caches()
    except Exception:
        pass
    return physical_resume


async def get_physical_resumes(
    db: AsyncSession,
    search: Optional[str] = None,
    status: Optional[str] = None,
    job_id: Optional[int] = None,
    page: int = 1,
    limit: int = 10,
) -> Dict[str, Any]:
    """
    Lists physical resumes with search, filter, and pagination.
    """
    stmt = select(PhysicalResume)

    if search:
        search_term = f"%{search.strip()}%"
        stmt = stmt.where(
            or_(
                PhysicalResume.candidate_name.ilike(search_term),
                PhysicalResume.candidate_email.ilike(search_term),
                PhysicalResume.candidate_phone.ilike(search_term),
                PhysicalResume.physical_location.ilike(search_term),
                PhysicalResume.target_job_title.ilike(search_term),
                PhysicalResume.notes.ilike(search_term),
                PhysicalResume.filename.ilike(search_term),
            )
        )

    if status and status.upper() != "ALL":
        st_up = status.upper()
        status_group_map = {
            "RECEIVED": ["RECEIVED", "SUBMITTED"],
            "SUBMITTED": ["RECEIVED", "SUBMITTED"],
            "UNDER_REVIEW": ["UNDER_REVIEW", "UNDER REVIEW"],
            "UNDER REVIEW": ["UNDER_REVIEW", "UNDER REVIEW"],
            "HIRED": ["HIRED", "SELECTED", "OFFER ACCEPTED", "OFFER SENT", "OFFER SIGNED"],
            "ARCHIVED": ["ARCHIVED", "NOT SELECTED", "WITHDRAWN", "WITHDRAWN BY APPLICANT"],
        }
        allowed_statuses = status_group_map.get(st_up, [st_up])
        stmt = stmt.where(func.upper(PhysicalResume.status).in_(allowed_statuses))

    if job_id:
        stmt = stmt.where(PhysicalResume.target_job_id == job_id)

    # Total count
    count_stmt = select(func.count()).select_from(stmt.subquery())
    total_count_res = await db.execute(count_stmt)
    total_count = total_count_res.scalar() or 0

    # Pagination
    offset = (page - 1) * limit
    stmt = stmt.order_by(desc(PhysicalResume.created_at)).offset(offset).limit(limit)

    result = await db.execute(stmt)
    items = result.scalars().all()

    # Format items
    formatted_items = []
    for item in items:
        hr_name = None
        if item.hr_staff:
            hr_name = item.hr_staff.fullname

        formatted_items.append({
            "id": item.id,
            "hr_id": item.hr_id,
            "hr_name": hr_name,
            "candidate_name": item.candidate_name,
            "candidate_email": item.candidate_email,
            "candidate_phone": item.candidate_phone,
            "target_job_id": item.target_job_id,
            "target_job_title": item.target_job_title or (item.target_job.job_title if item.target_job else None),
            "physical_location": item.physical_location,
            "submission_date": item.submission_date,
            "filename": item.filename,
            "file_url": item.file_url,
            "storage_path": item.storage_path,
            "file_size": item.file_size,
            "formatted_file_size": _format_size(item.file_size),
            "file_type": item.file_type,
            "status": item.status,
            "notes": item.notes,
            "parsed_data": item.parsed_data,
            "scan_unreadable": not bool(item.parsed_data and (item.parsed_data.get("raw_text") or item.parsed_data.get("skills") or item.parsed_data.get("skills_list"))),
            "created_at": item.created_at,
            "updated_at": item.updated_at,
        })

    total_pages = max(1, (total_count + limit - 1) // limit)

    return {
        "items": formatted_items,
        "total": total_count,
        "page": page,
        "limit": limit,
        "total_pages": total_pages,
    }


async def get_physical_resume_by_id(db: AsyncSession, resume_id: int) -> Optional[Dict[str, Any]]:
    stmt = select(PhysicalResume).where(PhysicalResume.id == resume_id)
    res = await db.execute(stmt)
    item = res.scalar_one_or_none()
    if not item:
        return None

    hr_name = item.hr_staff.fullname if item.hr_staff else None

    return {
        "id": item.id,
        "hr_id": item.hr_id,
        "hr_name": hr_name,
        "candidate_name": item.candidate_name,
        "candidate_email": item.candidate_email,
        "candidate_phone": item.candidate_phone,
        "target_job_id": item.target_job_id,
        "target_job_title": item.target_job_title or (item.target_job.job_title if item.target_job else None),
        "physical_location": item.physical_location,
        "submission_date": item.submission_date,
        "filename": item.filename,
        "file_url": item.file_url,
        "storage_path": item.storage_path,
        "file_size": item.file_size,
        "formatted_file_size": _format_size(item.file_size),
        "file_type": item.file_type,
        "status": item.status,
        "notes": item.notes,
        "parsed_data": item.parsed_data,
        "scan_unreadable": not bool(item.parsed_data and (item.parsed_data.get("raw_text") or item.parsed_data.get("skills") or item.parsed_data.get("skills_list"))),
        "created_at": item.created_at,
        "updated_at": item.updated_at,
    }


async def update_physical_resume(
    db: AsyncSession,
    resume_id: int,
    update_data: Dict[str, Any],
    hr_id: Optional[int] = None
) -> Optional[Dict[str, Any]]:
    stmt = select(PhysicalResume).where(PhysicalResume.id == resume_id)
    res = await db.execute(stmt)
    item = res.scalar_one_or_none()
    if not item:
        return None

    old_job_id = item.target_job_id
    old_email = item.candidate_email

    if "candidate_name" in update_data and update_data["candidate_name"]:
        item.candidate_name = update_data["candidate_name"].strip()
    if "candidate_email" in update_data:
        item.candidate_email = update_data["candidate_email"].strip() if update_data["candidate_email"] else None
    if "candidate_phone" in update_data:
        item.candidate_phone = update_data["candidate_phone"].strip() if update_data["candidate_phone"] else None
    if "target_job_id" in update_data:
        item.target_job_id = int(update_data["target_job_id"]) if update_data["target_job_id"] else None
    if "target_job_title" in update_data:
        item.target_job_title = update_data["target_job_title"]
    if "physical_location" in update_data and update_data["physical_location"]:
        item.physical_location = update_data["physical_location"].strip()
    if "status" in update_data and update_data["status"]:
        item.status = update_data["status"].upper()
    if "notes" in update_data:
        item.notes = update_data["notes"]
    if "submission_date" in update_data and update_data["submission_date"]:
        sd = update_data["submission_date"]
        if isinstance(sd, str):
            try:
                item.submission_date = datetime.fromisoformat(sd.replace("Z", "+00:00"))
            except Exception:
                pass
        elif isinstance(sd, datetime):
            item.submission_date = sd

    item.updated_at = datetime.utcnow()
    await db.commit()
    await db.refresh(item)

    # Sync edits to linked JobApplication (or create one if target_job_id was newly assigned)
    linked_app = None
    try:
        from app.models.job_application import JobApplication
        if item.file_url:
            app_res = await db.execute(select(JobApplication).where(JobApplication.resume_url == item.file_url))
            linked_app = app_res.scalars().first()
        if linked_app is None and old_job_id and old_email:
            app_res = await db.execute(
                select(JobApplication).where(
                    JobApplication.source == "Imported",
                    JobApplication.job_id == old_job_id,
                    or_(
                        func.lower(JobApplication.candidate_email) == old_email.strip().lower(),
                        func.lower(JobApplication.contact_email) == old_email.strip().lower(),
                    ),
                )
            )
            linked_app = app_res.scalars().first()

        if linked_app:
            if item.candidate_name:
                linked_app.candidate_name = item.candidate_name
            if item.candidate_email and not item.candidate_email.lower().endswith(".local"):
                linked_app.candidate_email = item.candidate_email
                linked_app.contact_email = item.candidate_email
            if "candidate_phone" in update_data:
                linked_app.phone = item.candidate_phone

            # Sync filing status changes back to linked JobApplication
            if "status" in update_data and item.status:
                pr_to_app_status = {
                    "RECEIVED": "SUBMITTED",
                    "SUBMITTED": "SUBMITTED",
                    "UNDER_REVIEW": "UNDER REVIEW",
                    "UNDER REVIEW": "UNDER REVIEW",
                    "SHORTLISTED": "SHORTLISTED",
                    "HIRED": "HIRED",
                    "ARCHIVED": "NOT SELECTED",
                }
                mapped_app_status = pr_to_app_status.get((item.status or "").upper())
                if mapped_app_status and (linked_app.status or "").upper() != mapped_app_status:
                    old_app_status = linked_app.status
                    linked_app.status = mapped_app_status
                    try:
                        from app.services.status_management_service import (
                            normalize_status,
                            record_status_history,
                            sync_roster_items_for_application_status,
                        )
                        await record_status_history(
                            db=db,
                            application_id=linked_app.id,
                            old_status=old_app_status,
                            new_status=mapped_app_status,
                            changed_by=str(hr_id or "HR"),
                            change_type="manual",
                            reason=f"Updated from Import Resumes filing status ({item.status})",
                            can_undo=False,
                        )
                        await sync_roster_items_for_application_status(
                            db=db,
                            application=linked_app,
                            new_norm=normalize_status(mapped_app_status),
                            actor=str(hr_id or "HR"),
                            reason=f"Updated from Import Resumes ({item.status})",
                        )
                    except Exception as st_err:
                        logger.warning(f"Could not record status sync for imported app #{linked_app.id}: {st_err}")

            job_changed = bool(item.target_job_id and item.target_job_id != linked_app.job_id)
            if job_changed:
                linked_app.job_id = item.target_job_id
                try:
                    from app.services.job_matching_service import calculate_match_score
                    from app.services.job_application_service import _resume_data_from_application
                    new_job_res = await db.execute(select(JobDescription).where(JobDescription.id == item.target_job_id))
                    new_job = new_job_res.scalar_one_or_none()
                    if new_job:
                        if not item.target_job_title:
                            item.target_job_title = new_job.job_title
                        resume_profile = _resume_data_from_application(linked_app)
                        match_res = calculate_match_score(resume_profile, new_job)
                        if match_res:
                            m_score = (
                                match_res.get("match_score")
                                if match_res.get("match_score") is not None
                                else match_res.get("match_percentage")
                            )
                            linked_app.match_score = m_score if m_score is not None else 0.0
                            linked_app.skills_score = match_res.get("skills_score")
                            linked_app.experience_score = match_res.get("experience_score")
                            linked_app.education_score = match_res.get("education_score")
                            linked_app.certifications_score = match_res.get("certifications_score")
                            linked_app.matched_skills = match_res.get("matched_skills") or []
                            linked_app.missing_skills = match_res.get("missing_skills") or []
                            linked_app.requirement_evaluations = match_res.get("requirement_evaluations") or []
                            linked_app.strengths = match_res.get("strengths") or []
                            linked_app.weaknesses = match_res.get("weaknesses") or []
                            linked_app.ai_summary = match_res.get("ai_summary")
                except Exception as m_err:
                    logger.warning(f"Could not recalculate match score after job change for app #{linked_app.id}: {m_err}")

            linked_app.updated_at = datetime.utcnow()
            await db.commit()

            if job_changed:
                try:
                    from app.services.job_description_service import sync_job_submitted_count
                    if old_job_id:
                        await sync_job_submitted_count(db, old_job_id)
                    await sync_job_submitted_count(db, item.target_job_id)
                    await db.commit()
                except Exception as cnt_err:
                    logger.warning(f"Could not sync submitted count after job change: {cnt_err}")
                try:
                    from app.tasks import analyze_application_task
                    analyze_application_task.delay(linked_app.id)
                except Exception as task_err:
                    logger.warning(f"Could not re-analyze imported app #{linked_app.id}: {task_err}")
        elif item.target_job_id:
            hr_email = "HR"
            if hr_id:
                try:
                    u_res = await db.execute(select(User.email).where(User.id == hr_id))
                    hr_email = u_res.scalar_one_or_none() or "HR"
                except Exception:
                    hr_email = "HR"
            linked_app = await sync_physical_resume_to_job_application(
                db=db,
                physical_resume=item,
                data={
                    "import_origin": "Walk-in",
                    "imported_by": hr_email,
                },
            )
    except Exception as sync_err:
        logger.warning(f"Could not sync physical resume #{item.id} edits to JobApplication: {sync_err}")

    try:
        await record_activity(
            db=db,
            user_id=hr_id,
            action="UPDATE_PHYSICAL_RESUME",
            target=f"PhysicalResume #{item.id}",
            details=f"Updated details for physical resume of {item.candidate_name} (Status: {item.status})"
        )
    except Exception:
        pass

    await clear_cache_pattern("physical_resumes*")
    await clear_cache_pattern("job_applications*")
    await clear_cache_pattern("applications*")
    await clear_cache_pattern("all_apps*")
    await clear_cache_pattern("job_apps*")
    await clear_cache_pattern("hr_*")
    await clear_cache_pattern("shortlist*")
    await clear_cache_pattern("dashboard*")
    try:
        from app.utils.cache import invalidate_application_dashboard_caches
        await invalidate_application_dashboard_caches(linked_app.id if linked_app else None)
    except Exception:
        pass
    return await get_physical_resume_by_id(db, resume_id)


async def sync_physical_resume_status_from_application(
    db: AsyncSession,
    application: Any,
    new_norm: str,
) -> None:
    """Sync JobApplication status updates back to the originating PhysicalResume row."""
    if not application:
        return

    norm_key = (new_norm or "").strip().lower()
    status_map = {
        "submitted": "SUBMITTED",
        "under review": "UNDER_REVIEW",
        "shortlisted": "SHORTLISTED",
        "interview scheduled": "SHORTLISTED",
        "interviewed": "SHORTLISTED",
        "passed initial interview": "SHORTLISTED",
        "assessment": "SHORTLISTED",
        "final interview": "SHORTLISTED",
        "selected": "HIRED",
        "offer sent": "HIRED",
        "offer signed": "HIRED",
        "offer accepted": "HIRED",
        "hired": "HIRED",
        "not selected": "ARCHIVED",
        "archived": "ARCHIVED",
        "withdrawn": "ARCHIVED",
        "withdrawn by applicant": "ARCHIVED",
    }
    target_status = status_map.get(norm_key)
    if not target_status:
        return

    conditions = []
    resume_url = getattr(application, "resume_url", None)
    if resume_url:
        conditions.append(PhysicalResume.file_url == resume_url)
    cand_email = getattr(application, "candidate_email", None) or getattr(application, "contact_email", None)
    job_id = getattr(application, "job_id", None)
    if job_id and cand_email:
        conditions.append(and_(PhysicalResume.target_job_id == job_id, PhysicalResume.candidate_email == cand_email))

    if not conditions:
        return

    res = await db.execute(select(PhysicalResume).where(or_(*conditions)))
    rows = res.scalars().all()
    if not rows:
        return

    changed = False
    for pr in rows:
        if (pr.status or "").upper() != target_status:
            pr.status = target_status
            pr.updated_at = datetime.utcnow()
            changed = True

    if changed:
        await db.commit()
        await clear_cache_pattern("physical_resumes*")


async def delete_physical_resume(db: AsyncSession, resume_id: int, hr_id: Optional[int] = None) -> bool:
    stmt = select(PhysicalResume).where(PhysicalResume.id == resume_id)
    res = await db.execute(stmt)
    item = res.scalar_one_or_none()
    if not item:
        return False

    candidate_name = item.candidate_name
    file_url = item.file_url

    # Delete local file if it exists
    if file_url and file_url.startswith("/uploads/"):
        rel_path = file_url.lstrip("/")
        if os.path.exists(rel_path):
            try:
                os.remove(rel_path)
            except Exception as e:
                logger.warning(f"Could not remove local file {rel_path}: {e}")

    # Delete Supabase storage file if present
    if item.storage_path:
        try:
            from app.utils.supabase_storage import delete_resume
            await delete_resume(item.storage_path)
        except Exception as sb_e:
            logger.debug(f"Supabase delete skipped/failed: {sb_e}")

    await db.delete(item)
    await db.commit()

    try:
        await record_activity(
            db=db,
            user_id=hr_id,
            action="DELETE_PHYSICAL_RESUME",
            target=f"PhysicalResume #{resume_id}",
            details=f"Permanently removed physical resume record for {candidate_name}"
        )
    except Exception:
        pass

    await clear_cache_pattern("physical_resumes*")
    return True


async def get_physical_resume_stats(db: AsyncSession) -> Dict[str, Any]:
    """
    Returns aggregated stats for physical resumes storage:
    total count, counts by status, received this week, received this month, top jobs.
    """
    total_res = await db.execute(select(func.count(PhysicalResume.id)))
    total_stored = total_res.scalar() or 0

    now = datetime.utcnow()
    month_ago = now - timedelta(days=30)
    week_ago = now - timedelta(days=7)

    month_res = await db.execute(
        select(func.count(PhysicalResume.id)).where(PhysicalResume.created_at >= month_ago)
    )
    received_this_month = month_res.scalar() or 0

    week_res = await db.execute(
        select(func.count(PhysicalResume.id)).where(PhysicalResume.created_at >= week_ago)
    )
    received_this_week = week_res.scalar() or 0

    # Counts by status
    status_stmt = select(PhysicalResume.status, func.count(PhysicalResume.id)).group_by(PhysicalResume.status)
    status_res = await db.execute(status_stmt)
    status_counts = {row[0]: row[1] for row in status_res.fetchall()}

    # Top positions
    jobs_stmt = (
        select(PhysicalResume.target_job_title, func.count(PhysicalResume.id))
        .where(PhysicalResume.target_job_title.isnot(None))
        .group_by(PhysicalResume.target_job_title)
        .order_by(desc(func.count(PhysicalResume.id)))
        .limit(5)
    )
    jobs_res = await db.execute(jobs_stmt)
    top_jobs = [{"job_title": row[0], "count": row[1]} for row in jobs_res.fetchall()]

    return {
        "total_stored": total_stored,
        "received_this_month": received_this_month,
        "received_this_week": received_this_week,
        "status_counts": status_counts,
        "top_departments_or_jobs": top_jobs,
    }


async def get_physical_resume_file(db: AsyncSession, resume_id: int) -> Tuple[bytes, str, str]:
    """
    Returns (file_bytes, filename, mime_type) for inline viewing or attachment downloading.
    """
    stmt = select(PhysicalResume).where(PhysicalResume.id == resume_id)
    res = await db.execute(stmt)
    item = res.scalar_one_or_none()
    if not item:
        raise HTTPException(status_code=404, detail="Physical resume not found")

    filename = item.filename
    mime_type = item.file_type or _get_mime_type(filename)

    # 1. Check local file path
    if item.file_url and not item.file_url.startswith("http"):
        local_path = item.file_url.split("?")[0].lstrip("/")
        for candidate_path in (local_path, os.path.join(os.getcwd(), local_path)):
            if os.path.isfile(candidate_path):
                with open(candidate_path, "rb") as f:
                    return f.read(), filename, mime_type

    # 2. Check Supabase download if storage_path is recorded
    if item.storage_path:
        try:
            from app.utils.supabase_storage import download_resume
            file_bytes = await download_resume(item.storage_path)
            if file_bytes:
                return file_bytes, filename, mime_type
        except Exception as e:
            logger.warning(f"Could not download from Supabase: {e}")

    # 3. Check public URL HTTP fetch as fallback
    if item.file_url and item.file_url.startswith("http"):
        try:
            import urllib.request
            req = urllib.request.Request(item.file_url, headers={"User-Agent": "MariwasaARAS/1.0"})
            with urllib.request.urlopen(req, timeout=20) as resp:
                return resp.read(), filename, mime_type
        except Exception as e:
            logger.warning(f"HTTP fallback download failed: {e}")

    raise HTTPException(status_code=404, detail="Physical resume document file could not be retrieved.")
