import { portalPageClassName } from '@/styles/portal';
import React, { useEffect, useMemo, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { useNavigate, useSearchParams } from '@/utils/navigation';
import Header from '../../components/layout/Header';
import Sidebar from '../../components/layout/Sidebar';
import { useGetApplicationsQuery } from '../../redux/api/apiSlice';
import { getCandidateSearchRank } from '../../utils/jobSearch';
import {
  getStatusBadgeMeta,
  isActiveApplicationStatus,
  isPassedStatus,
} from '../../utils/applicationTracker';
import HelpTooltip from '../../components/common/HelpTooltip';
import {
  ApplicantDirectoryCard,
  ApplicantDirectoryRow,
  ApplicantPosition,
  GroupedApplicant,
  formatDirectoryDate,
  normalizeSkillsList,
} from '../../components/hr/applicants/ApplicantDirectoryItems';
import {
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Layers,
  LayoutGrid,
  List,
  RotateCcw,
  Search,
  Sparkles,
  UserCheck,
  Users,
  X,
} from 'lucide-react';

type PipelineTab = 'all' | 'active' | 'passed' | 'multi';
type SortOption = 'date_desc' | 'date_asc' | 'score_desc' | 'name_asc';
type DirectoryViewMode = 'table' | 'cards';

const ITEMS_PER_PAGE = 12;

const STATUS_OPTIONS = [
  'Submitted',
  'Under Review',
  'Shortlisted',
  'Interview Scheduled',
  'Interviewed',
  'Passed Initial',
  'Assessment',
  'Final Interview',
  'Selected',
  'Offer Sent',
  'Offer Signed',
  'Offer Accepted',
  'Not Selected',
  'Archived',
  'Withdrawn',
];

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
    const matchedStatus = candidates.filter(
      (p) => getStatusBadgeMeta(p.status).label === selectedStatus
    );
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

function escapeCsvCell(value: string | number | null | undefined): string {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

const ApplicantsList: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const urlPosition = (searchParams.get('position') || '').trim();
  const { data: rawApps = [], isLoading: isLoadingApps } = useGetApplicationsQuery();

  const [pipelineTab, setPipelineTab] = useState<PipelineTab>('all');
  const [search, setSearch] = useState<string>('');
  const [selectedPosition, setSelectedPosition] = useState<string>(urlPosition || 'ALL');
  const [selectedStatus, setSelectedStatus] = useState<string>('ALL');

  useEffect(() => {
    if (urlPosition) {
      setSelectedPosition(urlPosition);
      setCurrentPage(1);
    }
  }, [urlPosition]);
  const [selectedSource, setSelectedSource] = useState<string>('ALL');
  const [sortBy, setSortBy] = useState<SortOption>('date_desc');
  const [viewMode, setViewMode] = useState<DirectoryViewMode>('table');
  const [currentPage, setCurrentPage] = useState<number>(1);

  // Group applications by authenticated user_id first (falling back to email) so one person is never duplicated
  const applicants: GroupedApplicant[] = useMemo(() => {
    if (!Array.isArray(rawApps)) return [];

    const map = new Map<string, GroupedApplicant>();

    rawApps.forEach((app: any) => {
      const contactEmail = (app.contact_email || app.candidate_email || app.email || '')
        .toLowerCase()
        .trim();
      const resumeEmail = (app.resume_email || '').toLowerCase().trim();
      const uid = app.user_id ?? app.applicant_id;
      const personKey = uid ? `uid_${uid}` : contactEmail || resumeEmail;
      if (!personKey) return;

      const appEmails = Array.from(
        new Set(
          [contactEmail, (app.candidate_email || '').toLowerCase().trim(), resumeEmail].filter(
            Boolean
          )
        )
      );

      const appDate = app.created_at || '';
      const rawScore = app.match_score ?? app.matchScore;
      const appScore =
        rawScore !== null &&
        rawScore !== undefined &&
        rawScore !== '' &&
        !Number.isNaN(Number(rawScore))
          ? Number(rawScore)
          : null;
      const resolvedJobTitle =
        app.applied_job_title || app.job?.job_title || app.job_title || 'General Position';
      const appSource = app.source || 'Online';
      const appOrigin = app.import_origin;
      const profileImage = app.profile_image_url || app.profileImage || undefined;
      const location = app.location || app.job?.location || undefined;
      const appSkills = normalizeSkillsList([
        ...normalizeSkillsList(app.matched_skills),
        ...normalizeSkillsList(app.skills),
      ]);

      const positionEntry: ApplicantPosition = {
        id: app.id,
        job_id: app.job_id,
        job_title: resolvedJobTitle,
        department: app.job?.department,
        location: app.job?.location,
        status: app.status || 'Submitted',
        match_score: appScore,
        applied_date: appDate,
        source: appSource,
        import_origin: appOrigin,
        skills: appSkills,
      };

      if (!map.has(personKey)) {
        map.set(personKey, {
          personKey,
          userId: uid ? Number(uid) : undefined,
          email: contactEmail || resumeEmail,
          allEmails: appEmails,
          name: app.candidate_name || contactEmail || resumeEmail,
          phone: app.phone || undefined,
          location,
          profileImage,
          skills: [...appSkills],
          positions: [positionEntry],
          latestStatus: app.status || 'Submitted',
          primaryMatchScore: appScore,
          latestAppliedDate: appDate,
          source: appSource,
          import_origin: appOrigin,
        });
      } else {
        const existing = map.get(personKey)!;
        existing.positions.push(positionEntry);
        appEmails.forEach((em) => {
          if (em && !existing.allEmails.includes(em)) {
            existing.allEmails.push(em);
          }
        });

        // Merge skills without duplicates
        if (appSkills.length > 0) {
          existing.skills = normalizeSkillsList([...existing.skills, ...appSkills]);
        }

        if (!existing.phone && app.phone) {
          existing.phone = app.phone;
        }
        if (!existing.location && location) {
          existing.location = location;
        }
        if (!existing.profileImage && profileImage) {
          existing.profileImage = profileImage;
        }

        // Keep positions ordered newest-first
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
          if (profileImage) {
            existing.profileImage = profileImage;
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
        applicant.source = defaultPrimary.source || applicant.source;
        applicant.import_origin = defaultPrimary.import_origin || applicant.import_origin;
      }
    });

    return grouped;
  }, [rawApps]);

  // Summary metrics
  const metrics = useMemo(() => {
    const total = applicants.length;
    const active = applicants.filter((a) =>
      a.positions.some((p) => isActiveApplicationStatus(p.status))
    ).length;
    const passed = applicants.filter((a) =>
      a.positions.some((p) => isPassedStatus(p.status))
    ).length;
    const multiRole = applicants.filter((a) => a.positions.length > 1).length;
    return { total, active, passed, multiRole };
  }, [applicants]);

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
        // Pipeline quick tab
        if (pipelineTab === 'active') {
          if (!applicant.positions.some((p) => isActiveApplicationStatus(p.status))) return false;
        } else if (pipelineTab === 'passed') {
          if (!applicant.positions.some((p) => isPassedStatus(p.status))) return false;
        } else if (pipelineTab === 'multi') {
          if (applicant.positions.length <= 1) return false;
        }

        // Search filter (name, email, applied positions, skills)
        let matchSearch = true;
        if (trimmedSearch) {
          const emailsToCheck =
            applicant.allEmails.length > 0 ? applicant.allEmails : [applicant.email];
          matchSearch = emailsToCheck.some(
            (em) =>
              getCandidateSearchRank(
                {
                  name: applicant.name,
                  email: em,
                  job_title: applicant.positions.map((p) => p.job_title).join(' '),
                  skills: applicant.skills,
                },
                trimmedSearch
              ) !== null
          );
        }

        // Position filter
        const matchPosition =
          selectedPosition === 'ALL' ||
          applicant.positions.some(
            (p) => p.job_title.toLowerCase() === selectedPosition.toLowerCase()
          );

        // Status filter
        const matchStatus =
          selectedStatus === 'ALL' ||
          applicant.positions.some((p) => getStatusBadgeMeta(p.status).label === selectedStatus);

        // Source filter
        const matchSource =
          selectedSource === 'ALL' ||
          (selectedSource === 'Online' &&
            applicant.positions.some((p) => (p.source || 'Online').toLowerCase().includes('online'))) ||
          (selectedSource === 'Imported' &&
            applicant.positions.some((p) => !(p.source || 'Online').toLowerCase().includes('online')));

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
        return dateB.localeCompare(dateA);
      });
  }, [
    applicants,
    pipelineTab,
    search,
    selectedPosition,
    selectedStatus,
    selectedSource,
    sortBy,
  ]);

  // Pagination
  const totalPages = Math.max(1, Math.ceil(filteredApplicants.length / ITEMS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const startIndex = (safePage - 1) * ITEMS_PER_PAGE;
  const paginatedApplicants = useMemo(() => {
    return filteredApplicants.slice(startIndex, startIndex + ITEMS_PER_PAGE);
  }, [filteredApplicants, startIndex]);

  const showingStart = filteredApplicants.length === 0 ? 0 : startIndex + 1;
  const showingEnd = Math.min(startIndex + ITEMS_PER_PAGE, filteredApplicants.length);

  const hasActiveFilters =
    pipelineTab !== 'all' ||
    Boolean(search.trim()) ||
    selectedPosition !== 'ALL' ||
    selectedStatus !== 'ALL' ||
    selectedSource !== 'ALL';

  const resetAllFilters = () => {
    setPipelineTab('all');
    setSearch('');
    setSelectedPosition('ALL');
    setSelectedStatus('ALL');
    setSelectedSource('ALL');
    setSortBy('date_desc');
    setCurrentPage(1);
  };

  const handleOpenProfile = (email: string) => {
    navigate(`/hr/applicant/${encodeURIComponent(email)}`);
  };

  const handleExportCsv = () => {
    if (filteredApplicants.length === 0) return;
    const headers = [
      'Applicant Name',
      'Email',
      'Phone',
      'Primary Position',
      'Total Positions',
      'Status',
      'ATS Match %',
      'Source',
      'Skills',
      'Date Applied',
    ];
    const rows = filteredApplicants.map((applicant) => {
      const primaryPos = selectPrimaryPosition(
        applicant.positions,
        selectedPosition,
        selectedStatus
      );
      const statusLabel = getStatusBadgeMeta(primaryPos?.status || applicant.latestStatus).label;
      const scoreVal =
        primaryPos?.match_score !== null && primaryPos?.match_score !== undefined
          ? `${Math.round(primaryPos.match_score)}%`
          : 'Not Scored';
      const sourceText = !(primaryPos?.source || applicant.source || 'Online')
        .toLowerCase()
        .includes('online')
        ? `Imported${primaryPos?.import_origin || applicant.import_origin ? ` (${primaryPos?.import_origin || applicant.import_origin})` : ''}`
        : 'Online';

      return [
        applicant.name,
        applicant.email,
        applicant.phone || '',
        primaryPos?.job_title || 'General Position',
        applicant.positions.length,
        statusLabel,
        scoreVal,
        sourceText,
        applicant.skills.join('; '),
        formatDirectoryDate(primaryPos?.applied_date || applicant.latestAppliedDate),
      ]
        .map(escapeCsvCell)
        .join(',');
    });

    const csvContent = `\uFEFF${headers.map(escapeCsvCell).join(',')}\n${rows.join('\n')}`;
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `applicants-directory-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const pageNumbers = useMemo(() => {
    const pages: Array<number | 'ellipsis'> = [];
    if (totalPages <= 7) {
      for (let i = 1; i <= totalPages; i++) pages.push(i);
      return pages;
    }
    pages.push(1);
    if (safePage > 3) pages.push('ellipsis');
    const start = Math.max(2, safePage - 1);
    const end = Math.min(totalPages - 1, safePage + 1);
    for (let i = start; i <= end; i++) pages.push(i);
    if (safePage < totalPages - 2) pages.push('ellipsis');
    pages.push(totalPages);
    return pages;
  }, [safePage, totalPages]);

  const pipelineTabs: Array<{ value: PipelineTab; label: string; count: number }> = [
    { value: 'all', label: 'All Applicants', count: metrics.total },
    { value: 'active', label: 'Active Pipeline', count: metrics.active },
    { value: 'passed', label: 'Passed & Selected', count: metrics.passed },
    { value: 'multi', label: 'Multi-Role', count: metrics.multiRole },
  ];

  return (
    <div className="bg-[#F8FAFC] text-slate-800 antialiased min-h-screen font-sans flex flex-col overflow-x-clip">
      <Helmet>
        <title>Applicants Directory | Mariwasa Recruitment HR Portal</title>
      </Helmet>

      <Header />

      <div className="flex flex-1 min-w-0">
        <Sidebar />

        <div className="flex-1 min-w-0 flex flex-col">
          <main className={`${portalPageClassName} space-y-5 sm:space-y-6`}>
            {/* Executive Page Header */}
            <header className="pb-5 border-b border-slate-200/80">
              <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-500 mb-3">
                <span className="inline-flex items-center gap-1.5 text-slate-600">
                  <Users size={14} className="text-[#D10043]" />
                  <span>Talent Acquisition</span>
                </span>
                <ChevronRight size={12} className="text-slate-400" />
                <span className="text-slate-900 font-semibold">Applicants Directory</span>
              </div>

              <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-950 leading-tight">
                      Applicants Directory
                    </h1>
                    <HelpTooltip text="Consolidated record of every person who has applied at Mariwasa (online or imported), combining their active applications, skills, and ATS match history." />
                  </div>
                  <p className="text-sm text-slate-500 mt-1.5 max-w-2xl leading-relaxed">
                    Browse unified candidate profiles, inspect skills and multi-role applications, and jump directly into full applicant histories.
                  </p>
                </div>

                <div className="grid grid-cols-1 min-[420px]:grid-cols-2 sm:flex sm:flex-wrap items-center gap-2.5 w-full lg:w-auto shrink-0">
                  <button
                    type="button"
                    onClick={handleExportCsv}
                    disabled={filteredApplicants.length === 0}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 h-10 px-4 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 hover:border-slate-300 shadow-2xs text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
                    title="Export filtered applicants to CSV"
                  >
                    <Download size={15} className="text-slate-500" />
                    <span>Export CSV</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => navigate('/hr/screeningportal')}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 h-10 px-5 rounded-xl bg-[#D10043] hover:bg-[#b5003a] text-white text-sm font-semibold shadow-sm shadow-[#D10043]/20 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <UserCheck size={16} />
                    <span>Screening Portal</span>
                  </button>
                </div>
              </div>
            </header>

            {/* Executive KPI Summary Row */}
            <section
              aria-label="Applicant directory overview metrics"
              className="grid grid-cols-1 min-[420px]:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4"
            >
              <button
                type="button"
                onClick={() => {
                  setPipelineTab('all');
                  setCurrentPage(1);
                }}
                className={`text-left p-5 rounded-2xl border bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)] transition-all duration-200 cursor-pointer ${
                  pipelineTab === 'all'
                    ? 'border-slate-400 ring-2 ring-slate-900/5'
                    : 'border-slate-200/80 hover:border-slate-300 hover:shadow-[0_8px_20px_-8px_rgba(15,23,42,0.08)]'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-3">
                  <span className="text-xs font-semibold text-slate-600 uppercase tracking-wider leading-snug">
                    Total Applicants
                  </span>
                  <span className="w-8 h-8 rounded-xl bg-slate-100 border border-slate-200/80 text-slate-700 flex items-center justify-center shrink-0">
                    <Users size={15} />
                  </span>
                </div>
                <div className="text-3xl font-semibold text-slate-950 tabular-nums leading-none">
                  {isLoadingApps ? '—' : metrics.total}
                </div>
                <div className="text-xs text-slate-500 mt-2 leading-snug">
                  Unique candidates on file
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setPipelineTab((prev) => (prev === 'active' ? 'all' : 'active'));
                  setCurrentPage(1);
                }}
                className={`text-left p-5 rounded-2xl border bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)] transition-all duration-200 cursor-pointer ${
                  pipelineTab === 'active'
                    ? 'border-blue-400 ring-2 ring-blue-500/10'
                    : 'border-slate-200/80 hover:border-slate-300 hover:shadow-[0_8px_20px_-8px_rgba(15,23,42,0.08)]'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-3">
                  <span className="text-xs font-semibold text-blue-700 uppercase tracking-wider leading-snug">
                    Active Pipeline
                  </span>
                  <span className="w-8 h-8 rounded-xl bg-blue-50 border border-blue-100 text-blue-600 flex items-center justify-center shrink-0">
                    <Sparkles size={15} />
                  </span>
                </div>
                <div className="text-3xl font-semibold text-slate-950 tabular-nums leading-none">
                  {isLoadingApps ? '—' : metrics.active}
                </div>
                <div className="text-xs text-slate-500 mt-2 leading-snug">
                  Currently in hiring stages
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setPipelineTab((prev) => (prev === 'passed' ? 'all' : 'passed'));
                  setCurrentPage(1);
                }}
                className={`text-left p-5 rounded-2xl border bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)] transition-all duration-200 cursor-pointer ${
                  pipelineTab === 'passed'
                    ? 'border-emerald-400 ring-2 ring-emerald-500/10'
                    : 'border-slate-200/80 hover:border-slate-300 hover:shadow-[0_8px_20px_-8px_rgba(15,23,42,0.08)]'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-3">
                  <span className="text-xs font-semibold text-emerald-700 uppercase tracking-wider leading-snug">
                    Passed &amp; Selected
                  </span>
                  <span className="w-8 h-8 rounded-xl bg-emerald-50 border border-emerald-100 text-emerald-600 flex items-center justify-center shrink-0">
                    <CheckCircle2 size={15} />
                  </span>
                </div>
                <div className="text-3xl font-semibold text-slate-950 tabular-nums leading-none">
                  {isLoadingApps ? '—' : metrics.passed}
                </div>
                <div className="text-xs text-slate-500 mt-2 leading-snug">
                  Shortlisted through offer
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setPipelineTab((prev) => (prev === 'multi' ? 'all' : 'multi'));
                  setCurrentPage(1);
                }}
                className={`text-left p-5 rounded-2xl border bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)] transition-all duration-200 cursor-pointer ${
                  pipelineTab === 'multi'
                    ? 'border-violet-400 ring-2 ring-violet-500/10'
                    : 'border-slate-200/80 hover:border-slate-300 hover:shadow-[0_8px_20px_-8px_rgba(15,23,42,0.08)]'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-3">
                  <span className="text-xs font-semibold text-violet-700 uppercase tracking-wider leading-snug">
                    Multi-Role
                  </span>
                  <span className="w-8 h-8 rounded-xl bg-violet-50 border border-violet-100 text-violet-600 flex items-center justify-center shrink-0">
                    <Layers size={15} />
                  </span>
                </div>
                <div className="text-3xl font-semibold text-slate-950 tabular-nums leading-none">
                  {isLoadingApps ? '—' : metrics.multiRole}
                </div>
                <div className="text-xs text-slate-500 mt-2 leading-snug">
                  Applied to 2+ openings
                </div>
              </button>
            </section>

            {/* 2-Tier Modern Search & Filter Toolbar */}
            <section
              aria-label="Search and filter applicants"
              className="bg-white rounded-2xl border border-slate-200/85 shadow-[0_1px_3px_rgba(15,23,42,0.04)] overflow-hidden"
            >
              {/* Top Tier: Pipeline Tabs + View Mode + Reset */}
              <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div
                  role="tablist"
                  aria-label="Filter applicants by pipeline segment"
                  className="flex items-center gap-1 bg-slate-100/80 p-1 rounded-xl border border-slate-200/60 overflow-x-auto max-w-full sm:inline-flex sm:flex-wrap sm:overflow-visible self-start"
                >
                  {pipelineTabs.map((tab) => {
                    const isActive = pipelineTab === tab.value;
                    return (
                      <button
                        key={tab.value}
                        type="button"
                        role="tab"
                        aria-selected={isActive}
                        onClick={() => {
                          setPipelineTab(tab.value);
                          setCurrentPage(1);
                        }}
                        className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                          isActive
                            ? 'bg-white text-slate-900 shadow-2xs ring-1 ring-slate-200/70'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <span>{tab.label}</span>
                        <span
                          className={`px-1.5 py-0.5 rounded-md text-[11px] font-semibold tabular-nums ${
                            isActive
                              ? 'bg-[#D10043]/10 text-[#D10043]'
                              : 'bg-slate-200/70 text-slate-600'
                          }`}
                        >
                          {tab.count}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2.5">
                  {hasActiveFilters && (
                    <button
                      type="button"
                      onClick={resetAllFilters}
                      className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-semibold text-slate-600 hover:text-[#D10043] bg-white hover:bg-rose-50/70 border border-slate-200 hover:border-rose-200 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <RotateCcw size={12} />
                      <span>Reset Filters</span>
                    </button>
                  )}

                  <div className="hidden xl:inline-flex items-center bg-slate-100/80 p-0.5 rounded-lg border border-slate-200/60">
                    <button
                      type="button"
                      onClick={() => setViewMode('table')}
                      aria-label="Table view"
                      aria-pressed={viewMode === 'table'}
                      className={`h-7 px-2.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 transition-all cursor-pointer ${
                        viewMode === 'table'
                          ? 'bg-white text-slate-900 shadow-2xs'
                          : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      <List size={13} />
                      <span>Table</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode('cards')}
                      aria-label="Cards view"
                      aria-pressed={viewMode === 'cards'}
                      className={`h-7 px-2.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 transition-all cursor-pointer ${
                        viewMode === 'cards'
                          ? 'bg-white text-slate-900 shadow-2xs'
                          : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      <LayoutGrid size={13} />
                      <span>Cards</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Bottom Tier: Search Bar + Readable Labeled Dropdown Filters */}
              <div className="p-4 sm:px-5 sm:py-4 space-y-3.5">
                <div className="flex flex-col md:flex-row md:items-center gap-3">
                  <div className="relative flex-1 min-w-0">
                    <label htmlFor="applicant-directory-search" className="sr-only">
                      Search applicants
                    </label>
                    <Search
                      size={16}
                      className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                    />
                    <input
                      id="applicant-directory-search"
                      type="text"
                      value={search}
                      onChange={(e) => {
                        setSearch(e.target.value);
                        setCurrentPage(1);
                      }}
                      placeholder="Search by applicant name, email, position, or skill..."
                      className="w-full h-10 pl-10 pr-9 bg-slate-50/70 border border-slate-200 rounded-xl text-sm text-slate-800 placeholder:text-slate-400 outline-none focus:bg-white focus:border-[#D10043] focus:ring-3 focus:ring-[#D10043]/10 transition-all"
                    />
                    {search && (
                      <button
                        type="button"
                        aria-label="Clear search"
                        onClick={() => {
                          setSearch('');
                          setCurrentPage(1);
                        }}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                      >
                        <X size={15} />
                      </button>
                    )}
                  </div>

                  <div className="inline-flex items-center justify-between md:justify-end gap-2 px-3.5 h-10 rounded-xl bg-slate-50/80 border border-slate-200/70 text-xs font-medium text-slate-600 shrink-0 whitespace-nowrap">
                    <span>
                      Showing{' '}
                      <strong className="font-semibold text-slate-900 tabular-nums">
                        {filteredApplicants.length}
                      </strong>{' '}
                      of{' '}
                      <strong className="font-semibold text-slate-900 tabular-nums">
                        {applicants.length}
                      </strong>{' '}
                      {applicants.length === 1 ? 'applicant' : 'applicants'}
                    </span>
                  </div>
                </div>

                {/* 4 Generously Spaced, Clearly Labeled Filters */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label
                      htmlFor="filter-position"
                      className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1"
                    >
                      Position
                    </label>
                    <div className="relative">
                      <select
                        id="filter-position"
                        value={selectedPosition}
                        onChange={(e) => {
                          setSelectedPosition(e.target.value);
                          setCurrentPage(1);
                        }}
                        className="w-full h-10 pl-3 pr-9 bg-slate-50/70 hover:bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-700 font-medium outline-none focus:bg-white focus:border-[#D10043] focus:ring-3 focus:ring-[#D10043]/10 transition-all appearance-none cursor-pointer"
                      >
                        <option value="ALL">All Positions ({uniquePositions.length})</option>
                        {uniquePositions.map((pos) => (
                          <option key={pos} value={pos}>
                            {pos}
                          </option>
                        ))}
                      </select>
                      <ChevronDown
                        size={15}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="filter-status"
                      className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1"
                    >
                      Application Status
                    </label>
                    <div className="relative">
                      <select
                        id="filter-status"
                        value={selectedStatus}
                        onChange={(e) => {
                          setSelectedStatus(e.target.value);
                          setCurrentPage(1);
                        }}
                        className="w-full h-10 pl-3 pr-9 bg-slate-50/70 hover:bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-700 font-medium outline-none focus:bg-white focus:border-[#D10043] focus:ring-3 focus:ring-[#D10043]/10 transition-all appearance-none cursor-pointer"
                      >
                        <option value="ALL">All Statuses</option>
                        {STATUS_OPTIONS.map((status) => (
                          <option key={status} value={status}>
                            {status}
                          </option>
                        ))}
                      </select>
                      <ChevronDown
                        size={15}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="filter-source"
                      className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1"
                    >
                      Source Channel
                    </label>
                    <div className="relative">
                      <select
                        id="filter-source"
                        value={selectedSource}
                        onChange={(e) => {
                          setSelectedSource(e.target.value);
                          setCurrentPage(1);
                        }}
                        className="w-full h-10 pl-3 pr-9 bg-slate-50/70 hover:bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-700 font-medium outline-none focus:bg-white focus:border-[#D10043] focus:ring-3 focus:ring-[#D10043]/10 transition-all appearance-none cursor-pointer"
                      >
                        <option value="ALL">All Sources</option>
                        <option value="Online">Online Website</option>
                        <option value="Imported">Imported Resumes</option>
                      </select>
                      <ChevronDown
                        size={15}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="filter-sort"
                      className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1"
                    >
                      Sort Order
                    </label>
                    <div className="relative">
                      <select
                        id="filter-sort"
                        value={sortBy}
                        onChange={(e) => setSortBy(e.target.value as SortOption)}
                        className="w-full h-10 pl-3 pr-9 bg-slate-50/70 hover:bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-700 font-medium outline-none focus:bg-white focus:border-[#D10043] focus:ring-3 focus:ring-[#D10043]/10 transition-all appearance-none cursor-pointer"
                      >
                        <option value="date_desc">Newest First</option>
                        <option value="date_asc">Oldest First</option>
                        <option value="score_desc">Highest ATS Match %</option>
                        <option value="name_asc">Applicant Name (A–Z)</option>
                      </select>
                      <ChevronDown
                        size={15}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                      />
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* Directory Listing Area */}
            {isLoadingApps ? (
              <div className="bg-white rounded-2xl border border-slate-200/85 shadow-[0_1px_3px_rgba(15,23,42,0.04)] p-5 space-y-4">
                {[1, 2, 3, 4].map((n) => (
                  <div
                    key={n}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl border border-slate-100 animate-pulse"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-slate-200 shrink-0" />
                      <div className="space-y-2">
                        <div className="h-4 w-44 bg-slate-200 rounded-md" />
                        <div className="h-3 w-56 bg-slate-100 rounded-md" />
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <div className="h-6 w-24 bg-slate-100 rounded-full" />
                      <div className="h-8 w-24 bg-slate-200 rounded-xl" />
                    </div>
                  </div>
                ))}
              </div>
            ) : paginatedApplicants.length === 0 ? (
              <div className="bg-white rounded-2xl border border-slate-200/85 shadow-[0_1px_3px_rgba(15,23,42,0.04)] p-12 text-center space-y-3">
                <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
                  <Users size={24} />
                </div>
                <div className="space-y-1">
                  <p className="text-base font-semibold text-slate-900">
                    No applicants match your current filters
                  </p>
                  <p className="text-sm text-slate-500 max-w-md mx-auto">
                    Try adjusting your search query, switching pipeline tabs, or clearing the active filters to view all candidates.
                  </p>
                </div>
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={resetAllFilters}
                    className="inline-flex items-center gap-1.5 h-9 px-4 rounded-xl bg-[#D10043] hover:bg-[#b5003a] text-white text-xs font-semibold transition-colors cursor-pointer mt-2"
                  >
                    <RotateCcw size={13} />
                    <span>Reset All Filters</span>
                  </button>
                )}
              </div>
            ) : viewMode === 'table' ? (
              <div className="space-y-4">
                {/* Mobile & Tablet Native Cards (< xl — zero horizontal scroll) */}
                <div className="xl:hidden grid grid-cols-1 md:grid-cols-2 gap-4">
                  {paginatedApplicants.map((applicant) => {
                    const primaryPos = selectPrimaryPosition(
                      applicant.positions,
                      selectedPosition,
                      selectedStatus
                    );
                    return (
                      <ApplicantDirectoryCard
                        key={applicant.personKey}
                        applicant={applicant}
                        primaryPos={primaryPos}
                        onOpenProfile={handleOpenProfile}
                      />
                    );
                  })}
                </div>

                {/* Desktop Table (>= xl — preserved verbatim) */}
                <div className="hidden xl:block bg-white rounded-2xl border border-slate-200/85 shadow-[0_1px_3px_rgba(15,23,42,0.04)] overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50/90 border-b border-slate-200/80 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                          <th className="py-3.5 px-5">Applicant</th>
                          <th className="py-3.5 px-5">Role &amp; Skills</th>
                          <th className="py-3.5 px-5">ATS Match</th>
                          <th className="py-3.5 px-5">Status</th>
                          <th className="py-3.5 px-5">Source &amp; Applied</th>
                          <th className="py-3.5 px-5 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {paginatedApplicants.map((applicant) => {
                          const primaryPos = selectPrimaryPosition(
                            applicant.positions,
                            selectedPosition,
                            selectedStatus
                          );
                          return (
                            <ApplicantDirectoryRow
                              key={applicant.personKey}
                              applicant={applicant}
                              primaryPos={primaryPos}
                              onOpenProfile={handleOpenProfile}
                            />
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Pagination Bar */}
                <div className="bg-white rounded-2xl border border-slate-200/85 shadow-[0_1px_3px_rgba(15,23,42,0.04)] px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-500">
                  <span className="font-medium">
                    Showing{' '}
                    <strong className="text-slate-900 tabular-nums">
                      {showingStart}–{showingEnd}
                    </strong>{' '}
                    of{' '}
                    <strong className="text-slate-900 tabular-nums">
                      {filteredApplicants.length}
                    </strong>{' '}
                    {filteredApplicants.length === 1 ? 'applicant' : 'applicants'}
                  </span>

                  {totalPages > 1 && (
                    <div className="flex flex-wrap items-center justify-center sm:justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                        disabled={safePage === 1}
                        className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
                      >
                        <ChevronLeft size={14} />
                        <span>Prev</span>
                      </button>

                      {pageNumbers.map((page, idx) =>
                        page === 'ellipsis' ? (
                          <span key={`el-${idx}`} className="px-1.5 text-slate-400">
                            ...
                          </span>
                        ) : (
                          <button
                            key={page}
                            type="button"
                            onClick={() => setCurrentPage(page)}
                            aria-current={safePage === page ? 'page' : undefined}
                            className={`h-8 min-w-[32px] px-2 rounded-lg text-xs font-semibold tabular-nums transition-colors cursor-pointer ${
                              safePage === page
                                ? 'bg-[#D10043] text-white shadow-2xs'
                                : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            {page}
                          </button>
                        )
                      )}

                      <button
                        type="button"
                        onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                        disabled={safePage === totalPages}
                        className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
                      >
                        <span>Next</span>
                        <ChevronRight size={14} />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                  {paginatedApplicants.map((applicant) => {
                    const primaryPos = selectPrimaryPosition(
                      applicant.positions,
                      selectedPosition,
                      selectedStatus
                    );
                    return (
                      <ApplicantDirectoryCard
                        key={applicant.personKey}
                        applicant={applicant}
                        primaryPos={primaryPos}
                        onOpenProfile={handleOpenProfile}
                      />
                    );
                  })}
                </div>

                {/* Card View Pagination Bar */}
                <div className="bg-white rounded-2xl border border-slate-200/85 shadow-[0_1px_3px_rgba(15,23,42,0.04)] px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-500">
                  <span className="font-medium">
                    Showing{' '}
                    <strong className="text-slate-900 tabular-nums">
                      {showingStart}–{showingEnd}
                    </strong>{' '}
                    of{' '}
                    <strong className="text-slate-900 tabular-nums">
                      {filteredApplicants.length}
                    </strong>{' '}
                    {filteredApplicants.length === 1 ? 'applicant' : 'applicants'}
                  </span>

                  {totalPages > 1 && (
                    <div className="flex flex-wrap items-center justify-center sm:justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                        disabled={safePage === 1}
                        className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
                      >
                        <ChevronLeft size={14} />
                        <span>Prev</span>
                      </button>

                      {pageNumbers.map((page, idx) =>
                        page === 'ellipsis' ? (
                          <span key={`card-el-${idx}`} className="px-1.5 text-slate-400">
                            ...
                          </span>
                        ) : (
                          <button
                            key={page}
                            type="button"
                            onClick={() => setCurrentPage(page)}
                            aria-current={safePage === page ? 'page' : undefined}
                            className={`h-8 min-w-[32px] px-2 rounded-lg text-xs font-semibold tabular-nums transition-colors cursor-pointer ${
                              safePage === page
                                ? 'bg-[#D10043] text-white shadow-2xs'
                                : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            {page}
                          </button>
                        )
                      )}

                      <button
                        type="button"
                        onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                        disabled={safePage === totalPages}
                        className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
                      >
                        <span>Next</span>
                        <ChevronRight size={14} />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}
          </main>
        </div>
      </div>
    </div>
  );
};

export default ApplicantsList;
