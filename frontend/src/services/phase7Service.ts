import api from './api';
import {
  FinalPerformanceWeights,
  FinalScoreBreakdownRow,
  SanitizedApplicantOffer,
  sanitizeOfferForApplicantView,
} from '../utils/phase7Helpers';

export interface RubricCriterionConfig {
  id: string;
  label: string;
  description?: string;
}

export interface InterviewRubricConfig {
  criteria: RubricCriterionConfig[];
  scale_min: number;
  scale_max: number;
}

export interface FinalPerformanceConfig {
  weights: FinalPerformanceWeights;
  missing_component_policy: 'renormalize_na_pending_incomplete' | 'renormalize_available' | string;
}

export interface InterviewScorecardDetail {
  id: number;
  application_id: number;
  job_id: number;
  interview_id?: number | null;
  stage: 'initial' | 'final' | string;
  criteria_ratings: Array<{
    criterion_id: string;
    label: string;
    rating: number;
    max_rating: number;
    note?: string;
  }>;
  overall_notes?: string | null;
  interview_score: number;
  result?: string | null;
  scored_by?: string | null;
  scored_at: string;
  updated_at: string;
}

export interface FinalPerformanceSnapshotDetail {
  application_id: number;
  job_id: number;
  status: 'Complete' | 'Pending' | string;
  final_score?: number | null;
  partial_score: number;
  completed_weight_pct: number;
  missing_component_policy: string;
  weights_used: FinalPerformanceWeights;
  effective_weights: FinalPerformanceWeights;
  breakdown: FinalScoreBreakdownRow[];
  job_match_score?: number | null;
  assessment_score?: number | null;
  initial_interview_score?: number | null;
  final_interview_score?: number | null;
  calculated_at?: string | null;
}

export interface HRJobOfferDetail {
  id: number;
  application_id: number;
  job_id: number;
  position_title: string;
  salary: string;
  start_date: string;
  expiry_at?: string | null;
  is_expired: boolean;
  notes?: string | null;
  offer_file_url?: string | null;
  status: 'Offer Sent' | 'Accepted' | 'Declined' | 'Expired' | string;
  applicant_response_note?: string | null;
  sent_by?: string | null;
  sent_at: string;
  responded_at?: string | null;
  expired_at?: string | null;
}

export interface StaffApplicationEvaluationBundle {
  application_id: number;
  job_id: number;
  application_status: string;
  hr_decision?: 'Selected' | 'Not Selected' | string | null;
  hr_decision_note?: string | null;
  hr_decision_at?: string | null;
  hr_decision_by?: string | null;
  rubric_config: InterviewRubricConfig;
  initial_interview?: InterviewScorecardDetail | null;
  final_interview?: InterviewScorecardDetail | null;
  final_performance: FinalPerformanceSnapshotDetail;
  offer?: HRJobOfferDetail | null;
}

export interface JobFinalistRankingRow {
  rank: number;
  application_id: number;
  candidate_name: string;
  candidate_email: string;
  application_status: string;
  below_minimum_proceeded: boolean;
  hr_decision?: string | null;
  offer_status?: string | null;
  final_performance: FinalPerformanceSnapshotDetail;
}

const phase7Service = {
  async getInterviewRubricConfig(): Promise<InterviewRubricConfig> {
    const res = await api.get('/system-config/interview-rubric');
    return res.data;
  },

  async updateInterviewRubricConfig(
    criteria: RubricCriterionConfig[]
  ): Promise<InterviewRubricConfig> {
    const res = await api.put('/system-config/interview-rubric', { criteria });
    return res.data;
  },

  async resetInterviewRubricConfig(): Promise<InterviewRubricConfig> {
    const res = await api.post('/system-config/interview-rubric/reset');
    return res.data;
  },

  async getFinalPerformanceConfig(): Promise<FinalPerformanceConfig> {
    const res = await api.get('/system-config/final-performance');
    return res.data;
  },

  async updateFinalPerformanceConfig(body: {
    weights?: FinalPerformanceWeights;
    missing_component_policy?: string;
  }): Promise<FinalPerformanceConfig> {
    const res = await api.put('/system-config/final-performance', body);
    return res.data;
  },

  async getApplicationEvaluation(
    applicationId: number | string
  ): Promise<StaffApplicationEvaluationBundle> {
    const res = await api.get(`/evaluations/applications/${applicationId}`);
    return res.data;
  },

  async recordInterviewScore(
    applicationId: number | string,
    body: {
      stage: 'initial' | 'final';
      interview_id?: number | null;
      criteria_ratings: Array<{
        criterion_id: string;
        label?: string;
        rating: number;
        note?: string;
      }>;
      overall_notes?: string;
      result?: 'Passed' | 'Not Selected' | 'Completed';
    }
  ): Promise<{
    scorecard: InterviewScorecardDetail;
    final_performance: FinalPerformanceSnapshotDetail;
    application_status: string;
  }> {
    const res = await api.post(`/evaluations/applications/${applicationId}/interview-score`, body);
    return res.data;
  },

  async getJobRanking(jobId: number | string): Promise<{
    job_id: number;
    job_code: string;
    job_title: string;
    candidates: JobFinalistRankingRow[];
  }> {
    const res = await api.get(
      `/evaluations/jobs/${encodeURIComponent(String(jobId))}/ranking`
    );
    return res.data;
  },

  async recordDecision(
    applicationId: number | string,
    body: {
      decision: 'Selected' | 'Not Selected';
      note?: string;
      message_to_applicant?: string;
    }
  ): Promise<StaffApplicationEvaluationBundle> {
    const res = await api.post(`/evaluations/applications/${applicationId}/decision`, body);
    return res.data;
  },

  async saveOffer(
    applicationId: number | string,
    body: {
      position_title: string;
      salary: string;
      start_date: string;
      expiry_at?: string | null;
      notes?: string;
      offer_file_url?: string | null;
    }
  ): Promise<HRJobOfferDetail> {
    const res = await api.post(`/evaluations/applications/${applicationId}/offer`, body);
    return res.data;
  },

  async markOfferSigned(
    applicationId: number | string,
    note?: string
  ): Promise<HRJobOfferDetail> {
    const res = await api.post(`/evaluations/applications/${applicationId}/offer/mark-signed`, {
      note: note || null,
    });
    return res.data;
  },

  async uploadOfferFile(
    applicationId: number | string,
    file: File
  ): Promise<{ offer_file_url: string; filename: string }> {
    const fd = new FormData();
    fd.append('file', file);
    const res = await api.post(
      `/evaluations/applications/${applicationId}/offer-file`,
      fd,
      { headers: { 'Content-Type': 'multipart/form-data' } }
    );
    return res.data;
  },

  async getMyOffers(): Promise<SanitizedApplicantOffer[]> {
    const res = await api.get('/evaluations/my/offers');
    const items = Array.isArray(res.data) ? res.data : [];
    return items
      .map((it) => sanitizeOfferForApplicantView(it))
      .filter((it): it is SanitizedApplicantOffer => Boolean(it));
  },

  async respondToOffer(
    applicationId: number | string,
    action: 'accept' | 'decline',
    note?: string
  ): Promise<SanitizedApplicantOffer> {
    const res = await api.post(`/evaluations/my/${applicationId}/offer/respond`, {
      action,
      note: note || null,
    });
    const sanitized = sanitizeOfferForApplicantView(res.data);
    if (!sanitized) {
      throw new Error('Could not process offer response.');
    }
    return sanitized;
  },
};

export default phase7Service;
