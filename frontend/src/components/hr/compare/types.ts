import { Application } from '../../../types';
import { RequirementEvaluation } from '../../common/RequirementEvidence';

export interface CandidateComparisonData extends Partial<Application> {
  id: number;
  name: string;
  preferredJob?: string;
  applied_job_title?: string;
  applied_job_id?: number;
  applicant_id?: number;
  email?: string;
  phone?: string;
  location?: string;
  company?: string;
  job_title?: string;
  relevance?: string;
  skills_reason?: string;
  experience_reason?: string;
  education_reason?: string;
  certifications_reason?: string;
  skills_status?: string;
  experience_status?: string;
  education_status?: string;
  certifications_status?: string;
  required_degree?: string;
  candidate_degree?: string;
  required_certifications?: string;
  skills?: string[];
  matched_skills?: string[];
  missing_skills?: string[];
  requirement_evaluations?: RequirementEvaluation[];
  transferable_skills?: string[];
  strengths?: string[];
  weaknesses?: string[];
  recommendations?: string[];
  skillsScore?: number;
  experienceScore?: number;
  educationScore?: number;
  education_score?: number;
  education_needs_manual_review?: boolean;
  highest_educational_attainment?: string;
  degree?: string;
  certificationsScore?: number;
  certifications_score?: number;
  candidate_certifications?: string;
  certifications?: string;
  completeness_score?: number;
  completeness_status?: string;
  missing_sections?: string[];
  hr_shortlist_notes?: string;
  matchScore?: number;
  ats_match_score?: number;
  gemini_match_score?: number | null;
  ai_rank?: number | null;
  fit_verdict?: string;
  ai_reasoning?: string;
  key_differentiator?: string;
  score_breakdown_explanation?: string;
  onboarding_note?: string;
  interview_questions?: string[];
  ai_powered?: boolean;
  ai_summary?: string;
  profileImage?: string | null;
  profile_image_url?: string | null;
  isRuleBased?: boolean;
}

export interface ServerComparisonReferenceJob {
  id: number;
  job_title: string;
  department?: string;
  location?: string;
  skills_requirements?: string;
  experience_requirements?: string;
  education_requirements?: string;
  certifications_requirements?: string;
}

export interface ServerAIComparisonPayload {
  ai_powered?: boolean;
  model?: string | null;
  evaluated_for_job?: string;
  overall_summary?: string;
  recommended_candidate?: string;
  recommended_application_id?: number | null;
  decision_rationale?: string;
  criterion_comparison?: {
    skills_fit?: string;
    experience_fit?: string;
    education_fit?: string;
    certifications_fit?: string;
    [key: string]: string | undefined;
  };
  comparative_insights?: string[];
  hiring_next_steps?: string[];
}

export interface ServerComparisonResponse {
  reference_job?: ServerComparisonReferenceJob | null;
  is_cross_job?: boolean;
  note?: string | null;
  ai_comparison?: ServerAIComparisonPayload | null;
  candidates?: any[];
}

export interface CategoryWinnersMap {
  match?: CandidateComparisonData | null;
  skills?: CandidateComparisonData | null;
  experience?: CandidateComparisonData | null;
  education?: CandidateComparisonData | null;
  certifications?: CandidateComparisonData | null;
  completeness?: CandidateComparisonData | null;
}

export const MAX_COMPARE_CANDIDATES = 3;

export const resolveCandidateAvatarSrc = (
  candidate: Pick<CandidateComparisonData, 'profileImage' | 'profile_image_url'> | null | undefined
): string | null => {
  if (!candidate) return null;
  const raw = (candidate.profileImage || candidate.profile_image_url || '').trim();
  return raw || null;
};

export const cleanDisplayText = (
  value: string | null | undefined,
  fallback = 'Not specified'
): string => {
  if (!value) return fallback;
  const trimmed = String(value).trim();
  if (!trimmed) return fallback;
  const lower = trimmed.toLowerCase();
  if (lower === 'n/a' || lower === 'na' || lower === 'none' || lower === 'null' || lower === 'undefined') {
    return fallback;
  }
  return trimmed;
};
