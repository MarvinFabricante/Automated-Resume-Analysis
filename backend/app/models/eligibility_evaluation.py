from datetime import datetime
from sqlalchemy import Boolean, Column, DateTime, Float, ForeignKey, Integer, JSON, String
from sqlalchemy.orm import relationship
from app.utils.database import Base


class EligibilityEvaluation(Base):
    """
    Immutable audit record for every specific-job eligibility check attempt.
    - Passing evaluations supply `(id, inputs_hash)` required by the server submit gate.
    - Not-eligible attempts stay unlinked (`application_id=NULL`), never count toward the
      3-active limit, never create an HR candidate card, and are viewable in Admin audit list.
    - Pending evaluations (`status='PENDING_AI'`) are retried asynchronously by Celery
      whenever Gemini normalization was temporarily unavailable.
    """

    __tablename__ = "eligibility_evaluations"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    job_id = Column(Integer, ForeignKey("job_descriptions.id", ondelete="CASCADE"), nullable=False, index=True)
    application_id = Column(Integer, ForeignKey("job_applications.id", ondelete="SET NULL"), nullable=True, index=True)

    # Server-computed SHA-256 over canonical form_snapshot + followup_answers + job requirements
    inputs_hash = Column(String(64), nullable=False, index=True)
    attempt_number = Column(Integer, nullable=False, default=1)

    # Per-criterion deterministic results & internal score (NEVER exposed to applicants)
    per_criterion_results = Column(JSON, nullable=False, default=dict)
    internal_score = Column(Float, nullable=True)
    threshold_used = Column(Float, nullable=False, default=80.0)
    passed = Column(Boolean, nullable=False, default=False)
    status = Column(String(32), nullable=False, default="NOT_ELIGIBLE", index=True)  # PASSED | NOT_ELIGIBLE | PENDING_AI

    # Snapshots
    form_snapshot = Column(JSON, nullable=False, default=dict)
    followup_questions = Column(JSON, nullable=False, default=list)
    followup_answers = Column(JSON, nullable=False, default=list)
    areas_needing_attention = Column(JSON, nullable=False, default=list)  # plain language, NO percentages

    # Candidate contact metadata for Admin audit display even when no application exists
    candidate_name = Column(String(255), nullable=True)
    candidate_email = Column(String(255), nullable=True)

    created_at = Column(DateTime, default=datetime.utcnow, nullable=False, index=True)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)

    job = relationship("JobDescription", foreign_keys=[job_id], lazy="selectin")
