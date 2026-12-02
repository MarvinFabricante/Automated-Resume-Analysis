import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate, useSearchParams } from '@/utils/navigation';
import { filterAndRankJobs } from '../../utils/jobSearch';
import { Helmet } from 'react-helmet-async';
import {
  Briefcase,
  Search,
  X,
  MapPin,
  Clock,
  ArrowRight,
  Sparkles,
  Bookmark,
  Building2,
  LayoutGrid,
  List,
  FileText,
  FileUp,
  ChevronDown,
  Coins,
  RotateCcw
} from 'lucide-react';
import jobService from '../../services/jobService';
import Header from '../../components/layout/Header';
import Sidebar from '../../components/layout/Sidebar';
import CandidateJobDetailsModal from '../../components/modals/candidate/CandidateJobDetailsModal';
import { Job } from '../../types';

interface DisplayJob {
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

  // Modal State for Job Details
  const [selectedJobForDetails, setSelectedJobForDetails] = useState<DisplayJob | null>(null);
  const [isDetailsModalOpen, setIsDetailsModalOpen] = useState<boolean>(false);

  // Bookmarking in localStorage
  const [bookmarkedIds, setBookmarkedIds] = useState<(string | number)[]>(() => {
    try {
      const saved = localStorage.getItem('candidate_bookmarked_jobs');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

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
          location: job.location || 'Remote',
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
          closing_at: job.closing_at || null,
          closing_soon: Boolean(job.closing_soon),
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
  const handleToggleBookmark = (jobId: string | number) => {
    setBookmarkedIds((prev) => {
      const updated = prev.includes(jobId)
        ? prev.filter((id) => id !== jobId)
        : [...prev, jobId];
      try {
        localStorage.setItem('candidate_bookmarked_jobs', JSON.stringify(updated));
      } catch (err) {
        console.error('Failed to save bookmark:', err);
      }
      return updated;
    });
  };

  // Open Details Modal
  const handleOpenDetails = (job: DisplayJob) => {
    setSelectedJobForDetails(job);
    setIsDetailsModalOpen(true);
  };

  // Close Details Modal
  const handleCloseDetails = () => {
    setIsDetailsModalOpen(false);
    setSelectedJobForDetails(null);
  };

  // Direct Apply Handler
  const handleApply = (jobId: string | number) => {
    navigate(`/candidate/apply/${jobId}`);
  };

  // Unique Filter Options
  const departments = useMemo(() => {
    const depts = new Set(jobs.map((j) => j.department).filter(Boolean));
    return ['All', ...Array.from(depts)];
  }, [jobs]);

  const jobTypes = useMemo(() => {
    const types = new Set(jobs.map((j) => j.job_type).filter(Boolean));
    return ['All', ...Array.from(types)];
  }, [jobs]);

  const locations = useMemo(() => {
    const locs = new Set(jobs.map((j) => j.location).filter(Boolean));
    return ['All', ...Array.from(locs)];
  }, [jobs]);

  // Department counts
  const deptCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    jobs.forEach((j) => {
      counts[j.department] = (counts[j.department] || 0) + 1;
    });
    return counts;
  }, [jobs]);

  // Filtering Logic
  const filteredJobs = useMemo(() => {
    const activeJobs = jobs.filter((j) => j.is_active !== false);
    const searchMatched = filterAndRankJobs(activeJobs, searchTerm);

    const result = searchMatched.filter((job) => {
      const matchesDept = selectedDept === 'All' || job.department === selectedDept;
      const matchesType = selectedJobType === 'All' || job.job_type === selectedJobType;
      const matchesLocation =
        selectedLocation === 'All' || job.location === selectedLocation;
      const matchesSaved = !showSavedOnly || bookmarkedIds.includes(job.id);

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
    jobs,
    searchTerm,
    selectedDept,
    selectedJobType,
    selectedLocation,
    showSavedOnly,
    bookmarkedIds,
    sortBy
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
    <div className="bg-slate-50 text-slate-900 antialiased font-['Inter',_sans-serif] min-h-screen flex flex-col">
      <Helmet>
        <title>Open Positions | Mariwasa Recruitment</title>
      </Helmet>

      <Header />

      <div className="flex flex-1">
        <Sidebar />
        <main className="flex-grow min-w-0">

          {/* CANDIDATE JOB WORKSPACE HEADER & FILTERS */}
          <section className="pt-6 sm:pt-8 pb-6 px-4 sm:px-6 lg:px-10 bg-white border-b border-slate-200">
            <div className="max-w-[1360px] mx-auto space-y-5">

              {/* Top Title + Resume Matcher Quick Action */}
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div>
                  <h1 className="text-xl sm:text-2xl font-semibold text-slate-900">
                    Open Positions
                  </h1>
                  <p className="text-sm text-slate-600 mt-0.5">
                    Explore open roles at Mariwasa Siam Ceramics or filter by department, type, and location.
                  </p>
                </div>

                {/* Compact Candidate-Only Smart Match CTA */}
                <div className="flex flex-wrap items-center gap-3 bg-slate-50 border border-slate-200 px-4 py-3 rounded-xl shrink-0">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900">
                      Not sure which role fits?
                    </p>
                    <p className="text-xs text-slate-600">
                      Upload your resume to get AI-suggested openings
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigate('/candidate/apply')}
                    className="px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-medium text-xs flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
                  >
                    <FileUp size={14} />
                    <span>Find Job Suggestions</span>
                  </button>
                </div>
              </div>

              {/* FILTER BAR (No duplicate search bar; uses the navigation bar search) */}
              <div className="w-full bg-slate-50 p-3 sm:p-4 rounded-xl border border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 flex-1">
                  {/* Department Dropdown */}
                  <div className="relative">
                    <Building2 className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" size={15} />
                    <select
                      aria-label="Filter by Department"
                      value={selectedDept}
                      onChange={(e) => setSelectedDept(e.target.value)}
                      className="w-full appearance-none pl-9 pr-8 py-2 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-slate-500 text-sm text-slate-800 cursor-pointer truncate"
                    >
                      {departments.map((dept) => (
                        <option key={dept} value={dept}>
                          {dept === 'All'
                            ? 'All Departments'
                            : `${dept}${deptCounts[dept] ? ` (${deptCounts[dept]})` : ''}`}
                        </option>
                      ))}
                    </select>
                    <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" size={15} />
                  </div>

                  {/* Employment Type Dropdown */}
                  <div className="relative">
                    <Clock className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" size={15} />
                    <select
                      aria-label="Filter by Employment Type"
                      value={selectedJobType}
                      onChange={(e) => setSelectedJobType(e.target.value)}
                      className="w-full appearance-none pl-9 pr-8 py-2 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-slate-500 text-sm text-slate-800 cursor-pointer truncate"
                    >
                      {jobTypes.map((type) => (
                        <option key={type} value={type}>
                          {type === 'All' ? 'All Job Types' : type}
                        </option>
                      ))}
                    </select>
                    <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" size={15} />
                  </div>

                  {/* Location Dropdown */}
                  <div className="relative">
                    <MapPin className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" size={15} />
                    <select
                      aria-label="Filter by Location"
                      value={selectedLocation}
                      onChange={(e) => setSelectedLocation(e.target.value)}
                      className="w-full appearance-none pl-9 pr-8 py-2 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-slate-500 text-sm text-slate-800 cursor-pointer truncate"
                    >
                      {locations.map((loc) => (
                        <option key={loc} value={loc}>
                          {loc === 'All' ? 'All Locations' : loc}
                        </option>
                      ))}
                    </select>
                    <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" size={15} />
                  </div>
                </div>

                {/* Active Search Chip + Saved Jobs + Reset */}
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {searchTerm.trim() !== '' && (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-50 text-[#D10043] border border-rose-200 text-xs font-medium">
                      <span>Search: &ldquo;{searchTerm.trim()}&rdquo;</span>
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

                  <button
                    type="button"
                    onClick={() => setShowSavedOnly(!showSavedOnly)}
                    className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors border cursor-pointer ${showSavedOnly
                        ? 'bg-rose-50 text-[#D10043] border-rose-200'
                        : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-300'
                      }`}
                  >
                    <Bookmark size={13} className={showSavedOnly ? 'fill-[#D10043]' : ''} />
                    Saved Jobs
                    {bookmarkedIds.length > 0 && (
                      <span className={`text-[11px] px-1.5 py-0.2 rounded-full font-medium ${showSavedOnly ? 'bg-[#D10043] text-white' : 'bg-slate-100 text-slate-600'
                        }`}>
                        {bookmarkedIds.length}
                      </span>
                    )}
                  </button>

                  {hasActiveFilters && (
                    <button
                      type="button"
                      onClick={resetAllFilters}
                      className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-[#D10043] hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                    >
                      <RotateCcw size={13} />
                      Reset
                    </button>
                  )}
                </div>
              </div>

            </div>
          </section>

          {/* MAIN RESULTS SECTION */}
          <section id="jobs-results-anchor" className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-10 py-6 sm:py-8">

            {/* TOOLBAR & CONTROLS */}
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6 pb-4 border-b border-slate-200">

              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-lg sm:text-xl font-semibold text-slate-900">
                    {showSavedOnly
                      ? 'Your Saved Roles'
                      : searchTerm.trim()
                        ? `Results for "${searchTerm.trim()}"`
                        : 'Available Positions'}
                  </h2>
                  <span className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-slate-700 text-xs font-medium">
                    {filteredJobs.length}
                  </span>
                </div>
                <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                  {showSavedOnly
                    ? 'Review bookmarked positions and complete your applications'
                    : searchTerm.trim()
                      ? `Showing ${filteredJobs.length} matching role${filteredJobs.length === 1 ? '' : 's'} sorted by relevance`
                      : selectedDept !== 'All'
                        ? `Showing open roles in ${selectedDept}`
                        : 'Browse open roles across Mariwasa departments'}
                </p>
              </div>

              {/* View Mode & Sort Controls */}
              <div className="flex items-center gap-2.5 w-full sm:w-auto justify-between sm:justify-end">

                {/* Sort selector */}
                <div className="relative">
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value)}
                    className="appearance-none pl-3 pr-8 py-2 bg-white border border-slate-300 rounded-lg text-xs font-medium text-slate-700 hover:border-slate-400 focus:outline-none focus:border-slate-500 cursor-pointer"
                  >
                    <option value="featured">Sort: Featured</option>
                    <option value="title-asc">Title (A - Z)</option>
                    <option value="title-desc">Title (Z - A)</option>
                    <option value="department">Department</option>
                  </select>
                  <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" size={14} />
                </div>

                {/* View Switcher */}
                <div className="flex items-center bg-white p-1 rounded-lg border border-slate-200">
                  <button
                    type="button"
                    onClick={() => setViewMode('grid')}
                    title="Grid View"
                    className={`p-1.5 rounded-md transition-colors cursor-pointer ${viewMode === 'grid'
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-500 hover:text-slate-800 hover:bg-slate-100'
                      }`}
                  >
                    <LayoutGrid size={16} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('list')}
                    title="List View"
                    className={`p-1.5 rounded-md transition-colors cursor-pointer ${viewMode === 'list'
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-500 hover:text-slate-800 hover:bg-slate-100'
                      }`}
                  >
                    <List size={16} />
                  </button>
                </div>

              </div>

            </div>

            {/* LOADING STATE */}
            {isLoading ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {[1, 2, 3, 4, 5, 6].map((i) => (
                  <div
                    key={i}
                    className="bg-white rounded-xl p-5 border border-slate-200 space-y-4 animate-pulse"
                  >
                    <div className="flex items-center justify-between">
                      <div className="w-10 h-10 rounded-lg bg-slate-100" />
                      <div className="w-20 h-5 rounded-md bg-slate-100" />
                    </div>
                    <div className="space-y-2">
                      <div className="h-5 bg-slate-100 rounded w-3/4" />
                      <div className="h-4 bg-slate-100 rounded w-1/2" />
                    </div>
                    <div className="h-10 bg-slate-50 rounded-lg" />
                    <div className="flex gap-2">
                      <div className="h-9 bg-slate-100 rounded-lg flex-1" />
                      <div className="h-9 bg-slate-100 rounded-lg flex-1" />
                    </div>
                  </div>
                ))}
              </div>
            ) : filteredJobs.length === 0 ? (

              /* EMPTY STATE */
              <div className="py-16 text-center bg-white rounded-xl border border-dashed border-slate-300 px-6 max-w-2xl mx-auto">
                <div className="w-14 h-14 bg-rose-50 text-[#D10043] rounded-xl border border-rose-200 flex items-center justify-center mx-auto mb-4">
                  <Search size={26} />
                </div>
                <h3 className="text-lg font-semibold text-slate-900 mb-1.5">
                  No matching positions found
                </h3>
                <p className="text-slate-600 text-sm max-w-md mx-auto mb-6 leading-relaxed">
                  We couldn't find any job opportunities matching your current search parameters. Try adjusting keywords or clearing active filters.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={resetAllFilters}
                    className="inline-flex items-center gap-2 px-4 py-2 bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 rounded-lg font-medium text-sm transition-colors cursor-pointer"
                  >
                    <RotateCcw size={14} />
                    Reset all filters
                  </button>

                  <button
                    type="button"
                    onClick={() => navigate('/candidate/apply')}
                    className="inline-flex items-center gap-2 px-4 py-2 bg-[#D10043] hover:bg-[#b00038] text-white rounded-lg font-medium text-sm transition-colors cursor-pointer"
                  >
                    <FileUp size={14} />
                    <span>Find Job Suggestions</span>
                  </button>
                </div>
              </div>

            ) : viewMode === 'grid' ? (

              /* GRID VIEW */
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
                {paginatedJobs.map((job) => {
                  const isBookmarked = bookmarkedIds.includes(job.id);

                  // Parse skill tags
                  const skills = typeof job.skills_requirements === 'string'
                    ? job.skills_requirements.split(/[,;\n•]+/).map((s) => s.trim()).filter(Boolean)
                    : [];

                  return (
                    <div
                      key={job.id}
                      className="group bg-white rounded-xl p-5 sm:p-6 border border-slate-200 hover:border-slate-300 transition-colors flex flex-col justify-between"
                    >
                      <div>
                        {/* Top Meta Bar */}
                        <div className="flex items-start justify-between gap-3 mb-4">
                          <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-lg bg-slate-50 group-hover:bg-rose-50 border border-slate-200 flex items-center justify-center text-slate-500 group-hover:text-[#D10043] transition-colors">
                              <Building2 size={18} />
                            </div>
                            <div>
                              <span className="block text-xs font-semibold text-[#D10043]">
                                {job.department}
                              </span>
                              <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                                <span className={`w-1.5 h-1.5 rounded-full ${job.is_active ? 'bg-emerald-500' : 'bg-slate-400'}`} />
                                <span className="text-xs text-slate-500">
                                  {job.is_active ? 'Hiring Now' : 'Closed'}
                                </span>
                                {job.closing_soon && (
                                  <span className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200 text-[11px] font-medium">
                                    Closing soon
                                  </span>
                                )}
                              </div>
                              {job.closing_at && (
                                <p className="text-[11px] text-slate-500 mt-0.5">
                                  Applications close on {new Date(job.closing_at).toLocaleDateString()}
                                </p>
                              )}
                            </div>
                          </div>

                          {/* Bookmark Toggle Button */}
                          <button
                            type="button"
                            onClick={() => handleToggleBookmark(job.id)}
                            title={isBookmarked ? 'Remove Bookmark' : 'Save Job'}
                            className={`p-2 rounded-lg border transition-colors cursor-pointer ${isBookmarked
                                ? 'bg-rose-50 text-[#D10043] border-rose-200'
                                : 'text-slate-400 hover:text-[#D10043] hover:bg-rose-50/50 border-slate-200'
                              }`}
                          >
                            <Bookmark size={16} className={isBookmarked ? 'fill-[#D10043]' : ''} />
                          </button>
                        </div>

                        {/* Title */}
                        <h3 className="text-base sm:text-lg font-semibold text-slate-900 group-hover:text-[#D10043] transition-colors line-clamp-2 leading-snug mb-3">
                          {job.title}
                        </h3>

                        {/* Attribute Badges */}
                        <div className="flex flex-wrap items-center gap-2 mb-3.5 text-xs text-slate-600">
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-50 border border-slate-200">
                            <MapPin size={12} className="text-slate-400" />
                            {job.location}
                          </span>
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-50 border border-slate-200">
                            <Clock size={12} className="text-slate-400" />
                            {job.job_type}
                          </span>
                          {job.salary_range && (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-50 border border-slate-200 text-slate-700">
                              <Coins size={12} className="text-amber-500" />
                              {job.salary_range}
                            </span>
                          )}
                        </div>

                        {/* Role Description Snippet */}
                        <p className="text-slate-600 text-xs sm:text-sm leading-relaxed line-clamp-3 mb-4">
                          {job.description || job.skills_requirements || 'Mariwasa Siam Ceramics invites qualified applicants to explore this position.'}
                        </p>

                        {/* Skills Chips */}
                        {skills.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5 mb-5">
                            {skills.slice(0, 3).map((skill, sIdx) => (
                              <span
                                key={sIdx}
                                className="px-2 py-0.5 rounded-md text-xs font-medium bg-slate-50 border border-slate-200 text-slate-600"
                              >
                                {skill}
                              </span>
                            ))}
                            {skills.length > 3 && (
                              <span className="px-2 py-0.5 rounded-md text-xs font-medium text-slate-500 bg-slate-50">
                                +{skills.length - 3} more
                              </span>
                            )}
                          </div>
                        )}
                      </div>

                      {/* ACTION BUTTONS (Details & Apply Now) */}
                      <div className="pt-4 border-t border-slate-200 flex items-center gap-2.5">

                        {/* DETAILS BUTTON */}
                        <button
                          type="button"
                          onClick={() => handleOpenDetails(job)}
                          className="flex-1 py-2 px-3.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-medium text-xs sm:text-sm flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <FileText size={14} className="text-slate-500" />
                          Details
                        </button>

                        {/* APPLY NOW BUTTON */}
                        <button
                          type="button"
                          onClick={() => handleApply(job.id)}
                          disabled={!job.is_active}
                          className={`flex-1 py-2 px-3.5 rounded-lg font-medium text-xs sm:text-sm flex items-center justify-center gap-1.5 transition-colors ${job.is_active
                              ? 'bg-[#D10043] text-white hover:bg-[#b00038] cursor-pointer'
                              : 'bg-slate-100 text-slate-400 cursor-not-allowed'
                            }`}
                        >
                          {job.is_active ? (
                            <>
                              Apply
                              <ArrowRight size={14} />
                            </>
                          ) : (
                            'Closed'
                          )}
                        </button>

                      </div>

                    </div>
                  );
                })}
              </div>

            ) : (

              /* LIST VIEW */
              <div className="space-y-3.5">
                {paginatedJobs.map((job) => {
                  const isBookmarked = bookmarkedIds.includes(job.id);
                  const skills = typeof job.skills_requirements === 'string'
                    ? job.skills_requirements.split(/[,;\n•]+/).map((s) => s.trim()).filter(Boolean)
                    : [];

                  return (
                    <div
                      key={job.id}
                      className="group bg-white rounded-xl p-5 border border-slate-200 hover:border-slate-300 transition-colors flex flex-col lg:flex-row lg:items-center justify-between gap-5"
                    >
                      {/* Left: Info */}
                      <div className="flex items-start gap-4 flex-1 min-w-0">
                        <div className="w-11 h-11 rounded-lg bg-slate-50 group-hover:bg-rose-50 border border-slate-200 flex items-center justify-center text-slate-500 group-hover:text-[#D10043] transition-colors shrink-0">
                          <Building2 size={20} />
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2 mb-1">
                            <span className="text-xs font-semibold text-[#D10043]">
                              {job.department}
                            </span>
                            <span className="text-slate-300">•</span>
                            <span className="text-xs text-slate-500">
                              {job.location}
                            </span>
                            <span className="text-slate-300">•</span>
                            <span className="text-xs text-slate-500">
                              {job.job_type}
                            </span>
                          </div>

                          <h3 className="text-base sm:text-lg font-semibold text-slate-900 group-hover:text-[#D10043] transition-colors truncate">
                            {job.title}
                          </h3>

                          <p className="text-slate-600 text-xs sm:text-sm line-clamp-1 mt-1 max-w-2xl">
                            {job.description || job.skills_requirements || 'Mariwasa position open for immediate consideration.'}
                          </p>

                          {skills.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1.5 mt-2">
                              {skills.slice(0, 4).map((skill, sIdx) => (
                                <span
                                  key={sIdx}
                                  className="px-2 py-0.5 rounded-md text-xs font-medium bg-slate-50 border border-slate-200 text-slate-600"
                                >
                                  {skill}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Right: Actions */}
                      <div className="flex items-center gap-2 shrink-0 pt-3 lg:pt-0 border-t lg:border-t-0 border-slate-200">

                        {/* Bookmark Button */}
                        <button
                          type="button"
                          onClick={() => handleToggleBookmark(job.id)}
                          title={isBookmarked ? 'Remove Bookmark' : 'Save Job'}
                          className={`p-2 rounded-lg border transition-colors cursor-pointer ${isBookmarked
                              ? 'bg-rose-50 text-[#D10043] border-rose-200'
                              : 'text-slate-400 hover:text-[#D10043] hover:bg-rose-50/50 border-slate-300'
                            }`}
                        >
                          <Bookmark size={16} className={isBookmarked ? 'fill-[#D10043]' : ''} />
                        </button>

                        {/* Details Button */}
                        <button
                          type="button"
                          onClick={() => handleOpenDetails(job)}
                          className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-medium text-xs sm:text-sm flex items-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <FileText size={14} className="text-slate-500" />
                          Details
                        </button>

                        {/* Apply Button */}
                        <button
                          type="button"
                          onClick={() => handleApply(job.id)}
                          disabled={!job.is_active}
                          className={`px-4 py-2 rounded-lg font-medium text-xs sm:text-sm flex items-center gap-1.5 transition-colors ${job.is_active
                              ? 'bg-[#D10043] text-white hover:bg-[#b00038] cursor-pointer'
                              : 'bg-slate-100 text-slate-400 cursor-not-allowed'
                            }`}
                        >
                          {job.is_active ? (
                            <>
                              Apply Now
                              <ArrowRight size={14} />
                            </>
                          ) : (
                            'Closed'
                          )}
                        </button>

                      </div>

                    </div>
                  );
                })}
              </div>

            )}

            {/* RESPONSIVE PAGINATION BAR */}
            {totalPages > 1 && (
              <div className="mt-8 flex flex-col sm:flex-row items-center justify-between gap-4 bg-white px-5 py-4 rounded-xl border border-slate-200">
                <div className="text-xs sm:text-sm text-slate-600 text-center sm:text-left">
                  Showing <span className="font-semibold text-slate-900">{(currentPage - 1) * itemsPerPage + 1}</span> - <span className="font-semibold text-slate-900">{Math.min(currentPage * itemsPerPage, filteredJobs.length)}</span> of <span className="font-semibold text-slate-900">{filteredJobs.length}</span> positions
                </div>

                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={handlePrevPage}
                    disabled={currentPage === 1}
                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  >
                    <ArrowRight size={14} className="rotate-180" />
                    Prev
                  </button>

                  <div className="flex items-center gap-1.5">
                    <span className="w-8 h-8 flex items-center justify-center rounded-lg bg-slate-900 text-white font-semibold text-xs">
                      {currentPage}
                    </span>
                    <span className="text-xs font-medium text-slate-500">/ {totalPages}</span>
                  </div>

                  <button
                    type="button"
                    onClick={handleNextPage}
                    disabled={currentPage === totalPages}
                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  >
                    Next
                    <ArrowRight size={14} />
                  </button>
                </div>
              </div>
            )}

          </section>

        </main>
      </div>

      {/* CANDIDATE JOB DETAILS MODAL */}
      <CandidateJobDetailsModal
        isOpen={isDetailsModalOpen}
        onClose={handleCloseDetails}
        job={selectedJobForDetails}
        onApply={handleApply}
        isBookmarked={selectedJobForDetails ? bookmarkedIds.includes(selectedJobForDetails.id) : false}
        onToggleBookmark={handleToggleBookmark}
      />

    </div>
  );
};

export default FindJob;
