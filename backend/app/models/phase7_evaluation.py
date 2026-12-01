"""
Phase 7 Models:
- `InterviewScorecard`: 1-5 rubric ratings + notes + 0-100 converted interview score + outcome
  for `initial` (`Passed` | `Not Selected`) and `final` interviews.
- `FinalPerformanceSnapshot`: HR-only final performance score (default weights 25/35/10/30),
  storing exact `weights_used`, `effective_weights`, per-component `breakdown`, and `Pending` / `Complete` state.
- `JobOffer`: Job offer for `Selected` candidates (`Offer Sent` -> `Accepted` | `Declined` | `Expired`).
"""

from __future__ import annotations

from datetime import datetime
from sqlalchemy import Boolean, Column, DateTime, Float, ForeignKey, Integer, JSON, String, Text, UniqueConstraint

from app.utils.database import Base


class InterviewScorecard(Base):
    __tablename__ = "interview_scorecards"
    __table_args__ = (
        UniqueConstraint("application_id", "stage", name="uq_interview_scorecards_app_stage"),
    )

    id = Column(Integer, primary_key=True, index=True)
    application_id = Column(
        Integer,
        ForeignKey("job_applications.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    job_id = Column(
        Integer,
        ForeignKey("job_descriptions.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    interview_id = Column(
        Integer,
        ForeignKey("interviews.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    stage = Column(String(32), nullable=False, index=True)  # "initial" | "final"
    criteria_ratings = Column(JSON, nullable=False, default=list)
    overall_notes = Column(Text, nullable=True)
    interview_score = Column(Float, nullable=False, default=0.0)  # 0-100
    result = Column(String(32), nullable=True)  # "Passed" | "Not Selected" (initial) | "Completed" (final)
    scored_by = Column(String(255), nullable=True)
    scored_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)
    is_anonymized = Column(Boolean, default=False, nullable=False)


class FinalPerformanceSnapshot(Base):
    __tablename__ = "final_performance_snapshots"

    id = Column(Integer, primary_key=True, index=True)
    application_id = Column(
        Integer,
        ForeignKey("job_applications.id", ondelete="CASCADE"),
        nullable=False,
        unique=True,
        index=True,
    )
    job_id = Column(
        Integer,
        ForeignKey("job_descriptions.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    status = Column(String(32), nullable=False, default="Pending")  # "Complete" | "Pending"
    final_score = Column(Float, nullable=True)  # 0-100 when Complete (or when policy=renormalize_available)
    partial_score = Column(Float, nullable=False, default=0.0)  # Partial weighted sum so far
    completed_weight_pct = Column(Float, nullable=False, default=0.0)
    missing_component_policy = Column(
        String(64), nullable=False, default="renormalize_na_pending_incomplete"
    )
    weights_used = Column(JSON, nullable=False, default=dict)
    effective_weights = Column(JSON, nullable=False, default=dict)
    breakdown = Column(JSON, nullable=False, default=list)
    job_match_score = Column(Float, nullable=True)
    assessment_score = Column(Float, nullable=True)
    initial_interview_score = Column(Float, nullable=True)
    final_interview_score = Column(Float, nullable=True)
    calculated_at = Column(DateTime, default=datetime.utcnow, nullable=False)


class JobOffer(Base):
    __tablename__ = "job_offers"

    id = Column(Integer, primary_key=True, index=True)
    application_id = Column(
        Integer,
        ForeignKey("job_applications.id", ondelete="CASCADE"),
        nullable=False,
        unique=True,
        index=True,
    )
    job_id = Column(
        Integer,
        ForeignKey("job_descriptions.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    position_title = Column(String(255), nullable=False)
    salary = Column(String(255), nullable=False)
    start_date = Column(String(64), nullable=False)
    expiry_at = Column(DateTime, nullable=True, index=True)
    notes = Column(Text, nullable=True)
    offer_file_url = Column(String(1024), nullable=True)
    status = Column(String(32), nullable=False, default="Offer Sent", index=True)  # Offer Sent | Accepted | Declined | Expired
    applicant_response_note = Column(Text, nullable=True)
    sent_by = Column(String(255), nullable=True)
    sent_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    responded_at = Column(DateTime, nullable=True)
    expired_at = Column(DateTime, nullable=True)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)
    is_anonymized = Column(Boolean, default=False, nullable=False)

