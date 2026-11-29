export type TrackerStageKey =
  | 'submitted'
  | 'under_review'
  | 'shortlisted'
  | 'initial_interview'
  | 'assessment'
  | 'final_interview'
  | 'decision'
  | 'offer';

export type TrackerStageState = 'done' | 'active' | 'upcoming' | 'not_applicable';

export type ResultOutcome =
  | 'pending'
  | 'awaiting'
  | 'passed'
  | 'selected'
  | 'offer_sent'
  | 'offer_accepted'
  | 'offer_declined'
  | 'offer_expired'
  | 'not_selected';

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
  stage?: string | null; // 'INITIAL' | 'FINAL'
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
  reasonCategory: 'Withdrawn by applicant' | 'Account deletion requested' | 'Hired elsewhere in company';
  detailNote?: string | null;
}

export interface ComputedApplicationTracker {
  normalizedStatus: string;
  displayStatus: string;
  isWithdrawn: boolean;
  isPassed: boolean;
  isSelected: boolean;
  isNotSelected: boolean;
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
  if (s === 'ELIGIBILITY CHECK PENDING' || s === 'PENDING_AI') return 'Eligibility check pending';
  if (!s || s === 'SUBMITTED' || s === 'PENDING') return 'Submitted';
  if (s === 'UNDER REVIEW' || s === 'REVIEWED' || s === 'SCREENED') return 'Under Review';
  if (s === 'SHORTLISTED' || s === 'SHORTLIST') return 'Shortlisted';
  if (
    s === 'INTERVIEW SCHEDULED' ||
    s === 'INITIAL INTERVIEW SCHEDULED' ||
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
  if (s === 'ASSESSMENT SENT' || s === 'ASSESSMENT_SENT' || s === 'ASSESSMENT IN PROGRESS' || s === 'ASSESSMENT_IN_PROGRESS') {
    return 'Assessment Sent';
  }
  if (s === 'ASSESSMENT COMPLETED' || s === 'ASSESSMENT_COMPLETED' || s === 'ASSESSMENT SUBMITTED' || s === 'ASSESSMENT_SUBMITTED') {
    return 'Assessment Completed';
  }
  if (s === 'ASSESSMENT REVIEWED' || s === 'ASSESSMENT_REVIEWED') {
    return 'Assessment Reviewed';
  }
  if (s === 'FINAL INTERVIEW SCHEDULED' || s === 'FINAL_INTERVIEW_SCHEDULED' || s === 'FINAL INTERVIEW') {
    return 'Final Interview Scheduled';
  }
  if (s === 'FINAL INTERVIEW COMPLETED' || s === 'FINAL_INTERVIEW_COMPLETED') {
    return 'Final Interview Completed';
  }
  if (s === 'SELECTED' || s === 'ACCEPTED') {
    return 'Selected';
  }
  if (s === 'OFFER SENT' || s === 'OFFER_SENT' || s === 'OFFER') {
    return 'Offer Sent';
  }
  if (s === 'OFFER ACCEPTED' || s === 'OFFER_ACCEPTED' || s === 'HIRED') {
    return 'Offer Accepted';
  }
  if (s === 'OFFER DECLINED' || s === 'OFFER_DECLINED') {
    return 'Offer Declined';
  }
  if (s === 'OFFER EXPIRED' || s === 'OFFER_EXPIRED') {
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
  return normalizeAppStatus(status) === 'Passed initial interview';
}

export function isSelectedStatus(status?: string | null): boolean {
  const norm = normalizeAppStatus(status);
  return norm === 'Selected' || norm === 'Offer Sent' || norm === 'Offer Accepted';
}

export function isNotSelectedStatus(status?: string | null): boolean {
  return normalizeAppStatus(status) === 'Not Selected';
}

export function isResolvedStatus(status?: string | null): boolean {
  const norm = normalizeAppStatus(status);
  return (
    isWithdrawnStatus(norm) ||
    isNotSelectedStatus(norm) ||
    norm === 'Offer Accepted' ||
    norm === 'Offer Declined' ||
    norm === 'Offer Expired'
  );
}

export function isActiveApplicationStatus(status?: string | null): boolean {
  return !isResolvedStatus(status);
}

export function isShortlistEligibleStatus(status?: string | null): boolean {
  const norm = normalizeAppStatus(status);
  if (isResolvedStatus(norm)) return false;
  return ![
    'Passed initial interview',
    'Assessment Sent',
    'Assessment Completed',
    'Assessment Reviewed',
    'Final Interview Scheduled',
    'Final Interview Completed',
    'Selected',
    'Offer Sent',
  ].includes(norm);
}

export function getDisplayStatusLabel(status?: string | null): string {
  const norm = normalizeAppStatus(status);
  if (norm === 'Passed initial interview') return 'Passed Initial Interview';
  if (norm === 'Not Selected') return 'Not selected';
  return norm;
}

export function getStageIndexForNormalizedStatus(normStatus: string): number {
  switch (normStatus) {
    case 'Submitted':
    case 'Eligibility check pending':
      return 0;
    case 'Under Review':
      return 1;
    case 'Shortlisted':
      return 2;
    case 'Interview Scheduled':
    case 'Interviewed':
    case 'Passed initial interview':
      return 3;
    case 'Assessment Sent':
    case 'Assessment Completed':
    case 'Assessment Reviewed':
      return 4;
    case 'Final Interview Scheduled':
    case 'Final Interview Completed':
      return 5;
    case 'Selected':
      return 6;
    case 'Offer Sent':
    case 'Offer Accepted':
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
  const withdrawEntry = [...sorted].reverse().find((h) => isWithdrawnStatus(h.new_status));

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
  assessmentStatus?: string | null;
  assessmentEnabled?: boolean | null;
  createdAt?: string | null;
  resolvedAt?: string | null;
  updatedAt?: string | null;
  now?: Date;
}

export function computeApplicationTracker(input: ComputeTrackerInput): ComputedApplicationTracker {
  const {
    status,
    statusHistory = [],
    interviews = [],
    assessmentStatus = null,
    assessmentEnabled = null,
    createdAt = null,
    resolvedAt = null,
    updatedAt = null,
    now = new Date(),
  } = input;

  const normStatus = normalizeAppStatus(status);
  const displayStatus = getDisplayStatusLabel(status);
  const withdrawn = isWithdrawnStatus(normStatus);
  const passedInitial = isPassedStatus(normStatus);
  const notSelected = isNotSelectedStatus(normStatus);
  const selected = isSelectedStatus(normStatus);
  const resolved = isResolvedStatus(normStatus);
  const onHold = normStatus === 'On Hold';
  const nowMs = now.getTime();

  const normAssessStatus = String(assessmentStatus || '').trim().toUpperCase();
  const assessmentNotRequired =
    normAssessStatus === 'NOT_REQUIRED' ||
    (assessmentEnabled === false && !['SENT', 'IN_PROGRESS', 'SUBMITTED', 'REVIEWED'].includes(normAssessStatus));

  const sortedHistory = sortHistoryAsc(statusHistory);
  const hasHistory = sortedHistory.length > 0;

  const visitedStageTimestamps = new Map<number, string | null>();
  visitedStageTimestamps.set(0, createdAt);

  let lastActiveStageBeforeTerminal = 0;

  for (const h of sortedHistory) {
    const oldNorm = h.old_status ? normalizeAppStatus(h.old_status) : null;
    const newNorm = h.new_status ? normalizeAppStatus(h.new_status) : null;
    const ts = h.created_at || h.timestamp || null;

    if (oldNorm) {
      const oldIdx = getStageIndexForNormalizedStatus(oldNorm);
      if (oldIdx >= 0) {
        if (!visitedStageTimestamps.has(oldIdx)) {
          visitedStageTimestamps.set(oldIdx, oldIdx === 0 ? createdAt : null);
        }
        if (!isResolvedStatus(oldNorm)) {
          lastActiveStageBeforeTerminal = Math.max(lastActiveStageBeforeTerminal, oldIdx);
        }
      }
    }

    if (newNorm) {
      const newIdx = getStageIndexForNormalizedStatus(newNorm);
      if (newIdx >= 0) {
        visitedStageTimestamps.set(newIdx, ts);
        if (!isResolvedStatus(newNorm)) {
          lastActiveStageBeforeTerminal = Math.max(lastActiveStageBeforeTerminal, newIdx);
        }
      }
    }
  }

  const nonCanceledInterviews = (interviews || []).filter(
    (iv) => !INACTIVE_INTERVIEW_STATUSES.has(String(iv?.status || '').trim().toUpperCase())
  );
  const initialInterviews = nonCanceledInterviews.filter(
    (iv) => String(iv?.stage || 'INITIAL').trim().toUpperCase() !== 'FINAL'
  );
  const finalInterviews = nonCanceledInterviews.filter(
    (iv) => String(iv?.stage || '').trim().toUpperCase() === 'FINAL'
  );

  const hasInitialInterview = initialInterviews.length > 0;
  const hasFinalInterview = finalInterviews.length > 0;

  if (hasInitialInterview && !visitedStageTimestamps.has(3)) {
    visitedStageTimestamps.set(3, initialInterviews[0]?.created_at || initialInterviews[0]?.start_time || null);
  }
  if (hasFinalInterview && !visitedStageTimestamps.has(5)) {
    visitedStageTimestamps.set(5, finalInterviews[0]?.created_at || finalInterviews[0]?.start_time || null);
  }

  const initialInterviewDatePassed =
    normStatus === 'Interviewed' ||
    initialInterviews.some((iv) => {
      if (String(iv?.status || '').trim().toUpperCase() === 'COMPLETED') return true;
      const endMs = parseTimeMs(iv.end_time || iv.start_time);
      return !Number.isNaN(endMs) && endMs <= nowMs;
    });

  const isStageSkipped = (stageIdx: number, maxStageIdx: number): boolean => {
    if (stageIdx <= 0 || stageIdx >= maxStageIdx) return false;
    if (stageIdx === 4 && assessmentNotRequired) return false;
    if (visitedStageTimestamps.has(stageIdx)) return false;
    if (stageIdx === 2) {
      return hasHistory || normStatus === 'Under Review' || normStatus === 'Submitted' || hasInitialInterview;
    }
    return hasHistory;
  };

  // ── CASE 1: WITHDRAWN (Read-only End State) ────────────────────────────────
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
      if (wdPrevIdx >= 0) maxReached = Math.max(maxReached, wdPrevIdx);
    }
    if ((interviews || []).length > 0) {
      maxReached = Math.max(maxReached, hasFinalInterview ? 5 : 3);
    }

    const stages: ComputedTrackerStage[] = TRACKER_STAGE_DEFINITIONS.map((def) => {
      if (def.index === 4 && assessmentNotRequired && maxReached >= 4) {
        return {
          key: def.key,
          index: def.index,
          label: def.label,
          state: 'not_applicable',
          skipped: false,
          timestamp: null,
          dateLabel: null,
          subtitle: 'Assessment not required for this position',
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

  // ── CASE 2: NOT SELECTED (End State; feedback report remains viewable) ────
  if (notSelected) {
    const nsEntry = [...sortedHistory].reverse().find((h) => isNotSelectedStatus(h.new_status));
    const resultTs = nsEntry?.created_at || nsEntry?.timestamp || resolvedAt || updatedAt || null;

    let maxReachedBeforeDecision = lastActiveStageBeforeTerminal;
    if (nsEntry?.old_status) {
      const prevIdx = getStageIndexForNormalizedStatus(normalizeAppStatus(nsEntry.old_status));
      if (prevIdx >= 0) maxReachedBeforeDecision = Math.max(maxReachedBeforeDecision, Math.min(prevIdx, 5));
    }
    if (hasFinalInterview) maxReachedBeforeDecision = Math.max(maxReachedBeforeDecision, 5);
    else if (hasInitialInterview) maxReachedBeforeDecision = Math.max(maxReachedBeforeDecision, 3);

    const stages: ComputedTrackerStage[] = TRACKER_STAGE_DEFINITIONS.map((def) => {
      if (def.index === 6) {
        return {
          key: def.key,
          index: def.index,
          label: def.label,
          state: 'done',
          skipped: false,
          timestamp: resultTs,
          dateLabel: formatTrackerDate(resultTs),
          subtitle: 'Not selected — your feedback report remains viewable.',
          badgeText: 'Not selected',
          outcome: 'not_selected',
        };
      }
      if (def.index === 4 && assessmentNotRequired) {
        return {
          key: def.key,
          index: def.index,
          label: def.label,
          state: 'not_applicable',
          skipped: false,
          timestamp: null,
          dateLabel: null,
          subtitle: 'Assessment not required for this position',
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

  // ── CASE 3: ACTIVE & OFFER PIPELINE (8 Full Stages) ───────────────────────
  let currentStageIndex = getStageIndexForNormalizedStatus(normStatus);
  if (onHold) currentStageIndex = Math.max(1, lastActiveStageBeforeTerminal);
  if (currentStageIndex < 0) currentStageIndex = 0;

  if (hasInitialInterview && currentStageIndex < 3) {
    currentStageIndex = 3;
  }
  if (hasFinalInterview && currentStageIndex < 5) {
    currentStageIndex = 5;
  }

  let resultOutcome: ResultOutcome = 'pending';
  if (normStatus === 'Offer Accepted') resultOutcome = 'offer_accepted';
  else if (normStatus === 'Offer Declined') resultOutcome = 'offer_declined';
  else if (normStatus === 'Offer Expired') resultOutcome = 'offer_expired';
  else if (normStatus === 'Offer Sent') resultOutcome = 'offer_sent';
  else if (normStatus === 'Selected') resultOutcome = 'selected';
  else if (passedInitial) resultOutcome = 'passed';
  else if (currentStageIndex === 3 && initialInterviewDatePassed) resultOutcome = 'awaiting';

  const defaultSubtitles: Record<TrackerStageKey, { done: string; active: string; upcoming: string }> = {
    submitted: {
      done: 'Application received',
      active:
        normStatus === 'Eligibility check pending'
          ? 'Eligibility check pending — queued for automatic verification'
          : 'Application received and queued for HR review',
      upcoming: 'Pending submission',
    },
    under_review: {
      done: 'Reviewed by Mariwasa HR',
      active: 'HR team is reviewing your application',
      upcoming: 'Upcoming screening stage',
    },
    shortlisted: {
      done: 'Shortlisted for initial interview',
      active: 'Shortlisted — awaiting initial interview schedule',
      upcoming: 'Pending shortlisting',
    },
    initial_interview: {
      done: 'Passed initial interview',
      active:
        resultOutcome === 'passed'
          ? 'Passed initial interview — preparing next stage'
          : resultOutcome === 'awaiting'
            ? 'Initial interview completed — awaiting HR result'
            : 'Initial interview scheduled',
      upcoming: 'Pending initial interview',
    },
    assessment: {
      done: 'Job-specific assessment completed',
      active:
        normStatus === 'Assessment Completed'
          ? 'Assessment submitted — awaiting HR review'
          : normStatus === 'Assessment Reviewed'
            ? 'Assessment reviewed by HR'
            : 'Assessment assigned — ready to take in the portal',
      upcoming: 'Job-specific assessment after initial interview',
    },
    final_interview: {
      done: 'Final interview completed',
      active:
        normStatus === 'Final Interview Completed'
          ? 'Final interview completed — awaiting hiring decision'
          : 'Final interview scheduled',
      upcoming: 'Final interview with hiring team',
    },
    decision: {
      done: 'Hiring decision recorded (Selected)',
      active: 'Selected! HR is preparing your formal job offer',
      upcoming: 'Final hiring decision (Selected / Not Selected)',
    },
    offer: {
      done:
        normStatus === 'Offer Accepted'
          ? 'Offer accepted — contract signing and onboarding happen outside the system'
          : normStatus === 'Offer Declined'
            ? 'Job offer declined'
            : 'Job offer expired',
      active: 'Job offer sent — review details and accept or decline in your portal',
      upcoming: 'Formal job offer (if selected)',
    },
  };

  const isTerminalOffer =
    normStatus === 'Offer Accepted' ||
    normStatus === 'Offer Declined' ||
    normStatus === 'Offer Expired';

  const stages: ComputedTrackerStage[] = TRACKER_STAGE_DEFINITIONS.map((def) => {
    const ts = visitedStageTimestamps.get(def.index) || (def.index === 0 ? createdAt : null);

    // Assessment stage: show "Not required" if disabled for this job
    if (def.index === 4 && assessmentNotRequired) {
      return {
        key: def.key,
        index: def.index,
        label: def.label,
        state: 'not_applicable',
        skipped: false,
        timestamp: null,
        dateLabel: null,
        subtitle: 'Not required for this position',
        badgeText: 'Not required',
      };
    }

    // Completed Offer terminal stage
    if (def.index === 7 && isTerminalOffer) {
      return {
        key: def.key,
        index: def.index,
        label: def.label,
        state: 'done',
        skipped: false,
        timestamp: ts || resolvedAt || updatedAt,
        dateLabel: formatTrackerDate(ts || resolvedAt || updatedAt),
        subtitle: defaultSubtitles.offer.done,
        badgeText:
          normStatus === 'Offer Accepted'
            ? 'Accepted'
            : normStatus === 'Offer Declined'
              ? 'Declined'
              : 'Expired',
        outcome: resultOutcome,
      };
    }

    if (def.index < currentStageIndex) {
      const skipped = isStageSkipped(def.index, currentStageIndex);
      return {
        key: def.key,
        index: def.index,
        label: def.label,
        state: 'done',
        skipped,
        skippedNote: skipped ? 'Skipped by HR' : undefined,
        timestamp: ts,
        dateLabel: formatTrackerDate(ts),
        subtitle: skipped ? 'Completed (Skipped by HR)' : defaultSubtitles[def.key].done,
        badgeText: 'Done',
      };
    }

    if (def.index === currentStageIndex) {
      // Special display when Passed Initial Interview (mark stage 3 Done, show Passed badge!)
      if (def.index === 3 && passedInitial) {
        return {
          key: def.key,
          index: def.index,
          label: def.label,
          state: 'done',
          skipped: false,
          timestamp: ts || updatedAt,
          dateLabel: formatTrackerDate(ts || updatedAt),
          subtitle: defaultSubtitles.initial_interview.active,
          badgeText: 'Passed',
          outcome: 'passed',
        };
      }

      if (def.index === 6 && normStatus === 'Selected') {
        return {
          key: def.key,
          index: def.index,
          label: def.label,
          state: 'done',
          skipped: false,
          timestamp: ts || updatedAt,
          dateLabel: formatTrackerDate(ts || updatedAt),
          subtitle: defaultSubtitles.decision.active,
          badgeText: 'Selected',
          outcome: 'selected',
        };
      }

      const isAwaiting = def.index === 3 && resultOutcome === 'awaiting';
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
          : defaultSubtitles[def.key].active,
        badgeText: onHold
          ? 'On Hold'
          : isAwaiting
            ? 'Awaiting result'
            : normStatus === 'Offer Sent'
              ? 'Offer Sent'
              : 'Active',
        outcome: def.index === 3 || def.index === 7 ? resultOutcome : undefined,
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
    isPassed: passedInitial,
    isSelected: selected,
    isNotSelected: false,
    isResolved: resolved,
    isActive: !resolved,
    isOnHold: onHold,
    isReadOnly: isTerminalOffer,
    currentStageIndex,
    completedStagesCount: stages.filter((s) => s.state === 'done').length,
    totalStages: TRACKER_STAGE_DEFINITIONS.length,
    resultOutcome,
    withdrawalInfo: null,
    stages,
    skippedStageKeys: stages.filter((s) => s.skipped).map((s) => s.key),
  };
}
