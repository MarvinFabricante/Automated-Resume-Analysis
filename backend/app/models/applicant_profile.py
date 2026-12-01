from datetime import datetime
from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Integer, JSON, String
from sqlalchemy.orm import relationship
from app.utils.database import Base


class ApplicantProfile(Base):
    """
    Reusable structured applicant profile (8-step form + AI-processing consent + draft state).
    Owned by one authenticated User; consent is recorded with a UTC timestamp before any
    applicant resume or profile data is sent to Gemini.
    """

    __tablename__ = "applicant_profiles"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(
        Integer,
        ForeignKey("users.id", ondelete="CASCADE"),
        unique=True,
        nullable=False,
        index=True,
    )

    # Structured 8-step sections
    personal_info = Column(JSON, nullable=False, default=dict)
    education_entries = Column(JSON, nullable=False, default=list)
    work_experience_entries = Column(JSON, nullable=False, default=list)
    skills = Column(JSON, nullable=False, default=list)
    certifications_trainings = Column(JSON, nullable=False, default=list)
    languages = Column(JSON, nullable=False, default=list)
    availability = Column(JSON, nullable=False, default=dict)
    expected_salary = Column(JSON, nullable=True)
    documents = Column(JSON, nullable=False, default=list)

    # Field provenance & review state
    field_sources = Column(JSON, nullable=False, default=dict)  # field -> typed | filled_from_resume | confirmed
    uncertain_fields = Column(JSON, nullable=False, default=list)

    # Recorded AI-processing consent (required before sending applicant data to Gemini)
    ai_consent_given = Column(Boolean, nullable=False, default=False)
    ai_consent_at = Column(DateTime, nullable=True)
    ai_consent_version = Column(String(32), nullable=True, default="v1")

    # General application preferences & saved jobs
    notify_new_openings = Column(Boolean, nullable=False, default=False)
    saved_job_ids = Column(JSON, nullable=False, default=list)
    dismissed_tip_modals = Column(JSON, nullable=False, default=dict)

    # Draft persistence
    draft_step = Column(Integer, nullable=False, default=1)
    draft_updated_at = Column(DateTime, nullable=True)

    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)

    user = relationship("User", foreign_keys=[user_id], lazy="selectin")
