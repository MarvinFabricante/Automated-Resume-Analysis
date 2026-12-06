'use client';

/**
 * Phase 5: Admin Read-Only Job Oversight
 * Job creation, editing, publishing, closing, reopening, archiving, and per-job matching
 * priorities belong to HR (/hr/jobs). Admin retains read-only oversight of all jobs
 * (including Draft, Closed, and Archived) plus global defaults in System Configuration.
 */

import React, { useMemo, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { useNavigate } from '@/utils/navigation';
import {
  Briefcase,
  CheckCircle2,
  Clock,
  Eye,
  Search,
  ShieldCheck,
  Sliders,
  Users,
  X,
} from 'lucide-react';
import Header from '../../components/layout/Header';
import Sidebar from '../../components/layout/Sidebar';
import ViewJobDetailsModal from '../../components/modals/hr/ViewJobDetailsModal';
import JobApplicantsDrawer from '../../components/modals/hr/JobApplicantsDrawer';
import { formatPrioritySummary } from '../../components/modals/hr/JobScoringWeightsEditor';
import { useGetJobsQuery } from '../../redux/api/apiSlice';
import { Job } from '../../types';
import { formatClosedReasonLabel } from '../../utils/phase5JobAutoCloseHelpers';

const STATUS_TABS: Array<{ key: string; label: string }> = [
  { key: 'ALL', label: 'All' },
  { key: 'ACTIVE', label: 'Active' },
  { key: 'DRAFT', label: 'Draft' },
  { key: 'CLOSED', label: 'Closed' },
  { key: 'ARCHIVED', label: 'Archived' },
];

const AdminJobOversight: React.FC = () => {
  const navigate = useNavigate();
  const [showArchived, setShowArchived] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [selectedJob, setSelectedJob] = useState<Job | null>(null);
  const [applicantsJob, setApplicantsJob] = useState<Job | null>(null);

  const { data: jobs = [], isLoading } = useGetJobsQuery({
    include_inactive: true,
    include_archived: showArchived,
  });

  const jobList = useMemo(() => (Array.isArray(jobs) ? (jobs as Job[]) : []), [jobs]);

  const metrics = useMemo(() => {
    let active = 0;
    let draftOrClosed = 0;
    let totalApplicants = 0;

    jobList.forEach((j) => {
      const st = String(j.status || (j.is_active ? 'ACTIVE' : 'ARCHIVED')).toUpperCase();
      if (st === 'ACTIVE') active += 1;
      else if (st === 'DRAFT' || st === 'CLOSED') draftOrClosed += 1;
      totalApplicants += Number(j.applicant_count ?? 0);
    });

    return {
      total: jobList.length,
      active,
      draftOrClosed,
      totalApplicants,
    };
  }, [jobList]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return jobList.filter((j) => {
      const st = String(j.status || (j.is_active ? 'ACTIVE' : 'ARCHIVED')).toUpperCase();
      if (statusFilter !== 'ALL' && st !== statusFilter) return false;
      if (!q) return true;
      return (
        String(j.job_title || j.title || '').toLowerCase().includes(q) ||
        String(j.job_id || '').toLowerCase().includes(q) ||
        String(j.department || '').toLowerCase().includes(q) ||
        String(j.location || '').toLowerCase().includes(q)
      );
    });
  }, [jobList, search, statusFilter]);

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col text-slate-900 antialiased overflow-x-clip">
      <Helmet>
        <title>Job Oversight | Mariwasa Recruitment Admin</title>
      </Helmet>

      <Header />

      <div className="flex flex-1 min-w-0">
        <Sidebar />

        <main className="flex-1 min-w-0 w-full overflow-x-clip">
          {/* Full-Width Executive Page Header */}
          <section className="bg-white border-b border-slate-200 px-4 sm:px-6 xl:px-8 py-5 sm:py-6">
            <div className="w-full max-w-none flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-rose-50 text-[#D10043] border border-rose-100">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Read-Only Administrator Oversight</span>
                </div>
                <h1 className="text-xl sm:text-2xl font-semibold text-slate-950 tracking-tight pt-0.5">
                  Job Oversight
                </h1>
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                  Review all job postings, lifecycle statuses, applicant counts, and auto-close rules across departments. Creating and editing roles is managed by HR; global defaults live in System Settings.
                </p>
              </div>

              <button
                type="button"
                onClick={() => navigate('/admin/system-config')}
                className="w-full md:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs sm:text-sm font-semibold text-slate-800 transition-colors cursor-pointer shrink-0 shadow-2xs"
              >
                <Sliders className="w-4 h-4 text-[#D10043] shrink-0" />
                <span>System Settings &amp; Rules</span>
              </button>
            </div>
          </section>

          {/* Full-Width Workspace Body */}
          <section className="w-full max-w-none px-4 sm:px-6 xl:px-8 py-5 sm:py-6 space-y-5">
            {/* Summary Metrics Row */}
            <div className="grid grid-cols-1 min-[420px]:grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
              <div className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-5 shadow-2xs flex items-center gap-3.5">
                <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
                  <Briefcase className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-medium text-slate-500">Total Job Postings</p>
                  <p className="text-2xl font-bold text-slate-950 tabular-nums mt-0.5">
                    {isLoading ? '—' : metrics.total.toLocaleString()}
                  </p>
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-5 shadow-2xs flex items-center gap-3.5">
                <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200/70 flex items-center justify-center shrink-0">
                  <CheckCircle2 className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-medium text-slate-500">Active Openings</p>
                  <p className="text-2xl font-bold text-slate-950 tabular-nums mt-0.5">
                    {isLoading ? '—' : metrics.active.toLocaleString()}
                  </p>
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-5 shadow-2xs flex items-center gap-3.5">
                <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-700 border border-amber-200/70 flex items-center justify-center shrink-0">
                  <Clock className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-medium text-slate-500">Draft &amp; Closed</p>
                  <p className="text-2xl font-bold text-slate-950 tabular-nums mt-0.5">
                    {isLoading ? '—' : metrics.draftOrClosed.toLocaleString()}
                  </p>
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-5 shadow-2xs flex items-center gap-3.5">
                <div className="w-10 h-10 rounded-xl bg-rose-50 text-[#D10043] border border-rose-200/70 flex items-center justify-center shrink-0">
                  <Users className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-medium text-slate-500">Total Applicants</p>
                  <p className="text-2xl font-bold text-slate-950 tabular-nums mt-0.5">
                    {isLoading ? '—' : metrics.totalApplicants.toLocaleString()}
                  </p>
                </div>
              </div>
            </div>

            {/* Search & Status Filter Toolbar */}
            <div className="rounded-2xl border border-slate-200/90 bg-white p-3.5 sm:p-4 shadow-2xs flex flex-col xl:flex-row items-stretch xl:items-center justify-between gap-3">
              <div className="relative flex-1 min-w-0">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  placeholder="Search by job title, code, department, or location"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-full pl-10 pr-9 py-2.5 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#D10043] focus:ring-2 focus:ring-[#D10043]/15 transition-all"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    aria-label="Clear search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2.5 sm:gap-2 min-w-0">
                <div className="overflow-x-auto max-w-full pb-0.5 sm:overflow-visible sm:pb-0">
                  <div className="flex items-center gap-1.5 sm:gap-2 min-w-max sm:flex-wrap">
                    {STATUS_TABS.map(({ key, label }) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setStatusFilter(key)}
                        className={`px-3 sm:px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                          statusFilter === key
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 sm:ml-1 px-1 sm:px-2 py-1 rounded-lg hover:bg-slate-50 cursor-pointer select-none w-fit shrink-0">
                  <input
                    type="checkbox"
                    checked={showArchived}
                    onChange={(e) => setShowArchived(e.target.checked)}
                    className="rounded border-slate-300 accent-[#D10043]"
                  />
                  <span>Include archived</span>
                </label>
              </div>
            </div>

            {/* Full-Width Job Oversight List / Table */}
            <div className="rounded-2xl border border-slate-200/90 bg-white shadow-2xs overflow-hidden">
              <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 bg-slate-50/50">
                <p className="text-xs font-semibold text-slate-600">
                  Showing{' '}
                  <span className="text-slate-950 tabular-nums">{filtered.length}</span> of{' '}
                  <span className="text-slate-950 tabular-nums">{jobList.length}</span> job postings
                </p>
                {(search || statusFilter !== 'ALL') && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearch('');
                      setStatusFilter('ALL');
                    }}
                    className="text-xs font-semibold text-[#D10043] hover:text-[#b00038] cursor-pointer"
                  >
                    Reset filters
                  </button>
                )}
              </div>

              {/* Mobile / Tablet / Small-Laptop Responsive Card List (< xl) */}
              <div className="xl:hidden divide-y divide-slate-100">
                {isLoading ? (
                  <div className="py-12 px-4 text-center text-slate-500">
                    <div className="w-7 h-7 border-2 border-[#D10043] border-t-transparent rounded-full animate-spin mx-auto mb-2.5" />
                    <p className="text-xs font-medium text-slate-600">Loading job postings</p>
                  </div>
                ) : filtered.length === 0 ? (
                  <div className="py-12 px-4 text-center text-slate-500">
                    <p className="text-sm font-semibold text-slate-800">No matching job postings</p>
                    <p className="text-xs text-slate-500 mt-1">
                      Try clearing your search or selecting a different status filter.
                    </p>
                  </div>
                ) : (
                  filtered.map((job) => {
                    const st = String(job.status || (job.is_active ? 'ACTIVE' : 'ARCHIVED')).toUpperCase();
                    const closedLabel = formatClosedReasonLabel(job.closed_reason);
                    return (
                      <article
                        key={String(job.id || job.job_id)}
                        className="p-4 sm:p-5 space-y-3.5 hover:bg-slate-50/60 transition-colors"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
                          <div className="min-w-0 flex-1">
                            <h2 className="text-sm sm:text-base font-semibold text-slate-900 leading-snug break-words">
                              {job.job_title || job.title}
                            </h2>
                            <p className="text-xs text-slate-500 font-mono mt-0.5">{job.job_id}</p>
                          </div>

                          <div className="flex flex-col items-start sm:items-end gap-1 shrink-0">
                            <span
                              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold border whitespace-nowrap ${
                                st === 'ACTIVE'
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200/80'
                                  : st === 'CLOSED'
                                    ? 'bg-amber-50 text-amber-800 border-amber-200/90'
                                    : st === 'DRAFT'
                                      ? 'bg-blue-50 text-blue-700 border-blue-200/80'
                                      : 'bg-slate-100 text-slate-600 border-slate-200'
                              }`}
                            >
                              <span
                                className={`w-1.5 h-1.5 rounded-full ${
                                  st === 'ACTIVE'
                                    ? 'bg-emerald-500'
                                    : st === 'CLOSED'
                                      ? 'bg-amber-500'
                                      : st === 'DRAFT'
                                        ? 'bg-blue-500'
                                        : 'bg-slate-400'
                                }`}
                              />
                              <span>{st.charAt(0) + st.slice(1).toLowerCase()}</span>
                            </span>
                            {st === 'CLOSED' && closedLabel && (
                              <span className="text-[11px] text-slate-500">{closedLabel}</span>
                            )}
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-3 rounded-xl bg-slate-50/85 border border-slate-200/75 text-xs">
                          <div className="min-w-0">
                            <span className="block text-[11px] font-medium text-slate-500">
                              Department &amp; Location
                            </span>
                            <span className="block font-semibold text-slate-800 mt-0.5 break-words">
                              {job.department || '—'}
                            </span>
                            <span className="block text-slate-500 break-words">
                              {job.location || '—'}
                            </span>
                          </div>

                          <div className="min-w-0">
                            <span className="block text-[11px] font-medium text-slate-500">
                              Applicants / Limit
                            </span>
                            <button
                              type="button"
                              onClick={() => setApplicantsJob(job)}
                              title={`View applicants for ${job.job_title || job.title}`}
                              className="mt-0.5 inline-flex items-center gap-1.5 px-2 py-0.5 -ml-2 rounded-lg font-semibold text-slate-800 hover:text-[#D10043] hover:bg-rose-50 transition-colors tabular-nums cursor-pointer"
                            >
                              <Users className="w-3.5 h-3.5 text-[#D10043] shrink-0" />
                              <span className="underline decoration-rose-200 underline-offset-2">
                                {Number(job.applicant_count ?? 0)}
                                {job.max_applications ? ` / ${job.max_applications}` : ''}
                              </span>
                            </button>
                          </div>

                          <div className="min-w-0">
                            <span className="block text-[11px] font-medium text-slate-500">
                              Auto-Close Deadline
                            </span>
                            <span className="mt-0.5 inline-flex items-center gap-1.5 text-slate-700 font-medium break-words">
                              <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                              <span>
                                {job.closing_at
                                  ? new Date(job.closing_at).toLocaleString('en-US', {
                                      month: 'short',
                                      day: 'numeric',
                                      year: 'numeric',
                                      hour: 'numeric',
                                      minute: '2-digit',
                                    })
                                  : 'No deadline'}
                              </span>
                            </span>
                          </div>

                          <div className="min-w-0">
                            <span className="block text-[11px] font-medium text-slate-500">
                              Matching Priorities
                            </span>
                            <span className="block text-slate-700 mt-0.5 leading-relaxed break-words">
                              {formatPrioritySummary(job.scoring_weights)}
                            </span>
                          </div>
                        </div>

                        <div className="flex justify-end">
                          <button
                            type="button"
                            onClick={() => setSelectedJob(job)}
                            className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 hover:border-slate-300 text-xs font-semibold text-slate-700 hover:text-slate-950 transition-colors cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>View Details</span>
                          </button>
                        </div>
                      </article>
                    );
                  })
                )}
              </div>

              {/* Desktop 7-Column Table (xl+) */}
              <div className="hidden xl:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                      <th className="py-3.5 px-5">Position</th>
                      <th className="py-3.5 px-4">Department &amp; Location</th>
                      <th className="py-3.5 px-4">Applicants / Limit</th>
                      <th className="py-3.5 px-4">Auto-Close Deadline</th>
                      <th className="py-3.5 px-4">Matching Priorities</th>
                      <th className="py-3.5 px-4">Status</th>
                      <th className="py-3.5 px-5 text-right">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {isLoading ? (
                      <tr>
                        <td colSpan={7} className="py-12 text-center text-slate-500">
                          <div className="w-7 h-7 border-2 border-[#D10043] border-t-transparent rounded-full animate-spin mx-auto mb-2.5" />
                          <p className="text-xs font-medium text-slate-600">Loading job postings</p>
                        </td>
                      </tr>
                    ) : filtered.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-12 text-center text-slate-500">
                          <p className="text-sm font-semibold text-slate-800">No matching job postings</p>
                          <p className="text-xs text-slate-500 mt-1">
                            Try clearing your search or selecting a different status filter.
                          </p>
                        </td>
                      </tr>
                    ) : (
                      filtered.map((job) => {
                        const st = String(job.status || (job.is_active ? 'ACTIVE' : 'ARCHIVED')).toUpperCase();
                        const closedLabel = formatClosedReasonLabel(job.closed_reason);
                        return (
                          <tr
                            key={String(job.id || job.job_id)}
                            className="hover:bg-slate-50/80 transition-colors"
                          >
                            <td className="py-3.5 px-5">
                              <div className="font-semibold text-slate-900 leading-snug break-words">
                                {job.job_title || job.title}
                              </div>
                              <div className="text-xs text-slate-500 font-mono mt-0.5">
                                {job.job_id}
                              </div>
                            </td>
                            <td className="py-3.5 px-4 text-xs text-slate-700">
                              <div className="font-semibold text-slate-800">{job.department}</div>
                              <div className="text-slate-500 mt-0.5">{job.location}</div>
                            </td>
                            <td className="py-3.5 px-4 text-xs font-semibold text-slate-800 tabular-nums whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => setApplicantsJob(job)}
                                title={`View applicants for ${job.job_title || job.title}`}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100/80 hover:bg-rose-50 text-slate-700 hover:text-[#D10043] border border-slate-200/70 hover:border-rose-200 transition-colors cursor-pointer"
                              >
                                <Users className="w-3.5 h-3.5 shrink-0" />
                                <span>
                                  {Number(job.applicant_count ?? 0)}
                                  {job.max_applications ? ` / ${job.max_applications}` : ''}
                                </span>
                              </button>
                            </td>
                            <td className="py-3.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                              {job.closing_at
                                ? new Date(job.closing_at).toLocaleString('en-US', {
                                    month: 'short',
                                    day: 'numeric',
                                    year: 'numeric',
                                    hour: 'numeric',
                                    minute: '2-digit',
                                  })
                                : 'No deadline'}
                            </td>
                            <td className="py-3.5 px-4 text-xs text-slate-600 leading-relaxed">
                              {formatPrioritySummary(job.scoring_weights)}
                            </td>
                            <td className="py-3.5 px-4">
                              <span
                                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold border whitespace-nowrap ${
                                  st === 'ACTIVE'
                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200/80'
                                    : st === 'CLOSED'
                                      ? 'bg-amber-50 text-amber-800 border-amber-200/90'
                                      : st === 'DRAFT'
                                        ? 'bg-blue-50 text-blue-700 border-blue-200/80'
                                        : 'bg-slate-100 text-slate-600 border-slate-200'
                                }`}
                              >
                                <span
                                  className={`w-1.5 h-1.5 rounded-full ${
                                    st === 'ACTIVE'
                                      ? 'bg-emerald-500'
                                      : st === 'CLOSED'
                                        ? 'bg-amber-500'
                                        : st === 'DRAFT'
                                          ? 'bg-blue-500'
                                          : 'bg-slate-400'
                                  }`}
                                />
                                <span>{st.charAt(0) + st.slice(1).toLowerCase()}</span>
                              </span>
                              {st === 'CLOSED' && closedLabel && (
                                <div className="text-[11px] text-slate-500 mt-1">{closedLabel}</div>
                              )}
                            </td>
                            <td className="py-3.5 px-5 text-right whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => setSelectedJob(job)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 hover:border-slate-300 text-xs font-semibold text-slate-700 hover:text-slate-950 transition-colors cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>View Details</span>
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        </main>
      </div>

      <ViewJobDetailsModal
        isOpen={Boolean(selectedJob)}
        job={selectedJob}
        onClose={() => setSelectedJob(null)}
      />

      <JobApplicantsDrawer
        isOpen={Boolean(applicantsJob)}
        job={applicantsJob}
        onClose={() => setApplicantsJob(null)}
        readOnly={true}
      />
    </div>
  );
};

export default AdminJobOversight;
