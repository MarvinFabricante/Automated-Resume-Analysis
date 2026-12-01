export function canManageJobsForRole(role?: string | null): boolean;

export function formatApplicantClosingLabel(closingAtIso?: string | null): string | null;

export function isJobClosingSoon(
  job?: {
    closing_soon?: boolean;
    closing_at?: string | null;
    status?: string;
    is_active?: boolean;
  } | null,
  nowMs?: number
): boolean;

export function formatClosedReasonLabel(closedReason?: string | null): string | null;
