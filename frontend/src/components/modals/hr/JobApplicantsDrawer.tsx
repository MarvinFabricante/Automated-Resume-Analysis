'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from '@/utils/navigation';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  Calendar,
  ExternalLink,
  Eye,
  FileText,
  Loader2,
  Mail,
  MapPin,
  Phone,
  RefreshCw,
  Search,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { Job } from '../../../types';
import {
  useGetApplicationsByJobQuery,
  useUpdateApplicationStatusMutation,
} from '../../../redux/api/apiSlice';
import { useDrawerScrollLock, useDrawerTransition } from '../../../hooks/useDrawerScrollLock';
import { openProtectedFileInNewTab } from '../../../utils/authenticatedFile';
import ViewCandidateDetailsModal from './ViewCandidateDetailsModal';

interface JobApplicantsDrawerProps {
  isOpen: boolean;
  job: Job | null;
  onClose: () => void;
  readOnly?: boolean;
}

type StageBucket =
  | 'ALL'
  | 'SUBMITTED'
  | 'REVIEW'
  | 'SHORTLISTED'
  | 'INTERVIEW'
  | 'OFFER_HIRED'
  | 'CLOSED';

const getStageBucket = (rawStatus?: string): StageBucket => {
  const s = String(rawStatus || 'SUBMITTED').trim().toUpperCase();
  if (!s || s === 'SUBMITTED' || s === 'PENDING') return 'SUBMITTED';
  if (s === 'UNDER REVIEW' || s === 'UNDER_REVIEW' || s === 'REVIEWED' || s === 'ASSESSMENT' || s.includes('ASSESSMENT')) {
    return 'REVIEW';
  }
  if (s === 'SHORTLISTED') return 'SHORTLISTED';
  if (s.includes('INTERVIEW')) return 'INTERVIEW';
  if (s.includes('OFFER') || s === 'HIRED' || s === 'ACCEPTED') return 'OFFER_HIRED';
  return 'CLOSED';
};

const getStatusBadgeClasses = (rawStatus?: string): string => {
  const s = String(rawStatus || 'Submitted').trim().toUpperCase();
  if (s === 'HIRED' || s === 'OFFER ACCEPTED' || s === 'ACCEPTED') {
    return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  }
  if (s === 'SHORTLISTED' || s.includes('PASSED')) {
    return 'bg-indigo-50 text-indigo-700 border-indigo-200';
  }
  if (s.includes('INTERVIEW')) {
    return 'bg-violet-50 text-violet-700 border-violet-200';
  }
  if (s.includes('OFFER')) {
    return 'bg-teal-50 text-teal-700 border-teal-200';
  }
  if (s === 'UNDER REVIEW' || s === 'UNDER_REVIEW' || s.includes('ASSESSMENT')) {
    return 'bg-amber-50 text-amber-800 border-amber-200';
  }
  if (s === 'WITHDRAWN' || s === 'NOT SELECTED' || s === 'REJECTED' || s === 'DECLINED') {
    return 'bg-slate-100 text-slate-600 border-slate-200';
  }
  return 'bg-sky-50 text-sky-700 border-sky-200';
};

const getInitials = (name?: string): string => {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'AP';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
};

const formatAppliedDate = (raw?: string | null): string => {
  if (!raw) return '—';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
};

const extractSkillNames = (app: any): string[] => {
  const raw = Array.isArray(app?.matched_skills) && app.matched_skills.length > 0
    ? app.matched_skills
    : Array.isArray(app?.skills)
      ? app.skills
      : typeof app?.skills === 'string'
        ? app.skills.split(',')
        : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    const label = typeof item === 'string' ? item.trim() : String(item?.name || '').trim();
    if (!label) continue;
    const key = label.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(label);
    }
  }
  return out;
};

const STAGE_TABS: Array<{ key: StageBucket; label: string }> = [
  { key: 'ALL', label: 'All' },
  { key: 'SUBMITTED', label: 'Submitted' },
  { key: 'REVIEW', label: 'Under Review' },
  { key: 'SHORTLISTED', label: 'Shortlisted' },
  { key: 'INTERVIEW', label: 'Interview' },
  { key: 'OFFER_HIRED', label: 'Offer / Hired' },
  { key: 'CLOSED', label: 'Other' },
];

const JobApplicantsDrawer: React.FC<JobApplicantsDrawerProps> = ({
  isOpen,
  job,
  onClose,
  readOnly = false,
}) => {
  const navigate = useNavigate();
  const { shouldRender, isVisible } = useDrawerTransition(isOpen, 280);

  const [cachedJob, setCachedJob] = useState<Job | null>(job);
  const [searchQuery, setSearchQuery] = useState('');
  const [stageFilter, setStageFilter] = useState<StageBucket>('ALL');
  const [selectedCandidate, setSelectedCandidate] = useState<any | null>(null);
  const [openingResumeId, setOpeningResumeId] = useState<string | number | null>(null);

  useDrawerScrollLock({
    isOpen,
    isRendered: shouldRender,
    onEscape: onClose,
    disableEscape: Boolean(selectedCandidate),
  });

  useEffect(() => {
    if (job) setCachedJob(job);
  }, [job]);

  useEffect(() => {
    if (isOpen) {
      setSearchQuery('');
      setStageFilter('ALL');
    }
  }, [isOpen, job?.id]);

  const activeJob = job || cachedJob;
  const numericJobId = activeJob?.id;

  const {
    data: rawApplications = [],
    isLoading,
    isFetching,
    error,
    refetch,
  } = useGetApplicationsByJobQuery(numericJobId as number | string, {
    skip: !isOpen || !numericJobId,
    refetchOnMountOrArgChange: true,
  });

  const [updateApplicationStatus] = useUpdateApplicationStatusMutation();

  const applications = useMemo(() => {
    const list = Array.isArray(rawApplications) ? [...rawApplications] : [];
    return list.sort((a: any, b: any) => {
      const ta = new Date(a?.created_at || a?.date || 0).getTime();
      const tb = new Date(b?.created_at || b?.date || 0).getTime();
      return tb - ta;
    });
  }, [rawApplications]);

  const stageCounts = useMemo(() => {
    const counts: Record<StageBucket, number> = {
      ALL: applications.length,
      SUBMITTED: 0,
      REVIEW: 0,
      SHORTLISTED: 0,
      INTERVIEW: 0,
      OFFER_HIRED: 0,
      CLOSED: 0,
    };
    for (const app of applications) {
      const b = getStageBucket(app?.status);
      counts[b] += 1;
    }
    return counts;
  }, [applications]);

  const filteredApplications = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return applications.filter((app: any) => {
      if (stageFilter !== 'ALL' && getStageBucket(app?.status) !== stageFilter) {
        return false;
      }
      if (!q) return true;
      const name = String(app?.name || app?.candidate_name || '').toLowerCase();
      const email = String(app?.email || app?.candidate_email || '').toLowerCase();
      const phone = String(app?.phone || '').toLowerCase();
      const status = String(app?.status || '').toLowerCase();
      const skills = extractSkillNames(app).join(' ').toLowerCase();
      return (
        name.includes(q) ||
        email.includes(q) ||
        phone.includes(q) ||
        status.includes(q) ||
        skills.includes(q)
      );
    });
  }, [applications, searchQuery, stageFilter]);

  const handleOpenResume = async (app: any) => {
    const url = app?.resumeUrl || app?.resume_url;
    if (!url) return;
    setOpeningResumeId(app.id);
    try {
      const safeName = String(app?.name || app?.candidate_name || 'Applicant').replace(/\s+/g, '_');
      await openProtectedFileInNewTab(url, `${safeName}_Resume.pdf`);
    } catch (err) {
      console.error('Failed to open applicant resume:', err);
    } finally {
      setOpeningResumeId(null);
    }
  };

  const handleStatusUpdate = async (id: string | number, status: string) => {
    await updateApplicationStatus({ id, status }).unwrap();
    refetch();
  };

  if (!shouldRender || !activeJob || typeof document === 'undefined') return null;

  const jobTitle = activeJob.job_title || activeJob.title || 'Untitled Position';
  const jobCode = activeJob.job_id || String(activeJob.id);
  const maxApps = activeJob.max_applications ? Number(activeJob.max_applications) : null;

  return (
    <>
      {createPortal(
        <div
          className={`fixed inset-0 z-[1050] flex justify-end transition-opacity duration-280 ${
            isVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
          role="presentation"
        >
          {/* Backdrop */}
          <div
            className="absolute inset-0 bg-slate-950/45 backdrop-blur-[2px]"
            onClick={onClose}
            aria-hidden="true"
          />

          {/* Slide-over Side Panel */}
          <aside
            role="dialog"
            aria-modal="true"
            aria-labelledby="job-applicants-drawer-title"
            className={`relative z-10 w-full max-w-2xl h-full bg-white shadow-2xl border-l border-slate-200 flex flex-col transform transition-transform duration-280 ease-out ${
              isVisible ? 'translate-x-0' : 'translate-x-full'
            }`}
          >
            {/* Header */}
            <div className="px-5 sm:px-6 py-4 sm:py-5 border-b border-slate-200 bg-slate-50/80 shrink-0">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-mono font-semibold bg-white text-slate-600 border border-slate-200">
                      {jobCode}
                    </span>
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-50 text-[#D10043] border border-rose-200/80 tabular-nums">
                      <Users className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {isLoading ? Number(activeJob.applicant_count ?? 0) : applications.length}{' '}
                        {(isLoading ? Number(activeJob.applicant_count ?? 0) : applications.length) === 1
                          ? 'Applicant'
                          : 'Applicants'}
                        {maxApps ? ` / ${maxApps} cap` : ''}
                      </span>
                    </span>
                  </div>
                  <h2
                    id="job-applicants-drawer-title"
                    className="text-lg sm:text-xl font-bold text-slate-950 leading-snug break-words"
                  >
                    {jobTitle}
                  </h2>
                  <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-xs text-slate-600">
                    {activeJob.department && (
                      <span className="inline-flex items-center gap-1 font-medium text-slate-700">
                        <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span>{activeJob.department}</span>
                      </span>
                    )}
                    {activeJob.location && (
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span>{activeJob.location}</span>
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => refetch()}
                    disabled={isFetching}
                    title="Refresh applicants list"
                    aria-label="Refresh applicants list"
                    className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-white border border-transparent hover:border-slate-200 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-4 h-4 ${isFetching ? 'animate-spin text-[#D10043]' : ''}`} />
                  </button>
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label="Close applicants drawer"
                    className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-white border border-transparent hover:border-slate-200 transition-colors cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Search + Stage Filter Strip */}
              <div className="mt-4 space-y-2.5">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search applicants by name, email, status, or skill..."
                    className="w-full pl-9 pr-8 py-2 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#D10043] focus:ring-2 focus:ring-rose-100"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Clear search"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 rounded text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                  {STAGE_TABS.filter((tab) => tab.key === 'ALL' || stageCounts[tab.key] > 0).map(
                    (tab) => {
                      const active = stageFilter === tab.key;
                      return (
                        <button
                          key={tab.key}
                          type="button"
                          onClick={() => setStageFilter(tab.key)}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap border transition-colors cursor-pointer ${
                            active
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300 hover:text-slate-900'
                          }`}
                        >
                          <span>{tab.label}</span>
                          <span
                            className={`px-1.5 py-0.2 rounded-md text-[10px] tabular-nums ${
                              active ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {stageCounts[tab.key]}
                          </span>
                        </button>
                      );
                    }
                  )}
                </div>
              </div>
            </div>

            {/* Body: Applicants List */}
            <div className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6 space-y-3 bg-slate-50/40">
              {isLoading ? (
                <div className="space-y-3">
                  {[1, 2, 3].map((idx) => (
                    <div
                      key={idx}
                      className="rounded-xl border border-slate-200 bg-white p-4 animate-pulse space-y-3"
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-full bg-slate-200 shrink-0" />
                        <div className="flex-1 space-y-1.5">
                          <div className="h-4 w-44 bg-slate-200 rounded" />
                          <div className="h-3 w-56 bg-slate-100 rounded" />
                        </div>
                      </div>
                      <div className="h-3 w-3/4 bg-slate-100 rounded" />
                    </div>
                  ))}
                </div>
              ) : error ? (
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-center space-y-3">
                  <AlertTriangle className="w-7 h-7 text-rose-600 mx-auto" />
                  <div>
                    <p className="text-sm font-semibold text-rose-900">
                      Could not load applicants for this position
                    </p>
                    <p className="text-xs text-rose-700 mt-1">
                      Please try refreshing to load the latest submissions.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => refetch()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Retry</span>
                  </button>
                </div>
              ) : applications.length === 0 ? (
                <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center space-y-2.5">
                  <div className="w-12 h-12 rounded-2xl bg-slate-100 border border-slate-200 flex items-center justify-center mx-auto">
                    <Users className="w-5 h-5 text-slate-400" />
                  </div>
                  <h3 className="text-sm sm:text-base font-semibold text-slate-900">
                    No applicants yet
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-500 max-w-sm mx-auto leading-relaxed">
                    No candidates have submitted an application for{' '}
                    <span className="font-semibold text-slate-700">{jobTitle}</span> yet.
                  </p>
                </div>
              ) : filteredApplications.length === 0 ? (
                <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center space-y-2">
                  <p className="text-sm font-semibold text-slate-900">No matching applicants</p>
                  <p className="text-xs text-slate-500">
                    Try clearing your search or switching back to &quot;All&quot;.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setStageFilter('ALL');
                    }}
                    className="mt-2 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold cursor-pointer"
                  >
                    Reset filters
                  </button>
                </div>
              ) : (
                filteredApplications.map((app: any) => {
                  const fullName = app?.name || app?.candidate_name || 'Unnamed Applicant';
                  const email = app?.email || app?.candidate_email || '';
                  const phone = app?.phone || '';
                  const location = app?.location || '';
                  const statusLabel = app?.status || 'Submitted';
                  const rawScore = Number(app?.matchScore ?? app?.overall_score ?? app?.match_score ?? 0);
                  const hasScore = Number.isFinite(rawScore) && rawScore > 0;
                  const resumeUrl = app?.resumeUrl || app?.resume_url || '';
                  const skills = extractSkillNames(app);
                  const visibleSkills = skills.slice(0, 5);
                  const extraSkills = Math.max(0, skills.length - visibleSkills.length);
                  const isImported = String(app?.source || '').toLowerCase() === 'imported';

                  return (
                    <article
                      key={app.id}
                      className="rounded-xl border border-slate-200/90 bg-white p-4 hover:border-slate-300 hover:shadow-sm transition-all space-y-3"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                        <div className="flex items-start gap-3 min-w-0 flex-1">
                          <div className="w-10 h-10 rounded-full bg-rose-50 border border-rose-200/80 text-[#D10043] font-bold text-xs flex items-center justify-center shrink-0">
                            {getInitials(fullName)}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setSelectedCandidate(app)}
                                className="text-sm sm:text-[15px] font-bold text-slate-950 hover:text-[#D10043] transition-colors text-left truncate cursor-pointer"
                              >
                                {fullName}
                              </button>
                              {isImported && (
                                <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200 text-[10px] font-semibold">
                                  Imported
                                </span>
                              )}
                              {app?.below_minimum_proceeded && (
                                <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-semibold">
                                  Below min · Proceeded
                                </span>
                              )}
                            </div>

                            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                              {email && (
                                <span className="inline-flex items-center gap-1 min-w-0">
                                  <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                  <span className="truncate">{email}</span>
                                </span>
                              )}
                              {phone && (
                                <span className="inline-flex items-center gap-1">
                                  <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                  <span>{phone}</span>
                                </span>
                              )}
                              {location && (
                                <span className="inline-flex items-center gap-1">
                                  <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                  <span className="truncate max-w-[180px]">{location}</span>
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex sm:flex-col items-center sm:items-end justify-between gap-1.5 shrink-0">
                          <span
                            className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold border whitespace-nowrap ${getStatusBadgeClasses(
                              statusLabel
                            )}`}
                          >
                            {statusLabel}
                          </span>
                          {hasScore && (
                            <span className="inline-flex items-center gap-1 text-xs font-bold text-slate-800 tabular-nums">
                              <Sparkles className="w-3 h-3 text-[#D10043]" />
                              <span>{Math.round(rawScore)}% match</span>
                            </span>
                          )}
                        </div>
                      </div>

                      {visibleSkills.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {visibleSkills.map((sk) => (
                            <span
                              key={sk}
                              className="px-2 py-0.5 rounded-md bg-slate-100/90 text-slate-700 text-[11px] font-medium"
                            >
                              {sk}
                            </span>
                          ))}
                          {extraSkills > 0 && (
                            <span className="text-[11px] font-medium text-slate-500">
                              +{extraSkills} more
                            </span>
                          )}
                        </div>
                      )}

                      <div className="pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-500">
                          <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span>Applied {formatAppliedDate(app?.created_at || app?.date)}</span>
                        </span>

                        <div className="flex items-center gap-2">
                          {resumeUrl && (
                            <button
                              type="button"
                              disabled={openingResumeId === app.id}
                              onClick={() => handleOpenResume(app)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition-colors cursor-pointer disabled:opacity-50"
                            >
                              {openingResumeId === app.id ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <FileText className="w-3.5 h-3.5 text-[#D10043]" />
                              )}
                              <span>Resume</span>
                              <ExternalLink className="w-3 h-3 text-slate-400" />
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => setSelectedCandidate(app)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-[#D10043] text-white text-xs font-semibold transition-colors cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>View Profile</span>
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })
              )}
            </div>

            {/* Footer */}
            <div className="px-5 sm:px-6 py-3.5 border-t border-slate-200 bg-white flex flex-wrap items-center justify-between gap-2.5 shrink-0">
              <span className="text-xs text-slate-500 tabular-nums">
                Showing <strong className="text-slate-800">{filteredApplications.length}</strong> of{' '}
                <strong className="text-slate-800">{applications.length}</strong>{' '}
                {applications.length === 1 ? 'applicant' : 'applicants'}
              </span>

              <div className="flex items-center gap-2">
                {!readOnly && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      navigate('/hr/applicants');
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 hover:text-slate-950 transition-colors cursor-pointer"
                  >
                    <span>Applicants Directory</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </aside>
        </div>,
        document.body
      )}

      {/* Full Applicant Profile Side Drawer when an applicant is selected */}
      <ViewCandidateDetailsModal
        isOpen={Boolean(selectedCandidate)}
        onClose={() => setSelectedCandidate(null)}
        candidate={selectedCandidate}
        onUpdateStatus={readOnly ? undefined : handleStatusUpdate}
      />
    </>
  );
};

export default JobApplicantsDrawer;
