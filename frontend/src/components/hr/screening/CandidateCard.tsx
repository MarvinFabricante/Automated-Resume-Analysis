import React, { useState, useRef } from 'react';
import {
  Calendar, MapPin, ChevronDown, CheckCircle2, XCircle, Clock, Search,
  Check, Archive, RotateCcw, FileText, Copy, Mail, Phone,
  Zap, Briefcase, GraduationCap, Sparkles, Ban, PauseCircle, Award
} from 'lucide-react';
import { getAssetUrl } from '../../../services/api';
import {
  resolveCriterionStatus,
  getCriterionStatusBadgeStyle,
} from '../../../utils/criterionStatus';
import PortalDropdown, { PortalDropdownItem } from '../../common/PortalDropdown';
import {
  isWithdrawnStatus,
  isPassedStatus,
  normalizeAppStatus,
  getStageIndexForNormalizedStatus,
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

const CandidateCard: React.FC<CandidateCardProps> = ({
  candidate,
  isSelected = false,
  onToggleSelect,
  onOpenDetails,
  onOpenInterview,
  onUpdateStatus,
  onArchiveApplication,
  onRestoreApplication,
  onDeleteApplication,
  onSkillClick
}) => {
  const [isUpdating, setIsUpdating] = useState<boolean>(false);
  const [isDropdownOpen, setIsDropdownOpen] = useState<boolean>(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const statusButtonRef = useRef<HTMLButtonElement>(null);

  const status = (candidate.status || '').toLowerCase();
  const normStatus = normalizeAppStatus(candidate.status);
  const isWithdrawn = isWithdrawnStatus(candidate.status);
  const isPassed = isPassedStatus(candidate.status);
  const isArchived = status === 'archived';
  const currentRank = getStageIndexForNormalizedStatus(normStatus);

  const avatarUrl = candidate.profileImage
    ? getAssetUrl(candidate.profileImage)
    : `https://ui-avatars.com/api/?name=${encodeURIComponent(candidate.name || 'Candidate')}&background=fdf2f8&color=d81159&bold=true`;

  const formatDate = (dateStr?: string) => {
    if (!dateStr) return "N/A";
    const date = new Date(dateStr);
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
      return { icon: <Archive className="w-3.5 h-3.5" />, color: 'text-slate-600', bg: 'bg-slate-100', border: 'border-slate-200', label: 'Archived' };
    }
    const n = normalizeAppStatus(st);
    switch (n) {
      case 'Submitted':
        return { icon: <FileText className="w-3.5 h-3.5" />, color: 'text-amber-700', bg: 'bg-amber-50', border: 'border-amber-200', label: 'Submitted' };
      case 'Under Review':
        return { icon: <Search className="w-3.5 h-3.5" />, color: 'text-blue-700', bg: 'bg-blue-50', border: 'border-blue-200', label: 'Under Review' };
      case 'Shortlisted':
        return { icon: <Sparkles className="w-3.5 h-3.5" />, color: 'text-purple-700', bg: 'bg-purple-50', border: 'border-purple-200', label: 'Shortlisted' };
      case 'Interview Scheduled':
        return { icon: <Calendar className="w-3.5 h-3.5" />, color: 'text-indigo-700', bg: 'bg-indigo-50', border: 'border-indigo-200', label: 'Interview Scheduled' };
      case 'Interviewed':
        return { icon: <Clock className="w-3.5 h-3.5" />, color: 'text-teal-700', bg: 'bg-teal-50', border: 'border-teal-200', label: 'Interviewed' };
      case 'Passed initial interview':
        return { icon: <Award className="w-3.5 h-3.5" />, color: 'text-emerald-700', bg: 'bg-emerald-50', border: 'border-emerald-200', label: 'Passed Initial' };
      case 'Assessment':
        return { icon: <FileText className="w-3.5 h-3.5" />, color: 'text-cyan-700', bg: 'bg-cyan-50', border: 'border-cyan-200', label: 'Assessment' };
      case 'Final Interview':
        return { icon: <Calendar className="w-3.5 h-3.5" />, color: 'text-violet-700', bg: 'bg-violet-50', border: 'border-violet-200', label: 'Final Interview' };
      case 'Selected':
        return { icon: <CheckCircle2 className="w-3.5 h-3.5" />, color: 'text-emerald-800', bg: 'bg-emerald-50', border: 'border-emerald-300', label: 'Selected' };
      case 'Offer Sent':
        return { icon: <Mail className="w-3.5 h-3.5" />, color: 'text-sky-700', bg: 'bg-sky-50', border: 'border-sky-200', label: 'Offer Sent' };
      case 'Offer Signed':
        return { icon: <CheckCircle2 className="w-3.5 h-3.5" />, color: 'text-emerald-800', bg: 'bg-emerald-50', border: 'border-emerald-300', label: 'Offer Signed' };
      case 'Offer Accepted':
        return { icon: <CheckCircle2 className="w-3.5 h-3.5" />, color: 'text-emerald-800', bg: 'bg-emerald-50', border: 'border-emerald-300', label: 'Offer Accepted' };
      case 'Offer Declined':
        return { icon: <XCircle className="w-3.5 h-3.5" />, color: 'text-rose-700', bg: 'bg-rose-50', border: 'border-rose-200', label: 'Offer Declined' };
      case 'Offer Expired':
        return { icon: <Clock className="w-3.5 h-3.5" />, color: 'text-slate-600', bg: 'bg-slate-100', border: 'border-slate-200', label: 'Offer Expired' };
      case 'On Hold':
        return { icon: <PauseCircle className="w-3.5 h-3.5" />, color: 'text-amber-800', bg: 'bg-amber-50', border: 'border-amber-300', label: 'On Hold' };
      case 'Withdrawn by applicant':
      case 'Withdrawn – hired elsewhere in company':
        return { icon: <Ban className="w-3.5 h-3.5" />, color: 'text-slate-600', bg: 'bg-slate-100', border: 'border-slate-300', label: 'Withdrawn' };
      case 'Not Selected':
        return { icon: <XCircle className="w-3.5 h-3.5" />, color: 'text-rose-700', bg: 'bg-rose-50', border: 'border-rose-200', label: 'Not Selected' };
      default:
        return { icon: <FileText className="w-3.5 h-3.5" />, color: 'text-amber-700', bg: 'bg-amber-50', border: 'border-amber-200', label: n || 'Submitted' };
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
  const match = Math.round(candidate.matchScore || 0);

  const getMatchTheme = () => {
    if (match >= 80) return {
      badge: 'bg-emerald-50 text-emerald-700 border-emerald-200 ring-1 ring-emerald-500/20',
      dot: 'bg-emerald-500',
      ring: '#10b981'
    };
    if (match >= 60) return {
      badge: 'bg-amber-50 text-amber-700 border-amber-200 ring-1 ring-amber-500/20',
      dot: 'bg-amber-500',
      ring: '#f59e0b'
    };
    return {
      badge: 'bg-rose-50 text-rose-700 border-rose-200 ring-1 ring-rose-500/20',
      dot: 'bg-rose-500',
      ring: '#f43f5e'
    };
  };

  const matchTheme = getMatchTheme();

  return (
    <div className={`p-4 sm:p-5 md:p-6 rounded-xl sm:rounded-xl border card-hover-smooth gpu-accelerated group ${
      isWithdrawn
        ? 'bg-slate-50/70 border-slate-200/90 opacity-90'
        : isSelected
          ? 'bg-white border-[#D10043] ring-2 ring-[#D10043]/10 shadow-sm'
          : 'bg-white border-slate-200/80 shadow-sm hover:border-slate-300'
    }`}>
      <div className="flex flex-col lg:flex-row gap-4 sm:gap-6 items-start lg:items-center">

        {/* Selection Checkbox & Avatar (withdrawn applications are not selectable for bulk/shortlist/compare) */}
        <div className="flex items-center gap-3 shrink-0">
          {onToggleSelect && (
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
              title={isWithdrawn ? 'Withdrawn applications cannot be selected' : 'Select candidate'}
            />
          )}

          <div className="relative shrink-0">
            <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-xl overflow-hidden border-2 border-white shadow-sm bg-rose-50">
              <img
                src={avatarUrl}
                alt={candidate.name}
                className="w-full h-full object-cover"
                onError={(e: React.SyntheticEvent<HTMLImageElement>) => {
                  e.currentTarget.onerror = null;
                  e.currentTarget.src = `https://ui-avatars.com/api/?name=${encodeURIComponent(candidate.name || 'Candidate')}&background=fdf2f8&color=d81159&bold=true`;
                }}
              />
            </div>
            <div className={`absolute -bottom-1 -right-1 p-1 rounded-lg border-2 border-white shadow-xs ${statusInfo.bg} ${statusInfo.color}`}>
              {statusInfo.icon}
            </div>
          </div>
        </div>

        {/* Content Section */}
        <div className="flex-grow w-full min-w-0">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2">
            <div>
              <div className="flex flex-wrap items-center gap-2 mb-1">
                <h3
                  onClick={() => onOpenDetails(candidate)}
                  className="text-base sm:text-lg font-semibold text-slate-900 tracking-tight hover:text-[#D10043] cursor-pointer transition-colors"
                >
                  {candidate.name}
                </h3>

                {/* Match Score Badge */}
                <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 text-xs font-semibold uppercase tracking-wider rounded-full border ${matchTheme.badge}`}>
                  <span className={`w-1.5 h-1.5 rounded-full ${matchTheme.dot}`}></span>
                  {match}% Match
                </span>

                {/* Soft Eligibility Flag Badge */}
                {(candidate.below_minimum_proceeded || candidate.eligibility_flag) && (
                  <span
                    className="inline-flex items-center gap-1 px-2.5 py-0.5 text-xs font-semibold rounded-full bg-amber-50 text-amber-800 border border-amber-200"
                    title={
                      candidate.below_minimum_acknowledged_at
                        ? `Acknowledged at ${new Date(candidate.below_minimum_acknowledged_at).toLocaleString()}`
                        : 'Applicant acknowledged below-minimum notice and chose to proceed'
                    }
                  >
                    {candidate.eligibility_flag || 'Below minimum – applicant chose to proceed'}
                  </span>
                )}

                {/* Source Badge */}
                {(() => {
                  const src = candidate.source || 'Online';
                  const isImp = !src.toLowerCase().includes('online');
                  const origin = candidate.import_origin;
                  return (
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 text-xs font-semibold rounded-full border ${
                        isImp
                          ? 'bg-amber-50 text-amber-800 border-amber-200'
                          : 'bg-slate-100 text-slate-700 border-slate-200'
                      }`}
                      title={isImp ? `Imported: ${origin || 'Walk-in'}` : 'Online website application'}
                    >
                      <span>{isImp ? 'Imported' : 'Online'}</span>
                      {isImp && origin && <span className="opacity-75">• {origin}</span>}
                    </span>
                  );
                })()}

                {candidate.ai_powered && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-gradient-to-r from-purple-50 to-rose-50 text-purple-700 border border-purple-100 text-xs font-semibold uppercase tracking-wider rounded-md">
                    <Sparkles size={11} className="text-purple-600" />
                    AI Verified
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-y-1 gap-x-2 text-xs text-slate-500 font-semibold">
                <span className="flex items-center gap-1.5 text-slate-700 font-semibold">
                  <span className="w-1.5 h-1.5 bg-[#D10043] rounded-full shrink-0"></span>
                  <span className="truncate">{candidate.preferredJob}</span>
                </span>
                {candidate.company && candidate.company !== 'N/A' && (
                  <span className="text-slate-400 font-normal">
                    • Prev: {candidate.company}
                  </span>
                )}
              </div>
            </div>

            {/* Mini Score Pillar Breakdown */}
            <div className="grid grid-cols-3 sm:flex items-center gap-1.5 sm:gap-2 w-full sm:w-auto bg-slate-50/90 px-2.5 py-1.5 rounded-xl border border-slate-100 mt-2 sm:mt-0">
              <div
                className="flex items-center justify-center sm:justify-start gap-1 text-xs font-semibold text-blue-700"
                title={`Skills score (${candidate.applied_weights?.skills ?? 40}% weight)`}
              >
                <Zap size={11} className="text-blue-500 shrink-0" />
                <span className="text-xs uppercase tracking-wider text-slate-400 font-semibold sm:hidden">Skill</span>
                <span>{Math.round(candidate.skillsScore || 0)}%</span>
              </div>
              <span className="hidden sm:inline text-slate-300 text-xs">|</span>
              <div
                className="flex items-center justify-center sm:justify-start gap-1 text-xs font-semibold text-purple-700"
                title={`Experience score (${candidate.applied_weights?.experience ?? 30}% weight)`}
              >
                <Briefcase size={11} className="text-purple-500 shrink-0" />
                <span className="text-xs uppercase tracking-wider text-slate-400 font-semibold sm:hidden">Exp</span>
                <span>{Math.round(candidate.experienceScore || 0)}%</span>
              </div>
              <span className="hidden sm:inline text-slate-300 text-xs">|</span>
              <div
                className="flex items-center justify-center sm:justify-start gap-1 text-xs font-semibold text-amber-700"
                title={candidate.education_reason || `Education score (${candidate.applied_weights?.education ?? 15}% weight)`}
              >
                <GraduationCap size={11} className="text-amber-500 shrink-0" />
                <span className="text-xs uppercase tracking-wider text-slate-400 font-semibold sm:hidden">Edu</span>
                <span>{Math.round(candidate.educationScore || 0)}%</span>
              </div>
              {(() => {
                const eduStatus = (candidate.education_status || candidate.education_reason)
                  ? resolveCriterionStatus({
                      explicitStatus: candidate.education_status,
                      reason: candidate.education_reason,
                      score: candidate.educationScore,
                    })
                  : null;
                if (eduStatus !== 'Needs manual review' && eduStatus !== 'Exceeds requirement') return null;
                return (
                  <span
                    className={`hidden md:inline-flex items-center px-1.5 py-0.5 text-xs font-semibold rounded-full border ${getCriterionStatusBadgeStyle(eduStatus).badgeClass}`}
                    title={candidate.education_reason || eduStatus}
                  >
                    {eduStatus === 'Needs manual review' ? 'Edu Review' : 'Edu Exceeds'}
                  </span>
                );
              })()}
            </div>
          </div>

          {/* Skills Pills */}
          <div className="flex flex-wrap gap-1.5 mb-3">
            {(candidate.skills || []).slice(0, 5).map((skill: string, idx: number) => (
              <button
                key={idx}
                type="button"
                onClick={() => onSkillClick && onSkillClick(skill)}
                title={`Filter candidates by skill: ${skill}`}
                className="bg-slate-50 hover:bg-rose-50 text-slate-600 hover:text-[#D10043] border border-slate-200/80 hover:border-rose-200 text-xs font-semibold uppercase tracking-tight px-2 py-0.8 rounded-lg transition-all duration-150 cursor-pointer"
              >
                {skill}
              </button>
            ))}
            {(candidate.skills || []).length > 5 && (
              <span className="bg-slate-50 text-slate-400 text-xs font-semibold px-1.5 py-0.8 rounded-lg border border-slate-200/70">
                +{(candidate.skills || []).length - 5}
              </span>
            )}
          </div>

          {/* Meta Info & Quick Contact */}
          <div className="flex flex-wrap items-center gap-y-1.5 gap-x-4 pt-2.5 border-t border-slate-100 text-xs text-slate-500 font-medium">
            <div className="flex items-center gap-1">
              <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span>Applied {formatDate(candidate.date)}</span>
            </div>

            <div className="flex items-center gap-1">
              <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span className="truncate max-w-[140px]">{candidate.location || "N/A"}</span>
            </div>

            {candidate.email && candidate.email !== 'N/A' && (
              <div className="flex items-center gap-1 text-slate-600">
                <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span className="truncate max-w-[150px] sm:max-w-[180px]">{candidate.email}</span>
                <button
                  type="button"
                  onClick={() => handleCopy(candidate.email, 'email')}
                  title="Copy email"
                  className="hover:text-slate-900 transition-colors p-0.5 cursor-pointer"
                >
                  {copiedField === 'email' ? <Check size={11} className="text-emerald-500" /> : <Copy size={11} />}
                </button>
              </div>
            )}

            {candidate.phone && candidate.phone !== 'N/A' && (
              <div className="flex items-center gap-1 text-slate-600">
                <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <a href={`tel:${candidate.phone}`} className="hover:text-[#D10043] transition-colors">
                  {candidate.phone}
                </a>
                <button
                  type="button"
                  onClick={() => handleCopy(candidate.phone, 'phone')}
                  title="Copy phone"
                  className="hover:text-slate-900 transition-colors p-0.5 cursor-pointer"
                >
                  {copiedField === 'phone' ? <Check size={11} className="text-emerald-500" /> : <Copy size={11} />}
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Action Section - Responsive Two-tier on mobile, inline on desktop */}
        <div className="w-full lg:w-auto shrink-0 pt-3 lg:pt-0 border-t lg:border-t-0 border-slate-100 flex flex-col sm:flex-row lg:flex-row items-stretch sm:items-center gap-2">

          {/* Row 1 on mobile: Quick Icon Actions + Status Dropdown */}
          <div className="flex items-center gap-1.5 sm:gap-2 w-full sm:w-auto">
            {/* Direct Resume View/Download */}
            {candidate.resumeUrl && (
              <button
                type="button"
                onClick={() => {
                  const fullUrl = getAssetUrl(candidate.resumeUrl);
                  window.open(fullUrl, '_blank');
                }}
                title="View / Download Resume"
                className="w-9 h-9 sm:w-10 sm:h-10 flex items-center justify-center bg-slate-50 border border-slate-200 text-slate-600 hover:bg-rose-50 hover:border-rose-200 hover:text-[#D10043] rounded-xl transition-all cursor-pointer shadow-xs hover:shadow-sm shrink-0"
              >
                <FileText size={15} />
              </button>
            )}

            {/* Archive or Restore Button (hidden for withdrawn applications) */}
            {!isWithdrawn && (
              isArchived ? (
                <button
                  type="button"
                  onClick={() => onRestoreApplication ? onRestoreApplication(candidate.id) : onUpdateStatus(candidate.id, 'Submitted')}
                  title="Restore Application"
                  className="w-9 h-9 sm:w-10 sm:h-10 flex items-center justify-center bg-emerald-50 border border-emerald-200 text-emerald-700 hover:bg-emerald-100 hover:border-emerald-300 rounded-xl transition-all cursor-pointer shadow-xs hover:shadow-sm shrink-0"
                >
                  <RotateCcw size={15} />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onArchiveApplication(candidate.id)}
                  title="Archive Candidate"
                  className="w-9 h-9 sm:w-10 sm:h-10 flex items-center justify-center bg-slate-50 border border-slate-200 text-slate-500 hover:bg-amber-50 hover:border-amber-200 hover:text-amber-700 rounded-xl transition-all cursor-pointer shadow-xs hover:shadow-sm shrink-0"
                >
                  <Archive size={15} />
                </button>
              )
            )}

            {/* Status Badge (Withdrawn) OR Portal Status Dropdown */}
            {isWithdrawn ? (
              <span
                className="flex-1 sm:flex-none sm:min-w-[130px] h-9 sm:h-10 inline-flex items-center justify-center gap-1.5 px-3 rounded-xl border text-xs font-semibold bg-slate-100 text-slate-600 border-slate-300 whitespace-nowrap"
                title={normStatus}
              >
                <Ban className="w-3.5 h-3.5 shrink-0" />
                <span>Withdrawn</span>
              </span>
            ) : (
              <div className="relative flex-1 sm:flex-none sm:min-w-[140px]">
                <button
                  ref={statusButtonRef}
                  type="button"
                  aria-haspopup="menu"
                  aria-expanded={isDropdownOpen}
                  onClick={() => setIsDropdownOpen((prev) => !prev)}
                  disabled={isUpdating || isPassed}
                  title={isPassed ? `${statusInfo.label} (read-only stage)` : 'Update application status'}
                  className={`w-full h-9 sm:h-10 flex items-center justify-between gap-1.5 px-2.5 rounded-xl border text-xs font-semibold transition-all ${statusInfo.bg} ${statusInfo.color} ${statusInfo.border} ${
                    isPassed ? 'cursor-default opacity-90' : 'cursor-pointer hover:brightness-95 hover:shadow-xs'
                  } ${isUpdating ? 'opacity-50 animate-pulse' : ''}`}
                >
                  <div className="flex items-center gap-1.5 truncate">
                    {statusInfo.icon}
                    <span className="truncate">{statusInfo.label}</span>
                  </div>
                  {!isPassed && (
                    <ChevronDown className={`w-3.5 h-3.5 shrink-0 transition-transform duration-200 ${isDropdownOpen ? 'rotate-180' : ''}`} />
                  )}
                </button>

                <PortalDropdown
                  isOpen={isDropdownOpen}
                  onClose={() => setIsDropdownOpen(false)}
                  anchorRef={statusButtonRef}
                  align="right"
                  minWidth={210}
                  items={statusDropdownItems}
                  ariaLabel={`Update status for ${candidate.name || 'candidate'}`}
                />
              </div>
            )}
          </div>

          {/* Row 2 on mobile: Details & Schedule Buttons */}
          <div className="flex items-center gap-2 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => onOpenDetails(candidate)}
              className="flex-1 sm:flex-none h-9 sm:h-10 px-3.5 sm:px-4 flex items-center justify-center bg-slate-50 hover:bg-rose-50 text-slate-700 hover:text-[#D10043] rounded-xl text-xs font-semibold transition-all border border-slate-200 hover:border-rose-200 text-center cursor-pointer shadow-xs hover:shadow-sm"
            >
              Details
            </button>
            {!isWithdrawn && !isPassed && (
              <button
                type="button"
                onClick={() => onOpenInterview(candidate)}
                className="flex-1 sm:flex-none h-9 sm:h-10 px-3.5 sm:px-4 flex items-center justify-center bg-[#D10043] hover:bg-[#b00038] text-white rounded-xl text-xs font-semibold transition-all shadow-xs hover:shadow-sm hover:shadow-rose-500/25 active:scale-[0.98] text-center cursor-pointer whitespace-nowrap"
              >
                Schedule
              </button>
            )}
          </div>

        </div>
      </div>
    </div>
  );
};

export default CandidateCard;
