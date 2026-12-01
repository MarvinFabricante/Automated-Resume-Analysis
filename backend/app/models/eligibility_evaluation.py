from datetime import datetime
from sqlalchemy import Boolean, Column, DateTime, Float, ForeignKey, Integer, JSON, String
from sqlalchemy.orm import relationship
from app.utils.database import Base


class EligibilityEvaluation(Base):
    """
    Immutable audit record for every specific-job eligibility check attempt (Phase 3).
    - Unlimited re-checks are allowed ("Review my answers"), and every attempt is logged.
    - At or above threshold (`passed=True`): applicant may proceed directly to submit.
    - Below threshold (`passed=False`, `status='BELOW_THRESHOLD'`): applicant may still
      choose "Submit anyway", which records `acknowledged_below_minimum=True` and UTC
      `acknowledged_at` on the server BEFORE `POST /applications` accepts submission.
    - Server submit gate enforces matching `inputs_hash` + recorded acknowledgement.
    """

    __tablename__ = "eligibility_evaluations"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    job_id = Column(
        Integer,
        ForeignKey("job_descriptions.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    application_id = Column(
        Integer,
        ForeignKey("job_applications.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )

    # Server-computed SHA-256 over canonical form_snapshot + followup_answers + job requirements/weights/threshold
    inputs_hash = Column(String(64), nullable=False, index=True)
    attempt_number = Column(Integer, nullable=False, default=1)

    # Deterministic per-criterion results & internal score (NEVER exposed to applicants)
    per_criterion_results = Column(JSON, nullable=False, default=dict)
    internal_score = Column(Float, nullable=True)
    threshold_used = Column(Float, nullable=False, default=80.0)
    passed = Column(Boolean, nullable=False, default=False)
    status = Column(String(32), nullable=False, default="BELOW_THRESHOLD", index=True)  # PASSED | BELOW_THRESHOLD

    # Server-recorded acknowledgement required when submitting a below-threshold evaluation
    acknowledged_below_minimum = Column(Boolean, nullable=False, default=False)
    acknowledged_at = Column(DateTime, nullable=True)

    # Snapshots
    form_snapshot = Column(JSON, nullable=False, default=dict)
    followup_questions = Column(JSON, nullable=False, default=list)
    followup_answers = Column(JSON, nullable=False, default=list)
    areas_needing_attention = Column(JSON, nullable=False, default=list)  # plain words, NO percentages/weights

    candidate_name = Column(String(255), nullable=True)
    candidate_email = Column(String(255), nullable=True)

    created_at = Column(DateTime, default=datetime.utcnow, nullable=False, index=True)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)

    job = relationship("JobDescription", foreign_keys=[job_id], lazy="selectin")
