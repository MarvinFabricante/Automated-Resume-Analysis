import React, { useState, useRef } from 'react';
import {
  Calendar, MapPin, ChevronDown,
  Check, Archive, RotateCcw, FileText, Copy, Eye, Ban
} from 'lucide-react';
import { getAssetUrl } from '../../../services/api';
import { CandidateItem } from './CandidateCard';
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

interface TableStatusDropdownProps {
  status?: string;
  candidateId: string | number;
  onUpdateStatus: (id: string | number, status: string) => Promise<any> | void;
}

const TableStatusDropdown: React.FC<TableStatusDropdownProps> = ({ status, candidateId, onUpdateStatus }) => {
  const [isOpen, setIsOpen] = useState<boolean>(false);
  const [isUpdating, setIsUpdating] = useState<boolean>(false);
  const buttonRef = useRef<HTMLButtonElement>(null);

  const normStatus = normalizeAppStatus(status);
  const isWithdrawn = isWithdrawnStatus(status);
  const isPassed = isPassedStatus(status);
  const currentRank = getStageIndexForNormalizedStatus(normStatus);

  const getStatusInfo = (st?: string) => {
    const n = normalizeAppStatus(st);
    switch (n) {
      case 'Submitted':
        return { color: 'text-sky-700 bg-sky-50 border-sky-200', label: 'Submitted' };
      case 'Under Review':
        return { color: 'text-amber-700 bg-amber-50 border-amber-200', label: 'Under Review' };
      case 'Shortlisted':
        return { color: 'text-purple-700 bg-purple-50 border-purple-200', label: 'Shortlisted' };
      case 'Interview Scheduled':
        return { color: 'text-blue-700 bg-blue-50 border-blue-200', label: 'Interview Scheduled' };
      case 'Interviewed':
        return { color: 'text-teal-700 bg-teal-50 border-teal-200', label: 'Interviewed' };
      case 'On Hold':
        return { color: 'text-amber-800 bg-amber-50 border-amber-300', label: 'On Hold' };
      case 'Withdrawn by applicant':
      case 'Withdrawn – hired elsewhere in company':
        return { color: 'text-slate-600 bg-slate-100 border-slate-300', label: 'Withdrawn' };
      case 'Not Selected':
        return { color: 'text-rose-700 bg-rose-50 border-rose-200', label: 'Not Selected' };
      case 'Passed initial interview':
        return { color: 'text-emerald-700 bg-emerald-50 border-emerald-200', label: 'Passed initial interview' };
      default:
        return { color: 'text-sky-700 bg-sky-50 border-sky-200', label: n || 'Submitted' };
    }
  };

  if (isWithdrawn) {
    return (
      <span
        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-semibold uppercase tracking-wider bg-slate-100 text-slate-600 border-slate-300"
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
      label: s,
      active: isCurrent,
      disabled: isCurrent || isBackwardMove,
      trailingIcon: isCurrent ? <Check size={11} className="text-[#D10043]" /> : undefined,
      className: 'text-xs uppercase tracking-wider',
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
        className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-semibold uppercase tracking-wider transition-all ${currentInfo.color} ${
          isPassed ? 'cursor-default opacity-90' : 'cursor-pointer hover:shadow-xs'
        } ${isUpdating ? 'opacity-50 animate-pulse' : ''}`}
      >
        <span className="truncate max-w-[120px]">{currentInfo.label}</span>
        {!isPassed && (
          <ChevronDown size={11} className={`transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`} />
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
  onDeleteApplication,
  onSkillClick
}) => {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleCopy = (text?: string, id?: string) => {
    if (!text || text === 'N/A' || !id) return;
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const formatDate = (dateStr?: string) => {
    if (!dateStr) return 'N/A';
    const date = new Date(dateStr);
    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  };

  const selectableCandidates = candidates.filter((c) => !isWithdrawnStatus(c.status));
  const allSelected =
    selectableCandidates.length > 0 &&
    selectableCandidates.every((c) => selectedIds.includes(c.id));

  return (
    <div className="bg-white rounded-xl sm:rounded-xl border border-slate-200/80 shadow-sm overflow-hidden">
      {/* Mobile Horizontal Scroll Indicator */}
      <div className="sm:hidden px-3.5 py-2 bg-slate-50/90 border-b border-slate-100 flex items-center justify-between text-xs text-slate-500 font-semibold">
        <span>Table view (scroll right for actions)</span>
        <span className="text-[#D10043] font-semibold">Swipe &rarr;</span>
      </div>
      <div className="overflow-x-auto scrollbar-thin">
        <table className="w-full text-left border-collapse min-w-[760px]">
          <thead>
            <tr className="bg-slate-50/80 border-b border-slate-200/80 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <th className="py-3.5 px-3.5 w-10 text-center">
                <input
                  type="checkbox"
                  checked={allSelected}
                  onChange={onSelectAll}
                  className="w-4 h-4 rounded border-slate-300 text-[#D10043] focus:ring-[#D10043] cursor-pointer"
                  title="Select all"
                />
              </th>
              <th className="py-3.5 px-3">Candidate</th>
              <th className="py-3.5 px-3">Applied Role</th>
              <th className="py-3.5 px-3 text-center">AI Match</th>
              <th className="py-3.5 px-3">Skills</th>
              <th className="py-3.5 px-3">Applied Date</th>
              <th className="py-3.5 px-3">Status</th>
              <th className="py-3.5 px-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {candidates.map((c) => {
              const isWithdrawn = isWithdrawnStatus(c.status);
              const isPassed = isPassedStatus(c.status);
              const isSelected = !isWithdrawn && selectedIds.includes(c.id);
              const isArchived = (c.status || '').toLowerCase() === 'archived';
              const match = Math.round(c.matchScore || 0);

              const avatarUrl = c.profileImage
                ? getAssetUrl(c.profileImage)
                : `https://ui-avatars.com/api/?name=${encodeURIComponent(c.name || 'Candidate')}&background=fdf2f8&color=d81159&bold=true`;

              const matchColor = match >= 80
                ? 'text-emerald-700 bg-emerald-50 border-emerald-200 ring-1 ring-emerald-500/20'
                : match >= 60
                  ? 'text-amber-700 bg-amber-50 border-amber-200 ring-1 ring-amber-500/20'
                  : 'text-rose-700 bg-rose-50 border-rose-200 ring-1 ring-rose-500/20';

              return (
                <tr
                  key={c.id}
                  className={`transition-colors ${
                    isWithdrawn
                      ? 'bg-slate-50/70 opacity-85'
                      : isSelected
                        ? 'bg-rose-50/35 hover:bg-rose-50/45'
                        : 'hover:bg-rose-50/25'
                  }`}
                >
                  <td className="py-3 px-3.5 text-center">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      disabled={isWithdrawn}
                      onChange={() => {
                        if (!isWithdrawn) onToggleSelect(c.id);
                      }}
                      title={isWithdrawn ? 'Withdrawn applications cannot be selected' : 'Select candidate'}
                      className={`w-4 h-4 rounded border-slate-300 text-[#D10043] focus:ring-[#D10043] ${
                        isWithdrawn ? 'opacity-35 cursor-not-allowed' : 'cursor-pointer'
                      }`}
                    />
                  </td>

                  <td className="py-3 px-3">
                    <div className="flex items-center gap-2.5">
                      <div className="w-9 h-9 rounded-xl overflow-hidden border border-slate-100 shrink-0 bg-rose-50">
                        <img
                          src={avatarUrl}
                          alt={c.name}
                          className="w-full h-full object-cover"
                          onError={(e: React.SyntheticEvent<HTMLImageElement>) => {
                            e.currentTarget.onerror = null;
                            e.currentTarget.src = `https://ui-avatars.com/api/?name=${encodeURIComponent(c.name || 'Candidate')}&background=fdf2f8&color=d81159&bold=true`;
                          }}
                        />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <button
                            type="button"
                            onClick={() => onOpenDetails(c)}
                            className="font-semibold text-xs sm:text-sm text-slate-900 hover:text-[#D10043] transition-colors truncate text-left cursor-pointer"
                          >
                            {c.name}
                          </button>
                          {(c.below_minimum_proceeded || c.eligibility_flag) && (
                            <span
                              className="inline-flex items-center px-2 py-0.5 text-xs font-semibold rounded-full bg-amber-50 text-amber-800 border border-amber-200"
                              title={c.eligibility_flag || 'Below minimum – applicant chose to proceed'}
                            >
                              {c.eligibility_flag || 'Below minimum – applicant chose to proceed'}
                            </span>
                          )}
                          {(() => {
                            const src = c.source || 'Online';
                            const isImp = !src.toLowerCase().includes('online');
                            const origin = c.import_origin;
                            return (
                              <span
                                className={`inline-flex items-center gap-0.5 px-1.5 py-0.2 text-xs font-semibold rounded-full border ${isImp
                                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                                    : 'bg-slate-100 text-slate-700 border-slate-200'
                                  }`}
                                title={isImp ? `Imported: ${origin || 'Walk-in'}` : 'Online application'}
                              >
                                {isImp ? 'Imported' : 'Online'}
                              </span>
                            );
                          })()}
                        </div>
                        <div className="flex items-center gap-1.5 text-xs text-slate-400 font-medium">
                          <span className="truncate max-w-[130px]">{c.email || 'N/A'}</span>
                          {c.email && c.email !== 'N/A' && (
                            <button
                              type="button"
                              onClick={() => handleCopy(c.email, `email-${c.id}`)}
                              title="Copy Email"
                              className="hover:text-slate-700 transition-colors cursor-pointer"
                            >
                              {copiedId === `email-${c.id}` ? <Check size={11} className="text-emerald-500" /> : <Copy size={11} />}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </td>

                  <td className="py-3 px-3">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-800 truncate">{c.preferredJob}</p>
                      <p className="text-xs text-slate-400 font-medium flex items-center gap-1 mt-0.5">
                        <MapPin size={10} />
                        <span className="truncate">{c.location || "N/A"}</span>
                      </p>
                    </div>
                  </td>

                  <td className="py-3 px-3 text-center">
                    <div className="flex flex-col items-center gap-1">
                      <span className={`inline-flex px-2 py-0.5 rounded-lg border text-xs font-semibold ${matchColor}`}>
                        {match}%
                      </span>
                      {(() => {
                        const eduSt = (c.education_status || c.education_reason)
                          ? resolveCriterionStatus({
                              explicitStatus: c.education_status,
                              reason: c.education_reason,
                              score: c.educationScore ?? c.education_score,
                            })
                          : null;
                        if (eduSt !== 'Needs manual review' && eduSt !== 'Exceeds requirement') return null;
                        return (
                          <span
                            className={`inline-flex px-1.5 py-0.5 rounded-full border text-xs font-semibold ${getCriterionStatusBadgeStyle(eduSt).badgeClass}`}
                            title={c.education_reason || eduSt}
                          >
                            {eduSt === 'Needs manual review' ? 'Edu Review' : 'Edu Exceeds'}
                          </span>
                        );
                      })()}
                    </div>
                  </td>

                  <td className="py-3 px-3">
                    <div className="flex flex-wrap gap-1 max-w-[180px]">
                      {(c.skills || []).slice(0, 3).map((skill: string, idx: number) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => onSkillClick && onSkillClick(skill)}
                          title={`Filter by ${skill}`}
                          className="px-1.5 py-0.5 bg-slate-50 border border-slate-200/80 hover:border-rose-200 hover:text-[#D10043] text-slate-600 text-xs font-semibold rounded-md transition-colors truncate max-w-[85px] cursor-pointer"
                        >
                          {skill}
                        </button>
                      ))}
                      {(c.skills || []).length > 3 && (
                        <span className="px-1 py-0.5 bg-slate-50 text-slate-400 text-xs font-semibold rounded-md border border-slate-100">
                          +{(c.skills || []).length - 3}
                        </span>
                      )}
                    </div>
                  </td>

                  <td className="py-3 px-3">
                    <span className="text-xs font-medium text-slate-500 whitespace-nowrap">
                      {formatDate(c.date)}
                    </span>
                  </td>

                  <td className="py-3 px-3">
                    <TableStatusDropdown
                      status={c.status}
                      candidateId={c.id}
                      onUpdateStatus={onUpdateStatus}
                    />
                  </td>

                  <td className="py-3 px-3 text-right">
                    <div className="flex items-center justify-end gap-1">
                      {c.resumeUrl && (
                        <button
                          type="button"
                          onClick={() => {
                            const fullUrl = getAssetUrl(c.resumeUrl);
                            window.open(fullUrl, '_blank');
                          }}
                          title="View Resume"
                          className="p-1.5 hover:bg-rose-50 text-slate-500 hover:text-[#D10043] rounded-lg transition-colors cursor-pointer"
                        >
                          <FileText size={14} />
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => onOpenDetails(c)}
                        title="View Details"
                        className="p-1.5 hover:bg-rose-50 text-slate-500 hover:text-[#D10043] rounded-lg transition-colors cursor-pointer"
                      >
                        <Eye size={14} />
                      </button>

                      {!isWithdrawn && !isPassed && (
                        <button
                          type="button"
                          onClick={() => onOpenInterview(c)}
                          title="Schedule Interview"
                          className="p-1.5 hover:bg-rose-50 text-slate-500 hover:text-[#D10043] rounded-lg transition-colors cursor-pointer"
                        >
                          <Calendar size={14} />
                        </button>
                      )}

                      {!isWithdrawn && (
                        isArchived ? (
                          <button
                            type="button"
                            onClick={() => onRestoreApplication && onRestoreApplication(c.id)}
                            title="Restore Application"
                            className="p-1.5 hover:bg-emerald-50 text-slate-400 hover:text-emerald-700 rounded-lg transition-colors cursor-pointer"
                          >
                            <RotateCcw size={14} />
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onArchiveApplication(c.id)}
                            title="Archive Application"
                            className="p-1.5 hover:bg-amber-50 text-slate-400 hover:text-amber-700 rounded-lg transition-colors cursor-pointer"
                          >
                            <Archive size={14} />
                          </button>
                        )
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default CandidateTableView;
