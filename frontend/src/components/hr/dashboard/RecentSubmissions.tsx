import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from '@/utils/navigation';
import {
  ArrowRight,
  ArrowUpDown,
  Building2,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  Eye,
  Filter,
  MapPin,
  RotateCcw,
  Search,
  Users,
  X,
} from 'lucide-react';
import { getAssetUrl } from '../../../services/api';
import {
  DashboardStatusBucket,
  categorizeApplicationStatus,
  getCandidatePosition,
  matchesPositionFilter,
  sortCandidatesByOption,
} from '../../../utils/hrAnalytics';
import {
  getStatusBadgeMeta,
  isResolvedStatus,
  isWithdrawnStatus,
} from '../../../utils/applicationTracker';
import { parseNotificationDate } from '../../../utils/notificationUtils';
import ViewCandidateDetailsModal from '../../modals/hr/ViewCandidateDetailsModal';
import NewScheduleModal from '../../modals/hr/NewScheduleModal';

export interface RecentCandidate {
  id?: string | number;
  name?: string;
  candidate_name?: string;
  preferredJob?: string;
  job_title?: string;
  jobDepartment?: string;
  jobLocation?: string;
  location?: string;
  skills?: string[] | string;
  matchScore?: number;
  match_score?: number;
  status?: string;
  profileImage?: string;
  profile_image_url?: string;
  date?: string;
  created_at?: string;
  candidate_email?: string;
  email?: string;
  [key: string]: any;
}

interface SubmissionRowProps {
  candidate: RecentCandidate;
  isActive: boolean;
  onQuickView: (candidate: RecentCandidate) => void;
  onSchedule: (candidate: RecentCandidate) => void;
  onScreen: (candidate: RecentCandidate) => void;
}

const getInitials = (name: string): string => {
  const parts = (name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'AP';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
};

const getRelativeTime = (dStr?: string) => {
  if (!dStr) return 'Recently';
  try {
    const d = parseNotificationDate(dStr);
    if (Number.isNaN(d.getTime())) return 'Recently';
    const diffMs = Date.now() - d.getTime();
    if (diffMs < 0) return 'Just now';
    const diffMins = Math.floor(diffMs / 60000);
    const diffHrs = Math.floor(diffMs / 3600000);
    const diffDays = Math.floor(diffHrs / 24);

    if (diffMins < 5) return 'Just now';
    if (diffMins < 60) return `${diffMins}m ago`;
    if (diffHrs < 24) return `${diffHrs}h ago`;
    if (diffDays === 1) return 'Yesterday';
    if (diffDays < 7) return `${diffDays}d ago`;
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  } catch {
    return 'Recently';
  }
};

const INITIAL_VISIBLE_SKILLS = 3;

const SubmissionRow: React.FC<SubmissionRowProps> = ({
  candidate,
  isActive,
  onQuickView,
  onSchedule,
  onScreen,
}) => {
  const [skillsExpanded, setSkillsExpanded] = useState<boolean>(false);
  const [imgError, setImgError] = useState<boolean>(false);

  const name = candidate.candidate_name || candidate.name || 'Candidate';
  const email = candidate.candidate_email || candidate.email || '';
  const preferredJob = candidate.job_title || candidate.preferredJob || 'General Position';
  const department = candidate.jobDepartment || candidate.job?.department;
  const location = candidate.jobLocation || candidate.location;
  const skills = candidate.skills;
  const score = Math.max(
    0,
    Math.min(100, Math.round(candidate.match_score ?? candidate.matchScore ?? 0))
  );
  const status = candidate.status;
  const profileImage = candidate.profileImage || candidate.profile_image_url;
  const dateStr = candidate.date || candidate.created_at;

  const statusInfo = getStatusBadgeMeta(status);

  const skillsList = useMemo(() => {
    const raw = Array.isArray(skills)
      ? skills
      : typeof skills === 'string'
        ? skills.split(/[,;\n•]+/)
        : [];
    const seen = new Set<string>();
    const cleaned: string[] = [];
    for (const item of raw) {
      const s = String(item || '').trim();
      if (!s) continue;
      const key = s.toLowerCase();
      if (key === 'n/a' || key === 'none') continue;
      if (!seen.has(key)) {
        seen.add(key);
        cleaned.push(s);
      }
    }
    return cleaned;
  }, [skills]);

  const hasExtraSkills = skillsList.length > INITIAL_VISIBLE_SKILLS;
  const visibleSkills = skillsExpanded ? skillsList : skillsList.slice(0, INITIAL_VISIBLE_SKILLS);
  const hiddenSkillsCount = Math.max(0, skillsList.length - INITIAL_VISIBLE_SKILLS);

  const scoreTextColor =
    score >= 80 ? 'text-emerald-700' : score >= 60 ? 'text-amber-700' : 'text-slate-700';

  const scoreTierColor =
    score >= 80 ? 'text-emerald-600' : score >= 60 ? 'text-amber-600' : 'text-slate-500';

  const scoreBarColor =
    score >= 80 ? 'bg-emerald-500' : score >= 60 ? 'bg-amber-400' : 'bg-slate-400';

  const scoreTierText = score >= 80 ? 'Strong' : score >= 60 ? 'Moderate' : 'Basic';

  const canSchedule = !isWithdrawnStatus(status) && !isResolvedStatus(status);

  return (
    <tr
      onClick={() => onQuickView(candidate)}
      className={`group transition-colors cursor-pointer ${
        skillsExpanded ? 'align-top' : 'align-middle'
      } ${
        isActive
          ? 'bg-rose-50/45 shadow-[inset_3px_0_0_#D10043]'
          : 'bg-white hover:bg-slate-50/75'
      }`}
    >
      {/* Column 1: Applicant Identity */}
      <td className="py-[18px] pl-5 sm:pl-6 pr-4">
        <div className={`flex gap-3.5 min-w-0 ${skillsExpanded ? 'items-start' : 'items-center'}`}>
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-rose-50 to-slate-100 border border-rose-200/75 flex items-center justify-center overflow-hidden shrink-0 shadow-2xs">
            {profileImage && !imgError ? (
              <img
                src={getAssetUrl(profileImage)}
                alt={name}
                onError={() => setImgError(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <span className="text-[13px] font-semibold text-[#D10043] tracking-tight">
                {getInitials(name)}
              </span>
            )}
          </div>

          <div className="min-w-0 flex-1">
            <p className="text-[14px] font-semibold text-slate-950 group-hover:text-[#D10043] transition-colors leading-snug break-words">
              {name}
            </p>
            {email && (
              <p className="text-[12.5px] text-slate-500 mt-0.5 leading-snug [overflow-wrap:anywhere]">
                {email}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1.5 text-xs text-slate-500">
              <span
                title={dateStr ? parseNotificationDate(dateStr).toLocaleString() : undefined}
                className="inline-flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                <Clock size={12} className="text-slate-400 shrink-0" />
                <span>{getRelativeTime(dateStr)}</span>
              </span>
              {location && location !== 'N/A' && (
                <>
                  <span className="text-slate-300 shrink-0" aria-hidden="true">
                    ·
                  </span>
                  <span className="inline-flex items-start gap-1 leading-snug break-words">
                    <MapPin size={12} className="text-slate-400 shrink-0 mt-0.5" />
                    <span>{location}</span>
                  </span>
                </>
              )}
            </div>
          </div>
        </div>
      </td>

      {/* Column 2: Applied Position & Expandable Skills */}
      <td className="py-[18px] px-4">
        <div className="space-y-2.5 min-w-0">
          <div className="min-w-0">
            <p className="text-[14px] font-semibold text-slate-900 leading-snug break-words">
              {preferredJob}
            </p>
            {department && department !== 'N/A' && (
              <p className="inline-flex items-start gap-1.5 text-xs text-slate-500 mt-1 leading-snug break-words">
                <Building2 size={12} className="text-slate-400 shrink-0 mt-0.5" />
                <span>{department}</span>
              </p>
            )}
          </div>

          {skillsList.length > 0 && (
            <div
              onClick={(e) => {
                if (skillsExpanded) e.stopPropagation();
              }}
              className={
                skillsExpanded
                  ? 'p-2.5 rounded-xl bg-slate-50/90 border border-slate-200/80 max-h-36 overflow-y-auto overscroll-contain'
                  : ''
              }
            >
              <div className="flex flex-wrap items-center gap-1.5">
                {visibleSkills.map((skill: string, i: number) => (
                  <span
                    key={`${skill}-${i}`}
                    className="inline-flex items-center px-2.5 py-0.5 rounded-md bg-slate-50 border border-slate-200/85 text-xs font-medium text-slate-700 leading-5 break-words"
                  >
                    {skill}
                  </span>
                ))}

                {hasExtraSkills && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSkillsExpanded((prev) => !prev);
                    }}
                    aria-expanded={skillsExpanded}
                    data-testid="toggle-candidate-skills"
                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-semibold leading-5 border transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D10043]/30 ${
                      skillsExpanded
                        ? 'bg-slate-800 text-white border-slate-800 hover:bg-slate-900'
                        : 'bg-rose-50/90 hover:bg-rose-100 text-[#D10043] border-rose-200/90'
                    }`}
                  >
                    <span>{skillsExpanded ? 'Show less' : `+${hiddenSkillsCount} more`}</span>
                    {skillsExpanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </td>

      {/* Column 3: Match Score */}
      <td className="py-[18px] px-4">
        <div className="w-[116px] space-y-2">
          <div className="flex items-baseline justify-between gap-2">
            <span className={`text-[15px] font-bold tabular-nums tracking-tight leading-none ${scoreTextColor}`}>
              {score}%
            </span>
            <span className={`text-xs font-semibold whitespace-nowrap leading-none ${scoreTierColor}`}>
              {scoreTierText}
            </span>
          </div>
          <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden ring-1 ring-inset ring-slate-200/60">
            <div
              className={`h-full rounded-full transition-all duration-500 ${scoreBarColor}`}
              style={{ width: `${score}%` }}
            />
          </div>
        </div>
      </td>

      {/* Column 4: Stage */}
      <td className="py-[18px] px-4">
        <span
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border whitespace-nowrap ${statusInfo.badgeClass}`}
        >
          <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${statusInfo.dotClass}`} />
          <span>{statusInfo.label}</span>
        </span>
      </td>

      {/* Column 5: Actions */}
      <td className="py-[18px] pl-4 pr-5 sm:pr-6 text-right whitespace-nowrap">
        <div
          className="inline-flex items-center justify-end gap-1.5"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => onQuickView(candidate)}
            className={`h-[34px] inline-flex items-center gap-1.5 px-2.5 rounded-lg text-xs font-semibold border shadow-2xs transition-all cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D10043]/30 ${
              isActive
                ? 'bg-[#D10043] text-white border-[#D10043]'
                : 'bg-white hover:bg-slate-50 text-slate-700 hover:text-slate-950 border-slate-200 hover:border-slate-300'
            }`}
            title="Open application details side panel"
          >
            <Eye size={13} />
            <span>Details</span>
          </button>

          {canSchedule && (
            <button
              type="button"
              onClick={() => onSchedule(candidate)}
              className="h-[34px] inline-flex items-center gap-1.5 px-2.5 bg-rose-50/90 hover:bg-rose-100 text-[#D10043] border border-rose-200/90 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D10043]/30"
              title="Open interview scheduling side panel"
            >
              <Calendar size={13} />
              <span>Schedule</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => onScreen(candidate)}
            className="h-[34px] w-[34px] inline-flex items-center justify-center bg-slate-50 hover:bg-slate-900 text-slate-600 hover:text-white border border-slate-200 hover:border-slate-900 rounded-lg transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D10043]/30"
            title="Open in Screening Portal"
            aria-label={`Open ${name} in Screening Portal`}
          >
            <ChevronRight size={15} />
          </button>
        </div>
      </td>
    </tr>
  );
};

const SubmissionCard: React.FC<SubmissionRowProps> = ({
  candidate,
  isActive,
  onQuickView,
  onSchedule,
  onScreen,
}) => {
  const [skillsExpanded, setSkillsExpanded] = useState<boolean>(false);
  const [imgError, setImgError] = useState<boolean>(false);

  const name = candidate.candidate_name || candidate.name || 'Candidate';
  const email = candidate.candidate_email || candidate.email || '';
  const preferredJob = candidate.job_title || candidate.preferredJob || 'General Position';
  const department = candidate.jobDepartment || candidate.job?.department;
  const location = candidate.jobLocation || candidate.location;
  const skills = candidate.skills;
  const score = Math.max(
    0,
    Math.min(100, Math.round(candidate.match_score ?? candidate.matchScore ?? 0))
  );
  const status = candidate.status;
  const profileImage = candidate.profileImage || candidate.profile_image_url;
  const dateStr = candidate.date || candidate.created_at;
  const statusInfo = getStatusBadgeMeta(status);

  const skillsList = useMemo(() => {
    const raw = Array.isArray(skills)
      ? skills
      : typeof skills === 'string'
        ? skills.split(/[,;\n•]+/)
        : [];
    const seen = new Set<string>();
    const cleaned: string[] = [];
    for (const item of raw) {
      const s = String(item || '').trim();
      if (!s) continue;
      const key = s.toLowerCase();
      if (key === 'n/a' || key === 'none') continue;
      if (!seen.has(key)) {
        seen.add(key);
        cleaned.push(s);
      }
    }
    return cleaned;
  }, [skills]);

  const hasExtraSkills = skillsList.length > INITIAL_VISIBLE_SKILLS;
  const visibleSkills = skillsExpanded ? skillsList : skillsList.slice(0, INITIAL_VISIBLE_SKILLS);
  const hiddenSkillsCount = Math.max(0, skillsList.length - INITIAL_VISIBLE_SKILLS);

  const scoreTextColor =
    score >= 80 ? 'text-emerald-700' : score >= 60 ? 'text-amber-700' : 'text-slate-700';
  const scoreTierColor =
    score >= 80 ? 'text-emerald-600' : score >= 60 ? 'text-amber-600' : 'text-slate-500';
  const scoreBarColor =
    score >= 80 ? 'bg-emerald-500' : score >= 60 ? 'bg-amber-400' : 'bg-slate-400';
  const scoreTierText = score >= 80 ? 'Strong' : score >= 60 ? 'Moderate' : 'Basic';
  const canSchedule = !isWithdrawnStatus(status) && !isResolvedStatus(status);

  return (
    <article
      onClick={() => onQuickView(candidate)}
      className={`p-4 sm:p-5 transition-colors cursor-pointer space-y-3.5 ${
        isActive
          ? 'bg-rose-50/45 shadow-[inset_3px_0_0_#D10043]'
          : 'bg-white hover:bg-slate-50/75'
      }`}
    >
      {/* Top Row: Avatar + Identity + Stage Badge */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0 flex-1">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-rose-50 to-slate-100 border border-rose-200/75 flex items-center justify-center overflow-hidden shrink-0 shadow-2xs">
            {profileImage && !imgError ? (
              <img
                src={getAssetUrl(profileImage)}
                alt={name}
                onError={() => setImgError(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <span className="text-[13px] font-semibold text-[#D10043] tracking-tight">
                {getInitials(name)}
              </span>
            )}
          </div>

          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-slate-950 leading-snug break-words">
              {name}
            </p>
            {email && (
              <p className="text-xs text-slate-500 mt-0.5 leading-snug [overflow-wrap:anywhere]">
                {email}
              </p>
            )}
          </div>
        </div>

        <span
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border whitespace-nowrap shrink-0 ${statusInfo.badgeClass}`}
        >
          <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${statusInfo.dotClass}`} />
          <span>{statusInfo.label}</span>
        </span>
      </div>

      {/* Position, Department, Time & Location */}
      <div className="space-y-1">
        <p className="text-[13.5px] font-semibold text-slate-900 leading-snug break-words">
          {preferredJob}
        </p>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
          {department && department !== 'N/A' && (
            <span className="inline-flex items-center gap-1 leading-snug break-words">
              <Building2 size={12} className="text-slate-400 shrink-0" />
              <span>{department}</span>
            </span>
          )}
          <span
            title={dateStr ? parseNotificationDate(dateStr).toLocaleString() : undefined}
            className="inline-flex items-center gap-1 whitespace-nowrap shrink-0"
          >
            <Clock size={12} className="text-slate-400 shrink-0" />
            <span>{getRelativeTime(dateStr)}</span>
          </span>
          {location && location !== 'N/A' && (
            <span className="inline-flex items-center gap-1 leading-snug break-words">
              <MapPin size={12} className="text-slate-400 shrink-0" />
              <span>{location}</span>
            </span>
          )}
        </div>
      </div>

      {/* Expandable Skills */}
      {skillsList.length > 0 && (
        <div
          onClick={(e) => {
            if (skillsExpanded) e.stopPropagation();
          }}
          className={
            skillsExpanded
              ? 'p-2.5 rounded-xl bg-slate-50/90 border border-slate-200/80 max-h-36 overflow-y-auto overscroll-contain'
              : ''
          }
        >
          <div className="flex flex-wrap items-center gap-1.5">
            {visibleSkills.map((skill: string, i: number) => (
              <span
                key={`${skill}-${i}`}
                className="inline-flex items-center px-2.5 py-0.5 rounded-md bg-slate-50 border border-slate-200/85 text-xs font-medium text-slate-700 leading-5 break-words"
              >
                {skill}
              </span>
            ))}
            {hasExtraSkills && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setSkillsExpanded((prev) => !prev);
                }}
                aria-expanded={skillsExpanded}
                className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-semibold leading-5 border transition-colors cursor-pointer whitespace-nowrap ${
                  skillsExpanded
                    ? 'bg-slate-800 text-white border-slate-800 hover:bg-slate-900'
                    : 'bg-rose-50/90 hover:bg-rose-100 text-[#D10043] border-rose-200/90'
                }`}
              >
                <span>{skillsExpanded ? 'Show less' : `+${hiddenSkillsCount} more`}</span>
                {skillsExpanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Match Score Bar + Action Buttons */}
      <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="w-full sm:w-44 space-y-1.5">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">Match Score</span>
            <div className="flex items-baseline gap-1.5">
              <span className={`text-sm font-bold tabular-nums leading-none ${scoreTextColor}`}>
                {score}%
              </span>
              <span className={`text-xs font-semibold leading-none ${scoreTierColor}`}>
                {scoreTierText}
              </span>
            </div>
          </div>
          <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden ring-1 ring-inset ring-slate-200/60">
            <div
              className={`h-full rounded-full transition-all duration-500 ${scoreBarColor}`}
              style={{ width: `${score}%` }}
            />
          </div>
        </div>

        <div
          className="flex flex-wrap items-center gap-2 sm:justify-end"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => onQuickView(candidate)}
            className={`flex-1 sm:flex-initial h-9 inline-flex items-center justify-center gap-1.5 px-3 rounded-lg text-xs font-semibold border shadow-2xs transition-all cursor-pointer whitespace-nowrap ${
              isActive
                ? 'bg-[#D10043] text-white border-[#D10043]'
                : 'bg-white hover:bg-slate-50 text-slate-700 hover:text-slate-950 border-slate-200 hover:border-slate-300'
            }`}
          >
            <Eye size={13} />
            <span>Details</span>
          </button>

          {canSchedule && (
            <button
              type="button"
              onClick={() => onSchedule(candidate)}
              className="flex-1 sm:flex-initial h-9 inline-flex items-center justify-center gap-1.5 px-3 bg-rose-50/90 hover:bg-rose-100 text-[#D10043] border border-rose-200/90 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              <Calendar size={13} />
              <span>Schedule</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => onScreen(candidate)}
            className="h-9 w-9 inline-flex items-center justify-center bg-slate-50 hover:bg-slate-900 text-slate-600 hover:text-white border border-slate-200 hover:border-slate-900 rounded-lg transition-colors cursor-pointer shrink-0"
            title="Open in Screening Portal"
            aria-label={`Open ${name} in Screening Portal`}
          >
            <ChevronRight size={15} />
          </button>
        </div>
      </div>
    </article>
  );
};

interface RecentSubmissionsProps {
  candidates?: RecentCandidate[];
}

const RecentSubmissions: React.FC<RecentSubmissionsProps> = ({ candidates = [] }) => {
  const navigate = useNavigate();
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [selectedFilter, setSelectedFilter] = useState<string>('ALL');
  const [positionFilter, setPositionFilter] = useState<string>('ALL');
  const [sortBy, setSortBy] = useState<string>('date_desc');
  const [showAllFiltered, setShowAllFiltered] = useState<boolean>(false);
  const [visibleLimit, setVisibleLimit] = useState<number>(20);
  const [drawerCandidate, setDrawerCandidate] = useState<RecentCandidate | null>(null);
  const [scheduleCandidate, setScheduleCandidate] = useState<RecentCandidate | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  };

  useEffect(() => {
    setVisibleLimit(20);
  }, [positionFilter, selectedFilter, searchTerm, sortBy]);

  const {
    indexedCandidates,
    positionOptions,
    highMatchCount,
    submittedCount,
    inReviewCount,
    advancedCount,
    closedCount,
  } = useMemo(() => {
    const posCounts = new Map<string, number>();
    let highMatch = 0;
    let submitted = 0;
    let inReview = 0;
    let advanced = 0;
    let closed = 0;

    const indexed = candidates.map((can) => {
      const pos = getCandidatePosition(can);
      if (pos) posCounts.set(pos, (posCounts.get(pos) || 0) + 1);

      const score = Number(can.match_score ?? can.matchScore ?? 0) || 0;
      const bucket: DashboardStatusBucket = categorizeApplicationStatus(can.status);
      if (score >= 80) highMatch += 1;
      if (bucket === 'pending') submitted += 1;
      else if (bucket === 'reviewed') inReview += 1;
      else if (bucket === 'accepted') advanced += 1;
      else if (bucket === 'rejected' || bucket === 'withdrawn') closed += 1;

      const skillsText = Array.isArray(can.skills)
        ? can.skills.join(' ')
        : String(can.skills || '');
      const haystack = `${can.candidate_name || can.name || ''} ${can.candidate_email || can.email || ''} ${can.job_title || can.preferredJob || ''} ${can.jobDepartment || can.job?.department || ''} ${skillsText}`.toLowerCase();

      return { can, score, bucket, haystack };
    });

    const opts = Array.from(posCounts.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([title, count]) => ({ title, count }));

    return {
      indexedCandidates: indexed,
      positionOptions: opts,
      highMatchCount: highMatch,
      submittedCount: submitted,
      inReviewCount: inReview,
      advancedCount: advanced,
      closedCount: closed,
    };
  }, [candidates]);

  const filteredCandidates = useMemo(() => {
    const search = searchTerm.toLowerCase().trim();
    const filtered: RecentCandidate[] = [];

    for (const entry of indexedCandidates) {
      if (!matchesPositionFilter(entry.can, positionFilter)) continue;
      if (search && !entry.haystack.includes(search)) continue;
      if (selectedFilter === 'HIGH_MATCH' && entry.score < 80) continue;
      if (selectedFilter === 'PENDING' && entry.bucket !== 'pending') continue;
      if (selectedFilter === 'REVIEWED' && entry.bucket !== 'reviewed') continue;
      if (selectedFilter === 'ACCEPTED' && entry.bucket !== 'accepted') continue;
      if (
        selectedFilter === 'CLOSED' &&
        entry.bucket !== 'rejected' &&
        entry.bucket !== 'withdrawn'
      ) {
        continue;
      }
      filtered.push(entry.can);
    }

    return sortCandidatesByOption(filtered, sortBy);
  }, [indexedCandidates, positionFilter, searchTerm, selectedFilter, sortBy]);

  const hasActiveControls =
    positionFilter !== 'ALL' ||
    selectedFilter !== 'ALL' ||
    Boolean(searchTerm.trim()) ||
    sortBy !== 'date_desc';

  const displayedList =
    hasActiveControls || showAllFiltered
      ? filteredCandidates.slice(0, visibleLimit)
      : filteredCandidates.slice(0, 6);

  const activeCandidateId = drawerCandidate?.id ?? scheduleCandidate?.id ?? null;

  const resetAll = () => {
    setPositionFilter('ALL');
    setSelectedFilter('ALL');
    setSearchTerm('');
    setSortBy('date_desc');
  };

  return (
    <section
      aria-label="Recent Submissions"
      className="bg-white border border-slate-200/85 rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.04)] overflow-hidden relative"
    >
      {/* Toast Notification */}
      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-4 left-4 right-4 sm:left-auto sm:bottom-8 sm:right-8 max-w-md bg-slate-900 text-white px-4 sm:px-5 py-3.5 rounded-xl shadow-lg flex items-center gap-3 text-xs font-semibold z-[80] border border-slate-800"
        >
          <CheckCircle2 size={16} className="text-emerald-400 shrink-0" />
          <span className="break-words">{toastMessage}</span>
        </div>
      )}

      {/* Executive Section Header */}
      <div className="px-4 sm:px-6 py-4 sm:py-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 sm:gap-4">
        <div className="flex items-start gap-3 sm:gap-3.5 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-rose-50 text-[#D10043] border border-rose-100/90 flex items-center justify-center shrink-0 mt-0.5">
            <Users size={18} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h3 className="text-base sm:text-lg font-semibold text-slate-950 tracking-tight leading-snug">
                Recent Submissions
              </h3>
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200/80 text-xs font-semibold tabular-nums">
                {candidates.length} {candidates.length === 1 ? 'applicant' : 'applicants'}
              </span>
            </div>
            <p className="text-[13px] text-slate-500 mt-1 leading-relaxed">
              Select any applicant to inspect their profile or schedule an interview in the side panel.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => navigate('/hr/screeningportal')}
          className="w-full sm:w-auto group inline-flex items-center justify-center gap-1.5 h-10 sm:h-9 px-4 rounded-xl bg-white hover:bg-slate-50 text-slate-700 hover:text-[#D10043] border border-slate-200 hover:border-rose-200 text-[13px] font-semibold shadow-2xs transition-all cursor-pointer shrink-0 sm:self-auto whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D10043]/30"
        >
          <span>Open Screening Portal</span>
          <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
        </button>
      </div>

      {/* 2-Tier Clean Filter & Search Toolbar */}
      <div className="px-4 sm:px-6 py-4 sm:py-[18px] bg-slate-50/50 border-b border-slate-200/70 space-y-3.5 sm:space-y-4">
        {/* Tier 1: Pipeline Segmented Tabs + Reset */}
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2.5 sm:gap-3">
          <div
            role="tablist"
            aria-label="Filter recent submissions by stage"
            className="flex items-center gap-1 p-1 bg-slate-100/90 border border-slate-200/75 rounded-xl overflow-x-auto max-w-full md:inline-flex md:flex-wrap md:overflow-visible"
          >
            {[
              { id: 'ALL', label: 'All Submissions', count: candidates.length },
              { id: 'HIGH_MATCH', label: 'Strong Match (≥80%)', count: highMatchCount },
              { id: 'PENDING', label: 'Submitted', count: submittedCount },
              { id: 'REVIEWED', label: 'In Review', count: inReviewCount },
              { id: 'ACCEPTED', label: 'Passed & Selected', count: advancedCount },
              { id: 'CLOSED', label: 'Closed', count: closedCount },
            ].map((tab) => {
              const isActive = selectedFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setSelectedFilter(tab.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12.5px] whitespace-nowrap transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D10043]/30 ${
                    isActive
                      ? 'bg-white text-slate-950 font-semibold shadow-2xs ring-1 ring-slate-200/80'
                      : 'text-slate-600 font-medium hover:text-slate-900 hover:bg-white/50'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`text-[11px] font-semibold px-1.5 py-0.5 rounded-md tabular-nums leading-none ${
                      isActive
                        ? 'bg-[#D10043]/10 text-[#D10043]'
                        : 'bg-slate-200/70 text-slate-600'
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          {hasActiveControls && (
            <button
              type="button"
              onClick={resetAll}
              className="inline-flex items-center gap-1.5 h-[34px] px-3 rounded-lg bg-white hover:bg-rose-50 text-slate-600 hover:text-[#D10043] border border-slate-200 hover:border-rose-200 text-xs font-semibold shadow-2xs transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D10043]/30"
              title="Reset filters and sorting"
            >
              <RotateCcw size={12} />
              <span>Reset filters</span>
            </button>
          )}
        </div>

        {/* Tier 2: Search + Clean Labeled Position & Sort Selects */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-[minmax(0,1.5fr)_minmax(230px,0.9fr)_minmax(200px,0.75fr)] gap-3.5 lg:gap-4">
          <div className="md:col-span-2 lg:col-span-1">
            <label
              htmlFor="dashboard-recent-search"
              className="block text-xs font-semibold text-slate-600 mb-1.5"
            >
              Search applicants
            </label>
            <div className="relative">
              <Search
                size={15}
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
              />
              <input
                id="dashboard-recent-search"
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search by name, email, role, department, or skill"
                className="w-full h-10 pl-10 pr-9 bg-white border border-slate-200/90 rounded-xl text-[13.5px] text-slate-800 placeholder:text-slate-400 shadow-2xs hover:border-slate-300 focus:outline-none focus:border-[#D10043] focus:ring-3 focus:ring-[#D10043]/10 transition-all"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  aria-label="Clear applicant search"
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X size={14} />
                </button>
              )}
            </div>
          </div>

          <div>
            <label
              htmlFor="dashboard-position-filter"
              className="block text-xs font-semibold text-slate-600 mb-1.5"
            >
              Position
            </label>
            <div className="relative">
              <Filter
                size={14}
                className={`absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none ${
                  positionFilter !== 'ALL' ? 'text-[#D10043]' : 'text-slate-400'
                }`}
              />
              <select
                id="dashboard-position-filter"
                data-testid="dashboard-position-filter"
                aria-label="Filter by position"
                value={positionFilter}
                onChange={(e) => setPositionFilter(e.target.value)}
                className={`w-full h-10 pl-9 pr-9 border rounded-xl text-[13.5px] font-medium shadow-2xs focus:outline-none focus:border-[#D10043] focus:ring-3 focus:ring-[#D10043]/10 cursor-pointer appearance-none transition-all ${
                  positionFilter !== 'ALL'
                    ? 'bg-rose-50/40 border-rose-200 text-[#D10043]'
                    : 'bg-white border-slate-200/90 text-slate-700 hover:border-slate-300'
                }`}
              >
                <option value="ALL">All Positions ({candidates.length})</option>
                {positionOptions.map((opt) => (
                  <option key={opt.title} value={opt.title}>
                    {opt.title} ({opt.count})
                  </option>
                ))}
              </select>
              <ChevronDown
                size={15}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="dashboard-sort-select"
              className="block text-xs font-semibold text-slate-600 mb-1.5"
            >
              Sort by
            </label>
            <div className="relative">
              <ArrowUpDown
                size={14}
                className={`absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none ${
                  sortBy !== 'date_desc' ? 'text-violet-600' : 'text-slate-400'
                }`}
              />
              <select
                id="dashboard-sort-select"
                data-testid="dashboard-sort-select"
                aria-label="Sort submissions"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
                className={`w-full h-10 pl-9 pr-9 border rounded-xl text-[13.5px] font-medium shadow-2xs focus:outline-none focus:border-[#D10043] focus:ring-3 focus:ring-[#D10043]/10 cursor-pointer appearance-none transition-all ${
                  sortBy !== 'date_desc'
                    ? 'bg-violet-50/40 border-violet-200 text-violet-800'
                    : 'bg-white border-slate-200/90 text-slate-700 hover:border-slate-300'
                }`}
              >
                <option value="date_desc">Newest First</option>
                <option value="date_asc">Oldest First</option>
                <option value="match_desc">Match Score: High to Low</option>
                <option value="match_asc">Match Score: Low to High</option>
              </select>
              <ChevronDown
                size={15}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Candidate Table */}
      {displayedList.length === 0 ? (
        <div className="py-16 px-6 text-center flex flex-col items-center justify-center bg-white">
          <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mb-3.5">
            <Users size={22} />
          </div>
          <h4 className="text-base font-semibold text-slate-900">No applicants found</h4>
          <p className="text-sm text-slate-500 mt-1 max-w-sm leading-relaxed">
            {searchTerm
              ? `No submissions match "${searchTerm}".`
              : 'No candidates match the selected stage or position filter.'}
          </p>
          {hasActiveControls && (
            <button
              type="button"
              onClick={resetAll}
              className="mt-4 inline-flex items-center gap-1.5 h-9 px-4 rounded-xl bg-[#D10043] hover:bg-[#b5003a] text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer"
            >
              <RotateCcw size={13} />
              <span>Reset All Filters</span>
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Mobile & Tablet Native Card List (< 1280px — zero horizontal scroll) */}
          <div className="xl:hidden divide-y divide-slate-100/90">
            {displayedList.map((can) => (
              <SubmissionCard
                key={can.id}
                candidate={can}
                isActive={activeCandidateId !== null && String(activeCandidateId) === String(can.id)}
                onQuickView={(candidate) => {
                  setScheduleCandidate(null);
                  setDrawerCandidate(candidate);
                }}
                onSchedule={(candidate) => {
                  setDrawerCandidate(null);
                  setScheduleCandidate(candidate);
                }}
                onScreen={(candidate) =>
                  navigate(`/hr/screeningportal?candidateId=${candidate.id}`)
                }
              />
            ))}
          </div>

          {/* Desktop Executive Table (>= 1280px — preserved verbatim) */}
          <div className="hidden xl:block overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[1060px] table-fixed">
              <colgroup>
                <col />
                <col />
                <col className="w-[144px]" />
                <col className="w-[176px]" />
                <col className="w-[264px]" />
              </colgroup>
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-200/80 text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-500">
                  <th scope="col" className="py-3.5 pl-5 sm:pl-6 pr-4">
                    Applicant
                  </th>
                  <th scope="col" className="py-3.5 px-4">
                    Position &amp; Skills
                  </th>
                  <th scope="col" className="py-3.5 px-4">
                    Match Score
                  </th>
                  <th scope="col" className="py-3.5 px-4">
                    Stage
                  </th>
                  <th scope="col" className="py-3.5 pl-4 pr-5 sm:pr-6 text-right">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100/90">
                {displayedList.map((can) => (
                  <SubmissionRow
                    key={can.id}
                    candidate={can}
                    isActive={activeCandidateId !== null && String(activeCandidateId) === String(can.id)}
                    onQuickView={(candidate) => {
                      setScheduleCandidate(null);
                      setDrawerCandidate(candidate);
                    }}
                    onSchedule={(candidate) => {
                      setDrawerCandidate(null);
                      setScheduleCandidate(candidate);
                    }}
                    onScreen={(candidate) =>
                      navigate(`/hr/screeningportal?candidateId=${candidate.id}`)
                    }
                  />
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* Footer Pagination Bar */}
      {filteredCandidates.length > 0 && (
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-t border-slate-100 bg-slate-50/50 flex flex-wrap items-center justify-between gap-3 text-[13px] text-slate-500 font-medium">
          <span>
            Showing{' '}
            <strong className="font-semibold text-slate-900 tabular-nums">
              {displayedList.length}
            </strong>{' '}
            of{' '}
            <strong className="font-semibold text-slate-900 tabular-nums">
              {filteredCandidates.length}
            </strong>{' '}
            {filteredCandidates.length === 1 ? 'applicant' : 'applicants'}
          </span>

          {filteredCandidates.length > 6 && (
            <div className="flex flex-wrap items-center gap-2.5">
              {displayedList.length < filteredCandidates.length && (
                <button
                  type="button"
                  onClick={() => {
                    if (!hasActiveControls && !showAllFiltered) {
                      setShowAllFiltered(true);
                      setVisibleLimit(20);
                    } else {
                      setVisibleLimit((prev) => prev + 20);
                    }
                  }}
                  className="h-9 px-3.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 hover:text-[#D10043] shadow-2xs transition-colors cursor-pointer"
                >
                  {!hasActiveControls && !showAllFiltered
                    ? `Show more (${Math.min(20, filteredCandidates.length)} of ${filteredCandidates.length})`
                    : `Load more (+${Math.min(20, filteredCandidates.length - displayedList.length)})`}
                </button>
              )}
              {(showAllFiltered || displayedList.length > 6) && !hasActiveControls && (
                <button
                  type="button"
                  onClick={() => {
                    setShowAllFiltered(false);
                    setVisibleLimit(20);
                  }}
                  className="text-xs font-semibold text-slate-500 hover:text-slate-900 cursor-pointer px-2.5 py-1.5 rounded-lg hover:bg-slate-100 transition-colors"
                >
                  Show compact (6)
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Right-Side Application Details Drawer */}
      <ViewCandidateDetailsModal
        candidate={drawerCandidate}
        isOpen={Boolean(drawerCandidate)}
        onClose={() => setDrawerCandidate(null)}
        onScheduleInterview={(candidate: RecentCandidate) => {
          setDrawerCandidate(null);
          setScheduleCandidate(candidate);
        }}
      />

      {/* Right-Side Schedule Interview Drawer */}
      <NewScheduleModal
        initialCandidate={scheduleCandidate}
        isOpen={Boolean(scheduleCandidate)}
        onClose={() => setScheduleCandidate(null)}
        onScheduled={(data) => {
          showToast(`Interview scheduled for ${data.candidateName}! Candidate notified.`);
        }}
      />
    </section>
  );
};

export default RecentSubmissions;
