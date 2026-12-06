import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate, useSearchParams } from '@/utils/navigation';
import { filterAndRankJobs } from '../../utils/jobSearch';
import { Helmet } from 'react-helmet-async';
import {
  Search,
  X,
  MapPin,
  Clock,
  ArrowRight,
  Bookmark,
  Building2,
  LayoutGrid,
  List,
  FileUp,
  ChevronDown,
  RotateCcw,
} from 'lucide-react';
import jobService from '../../services/jobService';
import Header from '../../components/layout/Header';
import Sidebar from '../../components/layout/Sidebar';
import CandidateJobDetailsModal from '../../components/modals/candidate/CandidateJobDetailsModal';
import JobOfferingCard, { JobOfferingItem } from '../../components/candidate/JobOfferingCard';

interface DisplayJob extends JobOfferingItem {
  id: string | number;
  job_id: string;
  title: string;
  department: string;
  location: string;
  job_type: string;
  salary_range: string;
  description: string;
  skills_requirements: string;
  education_requirements: string;
  certifications_requirements: string;
  experience_requirements: string;
  is_active: boolean;
  closing_at?: string | null;
  closing_soon?: boolean;
}

const FindJob: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const urlSearch = searchParams.get('search') || '';

  // Data & Loading state
  const [jobs, setJobs] = useState<DisplayJob[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  // Search & Filter state (searchTerm is live-synced with the navigation bar search)
  const [searchTerm, setSearchTerm] = useState<string>(urlSearch);

  useEffect(() => {
    setSearchTerm(urlSearch);
  }, [urlSearch]);

  useEffect(() => {
    const handleNavbarSearch = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (detail && detail.source === 'navbar') {
        setSearchTerm(String(detail.query ?? ''));
      }
    };
    const handlePopState = () => {
      const nextQ = new URLSearchParams(window.location.search).get('search') || '';
      setSearchTerm(nextQ);
    };
    window.addEventListener('candidate-job-search', handleNavbarSearch);
    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('candidate-job-search', handleNavbarSearch);
      window.removeEventListener('popstate', handlePopState);
    };
  }, []);

  const [selectedDept, setSelectedDept] = useState<string>('All');
  const [selectedJobType, setSelectedJobType] = useState<string>('All');
  const [selectedLocation, setSelectedLocation] = useState<string>('All');
  const [sortBy, setSortBy] = useState<string>('featured');
  const [showSavedOnly, setShowSavedOnly] = useState<boolean>(false);
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');

  // Side Drawer State for Job Details
  const [selectedJobForDetails, setSelectedJobForDetails] = useState<DisplayJob | null>(null);
  const [isDetailsDrawerOpen, setIsDetailsDrawerOpen] = useState<boolean>(false);

  // Bookmarking in localStorage
  const [bookmarkedIds, setBookmarkedIds] = useState<(string | number)[]>(() => {
    try {
      const saved = localStorage.getItem('candidate_bookmarked_jobs');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const isJobBookmarked = (jobId: string | number | undefined): boolean => {
    if (jobId === undefined || jobId === null) return false;
    return bookmarkedIds.some((id) => String(id) === String(jobId));
  };

  // Pagination State
  const [currentPage, setCurrentPage] = useState<number>(1);
  const itemsPerPage = 6;

  // Fetch Jobs on Mount
  useEffect(() => {
    const fetchJobs = async () => {
      try {
        setIsLoading(true);
        const response = await jobService.getAllJobs();
        const rawJobs = Array.isArray(response.data) ? response.data : [];

        const transformedData: DisplayJob[] = rawJobs.map((job: any) => ({
          id: job.job_id || job.id,
          job_id: String(job.job_id || job.id || ''),
          title: job.job_title || job.title || 'Untitled Role',
          department: job.department || 'General',
          location: job.location || 'Sto. Tomas, Batangas',
          job_type: job.job_type || 'Full-Time',
          salary_range: job.salary_range || 'Competitive',
          description: job.description || '',
          skills_requirements: Array.isArray(job.skills_requirements)
            ? job.skills_requirements.join(', ')
            : job.skills_requirements || '',
          education_requirements: job.education_requirements || '',
          certifications_requirements: job.certifications_requirements || '',
          experience_requirements: job.experience_requirements || '',
          is_active: job.is_active ?? true,
          status: job.status,
          closing_at: job.closing_at || null,
          closing_soon: Boolean(job.closing_soon),
          reapplication_cooldown: job.reapplication_cooldown || null,
        }));

        setJobs(transformedData);
      } catch (error) {
        console.error('Failed to fetch jobs:', error);
      } finally {
        setIsLoading(false);
      }
    };

    fetchJobs();
  }, []);

  // Bookmark Toggle Handler
  const handleToggleBookmark = (jobId: string | number | undefined) => {
    if (jobId === undefined || jobId === null) return;
    setBookmarkedIds((prev) => {
      const exists = prev.some((id) => String(id) === String(jobId));
      const updated = exists
        ? prev.filter((id) => String(id) !== String(jobId))
        : [...prev, jobId];
      try {
        localStorage.setItem('candidate_bookmarked_jobs', JSON.stringify(updated));
      } catch (err) {
        console.error('Failed to save bookmark:', err);
      }
      return updated;
    });
  };

  // Open Job Details Side Drawer
  const handleOpenDetails = (job: DisplayJob) => {
    setSelectedJobForDetails(job);
    setIsDetailsDrawerOpen(true);
  };

  // Close Job Details Side Drawer
  const handleCloseDetails = () => {
    setIsDetailsDrawerOpen(false);
    setSelectedJobForDetails(null);
  };

  // Direct Apply Handler
  const handleApply = (jobId: string | number | undefined) => {
    setIsDetailsDrawerOpen(false);
    if (jobId !== undefined && jobId !== null && String(jobId).trim() !== '') {
      navigate(`/candidate/apply/${jobId}`);
    }
  };

  // Active jobs baseline
  const activeJobs = useMemo(
    () => jobs.filter((j) => j.is_active !== false),
    [jobs]
  );

  // Unique Filter Options derived from active jobs
  const departments = useMemo(() => {
    const depts = new Set(activeJobs.map((j) => j.department).filter(Boolean));
    return ['All', ...Array.from(depts)];
  }, [activeJobs]);

  const jobTypes = useMemo(() => {
    const types = new Set(activeJobs.map((j) => j.job_type).filter(Boolean));
    return ['All', ...Array.from(types)];
  }, [activeJobs]);

  const locations = useMemo(() => {
    const locs = new Set(activeJobs.map((j) => j.location).filter(Boolean));
    return ['All', ...Array.from(locs)];
  }, [activeJobs]);

  // Active department counts
  const deptCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    activeJobs.forEach((j) => {
      counts[j.department] = (counts[j.department] || 0) + 1;
    });
    return counts;
  }, [activeJobs]);

  // Filtering Logic
  const filteredJobs = useMemo(() => {
    const searchMatched = filterAndRankJobs(activeJobs, searchTerm);

    const result = searchMatched.filter((job) => {
      const matchesDept = selectedDept === 'All' || job.department === selectedDept;
      const matchesType = selectedJobType === 'All' || job.job_type === selectedJobType;
      const matchesLocation =
        selectedLocation === 'All' || job.location === selectedLocation;
      const matchesSaved =
        !showSavedOnly || bookmarkedIds.some((id) => String(id) === String(job.id));

      return matchesDept && matchesType && matchesLocation && matchesSaved;
    });

    if (sortBy === 'title-asc') {
      result.sort((a, b) => a.title.localeCompare(b.title));
    } else if (sortBy === 'title-desc') {
      result.sort((a, b) => b.title.localeCompare(a.title));
    } else if (sortBy === 'department') {
      result.sort((a, b) => a.department.localeCompare(b.department));
    }

    return result;
  }, [
    activeJobs,
    searchTerm,
    selectedDept,
    selectedJobType,
    selectedLocation,
    showSavedOnly,
    bookmarkedIds,
    sortBy,
  ]);

  // Reset page when filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, selectedDept, selectedJobType, selectedLocation, showSavedOnly, sortBy]);

  // Pagination Calculations
  const totalPages = Math.ceil(filteredJobs.length / itemsPerPage) || 1;
  const paginatedJobs = useMemo(() => {
    const startIndex = (currentPage - 1) * itemsPerPage;
    return filteredJobs.slice(startIndex, startIndex + itemsPerPage);
  }, [filteredJobs, currentPage, itemsPerPage]);

  const handlePrevPage = () => {
    setCurrentPage((prev) => Math.max(prev - 1, 1));
    const targetElement = document.getElementById('jobs-results-anchor');
    if (targetElement) {
      targetElement.scrollIntoView({ behavior: 'smooth' });
    }
  };

  const handleNextPage = () => {
    setCurrentPage((prev) => Math.min(prev + 1, totalPages));
    const targetElement = document.getElementById('jobs-results-anchor');
    if (targetElement) {
      targetElement.scrollIntoView({ behavior: 'smooth' });
    }
  };

  const clearNavbarAndPageSearch = () => {
    setSearchTerm('');
    if (typeof window !== 'undefined') {
      window.history.replaceState(window.history.state, '', '/candidate/findjobs');
      window.dispatchEvent(
        new CustomEvent('candidate-job-search', {
          detail: { query: '', source: 'page' },
        })
      );
    }
  };

  const resetAllFilters = () => {
    clearNavbarAndPageSearch();
    setSelectedDept('All');
    setSelectedJobType('All');
    setSelectedLocation('All');
    setShowSavedOnly(false);
    setSortBy('featured');
  };

  const hasActiveFilters =
    searchTerm !== '' ||
    selectedDept !== 'All' ||
    selectedJobType !== 'All' ||
    selectedLocation !== 'All' ||
    showSavedOnly ||
    sortBy !== 'featured';

  return (
    <div className="bg-slate-50 text-slate-900 antialiased font-['Inter',_sans-serif] min-h-screen flex flex-col overflow-x-clip">
      <Helmet>
        <title>Open Positions | Mariwasa Recruitment</title>
      </Helmet>

      <Header />

      <div className="flex flex-1 min-w-0">
        <Sidebar />
        <main className="flex-grow min-w-0 overflow-x-clip">
          {/* CANDIDATE JOB WORKSPACE HEADER & FILTERS */}
          <section className="pt-6 sm:pt-7 pb-6 px-4 sm:px-6 xl:px-8 bg-white border-b border-slate-200">
            <div className="w-full max-w-none space-y-6">
              {/* Top Title + Resume Matcher Quick Action */}
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h1 className="text-xl sm:text-2xl font-semibold text-slate-950 tracking-tight">
                      Open Positions
                    </h1>
                    {!isLoading && (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200/80">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                        {activeJobs.length} {activeJobs.length === 1 ? 'active opening' : 'active openings'}
                      </span>
                    )}
                  </div>
                  <p className="text-sm text-slate-600 leading-relaxed">
                    Explore open roles at Mariwasa Siam Ceramics. Select any position card to review full responsibilities, requirements, and qualifications.
                  </p>
                </div>

                {/* Compact Candidate-Only Role Suggestion CTA */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between sm:justify-start gap-3 sm:gap-3.5 bg-slate-50 border border-slate-200/90 px-4 py-3 rounded-xl shrink-0">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900">
                      Not sure which role fits your experience?
                    </p>
                    <p className="text-xs text-slate-600 mt-0.5">
                      Upload your resume to receive tailored role suggestions
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigate('/candidate/apply')}
                    className="w-full sm:w-auto px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                  >
                    <FileUp size={14} />
                    <span>Find Job Suggestions</span>
                  </button>
                </div>
              </div>

              {/* FILTER BAR (Explicitly labeled controls, zero ellipsis truncation) */}
              <div className="w-full bg-slate-50/90 p-3.5 sm:p-4 rounded-2xl border border-slate-200/90 space-y-3.5">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 sm:gap-3.5">
                  {/* Department Dropdown */}
                  <div className="space-y-1.5">
                    <label
                      htmlFor="filter-department"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Department
                    </label>
                    <div className="relative">
                      <Building2
                        className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                        size={15}
                      />
                      <select
                        id="filter-department"
                        value={selectedDept}
                        onChange={(e) => setSelectedDept(e.target.value)}
                        className="w-full appearance-none pl-9 pr-9 py-2.5 bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-slate-500 focus:ring-2 focus:ring-slate-200/60 text-sm text-slate-800 cursor-pointer"
                      >
                        {departments.map((dept) => (
                          <option key={dept} value={dept}>
                            {dept === 'All'
                              ? 'All Departments'
                              : `${dept}${deptCounts[dept] ? ` (${deptCounts[dept]})` : ''}`}
                          </option>
                        ))}
                      </select>
                      <ChevronDown
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                        size={15}
                      />
                    </div>
                  </div>

                  {/* Employment Type Dropdown */}
                  <div className="space-y-1.5">
                    <label
                      htmlFor="filter-employment-type"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Employment Type
                    </label>
                    <div className="relative">
                      <Clock
                        className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                        size={15}
                      />
                      <select
                        id="filter-employment-type"
                        value={selectedJobType}
                        onChange={(e) => setSelectedJobType(e.target.value)}
                        className="w-full appearance-none pl-9 pr-9 py-2.5 bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-slate-500 focus:ring-2 focus:ring-slate-200/60 text-sm text-slate-800 cursor-pointer"
                      >
                        {jobTypes.map((type) => (
                          <option key={type} value={type}>
                            {type === 'All' ? 'All Employment Types' : type}
                          </option>
                        ))}
                      </select>
                      <ChevronDown
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                        size={15}
                      />
                    </div>
                  </div>

                  {/* Work Location Dropdown */}
                  <div className="space-y-1.5">
                    <label
                      htmlFor="filter-location"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Work Location
                    </label>
                    <div className="relative">
                      <MapPin
                        className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                        size={15}
                      />
                      <select
                        id="filter-location"
                        value={selectedLocation}
                        onChange={(e) => setSelectedLocation(e.target.value)}
                        className="w-full appearance-none pl-9 pr-9 py-2.5 bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-slate-500 focus:ring-2 focus:ring-slate-200/60 text-sm text-slate-800 cursor-pointer"
                      >
                        {locations.map((loc) => (
                          <option key={loc} value={loc}>
                            {loc === 'All' ? 'All Work Locations' : loc}
                          </option>
                        ))}
                      </select>
                      <ChevronDown
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                        size={15}
                      />
                    </div>
                  </div>
                </div>

                {/* Filter Quick Toggles & Active Search Indicator */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-2.5 border-t border-slate-200/80">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      aria-pressed={showSavedOnly}
                      onClick={() => setShowSavedOnly(!showSavedOnly)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors border cursor-pointer ${
                        showSavedOnly
                          ? 'bg-rose-50 text-[#D10043] border-rose-200'
                          : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-300'
                      }`}
                    >
                      <Bookmark size={13} className={showSavedOnly ? 'fill-[#D10043]' : ''} />
                      <span>Saved Positions</span>
                      {bookmarkedIds.length > 0 && (
                        <span
                          className={`text-[11px] px-1.5 py-0.5 rounded-full font-semibold tabular-nums ${
                            showSavedOnly
                              ? 'bg-[#D10043] text-white'
                              : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {bookmarkedIds.length}
                        </span>
                      )}
                    </button>

                    {searchTerm.trim() !== '' && (
                      <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-50 text-[#D10043] border border-rose-200 text-xs font-medium">
                        <span>Search filter: &ldquo;{searchTerm.trim()}&rdquo;</span>
                        <button
                          type="button"
                          aria-label="Clear active search filter"
                          onClick={clearNavbarAndPageSearch}
                          className="p-0.5 rounded-full hover:bg-rose-100 cursor-pointer"
                        >
                          <X size={13} />
                        </button>
                      </span>
                    )}
                  </div>

                  {hasActiveFilters && (
                    <button
                      type="button"
                      onClick={resetAllFilters}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#D10043] hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                    >
                      <RotateCcw size={13} />
                      <span>Reset all filters</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </section>

          {/* MAIN RESULTS SECTION */}
          <section
            id="jobs-results-anchor"
            className="w-full max-w-none px-4 sm:px-6 xl:px-8 py-6 sm:py-7"
          >
            {/* TOOLBAR & CONTROLS */}
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6 pb-4 border-b border-slate-200">
              <div>
                <div className="flex items-center gap-2.5 flex-wrap">
                  <h2 className="text-lg sm:text-xl font-semibold text-slate-950 tracking-tight">
                    {showSavedOnly
                      ? 'Your Saved Positions'
                      : searchTerm.trim()
                        ? `Search Results for "${searchTerm.trim()}"`
                        : 'Available Positions'}
                  </h2>
                  <span className="px-2.5 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-slate-700 text-xs font-semibold tabular-nums">
                    {filteredJobs.length} {filteredJobs.length === 1 ? 'position' : 'positions'}
                  </span>
                </div>
                <p className="text-xs sm:text-sm text-slate-600 mt-1 leading-relaxed">
                  {showSavedOnly
                    ? 'Review your bookmarked openings and continue your application when ready.'
                    : searchTerm.trim()
                      ? `Showing ${filteredJobs.length} matching ${filteredJobs.length === 1 ? 'role' : 'roles'} sorted by relevance.`
                      : selectedDept !== 'All'
                        ? `Showing active openings in ${selectedDept}.`
                        : 'Click any job card to inspect full responsibilities and qualifications in the side panel.'}
                </p>
              </div>

              {/* View Mode & Sort Controls */}
              <div className="flex flex-wrap items-center gap-2.5 sm:gap-3 w-full sm:w-auto justify-between sm:justify-end">
                {/* Sort selector */}
                <div className="flex items-center gap-2">
                  <label
                    htmlFor="sort-positions"
                    className="text-xs font-medium text-slate-600 whitespace-nowrap"
                  >
                    Sort by
                  </label>
                  <div className="relative">
                    <select
                      id="sort-positions"
                      value={sortBy}
                      onChange={(e) => setSortBy(e.target.value)}
                      className="appearance-none pl-3 pr-8 py-2 bg-white border border-slate-300 rounded-lg text-xs font-semibold text-slate-700 hover:border-slate-400 focus:outline-none focus:border-slate-500 cursor-pointer"
                    >
                      <option value="featured">Featured</option>
                      <option value="title-asc">Title (A–Z)</option>
                      <option value="title-desc">Title (Z–A)</option>
                      <option value="department">Department</option>
                    </select>
                    <ChevronDown
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                      size={14}
                    />
                  </div>
                </div>

                {/* View Switcher */}
                <div
                  className="inline-flex items-center bg-white p-1 rounded-lg border border-slate-200"
                  role="group"
                  aria-label="Position listing layout"
                >
                  <button
                    type="button"
                    onClick={() => setViewMode('grid')}
                    aria-pressed={viewMode === 'grid'}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                      viewMode === 'grid'
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                    }`}
                  >
                    <LayoutGrid size={14} />
                    <span>Grid</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('list')}
                    aria-pressed={viewMode === 'list'}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                      viewMode === 'list'
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                    }`}
                  >
                    <List size={14} />
                    <span>List</span>
                  </button>
                </div>
              </div>
            </div>

            {/* LOADING STATE */}
            {isLoading ? (
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 sm:gap-6">
                {[1, 2, 3, 4, 5, 6].map((i) => (
                  <div
                    key={i}
                    className="bg-white rounded-2xl p-6 border border-slate-200 space-y-4 animate-pulse"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <div className="w-24 h-6 rounded-md bg-slate-100" />
                        <div className="w-20 h-6 rounded-full bg-slate-100" />
                      </div>
                      <div className="w-9 h-9 rounded-xl bg-slate-100" />
                    </div>
                    <div className="h-6 bg-slate-100 rounded w-3/4" />
                    <div className="grid grid-cols-2 gap-3 p-3.5 rounded-xl bg-slate-50">
                      <div className="h-9 bg-slate-200/60 rounded-lg" />
                      <div className="h-9 bg-slate-200/60 rounded-lg" />
                      <div className="h-9 bg-slate-200/60 rounded-lg" />
                      <div className="h-9 bg-slate-200/60 rounded-lg" />
                    </div>
                    <div className="space-y-2">
                      <div className="h-3.5 bg-slate-100 rounded w-full" />
                      <div className="h-3.5 bg-slate-100 rounded w-5/6" />
                    </div>
                    <div className="flex gap-2 pt-2">
                      <div className="h-10 bg-slate-100 rounded-xl flex-1" />
                      <div className="h-10 bg-slate-100 rounded-xl flex-1" />
                    </div>
                  </div>
                ))}
              </div>
            ) : filteredJobs.length === 0 ? (
              /* EMPTY STATE */
              <div className="py-16 text-center bg-white rounded-2xl border border-dashed border-slate-300 px-6 max-w-2xl mx-auto">
                <div className="w-14 h-14 bg-rose-50 text-[#D10043] rounded-xl border border-rose-200 flex items-center justify-center mx-auto mb-4">
                  <Search size={26} />
                </div>
                <h3 className="text-lg font-semibold text-slate-900 mb-1.5">
                  No matching positions found
                </h3>
                <p className="text-slate-600 text-sm max-w-md mx-auto mb-6 leading-relaxed">
                  We could not find any open positions matching your current filters. Adjust your search criteria or reset active filters to view all available roles.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={resetAllFilters}
                    className="inline-flex items-center gap-2 px-4 py-2.5 bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 rounded-xl font-semibold text-sm transition-colors cursor-pointer"
                  >
                    <RotateCcw size={14} />
                    <span>Reset all filters</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => navigate('/candidate/apply')}
                    className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#D10043] hover:bg-[#b00038] text-white rounded-xl font-semibold text-sm transition-colors cursor-pointer"
                  >
                    <FileUp size={14} />
                    <span>Find Job Suggestions</span>
                  </button>
                </div>
              </div>
            ) : viewMode === 'grid' ? (
              /* GRID VIEW — spacious 2 cards per row on xl+, full-width cards on < xl */
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 sm:gap-6">
                {paginatedJobs.map((job) => (
                  <JobOfferingCard
                    key={job.id}
                    job={job}
                    layout="grid"
                    isBookmarked={isJobBookmarked(job.id)}
                    onToggleBookmark={handleToggleBookmark}
                    onOpenDetails={handleOpenDetails}
                    onApply={handleApply}
                    maxDescriptionChars={175}
                    initialSkillCount={4}
                  />
                ))}
              </div>
            ) : (
              /* LIST VIEW */
              <div className="space-y-4">
                {paginatedJobs.map((job) => (
                  <JobOfferingCard
                    key={job.id}
                    job={job}
                    layout="list"
                    isBookmarked={isJobBookmarked(job.id)}
                    onToggleBookmark={handleToggleBookmark}
                    onOpenDetails={handleOpenDetails}
                    onApply={handleApply}
                  />
                ))}
              </div>
            )}

            {/* RESPONSIVE PAGINATION BAR */}
            {totalPages > 1 && (
              <div className="mt-8 flex flex-col sm:flex-row items-center justify-between gap-3.5 sm:gap-4 bg-white px-4 sm:px-5 py-3.5 sm:py-4 rounded-2xl border border-slate-200">
                <div className="text-xs sm:text-sm text-slate-600 text-center sm:text-left">
                  Showing{' '}
                  <span className="font-semibold text-slate-900 tabular-nums">
                    {(currentPage - 1) * itemsPerPage + 1}
                  </span>{' '}
                  to{' '}
                  <span className="font-semibold text-slate-900 tabular-nums">
                    {Math.min(currentPage * itemsPerPage, filteredJobs.length)}
                  </span>{' '}
                  of{' '}
                  <span className="font-semibold text-slate-900 tabular-nums">
                    {filteredJobs.length}
                  </span>{' '}
                  positions
                </div>

                <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-3">
                  <button
                    type="button"
                    onClick={handlePrevPage}
                    disabled={currentPage === 1}
                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  >
                    <ArrowRight size={14} className="rotate-180" />
                    <span>Previous</span>
                  </button>

                  <div className="flex items-center gap-1.5">
                    <span className="min-w-8 h-8 px-2 flex items-center justify-center rounded-lg bg-slate-900 text-white font-semibold text-xs tabular-nums">
                      {currentPage}
                    </span>
                    <span className="text-xs font-medium text-slate-500 tabular-nums">
                      of {totalPages}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={handleNextPage}
                    disabled={currentPage === totalPages}
                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  >
                    <span>Next</span>
                    <ArrowRight size={14} />
                  </button>
                </div>
              </div>
            )}
          </section>
        </main>
      </div>

      {/* RIGHT-SIDE SLIDE-OVER JOB DETAILS DRAWER */}
      <CandidateJobDetailsModal
        isOpen={isDetailsDrawerOpen}
        onClose={handleCloseDetails}
        job={selectedJobForDetails}
        onApply={handleApply}
        isBookmarked={
          selectedJobForDetails ? isJobBookmarked(selectedJobForDetails.id) : false
        }
        onToggleBookmark={handleToggleBookmark}
      />
    </div>
  );
};

export default FindJob;
