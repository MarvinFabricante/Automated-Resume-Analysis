import api from './api';
import { ReapplicationCooldownInfo } from '../types';
import {
  AcknowledgeBelowMinimumResponse,
  ApplicantJobSummary,
  ApplicantProfileData,
  DocumentEntry,
  FollowupQuestionItem,
  FollowupQuestionsResponse,
  GeneralJobRecommendationsResponse,
  SoftEligibilityCheckResponse,
} from './recruitmentFlowService';

export interface GuestConfigResponse {
  turnstile_enabled: boolean;
  turnstile_site_key: string;
  ttl_hours: number;
  max_ai_calls: number;
  max_file_bytes: number;
  allowed_extensions: string[];
  guest_notice: string;
}

export interface GuestSessionData {
  sid: string;
  role: 'GUEST';
  created_at: string;
  last_active_at: string;
  expires_at: string;
  ttl_hours: number;
  ai_calls_used: number;
  ai_calls_remaining: number;
  max_ai_calls: number;
  ai_consent_given: boolean;
  ai_consent_at?: string | null;
  ai_consent_version?: string;
  flow_type: 'general' | 'specific_job' | string;
  selected_job_id?: string | null;
  draft_step: number;
  form_snapshot: {
    personal_info: ApplicantProfileData['personal_info'];
    education_entries: ApplicantProfileData['education_entries'];
    work_experience_entries: ApplicantProfileData['work_experience_entries'];
    skills: ApplicantProfileData['skills'];
    certifications_trainings: ApplicantProfileData['certifications_trainings'];
    languages: ApplicantProfileData['languages'];
    availability: ApplicantProfileData['availability'];
    expected_salary: ApplicantProfileData['expected_salary'];
    documents: DocumentEntry[];
  };
  extracted_data?: any;
  field_sources: Record<string, string>;
  uncertain_fields: string[];
  resume_file_meta?: DocumentEntry | null;
  followup_questions: FollowupQuestionItem[];
  followup_answers: any[];
  eligibility_snapshot?: any;
  acknowledged_below_minimum?: boolean;
  acknowledged_at?: string | null;
}

export interface GuestUploadResponse {
  ok: boolean;
  autofill_ok: boolean;
  manual_fallback: boolean;
  error_category?: string | null;
  message: string;
  extracted_summary?: {
    has_personal: boolean;
    education_count: number;
    experience_count: number;
    skills_count: number;
    certifications_count: number;
    languages_count: number;
  } | null;
  extracted_data?: any;
  resume_document?: DocumentEntry | null;
  ai_calls_used: number;
  ai_calls_remaining: number;
  session: GuestSessionData;
}

export interface ProfileComparisonField {
  key: string;
  label: string;
  kind: 'scalar' | 'list' | 'object';
  saved_value: any;
  guest_value: any;
  is_different: boolean;
  default_choice: 'keep_saved' | 'use_new';
}

export interface ProfileComparisonData {
  has_existing_profile: boolean;
  has_differences: boolean;
  account_email: string;
  fields: ProfileComparisonField[];
}

export interface AttachedDraftResponse {
  id: number;
  user_id: number;
  job_id: string | null;
  job_pk?: number | null;
  job: ApplicantJobSummary | null;
  status: string;
  flow_type: string;
  account_email: string;
  form_snapshot: GuestSessionData['form_snapshot'];
  extracted_data?: any | null;
  field_sources: Record<string, string>;
  uncertain_fields: string[];
  resume_file_meta?: DocumentEntry | null;
  followup_questions: FollowupQuestionItem[];
  followup_answers: any[];
  eligibility_snapshot?: any;
  eligibility_evaluation_id?: number | null;
  eligibility_inputs_hash?: string | null;
  acknowledged_below_minimum: boolean;
  acknowledged_at?: string | null;
  ai_consent_given: boolean;
  ai_consent_at?: string | null;
  already_applied: boolean;
  reapplication_cooldown?: ReapplicationCooldownInfo | null;
  active_applications_count: number;
  max_active_applications: number;
  at_application_limit: boolean;
  profile_comparison?: ProfileComparisonData | null;
  created_at?: string | null;
  updated_at?: string | null;
}

const guestFlowService = {
  getConfig: () => api.get<GuestConfigResponse>('/guest/config'),

  createOrRefreshSession: () =>
    api.post<{ active: boolean; session: GuestSessionData }>('/guest/session'),

  getSession: () =>
    api.get<{ active: boolean; session: GuestSessionData | null }>('/guest/session'),

  discardSession: () =>
    api.delete<{ discarded: boolean; message: string }>('/guest/session'),

  recordConsent: (consentGiven: boolean, version = 'guest-v1') =>
    api.post<{ ok: boolean; session: GuestSessionData }>('/guest/consent', {
      consent_given: consentGiven,
      version,
    }),

  uploadResume: (file: File, turnstileToken?: string | null) => {
    const formData = new FormData();
    formData.append('file', file);
    if (turnstileToken) {
      formData.append('turnstile_token', turnstileToken);
    }
    return api.post<GuestUploadResponse>('/guest/upload', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 90000,
    });
  },

  updateDraft: (payload: {
    flow_type?: string;
    selected_job_id?: string | null;
    draft_step?: number;
    form_snapshot?: any;
    field_sources?: Record<string, string>;
    uncertain_fields?: string[];
    followup_questions?: FollowupQuestionItem[];
    followup_answers?: any[];
    discard_extracted_data?: boolean;
  }) => api.put<{ ok: boolean; session: GuestSessionData }>('/guest/draft', payload),

  getRecommendations: (formSnapshot: any, turnstileToken?: string | null) =>
    api.post<GeneralJobRecommendationsResponse>('/guest/recommendations', {
      form_snapshot: formSnapshot,
      turnstile_token: turnstileToken || undefined,
    }),

  startSpecificJob: (jobId: string) =>
    api.get<{
      job: ApplicantJobSummary;
      session: GuestSessionData;
      max_active_applications: number;
    }>(`/guest/jobs/${encodeURIComponent(jobId)}/start`),

  getFollowupQuestions: (
    jobId: string,
    formSnapshot: any,
    existingAnswers?: any[],
    turnstileToken?: string | null
  ) =>
    api.post<FollowupQuestionsResponse>(
      `/guest/jobs/${encodeURIComponent(jobId)}/followups`,
      {
        form_snapshot: formSnapshot,
        existing_answers: existingAnswers,
        turnstile_token: turnstileToken || undefined,
      }
    ),

  runEligibilityCheck: (
    jobId: string,
    formSnapshot: any,
    followupAnswers?: any[],
    followupQuestions?: FollowupQuestionItem[]
  ) =>
    api.post<SoftEligibilityCheckResponse>(
      `/guest/jobs/${encodeURIComponent(jobId)}/eligibility-check`,
      {
        form_snapshot: formSnapshot,
        followup_answers: followupAnswers,
        followup_questions: followupQuestions,
      }
    ),

  acknowledgeBelowMinimum: (inputsHash: string) =>
    api.post<AcknowledgeBelowMinimumResponse>('/guest/eligibility/acknowledge', {
      inputs_hash: inputsHash,
    }),

  // Email OTP Signup
  requestSignupOtp: (email: string) =>
    api.post('/auth/signup/request-otp', { email }),

  verifySignupOtpAndRegister: (payload: {
    fullname: string;
    email: string;
    password: string;
    otp_code: string;
  }) => api.post('/auth/signup/verify-and-register', payload),

  // Authenticated Candidate Attach & Drafts
  attachGuestSession: () => api.post<AttachedDraftResponse>('/guest/attach'),

  getLatestDraft: () => api.get<AttachedDraftResponse>('/guest/drafts/latest'),

  getDraftById: (draftId: number) =>
    api.get<AttachedDraftResponse>(`/guest/drafts/${draftId}`),

  updateAttachedDraft: (
    draftId: number,
    payload: {
      job_id?: string;
      form_snapshot?: any;
      field_sources?: Record<string, string>;
      uncertain_fields?: string[];
      followup_questions?: FollowupQuestionItem[];
      followup_answers?: any[];
      save_to_profile?: boolean;
      discard_extracted_data?: boolean;
    }
  ) => api.put<AttachedDraftResponse>(`/guest/drafts/${draftId}`, payload),

  getDraftFollowups: (draftId: number) =>
    api.post<FollowupQuestionsResponse>(`/guest/drafts/${draftId}/followups`),

  checkDraftEligibility: (draftId: number) =>
    api.post<SoftEligibilityCheckResponse>(`/guest/drafts/${draftId}/check-eligibility`),

  acknowledgeDraft: (draftId: number, inputsHash?: string) =>
    api.post<AcknowledgeBelowMinimumResponse>(`/guest/drafts/${draftId}/acknowledge`, {
      inputs_hash: inputsHash,
    }),

  sendDraft: (draftId: number) => api.post(`/guest/drafts/${draftId}/send`),

  discardDraft: (draftId: number) => api.delete(`/guest/drafts/${draftId}`),
};

export default guestFlowService;
