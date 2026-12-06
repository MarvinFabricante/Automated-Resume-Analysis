import React, { useMemo, useRef, useState } from 'react';
import {
  Archive,
  Award,
  Ban,
  Briefcase,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Eye,
  FileText,
  Globe,
  Mail,
  MapPin,
  PauseCircle,
  Phone,
  RotateCcw,
  Search,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { getAssetUrl } from '../../../services/api';
import { openProtectedFileInNewTab } from '../../../utils/authenticatedFile';
import {
  getCriterionStatusBadgeStyle,
  resolveCriterionStatus,
} from '../../../utils/criterionStatus';
import PortalDropdown, { PortalDropdownItem } from '../../common/PortalDropdown';
import {
  getStageIndexForNormalizedStatus,
  isPassedStatus,
  isWithdrawnStatus,
  normalizeAppStatus,
} from '../../../utils/applicationTracker';

export interface CandidateItem {
  id: string | number;
  name?: string;
  status?: string;
  profileImage?: string;
  matchScore?: number;
  skillsScore?: number;
  experienceScore?: number;
  educationScore?: number;
  ai_powered?: boolean;
  preferredJob?: string;
  company?: string;
  skills?: string[];
  date?: string;
  location?: string;
  email?: string;
  phone?: string;
  resumeUrl?: string;
  [key: string]: any;
}

interface CandidateCardProps {
  candidate: CandidateItem;
  isSelected?: boolean;
  onToggleSelect?: (id: string | number) => void;
  onOpenDetails: (candidate: CandidateItem) => void;
  onOpenInterview: (candidate: CandidateItem) => void;
  onUpdateStatus: (id: string | number, status: string) => Promise<any> | void;
  onArchiveApplication: (id: string | number) => void;
  onRestoreApplication?: (id: string | number) => void;
  onDeleteApplication: (id: string | number) => void;
  onSkillClick?: (skill: string) => void;
}

const INITIAL_VISIBLE_SKILLS = 6;

function getInitials(name?: string): string {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'CA';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

const CandidateCard: React.FC<CandidateCardProps> = ({
  candidate,
  isSelected = false,
  onToggleSelect,
  onOpenDetails,
  onOpenInterview,
  onUpdateStatus,
  onArchiveApplication,
  onRestoreApplication,
  onSkillClick,
}) => {
  const [isUpdating, setIsUpdating] = useState<boolean>(false);
  const [isDropdownOpen, setIsDropdownOpen] = useState<boolean>(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [skillsExpanded, setSkillsExpanded] = useState<boolean>(false);
  const [imgError, setImgError] = useState<boolean>(false);
  const statusButtonRef = useRef<HTMLButtonElement>(null);

  const status = (candidate.status || '').toLowerCase();
  const normStatus = normalizeAppStatus(candidate.status);
  const isWithdrawn = isWithdrawnStatus(candidate.status);
  const isPassed = isPassedStatus(candidate.status);
  const isArchived = status === 'archived';
  const currentRank = getStageIndexForNormalizedStatus(normStatus);

  const formatDate = (dateStr?: string) => {
    if (!dateStr) return 'N/A';
    const date = new Date(dateStr);
    if (Number.isNaN(date.getTime())) return 'N/A';
    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  };

  const handleCopy = (text?: string, field?: string) => {
    if (!text || text === 'N/A' || !field) return;
    navigator.clipboard.writeText(text);
    setCopiedField(field);
    setTimeout(() => setCopiedField(null), 2000);
  };

  const getStatusInfo = (st?: string) => {
    const rawUpper = String(st || '').trim().toUpperCase();
    if (rawUpper === 'ARCHIVED') {
      return {
        icon: <Archive className="w-3.5 h-3.5" />,
        color: 'text-slate-600',
        bg: 'bg-slate-100',
        border: 'border-slate-200',
        label: 'Archived',
      };
    }
    const n = normalizeAppStatus(st);
    switch (n) {
      case 'Submitted':
        return {
          icon: <FileText className="w-3.5 h-3.5" />,
          color: 'text-amber-700',
          bg: 'bg-amber-50',
          border: 'border-amber-200',
          label: 'Submitted',
        };
      case 'Under Review':
        return {
          icon: <Search className="w-3.5 h-3.5" />,
          color: 'text-blue-700',
          bg: 'bg-blue-50',
          border: 'border-blue-200',
          label: 'Under Review',
        };
      case 'Shortlisted':
        return {
          icon: <Sparkles className="w-3.5 h-3.5" />,
          color: 'text-purple-700',
          bg: 'bg-purple-50',
          border: 'border-purple-200',
          label: 'Shortlisted',
        };
      case 'Interview Scheduled':
        return {
          icon: <Calendar className="w-3.5 h-3.5" />,
          color: 'text-indigo-700',
          bg: 'bg-indigo-50',
          border: 'border-indigo-200',
          label: 'Interview Scheduled',
        };
      case 'Interviewed':
        return {
          icon: <Clock className="w-3.5 h-3.5" />,
          color: 'text-teal-700',
          bg: 'bg-teal-50',
          border: 'border-teal-200',
          label: 'Interviewed',
        };
      case 'Passed initial interview':
        return {
          icon: <Award className="w-3.5 h-3.5" />,
          color: 'text-emerald-700',
          bg: 'bg-emerald-50',
          border: 'border-emerald-200',
          label: 'Passed Initial',
        };
      case 'Assessment':
        return {
          icon: <FileText className="w-3.5 h-3.5" />,
          color: 'text-cyan-700',
          bg: 'bg-cyan-50',
          border: 'border-cyan-200',
          label: 'Assessment',
        };
      case 'Final Interview':
        return {
          icon: <Calendar className="w-3.5 h-3.5" />,
          color: 'text-violet-700',
          bg: 'bg-violet-50',
          border: 'border-violet-200',
          label: 'Final Interview',
        };
      case 'Selected':
        return {
          icon: <CheckCircle2 className="w-3.5 h-3.5" />,
          color: 'text-emerald-800',
          bg: 'bg-emerald-50',
          border: 'border-emerald-300',
          label: 'Selected',
        };
      case 'Offer Sent':
        return {
          icon: <Mail className="w-3.5 h-3.5" />,
          color: 'text-sky-700',
          bg: 'bg-sky-50',
          border: 'border-sky-200',
          label: 'Offer Sent',
        };
      case 'Offer Signed':
        return {
          icon: <CheckCircle2 className="w-3.5 h-3.5" />,
          color: 'text-emerald-800',
          bg: 'bg-emerald-50',
          border: 'border-emerald-300',
          label: 'Offer Signed',
        };
      case 'Offer Accepted':
        return {
          icon: <CheckCircle2 className="w-3.5 h-3.5" />,
          color: 'text-emerald-800',
          bg: 'bg-emerald-50',
          border: 'border-emerald-300',
          label: 'Offer Accepted',
        };
      case 'Offer Declined':
        return {
          icon: <XCircle className="w-3.5 h-3.5" />,
          color: 'text-rose-700',
          bg: 'bg-rose-50',
          border: 'border-rose-200',
          label: 'Offer Declined',
        };
      case 'Offer Expired':
        return {
          icon: <Clock className="w-3.5 h-3.5" />,
          color: 'text-slate-600',
          bg: 'bg-slate-100',
          border: 'border-slate-200',
          label: 'Offer Expired',
        };
      case 'On Hold':
        return {
          icon: <PauseCircle className="w-3.5 h-3.5" />,
          color: 'text-amber-800',
          bg: 'bg-amber-50',
          border: 'border-amber-300',
          label: 'On Hold',
        };
      case 'Withdrawn by applicant':
      case 'Withdrawn – hired elsewhere in company':
        return {
          icon: <Ban className="w-3.5 h-3.5" />,
          color: 'text-slate-600',
          bg: 'bg-slate-100',
          border: 'border-slate-300',
          label: 'Withdrawn',
        };
      case 'Not Selected':
        return {
          icon: <XCircle className="w-3.5 h-3.5" />,
          color: 'text-rose-700',
          bg: 'bg-rose-50',
          border: 'border-rose-200',
          label: 'Not Selected',
        };
      default:
        return {
          icon: <FileText className="w-3.5 h-3.5" />,
          color: 'text-amber-700',
          bg: 'bg-amber-50',
          border: 'border-amber-200',
          label: n || 'Submitted',
        };
    }
  };

  const statusDropdownItems: PortalDropdownItem[] = [
    'Submitted',
    'Under Review',
    'Shortlisted',
    'Interview Scheduled',
    'Interviewed',
    'Passed initial interview',
    'Not Selected',
  ].map((s) => {
    const info = getStatusInfo(s);
    const isCurrent = normStatus.toLowerCase() === s.toLowerCase();
    const targetRank = getStageIndexForNormalizedStatus(normalizeAppStatus(s));
    const isBackwardMove =
      normStatus !== 'On Hold' &&
      normStatus !== 'Not Selected' &&
      currentRank >= 0 &&
      targetRank >= 0 &&
      targetRank < currentRank;

    return {
      id: s,
      label: info.label,
      active: isCurrent,
      disabled: isCurrent || isBackwardMove,
      leadingIcon: <span className={info.color}>{info.icon}</span>,
      trailingIcon: isCurrent ? <Check className="w-3.5 h-3.5 text-[#D10043]" /> : undefined,
      className: 'text-xs font-medium',
      onSelect: async () => {
        setIsUpdating(true);
        try {
          await onUpdateStatus(candidate.id, s);
        } finally {
          setTimeout(() => setIsUpdating(false), 300);
        }
      },
    };
  });

  const statusInfo = getStatusInfo(candidate.status);
  const match = Math.max(0, Math.min(100, Math.round(candidate.matchScore || 0)));
  const skillsPct = Math.max(0, Math.min(100, Math.round(candidate.skillsScore || 0)));
  const expPct = Math.max(0, Math.min(100, Math.round(candidate.experienceScore || 0)));
  const eduPct = Math.max(0, Math.min(100, Math.round(candidate.educationScore || 0)));

  const matchMeta =
    match >= 80
      ? {
          tier: 'Strong Fit',
          text: 'text-emerald-700',
          bar: 'bg-emerald-500',
          badge: 'bg-emerald-50 text-emerald-700 border-emerald-200',
        }
      : match >= 60
        ? {
            tier: 'Moderate Fit',
            text: 'text-amber-700',
            bar: 'bg-amber-400',
            badge: 'bg-amber-50 text-amber-700 border-amber-200',
          }
        : {
            tier: 'Low Fit',
            text: 'text-rose-700',
            bar: 'bg-rose-400',
            badge: 'bg-rose-50 text-rose-700 border-rose-200',
          };

  const skillsList = useMemo(() => {
    const raw = Array.isArray(candidate.skills) ? candidate.skills : [];
    const seen = new Set<string>();
    const cleaned: string[] = [];
    for (const item of raw) {
      const s = String(item || '').trim();
      if (!s) continue;
      const lower = s.toLowerCase();
      if (lower === 'n/a' || lower === 'none') continue;
      if (!seen.has(lower)) {
        seen.add(lower);
        cleaned.push(s);
      }
    }
    return cleaned;
  }, [candidate.skills]);

  const hasExtraSkills = skillsList.length > INITIAL_VISIBLE_SKILLS;
  const visibleSkills = skillsExpanded ? skillsList : skillsList.slice(0, INITIAL_VISIBLE_SKILLS);
  const hiddenSkillsCount = Math.max(0, skillsList.length - INITIAL_VISIBLE_SKILLS);

  const eduStatus =
    candidate.education_status || candidate.education_reason
      ? resolveCriterionStatus({
          explicitStatus: candidate.education_status,
          reason: candidate.education_reason,
          score: candidate.educationScore,
        })
      : null;

  const source = candidate.source || 'Online';
  const isImported = !source.toLowerCase().includes('online');
  const origin = candidate.import_origin;

  return (
    <article
      className={`group relative rounded-2xl border transition-all duration-200 overflow-hidden ${
        isWithdrawn
          ? 'bg-slate-50/70 border-slate-200/90 opacity-90'
          : isSelected
            ? 'bg-white border-[#D10043] ring-2 ring-[#D10043]/12 shadow-[0_6px_20px_-8px_rgba(209,0,67,0.18)]'
            : 'bg-white border-slate-200/85 shadow-[0_1px_3px_rgba(15,23,42,0.04)] hover:border-slate-300 hover:shadow-[0_10px_28px_-12px_rgba(15,23,42,0.1)]'
      }`}
    >
      {/* Top Status Accent Bar */}
      <div
        className={`h-[3px] w-full transition-colors ${
          isSelected
            ? 'bg-[#D10043]'
            : isWithdrawn
              ? 'bg-slate-300'
              : 'bg-slate-100 group-hover:bg-[#D10043]'
        }`}
      />

      {/* Band 1: Identity + Executive AI Score Panel */}
      <div className="p-4 sm:p-5 pb-3.5 sm:pb-4 flex flex-col xl:flex-row xl:items-start justify-between gap-4">
        <div className="flex items-start gap-3 sm:gap-3.5 min-w-0 flex-1">
          {onToggleSelect && (
            <div className="pt-1 shrink-0">
              <input
                type="checkbox"
                checked={!isWithdrawn && isSelected}
                disabled={isWithdrawn}
                onChange={() => {
                  if (!isWithdrawn) onToggleSelect(candidate.id);
                }}
                className={`w-4 h-4 rounded border-slate-300 text-[#D10043] focus:ring-[#D10043] ${
                  isWithdrawn ? 'opacity-35 cursor-not-allowed' : 'cursor-pointer'
                }`}
                title={
                  isWithdrawn ? 'Withdrawn applications cannot be selected' : 'Select candidate'
                }
                aria-label={`Select ${candidate.name || 'candidate'}`}
              />
            </div>
          )}

          {/* Avatar */}
          <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl overflow-hidden shrink-0 border border-slate-200/90 bg-gradient-to-br from-rose-50 to-slate-100 flex items-center justify-center shadow-2xs">
            {candidate.profileImage && !imgError ? (
              <img
                src={getAssetUrl(candidate.profileImage)}
                alt={candidate.name || 'Candidate'}
                className="w-full h-full object-cover"
                onError={() => setImgError(true)}
              />
            ) : (
              <span className="text-sm font-semibold text-[#D10043]">
                {getInitials(candidate.name)}
              </span>
            )}
          </div>

          {/* Candidate Identity & Metadata Pills */}
          <div className="min-w-0 flex-1">
            {/* Eyebrow Badges */}
            <div className="flex flex-wrap items-center gap-1.5 mb-1.5">
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded-full border whitespace-nowrap ${
                  isImported
                    ? 'bg-amber-50 text-amber-800 border-amber-200/90'
                    : 'bg-slate-100 text-slate-700 border-slate-200/90'
                }`}
                title={isImported ? `Imported: ${origin || 'Walk-in'}` : 'Online application'}
              >
                {isImported ? (
                  <FileText size={10} className="text-amber-600" />
                ) : (
                  <Globe size={10} className="text-slate-500" />
                )}
                <span>{isImported ? `Imported${origin ? ` · ${origin}` : ''}` : 'Online'}</span>
              </span>

              {candidate.ai_powered && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-violet-50 text-violet-700 border border-violet-200/80 text-[11px] font-semibold rounded-full whitespace-nowrap">
                  <Sparkles size={10} className="text-violet-600" />
                  <span>AI Verified</span>
                </span>
              )}

              {(candidate.below_minimum_proceeded || candidate.eligibility_flag) && (
                <span
                  className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded-full bg-amber-50 text-amber-800 border border-amber-200/90"
                  title={
                    candidate.below_minimum_acknowledged_at
                      ? `${candidate.eligibility_flag || 'Below minimum – applicant chose to proceed'} (Acknowledged ${new Date(candidate.below_minimum_acknowledged_at).toLocaleString()})`
                      : candidate.eligibility_flag || 'Below minimum – applicant chose to proceed'
                  }
                >
                  {candidate.eligibility_flag || 'Below minimum — applicant proceeded'}
                </span>
              )}

              {(eduStatus === 'Needs manual review' || eduStatus === 'Exceeds requirement') && (
                <span
                  className={`inline-flex items-center px-2 py-0.5 text-[11px] font-semibold rounded-full border whitespace-nowrap ${getCriterionStatusBadgeStyle(eduStatus).badgeClass}`}
                  title={candidate.education_reason || eduStatus}
                >
                  {eduStatus === 'Needs manual review' ? 'Education Review Needed' : 'Exceeds Education'}
                </span>
              )}
            </div>

            {/* Name */}
            <h3 className="text-base sm:text-lg font-semibold text-slate-950 leading-snug">
              <button
                type="button"
                onClick={() => onOpenDetails(candidate)}
                className="text-left hover:text-[#D10043] transition-colors cursor-pointer break-words"
              >
                {candidate.name || 'Candidate'}
              </button>
            </h3>

            {/* Applied Position & Previous Company */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 text-sm text-slate-600">
              <span className="inline-flex items-center gap-1.5 font-medium text-slate-800">
                <Briefcase size={13} className="text-[#D10043] shrink-0" />
                <span>{candidate.preferredJob || 'General Position'}</span>
              </span>
              {candidate.company && candidate.company !== 'N/A' && (
                <span className="text-xs text-slate-500">Previous: {candidate.company}</span>
              )}
            </div>
          </div>
        </div>

        {/* Executive AI Match & Score Pillars Box */}
        <div className="w-full xl:w-[270px] shrink-0 rounded-xl border border-slate-200/80 bg-slate-50/75 p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                Overall AI Match
              </span>
              <div className="flex items-baseline gap-2 mt-0.5">
                <span className={`text-2xl font-bold tabular-nums leading-none ${matchMeta.text}`}>
                  {match}%
                </span>
                <span
                  className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-semibold whitespace-nowrap ${matchMeta.badge}`}
                >
                  {matchMeta.tier}
                </span>
              </div>
            </div>
          </div>

          <div className="w-full h-1.5 rounded-full bg-slate-200/80 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-300 ${matchMeta.bar}`}
              style={{ width: `${match}%` }}
            />
          </div>

          {/* Clearly Labeled 3-Pillar Breakdown (Always Readable) */}
          <div className="grid grid-cols-3 gap-1.5 pt-1 border-t border-slate-200/70">
            <div
              className="text-center rounded-lg bg-white border border-slate-200/70 py-1.5 px-1"
              title={`Skills match (${candidate.applied_weights?.skills ?? 40}% weight)`}
            >
              <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                Skills
              </span>
              <span className="block text-xs font-bold text-blue-700 tabular-nums mt-0.5">
                {skillsPct}%
              </span>
            </div>
            <div
              className="text-center rounded-lg bg-white border border-slate-200/70 py-1.5 px-1"
              title={`Experience match (${candidate.applied_weights?.experience ?? 30}% weight)`}
            >
              <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                Experience
              </span>
              <span className="block text-xs font-bold text-violet-700 tabular-nums mt-0.5">
                {expPct}%
              </span>
            </div>
            <div
              className="text-center rounded-lg bg-white border border-slate-200/70 py-1.5 px-1"
              title={
                candidate.education_reason ||
                `Education match (${candidate.applied_weights?.education ?? 15}% weight)`
              }
            >
              <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                Education
              </span>
              <span className="block text-xs font-bold text-amber-700 tabular-nums mt-0.5">
                {eduPct}%
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Band 2: Contact Details & Expandable Candidate Skills */}
      <div className="px-4 sm:px-5 pb-4 space-y-3.5">
        {/* Clean Contact & Metadata Strip */}
        <div className="flex flex-wrap items-center gap-x-4 sm:gap-x-5 gap-y-2 py-2.5 px-3 sm:px-3.5 rounded-xl bg-slate-50/70 border border-slate-200/60 text-xs text-slate-600">
          <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span className="text-slate-500">Applied:</span>
            <span className="font-semibold text-slate-800 tabular-nums">
              {formatDate(candidate.date)}
            </span>
          </div>

          <div className="inline-flex items-center gap-1.5">
            <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span className="font-medium text-slate-700">{candidate.location || 'Not specified'}</span>
          </div>

          {candidate.email && candidate.email !== 'N/A' && (
            <div className="inline-flex items-center gap-1.5">
              <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span className="font-medium text-slate-700 break-all">{candidate.email}</span>
              <button
                type="button"
                onClick={() => handleCopy(candidate.email, 'email')}
                title="Copy email"
                aria-label="Copy email address"
                className="text-slate-400 hover:text-slate-800 transition-colors p-0.5 cursor-pointer"
              >
                {copiedField === 'email' ? (
                  <Check size={12} className="text-emerald-600" />
                ) : (
                  <Copy size={12} />
                )}
              </button>
            </div>
          )}

          {candidate.phone && candidate.phone !== 'N/A' && (
            <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <a
                href={`tel:${candidate.phone}`}
                className="font-medium text-slate-700 hover:text-[#D10043] transition-colors"
              >
                {candidate.phone}
              </a>
              <button
                type="button"
                onClick={() => handleCopy(candidate.phone, 'phone')}
                title="Copy phone"
                aria-label="Copy phone number"
                className="text-slate-400 hover:text-slate-800 transition-colors p-0.5 cursor-pointer"
              >
                {copiedField === 'phone' ? (
                  <Check size={12} className="text-emerald-600" />
                ) : (
                  <Copy size={12} />
                )}
              </button>
            </div>
          )}
        </div>

        {/* Candidate Skills Section (Expandable +N More) */}
        {skillsList.length > 0 && (
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Candidate Skills
                </span>
                <span className="px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-600 text-[11px] font-semibold tabular-nums leading-none">
                  {skillsList.length}
                </span>
              </div>
              {onSkillClick && (
                <span className="text-[11px] text-slate-400">Click any skill to filter pool</span>
              )}
            </div>

            <div
              className={
                skillsExpanded
                  ? 'p-3 rounded-xl bg-slate-50 border border-slate-200/80 max-h-44 overflow-y-auto'
                  : ''
              }
            >
              <div className="flex flex-wrap items-center gap-1.5">
                {visibleSkills.map((skill) => (
                  <button
                    key={skill}
                    type="button"
                    onClick={() => onSkillClick && onSkillClick(skill)}
                    title={`Filter candidates by skill: ${skill}`}
                    className="inline-flex items-center px-2.5 py-1 rounded-lg bg-white hover:bg-rose-50 text-slate-700 hover:text-[#D10043] border border-slate-200/90 hover:border-rose-200 text-xs font-medium leading-none transition-colors cursor-pointer"
                  >
                    {skill}
                  </button>
                ))}

                {hasExtraSkills && (
                  <button
                    type="button"
                    data-testid="toggle-candidate-skills"
                    aria-expanded={skillsExpanded}
                    onClick={() => setSkillsExpanded((prev) => !prev)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold border leading-none transition-colors cursor-pointer whitespace-nowrap ${
                      skillsExpanded
                        ? 'bg-slate-800 text-white border-slate-800 hover:bg-slate-900'
                        : 'bg-rose-50 hover:bg-rose-100 text-[#D10043] border-rose-200/90'
                    }`}
                  >
                    <span>{skillsExpanded ? 'Show less' : `+${hiddenSkillsCount} more`}</span>
                    {skillsExpanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Band 3: Calm Dedicated Footer Action Bar */}
      <div className="px-4 sm:px-5 py-3 bg-slate-50/75 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        {/* Left: Status Selector & Utility Actions */}
        <div className="flex flex-wrap items-center gap-2">
          {isWithdrawn ? (
            <span
              className="h-9 inline-flex items-center gap-1.5 px-3 rounded-xl border text-xs font-semibold bg-slate-100 text-slate-600 border-slate-300 whitespace-nowrap"
              title={normStatus}
            >
              <Ban className="w-3.5 h-3.5 shrink-0" />
              <span>Withdrawn</span>
            </span>
          ) : (
            <div className="relative">
              <button
                ref={statusButtonRef}
                type="button"
                aria-haspopup="menu"
                aria-expanded={isDropdownOpen}
                onClick={() => setIsDropdownOpen((prev) => !prev)}
                disabled={isUpdating || isPassed}
                title={
                  isPassed ? `${statusInfo.label} (read-only stage)` : 'Update application status'
                }
                className={`h-9 inline-flex items-center justify-between gap-2 px-3 rounded-xl border text-xs font-semibold transition-all whitespace-nowrap ${statusInfo.bg} ${statusInfo.color} ${statusInfo.border} ${
                  isPassed ? 'cursor-default opacity-90' : 'cursor-pointer hover:brightness-95'
                } ${isUpdating ? 'opacity-50 animate-pulse' : ''}`}
              >
                <span className="inline-flex items-center gap-1.5">
                  {statusInfo.icon}
                  <span>{statusInfo.label}</span>
                </span>
                {!isPassed && (
                  <ChevronDown
                    className={`w-3.5 h-3.5 shrink-0 transition-transform duration-200 ${
                      isDropdownOpen ? 'rotate-180' : ''
                    }`}
                  />
                )}
              </button>

              <PortalDropdown
                isOpen={isDropdownOpen}
                onClose={() => setIsDropdownOpen(false)}
                anchorRef={statusButtonRef}
                align="left"
                minWidth={210}
                items={statusDropdownItems}
                ariaLabel={`Update status for ${candidate.name || 'candidate'}`}
              />
            </div>
          )}

          {candidate.resumeUrl && (
            <button
              type="button"
              onClick={() => {
                openProtectedFileInNewTab(
                  candidate.resumeUrl!,
                  `${(candidate.name || 'Candidate').replace(/\s+/g, '_')}_Resume.pdf`
                ).catch((err) => {
                  console.error('Failed to open resume:', err);
                });
              }}
              className="h-9 inline-flex items-center gap-1.5 px-3 bg-white hover:bg-slate-50 border border-slate-200 hover:border-slate-300 text-slate-700 hover:text-[#D10043] rounded-xl text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              <FileText size={13} />
              <span>Resume</span>
            </button>
          )}

          {!isWithdrawn &&
            (isArchived ? (
              <button
                type="button"
                onClick={() =>
                  onRestoreApplication
                    ? onRestoreApplication(candidate.id)
                    : onUpdateStatus(candidate.id, 'Submitted')
                }
                className="h-9 inline-flex items-center gap-1.5 px-3 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-700 rounded-xl text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                <RotateCcw size={13} />
                <span>Restore</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onArchiveApplication(candidate.id)}
                className="h-9 inline-flex items-center gap-1.5 px-3 bg-white hover:bg-amber-50 border border-slate-200 hover:border-amber-200 text-slate-600 hover:text-amber-700 rounded-xl text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                <Archive size={13} />
                <span>Archive</span>
              </button>
            ))}
        </div>

        {/* Right: Primary Actions */}
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 w-full sm:w-auto shrink-0">
          <button
            type="button"
            onClick={() => onOpenDetails(candidate)}
            className="flex-1 sm:flex-none h-9 px-3.5 inline-flex items-center justify-center gap-1.5 bg-white hover:bg-slate-50 text-slate-700 hover:text-[#D10043] rounded-xl text-xs font-semibold transition-colors border border-slate-200 hover:border-rose-200 cursor-pointer whitespace-nowrap shadow-2xs"
          >
            <Eye size={13} />
            <span>View Details</span>
          </button>

          {!isWithdrawn && !isPassed && (
            <button
              type="button"
              onClick={() => onOpenInterview(candidate)}
              className="flex-1 sm:flex-none h-9 px-4 inline-flex items-center justify-center gap-1.5 bg-[#D10043] hover:bg-[#b5003a] text-white rounded-xl text-xs font-semibold transition-colors shadow-sm shadow-[#D10043]/15 cursor-pointer whitespace-nowrap"
            >
              <Calendar size={13} />
              <span>Schedule Interview</span>
            </button>
          )}
        </div>
      </div>
    </article>
  );
};

export default CandidateCard;
