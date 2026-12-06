import React, { useRef } from 'react';
import {
  Archive,
  ArrowUpDown,
  Briefcase,
  ChevronDown,
  Eye,
  Filter,
  RotateCcw,
  Search,
  Sparkles,
  User,
  Users,
  X,
} from 'lucide-react';
import PortalDropdown from '../../common/PortalDropdown';

export interface JobOption {
  title: string;
  count?: number;
}

export interface SuggestionItem {
  type?: 'job' | 'candidate';
  name: string;
  email?: string;
  role?: string;
  score?: number;
}

interface SearchAndFilterProps {
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  statusFilter: string;
  setStatusFilter: (filter: string) => void;
  jobFilter: string;
  setJobFilter: (filter: string) => void;
  jobOptions?: (string | JobOption)[];
  scoreFilter?: string;
  setScoreFilter: (filter: string) => void;
  sortBy?: string;
  setSortBy: (sort: string) => void;
  showSuggestions?: boolean;
  setShowSuggestions: (show: boolean) => void;
  suggestions?: (string | SuggestionItem)[];
  onResetFilters: () => void;
  isFiltered?: boolean;
  includeArchived?: boolean;
  setIncludeArchived?: (val: boolean) => void;
  archivedCount?: number;
  hiddenArchivedMatchCount?: number;
}

const SearchAndFilter: React.FC<SearchAndFilterProps> = ({
  searchQuery,
  setSearchQuery,
  statusFilter,
  setStatusFilter,
  jobFilter,
  setJobFilter,
  jobOptions = [],
  scoreFilter = 'All Scores',
  setScoreFilter,
  sortBy = 'match_desc',
  setSortBy,
  showSuggestions = false,
  setShowSuggestions,
  suggestions = [],
  onResetFilters,
  isFiltered = false,
  includeArchived = false,
  setIncludeArchived,
  archivedCount = 0,
  hiddenArchivedMatchCount = 0,
}) => {
  const searchBoxRef = useRef<HTMLDivElement>(null);

  const isJobActive = jobFilter !== 'All Jobs';
  const isStatusActive = statusFilter !== 'All Status';
  const isScoreActive = scoreFilter !== 'All Scores';
  const isSortActive = sortBy !== 'match_desc';
  const isSearchActive = Boolean(searchQuery.trim());
  const isArchiveIncluded =
    includeArchived || statusFilter === 'Archived' || statusFilter === 'All With Archived';

  return (
    <div className="bg-white rounded-2xl border border-slate-200/85 shadow-[0_1px_3px_rgba(15,23,42,0.04)] p-4 sm:p-5 mb-6 space-y-4">
      {/* Top Row: Omnisearch Input + Calm Archive Controls */}
      <div className="flex flex-col lg:flex-row items-stretch lg:items-center gap-3">
        {/* Omnisearch */}
        <div className="relative flex-1 min-w-0" ref={searchBoxRef}>
          <label htmlFor="screening-omnisearch" className="sr-only">
            Search candidates
          </label>
          <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none z-10">
            <Search className="h-4 w-4 text-slate-400" />
          </div>

          <input
            id="screening-omnisearch"
            type="text"
            placeholder="Search by candidate name, position, skill, email, or school..."
            className="w-full h-10 pl-10 pr-9 bg-slate-50/70 border border-slate-200 rounded-xl text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[#D10043] focus:bg-white focus:ring-3 focus:ring-[#D10043]/10 transition-all relative z-10"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setShowSuggestions(true);
            }}
            onFocus={() => setShowSuggestions(true)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setShowSuggestions(false);
            }}
          />

          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-slate-400 hover:text-slate-700 z-20 cursor-pointer"
              title="Clear search query"
              aria-label="Clear search query"
            >
              <X className="h-4 w-4" />
            </button>
          )}

          {/* Portal Suggestion Dropdown */}
          {(() => {
            const normalized = suggestions.map((item) =>
              typeof item === 'string' ? { type: 'candidate' as const, name: item } : item
            );
            const jobSuggestions = normalized.filter((item) => item.type === 'job');
            const candidateSuggestions = normalized.filter((item) => item.type !== 'job');

            return (
              <PortalDropdown
                isOpen={showSuggestions && suggestions.length > 0}
                onClose={() => setShowSuggestions(false)}
                anchorRef={searchBoxRef}
                align="left"
                matchAnchorWidth
                maxWidth={680}
                maxHeight={320}
                className="rounded-xl divide-y divide-slate-100 py-0"
                ariaLabel="Search suggestions"
              >
                {jobSuggestions.length > 0 && (
                  <div className="py-1.5">
                    <div className="px-4 py-1 text-[11px] font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                      <Briefcase className="h-3 w-3 text-blue-500" />
                      <span>Positions ({jobSuggestions.length})</span>
                    </div>
                    <ul>
                      {jobSuggestions.map((item, idx) => (
                        <li
                          key={`job-${idx}`}
                          className="px-4 py-2 hover:bg-slate-50 hover:text-[#D10043] cursor-pointer text-sm font-medium transition-colors flex items-center justify-between gap-2 text-slate-700"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            setJobFilter(item.name);
                            setSearchQuery('');
                            setShowSuggestions(false);
                          }}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <Briefcase className="h-3.5 w-3.5 text-blue-500 shrink-0" />
                            <span className="truncate">{item.name}</span>
                          </div>
                          {item.role && (
                            <span className="text-xs font-medium text-blue-700 bg-blue-50 border border-blue-100 px-2 py-0.5 rounded-full shrink-0">
                              {item.role}
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {candidateSuggestions.length > 0 && (
                  <div className="py-1.5">
                    <div className="px-4 py-1 text-[11px] font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                      <Users className="h-3 w-3 text-[#D10043]" />
                      <span>Candidates ({candidateSuggestions.length})</span>
                    </div>
                    <ul>
                      {candidateSuggestions.map((item, idx) => {
                        const subtext = `${item.role || ''}${item.score ? ` · ${item.score}% Match` : ''}`.trim();
                        return (
                          <li
                            key={`cand-${idx}`}
                            className="px-4 py-2 hover:bg-slate-50 hover:text-[#D10043] cursor-pointer text-sm font-medium transition-colors flex items-center justify-between gap-2 text-slate-700"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              setSearchQuery(item.name);
                              setShowSuggestions(false);
                            }}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <User className="h-3.5 w-3.5 text-[#D10043] shrink-0" />
                              <span className="truncate">{item.name}</span>
                            </div>
                            {subtext && (
                              <span className="text-xs font-normal text-slate-400 shrink-0">
                                {subtext}
                              </span>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}
              </PortalDropdown>
            );
          })()}
        </div>

        {/* Calm Archive Visibility Controls */}
        <div className="grid grid-cols-1 min-[380px]:grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full lg:w-auto shrink-0">
          <button
            type="button"
            onClick={() => {
              if (statusFilter === 'Archived') {
                setStatusFilter('All Status');
                if (setIncludeArchived) setIncludeArchived(false);
              } else if (setIncludeArchived) {
                setIncludeArchived(!includeArchived);
              }
            }}
            aria-pressed={isArchiveIncluded}
            className={`h-10 inline-flex items-center justify-center gap-2 px-3.5 rounded-xl text-xs font-semibold transition-colors border cursor-pointer whitespace-nowrap ${
              isArchiveIncluded
                ? 'bg-amber-50 text-amber-800 border-amber-300'
                : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-200 hover:border-slate-300'
            }`}
            title="Include archived candidates alongside active ones"
          >
            <Archive
              size={14}
              className={isArchiveIncluded ? 'text-amber-600' : 'text-slate-500'}
            />
            <span>
              {includeArchived
                ? 'Archived Included'
                : statusFilter === 'Archived'
                  ? 'Viewing Archived'
                  : 'Include Archived'}
            </span>
            {archivedCount > 0 && (
              <span
                className={`px-1.5 py-0.5 rounded-md text-[11px] font-semibold tabular-nums leading-none ${
                  isArchiveIncluded
                    ? 'bg-amber-200/80 text-amber-900'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                {archivedCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              if (statusFilter === 'Archived') {
                setStatusFilter('All Status');
              } else {
                setStatusFilter('Archived');
              }
            }}
            aria-pressed={statusFilter === 'Archived'}
            className={`h-10 inline-flex items-center justify-center gap-1.5 px-3.5 rounded-xl text-xs font-semibold transition-colors border cursor-pointer whitespace-nowrap ${
              statusFilter === 'Archived'
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
            }`}
            title="Show archived applications only"
          >
            <span>{statusFilter === 'Archived' ? 'Exit Archived' : 'Archived Only'}</span>
          </button>
        </div>
      </div>

      {/* Dynamic Notice when Search Matches Hidden Archived Applications */}
      {hiddenArchivedMatchCount > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-4 py-3 bg-amber-50/80 border border-amber-200/80 rounded-xl text-xs text-amber-900">
          <div className="flex items-center gap-2.5">
            <div className="p-1.5 bg-amber-100 rounded-lg text-amber-700 shrink-0">
              <Archive size={14} />
            </div>
            <p className="leading-relaxed">
              <strong className="font-semibold">Archived match found:</strong>{' '}
              <strong>{hiddenArchivedMatchCount}</strong> archived application(s) match your current search.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setIncludeArchived && setIncludeArchived(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-semibold transition-colors cursor-pointer self-start sm:self-auto whitespace-nowrap"
          >
            <Eye size={12} />
            <span>Include Archived</span>
          </button>
        </div>
      )}

      {/* Bottom Controls Row: 4 Clearly Labeled Filter Dropdowns */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        {/* 1. Position Filter */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label
              htmlFor="screening-position-filter"
              className="text-[11px] font-semibold uppercase tracking-wider text-slate-500"
            >
              Position
            </label>
            {isJobActive && <span className="w-1.5 h-1.5 rounded-full bg-[#D10043]" />}
          </div>
          <div className="relative">
            <Filter
              className={`h-3.5 w-3.5 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none ${
                isJobActive ? 'text-[#D10043]' : 'text-slate-400'
              }`}
            />
            <select
              id="screening-position-filter"
              data-testid="screening-position-filter"
              className={`w-full h-10 border pl-9 pr-9 rounded-xl text-sm font-medium focus:outline-none focus:border-[#D10043] focus:bg-white focus:ring-3 focus:ring-[#D10043]/10 transition-all cursor-pointer appearance-none ${
                isJobActive
                  ? 'bg-rose-50/40 border-rose-200 text-[#D10043]'
                  : 'bg-slate-50/70 hover:bg-slate-50 border-slate-200 text-slate-700'
              }`}
              value={jobFilter}
              onChange={(e) => setJobFilter(e.target.value)}
            >
              <option value="All Jobs">All Positions</option>
              {jobOptions.map((opt, idx) => {
                const title = typeof opt === 'string' ? opt : opt.title;
                const count = typeof opt === 'object' ? opt.count : null;
                if (!title || title === 'All Jobs') return null;
                return (
                  <option key={idx} value={title}>
                    {title} {count !== null ? `(${count})` : ''}
                  </option>
                );
              })}
            </select>
            <ChevronDown
              size={15}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
            />
          </div>
        </div>

        {/* 2. Application Status Filter */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label
              htmlFor="screening-status-filter"
              className="text-[11px] font-semibold uppercase tracking-wider text-slate-500"
            >
              Application Status
            </label>
            {isStatusActive && <span className="w-1.5 h-1.5 rounded-full bg-[#D10043]" />}
          </div>
          <div className="relative">
            <Filter
              className={`h-3.5 w-3.5 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none ${
                isStatusActive ? 'text-[#D10043]' : 'text-slate-400'
              }`}
            />
            <select
              id="screening-status-filter"
              data-testid="screening-status-filter"
              className={`w-full h-10 border pl-9 pr-9 rounded-xl text-sm font-medium focus:outline-none focus:border-[#D10043] focus:bg-white focus:ring-3 focus:ring-[#D10043]/10 transition-all cursor-pointer appearance-none ${
                isStatusActive
                  ? 'bg-rose-50/40 border-rose-200 text-[#D10043]'
                  : 'bg-slate-50/70 hover:bg-slate-50 border-slate-200 text-slate-700'
              }`}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="All Status">All Active Statuses</option>
              <option value="All With Archived">All (Include Archived &amp; Withdrawn)</option>
              <option value="Submitted">Submitted</option>
              <option value="Under Review">Under Review</option>
              <option value="Shortlisted">Shortlisted</option>
              <option value="Interview Scheduled">Interview Scheduled</option>
              <option value="Interviewed">Interviewed</option>
              <option value="Passed initial interview">Passed Initial Interview</option>
              <option value="Not Selected">Not Selected</option>
              <option value="Withdrawn">Withdrawn</option>
              <option value="Archived">
                Archived Only {archivedCount > 0 ? `(${archivedCount})` : ''}
              </option>
            </select>
            <ChevronDown
              size={15}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
            />
          </div>
        </div>

        {/* 3. AI Match Score & Eligibility */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label
              htmlFor="screening-score-filter"
              className="text-[11px] font-semibold uppercase tracking-wider text-slate-500"
            >
              AI Match &amp; Eligibility
            </label>
            {isScoreActive && <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />}
          </div>
          <div className="relative">
            <Sparkles
              className={`h-3.5 w-3.5 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none ${
                isScoreActive ? 'text-emerald-600' : 'text-slate-400'
              }`}
            />
            <select
              id="screening-score-filter"
              data-testid="screening-score-filter"
              className={`w-full h-10 border pl-9 pr-9 rounded-xl text-sm font-medium focus:outline-none focus:border-[#D10043] focus:bg-white focus:ring-3 focus:ring-[#D10043]/10 transition-all cursor-pointer appearance-none ${
                isScoreActive
                  ? 'bg-emerald-50/40 border-emerald-200 text-emerald-800'
                  : 'bg-slate-50/70 hover:bg-slate-50 border-slate-200 text-slate-700'
              }`}
              value={scoreFilter}
              onChange={(e) => setScoreFilter(e.target.value)}
            >
              <option value="All Scores">All Scores &amp; Eligibility</option>
              <option value="Below Minimum">Below minimum (chose to proceed)</option>
              <option value="Met Minimum">Met minimum threshold</option>
              <option value="90+">Top Match (90% – 100%)</option>
              <option value="80+">Strong Fit (80% – 100%)</option>
              <option value="60-79">Moderate Fit (60% – 79%)</option>
              <option value="<60">Low Fit (Below 60%)</option>
            </select>
            <ChevronDown
              size={15}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
            />
          </div>
        </div>

        {/* 4. Sort Order */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label
              htmlFor="screening-sort-select"
              className="text-[11px] font-semibold uppercase tracking-wider text-slate-500"
            >
              Sort Order
            </label>
            {isSortActive && <span className="w-1.5 h-1.5 rounded-full bg-violet-500" />}
          </div>
          <div className="relative">
            <ArrowUpDown
              className={`h-3.5 w-3.5 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none ${
                isSortActive ? 'text-violet-600' : 'text-slate-400'
              }`}
            />
            <select
              id="screening-sort-select"
              data-testid="screening-sort-select"
              className={`w-full h-10 border pl-9 pr-9 rounded-xl text-sm font-medium focus:outline-none focus:border-[#D10043] focus:bg-white focus:ring-3 focus:ring-[#D10043]/10 transition-all cursor-pointer appearance-none ${
                isSortActive
                  ? 'bg-violet-50/40 border-violet-200 text-violet-800'
                  : 'bg-slate-50/70 hover:bg-slate-50 border-slate-200 text-slate-700'
              }`}
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
            >
              <option value="match_desc">Match Score: High to Low</option>
              <option value="match_asc">Match Score: Low to High</option>
              <option value="date_desc">Applied Date: Newest First</option>
              <option value="date_asc">Applied Date: Oldest First</option>
              <option value="name_asc">Name: A to Z</option>
              <option value="name_desc">Name: Z to A</option>
            </select>
            <ChevronDown
              size={15}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
            />
          </div>
        </div>
      </div>

      {/* Active Filter Chips & Reset */}
      {isFiltered && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mr-1">
              Active Filters:
            </span>

            {isSearchActive && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-slate-100 text-slate-800 rounded-lg text-xs font-medium border border-slate-200">
                <span>Search: &ldquo;{searchQuery}&rdquo;</span>
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="text-slate-500 hover:text-[#D10043] cursor-pointer"
                  aria-label="Remove search filter"
                >
                  <X size={12} />
                </button>
              </span>
            )}

            {isJobActive && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-rose-50 text-[#D10043] rounded-lg text-xs font-medium border border-rose-200/80">
                <span>Position: {jobFilter}</span>
                <button
                  type="button"
                  onClick={() => setJobFilter('All Jobs')}
                  className="hover:text-rose-800 cursor-pointer"
                  aria-label="Remove position filter"
                >
                  <X size={12} />
                </button>
              </span>
            )}

            {isStatusActive && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-violet-50 text-violet-700 rounded-lg text-xs font-medium border border-violet-200/80">
                <span>Status: {statusFilter}</span>
                <button
                  type="button"
                  onClick={() => setStatusFilter('All Status')}
                  className="hover:text-violet-900 cursor-pointer"
                  aria-label="Remove status filter"
                >
                  <X size={12} />
                </button>
              </span>
            )}

            {isScoreActive && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-emerald-50 text-emerald-700 rounded-lg text-xs font-medium border border-emerald-200/80">
                <span>Score: {scoreFilter}</span>
                <button
                  type="button"
                  onClick={() => setScoreFilter('All Scores')}
                  className="hover:text-emerald-900 cursor-pointer"
                  aria-label="Remove score filter"
                >
                  <X size={12} />
                </button>
              </span>
            )}

            {includeArchived && statusFilter !== 'Archived' && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-amber-50 text-amber-800 rounded-lg text-xs font-medium border border-amber-200/80">
                <span>Including Archived</span>
                <button
                  type="button"
                  onClick={() => setIncludeArchived && setIncludeArchived(false)}
                  className="hover:text-amber-950 cursor-pointer"
                  aria-label="Hide archived"
                >
                  <X size={12} />
                </button>
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={onResetFilters}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-[#D10043] hover:text-[#b00038] hover:bg-rose-50 rounded-lg transition-colors cursor-pointer ml-auto shrink-0"
          >
            <RotateCcw size={12} />
            <span>Reset All</span>
          </button>
        </div>
      )}
    </div>
  );
};

export default SearchAndFilter;
