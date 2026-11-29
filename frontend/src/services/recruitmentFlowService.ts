import api from './api';

export interface PersonalInfo {
  full_name: string;
  contact_email: string;
  phone: string;
  location: string;
  address: string;
  summary: string;
  linkedin_url: string;
  portfolio_url: string;
}

export interface EducationEntry {
  level: string;
  degree_or_course: string;
  field_of_study: string;
  institution: string;
  start_year: string;
  end_year: string;
  is_current: boolean;
  honors: string;
}

export interface WorkExperienceEntry {
  job_title: string;
  company: string;
  employment_type: string;
  location: string;
  start_date: string;
  end_date: string;
  is_current: boolean;
  duration_months?: number | null;
  responsibilities: string[];
}

export interface SkillEntry {
  name: string;
  normalized_name?: string;
  proficiency: string;
  years?: number | null;
}

export interface CertificationTrainingEntry {
  name: string;
  issuer: string;
  year: string;
  credential_id: string;
  expiry_date: string;
  kind: 'certification' | 'training' | string;
}

export interface LanguageEntry {
  language: string;
  proficiency: string;
}

export interface AvailabilityInfo {
  start_availability: string;
  work_setup: string;
  preferred_schedule: string;
  willing_to_relocate: boolean | null;
  notice_period: string;
}

export interface ExpectedSalaryInfo {
  min: number | null;
  max: number | null;
  currency: string;
  period: string;
  negotiable: boolean;
}

export interface DocumentEntry {
  type: string;
  filename: string;
  url: string;
  storage_path?: string | null;
  uploaded_at?: string | null;
}

export interface ApplicantProfileData {
  id?: number;
  user_id?: number;
  account_email: string;
  personal_info: PersonalInfo;
  education_entries: EducationEntry[];
  work_experience_entries: WorkExperienceEntry[];
  skills: SkillEntry[];
  certifications_trainings: CertificationTrainingEntry[];
  languages: LanguageEntry[];
  availability: AvailabilityInfo;
  expected_salary: ExpectedSalaryInfo | null;
  documents: DocumentEntry[];
  field_sources: Record<string, string>;
  uncertain_fields: string[];
  ai_consent_given: boolean;
  ai_consent_at?: string | null;
  ai_consent_version?: string | null;
  notify_new_openings: boolean;
  saved_job_ids: string[];
  dismissed_tip_modals: Record<string, boolean>;
  draft_step: number;
  draft_updated_at?: string | null;
}

export interface ResumeAutofillResponse {
  ok: boolean;
  message: string;
  error_category?: string | null;
  is_scanned_pdf?: boolean;
  skipped_typed_fields?: string[];
  uncertain_fields?: string[];
  auto_filled_fields?: string[];
  extraction_warnings?: string[];
  profile: ApplicantProfileData;
  document?: DocumentEntry | null;
}

export interface StartJobFlowResponse {
  can_apply: boolean;
  block_reason?: string | null;
  block_message?: string | null;
  active_applications_count: number;
  max_active_applications: number;
  attempts_used: number;
  max_rechecks: number;
  rechecks_remaining: number;
  job: {
    id: number;
    job_id: string;
    job_title: string;
    department: string;
    location: string;
    job_type: string;
    salary_range?: string | null;
    description: string;
    skills_requirements?: string | null;
    education_requirements?: string | null;
    experience_requirements?: string | null;
    certifications_requirements?: string | null;
    required_documents: string[];
    assessment_enabled: boolean;
  };
  profile: ApplicantProfileData;
}

export interface FollowupQuestionItem {
  id: string;
  field: string;
  group: string;
  requirement: string;
  question: string;
  match_hint?: 'possible_match' | 'unconfirmed' | string;
  related_profile_evidence?: string;
  asks_years?: boolean;
}

export interface FollowupAnswer {
  field: string;
  requirement: string;
  answer: 'yes' | 'some' | 'no';
  details: string;
  years?: number | null;
  confirmed_at?: string;
}

export interface EligibilityCheckResponse {
  evaluation_id: number;
  inputs_hash: string;
  status: 'PASSED' | 'NOT_ELIGIBLE' | 'PENDING_AI';
  passed: boolean;
  can_submit: boolean;
  message: string;
  areas_needing_attention: string[];
  attempts_used: number;
  max_rechecks: number;
  rechecks_remaining: number;
  can_recheck: boolean;
  checked_at: string;
}

export interface RecommendedJobItem {
  id: number;
  job_id: string;
  job_title: string;
  department: string;
  location: string;
  job_type: string;
  salary_range?: string | null;
  description: string;
  skills_requirements?: string | null;
  education_requirements?: string | null;
  experience_requirements?: string | null;
  certifications_requirements?: string | null;
  required_documents: string[];
  reasons: string[];
  saved: boolean;
}

export interface GeneralRecommendationsResponse {
  recommendations: RecommendedJobItem[];
  total_count: number;
  empty_message?: string | null;
  notify_new_openings: boolean;
}

export interface AssessmentQuestionHR {
  id: string;
  question_type: 'mcq' | 'short_answer';
  prompt: string;
  options: string[];
  correct_option_index?: number | null;
  sample_answer?: string;
  rubric?: string;
  points: number;
  competency_tag?: string;
}

export interface AssessmentQuestionApplicant {
  id: string;
  question_type: 'mcq' | 'short_answer';
  prompt: string;
  options: string[];
  points: number;
}

export interface JobOfferItem {
  id: number;
  application_id: number;
  position_title: string;
  salary: string;
  start_date: string;
  expiry_date: string | null;
  notes: string;
  attachment_url?: string | null;
  attachment_filename?: string | null;
  status: 'OFFER_SENT' | 'ACCEPTED' | 'DECLINED' | 'EXPIRED' | string;
  sent_by?: string | null;
  sent_at?: string | null;
  responded_at?: string | null;
  applicant_note?: string;
  onboarding_note?: string;
}

export const EMPTY_PROFILE: ApplicantProfileData = {
  account_email: '',
  personal_info: {
    full_name: '',
    contact_email: '',
    phone: '',
    location: '',
    address: '',
    summary: '',
    linkedin_url: '',
    portfolio_url: '',
  },
  education_entries: [],
  work_experience_entries: [],
  skills: [],
  certifications_trainings: [],
  languages: [],
  availability: {
    start_availability: '',
    work_setup: '',
    preferred_schedule: '',
    willing_to_relocate: null,
    notice_period: '',
  },
  expected_salary: {
    min: null,
    max: null,
    currency: 'PHP',
    period: 'monthly',
    negotiable: true,
  },
  documents: [],
  field_sources: {},
  uncertain_fields: [],
  ai_consent_given: false,
  ai_consent_at: null,
  ai_consent_version: 'v1',
  notify_new_openings: false,
  saved_job_ids: [],
  dismissed_tip_modals: {},
  draft_step: 1,
  draft_updated_at: null,
};

export const buildFormSnapshot = (profile: ApplicantProfileData) => ({
  personal_info: profile.personal_info,
  education_entries: profile.education_entries,
  work_experience_entries: profile.work_experience_entries,
  skills: profile.skills,
  certifications_trainings: profile.certifications_trainings,
  languages: profile.languages,
  availability: profile.availability,
  expected_salary: profile.expected_salary,
  documents: profile.documents,
});

const recruitmentFlowService = {
  // Phase 3: Reusable structured profile & optional resume auto-fill
  getMyProfile: () => api.get<ApplicantProfileData>('/applicant-profile/me'),

  saveMyProfile: (payload: Partial<ApplicantProfileData>) =>
    api.put<ApplicantProfileData>('/applicant-profile/me', payload),

  recordAIConsent: (consent_given: boolean, version = 'v1') =>
    api.post<ApplicantProfileData>('/applicant-profile/consent', { consent_given, version }),

  autofillFromResume: (file: File, overwriteTyped = false) => {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('overwrite_typed', String(overwriteTyped));
    return api.post<ResumeAutofillResponse>('/applicant-profile/autofill-from-resume', fd, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 60000,
    });
  },

  uploadSupportingDocument: (file: File, docType = 'other') => {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('doc_type', docType);
    return api.post('/applicant-profile/documents', fd, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 30000,
    });
  },

  setNotifyOpenings: (notify_new_openings: boolean) =>
    api.post<ApplicantProfileData>('/applicant-profile/notify-openings', { notify_new_openings }),

  saveJob: (jobId: string) => api.post(`/applicant-profile/saved-jobs/${encodeURIComponent(jobId)}`),
  unsaveJob: (jobId: string) => api.delete(`/applicant-profile/saved-jobs/${encodeURIComponent(jobId)}`),

  // Phase 4: Specific Job Application Flow & Server Eligibility Gate
  startSpecificJobFlow: (jobId: string | number) =>
    api.post<StartJobFlowResponse>(`/application-flow/jobs/${encodeURIComponent(String(jobId))}/start`),

  getJobFollowupQuestions: (
    jobId: string | number,
    form_snapshot: Record<string, any>,
    existing_answers: FollowupAnswer[] = []
  ) =>
    api.post(`/application-flow/jobs/${encodeURIComponent(String(jobId))}/followups`, {
      form_snapshot,
      existing_answers,
    }),

  runEligibilityCheck: (
    jobId: string | number,
    payload: {
      form_snapshot: Record<string, any>;
      followup_answers: FollowupAnswer[];
      followup_questions: any[];
      confirmed_details_accurate: boolean;
    }
  ) =>
    api.post<EligibilityCheckResponse>(
      `/application-flow/jobs/${encodeURIComponent(String(jobId))}/eligibility-check`,
      payload,
      { timeout: 60000 }
    ),

  submitEligibleApplication: (payload: Record<string, any>) =>
    api.post('/applications', payload, { timeout: 30000 }),

  // Phase 5: General Application Recommendations
  getGeneralRecommendations: (form_snapshot?: Record<string, any>) =>
    api.post<GeneralRecommendationsResponse>(
      '/application-flow/recommendations',
      form_snapshot ? { form_snapshot } : {},
      { timeout: 60000 }
    ),

  // Phase 6: Assessments (HR + Candidate)
  getJobAssessmentHR: (jobId: string | number) =>
    api.get(`/assessments/jobs/${encodeURIComponent(String(jobId))}`),

  generateJobAssessmentHR: (jobId: string | number, num_questions = 10, regenerate = false) =>
    api.post(
      `/assessments/jobs/${encodeURIComponent(String(jobId))}/generate`,
      { num_questions, regenerate },
      { timeout: 60000 }
    ),

  updateJobAssessmentHR: (jobId: string | number, payload: Record<string, any>) =>
    api.put(`/assessments/jobs/${encodeURIComponent(String(jobId))}`, payload),

  approveJobAssessmentHR: (jobId: string | number) =>
    api.post(`/assessments/jobs/${encodeURIComponent(String(jobId))}/approve`),

  sendAssessmentToApplication: (applicationId: number, deadline_days?: number) =>
    api.post(`/assessments/applications/${applicationId}/send`, deadline_days ? { deadline_days } : {}),

  getAssessmentReviewHR: (applicationId: number) =>
    api.get(`/assessments/applications/${applicationId}/review`),

  confirmAssessmentReviewHR: (
    applicationId: number,
    open_confirmed_scores: Record<string, { score: number; max_points: number; hr_comment?: string }>,
    hr_notes?: string
  ) =>
    api.post(`/assessments/applications/${applicationId}/review`, {
      open_confirmed_scores,
      hr_notes,
    }),

  getCandidateAssessment: (applicationId: number) =>
    api.get(`/assessments/applications/${applicationId}/take`),

  startCandidateAssessment: (applicationId: number, honesty_confirmed = true) =>
    api.post(`/assessments/applications/${applicationId}/start`, { honesty_confirmed }),

  autosaveCandidateAssessment: (applicationId: number, answers: Record<string, any>) =>
    api.patch(`/assessments/applications/${applicationId}/autosave`, { answers }),

  submitCandidateAssessment: (applicationId: number, answers: Record<string, any>) =>
    api.post(`/assessments/applications/${applicationId}/submit`, { answers }, { timeout: 60000 }),

  // Phase 6: HR Decision & Job Offer
  recordHRDecision: (
    applicationId: number,
    payload: {
      decision: 'SELECTED' | 'NOT_SELECTED';
      note?: string;
      message?: string;
      custom_email_subject?: string;
      custom_email_message?: string;
    }
  ) => api.post(`/applications/${applicationId}/decision`, payload),

  uploadOfferAttachment: (applicationId: number, file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return api.post(`/offers/applications/${applicationId}/attachment`, fd, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 30000,
    });
  },

  sendJobOffer: (
    applicationId: number,
    payload: {
      position_title: string;
      salary: string;
      start_date: string;
      expiry_date: string;
      notes?: string;
      attachment_url?: string;
      attachment_filename?: string;
    }
  ) => api.post(`/offers/applications/${applicationId}`, payload),

  getJobOffer: (applicationId: number) =>
    api.get<{ has_offer: boolean; offer: JobOfferItem | null }>(`/offers/applications/${applicationId}`),

  respondToJobOffer: (
    applicationId: number,
    action: 'ACCEPT' | 'DECLINE',
    applicant_note?: string
  ) => api.post(`/offers/applications/${applicationId}/respond`, { action, applicant_note }),

  // Admin: AI Service Health Check & Not-Eligible Attempts Audit
  runGeminiHealthCheck: () => api.post('/system-config/gemini/health-check', {}, { timeout: 30000 }),

  getAdminNotEligibleAttempts: (limit = 100) =>
    api.get(`/admins/not-eligible-attempts?limit=${limit}`),
};

export default recruitmentFlowService;
