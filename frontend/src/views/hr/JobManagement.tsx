'use client';

import { portalPageClassName } from '@/styles/portal';

import React, { useState, useMemo, useEffect } from 'react';
import { Helmet } from 'react-helmet-async';
import { useSearchParams } from '@/utils/navigation';
import {
  ChevronLeft,
  ChevronRight,
  AlertCircle,
  CheckCircle2,
  X,
  Briefcase,
  Archive,
  Users,
  Sliders,
  Sparkles,
  Trash2,
} from 'lucide-react';

import Header from '../../components/layout/Header';
import Sidebar from '../../components/layout/Sidebar';
import JobManagementHeader from '../../components/hr/jobManagement/JobManagementHeader';
import JobSearchAndFilter, {
  JobSortOption,
  JobViewMode,
} from '../../components/hr/jobManagement/JobSearchAndFilter';
import JobList from '../../components/hr/jobManagement/JobList';

import CreateJobModal from '../../components/modals/hr/CreateJobModal';
import EditJobModal from '../../components/modals/hr/EditJobModal';
import ViewJobDetailsModal from '../../components/modals/hr/ViewJobDetailsModal';
import JobApplicantsDrawer from '../../components/modals/hr/JobApplicantsDrawer';
import { areWeightsEqual } from '../../components/modals/hr/JobScoringWeightsEditor';

import {
  useGetJobsQuery,
  useLazyGetJobClosePreviewQuery,
  useChangeJobStatusMutation,
  useDeleteJobMutation,
} from '../../redux/api/apiSlice';
import { Job, DEFAULT_JOB_SCORING_WEIGHTS } from '../../types';
import { filterAndRankJobs } from '../../utils/jobSearch';

interface ToastState {
  message: string;
  type: 'success' | 'error';
}

interface ConfirmModalState {
  isOpen: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  variant?: 'archive' | 'delete';
  onConfirm: (() => void) | null;
}

interface ModalState {
  type: 'create' | 'edit' | 'view' | 'applicants' | null;
  selectedJob: Job | null;
}

const HRJobManagementPage: React.FC = () => {
  const [showArchived, setShowArchived] = useState<boolean>(false);
  const { data: jobs = [], isLoading, error: queryError } = useGetJobsQuery({
    include_inactive: true,
    include_archived: showArchived,
  });
  const error = queryError ? 'Failed to sync job postings. Please try again.' : null;

  const [triggerClosePreview] = useLazyGetJobClosePreviewQuery();
  const [changeJobStatus] = useChangeJobStatusMutation();
  const [deleteJob] = useDeleteJobMutation();

  const [toast, setToast] = useState<ToastState | null>(null);
  const [confirmModal, setConfirmModal] = useState<ConfirmModalState>({
    isOpen: false,
    title: '',
    message: '',
    onConfirm: null,
  });

  const showToastMessage = (message: string, type: 'success' | 'error' = 'success') => {
    setToast({ message, type });
    setTimeout(() => {
      setToast(null);
    }, 4500);
  };

  const [modalState, setModalState] = useState<ModalState>({
    type: null,
    selectedJob: null,
  });

  const handleCloseJob = async (jobId: number | string | undefined, jobTitle: string) => {
    if (!jobId) return;
    let affectedCount = 0;
    let protectedCount = 0;
    let closePolicy = 'not_selected';
    try {
      const preview = await triggerClosePreview(jobId).unwrap();
      affectedCount = Number(preview?.affected_count ?? 0);
      protectedCount = Number(preview?.protected_count ?? 0);
      closePolicy = String(preview?.close_non_shortlisted_action || 'not_selected');
    } catch {
      // fallback if preview fails
    }
    const impactLine =
      closePolicy === 'keep'
        ? `${affectedCount} non-shortlisted applicant(s) will remain in their current stage for HR screening.`
        : affectedCount > 0
          ? `${affectedCount} non-shortlisted applicant(s) will automatically be set to Not Selected (reason: "Position closed") and notified once.`
          : 'No non-shortlisted applicants will be set to Not Selected.';
    const protectedLine =
      protectedCount > 0
        ? ` ${protectedCount} shortlisted or in-interview applicant(s) will continue undisturbed.`
        : '';

    setConfirmModal({
      isOpen: true,
      title: `Close "${jobTitle}"`,
      message: `Closing this position stops new applications immediately. ${impactLine}${protectedLine} You can still reopen a Closed job later.`,
      confirmLabel: 'Close Job Opening',
      variant: 'archive',
      onConfirm: async () => {
        try {
          const res = await changeJobStatus({ jobId, status: 'CLOSED' }).unwrap();
          const count = Number(res?.auto_not_selected_count ?? 0);
          showToastMessage(
            count > 0
              ? `Closed "${jobTitle}". ${count} non-shortlisted applicant(s) set to Not Selected.`
              : `Job "${jobTitle}" closed successfully.`,
            'success'
          );
        } catch (err: any) {
          showToastMessage(err?.data?.detail || 'Failed to close job.', 'error');
        }
      },
    });
  };

  const handleReopenJob = async (jobId: number | string | undefined, jobTitle: string) => {
    if (!jobId) return;
    try {
      await changeJobStatus({ jobId, status: 'ACTIVE' }).unwrap();
      showToastMessage(`Job "${jobTitle}" reopened and is now Active.`, 'success');
    } catch (err: any) {
      const detail = String(err?.data?.detail || 'Failed to reopen job.');
      showToastMessage(detail, 'error');
      if (detail.toLowerCase().includes('deadline') || detail.toLowerCase().includes('cap')) {
        const target = (jobs as Job[]).find(
          (j) => String(j.job_id || j.id) === String(jobId) || String(j.id) === String(jobId)
        );
        if (target) {
          setModalState({ type: 'edit', selectedJob: target });
        }
      }
    }
  };

  const handlePublishJob = async (jobId: number | string | undefined, jobTitle: string) => {
    if (!jobId) return;
    try {
      await changeJobStatus({ jobId, status: 'ACTIVE' }).unwrap();
      showToastMessage(`Job "${jobTitle}" published and is now Active.`, 'success');
    } catch (err: any) {
      showToastMessage(err?.data?.detail || 'Failed to publish job.', 'error');
    }
  };

  const handleArchiveJob = async (jobId: number | string | undefined, jobTitle: string) => {
    if (!jobId) return;
    setConfirmModal({
      isOpen: true,
      title: 'Archive Position',
      message: `Are you sure you want to archive "${jobTitle}"? Archived jobs are hidden from normal lists and applicant views and cannot be reopened.`,
      confirmLabel: 'Archive Position',
      variant: 'archive',
      onConfirm: async () => {
        try {
          await changeJobStatus({ jobId, status: 'ARCHIVED' }).unwrap();
          showToastMessage(`Job "${jobTitle}" archived successfully.`, 'success');
        } catch (err: any) {
          showToastMessage(err?.data?.detail || 'Failed to archive job. Please try again.', 'error');
        }
      },
    });
  };

  const handleUnarchiveJob = async (jobId: number | string | undefined, jobTitle: string) => {
    return handleReopenJob(jobId, jobTitle);
  };

  const handleDeleteJob = async (jobId: number | string | undefined, jobTitle: string) => {
    if (!jobId) return;
    setConfirmModal({
      isOpen: true,
      title: 'Delete Position Permanently',
      message: `Are you sure you want to permanently remove "${jobTitle}"? This action cannot be undone and will delete all associated applications.`,
      confirmLabel: 'Delete Permanently',
      variant: 'delete',
      onConfirm: async () => {
        try {
          await deleteJob(jobId).unwrap();
          showToastMessage(`Job "${jobTitle}" removed successfully!`, 'success');
        } catch {
          showToastMessage('Failed to delete job. Please try again.', 'error');
        }
      },
    });
  };

  const [searchParams] = useSearchParams();
  const urlSearch = searchParams.get('search') || '';
  const urlJobId = searchParams.get('jobId') || '';

  const [searchQuery, setSearchQuery] = useState<string>(urlSearch);

  useEffect(() => {
    setSearchQuery(urlSearch);
  }, [urlSearch]);

  const updateSearchQuery = (val: string) => {
    setSearchQuery(val);
    if (typeof window !== 'undefined') {
      const trimmed = val.trim();
      const nextUrl = trimmed ? `/hr/jobs?search=${encodeURIComponent(trimmed)}` : '/hr/jobs';
      window.history.replaceState(window.history.state, '', nextUrl);
    }
  };

  const [statusFilter, setStatusFilter] = useState<string>('All Status');
  const [deptFilter, setDeptFilter] = useState<string>('All Departments');
  const [customWeightsOnly, setCustomWeightsOnly] = useState<boolean>(false);
  const [sortBy, setSortBy] = useState<JobSortOption>('newest');
  const [viewMode, setViewMode] = useState<JobViewMode>('cards');
  const [showSuggestions, setShowSuggestions] = useState<boolean>(false);

  useEffect(() => {
    if (!urlJobId || !(jobs as Job[]).length) return;
    const matched = (jobs as Job[]).find(
      (j) => String(j.job_id || j.id) === urlJobId || String(j.id) === urlJobId
    );
    if (matched) {
      setModalState({ type: 'view', selectedJob: matched });
      if (typeof window !== 'undefined') {
        const params = new URLSearchParams(window.location.search);
        params.delete('jobId');
        const nextQuery = params.toString();
        const nextUrl = nextQuery ? `/hr/jobs?${nextQuery}` : '/hr/jobs';
        window.history.replaceState(window.history.state, '', nextUrl);
      }
    }
  }, [urlJobId, jobs]);

  const [currentPage, setCurrentPage] = useState<number>(1);
  const itemsPerPage = viewMode === 'table' ? 15 : 10;

  const metrics = useMemo(() => {
    const allJobs = jobs as Job[];
    const getSt = (j: Job) => (j.status || (j.is_active ? 'ACTIVE' : 'ARCHIVED')).toUpperCase();
    const total = allJobs.length;
    const active = allJobs.filter((j) => getSt(j) === 'ACTIVE').length;
    const closed = allJobs.filter((j) => getSt(j) === 'CLOSED').length;
    const draft = allJobs.filter((j) => getSt(j) === 'DRAFT').length;
    const archived = allJobs.filter((j) => getSt(j) === 'ARCHIVED').length;
    const totalApplicants = allJobs.reduce((sum, j) => sum + Number(j.applicant_count ?? 0), 0);
    const customWeighted = allJobs.filter(
      (j) => Boolean(j.scoring_weights) && !areWeightsEqual(j.scoring_weights!, DEFAULT_JOB_SCORING_WEIGHTS)
    ).length;
    return { total, active, closed, draft, archived, totalApplicants, customWeighted };
  }, [jobs]);

  const departments = useMemo(() => {
    const defaults = [
      'Human Resources',
      'Engineering',
      'Information Technology',
      'Marketing',
      'Finance',
      'Operations',
      'Quality Assurance',
      'Maintenance',
      'Environmental',
    ];
    const fromJobs = (jobs as Job[]).map((j) => (j.department || '').trim()).filter(Boolean);
    return ['All Departments', ...Array.from(new Set([...defaults, ...fromJobs]))];
  }, [jobs]);

  const closeModal = () => setModalState({ type: null, selectedJob: null });
  const handleMutationSuccess = () => closeModal();

  const resetAllFilters = () => {
    updateSearchQuery('');
    setStatusFilter('All Status');
    setDeptFilter('All Departments');
    setCustomWeightsOnly(false);
    setSortBy('newest');
  };

  const suggestions = useMemo(() => {
    const q = searchQuery.trim();
    if (!q) return [];
    const ranked = filterAndRankJobs(jobs as Job[], q);
    const seen = new Set<string>();
    const out: string[] = [];
    for (const job of ranked) {
      const title = (job.job_title || job.title || '').trim();
      if (title && !seen.has(title.toLowerCase())) {
        seen.add(title.toLowerCase());
        out.push(title);
        if (out.length >= 5) break;
      }
    }
    return out;
  }, [jobs, searchQuery]);

  const filteredJobs = useMemo(() => {
    const q = searchQuery.trim();
    const rankedBySearch = q ? filterAndRankJobs(jobs as Job[], q) : (jobs as Job[]);

    const searchMatched = q
      ? (() => {
          const ql = q.toLowerCase();
          const seenIds = new Set(rankedBySearch.map((j) => j.id));
          const idMatches = (jobs as Job[]).filter(
            (j) => !seenIds.has(j.id) && (j.job_id || String(j.id) || '').toLowerCase().includes(ql)
          );
          return [...rankedBySearch, ...idMatches];
        })()
      : rankedBySearch;

    const list = searchMatched.filter((job) => {
      const st = (job.status || (job.is_active ? 'ACTIVE' : 'ARCHIVED')).toUpperCase();
      const matchesStatus =
        statusFilter === 'All Status' ||
        (statusFilter === 'Active' && st === 'ACTIVE') ||
        (statusFilter === 'Closed' && st === 'CLOSED') ||
        (statusFilter === 'Draft' && st === 'DRAFT') ||
        (statusFilter === 'Inactive' && (st === 'ARCHIVED' || st === 'CLOSED'));

      const matchesDept = deptFilter === 'All Departments' || job.department === deptFilter;

      const isCustom =
        Boolean(job.scoring_weights) &&
        !areWeightsEqual(job.scoring_weights!, DEFAULT_JOB_SCORING_WEIGHTS);
      const matchesWeights = !customWeightsOnly || isCustom;

      return matchesStatus && matchesDept && matchesWeights;
    });

    if (sortBy === 'applicants') {
      return [...list].sort((a, b) => Number(b.applicant_count ?? 0) - Number(a.applicant_count ?? 0));
    }
    if (sortBy === 'title') {
      return [...list].sort((a, b) =>
        (a.job_title || a.title || '').localeCompare(b.job_title || b.title || '')
      );
    }
    if (q) return list;
    return [...list].sort((a, b) => {
      const dateA = a.created_at ? new Date(a.created_at).getTime() : Number(a.id || 0);
      const dateB = b.created_at ? new Date(b.created_at).getTime() : Number(b.id || 0);
      return dateB - dateA;
    });
  }, [jobs, searchQuery, statusFilter, deptFilter, customWeightsOnly, sortBy]);

  const handleExportCSV = () => {
    if (filteredJobs.length === 0) return;
    const headers = ['Job ID', 'Title', 'Department', 'Location', 'Type', 'Salary', 'Submitted Applications', 'Cap', 'Closing At', 'Status'];
    const escape = (val: unknown) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const rows = filteredJobs.map((j) =>
      [
        escape(j.job_id || j.id),
        escape(j.job_title || j.title),
        escape(j.department),
        escape(j.location),
        escape(j.job_type || j.employment_type),
        escape(j.salary_range),
        Number(j.applicant_count ?? 0),
        escape(j.max_applications ?? ''),
        escape(j.closing_at ?? ''),
        escape(j.status || (j.is_active ? 'ACTIVE' : 'ARCHIVED')),
      ].join(',')
    );
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `hr-job-postings-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    showToastMessage(`Exported ${filteredJobs.length} job posting(s) to CSV.`, 'success');
  };

  const [prevFilters, setPrevFilters] = useState({
    searchQuery,
    statusFilter,
    deptFilter,
    customWeightsOnly,
    sortBy,
    viewMode,
  });
  if (
    prevFilters.searchQuery !== searchQuery ||
    prevFilters.statusFilter !== statusFilter ||
    prevFilters.deptFilter !== deptFilter ||
    prevFilters.customWeightsOnly !== customWeightsOnly ||
    prevFilters.sortBy !== sortBy ||
    prevFilters.viewMode !== viewMode
  ) {
    setPrevFilters({ searchQuery, statusFilter, deptFilter, customWeightsOnly, sortBy, viewMode });
    setCurrentPage(1);
  }

  const totalPages = Math.ceil(filteredJobs.length / itemsPerPage);
  const paginatedJobs = useMemo(() => {
    const startIndex = (currentPage - 1) * itemsPerPage;
    return filteredJobs.slice(startIndex, startIndex + itemsPerPage);
  }, [filteredJobs, currentPage, itemsPerPage]);

  return (
      <div className="bg-[#F8FAFC] text-slate-800 antialiased min-h-screen font-['Inter'] flex flex-col relative overflow-x-clip">
      <Helmet>
        <title>Job Postings | Mariwasa Recruitment HR Portal</title>
      </Helmet>
      <Header />

      {toast && (
        <div className="fixed top-20 left-4 right-4 sm:left-auto sm:right-6 max-w-md z-50 flex items-center gap-3 px-4 py-3 bg-white/95 backdrop-blur-md rounded-xl shadow-sm border border-slate-100 text-sm font-semibold">
          {toast.type === 'success' ? (
            <CheckCircle2 className="text-emerald-500 shrink-0" size={20} />
          ) : (
            <AlertCircle className="text-rose-500 shrink-0" size={20} />
          )}
          <span className="text-slate-800 break-words flex-1">{toast.message}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="text-slate-400 hover:text-slate-600 p-1 rounded-lg ml-2 cursor-pointer shrink-0"
          >
            <X size={15} />
          </button>
        </div>
      )}

      <div className="flex flex-1 min-w-0 relative">
        <Sidebar />
        <main className={`${portalPageClassName} overflow-x-hidden flex flex-col gap-5 sm:gap-6`}>
          <JobManagementHeader
            onCreateJob={() => setModalState({ type: 'create', selectedJob: null })}
            onExportCsv={handleExportCSV}
            canExport={filteredJobs.length > 0}
          />

          {/* Executive KPI Summary Strip */}
          <div className="grid grid-cols-1 min-[420px]:grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-3 sm:gap-4">
            <button
              type="button"
              onClick={() => {
                setStatusFilter('All Status');
                setCustomWeightsOnly(false);
              }}
              className={`relative overflow-hidden text-left p-5 rounded-2xl border bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)] transition-all duration-200 cursor-pointer group ${
                statusFilter === 'All Status' && !customWeightsOnly
                  ? 'border-[#D10043]/60 ring-2 ring-[#D10043]/10'
                  : 'border-slate-200/80 hover:border-slate-300 hover:shadow-[0_8px_20px_-8px_rgba(15,23,42,0.08)]'
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-3">
                <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider leading-snug">
                  Total Positions
                </span>
                <span className="w-8 h-8 rounded-xl bg-slate-50 border border-slate-200/70 text-slate-600 flex items-center justify-center shrink-0">
                  <Briefcase size={15} />
                </span>
              </div>
              <div className="text-3xl font-semibold text-slate-950 tabular-nums leading-none">
                {isLoading ? '—' : metrics.total}
              </div>
              <div className="text-xs text-slate-500 mt-2 leading-snug">All job requisitions</div>
            </button>

            <button
              type="button"
              onClick={() => {
                setStatusFilter('Active');
                setCustomWeightsOnly(false);
              }}
              className={`relative overflow-hidden text-left p-5 rounded-2xl border bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)] transition-all duration-200 cursor-pointer group ${
                statusFilter === 'Active' && !customWeightsOnly
                  ? 'border-emerald-500/60 ring-2 ring-emerald-500/10'
                  : 'border-slate-200/80 hover:border-slate-300 hover:shadow-[0_8px_20px_-8px_rgba(15,23,42,0.08)]'
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-3">
                <span className="text-xs font-semibold text-emerald-700 uppercase tracking-wider leading-snug">
                  Active Openings
                </span>
                <span className="w-8 h-8 rounded-xl bg-emerald-50 border border-emerald-100 text-emerald-600 flex items-center justify-center shrink-0">
                  <Sparkles size={15} />
                </span>
              </div>
              <div className="text-3xl font-semibold text-slate-950 tabular-nums leading-none">
                {isLoading ? '—' : metrics.active}
              </div>
              <div className="text-xs text-slate-500 mt-2 leading-snug">Open for applications</div>
            </button>

            <button
              type="button"
              onClick={() => {
                setStatusFilter('Closed');
                setCustomWeightsOnly(false);
              }}
              className={`relative overflow-hidden text-left p-5 rounded-2xl border bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)] transition-all duration-200 cursor-pointer group ${
                statusFilter === 'Closed' && !customWeightsOnly
                  ? 'border-amber-500/60 ring-2 ring-amber-500/10'
                  : 'border-slate-200/80 hover:border-slate-300 hover:shadow-[0_8px_20px_-8px_rgba(15,23,42,0.08)]'
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-3">
                <span className="text-xs font-semibold text-amber-700 uppercase tracking-wider leading-snug">
                  Closed Openings
                </span>
                <span className="w-8 h-8 rounded-xl bg-amber-50 border border-amber-100 text-amber-600 flex items-center justify-center shrink-0">
                  <Archive size={15} />
                </span>
              </div>
              <div className="text-3xl font-semibold text-slate-950 tabular-nums leading-none">
                {isLoading ? '—' : metrics.closed}
              </div>
              <div className="text-xs text-slate-500 mt-2 leading-snug">Can be reopened anytime</div>
            </button>

            <button
              type="button"
              onClick={() => setSortBy(sortBy === 'applicants' ? 'newest' : 'applicants')}
              className={`relative overflow-hidden text-left p-5 rounded-2xl border bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)] transition-all duration-200 cursor-pointer group ${
                sortBy === 'applicants'
                  ? 'border-indigo-400 ring-2 ring-indigo-500/10'
                  : 'border-slate-200/80 hover:border-slate-300 hover:shadow-[0_8px_20px_-8px_rgba(15,23,42,0.08)]'
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-3">
                <span className="text-xs font-semibold text-indigo-700 uppercase tracking-wider leading-snug">
                  Total Applicants
                </span>
                <span className="w-8 h-8 rounded-xl bg-indigo-50 border border-indigo-100 text-indigo-600 flex items-center justify-center shrink-0">
                  <Users size={15} />
                </span>
              </div>
              <div className="text-3xl font-semibold text-slate-950 tabular-nums leading-none">
                {isLoading ? '—' : metrics.totalApplicants}
              </div>
              <div className="text-xs text-slate-500 mt-2 leading-snug">Submitted (excl. withdrawn)</div>
            </button>

            <button
              type="button"
              onClick={() => setCustomWeightsOnly((prev) => !prev)}
              className={`col-span-1 min-[420px]:col-span-2 sm:col-span-1 relative overflow-hidden text-left p-4 sm:p-5 rounded-2xl border bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)] transition-all duration-200 cursor-pointer group ${
                customWeightsOnly
                  ? 'border-[#D10043]/60 ring-2 ring-[#D10043]/10'
                  : 'border-slate-200/80 hover:border-slate-300 hover:shadow-[0_8px_20px_-8px_rgba(15,23,42,0.08)]'
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-3">
                <span className="text-xs font-semibold text-[#D10043] uppercase tracking-wider leading-snug">
                  Custom Scoring
                </span>
                <span className="w-8 h-8 rounded-xl bg-rose-50 border border-rose-100 text-[#D10043] flex items-center justify-center shrink-0">
                  <Sliders size={15} />
                </span>
              </div>
              <div className="text-3xl font-semibold text-slate-950 tabular-nums leading-none">
                {isLoading ? '—' : metrics.customWeighted}
              </div>
              <div className="text-xs text-slate-500 mt-2 leading-snug">Per-role matching weights</div>
            </button>
          </div>

          <JobSearchAndFilter
            searchQuery={searchQuery}
            setSearchQuery={updateSearchQuery}
            statusFilter={statusFilter}
            setStatusFilter={setStatusFilter}
            deptFilter={deptFilter}
            setDeptFilter={setDeptFilter}
            departments={departments}
            showSuggestions={showSuggestions}
            setShowSuggestions={setShowSuggestions}
            suggestions={suggestions}
            sortBy={sortBy}
            setSortBy={setSortBy}
            viewMode={viewMode}
            setViewMode={setViewMode}
            customWeightsOnly={customWeightsOnly}
            setCustomWeightsOnly={setCustomWeightsOnly}
            showArchived={showArchived}
            setShowArchived={setShowArchived}
            totalFiltered={filteredJobs.length}
            totalCount={(jobs as Job[]).length}
            statusCounts={{
              all: metrics.total,
              active: metrics.active,
              closed: metrics.closed,
              draft: metrics.draft,
              archived: metrics.archived,
              customWeights: metrics.customWeighted,
            }}
            onResetFilters={resetAllFilters}
          />

          {isLoading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((n) => (
                <div
                  key={n}
                  className="bg-white rounded-xl border border-slate-200/80 p-5 animate-pulse space-y-3"
                >
                  <div className="h-5 w-56 bg-slate-200 rounded-md" />
                  <div className="h-3.5 w-72 bg-slate-100 rounded-md" />
                </div>
              ))}
            </div>
          ) : error ? (
            <div className="bg-rose-50 border border-rose-200 text-rose-700 p-5 rounded-xl text-center text-sm font-semibold">
              {error}
            </div>
          ) : (
            <>
              <JobList
                jobs={paginatedJobs}
                viewMode={viewMode}
                onEdit={(job) => setModalState({ type: 'edit', selectedJob: job })}
                onView={(job) => setModalState({ type: 'view', selectedJob: job })}
                onViewApplicants={(job) => setModalState({ type: 'applicants', selectedJob: job })}
                onCloseJob={handleCloseJob}
                onReopenJob={handleReopenJob}
                onPublishJob={handlePublishJob}
                onArchive={handleArchiveJob}
                onUnarchive={handleUnarchiveJob}
                onDelete={handleDeleteJob}
                onResetFilters={resetAllFilters}
              />

              {totalPages > 1 && (
                <div className="mt-2 flex flex-col sm:flex-row items-center justify-between gap-3 bg-white px-5 py-3.5 rounded-xl border border-slate-200/90 shadow-2xs">
                  <div className="text-xs sm:text-sm text-slate-500">
                    Showing {(currentPage - 1) * itemsPerPage + 1}–
                    {Math.min(currentPage * itemsPerPage, filteredJobs.length)} of {filteredJobs.length} positions
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setCurrentPage((p) => Math.max(p - 1, 1))}
                      disabled={currentPage === 1}
                      className="inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                    >
                      <ChevronLeft size={14} /> Prev
                    </button>
                    <span className="px-2 text-xs font-semibold text-slate-700">
                      {currentPage} / {totalPages}
                    </span>
                    <button
                      type="button"
                      onClick={() => setCurrentPage((p) => Math.min(p + 1, totalPages))}
                      disabled={currentPage === totalPages}
                      className="inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                    >
                      Next <ChevronRight size={14} />
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </main>
      </div>

      <CreateJobModal
        isOpen={modalState.type === 'create'}
        onClose={closeModal}
        onSuccess={handleMutationSuccess}
      />

      <EditJobModal
        isOpen={modalState.type === 'edit'}
        jobData={modalState.selectedJob}
        onClose={closeModal}
        onSuccess={handleMutationSuccess}
      />

      <ViewJobDetailsModal
        isOpen={modalState.type === 'view'}
        job={modalState.selectedJob}
        onEdit={(job) => setModalState({ type: 'edit', selectedJob: job })}
        onClose={closeModal}
      />

      <JobApplicantsDrawer
        isOpen={modalState.type === 'applicants'}
        job={modalState.selectedJob}
        onClose={closeModal}
      />

      {confirmModal.isOpen && (
        <div className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center z-50 p-4">
          <div className="bg-white w-full max-w-md rounded-xl border border-slate-200 shadow-lg overflow-hidden p-6 sm:p-7">
            <div
              className={`flex items-center justify-center w-12 h-12 rounded-xl mb-4 mx-auto border ${
                confirmModal.variant === 'archive'
                  ? 'bg-amber-50 border-amber-200 text-amber-600'
                  : 'bg-rose-50 border-rose-200 text-rose-600'
              }`}
            >
              {confirmModal.variant === 'archive' ? (
                <Archive className="w-5 h-5" />
              ) : (
                <Trash2 className="w-5 h-5" />
              )}
            </div>

            <h3 className="text-base sm:text-lg font-semibold text-slate-900 text-center mb-1.5">
              {confirmModal.title}
            </h3>
            <p className="text-xs sm:text-sm text-slate-500 text-center leading-relaxed mb-6">
              {confirmModal.message}
            </p>

            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setConfirmModal({ ...confirmModal, isOpen: false })}
                className="flex-1 h-10 px-4 border border-slate-200 text-slate-700 rounded-xl text-xs sm:text-sm font-semibold hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  if (confirmModal.onConfirm) confirmModal.onConfirm();
                  setConfirmModal({ ...confirmModal, isOpen: false });
                }}
                className={`flex-1 h-10 px-4 text-white rounded-xl text-xs sm:text-sm font-semibold ${
                  confirmModal.variant === 'archive'
                    ? 'bg-amber-600 hover:bg-amber-700'
                    : 'bg-rose-600 hover:bg-rose-700'
                }`}
              >
                {confirmModal.confirmLabel || 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default HRJobManagementPage;
