"""
Phase 6 Models: Google Forms Assessment Assignments & HR Review Queue (Duplicates / Unmatched).
Stored under the same retention & anonymization rules as applications (personal answers/emails
are scrubbed on anonymization while statistical 0–100 `assessment_score` and timestamps are kept).
"""

from __future__ import annotations

from datetime import datetime
from sqlalchemy import Boolean, Column, DateTime, Float, ForeignKey, Integer, JSON, String, Text
from app.utils.database import Base


class AssessmentAssignment(Base):
    __tablename__ = "assessment_assignments"

    id = Column(Integer, primary_key=True, index=True)
    application_id = Column(
        Integer,
        ForeignKey("job_applications.id", ondelete="CASCADE"),
        unique=True,
        nullable=False,
        index=True,
    )
    job_id = Column(
        Integer,
        ForeignKey("job_descriptions.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    user_id = Column(
        Integer,
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )

    # Unique application code matched against Google Form short-answer "Application code"
    application_code = Column(String(64), unique=True, nullable=False, index=True)

    # Snapshot of Google Form responder URL, optional form ID, instructions & deadline
    form_url = Column(String(1024), nullable=False)
    form_id = Column(String(256), nullable=True)
    prefill_entry = Column(String(64), nullable=True)
    instructions = Column(Text, nullable=True)
    deadline_at = Column(DateTime, nullable=True)

    # Lifecycle status: Assigned -> In progress -> Submitted -> Scored
    status = Column(String(32), nullable=False, default="Assigned", index=True)

    assigned_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    assigned_by = Column(String(255), nullable=True)
    started_at = Column(DateTime, nullable=True)
    applicant_submitted_at = Column(DateTime, nullable=True)
    synced_at = Column(DateTime, nullable=True)
    scored_at = Column(DateTime, nullable=True)
    reminder_sent_at = Column(DateTime, nullable=True)
    expired_notified_at = Column(DateTime, nullable=True)

    # Matched first valid response metadata & answers (HR ONLY — never sent to applicants; scrubbed on retention)
    matched_response_id = Column(String(256), nullable=True, index=True)
    respondent_email = Column(String(255), nullable=True)
    raw_answers = Column(JSON, nullable=True, default=list)
    has_unscored_open_ended = Column(Boolean, nullable=False, default=False)

    # Quiz & total points + normalized 0–100 score (HR ONLY — never shown to applicants)
    auto_earned_points = Column(Float, nullable=True)
    auto_max_points = Column(Float, nullable=True)
    total_earned_points = Column(Float, nullable=True)
    total_max_points = Column(Float, nullable=True)
    assessment_score = Column(Float, nullable=True)  # 0.0 - 100.0
    scoring_source = Column(String(64), nullable=True)  # google_forms_api | csv_import | manual_hr
    hr_notes = Column(Text, nullable=True)
    scored_by = Column(String(255), nullable=True)
    last_sync_error = Column(Text, nullable=True)

    # Retention & anonymization flag
    is_anonymized = Column(Boolean, nullable=False, default=False)


class AssessmentReviewItem(Base):
    """HR review list for duplicate or unmatched Google Form / CSV assessment responses."""

    __tablename__ = "assessment_review_items"

    id = Column(Integer, primary_key=True, index=True)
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
    response_id = Column(String(256), nullable=False, index=True)
    submitted_code = Column(String(128), nullable=True)
    respondent_email = Column(String(255), nullable=True)
    submitted_at = Column(DateTime, nullable=True)
    issue_type = Column(String(32), nullable=False, index=True)  # duplicate | unmatched
    raw_payload = Column(JSON, nullable=True)

    resolved = Column(Boolean, nullable=False, default=False)
    resolution_note = Column(Text, nullable=True)
    resolved_by = Column(String(255), nullable=True)
    resolved_at = Column(DateTime, nullable=True)
    is_anonymized = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
