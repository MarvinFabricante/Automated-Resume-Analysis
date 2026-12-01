from sqlalchemy import Column, Integer, String, Text, ForeignKey, DateTime, Boolean
from sqlalchemy.dialects.postgresql import JSON, DOUBLE_PRECISION
from sqlalchemy.orm import relationship
from datetime import datetime
from typing import TYPE_CHECKING
from app.utils.database import Base

if TYPE_CHECKING:
    from app.models.job_description import JobDescription

class JobApplication(Base):
    __tablename__ = "job_applications"

    id = Column(Integer, primary_key=True, index=True)
    job_id = Column(Integer, ForeignKey("job_descriptions.id"), nullable=False, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    
    # Candidate details
    candidate_name = Column(String, nullable=False)
    candidate_email = Column(String, nullable=False, index=True)
    resume_email = Column(String, nullable=True)
    contact_email = Column(String, nullable=True)
    phone = Column(String, nullable=True)
    location = Column(String, nullable=True)

    @property
    def applicant_id(self):
        return self.user_id
    
    # Parsed resume and form data
    job_title = Column(String, nullable=True)
    company = Column(String, nullable=True)
    relevance = Column(String, nullable=True)
    degree = Column(String, nullable=True)
    college = Column(String, nullable=True)
    certifications = Column(String, nullable=True)
    skills = Column(JSON, nullable=True)
    match_score = Column(DOUBLE_PRECISION, nullable=True, index=True) # Percentage score 0-100
    skills_score = Column(DOUBLE_PRECISION, nullable=True)
    experience_score = Column(DOUBLE_PRECISION, nullable=True)
    education_score = Column(DOUBLE_PRECISION, nullable=True)
    certifications_score = Column(DOUBLE_PRECISION, nullable=True)
    profile_image_url = Column(String, nullable=True)
    resume_url = Column(String, nullable=True)
    
    # Interpretation / Reasoning
    skills_reason = Column(String, nullable=True)
    experience_reason = Column(String, nullable=True)
    education_reason = Column(String, nullable=True)
    certifications_reason = Column(String, nullable=True)
    
    # Detailed ATS Breakdown
    matched_skills = Column(JSON, nullable=True)
    missing_skills = Column(JSON, nullable=True)
    clarification_responses = Column(JSON, nullable=True)
    requirement_evaluations = Column(JSON, nullable=True)
    relevant_experience = Column(String, nullable=True)
    experience_gaps = Column(String, nullable=True)
    work_experiences = Column(JSON, nullable=True)
    total_experience_months = Column(Integer, nullable=True)
    education_entries = Column(JSON, nullable=True)
    highest_educational_attainment = Column(String, nullable=True)
    required_degree = Column(String, nullable=True)
    candidate_degree = Column(String, nullable=True)
    required_certifications = Column(String, nullable=True)
    candidate_certifications = Column(String, nullable=True)
    recommendations = Column(JSON, nullable=True)
    ai_summary = Column(String, nullable=True)
    strengths = Column(JSON, nullable=True)
    weaknesses = Column(JSON, nullable=True)
    ai_powered = Column(Boolean, default=False)
    
    # Thesis Documentation Extensions (REQ056 & REQ086)
    hr_shortlist_notes = Column(Text, nullable=True)
    is_flagged_for_review = Column(Boolean, default=False, nullable=True)
    review_flag_reason = Column(String, nullable=True)
    
    # Completeness Evaluation
    completeness_score = Column(DOUBLE_PRECISION, nullable=True)
    completeness_status = Column(String, nullable=True)
    missing_sections = Column(JSON, nullable=True)
    applied_weights = Column(JSON, nullable=True)
    
    source = Column(String, default="Online", nullable=True) # "Online" or "Imported"
    import_origin = Column(String, nullable=True) # "Job site", "Email", "Walk-in", "Other"
    imported_by = Column(String, nullable=True) # HR email
    status = Column(String, default="PENDING", index=True) # PENDING, REVIEWED, REJECTED, ACCEPTED, etc.
    resolved_at = Column(DateTime, nullable=True, index=True)
    messaging_closed_at = Column(DateTime, nullable=True)
    hold_reason = Column(String, nullable=True)
    is_anonymized = Column(Boolean, default=False, index=True)
    anonymized_token = Column(String, nullable=True)
    email_hash = Column(String, nullable=True, index=True)

    # Phase 3: Structured Form Snapshot & Soft Eligibility Check Metadata
    form_snapshot = Column(JSON, nullable=True)
    field_sources = Column(JSON, nullable=True)
    followup_questions = Column(JSON, nullable=True)
    followup_answers = Column(JSON, nullable=True)
    eligibility_evaluation_id = Column(Integer, nullable=True, index=True)
    eligibility_inputs_hash = Column(String(64), nullable=True, index=True)
    eligibility_snapshot = Column(JSON, nullable=True)
    below_minimum_proceeded = Column(Boolean, default=False, nullable=False, index=True)
    below_minimum_acknowledged_at = Column(DateTime, nullable=True)
    eligibility_flag = Column(String(128), nullable=True)

    # Phase 7: HR Final Decision (Selected / Not Selected)
    hr_decision = Column(String(32), nullable=True, index=True)
    hr_decision_note = Column(Text, nullable=True)
    hr_decision_at = Column(DateTime, nullable=True)
    hr_decision_by = Column(String(255), nullable=True)
    
    created_at = Column(DateTime, default=datetime.utcnow, index=True)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    # Relationships
    job = relationship("JobDescription", back_populates="applications", lazy="selectin")
