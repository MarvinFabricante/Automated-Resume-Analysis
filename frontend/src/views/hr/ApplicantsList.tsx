import { portalPageClassName } from '@/styles/portal';
import React, { useState, useMemo } from 'react';
import { Helmet } from 'react-helmet-async';
import { useNavigate } from '@/utils/navigation';
import Header from '../../components/layout/Header';
import Sidebar from '../../components/layout/Sidebar';
import { useGetApplicationsQuery, useGetJobsQuery } from '../../redux/api/apiSlice';
import { getCandidateSearchRank } from '../../utils/jobSearch';
import {
  isPassedStatus,
  isActiveApplicationStatus,
  getStatusBadgeMeta,
} from '../../utils/applicationTracker';
import HelpTooltip from '../../components/common/HelpTooltip';
import {
  Users,
  Search,
  Filter,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Briefcase,
  FileText,
  Calendar,
  Sparkles,
  Inbox,
  UserCheck,
  Building2,
  Clock,
  Layers,
  CheckCircle2
} from 'lucide-react';

interface ApplicantPosition {
  id: number;
  job_id: number;
  job_title: string;
  department?: string;
  status: string;
  match_score?: number | null;
  applied_date: string;
  source: string;
  import_origin?: string;
}

interface GroupedApplicant {
  userId?: number;
  email: string;
  allEmails: string[];
  name: string;
  phone?: string;
  positions: ApplicantPosition[];
  latestStatus: string;
  primaryMatchScore: number | null;
  latestAppliedDate: string;
  source: string;
  import_origin?: string;
}

const ITEMS_PER_PAGE = 12;

/**
 * Select the primary application row to display/sort for an applicant
 * given the active position and status filters.
 */
function selectPrimaryPosition(
  positions: ApplicantPosition[],
  selectedPosition: string,
  selectedStatus: string
): ApplicantPosition | undefined {
  if (!positions || positions.length === 0) return undefined;

  let candidates = positions;
  if (selectedPosition !== 'ALL') {
    const target = selectedPosition.toLowerCase();
    const matchedPos = candidates.filter((p) => (p.job_title || '').toLowerCase() === target);
    if (matchedPos.length > 0) {
      candidates = matchedPos;
    }
  }

  if (selectedStatus !== 'ALL') {
    const matchedStatus = candidates.filter((p) => getStatusBadgeMeta(p.status).label === selectedStatus);
    if (matchedStatus.length > 0) {
      candidates = matchedStatus;
    }
    return candidates[0];
  }

  const active = candidates.find((p) => isActiveApplicationStatus(p.status));
  if (active) return active;

  const nonArchived = candidates.find((p) => {
    const label = getStatusBadgeMeta(p.status).label;
    return label !== 'Archived' && label !== 'Withdrawn';
  });
  if (nonArchived) return nonArchived;

  return candidates[0];
}

const ApplicantsList: React.FC = () => {
  const navigate = useNavigate();
  const { data: rawApps = [], isLoading: isLoadingApps } = useGetApplicationsQuery();
  const { data: rawJobs = [] } = useGetJobsQuery();

  const [search, setSearch] = useState<string>('');
  const [selectedPosition, setSelectedPosition] = useState<string>('ALL');
  const [selectedStatus, setSelectedStatus] = useState<string>('ALL');
  const [selectedSource, setSelectedSource] = useState<string>('ALL');
  const [sortBy, setSortBy] = useState<'date_desc' | 'date_asc' | 'score_desc' | 'name_asc'>('date_desc');
  const [currentPage, setCurrentPage] = useState<number>(1);

  // Group applications by authenticated user_id first (falling back to email) so one person is never duplicated when emails differ
  const applicants: GroupedApplicant[] = useMemo(() => {
    if (!Array.isArray(rawApps)) return [];

    const map = new Map<string, GroupedApplicant>();

    rawApps.forEach((app: any) => {
      const contactEmail = (app.contact_email || app.candidate_email || app.email || '').toLowerCase().trim();
      const resumeEmail = (app.resume_email || '').toLowerCase().trim();
      const uid = app.user_id ?? app.applicant_id;
      const personKey = uid ? `uid_${uid}` : contactEmail;
      if (!personKey) return;

      const appEmails = Array.from(
        new Set([contactEmail, (app.candidate_email || '').toLowerCase().trim(), resumeEmail].filter(Boolean))
      );

      const appDate = app.created_at || '';
      const rawScore = app.match_score ?? app.matchScore;
      const appScore =
        rawScore !== null && rawScore !== undefined && rawScore !== '' && !Number.isNaN(Number(rawScore))
          ? Number(rawScore)
          : null;
      const resolvedJobTitle =
        app.applied_job_title || app.job?.job_title || app.job_title || 'General Position';
      const appSource = app.source || 'Online';
      const appOrigin = app.import_origin;

      if (!map.has(personKey)) {
        map.set(personKey, {
          userId: uid ? Number(uid) : undefined,
          email: contactEmail || resumeEmail,
          allEmails: appEmails,
          name: app.candidate_name || contactEmail,
          phone: app.phone,
          positions: [
            {
              id: app.id,
              job_id: app.job_id,
              job_title: resolvedJobTitle,
              department: app.job?.department,
              status: app.status || 'Submitted',
              match_score: appScore,
              applied_date: appDate,
              source: appSource,
              import_origin: appOrigin,
            },
          ],
          latestStatus: app.status || 'Submitted',
          primaryMatchScore: appScore,
          latestAppliedDate: appDate,
          source: appSource,
          import_origin: appOrigin,
        });
      } else {
        const existing = map.get(personKey)!;
        existing.positions.push({
          id: app.id,
          job_id: app.job_id,
          job_title: resolvedJobTitle,
          department: app.job?.department,
          status: app.status || 'Submitted',
          match_score: appScore,
          applied_date: appDate,
          source: appSource,
          import_origin: appOrigin,
        });
        appEmails.forEach((em) => {
          if (em && !existing.allEmails.includes(em)) {
            existing.allEmails.push(em);
          }
        });

        // Keep positions ordered newest-first so positions[0] is always the latest application
        existing.positions.sort(
          (a, b) => (b.applied_date || '').localeCompare(a.applied_date || '') || b.id - a.id
        );

        // Keep contact identity aligned with the newest application
        if (appDate > existing.latestAppliedDate) {
          existing.latestAppliedDate = appDate;
          if (contactEmail) {
            existing.email = contactEmail;
          }
          if (app.candidate_name) {
            existing.name = app.candidate_name;
          }
        }
        if (!existing.name || existing.name === existing.email) {
          existing.name = app.candidate_name || existing.email;
        }
      }
    });

    const grouped = Array.from(map.values());
    grouped.forEach((applicant) => {
      const defaultPrimary = selectPrimaryPosition(applicant.positions, 'ALL', 'ALL');
      if (defaultPrimary) {
        applicant.latestStatus = defaultPrimary.status || applicant.latestStatus;
        applicant.primaryMatchScore = defaultPrimary.match_score ?? null;
        applicant.latestAppliedDate = defaultPrimary.applied_date || applicant.latestAppliedDate;
      }
    });

    return grouped;
  }, [rawApps]);

  // Unique positions for filter dropdown
  const uniquePositions = useMemo(() => {
    const set = new Set<string>();
    applicants.forEach((a) => {
      a.positions.forEach((p) => {
        if (p.job_title) set.add(p.job_title);
      });
    });
    return Array.from(set).sort();
  }, [applicants]);

  // Filtering & Sorting
  const filteredApplicants = useMemo(() => {
    const trimmedSearch = search.trim();
    return applicants
      .filter((applicant) => {
        // Search filter (matches across name, job title, and any of the applicant's emails)
        let matchSearch = true;
        if (trimmedSearch) {
          const emailsToCheck = applicant.allEmails.length > 0 ? applicant.allEmails : [applicant.email];
          matchSearch = emailsToCheck.some(
            (em) =>
              getCandidateSearchRank(
                {
                  name: applicant.name,
                  email: em,
                  job_title: applicant.positions.map((p) => p.job_title).join(' '),
                },
                trimmedSearch
              ) !== null
          );
        }

        // Position filter
        const matchPosition =
          selectedPosition === 'ALL' ||
          applicant.positions.some((p) => p.job_title.toLowerCase() === selectedPosition.toLowerCase());

        // Status filter
        const matchStatus =
          selectedStatus === 'ALL' ||
          applicant.positions.some((p) => getStatusBadgeMeta(p.status).label === selectedStatus);

        // Source filter
        const matchSource =
          selectedSource === 'ALL' ||
          (selectedSource === 'Online' && (applicant.source || '').toLowerCase().includes('online')) ||
          (selectedSource === 'Imported' && !(applicant.source || '').toLowerCase().includes('online'));

        return matchSearch && matchPosition && matchStatus && matchSource;
      })
      .sort((a, b) => {
        const posA = selectPrimaryPosition(a.positions, selectedPosition, selectedStatus);
        const posB = selectPrimaryPosition(b.positions, selectedPosition, selectedStatus);
        if (sortBy === 'score_desc') {
          const scoreA =
            posA?.match_score !== null && posA?.match_score !== undefined
              ? Math.round(posA.match_score)
              : -1;
          const scoreB =
            posB?.match_score !== null && posB?.match_score !== undefined
              ? Math.round(posB.match_score)
              : -1;
          return scoreB - scoreA;
        }
        if (sortBy === 'name_asc') {
          return a.name.localeCompare(b.name);
        }
        const dateA = posA?.applied_date || a.latestAppliedDate || '';
        const dateB = posB?.applied_date || b.latestAppliedDate || '';
        if (sortBy === 'date_asc') {
          return dateA.localeCompare(dateB);
        }
        // default: date_desc
        return dateB.localeCompare(dateA);
      });
  }, [applicants, search, selectedPosition, selectedStatus, selectedSource, sortBy]);

  // Pagination
  const totalPages = Math.ceil(filteredApplicants.length / ITEMS_PER_PAGE) || 1;
  const paginatedApplicants = useMemo(() => {
    const start = (currentPage - 1) * ITEMS_PER_PAGE;
    return filteredApplicants.slice(start, start + ITEMS_PER_PAGE);
  }, [filteredApplicants, currentPage]);

  const handleRowClick = (email: string) => {
    navigate(`/hr/applicant/${encodeURIComponent(email)}`);
  };

  return (
    <div className="bg-[#F8FAFC] text-slate-800 antialiased min-h-screen font-sans flex flex-col">
      <Helmet>
        <title>Applicants | Mariwasa Recruitment HR Portal</title>
      </Helmet>

      <Header />

      <div className="flex flex-1">
        <Sidebar />

        <div className="flex-1 min-w-0 flex flex-col">
          <main className={`${portalPageClassName} space-y-6`}>
          {/* Top Title Banner */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-2xl font-semibold text-slate-900 tracking-tight">
                  Applicants Directory
                </h1>
                <HelpTooltip text="Every person who has applied for a role at Mariwasa, online or imported, with consolidated history across all their applications." />
              </div>
              <p className="text-xs text-slate-500 mt-1">
                Showing {filteredApplicants.length} {filteredApplicants.length === 1 ? 'applicant' : 'applicants'} on file
              </p>
            </div>

            {/* Quick Metrics */}
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="bg-white px-4 py-2 rounded-2xl border border-slate-200/80 shadow-[0_1px_3px_rgba(15,23,42,0.04)] text-center min-w-[80px]">
                <span className="text-[11px] font-semibold text-slate-500 block">Total</span>
                <span className="text-base font-bold text-slate-900 tabular-nums">{applicants.length}</span>
              </div>
              <div className="bg-white px-4 py-2 rounded-2xl border border-slate-200/80 shadow-[0_1px_3px_rgba(15,23,42,0.04)] text-center min-w-[100px]">
                <span className="text-[11px] font-semibold text-blue-600 block">Active Pipeline</span>
                <span className="text-base font-bold text-blue-700 tabular-nums">
                  {applicants.filter((a) => a.positions.some((p) => isActiveApplicationStatus(p.status))).length}
                </span>
              </div>
              <div className="bg-white px-4 py-2 rounded-2xl border border-slate-200/80 shadow-[0_1px_3px_rgba(15,23,42,0.04)] text-center min-w-[110px]">
                <span className="text-[11px] font-semibold text-emerald-600 block">Passed &amp; Selected</span>
                <span className="text-base font-bold text-emerald-700 tabular-nums">
                  {applicants.filter((a) => a.positions.some((p) => isPassedStatus(p.status))).length}
                </span>
              </div>
            </div>
          </div>

          {/* Search & Filter Toolbar */}
          <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-[0_1px_3px_rgba(15,23,42,0.04)] space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 xl:grid-cols-[minmax(200px,1.4fr)_repeat(4,minmax(0,1fr))] gap-3">
              {/* Search Box */}
              <div className="relative sm:col-span-2 md:col-span-4 xl:col-span-1 min-w-0">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setCurrentPage(1);
                  }}
                  placeholder="Search by name, email or job..."
                  className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-none focus:bg-white focus:border-[#D10043] transition-all"
                />
              </div>

              {/* Position Filter */}
              <div className="min-w-0">
                <select
                  value={selectedPosition}
                  onChange={(e) => {
                    setSelectedPosition(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="w-full min-w-0 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-none focus:bg-white focus:border-[#D10043] transition-all cursor-pointer text-slate-700 truncate"
                >
                  <option value="ALL">All Positions ({uniquePositions.length})</option>
                  {uniquePositions.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>

              {/* Status Filter */}
              <div className="min-w-0">
                <select
                  value={selectedStatus}
                  onChange={(e) => {
                    setSelectedStatus(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="w-full min-w-0 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-none focus:bg-white focus:border-[#D10043] transition-all cursor-pointer text-slate-700 truncate"
                >
                  <option value="ALL">All Statuses</option>
                  <option value="Submitted">Submitted</option>
                  <option value="Under Review">Under Review</option>
                  <option value="Shortlisted">Shortlisted</option>
                  <option value="Interview Scheduled">Interview Scheduled</option>
                  <option value="Interviewed">Interviewed</option>
                  <option value="Passed Initial">Passed Initial</option>
                  <option value="Assessment">Assessment</option>
                  <option value="Final Interview">Final Interview</option>
                  <option value="Selected">Selected</option>
                  <option value="Offer Sent">Offer Sent</option>
                  <option value="Offer Signed">Offer Signed</option>
                  <option value="Offer Accepted">Offer Accepted</option>
                  <option value="Not Selected">Not Selected</option>
                  <option value="Archived">Archived</option>
                  <option value="Withdrawn">Withdrawn</option>
                </select>
              </div>

              {/* Source Filter */}
              <div className="min-w-0">
                <select
                  value={selectedSource}
                  onChange={(e) => {
                    setSelectedSource(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="w-full min-w-0 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-none focus:bg-white focus:border-[#D10043] transition-all cursor-pointer text-slate-700 truncate"
                >
                  <option value="ALL">All Sources</option>
                  <option value="Online">Online Website</option>
                  <option value="Imported">Imported Resumes</option>
                </select>
              </div>

              {/* Sort Control */}
              <div className="min-w-0">
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as any)}
                  className="w-full min-w-0 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-none focus:bg-white focus:border-[#D10043] transition-all cursor-pointer text-slate-700 truncate"
                >
                  <option value="date_desc">Newest First</option>
                  <option value="date_asc">Oldest First</option>
                  <option value="score_desc">Highest Match %</option>
                  <option value="name_asc">Name (A-Z)</option>
                </select>
              </div>
            </div>
          </div>

          {/* Applicants Table */}
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_3px_rgba(15,23,42,0.04)] overflow-hidden">
            {isLoadingApps ? (
              <div className="p-12 text-center text-slate-400 text-xs flex items-center justify-center gap-2">
                <div className="w-4 h-4 border-2 border-slate-300 border-t-[#D10043] rounded-full animate-spin" />
                <span>Loading applicants...</span>
              </div>
            ) : paginatedApplicants.length === 0 ? (
              <div className="p-12 text-center space-y-2">
                <Users size={32} className="mx-auto text-slate-300" />
                <p className="text-sm font-semibold text-slate-700">No applicants match your filters</p>
                <p className="text-xs text-slate-400">Try clearing your search query or changing the filter options.</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="bg-slate-50/80 border-b border-slate-100 text-slate-400 font-semibold uppercase tracking-wider text-xs">
                      <th className="py-3 px-4">Applicant</th>
                      <th className="py-3 px-4">Position(s) Applied</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4">Match %</th>
                      <th className="py-3 px-4">Source</th>
                      <th className="py-3 px-4">Date Applied</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {paginatedApplicants.map((applicant) => {
                      const primaryPos = selectPrimaryPosition(
                        applicant.positions,
                        selectedPosition,
                        selectedStatus
                      );
                      const displayJobTitle = primaryPos?.job_title || 'Position';
                      const displayStatus = primaryPos?.status || applicant.latestStatus;
                      const displayMatchScore = primaryPos
                        ? primaryPos.match_score
                        : applicant.primaryMatchScore;
                      const displayDate = primaryPos?.applied_date || applicant.latestAppliedDate;
                      const displaySource = primaryPos?.source || applicant.source || 'Online';
                      const displayOrigin = primaryPos?.import_origin || applicant.import_origin;
                      const isImported = !displaySource.toLowerCase().includes('online');
                      const otherPositions = applicant.positions.filter((p) => p.id !== primaryPos?.id);
                      const otherPositionsTooltip = otherPositions
                        .map((p) => {
                          const scoreLabel =
                            p.match_score !== null && p.match_score !== undefined
                              ? `${Math.round(p.match_score)}%`
                              : 'N/A';
                          const statusLabel = getStatusBadgeMeta(p.status).label;
                          return `${p.job_title} — ${scoreLabel} (${statusLabel})`;
                        })
                        .join('\n');
                      const statusMeta = getStatusBadgeMeta(displayStatus);
                      const roundedScore =
                        displayMatchScore !== null && displayMatchScore !== undefined
                          ? Math.round(displayMatchScore)
                          : null;
                      const scoreBadgeClass =
                        roundedScore === null
                          ? ''
                          : roundedScore >= 80
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : roundedScore >= 60
                              ? 'bg-amber-50 text-amber-700 border-amber-200'
                              : 'bg-slate-100 text-slate-600 border-slate-200';
                      const initials = applicant.name
                        .split(' ')
                        .map((n) => n[0])
                        .slice(0, 2)
                        .join('')
                        .toUpperCase();

                      return (
                        <tr
                          key={applicant.email}
                          onClick={() => handleRowClick(applicant.email)}
                          className="hover:bg-rose-50/30 cursor-pointer transition-colors group"
                        >
                          {/* Name & Email */}
                          <td className="py-3.5 px-4">
                            <div className="flex items-center gap-3">
                              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-slate-100 to-slate-200 text-slate-700 font-semibold text-xs flex items-center justify-center shrink-0 border border-slate-200 group-hover:border-rose-200">
                                {initials || 'AP'}
                              </div>
                              <div className="min-w-0">
                                <p className="font-semibold text-slate-900 group-hover:text-[#D10043] transition-colors truncate">
                                  {applicant.name}
                                </p>
                                <p className="text-xs text-slate-400 truncate">{applicant.email}</p>
                              </div>
                            </div>
                          </td>

                          {/* Positions Applied */}
                          <td className="py-3.5 px-4">
                            <div className="space-y-1">
                              <span className="font-medium text-slate-800 line-clamp-1">
                                {displayJobTitle}
                              </span>
                              {otherPositions.length > 0 && (
                                <span
                                  title={otherPositionsTooltip}
                                  className="inline-block text-xs font-semibold px-1.5 py-0.5 rounded-md bg-purple-50 text-purple-700 border border-purple-200"
                                >
                                  +{otherPositions.length} other {otherPositions.length === 1 ? 'position' : 'positions'}
                                </span>
                              )}
                            </div>
                          </td>

                          {/* Status */}
                          <td className="py-3.5 px-4">
                            <span
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border whitespace-nowrap ${statusMeta.badgeClass}`}
                            >
                              <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${statusMeta.dotClass}`} />
                              <span>{statusMeta.label}</span>
                            </span>
                          </td>

                          {/* Match % */}
                          <td className="py-3.5 px-4 font-semibold text-slate-800">
                            {roundedScore !== null ? (
                              <span className={`inline-block px-2 py-0.5 rounded-md border font-semibold tabular-nums whitespace-nowrap ${scoreBadgeClass}`}>
                                {roundedScore}%
                              </span>
                            ) : (
                              <span className="text-slate-400">-</span>
                            )}
                          </td>

                          {/* Source Badge */}
                          <td className="py-3.5 px-4">
                            <span
                              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold border whitespace-nowrap ${
                                isImported
                                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                                  : 'bg-slate-100 text-slate-700 border-slate-200'
                              }`}
                              title={isImported ? `Imported: ${displayOrigin || 'Walk-in'}` : 'Online website application'}
                            >
                              <span>{isImported ? 'Imported' : 'Online'}</span>
                              {isImported && displayOrigin && (
                                <span className="opacity-80">· {displayOrigin}</span>
                              )}
                            </span>
                          </td>

                          {/* Date Applied */}
                          <td className="py-3.5 px-4 text-slate-500 whitespace-nowrap tabular-nums">
                            {displayDate
                              ? new Date(displayDate).toLocaleDateString('en-US', {
                                  month: 'short',
                                  day: 'numeric',
                                  year: 'numeric',
                                })
                              : '-'}
                          </td>

                          {/* Actions */}
                          <td className="py-3.5 px-4 text-right">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleRowClick(applicant.email);
                              }}
                              className="px-3 py-1.5 bg-slate-100 hover:bg-[#D10043] text-slate-700 hover:text-white rounded-xl text-xs font-semibold transition-all inline-flex items-center gap-1 cursor-pointer"
                            >
                              <span>Profile</span>
                              <ExternalLink size={12} />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {/* Pagination Controls */}
            {totalPages > 1 && (
              <div className="p-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                <span>
                  Page {currentPage} of {totalPages}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    disabled={currentPage === 1}
                    className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                    aria-label="Previous page"
                  >
                    <ChevronLeft size={16} />
                  </button>
                  <button
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    disabled={currentPage === totalPages}
                    className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                    aria-label="Next page"
                  >
                    <ChevronRight size={16} />
                  </button>
                </div>
              </div>
            )}
          </div>
        </main>
      </div>
    </div>
  </div>
);
};

export default ApplicantsList;
