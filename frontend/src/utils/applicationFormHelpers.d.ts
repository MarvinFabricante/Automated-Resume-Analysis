import type { ApplicantProfileData } from '../services/recruitmentFlowService';
import type { ReminderContext } from '../components/application/ReminderModal';

export const APPLICATION_FORM_STEPS: Array<{
  id: number;
  title: string;
  short: string;
}>;

export const REMINDER_CONTEXTS: ReminderContext[];

export function canonicalizeFieldKey(fieldKey: string): string;

export function isFieldFilledFromResume(
  fieldSources: Record<string, string> | undefined | null,
  fieldKey: string
): boolean;

export function isFieldUncertain(
  uncertainFields: string[] | undefined | null,
  fieldKey: string
): boolean;

export function markProfileFieldTyped(
  profile: ApplicantProfileData,
  fieldKey: string
): ApplicantProfileData;

export function clearProfileFieldSource(
  profile: ApplicantProfileData,
  fieldKey: string
): ApplicantProfileData;

export function hasAttachedResume(profile: ApplicantProfileData | null | undefined): boolean;

export function validateApplicationStep(
  profile: ApplicantProfileData,
  step: number,
  confirmedCorrect?: boolean,
  options?: { requireResumeUpload?: boolean }
): Record<string, string>;

export function shouldAutoShowReminderModal(params: {
  context: ReminderContext;
  shownInApplication?: Record<string, boolean>;
  dismissedTipModals?: Record<string, boolean>;
  force?: boolean;
}): boolean;
