import type { ApplicantProfileData } from '../services/recruitmentFlowService';

export const BELOW_MINIMUM_HR_FLAG: string;
export const NEUTRAL_BELOW_MINIMUM_MESSAGE: string;
export const SUBMIT_ANYWAY_CONFIRMATION_TEXT: string;

export function stripApplicantPercentages(text?: string | null): string;

export function areAllFollowupsAnswered(
  questions: Array<{ id: string }>,
  answersById: Record<string, { answer?: string; details?: string; years?: string | number | null }>
): boolean;

export function buildFollowupAnswersPayload(
  questions: Array<{
    id: string;
    field?: string;
    category?: string;
    requirement?: string;
  }>,
  answersById: Record<string, { answer?: string; details?: string; years?: string | number | null }>
): Array<{
  id: string;
  field: string;
  category: string;
  requirement: string;
  answer: string;
  details: string;
  years: number | null;
}>;

export function canProceedToSubmit(
  eligibilityResult: {
    evaluation_id?: number;
    inputs_hash?: string;
    passed?: boolean;
  } | null,
  acknowledgedAt?: string | null
): boolean;

export function buildApplicationSubmitPayload(params: {
  jobId: string | number;
  profile: ApplicantProfileData;
  formSnapshot: Record<string, any>;
  followupQuestions: any[];
  followupAnswers: any[];
  evaluationId: number;
  inputsHash: string;
}): Record<string, any>;
