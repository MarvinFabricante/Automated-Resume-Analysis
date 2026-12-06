import React, { useMemo, useState } from 'react';
import {
  Archive,
  Calendar,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Layers,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  useArchiveShortlistRosterMutation,
  useDeleteShortlistRosterMutation,
  useGetShortlistRostersQuery,
} from '../../../redux/api/apiSlice';

interface ShortlistRostersListProps {
  onOpenRoster: (roster: any) => void;
  onStartScreening: () => void;
}

const INITIAL_STAGE_CHIPS = 4;

interface StageChip {
  label: string;
  count: number;
  className: string;
}

const RosterCard: React.FC<{
  roster: any;
  onOpenRoster: (roster: any) => void;
  onToggleArchive: (e: React.MouseEvent, rosterId: number, currentlyArchived: boolean) => void;
  onDelete: (e: React.MouseEvent, rosterId: number, rosterName: string) => void;
}> = ({ roster, onOpenRoster, onToggleArchive, onDelete }) => {
  const [stagesExpanded, setStagesExpanded] = useState(false);

  const total = roster.total_candidates || 0;
  const shortlisted = roster.shortlisted_count ?? roster.stage_counts?.['Shortlisted'] ?? 0;
  const scheduled = roster.interview_scheduled_count ?? roster.stage_counts?.['Interview Scheduled'] ?? 0;
  const interviewed = roster.interviewed_count ?? roster.stage_counts?.['Interviewed'] ?? 0;
  const passed = roster.passed_count ?? roster.stage_counts?.['Passed initial interview'] ?? 0;
  const assessment = roster.assessment_count ?? roster.stage_counts?.['Assessment'] ?? 0;
  const finalInterview = roster.final_interview_count ?? roster.stage_counts?.['Final Interview'] ?? 0;
  const selected = roster.selected_count ?? roster.stage_counts?.['Selected'] ?? 0;
  const offer = roster.offer_count ?? 0;
  const notSelected = roster.not_selected_count ?? roster.stage_counts?.['Not selected'] ?? 0;
  const completedCount =
    interviewed + passed + assessment + finalInterview + selected + offer + notSelected;
  const progressPct = total > 0 ? Math.round((completedCount / total) * 100) : 0;
  const isArchived = Boolean(roster.is_archived);

  const stageChips: StageChip[] = [
    { label: 'Shortlisted', count: shortlisted, className: 'bg-slate-100 text-slate-700 border-slate-200/80' },
    { label: 'Scheduled', count: scheduled, className: 'bg-blue-50 text-blue-700 border-blue-200/80' },
    { label: 'Interviewed', count: interviewed, className: 'bg-amber-50 text-amber-800 border-amber-200/80' },
    ...(passed > 0
      ? [{ label: 'Passed Initial', count: passed, className: 'bg-teal-50 text-teal-700 border-teal-200/80' }]
      : []),
    ...(assessment > 0
      ? [{ label: 'Assessment', count: assessment, className: 'bg-indigo-50 text-indigo-700 border-indigo-200/80' }]
      : []),
    ...(finalInterview > 0
      ? [{ label: 'Final Interview', count: finalInterview, className: 'bg-violet-50 text-violet-700 border-violet-200/80' }]
      : []),
    ...(selected > 0
      ? [{ label: 'Selected', count: selected, className: 'bg-emerald-50 text-emerald-700 border-emerald-200/80' }]
      : []),
    ...(offer > 0
      ? [{ label: 'Job Offer', count: offer, className: 'bg-emerald-100 text-emerald-800 border-emerald-300/80' }]
      : []),
    ...(notSelected > 0
      ? [{ label: 'Not Selected', count: notSelected, className: 'bg-rose-50 text-rose-700 border-rose-200/80' }]
      : []),
  ];

  const hasExtraStages = stageChips.length > INITIAL_STAGE_CHIPS;
  const visibleStages = stagesExpanded ? stageChips : stageChips.slice(0, INITIAL_STAGE_CHIPS);
  const hiddenStageCount = Math.max(0, stageChips.length - INITIAL_STAGE_CHIPS);

  const createdDate = roster.created_at
    ? new Date(roster.created_at).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      })
    : '';

  return (
    <article
      onClick={() => onOpenRoster(roster)}
      className={`group bg-white rounded-2xl border shadow-[0_1px_3px_rgba(15,23,42,0.04)] hover:shadow-[0_10px_28px_-12px_rgba(15,23,42,0.12)] transition-all duration-200 cursor-pointer flex flex-col justify-between overflow-hidden ${
        isArchived
          ? 'border-dashed border-slate-300 opacity-90'
          : 'border-slate-200/85 hover:border-slate-300'
      }`}
    >
      <div
        className={`h-[3px] w-full transition-colors ${
          isArchived ? 'bg-slate-200' : 'bg-slate-100 group-hover:bg-violet-600'
        }`}
      />

      <div className="p-5 space-y-4 flex-1">
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1.5 min-w-0 flex-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[11px] font-semibold text-violet-700 bg-violet-50 px-2.5 py-0.5 rounded-full border border-violet-200/80">
                {roster.job_title}
              </span>
              {isArchived && (
                <span className="text-[11px] font-semibold text-slate-600 bg-slate-100 px-2 py-0.5 rounded-full border border-slate-200">
                  Archived
                </span>
              )}
            </div>
            <h3 className="text-base font-semibold text-slate-950 tracking-tight group-hover:text-violet-700 transition-colors leading-snug break-words">
              {roster.name}
            </h3>
          </div>

          <div className="shrink-0 rounded-xl bg-violet-50/80 border border-violet-200/70 px-3 py-1.5 text-center">
            <span className="block text-base font-bold text-violet-900 tabular-nums leading-none">
              {total}
            </span>
            <span className="block text-[10px] font-semibold text-violet-700 mt-0.5">
              {total === 1 ? 'Candidate' : 'Candidates'}
            </span>
          </div>
        </div>

        <p className="text-xs text-slate-500 leading-relaxed line-clamp-2">
          {roster.notes || `Candidate shortlist batch for ${roster.job_title}.`}
        </p>

        {/* Stage Counts (Expandable if many stages) */}
        <div className="space-y-1.5">
          <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Pipeline Breakdown
          </span>
          <div className="flex flex-wrap gap-1.5">
            {visibleStages.map((chip) => (
              <span
                key={chip.label}
                className={`text-[11px] font-semibold px-2 py-0.5 rounded-lg border tabular-nums ${chip.className}`}
              >
                {chip.label}: {chip.count}
              </span>
            ))}

            {hasExtraStages && (
              <button
                type="button"
                aria-expanded={stagesExpanded}
                onClick={(e) => {
                  e.stopPropagation();
                  setStagesExpanded((prev) => !prev);
                }}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                  stagesExpanded
                    ? 'bg-slate-800 text-white border-slate-800'
                    : 'bg-rose-50 hover:bg-rose-100 text-[#D10043] border-rose-200/80'
                }`}
              >
                <span>{stagesExpanded ? 'Show less' : `+${hiddenStageCount} more`}</span>
                {stagesExpanded ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
              </button>
            )}
          </div>
        </div>

        {/* Interview Progress Bar */}
        <div className="space-y-1.5 pt-1">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Interview Progress</span>
            <span className="text-slate-900 font-semibold tabular-nums">{progressPct}%</span>
          </div>
          <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
            <div
              className="bg-violet-600 h-full rounded-full transition-all duration-500"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      </div>

      {/* Footer */}
      <div className="px-5 py-3 bg-slate-50/75 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
        <div className="inline-flex items-center gap-1.5 tabular-nums">
          <Calendar size={13} className="text-slate-400" />
          <span>{createdDate}</span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={(e) => onToggleArchive(e, roster.id, isArchived)}
            title={isArchived ? 'Restore to active rosters' : 'Archive this roster'}
            className="p-1.5 text-slate-400 hover:text-violet-700 hover:bg-violet-50 rounded-lg transition-colors cursor-pointer"
          >
            {isArchived ? <RotateCcw size={14} /> : <Archive size={14} />}
          </button>

          <button
            type="button"
            onClick={(e) => onDelete(e, roster.id, roster.name)}
            title="Delete roster permanently"
            className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
          >
            <Trash2 size={14} />
          </button>

          <span className="inline-flex items-center gap-0.5 text-violet-700 font-semibold ml-1 group-hover:translate-x-0.5 transition-transform">
            <span>Open</span>
            <ChevronRight size={14} />
          </span>
        </div>
      </div>
    </article>
  );
};

const ShortlistRostersList: React.FC<ShortlistRostersListProps> = ({
  onOpenRoster,
  onStartScreening,
}) => {
  const { data: rosters = [], isLoading, refetch } = useGetShortlistRostersQuery();
  const [archiveRoster] = useArchiveShortlistRosterMutation();
  const [deleteRoster] = useDeleteShortlistRosterMutation();

  const [search, setSearch] = useState<string>('');
  const [positionFilter, setPositionFilter] = useState<string>('All');
  const [viewTab, setViewTab] = useState<'active' | 'archived'>('active');

  const positions = useMemo(() => {
    const list = rosters.map((r: any) => r.job_title).filter(Boolean);
    return ['All', ...Array.from(new Set(list))];
  }, [rosters]);

  const filteredRosters = useMemo(() => {
    return rosters.filter((r: any) => {
      const isArchived = Boolean(r.is_archived);
      if (viewTab === 'active' && isArchived) return false;
      if (viewTab === 'archived' && !isArchived) return false;

      const matchPos = positionFilter === 'All' || r.job_title === positionFilter;
      const matchSearch =
        !search.trim() ||
        (r.name || '').toLowerCase().includes(search.toLowerCase()) ||
        (r.job_title || '').toLowerCase().includes(search.toLowerCase());
      return matchPos && matchSearch;
    });
  }, [rosters, viewTab, positionFilter, search]);

  const [rosterConfirm, setRosterConfirm] = useState<{
    type: 'archive' | 'delete';
    rosterId: number;
    rosterName?: string;
    currentlyArchived?: boolean;
  } | null>(null);
  const [isExecutingConfirm, setIsExecutingConfirm] = useState(false);

  const handleToggleArchive = (e: React.MouseEvent, rosterId: number, currentlyArchived: boolean) => {
    e.stopPropagation();
    setRosterConfirm({
      type: 'archive',
      rosterId,
      currentlyArchived,
    });
  };

  const handleDelete = (e: React.MouseEvent, rosterId: number, rosterName: string) => {
    e.stopPropagation();
    setRosterConfirm({
      type: 'delete',
      rosterId,
      rosterName,
    });
  };

  const handleExecuteRosterConfirm = async () => {
    if (!rosterConfirm) return;
    setIsExecutingConfirm(true);
    try {
      if (rosterConfirm.type === 'archive') {
        await archiveRoster({
          rosterId: rosterConfirm.rosterId,
          archived: !rosterConfirm.currentlyArchived,
        }).unwrap();
      } else {
        await deleteRoster(rosterConfirm.rosterId).unwrap();
      }
      refetch();
      setRosterConfirm(null);
    } catch (err) {
      console.error('Failed to execute roster action:', err);
    } finally {
      setIsExecutingConfirm(false);
    }
  };

  const activeCount = rosters.filter((r: any) => !r.is_archived).length;
  const archivedCount = rosters.filter((r: any) => r.is_archived).length;
  const autoRemovedNotices = useMemo(() => {
    const notes: string[] = [];
    rosters.forEach((r: any) => {
      if (Array.isArray(r.auto_removed_withdrawn) && r.auto_removed_withdrawn.length > 0) {
        r.auto_removed_withdrawn.forEach((n: any) => {
          if (n?.message) notes.push(n.message);
        });
      } else if (r.cleanup_notice) {
        notes.push(r.cleanup_notice);
      }
    });
    return notes;
  }, [rosters]);

  return (
    <div className="space-y-5">
      {autoRemovedNotices.length > 0 && (
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-1">
          <p className="font-semibold">
            Withdrawn applicant(s) were automatically removed from shortlist rosters:
          </p>
          {autoRemovedNotices.map((msg, i) => (
            <p key={i} className="font-medium">
              {msg}
            </p>
          ))}
        </div>
      )}

      {/* Header & CTA */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-xl sm:text-2xl font-semibold text-slate-950 tracking-tight">
              Shortlist Rosters
            </h2>
            <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-violet-50 text-violet-700 border border-violet-200">
              {activeCount} Active
            </span>
          </div>
          <p className="text-sm text-slate-500 mt-1">
            Manage batches of shortlisted candidates through initial interviews, assessments, and final decisions.
          </p>
        </div>

        <button
          type="button"
          onClick={onStartScreening}
          className="w-full sm:w-auto h-10 px-4 bg-[#D10043] hover:bg-[#b5003a] text-white text-xs sm:text-sm font-semibold rounded-xl shadow-sm shadow-[#D10043]/20 transition-colors inline-flex items-center justify-center gap-2 cursor-pointer shrink-0 whitespace-nowrap"
        >
          <Sparkles size={14} />
          <span>New Shortlist Screening</span>
        </button>
      </div>

      {/* Filter Toolbar */}
      <div className="bg-white rounded-2xl border border-slate-200/85 shadow-[0_1px_3px_rgba(15,23,42,0.04)] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center bg-slate-100/90 p-1 rounded-xl border border-slate-200/60 overflow-x-auto max-w-full sm:inline-flex sm:self-start">
          <button
            type="button"
            onClick={() => setViewTab('active')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer whitespace-nowrap ${
              viewTab === 'active'
                ? 'bg-white text-slate-900 shadow-2xs ring-1 ring-slate-200/70'
                : 'text-slate-500 hover:text-slate-900'
            }`}
          >
            Active Rosters ({activeCount})
          </button>
          <button
            type="button"
            onClick={() => setViewTab('archived')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap ${
              viewTab === 'archived'
                ? 'bg-white text-violet-700 shadow-2xs ring-1 ring-slate-200/70'
                : 'text-slate-500 hover:text-slate-900'
            }`}
          >
            <Archive size={12} />
            <span>Archived ({archivedCount})</span>
          </button>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 flex-1 lg:max-w-xl">
          <div className="relative flex-1">
            <Search
              size={15}
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search roster name or job title..."
              className="w-full h-10 pl-10 pr-9 bg-slate-50/70 border border-slate-200 rounded-xl text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#D10043] focus:ring-3 focus:ring-[#D10043]/10 transition-all"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Clear search"
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X size={14} />
              </button>
            )}
          </div>

          <div className="relative sm:w-56">
            <select
              aria-label="Filter rosters by position"
              value={positionFilter}
              onChange={(e) => setPositionFilter(e.target.value)}
              className="w-full h-10 pl-3.5 pr-9 bg-slate-50/70 hover:bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium text-slate-700 focus:outline-none focus:bg-white focus:border-[#D10043] appearance-none cursor-pointer"
            >
              {positions.map((p: any) => (
                <option key={p} value={p}>
                  {p === 'All' ? 'All Positions' : p}
                </option>
              ))}
            </select>
            <ChevronDown
              size={15}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
            />
          </div>
        </div>
      </div>

      {/* Rosters Content */}
      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="bg-white rounded-2xl border border-slate-200/85 p-5 animate-pulse space-y-4"
            >
              <div className="h-5 w-40 bg-slate-200 rounded-md" />
              <div className="h-3.5 w-full bg-slate-100 rounded-md" />
              <div className="h-2 w-full bg-slate-100 rounded-full" />
            </div>
          ))}
        </div>
      ) : filteredRosters.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200/85 shadow-[0_1px_3px_rgba(15,23,42,0.04)] p-6 sm:p-12 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
            <Layers size={24} />
          </div>
          <h3 className="text-base font-semibold text-slate-900">
            {viewTab === 'archived' ? 'No Archived Rosters' : 'No Shortlist Rosters Found'}
          </h3>
          <p className="text-sm text-slate-500 max-w-md mx-auto leading-relaxed">
            {search.trim() || positionFilter !== 'All'
              ? 'No rosters match your current filters. Try adjusting your search keywords or position filter.'
              : viewTab === 'archived'
                ? 'Archived rosters will appear here when you archive completed hiring pipelines.'
                : 'You have not created any shortlist rosters yet. Start a screening session to build your first roster.'}
          </p>
          {viewTab === 'active' && (
            <button
              type="button"
              onClick={onStartScreening}
              className="mt-2 h-10 px-5 bg-[#D10043] hover:bg-[#b5003a] text-white text-xs sm:text-sm font-semibold rounded-xl transition-colors cursor-pointer"
            >
              Start Screening
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {filteredRosters.map((roster: any) => (
            <RosterCard
              key={roster.id}
              roster={roster}
              onOpenRoster={onOpenRoster}
              onToggleArchive={handleToggleArchive}
              onDelete={handleDelete}
            />
          ))}
        </div>
      )}

      {/* Confirmation Modal */}
      {rosterConfirm && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => {
            if (!isExecutingConfirm) setRosterConfirm(null);
          }}
        >
          <div
            className="bg-white rounded-2xl shadow-xl border border-slate-200 max-w-md w-full p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3.5">
              <div
                className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${
                  rosterConfirm.type === 'delete'
                    ? 'bg-rose-50 border-rose-200 text-rose-600'
                    : 'bg-violet-50 border-violet-200 text-violet-700'
                }`}
              >
                {rosterConfirm.type === 'delete' ? (
                  <Trash2 size={18} />
                ) : rosterConfirm.currentlyArchived ? (
                  <RotateCcw size={18} />
                ) : (
                  <Archive size={18} />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="text-base font-semibold text-slate-950">
                  {rosterConfirm.type === 'delete'
                    ? 'Delete Shortlist Roster?'
                    : rosterConfirm.currentlyArchived
                      ? 'Restore Shortlist Roster?'
                      : 'Archive Shortlist Roster?'}
                </h3>
                <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
                  {rosterConfirm.type === 'delete' ? (
                    <>
                      Are you sure you want to permanently delete{' '}
                      <span className="font-semibold text-slate-900">
                        &ldquo;{rosterConfirm.rosterName}&rdquo;
                      </span>
                      ? Candidates not in another roster for this position will return to Under Review status.
                    </>
                  ) : rosterConfirm.currentlyArchived ? (
                    'Are you sure you want to restore this shortlist roster back to active rosters?'
                  ) : (
                    'Are you sure you want to archive this shortlist roster?'
                  )}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
              <button
                type="button"
                disabled={isExecutingConfirm}
                onClick={() => setRosterConfirm(null)}
                className="h-9 px-4 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs sm:text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isExecutingConfirm}
                onClick={handleExecuteRosterConfirm}
                className={`h-9 px-4 rounded-xl text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
                  rosterConfirm.type === 'delete'
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-violet-700 hover:bg-violet-800'
                }`}
              >
                {isExecutingConfirm
                  ? 'Processing...'
                  : rosterConfirm.type === 'delete'
                    ? 'Delete Roster'
                    : rosterConfirm.currentlyArchived
                      ? 'Restore Roster'
                      : 'Archive Roster'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ShortlistRostersList;
