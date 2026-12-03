from sqlalchemy import Column, Integer, String, Boolean, Enum, JSON, DateTime, Float
import enum
from app.utils.database import Base
from sqlalchemy.orm import relationship

class JobType(str, enum.Enum):
    PART_TIME = "Part-Time"
    FULL_TIME = "Full-Time"
    FREELANCE = "Freelance"
    CONTRACT = "Contract"
    INTERNSHIP = "Internship"

class JobLifecycleStatus(str, enum.Enum):
    DRAFT = "DRAFT"
    ACTIVE = "ACTIVE"
    CLOSED = "CLOSED"
    ARCHIVED = "ARCHIVED"

class JobDescription(Base):
    __tablename__ = "job_descriptions"

    id = Column(Integer, primary_key=True, index=True)
    job_id = Column(String, unique=True, index=True, nullable=False) 
    job_title = Column(String, nullable=False)
    department = Column(String, nullable=False)
    job_type = Column(Enum(JobType), nullable=False)
    location = Column(String, nullable=False)
    salary_range = Column(String)
    description = Column(String, nullable=False)
    skills_requirements = Column(String)
    education_requirements = Column(String, nullable=True)
    certifications_requirements = Column(String, nullable=True)
    experience_requirements = Column(String, nullable=True)
    is_active = Column(Boolean, default=True)
    status = Column(String, default="ACTIVE", nullable=False, index=True)  # DRAFT, ACTIVE, CLOSED, ARCHIVED
    closed_at = Column(DateTime, nullable=True)
    archived_at = Column(DateTime, nullable=True)
    # Per-job scoring priorities (fractions summing to 1.0). NULL = inherit the
    # global default weights from System Settings.
    scoring_weights = Column(JSON, nullable=True)

    # Per-job soft eligibility threshold (0-100). NULL = inherit System Configuration default (80.0).
    eligibility_threshold = Column(Float, nullable=True)
    required_documents = Column(JSON, nullable=True, default=list)
    require_resume_upload = Column(Boolean, nullable=False, default=False, server_default="false")
    max_applications = Column(Integer, nullable=True)
    closing_at = Column(DateTime, nullable=True)

    # Phase 5: Auto-close duration / cap counter / warning dedup / close handling
    posted_at = Column(DateTime, nullable=True)
    close_after_days = Column(Integer, nullable=True)
    submitted_applications_count = Column(Integer, nullable=False, default=0)
    close_non_shortlisted_action = Column(String(32), nullable=False, default="not_selected")
    closed_reason = Column(String(64), nullable=True)
    deadline_warning_sent_at = Column(DateTime, nullable=True)
    cap_warning_sent_at = Column(DateTime, nullable=True)
    close_notified_at = Column(DateTime, nullable=True)

    # Phase 6: Google Forms Assessment (optional per job)
    assessment_form_url = Column(String(1024), nullable=True)
    assessment_form_id = Column(String(256), nullable=True)
    assessment_prefill_entry = Column(String(64), nullable=True)
    assessment_deadline_days = Column(Integer, nullable=True)
    assessment_instructions = Column(String, nullable=True)
    assessment_auto_send = Column(Boolean, nullable=False, default=False)

    # Phase 7: Per-job Final Performance Score weights override ({job_match, assessment, initial_interview, final_interview} summing to 100)
    final_score_weights = Column(JSON, nullable=True)

    # Relationships
    applications = relationship("JobApplication", back_populates="job", cascade="all, delete-orphan")