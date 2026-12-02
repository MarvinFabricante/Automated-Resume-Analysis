export type TrackerStageKey =
  | 'submitted'
  | 'under_review'
  | 'shortlisted'
  | 'initial_interview'
  | 'assessment'
  | 'final_interview'
  | 'decision'
  | 'offer';

export type TrackerStageState =
  | 'done'
  | 'active'
  | 'upcoming'
  | 'not_required'
  | 'not_applicable';

export type ResultOutcome =
  | 'pending'
  | 'awaiting'
  | 'passed'
  | 'selected'
  | 'not_selected'
  | 'offer_sent'
  | 'offer_accepted'
  | 'offer_declined'
  | 'offer_expired';

export interface StatusHistoryRecord {
  id?: number | string;
  old_status?: string | null;
  new_status?: string | null;
  changed_by?: string | null;
  change_type?: string | null;
  reason?: string | null;
  created_at?: string | null;
  timestamp?: string | null;
}

export interface InterviewRecord {
  id?: number | string;
  job_application_id?: number | string;
  combined_application_ids?: Array<number | string>;
  interview_stage?: string | null;
  status?: string | null;
  start_time?: string | null;
  end_time?: string | null;
  title?: string | null;
  created_at?: string | null;
}

export interface ComputedTrackerStage {
  key: TrackerStageKey;
  index: number;
  label: string;
  state: TrackerStageState;
  skipped: boolean;
  skippedNote?: string;
  timestamp?: string | null;
  dateLabel?: string | null;
  subtitle: string;
  badgeText?: string;
  outcome?: ResultOutcome;
}

export interface WithdrawalInfo {
  isWithdrawn: boolean;
  withdrawnAt: string | null;
  withdrawnDateLabel: string | null;
  reasonCategory:
    | 'Withdrawn by applicant'
    | 'Account deletion requested'
    | 'Hired elsewhere in company';
  detailNote?: string | null;
}

export interface ComputedApplicationTracker {
  normalizedStatus: string;
  displayStatus: string;
  isWithdrawn: boolean;
  isPassed: boolean;
  isSelected: boolean;
  isNotSelected: boolean;
  isOfferSent: boolean;
  isOfferAccepted: boolean;
  isOfferDeclined: boolean;
  isOfferExpired: boolean;
  isResolved: boolean;
  isActive: boolean;
  isOnHold: boolean;
  isReadOnly: boolean;
  currentStageIndex: number; // -1 when withdrawn
  completedStagesCount: number;
  totalStages: number;
  resultOutcome: ResultOutcome;
  withdrawalInfo: WithdrawalInfo | null;
  stages: ComputedTrackerStage[];
  skippedStageKeys: TrackerStageKey[];
}

export const TRACKER_STAGE_DEFINITIONS: Array<{
  key: TrackerStageKey;
  index: number;
  label: string;
}> = [
  { key: 'submitted', index: 0, label: 'Submitted' },
  { key: 'under_review', index: 1, label: 'Under Review' },
  { key: 'shortlisted', index: 2, label: 'Shortlisted' },
  { key: 'initial_interview', index: 3, label: 'Initial Interview' },
  { key: 'assessment', index: 4, label: 'Assessment' },
  { key: 'final_interview', index: 5, label: 'Final Interview' },
  { key: 'decision', index: 6, label: 'Decision' },
  { key: 'offer', index: 7, label: 'Offer' },
];

const INACTIVE_INTERVIEW_STATUSES = new Set([
  'CANCELED',
  'CANCELLED',
  'REJECTED',
  'NO_SHOW',
]);

export function normalizeAppStatus(status?: string | null): string {
  const s = String(status || '').trim().toUpperCase();
  if (!s || s === 'SUBMITTED' || s === 'PENDING') return 'Submitted';
  if (s === 'UNDER REVIEW' || s === 'REVIEWED' || s === 'SCREENED') return 'Under Review';
  if (s === 'SHORTLISTED' || s === 'SHORTLIST') return 'Shortlisted';
  if (
    s === 'INTERVIEW SCHEDULED' ||
    s === 'INITIAL INTERVIEW' ||
    s === 'TECHNICAL INTERVIEW' ||
    s === 'INTERVIEW'
  ) {
    return 'Interview Scheduled';
  }
  if (s === 'INTERVIEWED') return 'Interviewed';
  if (s === 'ON HOLD' || s === 'ON_HOLD') return 'On Hold';
  if (
    s === 'WITHDRAWN – HIRED ELSEWHERE IN COMPANY' ||
    s === 'WITHDRAWN - HIRED ELSEWHERE IN COMPANY' ||
    s === 'WITHDRAWN_HIRED_ELSEWHERE' ||
    (s.includes('WITHDRAWN') && s.includes('HIRED'))
  ) {
    return 'Withdrawn – hired elsewhere in company';
  }
  if (s === 'WITHDRAWN' || s === 'WITHDRAWN BY APPLICANT' || s.startsWith('WITHDRAWN')) {
    return 'Withdrawn by applicant';
  }
  if (
    s === 'PASSED INITIAL INTERVIEW' ||
    s === 'PASSED INITIAL INTERVIEW – ENDORSED FOR NEXT STAGE' ||
    s === 'PASSED INITIAL INTERVIEW - ENDORSED FOR NEXT STAGE' ||
    s === 'PASSED'
  ) {
    return 'Passed initial interview';
  }
  if (s === 'ASSESSMENT' || s === 'ASSESSMENT ASSIGNED' || s === 'ASSESSMENT COMPLETED') {
    return 'Assessment';
  }
  if (s === 'FINAL INTERVIEW' || s === 'FINAL INTERVIEW SCHEDULED') {
    return 'Final Interview';
  }
  if (s === 'SELECTED') {
    return 'Selected';
  }
  if (s === 'OFFER SENT' || s === 'OFFER_SENT') {
    return 'Offer Sent';
  }
  if (
    s === 'OFFER SIGNED' ||
    s === 'OFFER_SIGNED' ||
    s === 'SIGNED' ||
    s === 'SIGNED BY APPLICANT' ||
    s === 'CONTRACT SIGNED'
  ) {
    return 'Offer Signed';
  }
  if (s === 'OFFER ACCEPTED' || s === 'OFFER_ACCEPTED' || s === 'ACCEPTED' || s === 'HIRED') {
    return 'Offer Accepted';
  }
  if (s === 'OFFER DECLINED' || s === 'OFFER_DECLINED' || s === 'DECLINED') {
    return 'Offer Declined';
  }
  if (s === 'OFFER EXPIRED' || s === 'OFFER_EXPIRED' || s === 'EXPIRED') {
    return 'Offer Expired';
  }
  if (
    s === 'NOT SELECTED' ||
    s === 'NOT_SELECTED' ||
    s === 'REJECTED' ||
    s === 'ARCHIVED' ||
    s === 'PASSED_OVER' ||
    s === 'CLOSED'
  ) {
    return 'Not Selected';
  }
  return status ? String(status).trim() : 'Submitted';
}

export function isWithdrawnStatus(status?: string | null): boolean {
  const norm = normalizeAppStatus(status);
  return (
    norm === 'Withdrawn by applicant' ||
    norm === 'Withdrawn – hired elsewhere in company'
  );
}

export function isPassedStatus(status?: string | null): boolean {
  const norm = normalizeAppStatus(status);
  return (
    norm === 'Passed initial interview' ||
    norm === 'Assessment' ||
    norm === 'Final Interview' ||
    norm === 'Selected' ||
    norm === 'Offer Sent' ||
    norm === 'Offer Accepted' ||
    norm === 'Offer Signed'
  );
}

export function isNotSelectedStatus(status?: string | null): boolean {
  return normalizeAppStatus(status) === 'Not Selected';
}

export function isOfferTerminalStatus(status?: string | null): boolean {
  const norm = normalizeAppStatus(status);
  return (
    norm === 'Offer Accepted' ||
    norm === 'Offer Signed' ||
    norm === 'Offer Declined' ||
    norm === 'Offer Expired'
  );
}

export function isResolvedStatus(status?: string | null): boolean {
  return (
    isWithdrawnStatus(status) ||
    isNotSelectedStatus(status) ||
    isOfferTerminalStatus(status)
  );
}

export function isActiveApplicationStatus(status?: string | null): boolean {
  return !isResolvedStatus(status);
}

export function isShortlistEligibleStatus(status?: string | null): boolean {
  const norm = normalizeAppStatus(status);
  return (
    norm === 'Submitted' ||
    norm === 'Under Review' ||
    norm === 'Shortlisted' ||
    norm === 'Interview Scheduled' ||
    norm === 'Interviewed' ||
    norm === 'On Hold'
  );
}

export function getDisplayStatusLabel(status?: string | null): string {
  const rawUpper = String(status || '').trim().toUpperCase();
  if (rawUpper === 'ARCHIVED') return 'Archived';
  const norm = normalizeAppStatus(status);
  if (norm === 'Passed initial interview') return 'Passed Initial';
  if (norm === 'Withdrawn by applicant' || norm === 'Withdrawn – hired elsewhere in company') {
    return 'Withdrawn';
  }
  return norm;
}

export interface StatusBadgeMeta {
  label: string;
  badgeClass: string;
  dotClass: string;
  normalized: string;
  isArchived: boolean;
}

export function getStatusBadgeMeta(status?: string | null): StatusBadgeMeta {
  const rawUpper = String(status || '').trim().toUpperCase();
  const isArchived = rawUpper === 'ARCHIVED';
  const normalized = normalizeAppStatus(status);
  const label = getDisplayStatusLabel(status);

  if (isArchived) {
    return {
      label: 'Archived',
      badgeClass: 'bg-slate-100 text-slate-600 border-slate-200',
      dotClass: 'bg-slate-400',
      normalized,
      isArchived: true,
    };
  }

  switch (normalized) {
    case 'Submitted':
      return {
        label,
        badgeClass: 'bg-amber-50 text-amber-700 border-amber-200/90',
        dotClass: 'bg-amber-500',
        normalized,
        isArchived: false,
      };
    case 'Under Review':
      return {
        label,
        badgeClass: 'bg-blue-50 text-blue-700 border-blue-200/90',
        dotClass: 'bg-blue-500',
        normalized,
        isArchived: false,
      };
    case 'Shortlisted':
      return {
        label,
        badgeClass: 'bg-purple-50 text-purple-700 border-purple-200/90',
        dotClass: 'bg-purple-500',
        normalized,
        isArchived: false,
      };
    case 'Interview Scheduled':
      return {
        label,
        badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200/90',
        dotClass: 'bg-indigo-500',
        normalized,
        isArchived: false,
      };
    case 'Interviewed':
      return {
        label,
        badgeClass: 'bg-teal-50 text-teal-700 border-teal-200/90',
        dotClass: 'bg-teal-500',
        normalized,
        isArchived: false,
      };
    case 'Passed initial interview':
      return {
        label,
        badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200/90',
        dotClass: 'bg-emerald-500',
        normalized,
        isArchived: false,
      };
    case 'Assessment':
      return {
        label,
        badgeClass: 'bg-cyan-50 text-cyan-700 border-cyan-200/90',
        dotClass: 'bg-cyan-500',
        normalized,
        isArchived: false,
      };
    case 'Final Interview':
      return {
        label,
        badgeClass: 'bg-violet-50 text-violet-700 border-violet-200/90',
        dotClass: 'bg-violet-500',
        normalized,
        isArchived: false,
      };
    case 'Selected':
    case 'Offer Signed':
    case 'Offer Accepted':
      return {
        label,
        badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-300',
        dotClass: 'bg-emerald-600',
        normalized,
        isArchived: false,
      };
    case 'Offer Sent':
      return {
        label,
        badgeClass: 'bg-sky-50 text-sky-700 border-sky-200/90',
        dotClass: 'bg-sky-500',
        normalized,
        isArchived: false,
      };
    case 'Not Selected':
    case 'Offer Declined':
      return {
        label,
        badgeClass: 'bg-rose-50 text-rose-700 border-rose-200/90',
        dotClass: 'bg-rose-500',
        normalized,
        isArchived: false,
      };
    case 'Offer Expired':
      return {
        label,
        badgeClass: 'bg-slate-100 text-slate-600 border-slate-200',
        dotClass: 'bg-slate-400',
        normalized,
        isArchived: false,
      };
    case 'On Hold':
      return {
        label,
        badgeClass: 'bg-amber-50 text-amber-800 border-amber-300',
        dotClass: 'bg-amber-500',
        normalized,
        isArchived: false,
      };
    case 'Withdrawn by applicant':
    case 'Withdrawn – hired elsewhere in company':
      return {
        label: 'Withdrawn',
        badgeClass: 'bg-slate-100 text-slate-600 border-slate-300',
        dotClass: 'bg-slate-500',
        normalized,
        isArchived: false,
      };
    default:
      return {
        label: label || 'Submitted',
        badgeClass: 'bg-slate-50 text-slate-700 border-slate-200',
        dotClass: 'bg-slate-400',
        normalized,
        isArchived: false,
      };
  }
}

export function getStageIndexForNormalizedStatus(normStatus: string): number {
  switch (normStatus) {
    case 'Submitted':
      return 0;
    case 'Under Review':
      return 1;
    case 'Shortlisted':
      return 2;
    case 'Interview Scheduled':
    case 'Interviewed':
      return 3;
    case 'Passed initial interview':
    case 'Assessment':
      return 4;
    case 'Final Interview':
      return 5;
    case 'Selected':
      return 6;
    case 'Offer Sent':
    case 'Offer Accepted':
    case 'Offer Signed':
    case 'Offer Declined':
    case 'Offer Expired':
      return 7;
    default:
      return -1;
  }
}

export function formatTrackerDate(value?: string | Date | null): string | null {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function parseTimeMs(value?: string | Date | null): number {
  if (!value) return NaN;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? NaN : d.getTime();
}

function sortHistoryAsc(history: StatusHistoryRecord[] = []): StatusHistoryRecord[] {
  return [...history].sort((a, b) => {
    const aMs = parseTimeMs(a.created_at || a.timestamp);
    const bMs = parseTimeMs(b.created_at || b.timestamp);
    if (Number.isNaN(aMs) && Number.isNaN(bMs)) return 0;
    if (Number.isNaN(aMs)) return -1;
    if (Number.isNaN(bMs)) return 1;
    return aMs - bMs;
  });
}

export function extractWithdrawalInfo(params: {
  status?: string | null;
  statusHistory?: StatusHistoryRecord[];
  resolvedAt?: string | null;
  updatedAt?: string | null;
}): WithdrawalInfo | null {
  const { status, statusHistory = [], resolvedAt, updatedAt } = params;
  if (!isWithdrawnStatus(status)) return null;

  const norm = normalizeAppStatus(status);
  const sorted = sortHistoryAsc(statusHistory);
  const withdrawEntry = [...sorted]
    .reverse()
    .find((h) => isWithdrawnStatus(h.new_status));

  const rawReason = String(withdrawEntry?.reason || '').trim();
  const rawReasonLower = rawReason.toLowerCase();

  let reasonCategory: WithdrawalInfo['reasonCategory'] = 'Withdrawn by applicant';
  if (
    norm === 'Withdrawn – hired elsewhere in company' ||
    rawReasonLower.includes('hired elsewhere') ||
    rawReasonLower.includes('accepted another role')
  ) {
    reasonCategory = 'Hired elsewhere in company';
  } else if (rawReasonLower.includes('account deletion')) {
    reasonCategory = 'Account deletion requested';
  }

  const withdrawnAt =
    withdrawEntry?.created_at ||
    withdrawEntry?.timestamp ||
    resolvedAt ||
    updatedAt ||
    null;

  const isDuplicateNote =
    !rawReason ||
    rawReasonLower === reasonCategory.toLowerCase() ||
    rawReasonLower === norm.toLowerCase();

  return {
    isWithdrawn: true,
    withdrawnAt,
    withdrawnDateLabel: formatTrackerDate(withdrawnAt),
    reasonCategory,
    detailNote: isDuplicateNote ? null : rawReason,
  };
}

export interface ComputeTrackerInput {
  status?: string | null;
  statusHistory?: StatusHistoryRecord[];
  interviews?: InterviewRecord[];
  jobHasAssessment?: boolean;
  assessmentCompleted?: boolean;
  createdAt?: string | null;
  resolvedAt?: string | null;
  updatedAt?: string | null;
  now?: Date;
}

export function computeApplicationTracker(
  input: ComputeTrackerInput
): ComputedApplicationTracker {
  const {
    status,
    statusHistory = [],
    interviews = [],
    jobHasAssessment = true,
    assessmentCompleted = false,
    createdAt = null,
    resolvedAt = null,
    updatedAt = null,
    now = new Date(),
  } = input;

  const normStatus = normalizeAppStatus(status);
  const displayStatus = getDisplayStatusLabel(status);
  const withdrawn = isWithdrawnStatus(normStatus);
  const notSelected = isNotSelectedStatus(normStatus);
  const selected = normStatus === 'Selected';
  const offerSent = normStatus === 'Offer Sent';
  const offerSigned = normStatus === 'Offer Signed';
  const offerAccepted = normStatus === 'Offer Accepted' || offerSigned;
  const offerDeclined = normStatus === 'Offer Declined';
  const offerExpired = normStatus === 'Offer Expired';
  const offerTerminal = offerAccepted || offerDeclined || offerExpired;
  const resolved = withdrawn || notSelected || offerTerminal;
  const onHold = normStatus === 'On Hold';
  const nowMs = now.getTime();

  const sortedHistory = sortHistoryAsc(statusHistory);
  const hasHistory = sortedHistory.length > 0;

  const visitedStageTimestamps = new Map<number, string | null>();
  visitedStageTimestamps.set(0, createdAt);

  let lastActiveStageBeforeTerminal = 0;

  const recordStageVisit = (statusLabel: string, ts: string | null) => {
    const idx = getStageIndexForNormalizedStatus(statusLabel);
    if (idx >= 0) {
      if (!visitedStageTimestamps.has(idx) || ts) {
        visitedStageTimestamps.set(
          idx,
          ts ?? visitedStageTimestamps.get(idx) ?? (idx === 0 ? createdAt : null)
        );
      }
      if (!isResolvedStatus(statusLabel)) {
        lastActiveStageBeforeTerminal = Math.max(lastActiveStageBeforeTerminal, idx);
      }
    }
    if (statusLabel === 'Passed initial interview') {
      visitedStageTimestamps.set(3, ts ?? visitedStageTimestamps.get(3) ?? null);
    }
  };

  for (const h of sortedHistory) {
    const oldNorm = h.old_status ? normalizeAppStatus(h.old_status) : null;
    const newNorm = h.new_status ? normalizeAppStatus(h.new_status) : null;
    const ts = h.created_at || h.timestamp || null;
    if (oldNorm) recordStageVisit(oldNorm, null);
    if (newNorm) recordStageVisit(newNorm, ts);
  }

  // Classify interviews into initial vs final
  const nonCanceledInterviews = (interviews || []).filter(
    (iv) => !INACTIVE_INTERVIEW_STATUSES.has(String(iv?.status || '').trim().toUpperCase())
  );
  const initialInterviews = nonCanceledInterviews.filter((iv) => {
    const stg = String(iv?.interview_stage || '').toLowerCase();
    const ttl = String(iv?.title || '').toLowerCase();
    return stg !== 'final' && !ttl.includes('final');
  });
  const finalInterviews = nonCanceledInterviews.filter((iv) => {
    const stg = String(iv?.interview_stage || '').toLowerCase();
    const ttl = String(iv?.title || '').toLowerCase();
    return stg === 'final' || ttl.includes('final');
  });

  if (initialInterviews.length > 0 && !visitedStageTimestamps.has(3)) {
    const firstIv = initialInterviews[0];
    visitedStageTimestamps.set(3, firstIv.created_at || firstIv.start_time || null);
  }
  if (finalInterviews.length > 0 && !visitedStageTimestamps.has(5)) {
    const finalIv = finalInterviews[0];
    visitedStageTimestamps.set(5, finalIv.created_at || finalIv.start_time || null);
  }

  const initialInterviewDatePassed =
    normStatus === 'Interviewed' ||
    initialInterviews.some((iv) => {
      const st = String(iv?.status || '').toUpperCase();
      if (st === 'COMPLETED') return true;
      const endMs = parseTimeMs(iv.end_time || iv.start_time);
      return !Number.isNaN(endMs) && endMs <= nowMs;
    });

  const finalInterviewDatePassed = finalInterviews.some((iv) => {
    const st = String(iv?.status || '').toUpperCase();
    if (st === 'COMPLETED') return true;
    const endMs = parseTimeMs(iv.end_time || iv.start_time);
    return !Number.isNaN(endMs) && endMs <= nowMs;
  });

  const isStageSkipped = (stageIdx: number, maxStageIdx: number): boolean => {
    if (stageIdx <= 0 || stageIdx >= maxStageIdx) return false;
    if (stageIdx === 4 && !jobHasAssessment) return false;
    if (visitedStageTimestamps.has(stageIdx)) return false;
    if (stageIdx === 2) {
      return (
        hasHistory ||
        normStatus === 'Under Review' ||
        normStatus === 'Submitted' ||
        nonCanceledInterviews.length > 0
      );
    }
    return hasHistory;
  };

  // ── CASE 1: WITHDRAWN (Read-Only End State with Banner) ───────────────────
  if (withdrawn) {
    const withdrawalInfo = extractWithdrawalInfo({
      status,
      statusHistory: sortedHistory,
      resolvedAt,
      updatedAt,
    });

    let maxReached = lastActiveStageBeforeTerminal;
    const wdEntry = [...sortedHistory].reverse().find((h) => isWithdrawnStatus(h.new_status));
    if (wdEntry?.old_status) {
      const wdPrevIdx = getStageIndexForNormalizedStatus(normalizeAppStatus(wdEntry.old_status));
      if (wdPrevIdx >= 0) {
        maxReached = Math.max(maxReached, wdPrevIdx);
      }
    }
    if ((interviews || []).length > 0) {
      maxReached = Math.max(maxReached, 3);
    }

    const stages: ComputedTrackerStage[] = TRACKER_STAGE_DEFINITIONS.map((def) => {
      if (def.key === 'assessment' && !jobHasAssessment && def.index <= maxReached) {
        return {
          key: def.key,
          index: def.index,
          label: def.label,
          state: 'not_required',
          skipped: false,
          timestamp: null,
          dateLabel: null,
          subtitle: 'Not required for this position',
          badgeText: 'Not required',
        };
      }
      if (def.index <= maxReached) {
        const skipped = isStageSkipped(def.index, maxReached);
        const ts = visitedStageTimestamps.get(def.index) || (def.index === 0 ? createdAt : null);
        return {
          key: def.key,
          index: def.index,
          label: def.label,
          state: 'done',
          skipped,
          skippedNote: skipped ? 'Skipped by HR' : undefined,
          timestamp: ts,
          dateLabel: formatTrackerDate(ts),
          subtitle: skipped
            ? 'Completed (Skipped by HR)'
            : def.index === 0
              ? 'Application submitted'
              : 'Completed prior to withdrawal',
          badgeText: 'Done',
        };
      }
      return {
        key: def.key,
        index: def.index,
        label: def.label,
        state: 'not_applicable',
        skipped: false,
        timestamp: null,
        dateLabel: null,
        subtitle: 'Not applicable',
        badgeText: 'Not applicable',
      };
    });

    return {
      normalizedStatus: normStatus,
      displayStatus,
      isWithdrawn: true,
      isPassed: false,
      isSelected: false,
      isNotSelected: false,
      isOfferSent: false,
      isOfferAccepted: false,
      isOfferDeclined: false,
      isOfferExpired: false,
      isResolved: true,
      isActive: false,
      isOnHold: false,
      isReadOnly: true,
      currentStageIndex: -1,
      completedStagesCount: stages.filter((s) => s.state === 'done').length,
      totalStages: TRACKER_STAGE_DEFINITIONS.length,
      resultOutcome: 'pending',
      withdrawalInfo,
      stages,
      skippedStageKeys: stages.filter((s) => s.skipped).map((s) => s.key),
    };
  }

  // ── CASE 2: NOT SELECTED (Decision End State — Feedback View Remains) ─────
  if (notSelected) {
    const nsEntry = [...sortedHistory].reverse().find((h) => isNotSelectedStatus(h.new_status));
    const resultTs = nsEntry?.created_at || nsEntry?.timestamp || resolvedAt || updatedAt || null;

    let maxReachedBeforeDecision = lastActiveStageBeforeTerminal;
    if (nsEntry?.old_status) {
      const prevIdx = getStageIndexForNormalizedStatus(normalizeAppStatus(nsEntry.old_status));
      if (prevIdx >= 0) {
        maxReachedBeforeDecision = Math.max(maxReachedBeforeDecision, Math.min(prevIdx, 5));
      }
    }
    if (finalInterviews.length > 0) {
      maxReachedBeforeDecision = Math.max(maxReachedBeforeDecision, 5);
    } else if (initialInterviews.length > 0) {
      maxReachedBeforeDecision = Math.max(maxReachedBeforeDecision, 3);
    }

    const stages: ComputedTrackerStage[] = TRACKER_STAGE_DEFINITIONS.map((def) => {
      if (def.key === 'decision') {
        return {
          key: def.key,
          index: def.index,
          label: def.label,
          state: 'done',
          skipped: false,
          timestamp: resultTs,
          dateLabel: formatTrackerDate(resultTs),
          subtitle: 'Not selected — your feedback summary remains viewable.',
          badgeText: 'Not selected',
          outcome: 'not_selected',
        };
      }
      if (def.key === 'assessment' && !jobHasAssessment) {
        return {
          key: def.key,
          index: def.index,
          label: def.label,
          state: 'not_required',
          skipped: false,
          timestamp: null,
          dateLabel: null,
          subtitle: 'Not required for this position',
          badgeText: 'Not required',
        };
      }
      if (def.index <= maxReachedBeforeDecision) {
        const skipped = isStageSkipped(def.index, maxReachedBeforeDecision + 1);
        const ts = visitedStageTimestamps.get(def.index) || (def.index === 0 ? createdAt : null);
        return {
          key: def.key,
          index: def.index,
          label: def.label,
          state: 'done',
          skipped,
          skippedNote: skipped ? 'Skipped by HR' : undefined,
          timestamp: ts,
          dateLabel: formatTrackerDate(ts),
          subtitle: skipped ? 'Completed (Skipped by HR)' : 'Completed',
          badgeText: 'Done',
        };
      }
      return {
        key: def.key,
        index: def.index,
        label: def.label,
        state: 'not_applicable',
        skipped: false,
        timestamp: null,
        dateLabel: null,
        subtitle: 'Not applicable',
        badgeText: 'Not applicable',
      };
    });

    return {
      normalizedStatus: normStatus,
      displayStatus,
      isWithdrawn: false,
      isPassed: false,
      isSelected: false,
      isNotSelected: true,
      isOfferSent: false,
      isOfferAccepted: false,
      isOfferDeclined: false,
      isOfferExpired: false,
      isResolved: true,
      isActive: false,
      isOnHold: false,
      isReadOnly: false,
      currentStageIndex: 6,
      completedStagesCount: stages.filter((s) => s.state === 'done').length,
      totalStages: TRACKER_STAGE_DEFINITIONS.length,
      resultOutcome: 'not_selected',
      withdrawalInfo: null,
      stages,
      skippedStageKeys: stages.filter((s) => s.skipped).map((s) => s.key),
    };
  }

  // ── CASE 3: TERMINAL OFFER END STATES (Accepted / Declined / Expired) ─────
  if (offerTerminal) {
    const offerOutcome: ResultOutcome = offerAccepted
      ? 'offer_accepted'
      : offerDeclined
        ? 'offer_declined'
        : 'offer_expired';
    const offerBadge = offerSigned
      ? 'Signed by applicant'
      : offerAccepted
        ? 'Accepted'
        : offerDeclined
          ? 'Declined'
          : 'Expired';
    const offerSub = offerSigned
      ? 'Job offer signed by applicant — HR will coordinate onboarding.'
      : offerAccepted
        ? 'Job offer accepted — HR will coordinate onboarding outside the system.'
        : offerDeclined
          ? 'Job offer declined by applicant.'
          : 'Job offer expired before a response was recorded.';

    const stages: ComputedTrackerStage[] = TRACKER_STAGE_DEFINITIONS.map((def) => {
      if (def.key === 'assessment' && !jobHasAssessment) {
        return {
          key: def.key,
          index: def.index,
          label: def.label,
          state: 'not_required',
          skipped: false,
          timestamp: null,
          dateLabel: null,
          subtitle: 'Not required for this position',
          badgeText: 'Not required',
        };
      }
      if (def.key === 'offer') {
        const ts = visitedStageTimestamps.get(7) || resolvedAt || updatedAt || null;
        return {
          key: def.key,
          index: def.index,
          label: def.label,
          state: 'done',
          skipped: false,
          timestamp: ts,
          dateLabel: formatTrackerDate(ts),
          subtitle: offerSub,
          badgeText: offerBadge,
          outcome: offerOutcome,
        };
      }
      if (def.key === 'decision') {
        const ts = visitedStageTimestamps.get(6) || null;
        return {
          key: def.key,
          index: def.index,
          label: def.label,
          state: 'done',
          skipped: false,
          timestamp: ts,
          dateLabel: formatTrackerDate(ts),
          subtitle: 'Selected for job offer',
          badgeText: 'Selected',
          outcome: 'selected',
        };
      }
      const skipped = isStageSkipped(def.index, 7);
      const ts = visitedStageTimestamps.get(def.index) || (def.index === 0 ? createdAt : null);
      return {
        key: def.key,
        index: def.index,
        label: def.label,
        state: 'done',
        skipped,
        skippedNote: skipped ? 'Skipped by HR' : undefined,
        timestamp: ts,
        dateLabel: formatTrackerDate(ts),
        subtitle: skipped ? 'Completed (Skipped by HR)' : 'Completed',
        badgeText: 'Done',
      };
    });

    return {
      normalizedStatus: normStatus,
      displayStatus,
      isWithdrawn: false,
      isPassed: true,
      isSelected: true,
      isNotSelected: false,
      isOfferSent: false,
      isOfferAccepted: offerAccepted,
      isOfferDeclined: offerDeclined,
      isOfferExpired: offerExpired,
      isResolved: true,
      isActive: false,
      isOnHold: false,
      isReadOnly: true,
      currentStageIndex: 7,
      completedStagesCount: stages.filter((s) => s.state === 'done').length,
      totalStages: TRACKER_STAGE_DEFINITIONS.length,
      resultOutcome: offerOutcome,
      withdrawalInfo: null,
      stages,
      skippedStageKeys: stages.filter((s) => s.skipped).map((s) => s.key),
    };
  }

  // ── CASE 4: ACTIVE 8-STAGE PIPELINE ───────────────────────────────────────
  let currentStageIndex = getStageIndexForNormalizedStatus(normStatus);
  if (onHold) {
    currentStageIndex = Math.max(1, lastActiveStageBeforeTerminal);
  }
  if (currentStageIndex < 0) {
    currentStageIndex = 0;
  }

  if (finalInterviews.length > 0 && currentStageIndex < 5) {
    currentStageIndex = 5;
  } else if (initialInterviews.length > 0 && currentStageIndex < 3) {
    currentStageIndex = 3;
  }

  // If job has no assessment, advance past index 4 (Assessment) to Final Interview (5)
  if (currentStageIndex === 4 && !jobHasAssessment) {
    currentStageIndex = 5;
  } else if (currentStageIndex === 4 && assessmentCompleted) {
    currentStageIndex = 5;
  }

  // When candidate is Selected (stage 6 Done), Offer (stage 7) becomes active
  if (selected) {
    currentStageIndex = 7;
  }

  let resultOutcome: ResultOutcome = 'pending';
  if (currentStageIndex === 3 && initialInterviewDatePassed) {
    resultOutcome = 'awaiting';
  } else if (currentStageIndex === 5 && finalInterviewDatePassed) {
    currentStageIndex = 6;
    resultOutcome = 'awaiting';
  } else if (selected) {
    resultOutcome = 'selected';
  } else if (offerSent) {
    resultOutcome = 'offer_sent';
  }

  const defaultSubtitles: Record<
    TrackerStageKey,
    { done: string; active: string; upcoming: string }
  > = {
    submitted: {
      done: 'Application received',
      active: 'Application received and queued for review',
      upcoming: 'Pending submission',
    },
    under_review: {
      done: 'Reviewed by HR',
      active: 'HR team is reviewing your qualifications',
      upcoming: 'Upcoming HR review',
    },
    shortlisted: {
      done: 'Shortlisted for interview',
      active: 'Shortlisted — awaiting initial interview schedule',
      upcoming: 'Pending shortlisting',
    },
    initial_interview: {
      done: 'Passed initial interview',
      active: 'Initial interview scheduled',
      upcoming: 'Pending initial interview',
    },
    assessment: {
      done: 'Assessment completed',
      active: 'Online assessment stage',
      upcoming: 'Pending assessment',
    },
    final_interview: {
      done: 'Final interview completed',
      active: 'Final interview stage',
      upcoming: 'Pending final interview',
    },
    decision: {
      done: 'Selected for job offer',
      active: 'Awaiting HR final decision',
      upcoming: 'Pending HR final decision',
    },
    offer: {
      done: 'Offer completed',
      active: offerSent ? 'Job offer sent — awaiting your response' : 'HR is preparing your job offer',
      upcoming: 'If selected, job offer details appear here',
    },
  };

  const stages: ComputedTrackerStage[] = TRACKER_STAGE_DEFINITIONS.map((def) => {
    if (def.key === 'assessment' && !jobHasAssessment) {
      return {
        key: def.key,
        index: def.index,
        label: def.label,
        state: 'not_required',
        skipped: false,
        timestamp: null,
        dateLabel: null,
        subtitle: 'Not required for this position',
        badgeText: 'Not required',
      };
    }

    const ts = visitedStageTimestamps.get(def.index) || (def.index === 0 ? createdAt : null);

    if (def.index < currentStageIndex) {
      const skipped = isStageSkipped(def.index, currentStageIndex);
      const isSelectedDecision = def.key === 'decision' && (selected || offerSent);
      return {
        key: def.key,
        index: def.index,
        label: def.label,
        state: 'done',
        skipped: isSelectedDecision ? false : skipped,
        skippedNote: !isSelectedDecision && skipped ? 'Skipped by HR' : undefined,
        timestamp: ts,
        dateLabel: formatTrackerDate(ts),
        subtitle: isSelectedDecision
          ? 'Selected for job offer'
          : skipped
            ? 'Completed (Skipped by HR)'
            : defaultSubtitles[def.key].done,
        badgeText: isSelectedDecision ? 'Selected' : 'Done',
        outcome: isSelectedDecision ? 'selected' : undefined,
      };
    }

    if (def.index === currentStageIndex) {
      const isAwaiting =
        (def.key === 'initial_interview' || def.key === 'decision') &&
        resultOutcome === 'awaiting';
      return {
        key: def.key,
        index: def.index,
        label: def.label,
        state: 'active',
        skipped: false,
        timestamp: ts,
        dateLabel: formatTrackerDate(ts),
        subtitle: onHold
          ? 'Application is currently On Hold'
          : isAwaiting
            ? def.key === 'initial_interview'
              ? 'Initial interview date has passed — awaiting result from HR'
              : 'Final interview completed — awaiting HR final decision'
            : defaultSubtitles[def.key].active,
        badgeText: onHold
          ? 'On Hold'
          : isAwaiting
            ? 'Awaiting result'
            : offerSent && def.key === 'offer'
              ? 'Offer Sent'
              : 'Active',
        outcome: isAwaiting ? 'awaiting' : offerSent && def.key === 'offer' ? 'offer_sent' : undefined,
      };
    }

    return {
      key: def.key,
      index: def.index,
      label: def.label,
      state: 'upcoming',
      skipped: false,
      timestamp: null,
      dateLabel: null,
      subtitle: defaultSubtitles[def.key].upcoming,
      badgeText: 'Upcoming',
    };
  });

  return {
    normalizedStatus: normStatus,
    displayStatus,
    isWithdrawn: false,
    isPassed: isPassedStatus(normStatus),
    isSelected: selected || offerSent,
    isNotSelected: false,
    isOfferSent: offerSent,
    isOfferAccepted: false,
    isOfferDeclined: false,
    isOfferExpired: false,
    isResolved: false,
    isActive: true,
    isOnHold: onHold,
    isReadOnly: false,
    currentStageIndex,
    completedStagesCount: stages.filter((s) => s.state === 'done').length,
    totalStages: TRACKER_STAGE_DEFINITIONS.length,
    resultOutcome,
    withdrawalInfo: null,
    stages,
    skippedStageKeys: stages.filter((s) => s.skipped).map((s) => s.key),
  };
}
