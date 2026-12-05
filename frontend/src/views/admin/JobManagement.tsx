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
import { Eye, Search, ShieldCheck, Sliders, Users } from 'lucide-react';
import Header from '../../components/layout/Header';
import Sidebar from '../../components/layout/Sidebar';
import ViewJobDetailsModal from '../../components/modals/hr/ViewJobDetailsModal';
import { formatPrioritySummary } from '../../components/modals/hr/JobScoringWeightsEditor';
import { useGetJobsQuery } from '../../redux/api/apiSlice';
import { Job } from '../../types';
import { formatClosedReasonLabel } from '../../utils/phase5JobAutoCloseHelpers';

const AdminJobOversight: React.FC = () => {
  const navigate = useNavigate();
  const [showArchived, setShowArchived] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [selectedJob, setSelectedJob] = useState<Job | null>(null);

  const { data: jobs = [], isLoading } = useGetJobsQuery({
    include_inactive: true,
    include_archived: showArchived,
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (jobs as Job[]).filter((j) => {
      const st = String(j.status || (j.is_active ? 'ACTIVE' : 'ARCHIVED')).toUpperCase();
      if (statusFilter !== 'ALL' && st !== statusFilter) return false;
      if (!q) return true;
      return (
        String(j.job_title || j.title || '').toLowerCase().includes(q) ||
        String(j.job_id || '').toLowerCase().includes(q) ||
        String(j.department || '').toLowerCase().includes(q)
      );
    });
  }, [jobs, search, statusFilter]);

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col text-slate-900">
      <Helmet>
        <title>Job Oversight | Mariwasa Recruitment Admin</title>
      </Helmet>
      <Header />
      <div className="flex flex-1">
        <Sidebar />
        <main className="flex-1 max-w-6xl mx-auto w-full px-4 sm:px-8 py-6 sm:py-8 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 mb-1">
                <ShieldCheck className="w-3.5 h-3.5 text-slate-500" />
                Read-only Administrator Oversight
              </div>
              <h1 className="text-xl sm:text-2xl font-semibold text-slate-900">Job Oversight</h1>
              <p className="text-sm text-slate-600 mt-0.5">
                View all job requisitions, lifecycle states, and auto-close rules. Creating and
                managing positions is handled by HR; global defaults and thresholds are in System
                Configuration.
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate('/admin/system-config')}
              className="self-start inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 bg-white text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <Sliders className="w-4 h-4" />
              Global Matching &amp; Thresholds
            </button>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search by job title, code, or department..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-200 text-sm focus:outline-none focus:border-slate-900"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {['ALL', 'ACTIVE', 'DRAFT', 'CLOSED', 'ARCHIVED'].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border ${
                    statusFilter === st
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {st === 'ALL' ? 'All' : st}
                </button>
              ))}
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 ml-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showArchived}
                  onChange={(e) => setShowArchived(e.target.checked)}
                  className="rounded border-slate-300"
                />
                Include archived
              </label>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">Position</th>
                    <th className="py-3 px-4">Department</th>
                    <th className="py-3 px-4">Submitted / Cap</th>
                    <th className="py-3 px-4">Auto-Close Deadline</th>
                    <th className="py-3 px-4">Matching Priorities</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Inspect</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {isLoading ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-500">
                        Loading positions...
                      </td>
                    </tr>
                  ) : filtered.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-500">
                        No positions match the current filter.
                      </td>
                    </tr>
                  ) : (
                    filtered.map((job) => {
                      const st = String(job.status || (job.is_active ? 'ACTIVE' : 'ARCHIVED')).toUpperCase();
                      const closedLabel = formatClosedReasonLabel(job.closed_reason);
                      return (
                        <tr key={String(job.id || job.job_id)} className="hover:bg-slate-50/70">
                          <td className="py-3 px-4">
                            <div className="font-medium text-slate-900">
                              {job.job_title || job.title}
                            </div>
                            <div className="text-xs text-slate-500 font-mono">{job.job_id}</div>
                          </td>
                          <td className="py-3 px-4 text-xs text-slate-700">
                            <div>{job.department}</div>
                            <div className="text-slate-400">{job.location}</div>
                          </td>
                          <td className="py-3 px-4 text-xs text-slate-700 tabular-nums">
                            <span className="inline-flex items-center gap-1">
                              <Users className="w-3.5 h-3.5 text-slate-400" />
                              {Number(job.applicant_count ?? 0)}
                              {job.max_applications ? ` / ${job.max_applications}` : ''}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-xs text-slate-600">
                            {job.closing_at
                              ? new Date(job.closing_at).toLocaleString()
                              : 'No deadline'}
                          </td>
                          <td className="py-3 px-4 text-xs text-slate-600">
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
                          <td className="py-3 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => setSelectedJob(job)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              View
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
        </main>
      </div>

      <ViewJobDetailsModal
        isOpen={Boolean(selectedJob)}
        job={selectedJob}
        onClose={() => setSelectedJob(null)}
      />
    </div>
  );
};

export default AdminJobOversight;
