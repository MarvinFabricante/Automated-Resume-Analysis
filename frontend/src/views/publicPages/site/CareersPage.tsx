import React, { useState, useMemo, useEffect, useRef } from 'react';
import { useNavigate } from '@/utils/navigation';
import { Helmet } from 'react-helmet-async';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { useGSAP } from '@gsap/react';
import jobService from '../../../services/jobService';
import {
  ChevronDown,
  ChevronUp,
  Briefcase,
  Search,
  X,
  MapPin,
  Clock,
  ArrowRight,
  CircleDot,
  Building2,
  Banknote,
  Calendar,
  Sparkles,
  FileText,
  ClipboardCheck,
  CheckCircle2,
  Users,
  SlidersHorizontal,
  RotateCcw,
  ArrowUpRight,
} from 'lucide-react';
import Footer from '../../../components/layout/Footer';
import Header from '../../../components/layout/Header';
import { Job } from '../../../types';
import { isTokenExpired } from '../../../utils/token';
import { buildCleanTextPreview } from '../../../utils/textPreview';
import {
  parseSkillTags,
  formatJobCalendarDate,
  getClosingDeadlineInfo,
  hasJobAssessment,
  resolveApplyPath,
} from '../../../utils/jobDisplayUtils';

if (typeof window !== 'undefined') {
  gsap.registerPlugin(ScrollTrigger);
}

interface DynamicJob extends Job {
  [key: string]: any;
}

const INITIAL_CARD_SKILLS = 4;
const JOBS_PER_PAGE = 10;

const CareersPage: React.FC = () => {
  const navigate = useNavigate();
  const containerRef = useRef<HTMLDivElement>(null);
  const openingsRef = useRef<HTMLElement>(null);

  // Authenticated candidates belong in the Candidate Portal's Open Positions view (/candidate/findjobs)
  useEffect(() => {
    const token = typeof localStorage !== 'undefined' ? localStorage.getItem('token') : null;
    const role = typeof localStorage !== 'undefined' ? (localStorage.getItem('role') || '').toUpperCase() : '';
    if (token && !isTokenExpired(token) && role === 'CANDIDATE') {
      navigate('/candidate/findjobs', { replace: true });
    }
  }, [navigate]);

  const [jobs, setJobs] = useState<DynamicJob[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedDept, setSelectedDept] = useState('All Departments');
  const [selectedJobType, setSelectedJobType] = useState('All Work Types');
  const [statusFilter, setStatusFilter] = useState<'open' | 'all'>('open');
  const [sortBy, setSortBy] = useState<'newest' | 'closing' | 'title'>('newest');
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [expandedDescIds, setExpandedDescIds] = useState<Record<string, boolean>>({});
  const [expandedSkillIds, setExpandedSkillIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const fetchPublicJobs = async () => {
      try {
        setIsLoading(true);
        const response = await jobService.getAllJobs();
        const rawData = Array.isArray(response.data) ? response.data : [];

        const dynamicJobs: DynamicJob[] = rawData.map((job: any) => ({
          ...job,
          title: job.job_title || job.title || 'Open Position',
          department: job.department || 'General',
          location: job.location || 'Philippines',
          job_type: job.job_type || job.employment_type || 'Full-time',
          salary_range: job.salary_range || 'Competitive Compensation',
          is_active: Boolean(job.is_active),
          skills_requirements:
            typeof job.skills_requirements === 'string'
              ? job.skills_requirements
              : Array.isArray(job.skills_requirements)
                ? job.skills_requirements.join(', ')
                : '',
        }));

        setJobs(dynamicJobs);
        // If there are currently no active openings, show all roles so visitors still see listings
        const activeCount = dynamicJobs.filter((j) => j.is_active).length;
        if (activeCount === 0 && dynamicJobs.length > 0) {
          setStatusFilter('all');
        }
      } catch (error) {
        console.error('Error loading careers:', error);
      } finally {
        setIsLoading(false);
      }
    };

    fetchPublicJobs();
  }, []);

  // Reset to page 1 when filters or sorting change
  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, selectedDept, selectedJobType, statusFilter, sortBy]);

  const activeJobsCount = useMemo(() => jobs.filter((j) => j.is_active).length, [jobs]);
  const closedJobsCount = useMemo(() => jobs.filter((j) => !j.is_active).length, [jobs]);

  const statusScopedJobs = useMemo(() => {
    if (statusFilter === 'open') {
      return jobs.filter((j) => j.is_active);
    }
    return jobs;
  }, [jobs, statusFilter]);

  const departmentsWithCounts = useMemo(() => {
    const counts = new Map<string, number>();
    statusScopedJobs.forEach((job) => {
      const dept = job.department || 'General';
      counts.set(dept, (counts.get(dept) || 0) + 1);
    });
    const sorted = Array.from(counts.entries()).sort((a, b) => a[0].localeCompare(b[0]));
    return [{ name: 'All Departments', count: statusScopedJobs.length }, ...sorted.map(([name, count]) => ({ name, count }))];
  }, [statusScopedJobs]);

  const workTypes = useMemo(() => {
    const unique = Array.from(
      new Set(jobs.map((job) => job.job_type || 'Full-time').filter(Boolean))
    ).sort();
    return ['All Work Types', ...unique];
  }, [jobs]);

  const totalActiveDepartments = useMemo(() => {
    const activeJobs = jobs.filter((j) => j.is_active);
    const source = activeJobs.length > 0 ? activeJobs : jobs;
    return new Set(source.map((j) => j.department).filter(Boolean)).size;
  }, [jobs]);

  const filteredJobs = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();

    const matched = statusScopedJobs.filter((job) => {
      const titleStr = String(job.title || job.job_title || '').toLowerCase();
      const deptStr = String(job.department || '').toLowerCase();
      const locStr = String(job.location || '').toLowerCase();
      const descStr = String(job.description || '').toLowerCase();
      const skillsStr = String(
        typeof job.skills_requirements === 'string'
          ? job.skills_requirements
          : Array.isArray(job.skills_requirements)
            ? job.skills_requirements.join(' ')
            : ''
      ).toLowerCase();

      const matchesSearch =
        !term ||
        titleStr.includes(term) ||
        deptStr.includes(term) ||
        locStr.includes(term) ||
        skillsStr.includes(term) ||
        descStr.includes(term);

      const matchesDept = selectedDept === 'All Departments' || job.department === selectedDept;
      const matchesType =
        selectedJobType === 'All Work Types' || (job.job_type || 'Full-time') === selectedJobType;

      return matchesSearch && matchesDept && matchesType;
    });

    return [...matched].sort((a, b) => {
      // Keep active jobs ahead of closed jobs when viewing all
      if (a.is_active !== b.is_active) {
        return a.is_active ? -1 : 1;
      }
      if (sortBy === 'title') {
        return String(a.title || '').localeCompare(String(b.title || ''));
      }
      if (sortBy === 'closing') {
        const aTime = a.closing_at ? new Date(a.closing_at).getTime() : Number.MAX_SAFE_INTEGER;
        const bTime = b.closing_at ? new Date(b.closing_at).getTime() : Number.MAX_SAFE_INTEGER;
        return aTime - bTime;
      }
      const aDate = new Date(a.posted_at || a.created_at || 0).getTime();
      const bDate = new Date(b.posted_at || b.created_at || 0).getTime();
      return bDate - aDate;
    });
  }, [statusScopedJobs, searchTerm, selectedDept, selectedJobType, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filteredJobs.length / JOBS_PER_PAGE));
  const paginatedJobs = filteredJobs.slice(
    (currentPage - 1) * JOBS_PER_PAGE,
    currentPage * JOBS_PER_PAGE
  );

  const searchSuggestions = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    if (!term) return [];
    const titles = jobs
      .filter((job) => {
        const title = String(job.title || job.job_title || '').toLowerCase();
        const dept = String(job.department || '').toLowerCase();
        return title.includes(term) || dept.includes(term);
      })
      .map((job) => String(job.title || job.job_title || ''));
    return Array.from(new Set(titles)).slice(0, 6);
  }, [jobs, searchTerm]);

  const hasActiveFilters =
    Boolean(searchTerm.trim()) ||
    selectedDept !== 'All Departments' ||
    selectedJobType !== 'All Work Types';

  const resetAllFilters = () => {
    setSearchTerm('');
    setSelectedDept('All Departments');
    setSelectedJobType('All Work Types');
    setSortBy('newest');
  };

  const toggleDescExpand = (key: string) => {
    setExpandedDescIds((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const toggleSkillsExpand = (key: string) => {
    setExpandedSkillIds((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const scrollToOpenings = () => {
    openingsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  // Hero Entrance Animation
  useGSAP(
    () => {
      const heroTl = gsap.timeline({ defaults: { ease: 'power3.out' } });
      heroTl
        .fromTo(
          '.careers-hero-item',
          { y: 22, opacity: 0 },
          { y: 0, opacity: 1, duration: 0.7, stagger: 0.08, clearProps: 'all' }
        )
        .fromTo(
          '.careers-search-container',
          { y: 24, opacity: 0 },
          { y: 0, opacity: 1, duration: 0.65, clearProps: 'all' },
          '-=0.35'
        );
    },
    { scope: containerRef, dependencies: [] }
  );

  // Job Card Entrance Transitions
  useGSAP(
    () => {
      if (isLoading) return;
      const cards = containerRef.current?.querySelectorAll<HTMLElement>('.job-card');
      if (cards && cards.length > 0) {
        gsap.fromTo(
          cards,
          { y: 18, opacity: 0 },
          {
            y: 0,
            opacity: 1,
            duration: 0.4,
            stagger: 0.04,
            ease: 'power2.out',
            clearProps: 'all',
          }
        );
      }
      ScrollTrigger.refresh();
    },
    { scope: containerRef, dependencies: [isLoading, currentPage, filteredJobs] }
  );

  return (
    <div
      ref={containerRef}
      className="bg-[#F8FAFC] text-slate-900 antialiased min-h-screen flex flex-col selection:bg-rose-100 selection:text-rose-900 overflow-x-clip"
    >
      <Helmet>
        <title>Careers at Mariwasa | Open Positions</title>
      </Helmet>

      <Header />

      {/* Executive Hero Section */}
      <section className="relative overflow-hidden bg-gradient-to-br from-slate-950 via-[#151824] to-[#2e0a19] text-white pt-10 pb-16 sm:pt-16 sm:pb-24">
        {/* Subtle Architectural Grid & Ambient Crimson Glow */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-[0.07]"
          style={{
            backgroundImage:
              'linear-gradient(to right, rgba(255,255,255,0.6) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.6) 1px, transparent 1px)',
            backgroundSize: '48px 48px',
          }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 right-0 w-[460px] h-[460px] rounded-full bg-[#D60041]/25 blur-[110px]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-24 -left-16 w-[360px] h-[360px] rounded-full bg-rose-500/15 blur-[100px]"
        />

        <div className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6">
          <div className="max-w-3xl">
            <div className="careers-hero-item inline-flex flex-wrap items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/10 border border-white/15 backdrop-blur-sm mb-5 max-w-full">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
              <span className="text-xs font-semibold text-rose-100 tracking-wide">
                Careers at Mariwasa Siam Ceramics
              </span>
              {!isLoading && activeJobsCount > 0 && (
                <span className="text-[11px] font-semibold bg-[#D60041] text-white px-2 py-0.5 rounded-full tabular-nums whitespace-nowrap">
                  {activeJobsCount} {activeJobsCount === 1 ? 'role open' : 'roles open'}
                </span>
              )}
            </div>

            <h1 className="careers-hero-item text-2xl min-[380px]:text-3xl sm:text-5xl lg:text-[54px] font-bold tracking-tight leading-[1.12] text-white">
              Build a Career That{' '}
              <span className="text-transparent bg-clip-text bg-gradient-to-r from-rose-300 via-rose-400 to-[#ff4d84]">
                Shapes Quality Living
              </span>
            </h1>

            <p className="careers-hero-item mt-4 sm:mt-5 text-sm sm:text-base lg:text-lg text-slate-300 leading-relaxed max-w-2xl">
              Join a trusted Philippine ceramic manufacturing leader. Explore open roles across
              engineering, production, quality assurance, sales, and corporate teams, and apply
              online in minutes.
            </p>

            {/* Hero Primary & Secondary CTAs */}
            <div className="careers-hero-item mt-6 sm:mt-7 flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-3">
              <button
                type="button"
                onClick={scrollToOpenings}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 sm:px-6 py-3 rounded-xl bg-[#D60041] hover:bg-[#b50037] text-white text-sm font-semibold shadow-lg shadow-rose-950/40 transition-all cursor-pointer active:scale-[0.99]"
              >
                <Briefcase size={16} className="shrink-0" />
                <span>Browse Open Positions</span>
                <ArrowRight size={16} className="shrink-0" />
              </button>

              <button
                type="button"
                onClick={() => navigate(resolveApplyPath())}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 sm:px-5 py-3 rounded-xl bg-white/10 hover:bg-white/15 border border-white/20 text-white text-xs sm:text-sm font-semibold backdrop-blur-sm transition-all cursor-pointer text-center"
              >
                <Sparkles size={16} className="text-rose-300 shrink-0" />
                <span>Not sure which role fits? Get Job Suggestions</span>
              </button>
            </div>
          </div>

          {/* Live Hiring Highlights Strip */}
          <div className="careers-hero-item mt-8 sm:mt-10 grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
            <div className="rounded-2xl bg-white/[0.07] border border-white/10 backdrop-blur-sm p-3.5 sm:p-4 flex items-center gap-3.5 min-w-0">
              <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-[#D60041]/20 border border-rose-400/25 text-rose-300 flex items-center justify-center shrink-0">
                <Briefcase size={19} />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-medium text-slate-300">Open Positions</p>
                <p className="text-base sm:text-lg font-bold text-white tabular-nums mt-0.5 break-words">
                  {isLoading ? 'Loading' : `${activeJobsCount} Active ${activeJobsCount === 1 ? 'Role' : 'Roles'}`}
                </p>
              </div>
            </div>

            <div className="rounded-2xl bg-white/[0.07] border border-white/10 backdrop-blur-sm p-3.5 sm:p-4 flex items-center gap-3.5 min-w-0">
              <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-sky-500/15 border border-sky-400/25 text-sky-300 flex items-center justify-center shrink-0">
                <Building2 size={19} />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-medium text-slate-300">Hiring Teams</p>
                <p className="text-base sm:text-lg font-bold text-white tabular-nums mt-0.5 break-words">
                  {isLoading
                    ? 'Loading'
                    : `${totalActiveDepartments} ${totalActiveDepartments === 1 ? 'Department' : 'Departments'}`}
                </p>
              </div>
            </div>

            <div className="rounded-2xl bg-white/[0.07] border border-white/10 backdrop-blur-sm p-3.5 sm:p-4 flex items-center gap-3.5 min-w-0">
              <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-emerald-500/15 border border-emerald-400/25 text-emerald-300 flex items-center justify-center shrink-0">
                <CheckCircle2 size={19} />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-medium text-slate-300">Simple Online Application</p>
                <p className="text-base sm:text-lg font-bold text-white mt-0.5 break-words">Apply as Guest or Member</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <main className="flex-grow max-w-6xl mx-auto px-4 sm:px-6 w-full pb-16 sm:pb-24">
        {/* Elevated Search & Filter Card */}
        <section
          ref={openingsRef}
          id="open-positions"
          className="careers-search-container -mt-10 relative z-20 mb-8"
        >
          <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xl shadow-slate-900/5 p-4 sm:p-6 space-y-4">
            {/* Search & Dropdown Controls */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
              {/* Search Box */}
              <div className="relative md:col-span-6">
                <Search
                  size={17}
                  className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none z-20"
                />
                <input
                  type="text"
                  placeholder="Search by job title, skill, department, or location"
                  value={searchTerm}
                  onChange={(e) => {
                    setSearchTerm(e.target.value);
                    setShowSuggestions(true);
                  }}
                  onFocus={() => setShowSuggestions(true)}
                  onBlur={() => setTimeout(() => setShowSuggestions(false), 180)}
                  aria-label="Search open positions"
                  className="w-full pl-11 pr-10 py-3 rounded-xl bg-slate-50 border border-slate-200/90 hover:border-slate-300 focus:bg-white focus:border-[#D60041] focus:ring-2 focus:ring-[#D60041]/15 text-sm text-slate-900 placeholder:text-slate-400 outline-none transition-all"
                />
                {searchTerm && (
                  <button
                    type="button"
                    onClick={() => setSearchTerm('')}
                    aria-label="Clear search"
                    className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 transition-colors cursor-pointer z-20"
                  >
                    <X size={14} />
                  </button>
                )}

                {showSuggestions && searchSuggestions.length > 0 && (
                  <div className="absolute top-[calc(100%+6px)] left-0 w-full bg-white border border-slate-200 rounded-xl shadow-xl z-30 overflow-hidden py-1.5">
                    <p className="px-4 py-1 text-[11px] font-semibold text-slate-400">
                      Matching Positions
                    </p>
                    {searchSuggestions.map((suggestion) => (
                      <button
                        key={suggestion}
                        type="button"
                        onClick={() => {
                          setSearchTerm(suggestion);
                          setShowSuggestions(false);
                        }}
                        className="w-full text-left px-4 py-2.5 hover:bg-rose-50 text-sm font-medium text-slate-700 hover:text-[#D60041] transition-colors flex items-center gap-2.5 cursor-pointer"
                      >
                        <Search size={14} className="text-slate-400 shrink-0" />
                        <span className="break-words">{suggestion}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Work Type Filter */}
              <div className="relative md:col-span-3">
                <select
                  value={selectedJobType}
                  onChange={(e) => setSelectedJobType(e.target.value)}
                  aria-label="Filter by work type"
                  className="w-full appearance-none pl-4 pr-10 py-3 rounded-xl bg-slate-50 border border-slate-200/90 hover:border-slate-300 focus:bg-white focus:border-[#D60041] focus:ring-2 focus:ring-[#D60041]/15 text-sm font-medium text-slate-700 cursor-pointer outline-none transition-all"
                >
                  {workTypes.map((type) => (
                    <option key={type} value={type}>
                      {type}
                    </option>
                  ))}
                </select>
                <ChevronDown
                  size={16}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                />
              </div>

              {/* Sort Order */}
              <div className="relative md:col-span-3">
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as 'newest' | 'closing' | 'title')}
                  aria-label="Sort job listings"
                  className="w-full appearance-none pl-4 pr-10 py-3 rounded-xl bg-slate-50 border border-slate-200/90 hover:border-slate-300 focus:bg-white focus:border-[#D60041] focus:ring-2 focus:ring-[#D60041]/15 text-sm font-medium text-slate-700 cursor-pointer outline-none transition-all"
                >
                  <option value="newest">Sort: Newest First</option>
                  <option value="closing">Sort: Closing Soon</option>
                  <option value="title">Sort: Title (A to Z)</option>
                </select>
                <ChevronDown
                  size={16}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                />
              </div>
            </div>

            {/* Department Pills + Open/All Toggle */}
            <div className="pt-3 border-t border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3 min-w-0">
              <div className="flex flex-col sm:flex-row sm:items-center gap-2 min-w-0 flex-1">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 shrink-0">
                  <SlidersHorizontal size={13} />
                  <span>Department:</span>
                </span>
                <div className="overflow-x-auto max-w-full pb-1 sm:overflow-visible sm:pb-0">
                  <div className="flex items-center gap-2 min-w-max sm:min-w-0 sm:flex-wrap">
                    {departmentsWithCounts.map((dept) => {
                      const isSelected = selectedDept === dept.name;
                      return (
                        <button
                          key={dept.name}
                          type="button"
                          onClick={() => setSelectedDept(dept.name)}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer border whitespace-nowrap ${
                            isSelected
                              ? 'bg-[#D60041] text-white border-[#D60041] shadow-xs'
                              : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100 hover:border-slate-300'
                          }`}
                        >
                          <span>{dept.name}</span>
                          <span
                            className={`text-[11px] tabular-nums px-1.5 py-0.2 rounded-full ${
                              isSelected ? 'bg-white/20 text-white' : 'bg-white text-slate-500'
                            }`}
                          >
                            {dept.count}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {closedJobsCount > 0 && (
                <div className="grid grid-cols-2 sm:inline-flex items-center bg-slate-100 p-1 rounded-xl shrink-0 w-full sm:w-auto">
                  <button
                    type="button"
                    onClick={() => setStatusFilter('open')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer text-center whitespace-nowrap ${
                      statusFilter === 'open'
                        ? 'bg-white text-slate-950 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Open Only ({activeJobsCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => setStatusFilter('all')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer text-center whitespace-nowrap ${
                      statusFilter === 'all'
                        ? 'bg-white text-slate-950 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    All Roles ({jobs.length})
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Results Summary Bar */}
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 px-1">
            <p className="text-sm font-medium text-slate-600">
              {isLoading ? (
                <span>Loading available positions</span>
              ) : (
                <>
                  Showing{' '}
                  <strong className="font-semibold text-slate-950 tabular-nums">
                    {filteredJobs.length}
                  </strong>{' '}
                  {statusFilter === 'open' ? 'open' : 'listed'}{' '}
                  {filteredJobs.length === 1 ? 'position' : 'positions'}
                  {selectedDept !== 'All Departments' && (
                    <>
                      {' '}
                      in <strong className="font-semibold text-slate-950">{selectedDept}</strong>
                    </>
                  )}
                  {searchTerm.trim() && (
                    <>
                      {' '}
                      matching <strong className="font-semibold text-slate-950">"{searchTerm.trim()}"</strong>
                    </>
                  )}
                </>
              )}
            </p>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetAllFilters}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#D60041] hover:text-[#B50037] bg-rose-50 hover:bg-rose-100 px-3 py-1.5 rounded-lg transition-colors cursor-pointer"
              >
                <RotateCcw size={13} />
                <span>Reset Filters</span>
              </button>
            )}
          </div>
        </section>

        {/* Job Cards Grid (2 per row on desktop) */}
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-12 items-stretch">
          {isLoading ? (
            Array.from({ length: 4 }).map((_, idx) => (
              <div
                key={idx}
                className="bg-white rounded-2xl border border-slate-200/80 p-6 space-y-4 animate-pulse"
              >
                <div className="flex justify-between">
                  <div className="h-6 w-28 bg-slate-100 rounded-full" />
                  <div className="h-6 w-20 bg-slate-100 rounded-full" />
                </div>
                <div className="h-7 w-3/4 bg-slate-200/80 rounded-lg" />
                <div className="space-y-2">
                  <div className="h-4 w-full bg-slate-100 rounded" />
                  <div className="h-4 w-5/6 bg-slate-100 rounded" />
                </div>
                <div className="flex gap-2">
                  <div className="h-6 w-20 bg-slate-100 rounded-lg" />
                  <div className="h-6 w-24 bg-slate-100 rounded-lg" />
                  <div className="h-6 w-16 bg-slate-100 rounded-lg" />
                </div>
                <div className="h-24 bg-slate-50 rounded-xl" />
                <div className="flex gap-3">
                  <div className="h-11 flex-1 bg-slate-100 rounded-xl" />
                  <div className="h-11 flex-1 bg-slate-200 rounded-xl" />
                </div>
              </div>
            ))
          ) : paginatedJobs.length > 0 ? (
            paginatedJobs.map((job) => {
              const cardKey = String(job.id ?? job.job_id);
              const targetJobId = job.job_id || job.id;
              const skills = parseSkillTags(job.skills_requirements);
              const isSkillsExpanded = !!expandedSkillIds[cardKey];
              const visibleSkills = isSkillsExpanded ? skills : skills.slice(0, INITIAL_CARD_SKILLS);
              const hiddenSkillsCount = Math.max(0, skills.length - INITIAL_CARD_SKILLS);

              const overviewSource =
                (job.description && job.description.trim()) ||
                `Join our ${job.department} team at Mariwasa and contribute to high-quality operations and customer excellence.`;
              const { preview: descPreview, isLong: isDescLong } = buildCleanTextPreview(
                overviewSource,
                160
              );
              const isDescExpanded = !!expandedDescIds[cardKey];

              const deadline = getClosingDeadlineInfo(job.closing_at, job.is_active);
              const postedDate = formatJobCalendarDate(job.posted_at || job.created_at);
              const includesAssessment = hasJobAssessment(job);

              return (
                <article
                  key={cardKey}
                  onClick={() => navigate(`/job-details/${encodeURIComponent(String(targetJobId))}`, { state: { job } })}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      navigate(`/job-details/${encodeURIComponent(String(targetJobId))}`, {
                        state: { job },
                      });
                    }
                  }}
                  className="job-card group bg-white rounded-2xl border border-slate-200/90 hover:border-[#D60041]/45 shadow-xs hover:shadow-xl hover:shadow-slate-200/70 transition-all duration-300 flex flex-col overflow-hidden cursor-pointer focus:outline-hidden focus:ring-2 focus:ring-[#D60041]/30"
                >
                  {/* Hover Crimson Top Bar */}
                  <div className="h-1 w-full bg-gradient-to-r from-[#D60041] via-rose-500 to-amber-400 opacity-75 group-hover:opacity-100 transition-opacity" />

                  <div className="p-4 sm:p-6 flex flex-col flex-grow">
                    {/* Top Row: Department, Job Code, Status */}
                    <div className="flex flex-wrap items-start justify-between gap-2 mb-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-rose-50 border border-rose-200/70 text-[11px] font-semibold text-[#D60041]">
                          <Building2 size={12} />
                          <span>{job.department}</span>
                        </span>
                        {job.job_id && (
                          <span className="px-2 py-0.5 rounded-md bg-slate-100 text-[11px] font-medium text-slate-500 font-mono">
                            {job.job_id}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
                            job.is_active
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200/80'
                              : 'bg-slate-100 text-slate-600 border-slate-200'
                          }`}
                        >
                          <CircleDot size={10} className={job.is_active ? 'animate-pulse' : ''} />
                          <span>{job.is_active ? 'Now Hiring' : 'Closed'}</span>
                        </span>

                        {deadline?.isUrgent && job.is_active && (
                          <span className="px-2.5 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-[11px] font-semibold">
                            {deadline.label}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Full Job Title (No truncation) */}
                    <h2 className="text-lg sm:text-xl font-bold text-slate-950 group-hover:text-[#D60041] transition-colors leading-snug tracking-tight break-words mb-2.5">
                      {job.title || job.job_title}
                    </h2>

                    {/* Clean Overview Preview with inline See more / Show less */}
                    <p className="text-sm text-slate-600 leading-relaxed break-words mb-4">
                      {isDescExpanded || !isDescLong ? overviewSource : descPreview}
                      {isDescLong && (
                        <button
                          type="button"
                          aria-expanded={isDescExpanded}
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleDescExpand(cardKey);
                          }}
                          className="inline-flex items-center gap-0.5 ml-1.5 text-xs font-semibold text-[#D60041] hover:text-[#B50037] underline decoration-[#D60041]/35 underline-offset-2 cursor-pointer align-baseline"
                        >
                          <span>{isDescExpanded ? 'Show less' : 'See more'}</span>
                          {isDescExpanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                        </button>
                      )}
                    </p>

                    {/* Expandable Skills List */}
                    {skills.length > 0 && (
                      <div className="mb-5">
                        <p className="text-[11px] font-semibold text-slate-500 mb-2">Key Skills</p>
                        <div className="flex flex-wrap gap-1.5">
                          {visibleSkills.map((skill) => (
                            <span
                              key={skill}
                              className="px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200/80 text-xs font-medium text-slate-700"
                            >
                              {skill}
                            </span>
                          ))}
                          {hiddenSkillsCount > 0 && (
                            <button
                              type="button"
                              aria-expanded={isSkillsExpanded}
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleSkillsExpand(cardKey);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200/80 text-xs font-semibold text-[#D60041] transition-colors cursor-pointer"
                            >
                              <span>
                                {isSkillsExpanded ? 'Show less' : `+${hiddenSkillsCount} more`}
                              </span>
                            </button>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Structured Key Role Facts */}
                    <div className="bg-slate-50/90 rounded-xl p-3.5 sm:p-4 border border-slate-200/75 mt-auto space-y-3">
                      <div className="grid grid-cols-1 min-[420px]:grid-cols-2 gap-2.5 sm:gap-3">
                        <div className="flex items-start gap-2.5">
                          <div className="w-7 h-7 rounded-lg bg-white border border-slate-200/80 text-slate-500 flex items-center justify-center shrink-0 mt-0.5">
                            <MapPin size={14} />
                          </div>
                          <div className="min-w-0">
                            <span className="block text-[11px] text-slate-500 font-medium">
                              Location
                            </span>
                            <span className="block text-xs font-semibold text-slate-900 leading-snug break-words">
                              {job.location}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-start gap-2.5">
                          <div className="w-7 h-7 rounded-lg bg-white border border-slate-200/80 text-slate-500 flex items-center justify-center shrink-0 mt-0.5">
                            <Clock size={14} />
                          </div>
                          <div className="min-w-0">
                            <span className="block text-[11px] text-slate-500 font-medium">
                              Work Type
                            </span>
                            <span className="block text-xs font-semibold text-slate-900 leading-snug break-words">
                              {job.job_type}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-start gap-2.5">
                          <div className="w-7 h-7 rounded-lg bg-white border border-slate-200/80 text-[#D60041] flex items-center justify-center shrink-0 mt-0.5">
                            <Banknote size={14} />
                          </div>
                          <div className="min-w-0">
                            <span className="block text-[11px] text-slate-500 font-medium">
                              Salary Range
                            </span>
                            <span className="block text-xs font-semibold text-slate-900 leading-snug break-words">
                              {job.salary_range}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-start gap-2.5">
                          <div className="w-7 h-7 rounded-lg bg-white border border-slate-200/80 text-slate-500 flex items-center justify-center shrink-0 mt-0.5">
                            <Calendar size={14} />
                          </div>
                          <div className="min-w-0">
                            <span className="block text-[11px] text-slate-500 font-medium">
                              {deadline ? 'Application Deadline' : 'Date Posted'}
                            </span>
                            <span className="block text-xs font-semibold text-slate-900 leading-snug break-words">
                              {deadline
                                ? deadline.label
                                : postedDate
                                  ? `Posted ${postedDate}`
                                  : 'Open until filled'}
                            </span>
                          </div>
                        </div>
                      </div>

                      {(job.require_resume_upload || includesAssessment) && (
                        <div className="pt-2.5 border-t border-slate-200/70 flex flex-wrap items-center gap-2">
                          {job.require_resume_upload && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white border border-slate-200 text-[11px] font-medium text-slate-700">
                              <FileText size={11} className="text-slate-500" />
                              <span>Resume Required</span>
                            </span>
                          )}
                          {includesAssessment && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-indigo-50 border border-indigo-200/80 text-[11px] font-medium text-indigo-700">
                              <ClipboardCheck size={11} />
                              <span>Includes Online Assessment</span>
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Action Buttons */}
                    <div className="mt-5 grid grid-cols-1 min-[420px]:grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          navigate(`/job-details/${encodeURIComponent(String(targetJobId))}`, {
                            state: { job },
                          });
                        }}
                        className="w-full py-2.5 px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 hover:border-slate-400 text-xs sm:text-sm font-semibold text-slate-800 transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <span>View Full Details</span>
                        <ArrowUpRight size={15} className="shrink-0" />
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          navigate(resolveApplyPath(targetJobId));
                        }}
                        disabled={!job.is_active}
                        className="w-full py-2.5 px-4 rounded-xl bg-slate-950 hover:bg-[#D60041] text-white text-xs sm:text-sm font-semibold transition-colors disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
                      >
                        <span>{job.is_active ? 'Apply Now' : 'Applications Closed'}</span>
                        {job.is_active && <ArrowRight size={15} className="shrink-0" />}
                      </button>
                    </div>
                  </div>
                </article>
              );
            })
          ) : (
            <div className="col-span-full py-16 sm:py-20 text-center bg-white rounded-2xl border border-dashed border-slate-300 px-6">
              <div className="w-14 h-14 bg-slate-100 text-slate-400 rounded-2xl flex items-center justify-center mx-auto mb-4">
                <Search size={24} />
              </div>
              <h3 className="text-slate-950 font-bold text-lg mb-1.5">No matching positions found</h3>
              <p className="text-slate-500 text-sm mb-6 max-w-md mx-auto leading-relaxed">
                Try clearing a filter or searching with a broader job title, skill, or department name.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="px-5 py-2.5 rounded-xl bg-slate-950 hover:bg-slate-800 text-white text-sm font-semibold transition-colors cursor-pointer"
                >
                  Clear All Filters
                </button>
                <button
                  type="button"
                  onClick={() => navigate(resolveApplyPath())}
                  className="px-5 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-[#D60041] border border-rose-200 text-sm font-semibold transition-colors cursor-pointer"
                >
                  Upload Resume for Suggestions
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Pagination Bar */}
        {filteredJobs.length > JOBS_PER_PAGE && (
          <nav
            aria-label="Job listings pagination"
            className="mb-12 sm:mb-14 flex flex-col sm:flex-row items-center justify-between gap-3.5 sm:gap-4 bg-white px-4 sm:px-6 py-4 rounded-2xl shadow-xs border border-slate-200/90"
          >
            <p className="text-xs sm:text-sm text-slate-600 font-medium text-center sm:text-left">
              Showing{' '}
              <strong className="font-semibold text-slate-950">
                {(currentPage - 1) * JOBS_PER_PAGE + 1}
              </strong>{' '}
              to{' '}
              <strong className="font-semibold text-slate-950">
                {Math.min(currentPage * JOBS_PER_PAGE, filteredJobs.length)}
              </strong>{' '}
              of <strong className="font-semibold text-slate-950">{filteredJobs.length}</strong>{' '}
              positions
            </p>

            <div className="flex items-center justify-between sm:justify-end gap-2.5 sm:gap-3 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => {
                  setCurrentPage((prev) => Math.max(prev - 1, 1));
                  scrollToOpenings();
                }}
                disabled={currentPage === 1}
                className="inline-flex items-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl bg-white border border-slate-200 text-xs sm:text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                <ArrowRight size={15} className="rotate-180" />
                <span>Previous</span>
              </button>

              <span className="px-2.5 sm:px-3 py-1.5 rounded-lg bg-slate-100 text-xs font-semibold text-slate-800 tabular-nums whitespace-nowrap">
                Page {currentPage} of {totalPages}
              </span>

              <button
                type="button"
                onClick={() => {
                  setCurrentPage((prev) => Math.min(prev + 1, totalPages));
                  scrollToOpenings();
                }}
                disabled={currentPage === totalPages}
                className="inline-flex items-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl bg-slate-950 hover:bg-[#D60041] text-white text-xs sm:text-sm font-semibold disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                <span>Next</span>
                <ArrowRight size={15} />
              </button>
            </div>
          </nav>
        )}

        {/* How Our Hiring Process Works */}
        <section className="mb-10 sm:mb-12 bg-white rounded-2xl border border-slate-200/90 p-5 sm:p-8 shadow-xs">
          <div className="max-w-2xl mb-6">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#D60041] mb-1.5">
              <Users size={14} />
              <span>Transparent Application Journey</span>
            </span>
            <h2 className="text-xl sm:text-2xl font-bold text-slate-950 tracking-tight">
              How Our Hiring Process Works
            </h2>
            <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
              We keep every applicant informed from resume submission through interview scheduling and final decision.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-5">
            {[
              {
                step: 'Step 1',
                title: 'Submit Your Application',
                description:
                  'Choose an open role or upload your resume to see which positions match your skills. You can apply as a guest or create a candidate account.',
                icon: FileText,
                accent: 'bg-rose-50 text-[#D60041] border-rose-200/70',
              },
              {
                step: 'Step 2',
                title: 'Screening and Skills Review',
                description:
                  'Our HR team reviews your background against the job qualifications. For roles with an online assessment, clear instructions are sent to your email.',
                icon: ClipboardCheck,
                accent: 'bg-sky-50 text-sky-700 border-sky-200/70',
              },
              {
                step: 'Step 3',
                title: 'Interview and Job Offer',
                description:
                  'Shortlisted applicants receive interview schedules directly through the portal and email, followed by prompt feedback and hiring updates.',
                icon: CheckCircle2,
                accent: 'bg-emerald-50 text-emerald-700 border-emerald-200/70',
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.step}
                  className="p-5 rounded-2xl bg-slate-50/80 border border-slate-200/75 flex flex-col"
                >
                  <div className="flex items-center justify-between gap-2 mb-3.5">
                    <div
                      className={`w-10 h-10 rounded-xl border flex items-center justify-center ${item.accent}`}
                    >
                      <Icon size={18} />
                    </div>
                    <span className="text-xs font-semibold text-slate-500 bg-white border border-slate-200/80 px-2.5 py-0.5 rounded-full">
                      {item.step}
                    </span>
                  </div>
                  <h3 className="text-base font-bold text-slate-950 mb-1.5">{item.title}</h3>
                  <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                    {item.description}
                  </p>
                </div>
              );
            })}
          </div>
        </section>

        {/* Bottom Smart Job Match Banner */}
        <section className="rounded-2xl bg-gradient-to-r from-slate-950 via-[#191d2b] to-[#2e0a19] text-white p-5 sm:p-8 lg:p-10 shadow-xl flex flex-col lg:flex-row lg:items-center justify-between gap-5 sm:gap-6">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-300 mb-2">
              <Sparkles size={14} />
              <span>Smart Role Discovery</span>
            </div>
            <h2 className="text-lg sm:text-2xl font-bold text-white tracking-tight">
              Not sure which opening is the best fit for your experience?
            </h2>
            <p className="text-xs sm:text-sm text-slate-300 mt-2 leading-relaxed">
              Upload your resume once and we will highlight the Mariwasa positions that best match
              your skills, background, and career goals.
            </p>
          </div>

          <button
            type="button"
            onClick={() => navigate(resolveApplyPath())}
            className="w-full lg:w-auto inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-[#D60041] hover:bg-[#b50037] text-white text-sm font-semibold shadow-lg transition-all cursor-pointer shrink-0 active:scale-[0.99]"
          >
            <span>Get Job Suggestions</span>
            <ArrowRight size={16} />
          </button>
        </section>
      </main>

      <Footer />
    </div>
  );
};

export default CareersPage;
