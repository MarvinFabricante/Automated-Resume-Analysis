import api, { API_BASE_URL } from './api';
import {
  SanitizedApplicantAssessment,
  sanitizeAssessmentForApplicantView,
} from '../utils/googleFormsAssessmentHelpers';

export interface AssessmentSetupConfig {
  service_account_email: string;
  api_configured: boolean;
  service_account_configured?: boolean;
  oauth_connected?: boolean;
  oauth_connected_email?: string | null;
  oauth_needs_reconnect?: boolean;
  auth_mode?: 'service_account' | 'oauth' | 'both' | 'none' | string;
  setup_instructions: string[];
}

export interface TestGoogleFormConnectionResult {
  ok: boolean;
  link_valid: boolean;
  normalized_url?: string | null;
  extracted_form_id?: string | null;
  detected_prefill_entry?: string | null;
  api_reachable: boolean;
  is_quiz?: boolean | null;
  has_application_code_question?: boolean | null;
  form_title?: string | null;
  service_account_email: string;
  auth_mode_used?: string | null;
  error_category?: string | null;
  message: string;
}

export function buildHrGoogleFormsConnectUrl(returnTo?: string): string {
  const clientOrigin = typeof window !== 'undefined' ? window.location.origin : '';
  const targetPath =
    returnTo ||
    (typeof window !== 'undefined' ? window.location.pathname : '/hr/jobs');
  let userIdParam = '';
  let hintParam = '';
  if (typeof window !== 'undefined') {
    try {
      const uid = window.localStorage.getItem('user_id');
      const email = window.localStorage.getItem('user_email') || window.localStorage.getItem('email');
      if (uid) userIdParam = `&user_id=${encodeURIComponent(uid)}`;
      if (email && email.includes('@')) hintParam = `&login_hint=${encodeURIComponent(email)}`;
    } catch {
      // Ignore storage errors
    }
  }
  return `${API_BASE_URL}/auth/google/login?flow=link_account&role=hr${userIdParam}${hintParam}&origin=${encodeURIComponent(clientOrigin)}&return_to=${encodeURIComponent(targetPath)}`;
}

export interface RawAssessmentAnswerItem {
  question_id: string;
  question_title: string;
  answer_text: string;
  auto_points?: number | null;
  max_points?: number | null;
  is_open_ended: boolean;
  hr_points?: number | null;
  hr_confirmed?: boolean;
}

export interface HRAssessmentDetail {
  id: number;
  application_id: number;
  job_id: number;
  application_code: string;
  form_url: string;
  form_id?: string | null;
  instructions?: string | null;
  deadline_at?: string | null;
  is_past_deadline: boolean;
  status: 'Assigned' | 'In progress' | 'Submitted' | 'Scored' | string;
  assigned_at: string;
  started_at?: string | null;
  applicant_submitted_at?: string | null;
  synced_at?: string | null;
  scored_at?: string | null;
  matched_response_id?: string | null;
  respondent_email?: string | null;
  raw_answers: RawAssessmentAnswerItem[];
  has_unscored_open_ended: boolean;
  auto_earned_points?: number | null;
  auto_max_points?: number | null;
  total_earned_points?: number | null;
  total_max_points?: number | null;
  assessment_score?: number | null;
  scoring_source?: string | null;
  hr_notes?: string | null;
  scored_by?: string | null;
  last_sync_error?: string | null;
  is_anonymized: boolean;
}

export interface AssessmentReviewItem {
  id: number;
  job_id: number;
  application_id?: number | null;
  response_id: string;
  submitted_code?: string | null;
  respondent_email?: string | null;
  submitted_at?: string | null;
  issue_type: 'duplicate' | 'unmatched' | string;
  raw_payload?: Record<string, unknown> | null;
  resolved: boolean;
  resolved_by?: string | null;
  resolved_at?: string | null;
  resolution_note?: string | null;
}

export interface OpenAnswerSuggestionResponse {
  ok: boolean;
  suggested_score?: number | null;
  max_points: number;
  rationale: string;
  requires_hr_confirmation: boolean;
}

export interface NativeAssessmentFormItem {
  kind: 'section' | 'question';
  question_id?: string;
  title: string;
  description?: string;
  required?: boolean;
  question_type?: 'RADIO' | 'CHECKBOX' | 'DROP_DOWN' | 'SHORT_TEXT' | 'PARAGRAPH' | 'SCALE' | 'DATE' | 'TIME';
  options?: string[];
  has_other?: boolean;
  low?: number;
  high?: number;
  low_label?: string;
  high_label?: string;
}

export interface NativeAssessmentFormSchema {
  available: boolean;
  form_title: string;
  form_description: string;
  candidate_email: string;
  application_code: string;
  questions: NativeAssessmentFormItem[];
  fallback_reason?: string | null;
}

const assessmentService = {
  async getConfig(): Promise<AssessmentSetupConfig> {
    const res = await api.get('/assessments/config');
    return res.data;
  },

  async testConnection(
    formUrl: string,
    formId?: string | null
  ): Promise<TestGoogleFormConnectionResult> {
    const res = await api.post('/assessments/test-connection', {
      form_url: formUrl,
      form_id: formId || null,
    });
    return res.data;
  },

  async getMyAssessments(): Promise<SanitizedApplicantAssessment[]> {
    const res = await api.get('/assessments/my');
    const items = Array.isArray(res.data) ? res.data : [];
    return items
      .map((it) => sanitizeAssessmentForApplicantView(it))
      .filter((it): it is SanitizedApplicantAssessment => Boolean(it));
  },

  async getMyAssessment(applicationId: number | string): Promise<SanitizedApplicantAssessment> {
    const res = await api.get(`/assessments/my/${applicationId}`);
    const sanitized = sanitizeAssessmentForApplicantView(res.data);
    if (!sanitized) {
      throw new Error('Assessment could not be loaded.');
    }
    return sanitized;
  },

  async startMyAssessment(applicationId: number | string): Promise<SanitizedApplicantAssessment> {
    const res = await api.post(`/assessments/my/${applicationId}/start`);
    const sanitized = sanitizeAssessmentForApplicantView(res.data);
    if (!sanitized) {
      throw new Error('Assessment could not be started.');
    }
    return sanitized;
  },

  async confirmSubmitted(applicationId: number | string): Promise<SanitizedApplicantAssessment> {
    const res = await api.post(`/assessments/my/${applicationId}/confirm-submitted`);
    const sanitized = sanitizeAssessmentForApplicantView(res.data);
    if (!sanitized) {
      throw new Error('Assessment submission check failed.');
    }
    return sanitized;
  },

  async getMyFormSchema(applicationId: number | string): Promise<NativeAssessmentFormSchema> {
    const res = await api.get(`/assessments/my/${applicationId}/form-schema`);
    return res.data;
  },

  async submitMyNativeAssessment(
    applicationId: number | string,
    answers: Record<string, string[]>
  ): Promise<SanitizedApplicantAssessment> {
    const res = await api.post(`/assessments/my/${applicationId}/submit-native`, { answers });
    const sanitized = sanitizeAssessmentForApplicantView(res.data);
    if (!sanitized) {
      throw new Error('Assessment submission failed.');
    }
    return sanitized;
  },

  async assignAssessment(
    applicationId: number | string,
    options?: { deadline_days_override?: number | null; instructions_override?: string | null }
  ): Promise<HRAssessmentDetail> {
    const res = await api.post(`/assessments/applications/${applicationId}/assign`, options || {});
    return res.data;
  },

  async getApplicationAssessment(
    applicationId: number | string
  ): Promise<{
    assigned: boolean;
    assessment: HRAssessmentDetail | null;
    job_id?: number | null;
    job_has_assessment_form?: boolean;
    job_assessment_form_url?: string | null;
  }> {
    const res = await api.get(`/assessments/applications/${applicationId}`);
    return res.data;
  },

  async syncJobResponses(jobId: number | string): Promise<{
    ok: boolean;
    matched_new?: number;
    duplicates_flagged?: number;
    unmatched_flagged?: number;
    error_category?: string | null;
    message: string;
  }> {
    const res = await api.post(`/assessments/jobs/${encodeURIComponent(String(jobId))}/sync`);
    return res.data;
  },

  async importCsv(
    jobId: number | string,
    file: File
  ): Promise<{
    ok: boolean;
    matched_new?: number;
    duplicates_flagged?: number;
    unmatched_flagged?: number;
    message: string;
  }> {
    const formData = new FormData();
    formData.append('file', file);
    const res = await api.post(
      `/assessments/jobs/${encodeURIComponent(String(jobId))}/import-csv`,
      formData,
      {
        headers: { 'Content-Type': 'multipart/form-data' },
      }
    );
    return res.data;
  },

  async suggestOpenScore(
    applicationId: number | string,
    body: {
      question_id: string;
      question_title: string;
      applicant_answer: string;
      max_points: number;
      rubric?: string;
    }
  ): Promise<OpenAnswerSuggestionResponse> {
    const res = await api.post(
      `/assessments/applications/${applicationId}/suggest-open-score`,
      body
    );
    return res.data;
  },

  async gradeOpenAnswers(
    applicationId: number | string,
    grades: Array<{ question_id: string; points: number }>,
    hrNotes?: string
  ): Promise<HRAssessmentDetail> {
    const res = await api.post(
      `/assessments/applications/${applicationId}/grade-open-answers`,
      {
        grades,
        hr_notes: hrNotes || null,
      }
    );
    return res.data;
  },

  async setManualScore(
    applicationId: number | string,
    body: {
      assessment_score?: number | null;
      earned_points?: number | null;
      max_points?: number | null;
      hr_notes?: string | null;
    }
  ): Promise<HRAssessmentDetail> {
    const res = await api.post(
      `/assessments/applications/${applicationId}/manual-score`,
      body
    );
    return res.data;
  },

  async getJobReviewItems(
    jobId: number | string,
    includeResolved = false
  ): Promise<AssessmentReviewItem[]> {
    const res = await api.get(
      `/assessments/jobs/${encodeURIComponent(String(jobId))}/review-items`,
      { params: { include_resolved: includeResolved } }
    );
    return Array.isArray(res.data?.items) ? res.data.items : [];
  },

  async resolveReviewItem(
    reviewItemId: number,
    resolutionNote?: string
  ): Promise<{ ok: boolean; id: number; resolved: boolean }> {
    const res = await api.post(`/assessments/review-items/${reviewItemId}/resolve`, {
      resolution_note: resolutionNote || null,
    });
    return res.data;
  },
};

export default assessmentService;
