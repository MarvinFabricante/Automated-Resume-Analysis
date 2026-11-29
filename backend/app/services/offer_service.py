"""
Job Offer Service (Phase 6)
---------------------------
- HR creates and sends a formal Job Offer ONLY after HR Decision = Selected
- Fields: position, salary, start date, expiry date, notes, optional file attachment
- Applicant views offer and can Accept or Decline
- Statuses: OFFER_SENT | ACCEPTED | DECLINED | EXPIRED
- Contract signing and onboarding happen outside the system
"""

from __future__ import annotations

from datetime import datetime
from typing import Any, Dict, Optional

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.job_application import JobApplication
from app.models.job_offer import JobOffer
from app.services.notification_service import create_notification
from app.services.status_management_service import normalize_status, transition_application_status


def _serialize_offer(offer: JobOffer) -> Dict[str, Any]:
    return {
        "id": offer.id,
        "application_id": offer.application_id,
        "position_title": offer.position_title,
        "salary": offer.salary,
        "start_date": offer.start_date,
        "expiry_date": offer.expiry_date.isoformat() if offer.expiry_date else None,
        "notes": offer.notes or "",
        "attachment_url": offer.attachment_url,
        "attachment_filename": offer.attachment_filename,
        "status": offer.status,
        "sent_by": offer.sent_by,
        "sent_at": offer.sent_at.isoformat() if offer.sent_at else None,
        "responded_at": offer.responded_at.isoformat() if offer.responded_at else None,
        "applicant_note": offer.applicant_note or "",
        "onboarding_note": "Contract signing and onboarding will be coordinated with HR outside the system after you accept.",
    }


async def send_job_offer(
    db: AsyncSession,
    application_id: int,
    payload: Dict[str, Any],
    actor_email: str,
) -> Dict[str, Any]:
    app_res = await db.execute(select(JobApplication).where(JobApplication.id == application_id))
    app = app_res.scalar_one_or_none()
    if not app:
        raise HTTPException(status_code=404, detail="Application not found.")

    norm_st = normalize_status(app.status)
    if (getattr(app, "hr_decision", None) or "").upper() != "SELECTED" and norm_st not in ("Selected", "Offer Sent"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="A job offer can only be sent after HR marks the applicant as Selected.",
        )

    expiry = payload["expiry_date"]
    if isinstance(expiry, datetime) and expiry.tzinfo is not None:
        expiry = expiry.replace(tzinfo=None)

    existing_res = await db.execute(select(JobOffer).where(JobOffer.application_id == application_id))
    offer = existing_res.scalar_one_or_none()
    if offer:
        if offer.status in ("ACCEPTED", "DECLINED"):
            raise HTTPException(status_code=400, detail=f"Cannot modify offer once it is already {offer.status}.")
        offer.position_title = payload["position_title"]
        offer.salary = payload["salary"]
        offer.start_date = payload["start_date"]
        offer.expiry_date = expiry
        offer.notes = payload.get("notes")
        offer.attachment_url = payload.get("attachment_url") or offer.attachment_url
        offer.attachment_filename = payload.get("attachment_filename") or offer.attachment_filename
        offer.status = "OFFER_SENT"
        offer.sent_by = actor_email
        offer.sent_at = datetime.utcnow()
        offer.updated_at = datetime.utcnow()
    else:
        offer = JobOffer(
            application_id=application_id,
            position_title=payload["position_title"],
            salary=payload["salary"],
            start_date=payload["start_date"],
            expiry_date=expiry,
            notes=payload.get("notes"),
            attachment_url=payload.get("attachment_url"),
            attachment_filename=payload.get("attachment_filename"),
            status="OFFER_SENT",
            sent_by=actor_email,
            sent_at=datetime.utcnow(),
        )
        db.add(offer)

    await transition_application_status(
        db=db,
        application=app,
        new_status="Offer Sent",
        changed_by=actor_email,
        change_type="manual",
        reason=f"Formal job offer sent for {payload['position_title']}.",
        send_notification=True,
        send_email=True,
    )
    await db.refresh(offer)
    return _serialize_offer(offer)


async def get_job_offer(db: AsyncSession, application_id: int) -> Optional[Dict[str, Any]]:
    res = await db.execute(select(JobOffer).where(JobOffer.application_id == application_id))
    offer = res.scalar_one_or_none()
    if not offer:
        return None

    # Auto-expire if past expiry_date while OFFER_SENT
    if offer.status == "OFFER_SENT" and offer.expiry_date and datetime.utcnow() > offer.expiry_date:
        offer.status = "EXPIRED"
        offer.updated_at = datetime.utcnow()
        app_res = await db.execute(select(JobApplication).where(JobApplication.id == application_id))
        app = app_res.scalar_one_or_none()
        if app:
            await transition_application_status(
                db=db,
                application=app,
                new_status="Offer Expired",
                changed_by="SYSTEM",
                change_type="auto",
                reason="Job offer passed its expiry date without response.",
                send_notification=True,
                send_email=False,
            )
        else:
            await db.commit()
        await db.refresh(offer)

    return _serialize_offer(offer)


async def respond_to_job_offer(
    db: AsyncSession,
    application_id: int,
    user_id: int,
    action: str,
    applicant_note: Optional[str] = None,
) -> Dict[str, Any]:
    app_res = await db.execute(select(JobApplication).where(JobApplication.id == application_id))
    app = app_res.scalar_one_or_none()
    if not app:
        raise HTTPException(status_code=404, detail="Application not found.")
    if app.user_id is not None and int(app.user_id) != int(user_id):
        raise HTTPException(status_code=403, detail="You cannot respond to another applicant's offer.")

    offer_res = await db.execute(select(JobOffer).where(JobOffer.application_id == application_id))
    offer = offer_res.scalar_one_or_none()
    if not offer:
        raise HTTPException(status_code=404, detail="No job offer found for this application.")

    if offer.status == "OFFER_SENT" and offer.expiry_date and datetime.utcnow() > offer.expiry_date:
        offer.status = "EXPIRED"
        await db.commit()
        raise HTTPException(status_code=400, detail="This job offer has expired.")

    if offer.status != "OFFER_SENT":
        raise HTTPException(status_code=400, detail=f"This offer has already been marked as {offer.status}.")

    act = action.strip().upper()
    if act == "ACCEPT":
        offer.status = "ACCEPTED"
        new_app_status = "Offer Accepted"
        notif_title = f"Offer Accepted: {offer.position_title}"
        notif_msg = f"{app.candidate_name} accepted the job offer for {offer.position_title}. Proceed with contract signing and onboarding outside the system."
    elif act == "DECLINE":
        offer.status = "DECLINED"
        new_app_status = "Offer Declined"
        notif_title = f"Offer Declined: {offer.position_title}"
        notif_msg = f"{app.candidate_name} declined the job offer for {offer.position_title}."
    else:
        raise HTTPException(status_code=400, detail="Action must be ACCEPT or DECLINE.")

    offer.responded_at = datetime.utcnow()
    offer.applicant_note = applicant_note
    offer.updated_at = datetime.utcnow()

    await transition_application_status(
        db=db,
        application=app,
        new_status=new_app_status,
        changed_by=app.candidate_email or "CANDIDATE",
        change_type="manual",
        reason=applicant_note or f"Applicant {offer.status.lower()} the job offer.",
        send_notification=True,
        send_email=True,
    )

    try:
        for role_target in ("HR", "ADMIN"):
            await create_notification(
                db=db,
                title=notif_title,
                message=notif_msg,
                type="offer",
                target_role=role_target,
                sender_role="CANDIDATE",
            )
    except Exception:
        pass

    await db.refresh(offer)
    return _serialize_offer(offer)
