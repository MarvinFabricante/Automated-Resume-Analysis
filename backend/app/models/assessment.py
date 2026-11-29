from datetime import datetime
from sqlalchemy import Boolean, Column, DateTime, Float, ForeignKey, Integer, JSON, String, Text
from sqlalchemy.orm import relationship
from app.utils.database import Base


class JobAssessment(Base):
    """
    Versioned job-specific assessment attached to a JobDescription.
    Answer keys (`correct_option_index`, `rubric`, `sample_answer`) live strictly inside
    `questions` on the server and are NEVER serialized to applicant endpoints.
    HR/Admin must approve (`is_approved=True`) before an assessment-enabled job can go Active.
    """

    __tablename__ = "job_assessments"

    id = Column(Integer, primary_key=True, index=True)
    job_id = Column(Integer, ForeignKey("job_descriptions.id", ondelete="CASCADE"), nullable=False, index=True)
    version = Column(Integer, nullable=False, default=1)
    title = Column(String(255), nullable=False, default="Job-Specific Assessment")
    instructions = Column(Text, nullable=True)
    questions = Column(JSON, nullable=False, default=list)

    time_limit_minutes = Column(Integer, nullable=False, default=30)
    passing_score = Column(Float, nullable=False, default=70.0)
    deadline_days = Column(Integer, nullable=False, default=5)

    is_approved = Column(Boolean, nullable=False, default=False)
    approved_by = Column(String(255), nullable=True)
    approved_at = Column(DateTime, nullable=True)
    generated_by_ai = Column(Boolean, nullable=False, default=False)

    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)

    job = relationship("JobDescription", foreign_keys=[job_id], lazy="selectin")


class AssessmentAttempt(Base):
    """
    Single attempt per JobApplication for a JobAssessment.
    - Multiple choice is auto-scored immediately on submit.
    - Open-ended answers receive a Gemini-suggested score (`open_suggested_scores`)
      that HR confirms or overrides (`open_confirmed_scores`).
    - No automatic rejection occurs from assessment scores.
    """

    __tablename__ = "assessment_attempts"

    id = Column(Integer, primary_key=True, index=True)
    application_id = Column(
        Integer,
        ForeignKey("job_applications.id", ondelete="CASCADE"),
        unique=True,
        nullable=False,
        index=True,
    )
    assessment_id = Column(Integer, ForeignKey("job_assessments.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)

    status = Column(String(32), nullable=False, default="SENT", index=True)  # SENT | IN_PROGRESS | SUBMITTED | REVIEWED | EXPIRED
    sent_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    sent_by = Column(String(255), nullable=True)
    deadline_at = Column(DateTime, nullable=True)
    started_at = Column(DateTime, nullable=True)
    submitted_at = Column(DateTime, nullable=True)
    honesty_confirmed_at = Column(DateTime, nullable=True)

    # Autosaved applicant answers: {question_id: {"selected_option": int | None, "text_answer": str | None, "updated_at": iso}}
    answers = Column(JSON, nullable=False, default=dict)

    # Scoring breakdown
    mcq_score = Column(Float, nullable=True)
    mcq_max = Column(Float, nullable=True)
    open_suggested_scores = Column(JSON, nullable=False, default=dict)   # {q_id: {suggested_score, max_points, rationale, confidence}}
    open_confirmed_scores = Column(JSON, nullable=False, default=dict)   # {q_id: {score, max_points, hr_comment}}
    total_score = Column(Float, nullable=True)
    total_max = Column(Float, nullable=True)
    percentage_score = Column(Float, nullable=True)

    hr_notes = Column(Text, nullable=True)
    reviewed_by = Column(String(255), nullable=True)
    reviewed_at = Column(DateTime, nullable=True)

    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)

    assessment = relationship("JobAssessment", foreign_keys=[assessment_id], lazy="selectin")
