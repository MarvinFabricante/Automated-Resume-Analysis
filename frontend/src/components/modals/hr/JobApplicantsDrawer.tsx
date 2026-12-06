'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from '@/utils/navigation';
import toast from 'react-hot-toast';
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
import { getAssetUrl } from '../../../services/api';
import { useDrawerScrollLock, useDrawerTransition } from '../../../hooks/useDrawerScrollLock';
import { openProtectedFileInNewTab } from '../../../utils/authenticatedFile';
import { getStatusBadgeMeta } from '../../../utils/applicationTracker';
import ViewCandidateDetailsModal from './ViewCandidateDetailsModal';

interface JobApplicantsDrawerProps {
  isOpen: boolean;
  job: Job | null;
  onClose: () => void;
  readOnly?: boolean;
}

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

const extractFilenameFromUrl = (url: string, fallbackName: string): string => {
  try {
    const cleanPath = url.split('?')[0].split('#')[0];
    const lastSeg = decodeURIComponent(cleanPath.split('/').pop() || '');
    const extMatch = lastSeg.match(/\.(pdf|docx?|txt)$/i);
    if (extMatch) {
      return `${fallbackName}_Resume.${extMatch[1].toLowerCase()}`;
    }
  } catch {
    // fallback below
  }
  return `${fallbackName}_Resume.pdf`;
};

const extractCandidateSkills = (app: any): { concise: string[]; matchedCount: number; totalMatched: number } => {
  const matchedRaw = Array.isArray(app?.matched_skills) ? app.matched_skills : [];
  const missingRaw = Array.isArray(app?.missing_skills) ? app.missing_skills : [];
  const allRaw = Array.isArray(app?.skills)
    ? app.skills
    : typeof app?.skills === 'string'
      ? app.skills.split(',')
      : [];

  const matchedSet = new Set(
    matchedRaw
      .map((item: any) => (typeof item === 'string' ? item : String(item?.name || '')).trim().toLowerCase())
      .filter(Boolean)
  );

  // Prefer applicant's own concise skills over long repeated job-requirement sentences
  const seen = new Set<string>();
  const personalSkills: string[] = [];
  const fallbackSkills: string[] = [];

  for (const item of allRaw) {
    const label = (typeof item === 'string' ? item : String(item?.name || '')).trim();
    if (!label) continue;
    const key = label.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    if (!matchedSet.has(key) && label.length <= 28) {
      personalSkills.push(label);
    } else if (label.length <= 28) {
      fallbackSkills.push(label);
    }
  }

  const concise = personalSkills.length > 0 ? personalSkills : fallbackSkills;
  return {
    concise,
    matchedCount: matchedSet.size,
    totalMatched: matchedSet.size + missingRaw.length,
  };
};

const ApplicantAvatar: React.FC<{ name: string; imageUrl?: string | null }> = ({
  name,
  imageUrl,
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const resolvedSrc = imageUrl ? getAssetUrl(imageUrl) : '';

  if (resolvedSrc && !imgFailed) {
    return (
      <img
        src={resolvedSrc}
        alt={name}
        onError={() => setImgFailed(true)}
        className="w-10 h-10 rounded-full object-cover border border-slate-200 bg-slate-100 shrink-0"
      />
    );
  }
  return (
    <div className="w-10 h-10 rounded-full bg-rose-50 border border-rose-200/80 text-[#D10043] font-bold text-xs flex items-center justify-center shrink-0">
      {getInitials(name)}
    </div>
  );
};

const JobApplicantsDrawer: React.FC<JobApplicantsDrawerProps> = ({
  isOpen,
  job,
  onClose,
  readOnly = false,
}) => {
  const navigate = useNavigate();

  const [cachedJob, setCachedJob] = useState<Job | null>(job);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [selectedCandidate, setSelectedCandidate] = useState<any | null>(null);
  const [openingResumeId, setOpeningResumeId] = useState<string | number | null>(null);

  // Never stack two drawers simultaneously: hide list drawer cleanly while viewing a full profile
  const listDrawerVisible = isOpen && !selectedCandidate;
  const { shouldRender, isVisible } = useDrawerTransition(listDrawerVisible, 260);

  useDrawerScrollLock({
    isOpen: listDrawerVisible,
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
      setStatusFilter('ALL');
    } else {
      setSelectedCandidate(null);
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

  // Build dynamic status tabs from real canonical statuses — never show a vague "Other" bucket
  const statusTabs = useMemo(() => {
    const countMap = new Map<string, number>();
    for (const app of applications) {
      const label = getStatusBadgeMeta(app?.status).label;
      countMap.set(label, (countMap.get(label) || 0) + 1);
    }
    return Array.from(countMap.entries()).map(([label, count]) => ({ label, count }));
  }, [applications]);

  // Only show status filter pills if there are 2+ distinct statuses (avoids redundant [All 3] [SameStatus 3])
  const showStatusTabs = statusTabs.length >= 2;

  useEffect(() => {
    if (statusFilter !== 'ALL' && !statusTabs.some((t) => t.label === statusFilter)) {
      setStatusFilter('ALL');
    }
  }, [statusFilter, statusTabs]);

  const filteredApplications = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return applications.filter((app: any) => {
      const statusLabel = getStatusBadgeMeta(app?.status).label;
      if (statusFilter !== 'ALL' && statusLabel !== statusFilter) {
        return false;
      }
      if (!q) return true;
      const name = String(app?.name || app?.candidate_name || '').toLowerCase();
      const email = String(app?.email || app?.candidate_email || '').toLowerCase();
      const phone = String(app?.phone || '').toLowerCase();
      const location = String(app?.location || '').toLowerCase();
      const allSkills = (
        Array.isArray(app?.skills)
          ? app.skills.map((s: any) => (typeof s === 'string' ? s : s?.name || '')).join(' ')
          : String(app?.skills || '')
      ).toLowerCase();
      return (
        name.includes(q) ||
        email.includes(q) ||
        phone.includes(q) ||
        location.includes(q) ||
        statusLabel.toLowerCase().includes(q) ||
        allSkills.includes(q)
      );
    });
  }, [applications, searchQuery, statusFilter]);

  const handleOpenResume = async (app: any) => {
    const url = app?.resumeUrl || app?.resume_url;
    if (!url) return;
    setOpeningResumeId(app.id);
    try {
      const safeName = String(app?.name || app?.candidate_name || 'Applicant').replace(/\s+/g, '_');
      const downloadName = extractFilenameFromUrl(url, safeName);
      await openProtectedFileInNewTab(url, downloadName);
    } catch (err) {
      console.error('Failed to open applicant resume:', err);
      toast.error('Could not open the applicant resume file. Please try again.');
    } finally {
      setOpeningResumeId(null);
    }
  };

  const handleStatusUpdate = async (id: string | number, status: string) => {
    await updateApplicationStatus({ id, status }).unwrap();
    refetch();
  };

  const handleScheduleFromProfile = (candidate: any) => {
    const appId = candidate?.application_id || candidate?.id;
    setSelectedCandidate(null);
    onClose();
    navigate(appId ? `/hr/scheduling?applicationId=${encodeURIComponent(String(appId))}` : '/hr/scheduling');
  };

  if (!activeJob || typeof document === 'undefined') return null;

  const jobTitle = activeJob.job_title || activeJob.title || 'Untitled Position';
  const jobCode = activeJob.job_id || String(activeJob.id);
  const maxApps = activeJob.max_applications ? Number(activeJob.max_applications) : null;
  const totalCount = isLoading ? Number(activeJob.applicant_count ?? 0) : applications.length;

  return (
    <>
      {shouldRender &&
        createPortal(
          <div
            className={`fixed inset-0 z-[55] flex justify-end transition-opacity duration-260 ${
              isVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
            }`}
            role="presentation"
          >
            {/* Backdrop */}
            <div
              className="absolute inset-0 bg-slate-950/40 backdrop-blur-[2px]"
              onClick={onClose}
              aria-hidden="true"
            />

            {/* Slide-over Side Panel */}
            <aside
              role="dialog"
              aria-modal="true"
              aria-labelledby="job-applicants-drawer-title"
              className={`relative z-10 w-full max-w-xl h-full bg-white shadow-2xl border-l border-slate-200 flex flex-col transform transition-transform duration-260 ease-out ${
                isVisible ? 'translate-x-0' : 'translate-x-full'
              }`}
            >
              {/* Header */}
              <div className="px-5 sm:px-6 py-4 sm:py-5 border-b border-slate-200 bg-white shrink-0">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-mono font-semibold bg-slate-100 text-slate-600 border border-slate-200/80">
                        {jobCode}
                      </span>
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-50 text-[#D10043] border border-rose-200/80 tabular-nums">
                        <Users className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {totalCount} {totalCount === 1 ? 'Applicant' : 'Applicants'}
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

                    <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-xs text-slate-500">
                      {activeJob.department && (
                        <span className="inline-flex items-center gap-1.5 font-medium text-slate-600">
                          <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span>{activeJob.department}</span>
                        </span>
                      )}
                      {activeJob.location && (
                        <span className="inline-flex items-center gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span>{activeJob.location}</span>
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => refetch()}
                      disabled={isFetching}
                      title="Refresh applicants list"
                      aria-label="Refresh applicants list"
                      className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw className={`w-4 h-4 ${isFetching ? 'animate-spin text-[#D10043]' : ''}`} />
                    </button>
                    <button
                      type="button"
                      onClick={onClose}
                      aria-label="Close applicants drawer"
                      className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Search & Conditional Stage Filter Bar */}
                {applications.length > 0 && (
                  <div className="mt-4 space-y-2.5">
                    <div className="relative">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Search by applicant name, email, location, or skill..."
                        className="w-full pl-9 pr-8 py-2 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#D10043] focus:ring-2 focus:ring-rose-100 transition-colors"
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

                    {showStatusTabs && (
                      <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                        <button
                          type="button"
                          onClick={() => setStatusFilter('ALL')}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap border transition-colors cursor-pointer ${
                            statusFilter === 'ALL'
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300 hover:text-slate-900'
                          }`}
                        >
                          <span>All</span>
                          <span
                            className={`px-1.5 rounded text-[10px] tabular-nums ${
                              statusFilter === 'ALL' ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {applications.length}
                          </span>
                        </button>

                        {statusTabs.map((tab) => {
                          const active = statusFilter === tab.label;
                          return (
                            <button
                              key={tab.label}
                              type="button"
                              onClick={() => setStatusFilter(tab.label)}
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap border transition-colors cursor-pointer ${
                                active
                                  ? 'bg-slate-900 text-white border-slate-900'
                                  : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300 hover:text-slate-900'
                              }`}
                            >
                              <span>{tab.label}</span>
                              <span
                                className={`px-1.5 rounded text-[10px] tabular-nums ${
                                  active ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                                }`}
                              >
                                {tab.count}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Body: Applicants List */}
              <div className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-3 bg-slate-50/70">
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
                        <div className="h-3 w-2/3 bg-slate-100 rounded" />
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
                        Please try refreshing to fetch the latest submissions.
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
                        setStatusFilter('ALL');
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
                    const statusMeta = getStatusBadgeMeta(app?.status);
                    const rawScore = Number(app?.matchScore ?? app?.overall_score ?? app?.match_score ?? 0);
                    const hasScore = Number.isFinite(rawScore) && rawScore > 0;
                    const resumeUrl = app?.resumeUrl || app?.resume_url || '';
                    const { concise: candidateSkills, matchedCount } = extractCandidateSkills(app);
                    const visibleSkills = candidateSkills.slice(0, 4);
                    const extraSkills = Math.max(0, candidateSkills.length - visibleSkills.length);
                    const isImported = String(app?.source || '').toLowerCase() === 'imported';

                    return (
                      <article
                        key={app.id}
                        className="rounded-xl border border-slate-200/90 bg-white p-4 hover:border-slate-300 hover:shadow-[0_6px_18px_-10px_rgba(15,23,42,0.16)] transition-all space-y-3"
                      >
                        {/* Top row: Avatar + Identity (left) | Status + Match (right) */}
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-start gap-3 min-w-0 flex-1">
                            <ApplicantAvatar name={fullName} imageUrl={app?.profile_image_url} />
                            <div className="min-w-0 flex-1">
                              <button
                                type="button"
                                onClick={() => setSelectedCandidate(app)}
                                className="block text-left text-sm sm:text-[15px] font-bold text-slate-950 hover:text-[#D10043] transition-colors truncate max-w-full cursor-pointer"
                              >
                                {fullName}
                              </button>

                              <div className="mt-1 space-y-0.5 text-xs text-slate-600">
                                {email && (
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                    <span className="truncate">{email}</span>
                                  </div>
                                )}
                                {(phone || location) && (
                                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-slate-500">
                                    {phone && (
                                      <span className="inline-flex items-center gap-1">
                                        <Phone className="w-3 h-3 text-slate-400 shrink-0" />
                                        <span>{phone}</span>
                                      </span>
                                    )}
                                    {location && (
                                      <span className="inline-flex items-center gap-1 min-w-0">
                                        <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                                        <span className="truncate max-w-[180px]">{location}</span>
                                      </span>
                                    )}
                                  </div>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="flex flex-col items-end gap-1.5 shrink-0">
                            <span
                              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border whitespace-nowrap ${statusMeta.badgeClass}`}
                            >
                              <span className={`w-1.5 h-1.5 rounded-full ${statusMeta.dotClass}`} />
                              <span>{statusMeta.label}</span>
                            </span>
                            {hasScore && (
                              <span className="inline-flex items-center gap-1 text-xs font-bold text-slate-800 tabular-nums">
                                <Sparkles className="w-3 h-3 text-[#D10043]" />
                                <span>{Math.round(rawScore)}% Match</span>
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Compact Skill Chips (distinct candidate skills only, never repeated job text walls) */}
                        {(visibleSkills.length > 0 || matchedCount > 0) && (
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
                            {visibleSkills.length === 0 && matchedCount > 0 && (
                              <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200/70 text-[11px] font-medium">
                                {matchedCount} matched requirement{matchedCount === 1 ? '' : 's'}
                              </span>
                            )}
                          </div>
                        )}

                        {/* Footer row: Applied Date + Flags (left) | Resume + View Profile (right) */}
                        <div className="pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                            <span className="inline-flex items-center gap-1">
                              <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                              <span>Applied {formatAppliedDate(app?.created_at || app?.date)}</span>
                            </span>
                            {isImported && (
                              <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200 text-[10px] font-semibold">
                                Imported
                              </span>
                            )}
                            {app?.below_minimum_proceeded && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200/80 text-[10px] font-semibold">
                                Below min · Proceeded
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-2">
                            {resumeUrl && (
                              <button
                                type="button"
                                disabled={openingResumeId === app.id}
                                onClick={() => handleOpenResume(app)}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 hover:border-slate-300 text-xs font-semibold text-slate-700 transition-colors cursor-pointer disabled:opacity-50"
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
                        navigate(`/hr/applicants?position=${encodeURIComponent(jobTitle)}`);
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 hover:border-slate-300 text-xs font-semibold text-slate-700 hover:text-slate-950 transition-colors cursor-pointer"
                    >
                      <span>Open in Directory</span>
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

      {/* Full Applicant Profile Side Drawer — cleanly replaces list drawer while open */}
      <ViewCandidateDetailsModal
        isOpen={Boolean(selectedCandidate)}
        onClose={() => setSelectedCandidate(null)}
        candidate={selectedCandidate}
        onScheduleInterview={readOnly ? undefined : handleScheduleFromProfile}
        onUpdateStatus={readOnly ? undefined : handleStatusUpdate}
      />
    </>
  );
};

export default JobApplicantsDrawer;
