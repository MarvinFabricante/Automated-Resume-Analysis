/**
 * Utility functions for parsing, classifying, and formatting notifications
 * across Candidate, HR, and Admin portals.
 * Ensures naive UTC timestamps are accurately converted to local time and
 * every notification carries clear, plain-English category labels and actions.
 */

import type { NotificationItem } from '../types';

/**
 * Parses a notification date string into a Date object.
 * If the string has no timezone indicator (naive UTC from PostgreSQL/FastAPI),
 * it appends 'Z' to prevent browsers from misinterpreting it as local time.
 */
export const parseNotificationDate = (dateVal?: string | Date | null): Date => {
  if (!dateVal) return new Date();
  if (dateVal instanceof Date) return dateVal;

  let s = String(dateVal).trim();
  // If naive ISO string (e.g. "2026-10-12T05:50:57.689" or "2026-10-12 05:50:57")
  if (!s.endsWith('Z') && !/[+-]\d{2}(:\d{2})?$/.test(s)) {
    s = s.replace(' ', 'T') + 'Z';
  }

  const d = new Date(s);
  return isNaN(d.getTime()) ? new Date(dateVal) : d;
};

export interface FormattedNotificationTime {
  date: Date;
  relativeTime: string;
  timeStr: string;
  dateStr: string;
  displayDateTime: string;
  fullDateTime: string;
}

/**
 * Formats a notification date into accurate relative and calendar representations.
 */
export const formatNotificationTime = (dateVal?: string | Date | null): FormattedNotificationTime => {
  const d = parseNotificationDate(dateVal);
  const now = new Date();
  const diffMs = now.getTime() - d.getTime();
  const diffSec = Math.floor(diffMs / 1000);

  let relativeTime = 'Just now';
  if (diffSec >= 60 && diffSec < 3600) {
    relativeTime = `${Math.floor(diffSec / 60)}m ago`;
  } else if (diffSec >= 3600 && diffSec < 86400) {
    relativeTime = `${Math.floor(diffSec / 3600)}h ago`;
  } else if (diffSec >= 86400 && diffSec < 604800) {
    relativeTime = `${Math.floor(diffSec / 86400)}d ago`;
  } else if (diffSec >= 604800) {
    relativeTime = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  }

  const timeStr = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });
  const dateStr = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

  const isToday = d.toDateString() === now.toDateString();
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday = d.toDateString() === yesterday.toDateString();

  let displayDateTime = `${dateStr}, ${timeStr}`;
  if (isToday) {
    displayDateTime = `Today, ${timeStr}`;
  } else if (isYesterday) {
    displayDateTime = `Yesterday, ${timeStr}`;
  }

  const fullDateTime = d.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });

  return {
    date: d,
    relativeTime,
    timeStr,
    dateStr,
    displayDateTime,
    fullDateTime,
  };
};

export const stripSenderPrefix = (text?: string | null): string => {
  return String(text || '').replace(/^\[Sender:[^\]]+\]\s*/i, '').trim();
};

export const formatSenderRoleLabel = (senderRole?: string | null): string => {
  const norm = String(senderRole || '').trim().toUpperCase();
  if (norm === 'HR') return 'HR Team';
  if (norm === 'ADMIN') return 'Admin Team';
  if (norm === 'CANDIDATE') return 'Candidate';
  if (norm === 'SYSTEM') return 'System';
  if (!norm) return 'System';
  return norm.charAt(0) + norm.slice(1).toLowerCase();
};

export const formatTargetAudienceLabel = (
  targetRole?: string | null,
  targetEmail?: string | null,
  userRole?: string | null
): string => {
  const email = String(targetEmail || '').trim();
  if (email) return email;

  const normTarget = String(targetRole || '').trim().toUpperCase();
  if (normTarget === 'HR') return 'All HR Staff';
  if (normTarget === 'ADMIN') return 'Admin Team';
  if (normTarget === 'CANDIDATE') return 'Candidate Account';

  const normUser = String(userRole || '').trim().toUpperCase();
  if (normUser === 'HR') return 'HR Workspace';
  if (normUser === 'ADMIN') return 'Admin Portal';
  if (normUser === 'CANDIDATE') return 'Your Account';
  return 'Your Account';
};

export const isMessageNotification = (notif?: {
  type?: string | null;
  tag?: string | null;
  title?: string | null;
} | null): boolean => {
  if (!notif) return false;
  const type = String(notif.type || '').trim().toLowerCase();
  const tag = String(notif.tag || '').trim().toLowerCase();
  const title = String(notif.title || '').trim().toLowerCase();
  return (
    type === 'message' ||
    type === 'chat' ||
    tag === 'message' ||
    title.startsWith('new message')
  );
};

export const getMessagesPathForRole = (userRole?: string | null, pathname: string = ''): string => {
  const normRole = String(userRole || '').trim().toUpperCase();
  if (normRole === 'ADMIN') return '/admin/messages';
  if (normRole === 'HR' || pathname.startsWith('/hr')) return '/hr/messages';
  return '/candidate/messages';
};

export const extractMessageSenderHint = (notif?: {
  desc?: string | null;
  message?: string | null;
} | null): string => {
  const raw = stripSenderPrefix(notif?.desc || notif?.message || '');
  if (!raw) return '';
  const colonIdx = raw.indexOf(':');
  if (colonIdx > 0 && colonIdx <= 60) {
    return raw.slice(0, colonIdx).trim();
  }
  return '';
};

export const extractUrlsFromText = (text?: string | null): string[] => {
  if (!text) return [];
  const matches = String(text).match(/https?:\/\/[^\s)>"']+/gi) || [];
  const cleaned = matches
    .map((u) => u.replace(/[.,;:!?]+$/, ''))
    .filter((u) => u.length > 8);
  return Array.from(new Set(cleaned));
};

export const formatRawNotification = (n: any, userRole?: string | null) => {
  const normRole = String(userRole || '').trim().toUpperCase();
  const isCandidateRole = normRole === 'CANDIDATE';
  const rawType = String(n?.type || '').trim().toLowerCase();
  const rawTitle = String(n?.title || '');
  const rawMessage = stripSenderPrefix(n?.message ?? n?.desc ?? '');
  const combinedLower = `${rawTitle} ${rawMessage}`.toLowerCase();

  let iconName = isCandidateRole ? 'Briefcase' : 'AlertCircle';
  let bgColor = isCandidateRole ? 'bg-blue-50' : 'bg-slate-100';
  let textColor = isCandidateRole ? 'text-blue-600' : 'text-slate-600';
  let tag: string = 'Update';
  let tagColor: string = 'bg-slate-100 text-slate-700';

  if (rawType === 'message' || rawType === 'chat' || rawTitle.toLowerCase().startsWith('new message')) {
    iconName = 'MessageSquare';
    bgColor = 'bg-blue-50';
    textColor = 'text-blue-600';
    tag = 'Message';
    tagColor = 'bg-blue-100 text-blue-700';
  } else if (rawType === 'schedule' || rawType === 'combined_interview_suggestion') {
    iconName = 'Calendar';
    bgColor = 'bg-rose-50';
    textColor = 'text-[#D60041]';
    tag = 'Interview';
    tagColor = 'bg-rose-100 text-[#D60041]';
  } else if (rawType === 'job_offer_sent') {
    iconName = 'CheckCircle2';
    bgColor = 'bg-emerald-50';
    textColor = 'text-emerald-600';
    tag = 'Job Offer';
    tagColor = 'bg-emerald-100 text-emerald-700';
  } else if (
    rawType === 'assessment_assigned' ||
    rawType === 'assessment_submitted' ||
    rawType === 'assessment_reminder' ||
    rawType === 'assessment_deadline_expired'
  ) {
    iconName = 'FileText';
    if (rawType === 'assessment_deadline_expired') {
      bgColor = 'bg-rose-50';
      textColor = 'text-rose-600';
      tag = 'Assessment Overdue';
      tagColor = 'bg-rose-100 text-rose-700';
    } else if (rawType === 'assessment_reminder') {
      bgColor = 'bg-amber-50';
      textColor = 'text-amber-600';
      tag = 'Assessment Reminder';
      tagColor = 'bg-amber-100 text-amber-700';
    } else if (rawType === 'assessment_submitted') {
      bgColor = 'bg-emerald-50';
      textColor = 'text-emerald-600';
      tag = 'Assessment Submitted';
      tagColor = 'bg-emerald-100 text-emerald-700';
    } else {
      bgColor = 'bg-indigo-50';
      textColor = 'text-indigo-600';
      tag = 'Assessment';
      tagColor = 'bg-indigo-100 text-indigo-700';
    }
  } else if (
    rawType === 'application' ||
    rawType === 'application_update' ||
    rawType === 'status_update' ||
    rawType === 'hr_decision'
  ) {
    iconName = 'Briefcase';
    if (
      combinedLower.includes('accepted') ||
      combinedLower.includes('hired') ||
      combinedLower.includes('shortlisted')
    ) {
      bgColor = 'bg-emerald-50';
      textColor = 'text-emerald-600';
      tag = combinedLower.includes('hired')
        ? 'Hired'
        : combinedLower.includes('shortlisted')
          ? 'Shortlisted'
          : 'Accepted';
      tagColor = 'bg-emerald-100 text-emerald-700';
    } else if (
      combinedLower.includes('rejected') ||
      combinedLower.includes('not selected') ||
      combinedLower.includes('regret') ||
      combinedLower.includes('other candidates')
    ) {
      bgColor = 'bg-rose-50';
      textColor = 'text-rose-600';
      tag = 'Not Selected';
      tagColor = 'bg-rose-100 text-rose-700';
    } else if (rawType === 'application') {
      bgColor = 'bg-rose-50';
      textColor = 'text-[#D60041]';
      tag = isCandidateRole ? 'Application' : 'New Application';
      tagColor = 'bg-rose-100 text-[#D60041]';
    } else if (rawType === 'hr_decision') {
      bgColor = 'bg-indigo-50';
      textColor = 'text-indigo-600';
      tag = 'Hiring Decision';
      tagColor = 'bg-indigo-100 text-indigo-700';
    } else {
      bgColor = 'bg-rose-50';
      textColor = 'text-[#D60041]';
      tag = 'Status Update';
      tagColor = 'bg-rose-100 text-[#D60041]';
    }
  } else if (rawType === 'application_withdrawn') {
    iconName = 'AlertCircle';
    bgColor = 'bg-amber-50';
    textColor = 'text-amber-600';
    tag = 'Withdrawn';
    tagColor = 'bg-amber-100 text-amber-700';
  } else if (rawType === 'application_flagged') {
    iconName = 'AlertCircle';
    bgColor = 'bg-amber-50';
    textColor = 'text-amber-600';
    tag = 'Needs Review';
    tagColor = 'bg-amber-100 text-amber-700';
  } else if (rawType === 'job' || rawType === 'new_job_opening') {
    iconName = 'TrendingUp';
    bgColor = 'bg-emerald-50';
    textColor = 'text-emerald-600';
    tag = 'Open Position';
    tagColor = 'bg-emerald-100 text-emerald-700';
  } else if (rawType === 'job_creation') {
    iconName = 'Zap';
    bgColor = 'bg-emerald-50';
    textColor = 'text-emerald-600';
    tag = 'New Job';
    tagColor = 'bg-emerald-100 text-emerald-700';
  } else if (rawType === 'job_update') {
    iconName = 'Edit3';
    bgColor = 'bg-amber-50';
    textColor = 'text-amber-600';
    tag = 'Job Update';
    tagColor = 'bg-amber-100 text-amber-700';
  } else if (rawType === 'job_auto_closed') {
    iconName = 'Briefcase';
    bgColor = 'bg-slate-100';
    textColor = 'text-slate-600';
    tag = 'Job Closed';
    tagColor = 'bg-slate-200/80 text-slate-700';
  } else if (rawType === 'job_cap_warning' || rawType === 'job_deadline_warning') {
    iconName = 'AlertCircle';
    bgColor = 'bg-amber-50';
    textColor = 'text-amber-600';
    tag = 'Job Alert';
    tagColor = 'bg-amber-100 text-amber-700';
  } else if (rawType === 'upload') {
    iconName = 'FileText';
    bgColor = 'bg-orange-50';
    textColor = 'text-orange-600';
    tag = 'Resume Upload';
    tagColor = 'bg-orange-100 text-orange-700';
  } else if (rawType === 'physical_resume') {
    iconName = 'FileText';
    bgColor = 'bg-teal-50';
    textColor = 'text-teal-600';
    tag = 'Imported Resume';
    tagColor = 'bg-teal-100 text-teal-700';
  } else if (rawType === 'registration') {
    iconName = 'UserPlus';
    bgColor = 'bg-blue-50';
    textColor = 'text-blue-600';
    tag = 'New User';
    tagColor = 'bg-blue-100 text-blue-700';
  } else if (rawType === 'hr_registration') {
    iconName = 'ShieldCheck';
    bgColor = 'bg-indigo-50';
    textColor = 'text-indigo-600';
    tag = 'Staff Account';
    tagColor = 'bg-indigo-100 text-indigo-700';
  } else if (rawType === 'candidate_login') {
    iconName = 'Radio';
    bgColor = 'bg-emerald-50';
    textColor = 'text-emerald-600';
    tag = 'Candidate Sign-In';
    tagColor = 'bg-emerald-100 text-emerald-700';
  } else if (rawType === 'hr_login') {
    iconName = 'Radio';
    bgColor = 'bg-purple-50';
    textColor = 'text-purple-600';
    tag = 'Staff Sign-In';
    tagColor = 'bg-purple-100 text-purple-700';
  } else if (rawType === 'account_deletion') {
    iconName = 'AlertCircle';
    bgColor = 'bg-rose-50';
    textColor = 'text-rose-600';
    tag = 'Account Closed';
    tagColor = 'bg-rose-100 text-rose-700';
  } else if (rawType === 'system' || rawType === 'system_alert') {
    iconName = 'ShieldCheck';
    bgColor = 'bg-slate-100';
    textColor = 'text-slate-700';
    tag = 'System Notice';
    tagColor = 'bg-slate-200/80 text-slate-700';
  }

  const timeInfo = formatNotificationTime(n?.created_at || n?.createdAt || new Date());

  return {
    id: n.id,
    title: rawTitle || 'Notification Update',
    message: rawMessage,
    desc: rawMessage,
    sender_role: n?.sender_role ?? null,
    target_role: n?.target_role ?? null,
    target_email: n?.target_email ?? null,
    time: timeInfo.relativeTime,
    relativeTime: timeInfo.relativeTime,
    timeStr: timeInfo.timeStr,
    dateStr: timeInfo.dateStr,
    displayDateTime: timeInfo.displayDateTime,
    fullDateTime: timeInfo.fullDateTime,
    createdAt: timeInfo.date,
    type: n?.type,
    icon: iconName,
    bgColor,
    textColor,
    tag,
    tagColor,
    read: Boolean(n?.is_read ?? n?.read ?? false),
  };
};

export interface NotificationDetailMeta {
  portalLabel: string;
  categoryLabel: string;
  summaryHint: string;
  cleanBody: string;
  senderLabel: string;
  recipientLabel: string;
  actionLabel: string | null;
  actionDescription: string | null;
  actionPath: string | null;
  extractedLinks: string[];
}

/**
 * Produces plain-English metadata and role-aware navigation actions
 * for the enlarged Notification Details side drawer and notification cards.
 */
export const getNotificationDetailMeta = (
  notif: NotificationItem,
  userRole?: string | null,
  pathname: string = ''
): NotificationDetailMeta => {
  const normRole = String(userRole || '').trim().toUpperCase();
  const isAdmin = normRole === 'ADMIN';
  const isHR = normRole === 'HR' || (!isAdmin && pathname.startsWith('/hr'));
  const isCandidate = normRole === 'CANDIDATE' || (!isAdmin && !isHR);

  const portalLabel = isAdmin
    ? 'Admin Portal'
    : isHR
      ? 'HR Workspace'
      : 'Candidate Portal';

  const type = String(notif?.type || '').trim().toLowerCase();
  const cleanBody = stripSenderPrefix(notif?.desc || notif?.message || '');
  const isMsg = isMessageNotification(notif);

  let senderLabel = formatSenderRoleLabel(notif?.sender_role);
  if (isMsg) {
    const senderHint = extractMessageSenderHint(notif);
    if (senderHint) {
      senderLabel = senderHint;
    }
  } else if (!notif?.sender_role) {
    if (type === 'registration' || type === 'candidate_login' || type === 'application' || type === 'upload') {
      senderLabel = isCandidate ? 'System' : 'Candidate';
    } else if (type === 'hr_registration' || type === 'hr_login') {
      senderLabel = 'HR Staff';
    } else {
      senderLabel = 'System';
    }
  }

  const recipientLabel = formatTargetAudienceLabel(notif?.target_role, notif?.target_email, userRole);

  let categoryLabel = notif?.tag || 'General Update';
  let summaryHint = 'Review the full details below to stay up to date.';
  let actionLabel: string | null = null;
  let actionDescription: string | null = null;
  let actionPath: string | null = null;

  if (isMsg) {
    categoryLabel = 'Direct Message';
    summaryHint = 'You received a new chat message in your portal inbox.';
    const basePath = getMessagesPathForRole(userRole, pathname);
    const senderHint = extractMessageSenderHint(notif);
    actionLabel = 'Open Messages';
    actionDescription = 'Go directly to your inbox to read and reply to this conversation.';
    actionPath = senderHint ? `${basePath}?sender=${encodeURIComponent(senderHint)}` : basePath;
  } else if (type === 'schedule' || type === 'combined_interview_suggestion') {
    categoryLabel = 'Interview Schedule';
    summaryHint = isCandidate
      ? 'An update about your interview schedule or confirmation is ready to review.'
      : 'An interview schedule update or candidate response needs your attention.';
    if (isCandidate) {
      actionLabel = 'View My Applications';
      actionDescription = 'Check your interview schedule and status on your applications page.';
      actionPath = '/candidate/applicationtracking';
    } else if (isHR) {
      actionLabel = 'Open Interview Scheduling';
      actionDescription = 'View or update interview slots, meeting links, and candidate confirmations.';
      actionPath = '/hr/scheduling';
    } else if (isAdmin) {
      actionLabel = 'Open Job Oversight';
      actionDescription = 'Review active hiring activity across jobs and applicants.';
      actionPath = '/admin/jobmanagement';
    }
  } else if (
    type === 'assessment_assigned' ||
    type === 'assessment_submitted' ||
    type === 'assessment_reminder' ||
    type === 'assessment_deadline_expired'
  ) {
    categoryLabel = 'Skills Assessment';
    summaryHint = isCandidate
      ? 'This update covers an assessment task or deadline for your application.'
      : 'This update tracks a candidate assessment submission or deadline.';
    if (isCandidate) {
      actionLabel = 'View My Applications';
      actionDescription = 'Open your applications to access or review your assessment details.';
      actionPath = '/candidate/applicationtracking';
    } else if (isHR) {
      actionLabel = 'Open Screening Portal';
      actionDescription = 'Review applicant scores, assessment results, and shortlists.';
      actionPath = '/hr/screeningportal';
    }
  } else if (
    type === 'application' ||
    type === 'application_update' ||
    type === 'status_update' ||
    type === 'application_withdrawn' ||
    type === 'application_flagged' ||
    type === 'hr_decision' ||
    type === 'job_offer_sent'
  ) {
    categoryLabel = type === 'job_offer_sent' ? 'Job Offer' : 'Application Update';
    summaryHint = isCandidate
      ? 'Your job application status or hiring decision has been updated.'
      : 'A candidate application was submitted, updated, or flagged for review.';
    if (isCandidate) {
      actionLabel = 'View My Applications';
      actionDescription = 'See the latest status and next steps for all your submitted applications.';
      actionPath = '/candidate/applicationtracking';
    } else if (isHR) {
      actionLabel = 'Open Applicants';
      actionDescription = 'Review applicant details, resume scores, and hiring stages.';
      actionPath = '/hr/applicants';
    } else if (isAdmin) {
      actionLabel = 'Open Job Oversight';
      actionDescription = 'Inspect application activity and hiring progress across open roles.';
      actionPath = '/admin/jobmanagement';
    }
  } else if (type === 'upload' || type === 'physical_resume') {
    categoryLabel = type === 'physical_resume' ? 'Imported Resume' : 'Resume Upload';
    summaryHint = isCandidate
      ? 'Your resume upload or profile check has finished processing.'
      : 'A resume file was uploaded or imported into the talent pool.';
    if (isCandidate) {
      actionLabel = 'View My Profile';
      actionDescription = 'Review your saved resume details and career profile.';
      actionPath = '/candidate/profile';
    } else if (isHR) {
      actionLabel = type === 'physical_resume' ? 'Open Import Resumes' : 'Open Screening Portal';
      actionDescription =
        type === 'physical_resume'
          ? 'View imported resume files and candidate matching results.'
          : 'Inspect newly uploaded resumes and candidate match scores.';
      actionPath = type === 'physical_resume' ? '/hr/physical-resumes' : '/hr/screeningportal';
    } else if (isAdmin) {
      actionLabel = 'Open User Directory';
      actionDescription = 'Check user profiles and recent account activity.';
      actionPath = '/admin/users';
    }
  } else if (
    type === 'job' ||
    type === 'new_job_opening' ||
    type === 'job_creation' ||
    type === 'job_update' ||
    type === 'job_auto_closed' ||
    type === 'job_cap_warning' ||
    type === 'job_deadline_warning'
  ) {
    categoryLabel = 'Job Posting';
    summaryHint = isCandidate
      ? 'A new or matching open position is available for you to explore.'
      : 'A job posting was created, updated, closed, or reached a limit warning.';
    if (isCandidate) {
      actionLabel = 'Browse Open Positions';
      actionDescription = 'View open roles and apply to positions that fit your background.';
      actionPath = '/candidate/findjobs';
    } else if (isHR) {
      actionLabel = 'Open Job Postings';
      actionDescription = 'Manage active job listings, deadlines, and application limits.';
      actionPath = '/hr/jobs';
    } else if (isAdmin) {
      actionLabel = 'Open Job Oversight';
      actionDescription = 'Monitor all job postings, active roles, and applicant volumes.';
      actionPath = '/admin/jobmanagement';
    }
  } else if (
    type === 'registration' ||
    type === 'hr_registration' ||
    type === 'candidate_login' ||
    type === 'hr_login' ||
    type === 'account_deletion'
  ) {
    categoryLabel = 'Account Activity';
    summaryHint = 'A user registered, signed in, or made a change to their account.';
    if (isAdmin) {
      actionLabel = 'Open User Directory';
      actionDescription = 'Manage user accounts, roles, and access permissions.';
      actionPath = '/admin/users';
    } else if (isHR) {
      actionLabel = 'Open Applicants';
      actionDescription = 'View registered candidates and recent recruitment activity.';
      actionPath = '/hr/applicants';
    } else {
      actionLabel = 'Account Settings';
      actionDescription = 'Review your account security and sign-in preferences.';
      actionPath = '/candidate/settings';
    }
  } else if (type === 'system' || type === 'system_alert') {
    categoryLabel = 'System Notice';
    summaryHint = 'An automated system update or alert was recorded for your portal.';
    if (isAdmin) {
      actionLabel = 'Open System Settings';
      actionDescription = 'Review system settings, automated checks, and portal configuration.';
      actionPath = '/admin/system-config';
    }
  }

  return {
    portalLabel,
    categoryLabel,
    summaryHint,
    cleanBody,
    senderLabel,
    recipientLabel,
    actionLabel,
    actionDescription,
    actionPath,
    extractedLinks: extractUrlsFromText(cleanBody),
  };
};
