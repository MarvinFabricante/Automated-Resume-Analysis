import { portalPageClassName } from '@/styles/portal';
import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { Helmet } from 'react-helmet-async';
import { useNavigate, useSearchParams } from '@/utils/navigation';
import Header from '../../components/layout/Header';
import Sidebar from '../../components/layout/Sidebar';
import ScheduleInterviewModal from '../../components/modals/hr/ScheduleInterviewModal';
import ViewCandidateDetailsModal from '../../components/modals/hr/ViewCandidateDetailsModal';

// Screening components
import ScreeningHeader from '../../components/hr/screening/ScreeningHeader';
import SearchAndFilter from '../../components/hr/screening/SearchAndFilter';
import BulkActionBar from '../../components/hr/screening/BulkActionBar';
import CandidateList from '../../components/hr/screening/CandidateList';
import Pagination from '../../components/hr/screening/Pagination';

import { AlertCircle, CheckCircle2, X, Archive, Sliders, Layers, List, Play, ChevronRight, UserCheck } from 'lucide-react';
import {
  useGetApplicationsQuery,
  useGetShortlistEligibleApplicationsQuery,
  useUpdateApplicationStatusMutation,
  useDeleteApplicationMutation,
  useGetJobsQuery,
  useCreateShortlistRosterMutation
} from '../../redux/api/apiSlice';
import {
  isWithdrawnStatus,
  isPassedStatus,
  isNotSelectedStatus,
} from '../../utils/applicationTracker';
import StartScreeningModal from '../../components/hr/screening/StartScreeningModal';
import FinalizeShortlistModal from '../../components/hr/screening/FinalizeShortlistModal';
import ScreeningWorkflowBoard from '../../components/hr/screening/ScreeningWorkflowBoard';
import ShortlistRostersList from '../../components/hr/screening/ShortlistRostersList';
import { exportToCSV } from '../../utils/exportUtils';
import { filterAndRankJobs, filterAndRankCandidates } from '../../utils/jobSearch';
import {
  matchesPositionFilter,
  sortCandidatesByOption,
} from '../../utils/hrAnalytics';

interface ConfirmModalState {
  isOpen: boolean;
  title: string;
  message: string;
  onConfirm: (() => void) | null;
}

interface ToastState {
  message: string;
  type: 'success' | 'error';
}

const ScreeningPortal: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const searchKey = searchParams.toString();
  const { data: candidates = [], isLoading, isFetching, refetch } = useGetApplicationsQuery();
  const { data: shortlistEligibleCandidates = [], refetch: refetchShortlistEligible } = useGetShortlistEligibleApplicationsQuery();
  const [updateStatus] = useUpdateApplicationStatusMutation();
  const [deleteApplication] = useDeleteApplicationMutation();
  const { data: rawJobs = [] } = useGetJobsQuery();
  const [createShortlistRoster] = useCreateShortlistRosterMutation();

  const refreshAllCandidates = () => {
    refetch();
    refetchShortlistEligible();
  };

  // Active Main Tab: 'workflow' | 'shortlists' | 'pool'
  const initialTabParam = searchParams.get('tab');
  const [activeTab, setActiveTab] = useState<'workflow' | 'shortlists' | 'pool'>(
    initialTabParam === 'shortlists' || initialTabParam === 'pool' ? initialTabParam : 'workflow'
  );

  // Screening Configuration
  const [screeningConfig, setScreeningConfig] = useState<{
    jobId: number | string;
    jobTitle: string;
    minThreshold: number;
    statusFilters: string[];
  } | null>(null);

  const [startModalOpen, setStartModalOpen] = useState<boolean>(false);
  const [finalizeModalOpen, setFinalizeModalOpen] = useState<boolean>(false);
  const [finalizeCandidateIds, setFinalizeCandidateIds] = useState<(number | string)[]>([]);

  const handleTabChange = useCallback(
    (nextTab: 'workflow' | 'shortlists' | 'pool') => {
      setActiveTab(nextTab);
      const next = new URLSearchParams(searchParams.toString());
      if (nextTab === 'workflow') {
        next.delete('tab');
      } else {
        next.set('tab', nextTab);
      }
      setSearchParams(next, { replace: true });
    },
    [searchParams, setSearchParams]
  );

  useEffect(() => {
    const params = new URLSearchParams(searchKey);
    const tabParam = params.get('tab');
    if (tabParam === 'shortlists' || tabParam === 'workflow' || tabParam === 'pool') {
      setActiveTab(tabParam);
    }
    const rosterIdParam = params.get('rosterId');
    if (rosterIdParam) {
      navigate(`/hr/screening/shortlist/${rosterIdParam}`, { replace: true });
    }
  }, [searchKey, navigate]);

  // Auto-initialize or update screeningConfig when URL ?job= param changes or jobs load
  useEffect(() => {
    if (rawJobs.length === 0) return;
    const jobParam = searchParams.get('job');
    if (jobParam) {
      const targetJob = rawJobs.find(
        (j: any) => (j.job_title || j.title || '').toLowerCase() === jobParam.toLowerCase()
      );
      if (
        targetJob &&
        (!screeningConfig ||
          screeningConfig.jobTitle.toLowerCase() !== (targetJob.job_title || targetJob.title || '').toLowerCase())
      ) {
        setScreeningConfig({
          jobId: targetJob.id || targetJob.job_id,
          jobTitle: targetJob.job_title || targetJob.title || 'Position',
          minThreshold: screeningConfig?.minThreshold ?? 80,
          statusFilters: screeningConfig?.statusFilters ?? ['Submitted', 'Under Review'],
        });
      }
      return;
    }

    if (!screeningConfig) {
      const defaultJob = rawJobs.find((j: any) => j.is_active !== false) || rawJobs[0];
      if (defaultJob) {
        setScreeningConfig({
          jobId: defaultJob.id || defaultJob.job_id,
          jobTitle: defaultJob.job_title || defaultJob.title || 'Position',
          minThreshold: 80,
          statusFilters: ['Submitted', 'Under Review'],
        });
      }
    }
  }, [rawJobs, screeningConfig, searchParams]);

  // Handle finalization of a shortlist roster
  const handleFinalizeShortlist = async (
    name: string,
    notes: string,
    options?: {
      non_shortlisted_action: 'keep_under_review' | 'notify_on_finalize' | 'decide_later';
      finalize: boolean;
      confirm_notify_non_shortlisted: boolean;
    }
  ) => {
    if (!screeningConfig) return;
    await createShortlistRoster({
      job_id: Number(screeningConfig.jobId),
      name,
      notes,
      application_ids: finalizeCandidateIds.map(Number),
      non_shortlisted_action: options?.non_shortlisted_action ?? 'keep_under_review',
      finalize: options?.finalize ?? true,
      confirm_notify_non_shortlisted: options?.confirm_notify_non_shortlisted ?? false,
    }).unwrap();

    showToastMessage(`Shortlist roster "${name}" saved with ${finalizeCandidateIds.length} candidates!`, 'success');
    refreshAllCandidates();
    handleTabChange('shortlists');
  };

  // Filter & Search states
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [statusFilter, setStatusFilter] = useState<string>("All Status");
  const [jobFilter, setJobFilter] = useState<string>("All Jobs");
  const [scoreFilter, setScoreFilter] = useState<string>("All Scores");
  const [sortBy, setSortBy] = useState<string>("match_desc");
  const [showSuggestions, setShowSuggestions] = useState<boolean>(false);
  const [includeArchived, setIncludeArchived] = useState<boolean>(false);

  // Sync URL query params into state (e.g. from HR Dashboard links or UniversalSearch)
  useEffect(() => {
    const params = new URLSearchParams(searchKey);
    const statusParam = params.get('status');
    const searchParam = params.get('search');
    const jobParam = params.get('job');
    const scoreParam = params.get('score');
    const tabParam = params.get('tab');

    if (tabParam === 'shortlists' || tabParam === 'pool' || tabParam === 'workflow') {
      setActiveTab(tabParam);
    } else if (searchParam || statusParam || scoreParam) {
      setActiveTab('pool');
    }

    if (statusParam) {
      const upper = statusParam.toUpperCase();
      if (upper === 'PENDING' || upper === 'SUBMITTED') {
        setStatusFilter('Submitted');
      } else if (upper === 'ACTIVE_REVIEW') {
        setStatusFilter('In Pipeline');
      } else if (upper === 'REVIEWED' || upper === 'SCREENED' || upper === 'UNDER REVIEW') {
        setStatusFilter('Under Review');
      } else if (upper === 'SHORTLISTED') {
        setStatusFilter('Shortlisted');
      } else if (upper === 'INTERVIEWED') {
        setStatusFilter('Interviewed');
      } else if (upper === 'ACCEPTED' || upper === 'PASSED' || upper === 'PASSED INITIAL INTERVIEW') {
        setStatusFilter('Passed initial interview');
      } else if (upper === 'REJECTED' || upper === 'ARCHIVED' || upper === 'NOT SELECTED') {
        setStatusFilter('Not Selected');
      } else if (upper.includes('WITHDRAWN')) {
        setStatusFilter('Withdrawn');
      } else if (upper === 'INTERVIEW' || upper === 'INTERVIEW SCHEDULED') {
        setStatusFilter('Interview Scheduled');
      }
    }

    if (searchParam) {
      setSearchQuery(searchParam);
    }

    if (jobParam) {
      setJobFilter(jobParam);
    }

    if (scoreParam) {
      setScoreFilter(scoreParam);
    }
  }, [searchKey]);

  // Deep-link candidate detail modal when candidateId param is present
  useEffect(() => {
    const candidateIdParam = new URLSearchParams(searchKey).get('candidateId');
    if (candidateIdParam && candidates.length > 0) {
      const found = candidates.find((c: any) => String(c.id) === String(candidateIdParam));
      if (found) {
        setSelectedCandidate(found);
        setDetailsModalOpen(true);
      }
    }
  }, [searchKey, candidates]);

  // View & Pagination states
  const [viewMode, setViewMode] = useState<"cards" | "table">("cards");
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [itemsPerPage, setItemsPerPage] = useState<number | 'all'>(10);

  // Selection state for Batch Actions & Comparison
  const [selectedIds, setSelectedIds] = useState<(string | number)[]>([]);

  // Modals state
  const [interviewModalOpen, setInterviewModalOpen] = useState<boolean>(false);
  const [detailsModalOpen, setDetailsModalOpen] = useState<boolean>(false);
  const [selectedCandidate, setSelectedCandidate] = useState<any>(null);

  // Custom Toast Notification State
  const [toast, setToast] = useState<ToastState | null>(null);

  // Custom Confirmation Modal State
  const [confirmModal, setConfirmModal] = useState<ConfirmModalState>({
    isOpen: false,
    title: '',
    message: '',
    onConfirm: null
  });

  const showToastMessage = (message: string, type: 'success' | 'error' = 'success') => {
    setToast({ message, type });
    setTimeout(() => {
      setToast(null);
    }, 4000);
  };

  // Compute overall KPI statistics (exclude Withdrawn & Archived/Not Selected from active totals)
  const stats = useMemo(() => {
    const nonArchived = candidates.filter((c: any) => {
      const st = (c.status || '').toLowerCase();
      return st !== 'archived' && !isNotSelectedStatus(st) && !isWithdrawnStatus(st);
    });
    return {
      total: nonArchived.length,
      pending: candidates.filter((c: any) => {
        const st = (c.status || '').toLowerCase();
        return st === 'submitted' || st === 'pending';
      }).length,
      interview: candidates.filter((c: any) => {
        const st = (c.status || '').toLowerCase();
        return ['interview scheduled', 'interviewed', 'technical interview', 'final interview'].includes(st);
      }).length,
      accepted: candidates.filter((c: any) => {
        const st = (c.status || '').toLowerCase();
        return st === 'shortlisted' || isPassedStatus(st);
      }).length,
      highMatch: nonArchived.filter((c: any) => (c.matchScore || 0) >= 80).length,
      archived: candidates.filter((c: any) => {
        const st = (c.status || '').toLowerCase();
        return st === 'archived' || isNotSelectedStatus(st);
      }).length
    };
  }, [candidates]);

  // Compute job position options with applicant count
  const jobOptions = useMemo(() => {
    const counts: Record<string, number> = {};
    candidates.forEach((c: any) => {
      if (c.preferredJob) {
        counts[c.preferredJob] = (counts[c.preferredJob] || 0) + 1;
      }
    });
    return Object.entries(counts).map(([title, count]) => ({ title, count }));
  }, [candidates]);

  // Count hidden archived records that match current search query
  const hiddenArchivedMatchCount = useMemo(() => {
    if (!searchQuery.trim() || includeArchived || statusFilter === 'Archived' || statusFilter === 'All With Archived') {
      return 0;
    }
    const q = searchQuery.toLowerCase().trim();
    return candidates.filter((c: any) => {
      const isArchived = (c.status || '').toLowerCase() === 'archived';
      if (!isArchived) return false;
      const matchesName = c.name && c.name.toLowerCase().includes(q);
      const matchesJob = c.preferredJob && c.preferredJob.toLowerCase().includes(q);
      const matchesEmail = c.email && c.email.toLowerCase().includes(q);
      const matchesLocation = c.location && c.location.toLowerCase().includes(q);
      const matchesDegree = (c.degree || '').toLowerCase().includes(q) || (c.college || '').toLowerCase().includes(q);
      const matchesSkills = Array.isArray(c.skills) && c.skills.some((s: string) => (s || '').toLowerCase().includes(q));
      return matchesName || matchesJob || matchesEmail || matchesLocation || matchesDegree || matchesSkills;
    }).length;
  }, [candidates, searchQuery, includeArchived, statusFilter]);

  // Reset pagination whenever filters or sort order change
  useEffect(() => {
    setCurrentPage(1);
  }, [jobFilter, statusFilter, scoreFilter, sortBy, searchQuery, includeArchived]);

  // Filtering and sorting candidates
  const filteredCandidates = useMemo(() => {
    const filtered = candidates.filter((c: any) => {
      const rawStatus = (c.status || 'Submitted').toLowerCase();
      const normStatus = (
        rawStatus === 'pending' ? 'submitted' :
          rawStatus === 'reviewed' || rawStatus === 'screened' ? 'under review' :
            rawStatus === 'rejected' || rawStatus === 'archived' ? 'not selected' :
              rawStatus
      );

      // Status filtering
      if (statusFilter === "Archived" || statusFilter === "Not Selected") {
        if (normStatus !== "not selected" && rawStatus !== "archived") return false;
      } else if (statusFilter === "In Pipeline") {
        if (!['under review', 'shortlisted', 'interview scheduled', 'interviewed', 'assessment', 'final interview', 'on hold', 'reviewed', 'screened', 'technical interview', 'interview'].includes(rawStatus) && !['under review', 'shortlisted', 'interview scheduled', 'interviewed', 'assessment', 'final interview', 'on hold'].includes(normStatus)) return false;
      } else if (statusFilter === "Withdrawn") {
        if (!isWithdrawnStatus(c.status)) return false;
      } else if (statusFilter === "Passed initial interview" || statusFilter === "Passed Initial Interview" || statusFilter === "Passed") {
        if (!isPassedStatus(c.status)) return false;
      } else if (statusFilter === "All With Archived") {
        // Show all including archived and withdrawn
      } else if (statusFilter === "All Status") {
        if (!includeArchived && (normStatus === "not selected" || rawStatus === "archived")) return false;
      } else if (statusFilter === "Interview" || statusFilter === "In Interview" || statusFilter === "Interview Scheduled") {
        if (!['interview scheduled', 'technical interview', 'final interview', 'interview'].includes(rawStatus)) return false;
      } else {
        if (normStatus !== statusFilter.toLowerCase() && rawStatus !== statusFilter.toLowerCase()) return false;
      }

      // Job position filtering (normalized match)
      if (!matchesPositionFilter(c, jobFilter)) {
        return false;
      }

      // Match Score & Soft Eligibility Flag filtering
      const score = c.matchScore || 0;
      const proceededBelowMin = Boolean(c.below_minimum_proceeded || c.eligibility_flag);
      if (scoreFilter === "Below Minimum" && !proceededBelowMin) return false;
      if (scoreFilter === "Met Minimum" && proceededBelowMin) return false;
      if (scoreFilter === "90+" && score < 90) return false;
      if (scoreFilter === "80+" && score < 80) return false;
      if (scoreFilter === "60-79" && (score < 60 || score >= 80)) return false;
      if (scoreFilter === "<60" && score >= 60) return false;

      // Omnisearch (prefix-aware for 1-letter queries, full search for 2+ chars)
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        if (q.length === 1) {
          const nameWords = (c.name || '').toLowerCase().split(/[\s,;/().\-–—]+/).filter((w: string) => w.length >= 2);
          const jobWords = (c.preferredJob || '').toLowerCase().split(/[\s,;/().\-–—]+/).filter(Boolean);
          const matchesSingleLetter =
            (c.name || '').toLowerCase().startsWith(q) ||
            nameWords.some((w: string) => w.startsWith(q)) ||
            (c.preferredJob || '').toLowerCase().startsWith(q) ||
            jobWords.some((w: string) => w.startsWith(q));
          if (!matchesSingleLetter) return false;
        } else {
          const matchesName = c.name && c.name.toLowerCase().includes(q);
          const matchesJob = c.preferredJob && c.preferredJob.toLowerCase().includes(q);
          const matchesEmail = c.email && c.email.toLowerCase().includes(q);
          const matchesLocation = c.location && c.location.toLowerCase().includes(q);
          const matchesDegree = (c.degree || '').toLowerCase().includes(q) || (c.college || '').toLowerCase().includes(q);
          const matchesSkills = Array.isArray(c.skills) && c.skills.some((s: string) => (s || '').toLowerCase().includes(q));
          const matchesDept = c.jobDepartment && c.jobDepartment.toLowerCase().includes(q);
          const matchesCompany = c.company && c.company.toLowerCase().includes(q);
          const matchesSource = (c.source || '').toLowerCase().includes(q) || (c.import_origin || '').toLowerCase().includes(q);

          if (!matchesName && !matchesJob && !matchesEmail && !matchesLocation && !matchesDegree && !matchesSkills && !matchesDept && !matchesCompany && !matchesSource) {
            return false;
          }
        }
      }

      return true;
    });
    return sortCandidatesByOption(filtered, sortBy);
  }, [candidates, statusFilter, jobFilter, scoreFilter, searchQuery, sortBy, includeArchived]);

  // Paginated slice
  const paginatedCandidates = useMemo(() => {
    if (itemsPerPage === 'all') return filteredCandidates;
    const startIndex = (currentPage - 1) * itemsPerPage;
    return filteredCandidates.slice(startIndex, startIndex + itemsPerPage);
  }, [filteredCandidates, currentPage, itemsPerPage]);

  // Autocomplete suggestions divided into Jobs first, then Candidates under that
  const suggestions = useMemo(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed) return [];

    // 1. Matching Jobs (same ranking as Candidate job search)
    const jobPool = rawJobs.length > 0
      ? rawJobs
      : jobOptions.map((opt) => ({
        job_title: opt.title,
        title: opt.title,
        applicant_count: opt.count,
      }));
    const matchedJobs = filterAndRankJobs(jobPool, trimmed)
      .slice(0, 5)
      .map((j: any) => {
        const title = j.job_title || j.title || 'Position';
        const optMatch = jobOptions.find((o) => o.title.toLowerCase() === title.toLowerCase());
        const appCount = optMatch?.count ?? j.applicant_count ?? 0;
        return {
          type: 'job' as const,
          name: title,
          role: `${j.department || 'Department'} • ${appCount} ${appCount === 1 ? 'applicant' : 'applicants'}`,
        };
      });

    // 2. Matching Candidates (ranked by name / word prefix)
    const matchedCandidates = filterAndRankCandidates(candidates, trimmed)
      .slice(0, 6)
      .map((c: any) => ({
        type: 'candidate' as const,
        name: c.name,
        email: c.email,
        role: c.preferredJob,
        score: Math.round(c.matchScore || 0),
      }));

    return [...matchedJobs, ...matchedCandidates];
  }, [candidates, rawJobs, jobOptions, searchQuery]);

  // Check if any non-default filter is applied
  const isFiltered = Boolean(
    searchQuery.trim() ||
    statusFilter !== "All Status" ||
    jobFilter !== "All Jobs" ||
    scoreFilter !== "All Scores" ||
    sortBy !== "match_desc" ||
    includeArchived
  );

  // Reset all filters
  const handleResetFilters = () => {
    setSearchQuery("");
    setStatusFilter("All Status");
    setJobFilter("All Jobs");
    setScoreFilter("All Scores");
    setSortBy("match_desc");
    setIncludeArchived(false);
    setCurrentPage(1);
  };

  // KPI Card quick filter handler
  const handleKpiClick = (type: string) => {
    setCurrentPage(1);

    if (type === 'all' ||
      (type === 'pending' && (statusFilter === 'Submitted' || statusFilter === 'Pending')) ||
      (type === 'interview' && (statusFilter === 'Interview Scheduled' || statusFilter === 'Interview')) ||
      (type === 'accepted' && (statusFilter === 'Shortlisted' || statusFilter === 'Accepted')) ||
      (type === 'archived' && (statusFilter === 'Not Selected' || statusFilter === 'Archived'))) {
      setStatusFilter("All Status");
      setScoreFilter("All Scores");
      setIncludeArchived(false);
      return;
    }

    switch (type) {
      case 'pending':
        setStatusFilter("Submitted");
        setScoreFilter("All Scores");
        setIncludeArchived(false);
        break;
      case 'interview':
        setStatusFilter("Interview Scheduled");
        setScoreFilter("All Scores");
        setIncludeArchived(false);
        break;
      case 'accepted':
        setStatusFilter("Shortlisted");
        setScoreFilter("All Scores");
        setIncludeArchived(false);
        break;
      case 'archived':
        setStatusFilter("Not Selected");
        setScoreFilter("All Scores");
        setIncludeArchived(true);
        break;
      default:
        setStatusFilter("All Status");
        setScoreFilter("All Scores");
        setIncludeArchived(false);
        break;
    }
  };

  // Skill click filter
  const handleSkillClick = (skill: string) => {
    setSearchQuery(skill);
    setCurrentPage(1);
  };

  // Selection toggle (withdrawn applications cannot be selected for bulk actions or comparison)
  const selectableFilteredCandidates = useMemo(
    () => filteredCandidates.filter((c: any) => !isWithdrawnStatus(c.status)),
    [filteredCandidates]
  );

  const handleToggleSelect = (candidateId: string | number) => {
    const target = candidates.find((c: any) => String(c.id) === String(candidateId));
    if (target && isWithdrawnStatus(target.status)) return;
    setSelectedIds(prev =>
      prev.includes(candidateId) ? prev.filter(id => id !== candidateId) : [...prev, candidateId]
    );
  };

  // Select all selectable visible on current filtered set (excludes withdrawn applications)
  const allFilteredSelected =
    selectableFilteredCandidates.length > 0 &&
    selectableFilteredCandidates.every((c: any) => selectedIds.includes(c.id));
  const handleToggleSelectAll = () => {
    if (allFilteredSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(selectableFilteredCandidates.map((c: any) => c.id));
    }
  };

  // Export helper
  const exportCandidatesToCSV = (list: any[], filename: string) => {
    const formatted = list.map(c => ({
      "Candidate Name": c.name || "N/A",
      "Email": c.email || "N/A",
      "Phone": c.phone || "N/A",
      "Target Role": c.preferredJob || "N/A",
      "Match Score (%)": Math.round(c.matchScore || 0),
      "Skills Score (%)": Math.round(c.skillsScore || 0),
      "Experience Score (%)": Math.round(c.experienceScore || 0),
      "Education Score (%)": Math.round(c.educationScore || 0),
      "Status": c.status || "Pending",
      "Location": c.location || "N/A",
      "Applied Date": c.date ? new Date(c.date).toLocaleDateString() : "N/A",
      "Skills": Array.isArray(c.skills) ? c.skills.join(", ") : ""
    }));
    exportToCSV(formatted, filename);
  };

  const handleExport = () => {
    const listToExport = filteredCandidates.length > 0 ? filteredCandidates : candidates;
    exportCandidatesToCSV(listToExport, `Candidates_${jobFilter.replace(/\s+/g, '_')}_${new Date().toISOString().split('T')[0]}`);
  };

  const handleBatchExport = () => {
    const selectedList = candidates.filter((c: any) => selectedIds.includes(c.id));
    exportCandidatesToCSV(selectedList, `Selected_Candidates_${new Date().toISOString().split('T')[0]}`);
  };

  // Compare candidates navigation (exclude withdrawn applications, cap at 3 candidates, preserve filtered job)
  const handleNavigateCompare = () => {
    const activeSelected = selectedIds.filter((id) => {
      const match = candidates.find((c: any) => String(c.id) === String(id));
      return !match || !isWithdrawnStatus(match.status);
    });
    const matchedJob = jobFilter && jobFilter !== "All Jobs"
      ? (rawJobs as any[]).find(
          (j: any) =>
            String(j.title || j.job_title || "").trim().toLowerCase() === jobFilter.trim().toLowerCase()
        )
      : null;

    const params = new URLSearchParams();
    if (activeSelected.length > 3) {
      showToastMessage('You can compare up to 3 candidates at a time. Opening comparison for your first 3 selected candidates.', 'error');
      params.set('ids', activeSelected.slice(0, 3).join(','));
    } else if (activeSelected.length > 0) {
      params.set('ids', activeSelected.join(','));
    }
    if (matchedJob?.id) {
      params.set('jobId', String(matchedJob.id));
    }
    const qs = params.toString();
    navigate(qs ? `/hr/comparecandidates?${qs}` : '/hr/comparecandidates');
  };

  // Modals openers
  const handleOpenInterview = (candidate: any) => {
    if (isWithdrawnStatus(candidate?.status)) {
      showToastMessage('Withdrawn applications cannot be scheduled for interviews.', 'error');
      return;
    }
    if (isPassedStatus(candidate?.status) || isNotSelectedStatus(candidate?.status)) {
      showToastMessage('Resolved applications cannot be scheduled for new interviews.', 'error');
      return;
    }
    setSelectedCandidate(candidate);
    setInterviewModalOpen(true);
  };

  const handleOpenDetails = (candidate: any) => {
    setSelectedCandidate(candidate);
    setDetailsModalOpen(true);
  };

  // Single candidate actions
  const handleUpdateStatus = async (candidateId: string | number, newStatus: string) => {
    try {
      await updateStatus({ id: candidateId, status: newStatus }).unwrap();
      showToastMessage(`Status updated to ${newStatus} & email sent to candidate!`, 'success');
      if (selectedCandidate && selectedCandidate.id === candidateId) {
        setSelectedCandidate((prev: any) => ({ ...prev, status: newStatus }));
      }
      refetchShortlistEligible();
    } catch (error: any) {
      console.error("Failed to update status:", error);
      showToastMessage(error?.data?.detail || "Failed to update status. Please try again.", 'error');
    }
  };

  const handleArchiveApplication = async (candidateId: string | number) => {
    const target = candidates.find((c: any) => String(c.id) === String(candidateId));
    if (target && isWithdrawnStatus(target.status)) {
      showToastMessage('Withdrawn applications cannot be modified.', 'error');
      return;
    }
    try {
      await updateStatus({ id: candidateId, status: "ARCHIVED" }).unwrap();
      showToastMessage("Candidate application archived successfully!", 'success');
      refetchShortlistEligible();
    } catch (error: any) {
      console.error("Failed to archive application:", error);
      showToastMessage(error?.data?.detail || "Failed to archive application. Please try again.", 'error');
    }
  };

  const handleRestoreApplication = async (candidateId: string | number) => {
    try {
      await updateStatus({ id: candidateId, status: "Pending" }).unwrap();
      showToastMessage("Candidate application restored to Pending Review!", 'success');
      refetchShortlistEligible();
    } catch (error: any) {
      console.error("Failed to restore application:", error);
      showToastMessage(error?.data?.detail || "Failed to restore application. Please try again.", 'error');
    }
  };

  const handleDeleteApplication = async (_candidateId: string | number) => {
    showToastMessage(
      'Applicant records cannot be hard-deleted by HR or Admins. Use status updates or the retention policy.',
      'error'
    );
  };

  // Batch actions (withdrawn applications are strictly excluded)
  const handleBatchStatusUpdate = async (newStatus: string) => {
    const eligibleIds = selectedIds.filter((id) => {
      const target = candidates.find((c: any) => String(c.id) === String(id));
      return !target || !isWithdrawnStatus(target.status);
    });
    if (eligibleIds.length === 0) {
      showToastMessage('No eligible active applications selected.', 'error');
      return;
    }
    try {
      for (const id of eligibleIds) {
        await updateStatus({ id, status: newStatus }).unwrap();
      }
      showToastMessage(`Updated ${eligibleIds.length} candidates to ${newStatus} & dispatched email notifications!`, 'success');
      setSelectedIds([]);
      refetchShortlistEligible();
    } catch (error: any) {
      console.error("Batch status update error:", error);
      showToastMessage(error?.data?.detail || "Failed to update some candidates. Please retry.", 'error');
    }
  };

  const handleBatchArchive = () => {
    const eligibleIds = selectedIds.filter((id) => {
      const target = candidates.find((c: any) => String(c.id) === String(id));
      return !target || !isWithdrawnStatus(target.status);
    });
    if (eligibleIds.length === 0) {
      showToastMessage('No eligible active applications selected.', 'error');
      return;
    }
    setConfirmModal({
      isOpen: true,
      title: `Archive ${eligibleIds.length} Candidates`,
      message: `Are you sure you want to archive ${eligibleIds.length} selected applications? You can view or restore them under the Archived status tab.`,
      onConfirm: async () => {
        try {
          for (const id of eligibleIds) {
            await updateStatus({ id, status: "ARCHIVED" }).unwrap();
          }
          showToastMessage(`Successfully archived ${eligibleIds.length} applications!`, 'success');
          setSelectedIds([]);
          refetchShortlistEligible();
        } catch (error: any) {
          console.error("Batch archive error:", error);
          showToastMessage(error?.data?.detail || "Failed to archive some applications.", 'error');
        }
      }
    });
  };

  const handleBatchDelete = () => {
    showToastMessage(
      'Applicant applications cannot be hard-deleted by HR or Admins.',
      'error'
    );
  };

  return (
    <div className="bg-[#F8FAFC] text-slate-800 antialiased min-h-screen flex flex-col font-sans overflow-x-clip">
      <Helmet>
        <title>Screening | Mariwasa Recruitment HR Portal</title>
      </Helmet>

      <Header />

      <div className="flex flex-1 min-w-0">
        <Sidebar />
        <main className={`${portalPageClassName} min-w-0 space-y-6 overflow-x-clip`}>

          {/* Executive Page Header & Mode Navigation */}
          <header className="pb-5 border-b border-slate-200/80 space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-500">
              <span className="inline-flex items-center gap-1.5 text-slate-600">
                <UserCheck size={14} className="text-[#D10043]" />
                <span>Talent Acquisition</span>
              </span>
              <ChevronRight size={12} className="text-slate-400" />
              <span className="text-slate-900 font-semibold">Resume Screening</span>
            </div>

            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
              <div className="min-w-0">
                <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-950 leading-tight">
                  Resume Screening
                </h1>
                <p className="text-sm text-slate-500 mt-1.5 max-w-2xl leading-relaxed">
                  Screen applicants against role requirements, build interview shortlists, and review AI match breakdowns across all openings.
                </p>
              </div>

              {activeTab === 'workflow' && (
                <button
                  type="button"
                  onClick={() => setStartModalOpen(true)}
                  className="w-full sm:w-auto h-10 px-5 bg-[#D10043] hover:bg-[#b5003a] text-white text-sm font-semibold rounded-xl shadow-sm shadow-[#D10043]/20 transition-colors inline-flex items-center justify-center gap-2 cursor-pointer shrink-0 whitespace-nowrap sm:self-start lg:self-auto"
                >
                  <Play size={14} fill="currentColor" />
                  <span>Start Screening</span>
                </button>
              )}
            </div>

            {/* Mode Switcher Tabs */}
            <div
              role="tablist"
              aria-label="Resume screening workspace mode"
              className="flex items-center gap-1 p-1 bg-slate-100/90 rounded-xl border border-slate-200/70 overflow-x-auto max-w-full sm:inline-flex sm:flex-wrap sm:overflow-visible"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'workflow'}
                onClick={() => handleTabChange('workflow')}
                className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-all cursor-pointer whitespace-nowrap ${
                  activeTab === 'workflow'
                    ? 'bg-white text-slate-950 shadow-2xs ring-1 ring-slate-200/70'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Sliders size={15} className={activeTab === 'workflow' ? 'text-[#D10043]' : 'text-slate-400'} />
                <span>Screening Workflow</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'shortlists'}
                onClick={() => handleTabChange('shortlists')}
                className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-all cursor-pointer whitespace-nowrap ${
                  activeTab === 'shortlists'
                    ? 'bg-white text-violet-700 shadow-2xs ring-1 ring-slate-200/70'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Layers size={15} className={activeTab === 'shortlists' ? 'text-violet-600' : 'text-slate-400'} />
                <span>Shortlist Rosters</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'pool'}
                onClick={() => handleTabChange('pool')}
                className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-all cursor-pointer whitespace-nowrap ${
                  activeTab === 'pool'
                    ? 'bg-white text-slate-950 shadow-2xs ring-1 ring-slate-200/70'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <List size={15} className={activeTab === 'pool' ? 'text-[#D10043]' : 'text-slate-400'} />
                <span>All Candidates Pool</span>
              </button>
            </div>
          </header>

          {/* ═══════ TAB 1: SCREENING WORKFLOW & BOARD ═══════ */}
          {activeTab === 'workflow' && (
            screeningConfig ? (
              <ScreeningWorkflowBoard
                jobTitle={screeningConfig.jobTitle}
                jobId={screeningConfig.jobId}
                minThreshold={screeningConfig.minThreshold}
                statusFilters={screeningConfig.statusFilters}
                candidates={shortlistEligibleCandidates}
                onOpenDetails={handleOpenDetails}
                onOpenFinalize={(ids) => {
                  setFinalizeCandidateIds(ids);
                  setFinalizeModalOpen(true);
                }}
                onChangeParams={() => setStartModalOpen(true)}
              />
            ) : (
              <div className="bg-white rounded-2xl border border-slate-200/85 shadow-[0_1px_3px_rgba(15,23,42,0.04)] p-6 sm:p-12 text-center space-y-4">
                <div className="w-14 h-14 rounded-2xl bg-rose-50 border border-rose-100 text-[#D10043] flex items-center justify-center mx-auto">
                  <Sliders size={26} />
                </div>
                <div className="space-y-1.5">
                  <h2 className="text-lg font-semibold text-slate-950">Ready to Screen Resumes</h2>
                  <p className="text-sm text-slate-500 max-w-md mx-auto leading-relaxed">
                    Choose an open position and set a minimum match threshold to separate qualified candidates into a recommended shortlist and talent pool.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setStartModalOpen(true)}
                  className="w-full sm:w-auto h-10 px-5 bg-[#D10043] hover:bg-[#b5003a] text-white text-sm font-semibold rounded-xl shadow-sm shadow-[#D10043]/20 transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Play size={14} fill="currentColor" />
                  <span>Choose Role &amp; Start Screening</span>
                </button>
              </div>
            )
          )}

          {/* ═══════ TAB 2: SHORTLIST ROSTERS ═══════ */}
          {activeTab === 'shortlists' && (
            <ShortlistRostersList
              onOpenRoster={(roster) => navigate(`/hr/screening/shortlist/${roster.id}`)}
              onStartScreening={() => {
                setStartModalOpen(true);
                handleTabChange('workflow');
              }}
            />
          )}

          {/* ═══════ TAB 3: ALL CANDIDATES DATABASE ═══════ */}
          {activeTab === 'pool' && (
            <>
              {/* Header & KPI Summary */}
              <ScreeningHeader
                stats={stats}
                activeStatusFilter={statusFilter}
                activeScoreFilter={scoreFilter}
                onKpiClick={handleKpiClick}
                onExport={handleExport}
                onNavigateCompare={handleNavigateCompare}
                selectedCount={selectedIds.length}
                viewMode={viewMode}
                setViewMode={setViewMode}
                onRefresh={refreshAllCandidates}
                isRefreshing={isFetching}
              />

              {/* Search, Position, Status, Score, and Sort Controls */}
              <SearchAndFilter
                searchQuery={searchQuery}
                setSearchQuery={(q: string) => {
                  setSearchQuery(q);
                  setCurrentPage(1);
                }}
                statusFilter={statusFilter}
                setStatusFilter={(st: string) => {
                  setStatusFilter(st);
                  setCurrentPage(1);
                }}
                jobFilter={jobFilter}
                setJobFilter={(job: string) => {
                  setJobFilter(job);
                  setCurrentPage(1);
                }}
                jobOptions={jobOptions}
                scoreFilter={scoreFilter}
                setScoreFilter={(sf: string) => {
                  setScoreFilter(sf);
                  setCurrentPage(1);
                }}
                sortBy={sortBy}
                setSortBy={setSortBy}
                showSuggestions={showSuggestions}
                setShowSuggestions={setShowSuggestions}
                suggestions={suggestions}
                onResetFilters={handleResetFilters}
                isFiltered={isFiltered}
                includeArchived={includeArchived}
                setIncludeArchived={(val: boolean) => {
                  setIncludeArchived(val);
                  setCurrentPage(1);
                }}
                archivedCount={stats.archived}
                hiddenArchivedMatchCount={hiddenArchivedMatchCount}
              />

              {/* Active Banner when Archived candidates are visible alongside active */}
              {includeArchived && statusFilter !== 'Archived' && (
                <div className="mb-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 p-3.5 sm:p-4 bg-amber-50/90 border border-amber-200/90 rounded-xl text-xs sm:text-sm text-amber-900 shadow-xs animate-in fade-in duration-200">
                  <div className="flex items-center gap-2.5">
                    <div className="p-1.5 bg-amber-100 rounded-xl text-amber-800 shrink-0">
                      <Archive size={15} />
                    </div>
                    <div>
                      <span className="font-semibold">Archived records visible:</span> Both active and archived candidate applications are included in the screening view.
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIncludeArchived(false)}
                    className="px-3 py-1.5 bg-amber-100 hover:bg-amber-200 text-amber-900 font-semibold rounded-xl text-xs transition-all cursor-pointer whitespace-nowrap self-end sm:self-auto shadow-xs"
                  >
                    Hide Archived
                  </button>
                </div>
              )}

              {/* Job Filter Indicator Banner */}
              {jobFilter !== "All Jobs" && (
                <div className="mb-5 bg-rose-50/70 border border-rose-200/70 rounded-xl p-3.5 sm:p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-xs animate-in fade-in duration-200">
                  <div>
                    <h3 className="text-sm sm:text-base font-semibold text-slate-900">
                      Showing applicants for: <span className="text-[#D10043]">{jobFilter}</span>
                    </h3>
                    <p className="text-xs text-slate-500 font-medium mt-0.5">
                      Total matching applicants: <span className="font-semibold text-slate-800">{filteredCandidates.length}</span>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setJobFilter("All Jobs")}
                    className="px-3 py-1.5 bg-white hover:bg-slate-50 rounded-xl text-xs font-semibold text-[#D10043] border border-rose-200 shadow-xs transition-all cursor-pointer self-end sm:self-auto"
                  >
                    Clear Position
                  </button>
                </div>
              )}

              {/* Bulk Action Bar (Visible when 1+ candidates selected) */}
              <BulkActionBar
                selectedCount={selectedIds.length}
                totalFilteredCount={selectableFilteredCandidates.length}
                allSelected={allFilteredSelected}
                onToggleSelectAll={handleToggleSelectAll}
                onClearSelection={() => setSelectedIds([])}
                onCompare={handleNavigateCompare}
                onBatchStatusUpdate={handleBatchStatusUpdate}
                onBatchArchive={handleBatchArchive}
                onBatchDelete={handleBatchDelete}
                onBatchExport={handleBatchExport}
              />

              {/* Candidates Content Area */}
              {isLoading ? (
                <div className="space-y-4">
                  {[1, 2, 3].map((n) => (
                    <div
                      key={n}
                      className="bg-white rounded-2xl border border-slate-200/85 p-5 animate-pulse space-y-4"
                    >
                      <div className="flex items-start justify-between gap-4">
                        <div className="flex items-center gap-3">
                          <div className="w-12 h-12 rounded-xl bg-slate-200" />
                          <div className="space-y-2">
                            <div className="h-4 w-48 bg-slate-200 rounded-md" />
                            <div className="h-3.5 w-64 bg-slate-100 rounded-md" />
                          </div>
                        </div>
                        <div className="h-16 w-56 bg-slate-100 rounded-xl hidden sm:block" />
                      </div>
                      <div className="flex gap-2">
                        <div className="h-6 w-20 bg-slate-100 rounded-lg" />
                        <div className="h-6 w-24 bg-slate-100 rounded-lg" />
                        <div className="h-6 w-16 bg-slate-100 rounded-lg" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <>
                  <CandidateList
                    candidates={paginatedCandidates}
                    viewMode={viewMode}
                    selectedIds={selectedIds}
                    onToggleSelect={handleToggleSelect}
                    onSelectAll={handleToggleSelectAll}
                    onOpenDetails={handleOpenDetails}
                    onOpenInterview={handleOpenInterview}
                    onUpdateStatus={handleUpdateStatus}
                    onArchiveApplication={handleArchiveApplication}
                    onRestoreApplication={handleRestoreApplication}
                    onDeleteApplication={handleDeleteApplication}
                    onSkillClick={handleSkillClick}
                    onResetFilters={handleResetFilters}
                  />

                  {/* Pagination Controls */}
                  <Pagination
                    currentPage={currentPage}
                    totalItems={filteredCandidates.length}
                    itemsPerPage={itemsPerPage}
                    onPageChange={setCurrentPage}
                    onItemsPerPageChange={(val: number | 'all') => {
                      setItemsPerPage(val);
                      setCurrentPage(1);
                    }}
                  />
                </>
              )}

              {/* End of Pool Tab */}
            </>
          )}

        </main>
      </div>

      {/* Start Screening Setup Modal */}
      <StartScreeningModal
        isOpen={startModalOpen}
        onClose={() => setStartModalOpen(false)}
        jobs={rawJobs}
        onStartScreening={(config) => {
          setScreeningConfig(config);
          handleTabChange('workflow');
        }}
        initialJobId={screeningConfig?.jobId}
      />

      {/* Finalize Shortlist Modal */}
      <FinalizeShortlistModal
        isOpen={finalizeModalOpen}
        onClose={() => setFinalizeModalOpen(false)}
        jobId={screeningConfig?.jobId || 0}
        jobTitle={screeningConfig?.jobTitle || 'Shortlist'}
        candidateIds={finalizeCandidateIds}
        onFinalize={handleFinalizeShortlist}
      />

      {/* Schedule Interview Modal */}
      <ScheduleInterviewModal
        isOpen={interviewModalOpen}
        onClose={() => setInterviewModalOpen(false)}
        candidate={selectedCandidate}
        onScheduled={() => {
          showToastMessage('Interview scheduled successfully! Candidate marked as Interview Scheduled.', 'success');
          if (selectedCandidate) {
            setSelectedCandidate((prev: any) => ({ ...prev, status: 'Interview Scheduled' }));
          }
          refreshAllCandidates();
        }}
      />

      {/* View Candidate Details Modal */}
      <ViewCandidateDetailsModal
        isOpen={detailsModalOpen}
        onClose={() => setDetailsModalOpen(false)}
        candidate={selectedCandidate}
        onOpenInterview={handleOpenInterview}
        onUpdateStatus={handleUpdateStatus}
      />

      {/* Custom Confirmation Modal */}
      {confirmModal.isOpen && (
        <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center z-50 p-4">
          <div className="bg-white w-full max-w-md rounded-2xl border border-slate-200 shadow-xl overflow-hidden p-6 space-y-5">
            <div className="flex items-start gap-3.5">
              <div className="flex items-center justify-center w-11 h-11 bg-rose-50 border border-rose-200 rounded-xl text-rose-600 shrink-0">
                <AlertCircle className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="text-base font-semibold text-slate-950">
                  {confirmModal.title}
                </h3>
                <p className="text-sm text-slate-600 leading-relaxed mt-1.5">
                  {confirmModal.message}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setConfirmModal({ ...confirmModal, isOpen: false })}
                className="h-9 px-4 border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 rounded-xl text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  confirmModal.onConfirm?.();
                  setConfirmModal({ ...confirmModal, isOpen: false });
                }}
                className="h-9 px-4 bg-[#D10043] hover:bg-[#b5003a] text-white rounded-xl text-xs sm:text-sm font-semibold shadow-sm transition-colors cursor-pointer"
              >
                Confirm
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast Notification */}
      {toast && (
        <div
          className={`fixed bottom-4 left-4 right-4 sm:left-auto sm:bottom-6 sm:right-6 max-w-md flex items-center gap-3 px-4 py-3.5 rounded-xl shadow-lg border z-50 ${
            toast.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          {toast.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
          )}
          <span className="text-xs sm:text-sm font-medium">{toast.message}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="ml-1 text-slate-400 hover:text-slate-700 cursor-pointer"
            aria-label="Dismiss notification"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
};

export default ScreeningPortal;
