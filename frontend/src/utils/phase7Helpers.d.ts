export interface FinalPerformanceWeights {
  job_match: number;
  assessment: number;
  initial_interview: number;
  final_interview: number;
}

export const DEFAULT_FINAL_PERFORMANCE_WEIGHTS: FinalPerformanceWeights;

export function validateFinalPerformanceWeights(
  weights?: Partial<FinalPerformanceWeights> | null
): {
  valid: boolean;
  sum: number;
  error: string | null;
};

export function computeRubricScore100(
  ratings: Array<{ rating: number } | number>
): number;

export interface FinalScoreBreakdownRow {
  key: string;
  label: string;
  applicable: boolean;
  completed: boolean;
  raw_score: number | null;
  configured_weight: number;
  effective_weight: number;
  contribution: number | null;
  status_label: 'Scored' | 'Pending' | 'Not applicable' | string;
}

export function computeFinalPerformanceBreakdownClient(params?: {
  configuredWeights?: FinalPerformanceWeights;
  jobHasAssessment?: boolean;
  jobMatchScore?: number | null;
  assessmentScore?: number | null;
  initialInterviewScore?: number | null;
  finalInterviewScore?: number | null;
  missingComponentPolicy?: string;
}): {
  status: 'Complete' | 'Pending';
  final_score: number | null;
  partial_score: number;
  completed_weight_pct: number;
  missing_component_policy: string;
  weights_used: FinalPerformanceWeights;
  breakdown: FinalScoreBreakdownRow[];
};

export interface SanitizedApplicantOffer {
  offer_id: number;
  application_id: number;
  job_id: number;
  job_code: string;
  position_title: string;
  salary: string;
  start_date: string;
  expiry_at: string | null;
  is_expired: boolean;
  notes: string;
  offer_file_url: string | null;
  status: 'Offer Sent' | 'Accepted' | 'Declined' | 'Expired' | string;
  applicant_response_note: string | null;
  sent_at: string | null;
  responded_at: string | null;
}

export function sanitizeOfferForApplicantView(
  raw: unknown
): SanitizedApplicantOffer | null;
