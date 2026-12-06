import React, { useMemo, useRef, useState } from 'react';
import {
  Archive,
  Ban,
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Eye,
  FileText,
  Globe,
  MapPin,
  RotateCcw,
} from 'lucide-react';
import { getAssetUrl } from '../../../services/api';
import { openProtectedFileInNewTab } from '../../../utils/authenticatedFile';
import { CandidateItem } from './CandidateCard';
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

const TABLE_INITIAL_SKILLS = 3;

function getInitials(name?: string): string {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'CA';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

interface TableStatusDropdownProps {
  status?: string;
  candidateId: string | number;
  onUpdateStatus: (id: string | number, status: string) => Promise<any> | void;
}

const TableStatusDropdown: React.FC<TableStatusDropdownProps> = ({
  status,
  candidateId,
  onUpdateStatus,
}) => {
  const [isOpen, setIsOpen] = useState<boolean>(false);
  const [isUpdating, setIsUpdating] = useState<boolean>(false);
  const buttonRef = useRef<HTMLButtonElement>(null);

  const normStatus = normalizeAppStatus(status);
  const isWithdrawn = isWithdrawnStatus(status);
  const isPassed = isPassedStatus(status);
  const currentRank = getStageIndexForNormalizedStatus(normStatus);

  const getStatusInfo = (st?: string) => {
    const rawUpper = String(st || '').trim().toUpperCase();
    if (rawUpper === 'ARCHIVED') {
      return { color: 'text-slate-600 bg-slate-100 border-slate-200', dot: 'bg-slate-400', label: 'Archived' };
    }
    const n = normalizeAppStatus(st);
    switch (n) {
      case 'Submitted':
        return { color: 'text-amber-700 bg-amber-50 border-amber-200', dot: 'bg-amber-500', label: 'Submitted' };
      case 'Under Review':
        return { color: 'text-blue-700 bg-blue-50 border-blue-200', dot: 'bg-blue-500', label: 'Under Review' };
      case 'Shortlisted':
        return { color: 'text-purple-700 bg-purple-50 border-purple-200', dot: 'bg-purple-500', label: 'Shortlisted' };
      case 'Interview Scheduled':
        return { color: 'text-indigo-700 bg-indigo-50 border-indigo-200', dot: 'bg-indigo-500', label: 'Interview Scheduled' };
      case 'Interviewed':
        return { color: 'text-teal-700 bg-teal-50 border-teal-200', dot: 'bg-teal-500', label: 'Interviewed' };
      case 'On Hold':
        return { color: 'text-amber-800 bg-amber-50 border-amber-300', dot: 'bg-amber-500', label: 'On Hold' };
      case 'Withdrawn by applicant':
      case 'Withdrawn – hired elsewhere in company':
        return { color: 'text-slate-600 bg-slate-100 border-slate-300', dot: 'bg-slate-400', label: 'Withdrawn' };
      case 'Not Selected':
        return { color: 'text-rose-700 bg-rose-50 border-rose-200', dot: 'bg-rose-500', label: 'Not Selected' };
      case 'Passed initial interview':
        return { color: 'text-emerald-700 bg-emerald-50 border-emerald-200', dot: 'bg-emerald-500', label: 'Passed Initial' };
      default:
        return { color: 'text-amber-700 bg-amber-50 border-amber-200', dot: 'bg-amber-500', label: n || 'Submitted' };
    }
  };

  if (isWithdrawn) {
    return (
      <span
        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs font-semibold bg-slate-100 text-slate-600 border-slate-300 whitespace-nowrap"
        title={normStatus}
      >
        <Ban size={11} />
        <span>Withdrawn</span>
      </span>
    );
  }

  const currentInfo = getStatusInfo(status);

  const items: PortalDropdownItem[] = [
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
      trailingIcon: isCurrent ? <Check size={12} className="text-[#D10043]" /> : undefined,
      className: 'text-xs font-medium',
      onSelect: async () => {
        setIsUpdating(true);
        try {
          await onUpdateStatus(candidateId, s);
        } finally {
          setTimeout(() => setIsUpdating(false), 300);
        }
      },
    };
  });

  return (
    <div className="relative inline-block">
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={isOpen}
        onClick={(e) => {
          e.stopPropagation();
          if (!isPassed) setIsOpen((prev) => !prev);
        }}
        disabled={isUpdating || isPassed}
        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs font-semibold whitespace-nowrap transition-all ${currentInfo.color} ${
          isPassed ? 'cursor-default opacity-90' : 'cursor-pointer hover:brightness-95'
        } ${isUpdating ? 'opacity-50 animate-pulse' : ''}`}
      >
        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${currentInfo.dot}`} />
        <span>{currentInfo.label}</span>
        {!isPassed && (
          <ChevronDown
            size={12}
            className={`shrink-0 transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`}
          />
        )}
      </button>

      <PortalDropdown
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        anchorRef={buttonRef}
        align="left"
        minWidth={205}
        items={items}
        ariaLabel="Update candidate status"
      />
    </div>
  );
};

interface CandidateTableRowProps {
  candidate: CandidateItem;
  isSelected: boolean;
  copiedId: string | null;
  onCopy: (text?: string, id?: string) => void;
  onToggleSelect: (id: string | number) => void;
  onOpenDetails: (candidate: CandidateItem) => void;
  onOpenInterview: (candidate: CandidateItem) => void;
  onUpdateStatus: (id: string | number, status: string) => Promise<any> | void;
  onArchiveApplication: (id: string | number) => void;
  onRestoreApplication?: (id: string | number) => void;
  onSkillClick?: (skill: string) => void;
}

const CandidateTableRow: React.FC<CandidateTableRowProps> = ({
  candidate: c,
  isSelected,
  copiedId,
  onCopy,
  onToggleSelect,
  onOpenDetails,
  onOpenInterview,
  onUpdateStatus,
  onArchiveApplication,
  onRestoreApplication,
  onSkillClick,
}) => {
  const [skillsExpanded, setSkillsExpanded] = useState(false);
  const [imgError, setImgError] = useState(false);

  const isWithdrawn = isWithdrawnStatus(c.status);
  const isPassed = isPassedStatus(c.status);
  const isArchived = (c.status || '').toLowerCase() === 'archived';
  const match = Math.max(0, Math.min(100, Math.round(c.matchScore || 0)));

  const formatDate = (dateStr?: string) => {
    if (!dateStr) return 'N/A';
    const date = new Date(dateStr);
    if (Number.isNaN(date.getTime())) return 'N/A';
    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  };

  const skillsList = useMemo(() => {
    const raw = Array.isArray(c.skills) ? c.skills : [];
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
  }, [c.skills]);

  const hasExtraSkills = skillsList.length > TABLE_INITIAL_SKILLS;
  const visibleSkills = skillsExpanded ? skillsList : skillsList.slice(0, TABLE_INITIAL_SKILLS);
  const hiddenSkillsCount = Math.max(0, skillsList.length - TABLE_INITIAL_SKILLS);

  const matchText =
    match >= 80 ? 'text-emerald-700' : match >= 60 ? 'text-amber-700' : 'text-rose-700';
  const matchBar =
    match >= 80 ? 'bg-emerald-500' : match >= 60 ? 'bg-amber-400' : 'bg-rose-400';

  const eduSt =
    c.education_status || c.education_reason
      ? resolveCriterionStatus({
          explicitStatus: c.education_status,
          reason: c.education_reason,
          score: c.educationScore ?? c.education_score,
        })
      : null;

  const src = c.source || 'Online';
  const isImp = !src.toLowerCase().includes('online');
  const origin = c.import_origin;

  return (
    <tr
      className={`transition-colors align-top ${
        isWithdrawn
          ? 'bg-slate-50/70 opacity-85'
          : isSelected
            ? 'bg-rose-50/35 hover:bg-rose-50/45'
            : 'hover:bg-slate-50/80'
      }`}
    >
      {/* Checkbox */}
      <td className="py-4 px-4 w-11 text-center">
        <input
          type="checkbox"
          checked={isSelected}
          disabled={isWithdrawn}
          onChange={() => {
            if (!isWithdrawn) onToggleSelect(c.id);
          }}
          title={isWithdrawn ? 'Withdrawn applications cannot be selected' : 'Select candidate'}
          className={`w-4 h-4 mt-1 rounded border-slate-300 text-[#D10043] focus:ring-[#D10043] ${
            isWithdrawn ? 'opacity-35 cursor-not-allowed' : 'cursor-pointer'
          }`}
        />
      </td>

      {/* Candidate Identity */}
      <td className="py-4 px-4 min-w-[235px]">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-xl overflow-hidden border border-slate-200/90 shrink-0 bg-gradient-to-br from-rose-50 to-slate-100 flex items-center justify-center">
            {c.profileImage && !imgError ? (
              <img
                src={getAssetUrl(c.profileImage)}
                alt={c.name || 'Candidate'}
                className="w-full h-full object-cover"
                onError={() => setImgError(true)}
              />
            ) : (
              <span className="text-xs font-semibold text-[#D10043]">{getInitials(c.name)}</span>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => onOpenDetails(c)}
                className="text-sm font-semibold text-slate-900 hover:text-[#D10043] transition-colors text-left cursor-pointer leading-snug break-words"
              >
                {c.name}
              </button>
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded-full border whitespace-nowrap ${
                  isImp
                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                    : 'bg-slate-100 text-slate-700 border-slate-200'
                }`}
                title={isImp ? `Imported: ${origin || 'Walk-in'}` : 'Online application'}
              >
                {isImp ? <FileText size={10} /> : <Globe size={10} />}
                <span>{isImp ? 'Imported' : 'Online'}</span>
              </span>
            </div>

            <div className="flex items-center gap-1.5 text-xs text-slate-500 mt-0.5">
              <span className="break-all">{c.email || 'N/A'}</span>
              {c.email && c.email !== 'N/A' && (
                <button
                  type="button"
                  onClick={() => onCopy(c.email, `email-${c.id}`)}
                  title="Copy Email"
                  className="text-slate-400 hover:text-slate-700 transition-colors cursor-pointer shrink-0"
                >
                  {copiedId === `email-${c.id}` ? (
                    <Check size={11} className="text-emerald-600" />
                  ) : (
                    <Copy size={11} />
                  )}
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-400 mt-1">
              <span className="whitespace-nowrap">Applied {formatDate(c.date)}</span>
              {c.location && c.location !== 'N/A' && (
                <span className="inline-flex items-center gap-1">
                  <MapPin size={10} />
                  <span>{c.location}</span>
                </span>
              )}
            </div>

            {(c.below_minimum_proceeded || c.eligibility_flag) && (
              <span
                className="inline-flex items-center mt-1.5 px-2 py-0.5 text-[11px] font-semibold rounded-full bg-amber-50 text-amber-800 border border-amber-200"
                title={c.eligibility_flag || 'Below minimum – applicant chose to proceed'}
              >
                {c.eligibility_flag || 'Below minimum — proceeded'}
              </span>
            )}
          </div>
        </div>
      </td>

      {/* Applied Role & Expandable Skills */}
      <td className="py-4 px-4 min-w-[270px]">
        <div className="space-y-2">
          <p className="text-sm font-semibold text-slate-900 leading-snug">
            {c.preferredJob || 'General Position'}
          </p>

          {skillsList.length > 0 && (
            <div
              className={
                skillsExpanded
                  ? 'p-2.5 rounded-xl bg-slate-50 border border-slate-200/80 max-h-36 overflow-y-auto'
                  : ''
              }
            >
              <div className="flex flex-wrap items-center gap-1.5">
                {visibleSkills.map((skill) => (
                  <button
                    key={skill}
                    type="button"
                    onClick={() => onSkillClick && onSkillClick(skill)}
                    title={`Filter by ${skill}`}
                    className="px-2 py-0.5 bg-white border border-slate-200/90 hover:border-rose-200 hover:bg-rose-50 hover:text-[#D10043] text-slate-700 text-[11px] font-medium rounded-md transition-colors cursor-pointer leading-snug"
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
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                      skillsExpanded
                        ? 'bg-slate-800 text-white border-slate-800 hover:bg-slate-900'
                        : 'bg-rose-50 hover:bg-rose-100 text-[#D10043] border-rose-200/80'
                    }`}
                  >
                    <span>{skillsExpanded ? 'Show less' : `+${hiddenSkillsCount} more`}</span>
                    {skillsExpanded ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </td>

      {/* AI Match */}
      <td className="py-4 px-4 w-[145px]">
        <div className="space-y-1.5">
          <div className="flex items-baseline justify-between gap-2">
            <span className={`text-sm font-bold tabular-nums ${matchText}`}>{match}%</span>
            <span className="text-[11px] text-slate-400 tabular-nums">
              S {Math.round(c.skillsScore || 0)} · E {Math.round(c.experienceScore || 0)}
            </span>
          </div>
          <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
            <div className={`h-full rounded-full ${matchBar}`} style={{ width: `${match}%` }} />
          </div>
          {(eduSt === 'Needs manual review' || eduSt === 'Exceeds requirement') && (
            <span
              className={`inline-flex px-2 py-0.5 rounded-full border text-[10px] font-semibold whitespace-nowrap ${getCriterionStatusBadgeStyle(eduSt).badgeClass}`}
              title={c.education_reason || eduSt}
            >
              {eduSt === 'Needs manual review' ? 'Edu Review' : 'Edu Exceeds'}
            </span>
          )}
        </div>
      </td>

      {/* Status */}
      <td className="py-4 px-4 w-[170px]">
        <TableStatusDropdown
          status={c.status}
          candidateId={c.id}
          onUpdateStatus={onUpdateStatus}
        />
      </td>

      {/* Actions */}
      <td className="py-4 px-4 text-right w-[180px]">
        <div className="inline-flex items-center justify-end gap-1.5">
          {c.resumeUrl && (
            <button
              type="button"
              onClick={() => {
                openProtectedFileInNewTab(
                  c.resumeUrl!,
                  `${(c.name || 'Candidate').replace(/\s+/g, '_')}_Resume.pdf`
                ).catch((err) => {
                  console.error('Failed to open resume:', err);
                });
              }}
              title="View Resume"
              className="h-8 w-8 inline-flex items-center justify-center bg-white hover:bg-slate-50 border border-slate-200 text-slate-600 hover:text-[#D10043] rounded-lg transition-colors cursor-pointer"
            >
              <FileText size={14} />
            </button>
          )}

          <button
            type="button"
            onClick={() => onOpenDetails(c)}
            title="View Details"
            className="h-8 inline-flex items-center gap-1 px-2.5 bg-white hover:bg-slate-50 border border-slate-200 hover:border-rose-200 text-slate-700 hover:text-[#D10043] rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
          >
            <Eye size={13} />
            <span>Details</span>
          </button>

          {!isWithdrawn && !isPassed && (
            <button
              type="button"
              onClick={() => onOpenInterview(c)}
              title="Schedule Interview"
              className="h-8 w-8 inline-flex items-center justify-center bg-[#D10043] hover:bg-[#b5003a] text-white rounded-lg transition-colors cursor-pointer"
            >
              <Calendar size={14} />
            </button>
          )}

          {!isWithdrawn &&
            (isArchived ? (
              <button
                type="button"
                onClick={() => onRestoreApplication && onRestoreApplication(c.id)}
                title="Restore Application"
                className="h-8 w-8 inline-flex items-center justify-center bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-700 rounded-lg transition-colors cursor-pointer"
              >
                <RotateCcw size={14} />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onArchiveApplication(c.id)}
                title="Archive Application"
                className="h-8 w-8 inline-flex items-center justify-center bg-white hover:bg-amber-50 border border-slate-200 hover:border-amber-200 text-slate-500 hover:text-amber-700 rounded-lg transition-colors cursor-pointer"
              >
                <Archive size={14} />
              </button>
            ))}
        </div>
      </td>
    </tr>
  );
};

interface CandidateTableViewProps {
  candidates: CandidateItem[];
  selectedIds: (string | number)[];
  onToggleSelect: (id: string | number) => void;
  onSelectAll: () => void;
  onOpenDetails: (candidate: CandidateItem) => void;
  onOpenInterview: (candidate: CandidateItem) => void;
  onUpdateStatus: (id: string | number, status: string) => Promise<any> | void;
  onArchiveApplication: (id: string | number) => void;
  onRestoreApplication?: (id: string | number) => void;
  onDeleteApplication: (id: string | number) => void;
  onSkillClick?: (skill: string) => void;
}

const CandidateTableView: React.FC<CandidateTableViewProps> = ({
  candidates,
  selectedIds,
  onToggleSelect,
  onSelectAll,
  onOpenDetails,
  onOpenInterview,
  onUpdateStatus,
  onArchiveApplication,
  onRestoreApplication,
  onSkillClick,
}) => {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleCopy = (text?: string, id?: string) => {
    if (!text || text === 'N/A' || !id) return;
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const selectableCandidates = candidates.filter((c) => !isWithdrawnStatus(c.status));
  const allSelected =
    selectableCandidates.length > 0 &&
    selectableCandidates.every((c) => selectedIds.includes(c.id));

  return (
    <div className="bg-white rounded-2xl border border-slate-200/85 shadow-[0_1px_3px_rgba(15,23,42,0.04)] overflow-hidden">
      <div className="sm:hidden px-4 py-2 bg-slate-50 border-b border-slate-100 flex items-center justify-between text-xs text-slate-500 font-medium">
        <span>Scroll horizontally for actions</span>
        <span className="text-[#D10043] font-semibold">Swipe &rarr;</span>
      </div>

      <div className="overflow-x-auto scrollbar-thin">
        <table className="w-full text-left border-collapse min-w-[920px]">
          <thead>
            <tr className="bg-slate-50/90 border-b border-slate-200/80 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <th className="py-3.5 px-4 w-11 text-center">
                <input
                  type="checkbox"
                  checked={allSelected}
                  onChange={onSelectAll}
                  className="w-4 h-4 rounded border-slate-300 text-[#D10043] focus:ring-[#D10043] cursor-pointer"
                  title="Select all"
                  aria-label="Select all visible candidates"
                />
              </th>
              <th className="py-3.5 px-4">Candidate</th>
              <th className="py-3.5 px-4">Applied Role &amp; Skills</th>
              <th className="py-3.5 px-4">AI Match</th>
              <th className="py-3.5 px-4">Status</th>
              <th className="py-3.5 px-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {candidates.map((c) => (
              <CandidateTableRow
                key={c.id}
                candidate={c}
                isSelected={!isWithdrawnStatus(c.status) && selectedIds.includes(c.id)}
                copiedId={copiedId}
                onCopy={handleCopy}
                onToggleSelect={onToggleSelect}
                onOpenDetails={onOpenDetails}
                onOpenInterview={onOpenInterview}
                onUpdateStatus={onUpdateStatus}
                onArchiveApplication={onArchiveApplication}
                onRestoreApplication={onRestoreApplication}
                onSkillClick={onSkillClick}
              />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default CandidateTableView;
