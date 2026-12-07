/**
 * Phase 5 Helpers: HR Job Management Permissions, Auto-Close Formatting,
 * and Applicant Closing Badges (zero exact counts exposed to applicants).
 */

/**
 * Check whether a user role is permitted to manage jobs (create, edit, publish, close, reopen, archive).
 * Phase 5: Only HR manages jobs; Admin has read-only oversight and global System Configuration.
 * @param {string | null | undefined} role
 * @returns {boolean}
 */
export function canManageJobsForRole(role) {
  return String(role || '').trim().toUpperCase() === 'HR';
}

function parseUtcIso(iso) {
  if (!iso) return null;
  const trimmed = String(iso).trim();
  if (!trimmed) return null;
  const normalized =
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(trimmed) && !/(Z|[+-]\d{2}:?\d{2})$/i.test(trimmed)
      ? `${trimmed}Z`
      : trimmed;
  const dt = new Date(normalized);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

/**
 * Format applicant-facing closing date label ("Applications close on [date]").
 * Never exposes application counts or caps.
 * @param {string | null | undefined} closingAtIso
 * @returns {string | null}
 */
export function formatApplicantClosingLabel(closingAtIso) {
  const dt = parseUtcIso(closingAtIso);
  if (!dt) return null;
  const formatted = dt.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  return `Applications close on ${formatted}`;
}

/**
 * Determine whether a job should show the "Closing soon" badge (within 3 days of closing_at).
 * @param {{ closing_soon?: boolean, closing_at?: string | null, status?: string, is_active?: boolean }} job
 * @param {number} [nowMs]
 * @returns {boolean}
 */
export function isJobClosingSoon(job, nowMs = Date.now()) {
  if (!job) return false;
  if (typeof job.closing_soon === 'boolean') return job.closing_soon;
  const st = String(job.status || (job.is_active !== false ? 'ACTIVE' : 'CLOSED')).toUpperCase();
  if (st !== 'ACTIVE') return false;
  const dt = parseUtcIso(job.closing_at);
  if (!dt) return false;
  const diff = dt.getTime() - nowMs;
  return diff > 0 && diff <= 3 * 24 * 60 * 60 * 1000;
}

/**
 * Human-readable HR label for how a job was closed.
 * @param {string | null | undefined} closedReason
 * @returns {string | null}
 */
export function formatClosedReasonLabel(closedReason) {
  const r = String(closedReason || '').trim().toLowerCase();
  if (r === 'deadline_reached') return 'Auto-closed (deadline reached)';
  if (r === 'cap_reached') return 'Auto-closed (application cap reached)';
  if (r === 'manual') return 'Closed by HR';
  return null;
}
