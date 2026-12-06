import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Eye,
  FileText,
  Globe,
  Layers,
  Search,
  Sliders,
  Square,
  Users,
  X,
} from 'lucide-react';
import {
  getCriterionStatusBadgeStyle,
  resolveCriterionStatus,
} from '../../../utils/criterionStatus';
import {
  getStatusBadgeMeta,
  isShortlistEligibleStatus,
  normalizeAppStatus,
} from '../../../utils/applicationTracker';

interface ScreeningWorkflowBoardProps {
  jobTitle: string;
  jobId: number | string;
  minThreshold: number;
  statusFilters?: string[];
  candidates: any[];
  onOpenDetails: (candidate: any) => void;
  onOpenFinalize: (recommendedIds: (number | string)[]) => void;
  onChangeParams: () => void;
}

const BOARD_INITIAL_SKILLS = 4;

interface WorkflowCandidateCardProps {
  candidate: any;
  column: 'recommended' | 'below';
  isSelected: boolean;
  onToggleSelect: (id: string | number) => void;
  onDragStart: (e: React.DragEvent, id: string | number) => void;
  onOpenDetails: (candidate: any) => void;
  onMove: (id: string | number, target: 'recommended' | 'below') => void;
}

const WorkflowCandidateCard: React.FC<WorkflowCandidateCardProps> = ({
  candidate,
  column,
  isSelected,
  onToggleSelect,
  onDragStart,
  onOpenDetails,
  onMove,
}) => {
  const [skillsExpanded, setSkillsExpanded] = useState(false);

  const id = candidate.id;
  const score = Math.max(0, Math.min(100, Math.round(candidate.matchScore ?? candidate.match_score ?? 0)));
  const skillsScore = Math.round(candidate.skillsScore ?? candidate.skills_score ?? 0);
  const expScore = Math.round(candidate.experienceScore ?? candidate.experience_score ?? 0);
  const eduScore = Math.round(candidate.educationScore ?? candidate.education_score ?? 0);
  const name = candidate.name || candidate.candidate_name || 'Candidate';
  const email = candidate.email || candidate.candidate_email;
  const source = candidate.source || 'Online';
  const isImported = !source.toLowerCase().includes('online');
  const statusMeta = getStatusBadgeMeta(candidate.status || 'Submitted');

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

  const hasExtraSkills = skillsList.length > BOARD_INITIAL_SKILLS;
  const visibleSkills = skillsExpanded ? skillsList : skillsList.slice(0, BOARD_INITIAL_SKILLS);
  const hiddenCount = Math.max(0, skillsList.length - BOARD_INITIAL_SKILLS);

  const eduSt =
    candidate.education_status || candidate.education_reason
      ? resolveCriterionStatus({
          explicitStatus: candidate.education_status,
          reason: candidate.education_reason,
          score: candidate.educationScore ?? candidate.education_score,
        })
      : null;

  const isRecommended = column === 'recommended';

  return (
    <div
      draggable
      onDragStart={(e) => onDragStart(e, id)}
      className={`bg-white rounded-xl border transition-all cursor-grab active:cursor-grabbing shadow-[0_1px_2px_rgba(15,23,42,0.04)] overflow-hidden ${
        isSelected
          ? isRecommended
            ? 'border-emerald-500 ring-2 ring-emerald-500/15'
            : 'border-violet-500 ring-2 ring-violet-500/15'
          : isRecommended
            ? 'border-emerald-200/80 hover:border-emerald-300 hover:shadow-sm'
            : 'border-slate-200/90 hover:border-slate-300 hover:shadow-sm'
      }`}
    >
      <div className="p-4 space-y-3">
        {/* Top Row: Select + Name/Email + Match Score */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => onToggleSelect(id)}
              aria-label={`Select ${name}`}
              className="mt-0.5 text-slate-400 hover:text-slate-700 shrink-0 cursor-pointer"
            >
              {isSelected ? (
                <CheckSquare
                  size={16}
                  className={isRecommended ? 'text-emerald-600' : 'text-violet-600'}
                />
              ) : (
                <Square size={16} />
              )}
            </button>
            <div className="min-w-0 flex-1">
              <button
                type="button"
                onClick={() => onOpenDetails(candidate)}
                className="text-sm font-semibold text-slate-950 hover:text-[#D10043] transition-colors text-left leading-snug break-words cursor-pointer"
              >
                {name}
              </button>
              {email && <p className="text-xs text-slate-500 break-all mt-0.5">{email}</p>}
            </div>
          </div>

          <div className="shrink-0 text-right">
            <span
              className={`inline-flex items-center px-2.5 py-1 rounded-lg text-xs font-bold tabular-nums border ${
                isRecommended
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-slate-100 text-slate-700 border-slate-200'
              }`}
            >
              {score}% Match
            </span>
          </div>
        </div>

        {/* Status, Source & Eligibility Badges */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border whitespace-nowrap ${statusMeta.badgeClass}`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${statusMeta.dotClass}`} />
            <span>{statusMeta.label}</span>
          </span>

          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border whitespace-nowrap ${
              isImported
                ? 'bg-amber-50 text-amber-800 border-amber-200'
                : 'bg-slate-100 text-slate-700 border-slate-200'
            }`}
            title={
              isImported
                ? `Imported: ${candidate.import_origin || 'Walk-in'}`
                : 'Online website application'
            }
          >
            {isImported ? <FileText size={10} /> : <Globe size={10} />}
            <span>
              {isImported
                ? candidate.import_origin
                  ? `Imported · ${candidate.import_origin}`
                  : 'Imported'
                : 'Online'}
            </span>
          </span>

          {(candidate.below_minimum_proceeded || candidate.eligibility_flag) && (
            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
              {candidate.eligibility_flag || 'Below minimum — proceeded'}
            </span>
          )}

          {(eduSt === 'Needs manual review' || eduSt === 'Exceeds requirement') && (
            <span
              className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border whitespace-nowrap ${getCriterionStatusBadgeStyle(eduSt).badgeClass}`}
              title={candidate.education_reason || eduSt}
            >
              {eduSt === 'Needs manual review' ? 'Education Review' : 'Exceeds Education'}
            </span>
          )}
        </div>

        {/* Score Breakdown Mini Bar */}
        <div className="grid grid-cols-3 gap-1.5 p-2 rounded-lg bg-slate-50/90 border border-slate-100 text-center">
          <div>
            <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Skills
            </span>
            <span className="text-xs font-bold text-blue-700 tabular-nums">{skillsScore}%</span>
          </div>
          <div className="border-x border-slate-200/70">
            <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Experience
            </span>
            <span className="text-xs font-bold text-violet-700 tabular-nums">{expScore}%</span>
          </div>
          <div>
            <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Education
            </span>
            <span className="text-xs font-bold text-amber-700 tabular-nums">{eduScore}%</span>
          </div>
        </div>

        {/* Expandable Skills Pills */}
        {skillsList.length > 0 && (
          <div
            className={
              skillsExpanded
                ? 'p-2.5 rounded-xl bg-slate-50 border border-slate-200/80 max-h-32 overflow-y-auto'
                : ''
            }
          >
            <div className="flex flex-wrap items-center gap-1.5">
              {visibleSkills.map((skill) => (
                <span
                  key={skill}
                  className="inline-flex items-center px-2 py-0.5 rounded-md bg-white border border-slate-200/90 text-[11px] font-medium text-slate-700 leading-snug"
                >
                  {skill}
                </span>
              ))}

              {hasExtraSkills && (
                <button
                  type="button"
                  data-testid="toggle-workflow-skills"
                  aria-expanded={skillsExpanded}
                  onClick={() => setSkillsExpanded((prev) => !prev)}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                    skillsExpanded
                      ? 'bg-slate-800 text-white border-slate-800 hover:bg-slate-900'
                      : 'bg-rose-50 hover:bg-rose-100 text-[#D10043] border-rose-200/80'
                  }`}
                >
                  <span>{skillsExpanded ? 'Show less' : `+${hiddenCount} more`}</span>
                  {skillsExpanded ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Footer Actions */}
      <div className="px-3.5 sm:px-4 py-2.5 bg-slate-50/75 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => onOpenDetails(candidate)}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-[#D10043] transition-colors cursor-pointer"
        >
          <Eye size={13} />
          <span>View Details</span>
        </button>

        {isRecommended ? (
          <button
            type="button"
            onClick={() => onMove(id, 'below')}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold text-slate-600 hover:text-slate-900 bg-white hover:bg-slate-100 border border-slate-200 transition-colors cursor-pointer"
            title="Move back to talent pool"
          >
            <span>Move to Pool</span>
            <ArrowRight size={12} />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => onMove(id, 'recommended')}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold text-emerald-700 hover:text-emerald-900 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200/80 transition-colors cursor-pointer"
            title="Move to recommended shortlist"
          >
            <ArrowLeft size={12} />
            <span>Move to Shortlist</span>
          </button>
        )}
      </div>
    </div>
  );
};

const ScreeningWorkflowBoard: React.FC<ScreeningWorkflowBoardProps> = ({
  jobTitle,
  jobId,
  minThreshold,
  statusFilters,
  candidates = [],
  onOpenDetails,
  onOpenFinalize,
  onChangeParams,
}) => {
  const [columnOverrides, setColumnOverrides] = useState<Record<string, 'recommended' | 'below'>>({});
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [searchFilter, setSearchFilter] = useState<string>('');
  const [belowMinFilter, setBelowMinFilter] = useState<'all' | 'below_proceeded' | 'met_minimum'>('all');
  const [draggedCandidateId, setDraggedCandidateId] = useState<string | null>(null);
  const [mobileColumnTab, setMobileColumnTab] = useState<'both' | 'recommended' | 'below'>('both');

  const jobCandidates = useMemo(() => {
    const allowedStatuses =
      Array.isArray(statusFilters) && statusFilters.length > 0
        ? new Set(statusFilters.map((st) => normalizeAppStatus(st).toLowerCase()))
        : null;

    return candidates.filter((c) => {
      if (!isShortlistEligibleStatus(c.status)) return false;

      if (allowedStatuses) {
        const norm = normalizeAppStatus(c.status).toLowerCase();
        if (!allowedStatuses.has(norm)) return false;
      }

      const cJobId = c.job?.id || c.job_id || c.job?.job_id;
      const cJobTitle = (c.preferredJob || c.job_title || c.job?.job_title || '').toLowerCase();
      if (jobId && cJobId) {
        return String(cJobId) === String(jobId);
      }
      return cJobTitle === (jobTitle || '').toLowerCase();
    });
  }, [candidates, jobId, jobTitle, statusFilters]);

  const { recommended, belowThreshold } = useMemo(() => {
    const rec: any[] = [];
    const below: any[] = [];

    for (const c of jobCandidates) {
      const idStr = String(c.id);
      const score = Math.round(c.matchScore ?? c.match_score ?? 0);
      const override = columnOverrides[idStr];
      if (override === 'recommended') {
        rec.push(c);
      } else if (override === 'below') {
        below.push(c);
      } else if (score >= minThreshold) {
        rec.push(c);
      } else {
        below.push(c);
      }
    }

    const byScoreDesc = (a: any, b: any) =>
      Number(b.matchScore ?? b.match_score ?? 0) - Number(a.matchScore ?? a.match_score ?? 0);

    rec.sort(byScoreDesc);
    below.sort(byScoreDesc);

    return { recommended: rec, belowThreshold: below };
  }, [jobCandidates, minThreshold, columnOverrides]);

  const filterList = (list: any[]) => {
    const q = searchFilter.trim().toLowerCase();
    return list.filter((c) => {
      const proceededBelow = Boolean(c.below_minimum_proceeded || c.eligibility_flag);
      if (belowMinFilter === 'below_proceeded' && !proceededBelow) return false;
      if (belowMinFilter === 'met_minimum' && proceededBelow) return false;
      if (!q) return true;
      const name = (c.name || c.candidate_name || '').toLowerCase();
      const email = (c.email || c.candidate_email || '').toLowerCase();
      const skills = Array.isArray(c.skills) ? c.skills.join(' ').toLowerCase() : '';
      return name.includes(q) || email.includes(q) || skills.includes(q);
    });
  };

  const displayedRecommended = filterList(recommended);
  const displayedBelow = filterList(belowThreshold);

  const moveCandidate = (id: string | number, targetCol: 'recommended' | 'below') => {
    const idStr = String(id);
    setColumnOverrides((prev) => ({
      ...prev,
      [idStr]: targetCol,
    }));
  };

  const handleBulkMove = (targetCol: 'recommended' | 'below') => {
    if (selectedIds.length === 0) return;
    setColumnOverrides((prev) => {
      const updated = { ...prev };
      for (const id of selectedIds) {
        updated[id] = targetCol;
      }
      return updated;
    });
    setSelectedIds([]);
  };

  const toggleSelect = (id: string | number) => {
    const idStr = String(id);
    setSelectedIds((prev) =>
      prev.includes(idStr) ? prev.filter((i) => i !== idStr) : [...prev, idStr]
    );
  };

  const selectAllInColumn = (list: any[]) => {
    const ids = list.map((c) => String(c.id));
    const allSelected = ids.every((id) => selectedIds.includes(id));
    if (allSelected) {
      setSelectedIds((prev) => prev.filter((id) => !ids.includes(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...ids])));
    }
  };

  const handleDragStart = (e: React.DragEvent, id: string | number) => {
    setDraggedCandidateId(String(id));
    e.dataTransfer.setData('text/plain', String(id));
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
  };

  const handleDrop = (e: React.DragEvent, targetCol: 'recommended' | 'below') => {
    e.preventDefault();
    const id = e.dataTransfer.getData('text/plain') || draggedCandidateId;
    if (id) {
      moveCandidate(id, targetCol);
      setDraggedCandidateId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Active Screening Session Summary */}
      <div className="bg-white rounded-2xl p-4 sm:p-6 border border-slate-200/85 shadow-[0_1px_3px_rgba(15,23,42,0.04)] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-2 min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-50 text-[#D10043] border border-rose-200/80">
              <span className="w-1.5 h-1.5 rounded-full bg-[#D10043]" />
              <span>Active Screening Session</span>
            </span>
            <h2 className="text-lg sm:text-xl font-semibold text-slate-950 tracking-tight break-words">{jobTitle}</h2>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
            <span>
              Minimum Threshold: <strong className="text-slate-900">{minThreshold}%</strong>
            </span>
            <span>
              Eligible Applicants: <strong className="text-slate-900">{jobCandidates.length}</strong>
            </span>
            <span>
              Recommended: <strong className="text-emerald-700">{recommended.length}</strong>
            </span>
            <span>
              Talent Pool: <strong className="text-slate-900">{belowThreshold.length}</strong>
            </span>
            <span className="text-slate-400">(Withdrawn &amp; resolved excluded)</span>
          </div>
        </div>

        <div className="grid grid-cols-1 min-[420px]:grid-cols-2 sm:flex sm:flex-wrap items-center gap-2.5 w-full lg:w-auto shrink-0">
          <button
            type="button"
            onClick={onChangeParams}
            className="h-10 px-4 bg-white hover:bg-slate-50 border border-slate-200 hover:border-slate-300 text-slate-700 text-xs font-semibold rounded-xl transition-colors inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
          >
            <Sliders size={14} className="text-slate-500" />
            <span>Adjust Parameters</span>
          </button>

          <button
            type="button"
            onClick={() => onOpenFinalize(recommended.map((c) => c.id))}
            disabled={recommended.length === 0}
            className="h-10 px-5 bg-[#D10043] hover:bg-[#b5003a] text-white text-xs sm:text-sm font-semibold rounded-xl shadow-sm shadow-[#D10043]/20 transition-colors inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
          >
            <Layers size={15} />
            <span>Finalize Shortlist ({recommended.length})</span>
          </button>
        </div>
      </div>

      {/* Board Filter & Bulk Move Controls */}
      <div className="bg-white rounded-2xl p-4 border border-slate-200/85 shadow-[0_1px_3px_rgba(15,23,42,0.04)] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 flex-1">
          <div className="relative flex-1 max-w-xl">
            <Search
              size={15}
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
            />
            <input
              type="text"
              value={searchFilter}
              onChange={(e) => setSearchFilter(e.target.value)}
              placeholder="Filter board by candidate name, email, or skill..."
              className="w-full h-10 pl-10 pr-9 bg-slate-50/70 border border-slate-200 rounded-xl text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#D10043] focus:ring-3 focus:ring-[#D10043]/10 transition-all"
            />
            {searchFilter && (
              <button
                type="button"
                onClick={() => setSearchFilter('')}
                aria-label="Clear filter"
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X size={14} />
              </button>
            )}
          </div>

          <div className="relative sm:w-64">
            <select
              aria-label="Filter by eligibility proceed flag"
              value={belowMinFilter}
              onChange={(e) => setBelowMinFilter(e.target.value as any)}
              className="w-full h-10 pl-3.5 pr-9 bg-slate-50/70 hover:bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium text-slate-700 focus:outline-none focus:bg-white focus:border-[#D10043] appearance-none cursor-pointer"
            >
              <option value="all">All Eligibility Flags</option>
              <option value="below_proceeded">Below minimum (proceeded)</option>
              <option value="met_minimum">Met minimum threshold</option>
            </select>
            <ChevronDown
              size={15}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
            />
          </div>
        </div>

        {selectedIds.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 bg-slate-900 text-white px-3.5 py-2 rounded-xl text-xs font-semibold">
            <span className="text-slate-300">{selectedIds.length} selected</span>
            <button
              type="button"
              onClick={() => handleBulkMove('recommended')}
              className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg transition-colors cursor-pointer"
            >
              Move to Shortlist
            </button>
            <button
              type="button"
              onClick={() => handleBulkMove('below')}
              className="px-2.5 py-1 bg-slate-700 hover:bg-slate-600 text-white rounded-lg transition-colors cursor-pointer"
            >
              Move to Pool
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="px-2 py-1 text-slate-400 hover:text-white cursor-pointer"
            >
              Clear
            </button>
          </div>
        )}
      </div>

      {/* Mobile / Tablet Column Quick-Switcher (< xl) */}
      <div className="xl:hidden flex items-center gap-1 p-1 bg-slate-100/90 rounded-xl border border-slate-200/70 overflow-x-auto max-w-full">
        <button
          type="button"
          onClick={() => setMobileColumnTab('both')}
          className={`flex-1 px-3 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
            mobileColumnTab === 'both'
              ? 'bg-white text-slate-950 shadow-2xs ring-1 ring-slate-200/70'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          All ({displayedRecommended.length + displayedBelow.length})
        </button>
        <button
          type="button"
          onClick={() => setMobileColumnTab('recommended')}
          className={`flex-1 px-3 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
            mobileColumnTab === 'recommended'
              ? 'bg-white text-emerald-800 shadow-2xs ring-1 ring-emerald-200/80'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Recommended ({displayedRecommended.length})
        </button>
        <button
          type="button"
          onClick={() => setMobileColumnTab('below')}
          className={`flex-1 px-3 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
            mobileColumnTab === 'below'
              ? 'bg-white text-slate-900 shadow-2xs ring-1 ring-slate-200/70'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Talent Pool ({displayedBelow.length})
        </button>
      </div>

      {/* Two-Column Screening Board */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        {/* Column 1: Recommended for Shortlist */}
        <div
          onDragOver={handleDragOver}
          onDrop={(e) => handleDrop(e, 'recommended')}
          className={`bg-emerald-50/35 rounded-2xl p-4 sm:p-5 border border-emerald-200/80 flex-col min-h-[280px] xl:min-h-[480px] ${
            mobileColumnTab === 'below' ? 'hidden xl:flex' : 'flex'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3.5 mb-4 border-b border-emerald-200/60">
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => selectAllInColumn(displayedRecommended)}
                aria-label="Select all recommended candidates"
                className="text-emerald-700 hover:text-emerald-900 cursor-pointer"
              >
                {displayedRecommended.length > 0 &&
                displayedRecommended.every((c) => selectedIds.includes(String(c.id))) ? (
                  <CheckSquare size={16} />
                ) : (
                  <Square size={16} />
                )}
              </button>
              <h3 className="text-sm font-semibold text-emerald-950 flex items-center gap-2">
                <span>Recommended for Shortlist</span>
                <span className="text-xs bg-emerald-100 text-emerald-800 border border-emerald-200 px-2 py-0.5 rounded-full font-semibold tabular-nums">
                  {displayedRecommended.length}
                </span>
              </h3>
            </div>
            <span className="text-xs font-semibold text-emerald-800 whitespace-nowrap">
              &ge; {minThreshold}% match
            </span>
          </div>

          {displayedRecommended.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
              <div className="w-11 h-11 rounded-2xl bg-emerald-100/70 text-emerald-600 flex items-center justify-center mb-3">
                <Users size={22} />
              </div>
              <p className="text-sm font-semibold text-slate-700">No candidates in Recommended</p>
              <p className="text-xs text-slate-500 mt-1 max-w-xs leading-relaxed">
                Drag candidates here or click &ldquo;Move to Shortlist&rdquo; to include them in this roster.
              </p>
            </div>
          ) : (
            <div className="space-y-3 flex-1">
              {displayedRecommended.map((candidate) => (
                <WorkflowCandidateCard
                  key={candidate.id}
                  candidate={candidate}
                  column="recommended"
                  isSelected={selectedIds.includes(String(candidate.id))}
                  onToggleSelect={toggleSelect}
                  onDragStart={handleDragStart}
                  onOpenDetails={onOpenDetails}
                  onMove={moveCandidate}
                />
              ))}
            </div>
          )}
        </div>

        {/* Column 2: Below Threshold / Talent Pool */}
        <div
          onDragOver={handleDragOver}
          onDrop={(e) => handleDrop(e, 'below')}
          className={`bg-slate-50/80 rounded-2xl p-4 sm:p-5 border border-slate-200/85 flex-col min-h-[280px] xl:min-h-[480px] ${
            mobileColumnTab === 'recommended' ? 'hidden xl:flex' : 'flex'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3.5 mb-4 border-b border-slate-200/80">
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => selectAllInColumn(displayedBelow)}
                aria-label="Select all talent pool candidates"
                className="text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                {displayedBelow.length > 0 &&
                displayedBelow.every((c) => selectedIds.includes(String(c.id))) ? (
                  <CheckSquare size={16} />
                ) : (
                  <Square size={16} />
                )}
              </button>
              <h3 className="text-sm font-semibold text-slate-800 flex items-center gap-2">
                <span>Below Threshold / Talent Pool</span>
                <span className="text-xs bg-slate-200/80 text-slate-700 px-2 py-0.5 rounded-full font-semibold tabular-nums">
                  {displayedBelow.length}
                </span>
              </h3>
            </div>
            <span className="text-xs font-medium text-slate-500 whitespace-nowrap">
              Never auto-rejected
            </span>
          </div>

          {displayedBelow.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
              <div className="w-11 h-11 rounded-2xl bg-slate-200/70 text-slate-500 flex items-center justify-center mb-3">
                <CheckCircle2 size={22} />
              </div>
              <p className="text-sm font-semibold text-slate-700">No candidates below threshold</p>
              <p className="text-xs text-slate-500 mt-1 max-w-xs leading-relaxed">
                All evaluated candidates meet or exceed the {minThreshold}% match criteria.
              </p>
            </div>
          ) : (
            <div className="space-y-3 flex-1">
              {displayedBelow.map((candidate) => (
                <WorkflowCandidateCard
                  key={candidate.id}
                  candidate={candidate}
                  column="below"
                  isSelected={selectedIds.includes(String(candidate.id))}
                  onToggleSelect={toggleSelect}
                  onDragStart={handleDragStart}
                  onOpenDetails={onOpenDetails}
                  onMove={moveCandidate}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default ScreeningWorkflowBoard;
