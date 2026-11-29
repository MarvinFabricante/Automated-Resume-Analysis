from datetime import datetime
from sqlalchemy import Column, DateTime, ForeignKey, Integer, String, Text
from app.utils.database import Base


class JobOffer(Base):
    """
    Job Offer sent by HR after HR Decision = Selected.
    Statuses: OFFER_SENT | ACCEPTED | DECLINED | EXPIRED.
    Contract signing and onboarding happen outside the system.
    """

    __tablename__ = "job_offers"

    id = Column(Integer, primary_key=True, index=True)
    application_id = Column(
        Integer,
        ForeignKey("job_applications.id", ondelete="CASCADE"),
        unique=True,
        nullable=False,
        index=True,
    )
    position_title = Column(String(255), nullable=False)
    salary = Column(String(255), nullable=False)
    start_date = Column(String(64), nullable=False)
    expiry_date = Column(DateTime, nullable=False)
    notes = Column(Text, nullable=True)
    attachment_url = Column(String(1024), nullable=True)
    attachment_filename = Column(String(255), nullable=True)

    status = Column(String(32), nullable=False, default="OFFER_SENT", index=True)  # OFFER_SENT | ACCEPTED | DECLINED | EXPIRED
    sent_by = Column(String(255), nullable=True)
    sent_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    responded_at = Column(DateTime, nullable=True)
    applicant_note = Column(Text, nullable=True)

    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)
