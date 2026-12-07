/**
 * Shared formatting and parsing helpers for public Careers and Job Details views.
 * Keeps wording clear, applicant-friendly, and free of raw placeholders or truncation.
 */

import { Job } from '../types';
import { isNoValueRequirement } from './criterionStatus';
import { isTokenExpired } from './token';

export interface StructuredTextBlock {
  type: 'paragraph' | 'bullets';
  items: string[];
}

export interface ClosingDeadlineInfo {
  label: string;
  formattedDate: string;
  isUrgent: boolean;
  isExpired: boolean;
}

const PLACEHOLDER_SKILL_VALUES = new Set([
  'none',
  'n/a',
  'na',
  'not required',
  'not applicable',
  'no specific requirements listed.',
  'no specific requirements listed',
  '-',
  '--',
]);

/**
 * Splits comma, semicolon, pipe, bullet, or newline-separated skill requirements
 * into clean, deduplicated skill chips.
 */
export const parseSkillTags = (raw?: string | string[] | null): string[] => {
  if (!raw) return [];
  const rawList = Array.isArray(raw)
    ? raw
    : String(raw)
        .replace(/\r\n/g, '\n')
        .split(/[\n,;|•]+/);

  const seen = new Set<string>();
  const result: string[] = [];

  for (const entry of rawList) {
    const cleaned = String(entry || '')
      .replace(/^[-*•\d.)\s]+/, '')
      .trim();
    if (!cleaned) continue;
    const lower = cleaned.toLowerCase();
    if (PLACEHOLDER_SKILL_VALUES.has(lower)) continue;
    if (seen.has(lower)) continue;
    seen.add(lower);
    result.push(cleaned);
  }

  return result;
};

/**
 * Parses a multi-line job description or responsibilities block into clean
 * paragraphs and bulleted lists so long text is easy to scan.
 */
export const parseStructuredTextBlocks = (raw?: string | null): StructuredTextBlock[] => {
  if (!raw) return [];
  const lines = String(raw)
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.trim());

  const blocks: StructuredTextBlock[] = [];
  let currentBullets: string[] = [];
  let currentParagraphLines: string[] = [];

  const flushBullets = () => {
    if (currentBullets.length > 0) {
      blocks.push({ type: 'bullets', items: currentBullets });
      currentBullets = [];
    }
  };

  const flushParagraph = () => {
    if (currentParagraphLines.length > 0) {
      blocks.push({ type: 'paragraph', items: [currentParagraphLines.join(' ')] });
      currentParagraphLines = [];
    }
  };

  for (const line of lines) {
    if (!line) {
      flushBullets();
      flushParagraph();
      continue;
    }

    const bulletMatch = line.match(/^(?:[-*•▪▸]|(?:\d+[.)]))\s+(.+)$/);
    if (bulletMatch) {
      flushParagraph();
      const content = bulletMatch[1].trim();
      if (content) currentBullets.push(content);
    } else {
      flushBullets();
      currentParagraphLines.push(line);
    }
  }

  flushBullets();
  flushParagraph();

  return blocks;
};

const parseUtcTimestamp = (dateVal?: string | Date | null): Date | null => {
  if (!dateVal) return null;
  if (dateVal instanceof Date) {
    return Number.isNaN(dateVal.getTime()) ? null : dateVal;
  }
  const trimmed = String(dateVal).trim();
  if (!trimmed) return null;
  const normalized =
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(trimmed) && !/(Z|[+-]\d{2}:?\d{2})$/i.test(trimmed)
      ? `${trimmed}Z`
      : trimmed;
  const parsed = new Date(normalized);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

/**
 * Formats a date string into a clean readable calendar date (e.g., "Apr 15, 2026").
 */
export const formatJobCalendarDate = (dateVal?: string | Date | null): string | null => {
  const parsed = parseUtcTimestamp(dateVal);
  if (!parsed) return null;
  return parsed.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
};

/**
 * Returns a plain-English closing deadline summary and urgency flag.
 */
export const getClosingDeadlineInfo = (
  closingAt?: string | null,
  isActive: boolean = true
): ClosingDeadlineInfo | null => {
  const parsed = parseUtcTimestamp(closingAt);
  if (!parsed) return null;

  const formattedDate = parsed.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

  const now = new Date();
  const diffMs = parsed.getTime() - now.getTime();
  const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));

  if (!isActive || diffMs <= 0) {
    return {
      label: `Closed on ${formattedDate}`,
      formattedDate,
      isUrgent: false,
      isExpired: true,
    };
  }

  if (diffDays <= 1) {
    return {
      label: diffDays === 0 ? 'Closes today' : 'Closes tomorrow',
      formattedDate,
      isUrgent: true,
      isExpired: false,
    };
  }

  if (diffDays <= 3) {
    return {
      label: `Closes in ${diffDays} days`,
      formattedDate,
      isUrgent: true,
      isExpired: false,
    };
  }

  return {
    label: `Apply by ${formattedDate}`,
    formattedDate,
    isUrgent: false,
    isExpired: false,
  };
};

/**
 * Infers a clear, everyday experience level label from the title and experience requirements.
 */
export const getExperienceLevelLabel = (
  title?: string | null,
  experienceRequirements?: string | null
): string => {
  const combined = `${title || ''} ${experienceRequirements || ''}`.toLowerCase();
  if (
    combined.includes('director') ||
    combined.includes('head of') ||
    combined.includes('manager') ||
    combined.includes('supervisor') ||
    combined.includes('lead')
  ) {
    return 'Leadership / Supervisory';
  }
  if (combined.includes('senior') || combined.includes('sr.') || combined.includes('principal')) {
    return 'Senior Level';
  }
  if (
    combined.includes('intern') ||
    combined.includes('ojt') ||
    combined.includes('trainee')
  ) {
    return 'Internship / Trainee';
  }
  if (
    combined.includes('junior') ||
    combined.includes('entry') ||
    combined.includes('fresh grad') ||
    combined.includes('assistant') ||
    combined.includes('associate')
  ) {
    return 'Entry Level';
  }
  if (isNoValueRequirement(experienceRequirements)) {
    return 'Open to All Levels';
  }
  return 'Mid Level';
};

/**
 * Formats requirement fields in warm, applicant-friendly plain English.
 */
export const formatApplicantRequirement = (
  value: string | null | undefined,
  kind: 'education' | 'experience' | 'certifications'
): { text: string; isOptional: boolean } => {
  if (isNoValueRequirement(value)) {
    if (kind === 'education') {
      return {
        text: 'No specific degree required. Applicants from all educational backgrounds are welcome.',
        isOptional: true,
      };
    }
    if (kind === 'experience') {
      return {
        text: 'No prior work experience required. Fresh graduates and career starters are encouraged to apply.',
        isOptional: true,
      };
    }
    return {
      text: 'No required licenses or certifications. Relevant training or credentials are a plus.',
      isOptional: true,
    };
  }

  return {
    text: String(value).trim(),
    isOptional: false,
  };
};

/**
 * Detects whether a job includes an online assessment step.
 */
export const hasJobAssessment = (job?: Partial<Job> | null): boolean => {
  if (!job) return false;
  return Boolean(job.job_has_assessment || job.assessment_form_url || job.assessment_form_id);
};

/**
 * Resolves the correct application route for authenticated candidates vs guest visitors.
 */
export const resolveApplyPath = (jobId?: string | number | null): string => {
  const token = typeof localStorage !== 'undefined' ? localStorage.getItem('token') : null;
  const role =
    typeof localStorage !== 'undefined' ? (localStorage.getItem('role') || '').toUpperCase() : '';
  const isAuthCandidate = Boolean(token && !isTokenExpired(token) && role === 'CANDIDATE');

  if (jobId !== undefined && jobId !== null && String(jobId).trim() !== '') {
    const encoded = encodeURIComponent(String(jobId));
    return isAuthCandidate ? `/candidate/apply/${encoded}` : `/guest/apply/${encoded}`;
  }
  return isAuthCandidate ? '/candidate/apply' : '/guest/apply';
};
