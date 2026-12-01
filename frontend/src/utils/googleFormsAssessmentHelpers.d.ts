export const ASSESSMENT_STATUS_STEPS: string[];

export interface GoogleFormLinkValidationResult {
  valid: boolean;
  normalizedUrl: string | null;
  error: string | null;
}

export interface SanitizedApplicantAssessment {
  assignment_id: number;
  application_id: number;
  job_id: number;
  job_code: string;
  job_title: string;
  application_code: string;
  status: 'Assigned' | 'In progress' | 'Submitted' | 'Scored' | string;
  completed: boolean;
  completed_label: string | null;
  instructions: string;
  deadline_at: string | null;
  is_past_deadline: boolean;
  assigned_at: string | null;
  started_at: string | null;
  submitted_at: string | null;
  embed_url: string;
  open_in_new_tab_url: string;
}

export function validateGoogleFormResponderLink(
  rawUrl?: string | null
): GoogleFormLinkValidationResult;

export function extractGoogleFormId(rawIdOrUrl?: string | null): string | null;

export function extractPrefillEntryKey(url?: string | null): string | null;

export function computeAssessmentPercentage(
  earnedPoints?: number | string | null,
  maxPoints?: number | string | null
): number | null;

export function getApplicantAssessmentCompletionLabel(
  status?: string | null
): string | null;

export function sanitizeAssessmentForApplicantView(
  raw: unknown
): SanitizedApplicantAssessment | null;
