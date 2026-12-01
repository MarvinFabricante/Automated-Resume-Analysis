/**
 * Phase 6 Helpers: Google Forms responder link validation, prefill extraction,
 * 0-100 score calculation, and strict applicant-safe view helpers (zero scores/answers).
 */

export const ASSESSMENT_STATUS_STEPS = ['Assigned', 'In progress', 'Submitted', 'Scored'];

/**
 * Validate a Google Form responder link attached to a job posting.
 * Empty/null is valid because attaching an assessment is optional per job.
 * Only https://docs.google.com/forms/... (not /edit) or https://forms.gle/... responder links are allowed.
 */
export function validateGoogleFormResponderLink(rawUrl) {
  if (rawUrl === null || rawUrl === undefined) {
    return { valid: true, normalizedUrl: null, error: null };
  }
  let val = String(rawUrl).trim();
  if (!val) {
    return { valid: true, normalizedUrl: null, error: null };
  }

  if (val.toLowerCase().startsWith('forms.gle/')) {
    val = `https://${val}`;
  }

  let parsed;
  try {
    parsed = new URL(val);
  } catch {
    return {
      valid: false,
      normalizedUrl: null,
      error:
        'Invalid Google Form link: only https://docs.google.com/forms/... or https://forms.gle/... responder links are allowed.',
    };
  }

  if (parsed.protocol.toLowerCase() !== 'https:') {
    return {
      valid: false,
      normalizedUrl: null,
      error:
        'Invalid Google Form link: only https://docs.google.com/forms/... or https://forms.gle/... responder links are allowed.',
    };
  }

  const host = (parsed.hostname || '').toLowerCase();
  const pathname = parsed.pathname || '';

  if (host === 'forms.gle') {
    const slug = pathname.replace(/^\/+|\/+$/g, '');
    if (!slug || slug.includes('/')) {
      return {
        valid: false,
        normalizedUrl: null,
        error: 'Invalid forms.gle responder link.',
      };
    }
    return { valid: true, normalizedUrl: val, error: null };
  }

  if (host === 'docs.google.com' && pathname.startsWith('/forms/')) {
    const cleanPath = pathname.replace(/\/+$/, '');
    if (cleanPath.endsWith('/edit')) {
      return {
        valid: false,
        normalizedUrl: null,
        error:
          'Please provide the Google Form responder link (/viewform or forms.gle/...), not the /edit editor link.',
      };
    }
    return { valid: true, normalizedUrl: val, error: null };
  }

  return {
    valid: false,
    normalizedUrl: null,
    error:
      'Invalid Google Form link: only https://docs.google.com/forms/... or https://forms.gle/... responder links are allowed.',
  };
}

/**
 * Extract Google Form ID from an editor URL (/forms/d/<ID>/edit) or raw ID string.
 * Ignores published responder IDs (/forms/d/e/<PUB_ID>/viewform).
 */
export function extractGoogleFormId(rawIdOrUrl) {
  if (!rawIdOrUrl) return null;
  const s = String(rawIdOrUrl).trim();
  if (!s) return null;
  const match = s.match(/\/forms\/(?:u\/\d+\/)?d\/(?!e\/)([A-Za-z0-9_-]{15,})/);
  if (match) return match[1];
  if (/^[A-Za-z0-9_-]{15,}$/.test(s) && !s.includes('/')) return s;
  return null;
}

/**
 * Extract `entry.<digits>` from a prefilled Google Form link if present.
 */
export function extractPrefillEntryKey(url) {
  if (!url) return null;
  try {
    const parsed = new URL(String(url));
    for (const key of parsed.searchParams.keys()) {
      if (/^entry\.\d+$/.test(key)) {
        return key;
      }
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Convert earned points over max points to a 0-100 score.
 */
export function computeAssessmentPercentage(earnedPoints, maxPoints) {
  const earned = Number(earnedPoints);
  const max = Number(maxPoints);
  if (!Number.isFinite(earned) || !Number.isFinite(max) || max <= 0) {
    return null;
  }
  const pct = Math.max(0, Math.min(100, (earned / max) * 100));
  return Math.round(pct * 100) / 100;
}

/**
 * Applicant-facing completion label: NEVER returns scores, points, or answers.
 */
export function getApplicantAssessmentCompletionLabel(status) {
  const normalized = String(status || '').trim();
  if (normalized === 'Submitted' || normalized === 'Scored') {
    return 'Assessment completed';
  }
  return null;
}

/**
 * Defensive sanitizer ensuring applicant state never holds scores, points, or raw answers.
 */
export function sanitizeAssessmentForApplicantView(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const status = ASSESSMENT_STATUS_STEPS.includes(raw.status) ? raw.status : 'Assigned';
  const completed = status === 'Submitted' || status === 'Scored';
  return {
    assignment_id: Number(raw.assignment_id || raw.id || 0),
    application_id: Number(raw.application_id || 0),
    job_id: Number(raw.job_id || 0),
    job_code: String(raw.job_code || ''),
    job_title: String(raw.job_title || ''),
    application_code: String(raw.application_code || ''),
    status,
    completed,
    completed_label: completed ? 'Assessment completed' : null,
    instructions: String(raw.instructions || ''),
    deadline_at: raw.deadline_at || null,
    is_past_deadline: Boolean(raw.is_past_deadline),
    assigned_at: raw.assigned_at || null,
    started_at: raw.started_at || null,
    submitted_at: raw.submitted_at || null,
    embed_url: String(raw.embed_url || ''),
    open_in_new_tab_url: String(raw.open_in_new_tab_url || ''),
  };
}
