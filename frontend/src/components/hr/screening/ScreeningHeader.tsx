import React from 'react';
import {
  Archive,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  LayoutGrid,
  List,
  RefreshCw,
  Scale,
  Users,
} from 'lucide-react';

export interface ScreeningStats {
  total: number;
  pending: number;
  interview: number;
  accepted: number;
  highMatch: number;
  archived: number;
}

interface ScreeningHeaderProps {
  stats?: ScreeningStats;
  activeStatusFilter?: string;
  activeScoreFilter?: string;
  onKpiClick: (type: string) => void;
  onExport: () => void;
  onNavigateCompare: () => void;
  selectedCount?: number;
  viewMode?: 'cards' | 'table' | string;
  setViewMode: (mode: 'cards' | 'table') => void;
  onRefresh?: () => void;
  isRefreshing?: boolean;
}

const ScreeningHeader: React.FC<ScreeningHeaderProps> = ({
  stats = {
    total: 0,
    pending: 0,
    interview: 0,
    accepted: 0,
    highMatch: 0,
    archived: 0,
  },
  activeStatusFilter,
  activeScoreFilter,
  onKpiClick,
  onExport,
  onNavigateCompare,
  selectedCount = 0,
  viewMode = 'cards',
  setViewMode,
  onRefresh,
  isRefreshing = false,
}) => {
  const isTotalActive =
    (activeStatusFilter === 'All Status' || !activeStatusFilter) &&
    (activeScoreFilter === 'All Scores' || !activeScoreFilter);
  const isPendingActive = activeStatusFilter === 'Pending';
  const isInterviewActive =
    activeStatusFilter === 'Interview' ||
    activeStatusFilter === 'In Interview' ||
    activeStatusFilter === 'Technical Interview' ||
    activeStatusFilter === 'Final Interview';
  const isAcceptedActive = activeStatusFilter === 'Accepted';
  const isArchivedActive = activeStatusFilter === 'Archived';

  return (
    <div className="space-y-5 mb-6">
      {/* Section Header & Quick Actions */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-xl sm:text-2xl font-semibold text-slate-950 tracking-tight leading-tight">
              Candidate Screening Pool
            </h2>
            {isRefreshing && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-rose-50 border border-rose-200/80 text-xs text-[#D10043] font-semibold">
                <RefreshCw size={11} className="animate-spin" />
                <span>Syncing</span>
              </span>
            )}
          </div>
          <p className="text-sm text-slate-500 mt-1 max-w-2xl leading-relaxed">
            Evaluate AI match breakdowns, filter by skills or eligibility, advance candidate stages, and schedule interviews.
          </p>
        </div>

        {/* Action Controls */}
        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto shrink-0">
          {/* View Mode Switcher (desktop xl+ only; smaller screens always use responsive cards) */}
          <div className="hidden xl:inline-flex items-center bg-slate-100/90 p-1 rounded-xl border border-slate-200/70 h-10">
            <button
              type="button"
              onClick={() => setViewMode('cards')}
              aria-pressed={viewMode === 'cards'}
              title="Cards View"
              className={`h-full inline-flex items-center gap-1.5 px-3 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                viewMode === 'cards'
                  ? 'bg-white text-slate-900 shadow-2xs ring-1 ring-slate-200/70'
                  : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              <LayoutGrid size={14} />
              <span>Cards</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              aria-pressed={viewMode === 'table'}
              title="Table View"
              className={`h-full inline-flex items-center gap-1.5 px-3 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                viewMode === 'table'
                  ? 'bg-white text-slate-900 shadow-2xs ring-1 ring-slate-200/70'
                  : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              <List size={14} />
              <span>Table</span>
            </button>
          </div>

          {/* Compare Candidates */}
          <button
            type="button"
            onClick={onNavigateCompare}
            className={`flex-1 sm:flex-none h-10 inline-flex items-center justify-center gap-2 px-3.5 border rounded-xl text-xs font-semibold transition-colors shadow-2xs cursor-pointer whitespace-nowrap ${
              selectedCount >= 2
                ? 'bg-violet-50 text-violet-700 border-violet-300 hover:bg-violet-100/80'
                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50 hover:border-slate-300'
            }`}
            title="Compare candidates side-by-side"
          >
            <Scale size={14} className={selectedCount >= 2 ? 'text-violet-600' : 'text-slate-500'} />
            <span>Compare</span>
            {selectedCount > 0 && (
              <span className="px-1.5 py-0.5 bg-violet-600 text-white rounded-md text-[11px] font-semibold tabular-nums leading-none">
                {selectedCount}
              </span>
            )}
          </button>

          {/* Export CSV */}
          <button
            type="button"
            onClick={onExport}
            className="flex-1 sm:flex-none h-10 inline-flex items-center justify-center gap-2 px-3.5 bg-white hover:bg-slate-50 border border-slate-200 hover:border-slate-300 rounded-xl text-xs font-semibold text-slate-700 transition-colors shadow-2xs cursor-pointer whitespace-nowrap"
            title="Export visible candidates to CSV"
          >
            <Download size={14} className="text-slate-500" />
            <span>Export CSV</span>
          </button>

          {/* Refresh */}
          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              title="Refresh candidates"
              aria-label="Refresh candidates"
              className="h-10 w-10 inline-flex items-center justify-center bg-white hover:bg-slate-50 border border-slate-200 hover:border-slate-300 rounded-xl text-slate-600 hover:text-slate-900 transition-colors shadow-2xs cursor-pointer"
            >
              <RefreshCw size={15} className={isRefreshing ? 'animate-spin text-[#D10043]' : ''} />
            </button>
          )}
        </div>
      </div>

      {/* Executive 5-Card Interactive KPI Summary */}
      <div className="grid grid-cols-1 min-[420px]:grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-3 sm:gap-3.5">
        {/* Total Candidates */}
        <button
          type="button"
          onClick={() => onKpiClick('all')}
          aria-label="Filter by all candidate applications"
          aria-pressed={isTotalActive}
          className={`text-left p-4 sm:p-5 rounded-2xl border bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)] transition-all duration-200 cursor-pointer ${
            isTotalActive
              ? 'border-[#D10043]/60 ring-2 ring-[#D10043]/10'
              : 'border-slate-200/85 hover:border-slate-300 hover:shadow-[0_8px_20px_-8px_rgba(15,23,42,0.08)]'
          }`}
        >
          <div className="flex items-center justify-between gap-2 mb-3">
            <span className="text-xs font-semibold text-slate-600 uppercase tracking-wider leading-snug">
              Total Pool
            </span>
            <span className="w-8 h-8 rounded-xl bg-rose-50 border border-rose-100 text-[#D10043] flex items-center justify-center shrink-0">
              <Users size={15} />
            </span>
          </div>
          <div className="text-3xl font-semibold text-slate-950 tabular-nums leading-none">
            {stats.total}
          </div>
          <div className="text-xs text-slate-500 mt-2 leading-snug">Active applications</div>
        </button>

        {/* Needs Review / Submitted */}
        <button
          type="button"
          onClick={() => onKpiClick('pending')}
          aria-label="Filter by submitted applications"
          aria-pressed={isPendingActive}
          className={`text-left p-4 sm:p-5 rounded-2xl border bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)] transition-all duration-200 cursor-pointer ${
            isPendingActive
              ? 'border-amber-400 ring-2 ring-amber-500/10'
              : 'border-slate-200/85 hover:border-slate-300 hover:shadow-[0_8px_20px_-8px_rgba(15,23,42,0.08)]'
          }`}
        >
          <div className="flex items-center justify-between gap-2 mb-3">
            <span className="text-xs font-semibold text-amber-700 uppercase tracking-wider leading-snug">
              Submitted
            </span>
            <span className="w-8 h-8 rounded-xl bg-amber-50 border border-amber-100 text-amber-600 flex items-center justify-center shrink-0">
              <Clock size={15} />
            </span>
          </div>
          <div className="text-3xl font-semibold text-slate-950 tabular-nums leading-none">
            {stats.pending}
          </div>
          <div className="text-xs text-slate-500 mt-2 leading-snug">Awaiting initial review</div>
        </button>

        {/* In Interview */}
        <button
          type="button"
          onClick={() => onKpiClick('interview')}
          aria-label="Filter by candidates in interview"
          aria-pressed={isInterviewActive}
          className={`text-left p-4 sm:p-5 rounded-2xl border bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)] transition-all duration-200 cursor-pointer ${
            isInterviewActive
              ? 'border-violet-400 ring-2 ring-violet-500/10'
              : 'border-slate-200/85 hover:border-slate-300 hover:shadow-[0_8px_20px_-8px_rgba(15,23,42,0.08)]'
          }`}
        >
          <div className="flex items-center justify-between gap-2 mb-3">
            <span className="text-xs font-semibold text-violet-700 uppercase tracking-wider leading-snug">
              In Interview
            </span>
            <span className="w-8 h-8 rounded-xl bg-violet-50 border border-violet-100 text-violet-600 flex items-center justify-center shrink-0">
              <Calendar size={15} />
            </span>
          </div>
          <div className="text-3xl font-semibold text-slate-950 tabular-nums leading-none">
            {stats.interview}
          </div>
          <div className="text-xs text-slate-500 mt-2 leading-snug">Scheduled or interviewed</div>
        </button>

        {/* Accepted / Hired */}
        <button
          type="button"
          onClick={() => onKpiClick('accepted')}
          aria-label="Filter by accepted candidates"
          aria-pressed={isAcceptedActive}
          className={`text-left p-4 sm:p-5 rounded-2xl border bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)] transition-all duration-200 cursor-pointer ${
            isAcceptedActive
              ? 'border-emerald-400 ring-2 ring-emerald-500/10'
              : 'border-slate-200/85 hover:border-slate-300 hover:shadow-[0_8px_20px_-8px_rgba(15,23,42,0.08)]'
          }`}
        >
          <div className="flex items-center justify-between gap-2 mb-3">
            <span className="text-xs font-semibold text-emerald-700 uppercase tracking-wider leading-snug">
              Passed / Hired
            </span>
            <span className="w-8 h-8 rounded-xl bg-emerald-50 border border-emerald-100 text-emerald-600 flex items-center justify-center shrink-0">
              <CheckCircle2 size={15} />
            </span>
          </div>
          <div className="text-3xl font-semibold text-slate-950 tabular-nums leading-none">
            {stats.accepted}
          </div>
          <div className="text-xs text-slate-500 mt-2 leading-snug">Selected or offer stage</div>
        </button>

        {/* Archived */}
        <button
          type="button"
          onClick={() => onKpiClick('archived')}
          aria-label="Filter by archived applications"
          aria-pressed={isArchivedActive}
          className={`min-[420px]:col-span-2 sm:col-span-1 text-left p-4 sm:p-5 rounded-2xl border bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)] transition-all duration-200 cursor-pointer ${
            isArchivedActive
              ? 'border-slate-500 ring-2 ring-slate-900/10'
              : 'border-slate-200/85 hover:border-slate-300 hover:shadow-[0_8px_20px_-8px_rgba(15,23,42,0.08)]'
          }`}
        >
          <div className="flex items-center justify-between gap-2 mb-3">
            <span className="text-xs font-semibold text-slate-600 uppercase tracking-wider leading-snug">
              Archived
            </span>
            <span className="w-8 h-8 rounded-xl bg-slate-100 border border-slate-200/80 text-slate-600 flex items-center justify-center shrink-0">
              <Archive size={15} />
            </span>
          </div>
          <div className="text-3xl font-semibold text-slate-950 tabular-nums leading-none">
            {stats.archived}
          </div>
          <div className="text-xs text-slate-500 mt-2 leading-snug">Stored records</div>
        </button>
      </div>
    </div>
  );
};

export default ScreeningHeader;
