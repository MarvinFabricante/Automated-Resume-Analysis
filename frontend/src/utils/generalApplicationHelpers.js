import { stripApplicantPercentages } from './softEligibilityHelpers.js';

export const NO_SUITABLE_JOBS_MESSAGE =
  "We couldn't find an open position that matches your profile right now. You can check again when new positions are posted.";

/**
 * Clean 1–2 plain-language fit reasons and guarantee zero percentages or scores.
 * @param {unknown} reasons
 * @returns {string[]}
 */
export function sanitizeRecommendationReasons(reasons) {
  if (!Array.isArray(reasons)) return [];
  const cleaned = [];
  for (const item of reasons) {
    const raw = stripApplicantPercentages(String(item || '')).trim();
    if (!raw) continue;
    const ended = /[.!?]$/.test(raw) ? raw : `${raw}.`;
    cleaned.push(ended);
    if (cleaned.length >= 2) break;
  }
  return cleaned;
}

/**
 * Build the Specific Job flow URL starting directly at job-specific follow-up questions
 * (form already populated from ApplicantProfile — no second upload).
 * @param {string | number} jobId
 * @returns {string}
 */
export function buildChosenJobFollowupsUrl(jobId) {
  const id = String(jobId || '').trim();
  if (!id) return '/candidate/findjobs';
  return `/candidate/apply/${encodeURIComponent(id)}?stage=followups`;
}

/**
 * Check whether an applicant can choose a recommended position right now.
 * @param {{ atApplicationLimit?: boolean, jobId?: string | number }} opts
 */
export function canChooseRecommendedJob(opts = {}) {
  const { atApplicationLimit = false, jobId = '' } = opts;
  return !atApplicationLimit && Boolean(String(jobId || '').trim());
}
