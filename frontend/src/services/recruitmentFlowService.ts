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
  kind: 'certification' | 'license' | 'training' | 'seminar' | string;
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
  account_fullname?: string;
  account_prefilled_fields?: string[];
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

export interface ExtractedResumeSummary {
  has_personal: boolean;
  personal_fields_count?: number;
  education_count: number;
  experience_count: number;
  skills_count: number;
  certifications_count: number;
  languages_count: number;
  has_availability?: boolean;
  total_items?: number;
}

export interface ExtractedResumeData {
  personal_info?: Record<string, any>;
  education_entries?: any[];
  work_experience_entries?: any[];
  skills?: any[];
  certifications_trainings?: any[];
  languages?: any[];
  availability?: Record<string, any>;
  uncertain_fields?: string[];
}

export interface ResumeAutofillResponse {
  ok: boolean;
  autofill_ok: boolean;
  manual_fallback: boolean;
  used_vision_ocr?: boolean;
  cached?: boolean;
  error_category?: string | null;
  message: string;
  filled_fields: string[];
  skipped_typed_fields: string[];
  uncertain_fields: string[];
  resume_document?: DocumentEntry | null;
  extracted_data?: ExtractedResumeData | null;
  extracted_summary?: ExtractedResumeSummary | null;
  profile: ApplicantProfileData;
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

export interface ApplicantJobSummary {
  id: number;
  job_id: string;
  job_title: string;
  department: string;
  job_type: string;
  location: string;
  salary_range?: string | null;
  description: string;
  skills_requirements?: string | null;
  experience_requirements?: string | null;
  education_requirements?: string | null;
  certifications_requirements?: string | null;
  required_documents?: string[];
  require_resume_upload?: boolean;
  status: string;
  closing_at?: string | null;
  closing_soon?: boolean;
}

export interface SpecificJobStartResponse {
  job: ApplicantJobSummary;
  profile: ApplicantProfileData;
  active_applications_count: number;
  max_active_applications: number;
}

export interface FollowupQuestionItem {
  id: string;
  field: string;
  category: string;
  requirement: string;
  question: string;
  helper_text?: string;
  match_hint: 'possible_match' | 'unconfirmed' | string;
  related_profile_evidence?: string | null;
  answer_type: 'yes_some_no' | 'yes_no' | string;
  options: string[];
  ask_years?: boolean;
  current_answer?: string;
  current_details?: string;
  current_years?: number | null;
}

export interface FollowupQuestionsResponse {
  job_id: string;
  job_title: string;
  questions: FollowupQuestionItem[];
  total_unconfirmed: number;
}

export interface SoftEligibilityCheckResponse {
  evaluation_id: number;
  inputs_hash: string;
  attempt_number: number;
  passed: boolean;
  status: 'PASSED' | 'BELOW_THRESHOLD' | string;
  neutral_message?: string | null;
  areas_needing_attention: string[];
  requires_acknowledgement: boolean;
  confirmation_prompt?: string | null;
  choices: string[];
}

export interface AcknowledgeBelowMinimumResponse {
  evaluation_id: number;
  inputs_hash: string;
  acknowledged_below_minimum: boolean;
  acknowledged_at: string;
}

export interface GeneralApplicationStartResponse {
  profile: ApplicantProfileData;
  active_applications_count: number;
  max_active_applications: number;
  at_application_limit: boolean;
}

export interface RecommendedJobCardItem {
  job: ApplicantJobSummary;
  reasons: string[];
  is_saved: boolean;
}

export interface GeneralJobRecommendationsResponse {
  recommendations: RecommendedJobCardItem[];
  empty_message?: string | null;
  notify_new_openings: boolean;
  active_applications_count: number;
  max_active_applications: number;
  at_application_limit: boolean;
}

const recruitmentFlowService = {
  getMyProfile: () => api.get<ApplicantProfileData>('/applicant-profile/me'),

  saveMyProfile: (payload: Partial<ApplicantProfileData> & { confirmed_details_correct?: boolean }) =>
    api.put<ApplicantProfileData>('/applicant-profile/me', payload),

  getAIConsent: () => api.get('/applicant-profile/consent'),

  recordAIConsent: (consent_given: boolean, version = 'v1') =>
    api.post<ApplicantProfileData>('/applicant-profile/consent', { consent_given, version }),

  autofillFromResume: (file: File, options?: { extractOnly?: boolean }) => {
    const fd = new FormData();
    fd.append('file', file);
    if (options?.extractOnly) {
      fd.append('extract_only', 'true');
    }
    return api.post<ResumeAutofillResponse>('/applicant-profile/autofill-from-resume', fd, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 90000,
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

  deleteSupportingDocument: (docIndex: number) =>
    api.delete(`/applicant-profile/documents/${docIndex}`),

  setNotifyOpenings: (notify_new_openings: boolean) =>
    api.post<ApplicantProfileData>('/applicant-profile/notify-openings', { notify_new_openings }),

  saveJob: (jobId: string) => api.post(`/applicant-profile/saved-jobs/${encodeURIComponent(jobId)}`),
  unsaveJob: (jobId: string) =>
    api.delete(`/applicant-profile/saved-jobs/${encodeURIComponent(jobId)}`),

  // Phase 3: Specific Job Application & Soft Eligibility Flow
  startSpecificJobFlow: (jobId: string) =>
    api.post<SpecificJobStartResponse>(`/application-flow/jobs/${encodeURIComponent(jobId)}/start`),

  getJobFollowupQuestions: (
    jobId: string,
    form_snapshot: Record<string, any>,
    existing_answers?: any[]
  ) =>
    api.post<FollowupQuestionsResponse>(
      `/application-flow/jobs/${encodeURIComponent(jobId)}/followups`,
      { form_snapshot, existing_answers }
    ),

  runEligibilityCheck: (
    jobId: string,
    form_snapshot: Record<string, any>,
    followup_answers: any[],
    followup_questions?: any[]
  ) =>
    api.post<SoftEligibilityCheckResponse>(
      `/application-flow/jobs/${encodeURIComponent(jobId)}/eligibility-check`,
      { form_snapshot, followup_answers, followup_questions }
    ),

  acknowledgeBelowMinimum: (evaluationId: number, inputs_hash: string) =>
    api.post<AcknowledgeBelowMinimumResponse>(
      `/application-flow/evaluations/${evaluationId}/acknowledge`,
      { inputs_hash }
    ),

  submitApplication: (payload: Record<string, any>) =>
    api.post('/applications/', payload, { timeout: 30000 }),

  // Phase 4: General Application (System Finds Jobs)
  startGeneralApplicationFlow: () =>
    api.get<GeneralApplicationStartResponse>('/application-flow/general/start'),

  getGeneralJobRecommendations: (form_snapshot?: Record<string, any>) =>
    api.post<GeneralJobRecommendationsResponse>(
      '/application-flow/general/recommendations',
      { form_snapshot: form_snapshot || null },
      { timeout: 60000 }
    ),
};

export default recruitmentFlowService;
