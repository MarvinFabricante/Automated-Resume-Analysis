"""
ApplicationDraft model: stores attached guest application drafts after a guest
logs in or signs up, prior to explicit review and submission.
"""

from datetime import datetime
from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Integer, String
from sqlalchemy.dialects.postgresql import JSON
from app.utils.database import Base


class ApplicationDraft(Base):
    __tablename__ = "application_drafts"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    job_id = Column(Integer, ForeignKey("job_descriptions.id", ondelete="CASCADE"), nullable=True, index=True)
    status = Column(String(32), default="DRAFT", nullable=False, index=True)  # DRAFT, SUBMITTED, DISCARDED
    flow_type = Column(String(32), default="specific_job", nullable=False)  # specific_job, general

    form_snapshot = Column(JSON, nullable=True)
    extracted_data = Column(JSON, nullable=True)
    field_sources = Column(JSON, nullable=True)
    uncertain_fields = Column(JSON, nullable=True)
    resume_file_meta = Column(JSON, nullable=True)

    followup_questions = Column(JSON, nullable=True)
    followup_answers = Column(JSON, nullable=True)

    eligibility_snapshot = Column(JSON, nullable=True)
    eligibility_evaluation_id = Column(Integer, nullable=True)
    eligibility_inputs_hash = Column(String(64), nullable=True)
    acknowledged_below_minimum = Column(Boolean, default=False, nullable=False)
    acknowledged_at = Column(DateTime, nullable=True)

    ai_consent_given = Column(Boolean, default=False, nullable=False)
    ai_consent_at = Column(DateTime, nullable=True)
    ai_consent_version = Column(String(32), nullable=True)

    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)
