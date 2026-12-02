import React from 'react';
import {
  Download, Scale, LayoutGrid, List, Users, Clock,
  Sparkles, CheckCircle2, Archive, RefreshCw, ChevronRight, Check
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
    archived: 0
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
  isRefreshing = false
}) => {
  const isTotalActive = (activeStatusFilter === 'All Status' || !activeStatusFilter) && (activeScoreFilter === 'All Scores' || !activeScoreFilter);
  const isPendingActive = activeStatusFilter === 'Pending';
  const isInterviewActive = activeStatusFilter === 'Interview' || activeStatusFilter === 'In Interview' || activeStatusFilter === 'Technical Interview' || activeStatusFilter === 'Final Interview';
  const isAcceptedActive = activeStatusFilter === 'Accepted';
  const isArchivedActive = activeStatusFilter === 'Archived';

  return (
    <div className="space-y-5 sm:space-y-6 mb-6 sm:mb-8">
      {/* Top Title & Top Action Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5 sm:gap-3">
            <h1 className="text-xl sm:text-2xl md:text-2xl font-semibold text-slate-900 tracking-tight">
              Resume Screening
            </h1>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold uppercase tracking-wider bg-rose-50 text-[#D10043] border border-rose-100/80">
              <span className="w-1.5 h-1.5 rounded-full bg-[#D10043] animate-pulse"></span>
              ATS Portal
            </span>
            {isRefreshing && (
              <span className="inline-flex items-center gap-1 text-xs text-[#D10043] font-semibold animate-pulse">
                <RefreshCw size={12} className="animate-spin" />
                <span className="hidden sm:inline">Syncing...</span>
              </span>
            )}
          </div>
          <p className="text-xs sm:text-sm text-slate-500 font-medium mt-1 leading-relaxed">
            Review applicant qualifications, AI match scores, schedule interviews, and manage talent pipeline.
          </p>
        </div>

        {/* Action Controls - Mobile Responsive Wrap */}
        <div className="flex items-center gap-2 sm:gap-2.5 self-start sm:self-auto shrink-0 w-full sm:w-auto justify-between sm:justify-end">
          {/* View Mode Switcher */}
          <div className="bg-slate-100/80 p-1 rounded-xl flex items-center border border-slate-200/80 shadow-none h-9 sm:h-10">
            <button
              type="button"
              onClick={() => setViewMode('cards')}
              title="Cards View"
              className={`h-full flex items-center gap-1.5 px-2.5 sm:px-3 rounded-lg text-xs font-semibold transition-all duration-200 cursor-pointer ${
                viewMode === 'cards'
                  ? 'bg-white text-[#D10043] shadow-sm'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <LayoutGrid size={15} />
              <span className="hidden md:inline">Cards</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              title="Table / Compact View"
              className={`h-full flex items-center gap-1.5 px-2.5 sm:px-3 rounded-lg text-xs font-semibold transition-all duration-200 cursor-pointer ${
                viewMode === 'table'
                  ? 'bg-white text-[#D10043] shadow-sm'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <List size={15} />
              <span className="hidden md:inline">Table</span>
            </button>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            {/* Compare Candidates button */}
            <button
              type="button"
              onClick={onNavigateCompare}
              className={`h-9 sm:h-10 flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-4 border rounded-xl text-xs font-semibold transition-all duration-200 shadow-sm cursor-pointer ${
                selectedCount >= 2
                  ? 'bg-purple-50 text-purple-700 border-purple-200 hover:bg-purple-100 shadow-purple-50'
                  : 'bg-white border-slate-200/90 text-slate-700 hover:border-purple-200 hover:text-purple-600'
              }`}
              title="Compare candidates side-by-side"
            >
              <Scale size={15} className={selectedCount >= 2 ? 'text-purple-600' : 'text-slate-400'} />
              <span className="hidden sm:inline">Compare</span>
              {selectedCount > 0 && (
                <span className="px-1.5 py-0.2 bg-purple-600 text-white rounded-full text-xs font-semibold">
                  {selectedCount}
                </span>
              )}
            </button>

            {/* Export List Button */}
            <button
              type="button"
              onClick={onExport}
              className="h-9 sm:h-10 flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-4 bg-white border border-slate-200/90 rounded-lg text-xs font-semibold text-slate-700 hover:border-rose-200 hover:text-[#D10043] hover:bg-rose-50/50 transition-all duration-200 shadow-sm group cursor-pointer"
              title="Export visible candidates to CSV"
            >
              <Download className="w-4 h-4 text-slate-400 group-hover:text-[#D10043] transition-colors" />
              <span className="hidden sm:inline">Export</span>
            </button>

            {/* Refresh Button */}
            {onRefresh && (
              <button
                type="button"
                onClick={onRefresh}
                title="Refresh candidates"
                className="h-9 sm:h-10 w-9 sm:w-10 flex items-center justify-center bg-white border border-slate-200/90 rounded-lg text-slate-500 hover:text-slate-900 hover:border-slate-300 transition-all shadow-sm cursor-pointer"
              >
                <RefreshCw size={15} className={isRefreshing ? 'animate-spin text-[#D10043]' : ''} />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Interactive KPI Summary Stat Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 sm:gap-3.5">

        {/* Total Candidates */}
        <button
          type="button"
          onClick={() => onKpiClick('all')}
          aria-label="Filter by all candidate applications"
          aria-pressed={isTotalActive}
          className={`relative text-left w-full p-3.5 sm:p-4 rounded-xl transition-all duration-200 cursor-pointer overflow-hidden group active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#D10043] ${
            isTotalActive
              ? 'bg-rose-50/90 border-2 border-[#D10043] ring-2 ring-[#D10043]/20 shadow-sm hover:bg-rose-100/80 hover:border-[#D10043]'
              : 'bg-white border border-slate-200/90 shadow-xs hover:border-rose-300 hover:bg-rose-50/40 hover:shadow-sm'
          }`}
        >
          <div className="flex items-center justify-between mb-2">
            <span className={`text-xs sm:text-xs font-semibold uppercase tracking-wider transition-colors ${
              isTotalActive ? 'text-[#D10043] font-semibold' : 'text-slate-600 group-hover:text-[#D10043]'
            }`}>
              Total
            </span>
            <div className={`p-1.5 rounded-lg transition-colors ${
              isTotalActive
                ? 'bg-[#D10043] text-white shadow-xs'
                : 'bg-slate-100 text-slate-600 group-hover:bg-rose-100 group-hover:text-[#D10043]'
            }`}>
              <Users size={14} />
            </div>
          </div>
          <p className={`text-xl sm:text-2xl font-semibold tracking-tight mt-1 transition-colors ${
            isTotalActive ? 'text-slate-950' : 'text-slate-900 group-hover:text-slate-950'
          }`}>
            {stats.total}
          </p>
          <div className={`flex items-center justify-between mt-2 pt-2 border-t text-xs font-semibold transition-colors ${
            isTotalActive
              ? 'border-rose-200/80 text-rose-900'
              : 'border-slate-100 group-hover:border-rose-100 text-slate-500 group-hover:text-slate-800'
          }`}>
            <span>Active pool</span>
            {isTotalActive ? (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-[#D10043] text-white text-xs font-semibold uppercase tracking-wider shadow-2xs">
                <Check size={10} strokeWidth={3} /> Active
              </span>
            ) : (
              <ChevronRight size={13} className="text-slate-300 group-hover:text-[#D10043] group-hover:translate-x-0.5 transition-all" />
            )}
          </div>
        </button>

        {/* Submitted Applications */}
        <button
          type="button"
          onClick={() => onKpiClick('pending')}
          aria-label="Filter by submitted applications"
          aria-pressed={isPendingActive}
          className={`relative text-left w-full p-3.5 sm:p-4 rounded-xl transition-all duration-200 cursor-pointer overflow-hidden group active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-amber-500 ${
            isPendingActive
              ? 'bg-amber-50/90 border-2 border-amber-500 ring-2 ring-amber-500/20 shadow-sm hover:bg-amber-100/80 hover:border-amber-500'
              : 'bg-white border border-slate-200/90 shadow-xs hover:border-amber-300 hover:bg-amber-50/40 hover:shadow-sm'
          }`}
        >
          <div className="flex items-center justify-between mb-2">
            <span className={`text-xs sm:text-xs font-semibold uppercase tracking-wider transition-colors ${
              isPendingActive ? 'text-amber-900 font-semibold' : 'text-amber-700 group-hover:text-amber-800'
            }`}>
              Submitted
            </span>
            <div className={`p-1.5 rounded-lg transition-colors ${
              isPendingActive
                ? 'bg-amber-500 text-white shadow-xs'
                : 'bg-amber-50 text-amber-600 group-hover:bg-amber-100 group-hover:text-amber-700'
            }`}>
              <Clock size={14} />
            </div>
          </div>
          <p className={`text-xl sm:text-2xl font-semibold tracking-tight mt-1 transition-colors ${
            isPendingActive ? 'text-amber-950' : 'text-slate-900 group-hover:text-amber-950'
          }`}>
            {stats.pending}
          </p>
          <div className={`flex items-center justify-between mt-2 pt-2 border-t text-xs font-semibold transition-colors ${
            isPendingActive
              ? 'border-amber-200/80 text-amber-900'
              : 'border-slate-100 group-hover:border-amber-100 text-amber-700 group-hover:text-amber-800'
          }`}>
            <span>Needs review</span>
            {isPendingActive ? (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-500 text-white text-xs font-semibold uppercase tracking-wider shadow-2xs">
                <Check size={10} strokeWidth={3} /> Active
              </span>
            ) : (
              <ChevronRight size={13} className="text-slate-300 group-hover:text-amber-600 group-hover:translate-x-0.5 transition-all" />
            )}
          </div>
        </button>

        {/* In Interview */}
        <button
          type="button"
          onClick={() => onKpiClick('interview')}
          aria-label="Filter by candidates in interview"
          aria-pressed={isInterviewActive}
          className={`relative text-left w-full p-3.5 sm:p-4 rounded-xl transition-all duration-200 cursor-pointer overflow-hidden group active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-purple-500 ${
            isInterviewActive
              ? 'bg-purple-50/90 border-2 border-purple-500 ring-2 ring-purple-500/20 shadow-sm hover:bg-purple-100/80 hover:border-purple-500'
              : 'bg-white border border-slate-200/90 shadow-xs hover:border-purple-300 hover:bg-purple-50/40 hover:shadow-sm'
          }`}
        >
          <div className="flex items-center justify-between mb-2">
            <span className={`text-xs sm:text-xs font-semibold uppercase tracking-wider truncate pr-1 transition-colors ${
              isInterviewActive ? 'text-purple-900 font-semibold' : 'text-purple-700 group-hover:text-purple-800'
            }`}>
              Interview
            </span>
            <div className={`p-1.5 rounded-lg transition-colors ${
              isInterviewActive
                ? 'bg-purple-600 text-white shadow-xs'
                : 'bg-purple-50 text-purple-600 group-hover:bg-purple-100 group-hover:text-purple-700'
            }`}>
              <Clock size={14} />
            </div>
          </div>
          <p className={`text-xl sm:text-2xl font-semibold tracking-tight mt-1 transition-colors ${
            isInterviewActive ? 'text-purple-950' : 'text-slate-900 group-hover:text-purple-950'
          }`}>
            {stats.interview}
          </p>
          <div className={`flex items-center justify-between mt-2 pt-2 border-t text-xs font-semibold transition-colors ${
            isInterviewActive
              ? 'border-purple-200/80 text-purple-900'
              : 'border-slate-100 group-hover:border-purple-100 text-purple-700 group-hover:text-purple-800'
          }`}>
            <span>In process</span>
            {isInterviewActive ? (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-purple-600 text-white text-xs font-semibold uppercase tracking-wider shadow-2xs">
                <Check size={10} strokeWidth={3} /> Active
              </span>
            ) : (
              <ChevronRight size={13} className="text-slate-300 group-hover:text-purple-600 group-hover:translate-x-0.5 transition-all" />
            )}
          </div>
        </button>

        {/* Accepted / Hired */}
        <button
          type="button"
          onClick={() => onKpiClick('accepted')}
          aria-label="Filter by accepted candidates"
          aria-pressed={isAcceptedActive}
          className={`relative text-left w-full p-3.5 sm:p-4 rounded-xl transition-all duration-200 cursor-pointer overflow-hidden group active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-teal-500 ${
            isAcceptedActive
              ? 'bg-teal-50/90 border-2 border-teal-500 ring-2 ring-teal-500/20 shadow-sm hover:bg-teal-100/80 hover:border-teal-500'
              : 'bg-white border border-slate-200/90 shadow-xs hover:border-teal-300 hover:bg-teal-50/40 hover:shadow-sm'
          }`}
        >
          <div className="flex items-center justify-between mb-2">
            <span className={`text-xs sm:text-xs font-semibold uppercase tracking-wider transition-colors ${
              isAcceptedActive ? 'text-teal-900 font-semibold' : 'text-teal-700 group-hover:text-teal-800'
            }`}>
              Accepted
            </span>
            <div className={`p-1.5 rounded-lg transition-colors ${
              isAcceptedActive
                ? 'bg-teal-600 text-white shadow-xs'
                : 'bg-teal-50 text-teal-600 group-hover:bg-teal-100 group-hover:text-teal-700'
            }`}>
              <CheckCircle2 size={14} />
            </div>
          </div>
          <p className={`text-xl sm:text-2xl font-semibold tracking-tight mt-1 transition-colors ${
            isAcceptedActive ? 'text-teal-950' : 'text-slate-900 group-hover:text-teal-950'
          }`}>
            {stats.accepted}
          </p>
          <div className={`flex items-center justify-between mt-2 pt-2 border-t text-xs font-semibold transition-colors ${
            isAcceptedActive
              ? 'border-teal-200/80 text-teal-900'
              : 'border-slate-100 group-hover:border-teal-100 text-teal-700 group-hover:text-teal-800'
          }`}>
            <span>Hired talent</span>
            {isAcceptedActive ? (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-teal-600 text-white text-xs font-semibold uppercase tracking-wider shadow-2xs">
                <Check size={10} strokeWidth={3} /> Active
              </span>
            ) : (
              <ChevronRight size={13} className="text-slate-300 group-hover:text-teal-600 group-hover:translate-x-0.5 transition-all" />
            )}
          </div>
        </button>

        {/* Archived */}
        <button
          type="button"
          onClick={() => onKpiClick('archived')}
          aria-label="Filter by archived applications"
          aria-pressed={isArchivedActive}
          className={`relative text-left w-full p-3.5 sm:p-4 rounded-xl transition-all duration-200 cursor-pointer overflow-hidden group active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-slate-600 col-span-2 sm:col-span-1 ${
            isArchivedActive
              ? 'bg-slate-100 border-2 border-slate-700 ring-2 ring-slate-700/20 shadow-sm hover:bg-slate-200/80 hover:border-slate-800'
              : 'bg-white border border-slate-200/90 shadow-xs hover:border-slate-400 hover:bg-slate-50/70 hover:shadow-sm'
          }`}
        >
          <div className="flex items-center justify-between mb-2">
            <span className={`text-xs sm:text-xs font-semibold uppercase tracking-wider transition-colors ${
              isArchivedActive ? 'text-slate-900 font-semibold' : 'text-slate-600 group-hover:text-slate-900'
            }`}>
              Archived
            </span>
            <div className={`p-1.5 rounded-lg transition-colors ${
              isArchivedActive
                ? 'bg-slate-800 text-white shadow-xs'
                : 'bg-slate-100 text-slate-600 group-hover:bg-slate-200 group-hover:text-slate-900'
            }`}>
              <Archive size={14} />
            </div>
          </div>
          <p className={`text-xl sm:text-2xl font-semibold tracking-tight mt-1 transition-colors ${
            isArchivedActive ? 'text-slate-950' : 'text-slate-900 group-hover:text-slate-950'
          }`}>
            {stats.archived}
          </p>
          <div className={`flex items-center justify-between mt-2 pt-2 border-t text-xs font-semibold transition-colors ${
            isArchivedActive
              ? 'border-slate-300 text-slate-900'
              : 'border-slate-100 group-hover:border-slate-200 text-slate-600 group-hover:text-slate-900'
          }`}>
            <span>Hidden records</span>
            {isArchivedActive ? (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-slate-800 text-white text-xs font-semibold uppercase tracking-wider shadow-2xs">
                <Check size={10} strokeWidth={3} /> Active
              </span>
            ) : (
              <ChevronRight size={13} className="text-slate-300 group-hover:text-slate-700 group-hover:translate-x-0.5 transition-all" />
            )}
          </div>
        </button>

      </div>
    </div>
  );
};

export default ScreeningHeader;
