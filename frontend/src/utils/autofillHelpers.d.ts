import type { ApplicantProfileData, ExtractedResumeData } from '../services/recruitmentFlowService';

export type AutofillSectionKey =
  | 'personal'
  | 'education'
  | 'experience'
  | 'skills'
  | 'certifications'
  | 'languages'
  | 'availability';

export interface AnalyzedAutofillSection {
  key: AutofillSectionKey;
  label: string;
  foundCount: number;
  willFillCount: number;
  alreadyFilledCount: number;
  detailText: string;
}

export interface AnalyzedResumeSummary {
  sections: AnalyzedAutofillSection[];
  totalFound: number;
  totalWillFill: number;
  totalAlreadyFilled: number;
  summaryText: string;
  preservedNoticeText: string;
}

export const AUTOFILL_SECTIONS: AutofillSectionKey[];

export function analyzeExtractedResume(
  currentProfile: ApplicantProfileData | Partial<ApplicantProfileData> | null | undefined,
  extractedData: ExtractedResumeData | null | undefined,
  opts?: { allowContactEmail?: boolean }
): AnalyzedResumeSummary;

export function applySelectedAutofill(
  currentProfile: ApplicantProfileData,
  extractedData: ExtractedResumeData | null | undefined,
  selectedSections?: AutofillSectionKey[],
  opts?: { allowContactEmail?: boolean }
): {
  profile: ApplicantProfileData;
  filledCount: number;
  skippedCount: number;
};
