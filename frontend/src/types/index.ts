export type Role = 'ADMIN' | 'HR' | 'CANDIDATE' | 'Guest' | string;

export interface User {
  id?: number | string;
  email: string;
  role: Role;
  name?: string;
  fullname?: string;
  first_name?: string;
  last_name?: string;
  phone?: string;
  location?: string;
  bio?: string;
  profile_image_url?: string | null;
  created_at?: string;
  is_active?: boolean;
  is_archived?: boolean;
  is_online?: boolean;
  last_active?: string;
}

export interface JobScoringWeights {
  skills_weight: number;
  experience_weight: number;
  education_weight: number;
  certifications_weight: number;
  completeness_weight: number;
}

export const DEFAULT_JOB_SCORING_WEIGHTS: JobScoringWeights = {
  skills_weight: 0.40,
  experience_weight: 0.30,
  education_weight: 0.15,
  certifications_weight: 0.10,
  completeness_weight: 0.05,
};

export interface ReapplicationCooldownInfo {
  blocked: boolean;
  code: string;
  application_id?: number | null;
  job_id?: number | null;
  job_title?: string | null;
  status?: string;
  cooldown_days: number;
  cooldown_months?: number | null;
  period_label?: string;
  decided_at?: string | null;
  eligible_at?: string | null;
  remaining_days: number;
  message: string;
}

export interface Job {
  id: number | string;
  job_id?: string;
  title: string;
  job_title?: string;
  department: string;
  location: string;
  salary_range: string;
  job_type?: string;
  employment_type?: string;
  skills_requirements?: string | string[];
  experience_required?: string;
  experience_requirements?: string;
  education_required?: string;
  education_requirements?: string;
  certifications_requirements?: string;
  responsibilities?: string;
  qualifications?: string;
  description?: string;
  is_active: boolean;
  status?: 'DRAFT' | 'ACTIVE' | 'CLOSED' | 'ARCHIVED' | string;
  closed_at?: string | null;
  archived_at?: string | null;
  scoring_weights?: JobScoringWeights | null;
  eligibility_threshold?: number | null;
  max_applications?: number | null;
  closing_at?: string | null;
  closing_soon?: boolean;
  close_after_days?: number | null;
  close_non_shortlisted_action?: 'not_selected' | 'keep' | string;
  closed_reason?: string | null;
  posted_at?: string | null;
  submitted_applications_count?: number | null;
  assessment_form_url?: string | null;
  assessment_form_id?: string | null;
  assessment_prefill_entry?: string | null;
  assessment_deadline_days?: number | null;
  assessment_instructions?: string | null;
  assessment_auto_send?: boolean;
  required_documents?: string[] | null;
  require_resume_upload?: boolean;
  job_has_assessment?: boolean;
  reapplication_cooldown?: ReapplicationCooldownInfo | null;
  final_score_weights?: {
    job_match: number;
    assessment: number;
    initial_interview: number;
    final_interview: number;
  } | null;
  created_at?: string;
  updated_at?: string;
  applicant_count?: number | null;
}

export interface Application {
  id: number | string;
  name: string;
  candidate_name?: string;
  email: string;
  candidate_email?: string;
  phone: string;
  location: string;
  status: string;
  preferredJob: string;
  company: string;
  skills: string[];
  matched_skills?: string[];
  missing_skills?: string[];
  requirement_evaluations?: Array<{ field: string; requirement: string; status: string; source?: string; answer?: string; evidence?: string[]; years?: number; details?: string; confirmed_at?: string | null }>;
  clarification_responses?: Array<Record<string, unknown>>;
  profileImage?: string | null;
  profile_image_url?: string | null;
  resumeUrl?: string | null;
  resume_url?: string | null;
  date: string;
  created_at?: string;
  jobLocation?: string;
  jobDepartment?: string;
  degree?: string;
  college?: string;
  relevance?: string;
  matchScore: number;
  match_score?: number;
  skillsScore: number;
  skills_score?: number;
  experienceScore: number;
  experience_score?: number;
  educationScore: number;
  education_score?: number;
  certificationsScore: number;
  certifications_score?: number;
  skills_reason?: string;
  experience_reason?: string;
  education_reason?: string;
  certifications_reason?: string;
  skills_status?: string;
  experience_status?: string;
  education_status?: string;
  certifications_status?: string;
  education_needs_manual_review?: boolean;
  relevant_experience?: string | null;
  experience_gaps?: string | null;
  work_experiences?: WorkExperienceItem[];
  total_experience_months?: number;
  highest_educational_attainment?: string | null;
  education_entries?: EducationEntryItem[];
  required_degree?: string | null;
  candidate_degree?: string | null;
  recommendations?: string[];
  ai_summary?: string;
  strengths?: string[];
  weaknesses?: string[];
  ai_powered?: boolean;
  job?: Job;
  job_id?: number | string;
}

export interface WorkExperienceItem {
  job_title: string;
  raw_job_title?: string;
  company_name: string;
  location?: string | null;
  employment_type?: 'Full-time' | 'Contractual' | 'OJT' | 'Part-time' | 'Seasonal' | 'Unknown' | string;
  start_date?: string | null;
  end_date?: string | null;
  duration_months?: number;
  responsibilities?: string[];
}

export interface EducationEntryItem {
  education_level: string;
  degree_or_course?: string | null;
  raw_degree_or_course?: string | null;
  major_or_specialization?: string | null;
  institution_name: string;
  location?: string | null;
  status: 'Graduated' | 'Undergraduate / College Level' | 'Ongoing' | 'Completed' | string;
  start_year?: string | null;
  end_year?: string | null;
  honors_and_awards?: string[];
}

export interface CandidateApplicationView {
  id: number | string;
  role: string;
  company: string;
  appliedDate: string;
  status: string;
  rawStatus?: string;
  group?: 'active' | 'completed' | 'withdrawn';
  isReadOnly?: boolean;
  statusColor: string;
  step: number;
  totalSteps: number;
  originalData: any;
}

export interface Interview {
  id: number | string;
  title?: string;
  application_id?: number | string;
  candidate_name?: string;
  candidate_email?: string;
  job_title?: string;
  interviewer_id?: number | string;
  interviewer_name?: string;
  interviewer_email?: string;
  scheduled_date?: string;
  start_time?: string;
  end_time?: string;
  interview_stage?: 'initial' | 'final' | string;
  stage?: string;
  round?: string;
  status?: string;
  interview_type?: string;
  platform?: string;
  instructions?: string;
  meeting_link?: string;
  location?: string;
  notes?: string;
  call_status?: string;
  call_attempts?: number;
  candidate_response?: string;
  call_language?: string;
  sms_backup_sent?: boolean;
  call_records?: any[];
  created_at?: string;
}

export interface NotificationItem {
  id: number | string;
  title?: string;
  message?: string;
  desc?: string;
  type?: string;
  read?: boolean;
  is_read?: boolean;
  created_at?: string | Date;
  createdAt?: string | Date;
  time?: string;
  relativeTime?: string;
  timeStr?: string;
  dateStr?: string;
  displayDateTime?: string;
  fullDateTime?: string;
  tag?: string | null;
  tagColor?: string | null;
  bgColor?: string;
  textColor?: string;
  icon?: string;
  sender_role?: string | null;
  target_role?: string | null;
  target_email?: string | null;
  link?: string;
  data?: any;
}

export interface ChatMessage {
  id?: number | string;
  sender_id?: number | string;
  sender_email?: string;
  sender_name?: string;
  receiver_id?: number | string;
  receiver_email?: string;
  content: string;
  created_at?: string;
  timestamp?: string;
  is_read?: boolean;
}

export interface ChatContact {
  id: number | string;
  name: string;
  email: string;
  role?: string;
  unread_count?: number;
  last_message?: string;
  last_message_time?: string;
  profile_image_url?: string | null;
  is_archived?: boolean;
}
