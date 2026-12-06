import React, { useState, useEffect, useMemo } from 'react';
import { Helmet } from 'react-helmet-async';
import { useNavigate, useParams, useLocation } from '@/utils/navigation';
import jobService from '../../../services/jobService';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Briefcase,
  Building2,
  MapPin,
  Clock,
  Banknote,
  Calendar,
  FileText,
  ListChecks,
  CheckCircle2,
  GraduationCap,
  Target,
  Cpu,
  Zap,
  XCircle,
  Award,
  AlertCircle,
  Share2,
  Check,
  Sparkles,
  ClipboardCheck,
  CircleDot,
  Users,
  ShieldCheck,
  ChevronRight,
} from 'lucide-react';
import Header from '../../../components/layout/Header';
import Footer from '../../../components/layout/Footer';
import { Job } from '../../../types';
import {
  resolveCriterionStatus,
  getCriterionStatusBadgeStyle,
  stripStatusPrefix,
} from '../../../utils/criterionStatus';
import {
  parseSkillTags,
  parseStructuredTextBlocks,
  formatJobCalendarDate,
  getClosingDeadlineInfo,
  getExperienceLevelLabel,
  formatApplicantRequirement,
  hasJobAssessment,
  resolveApplyPath,
} from '../../../utils/jobDisplayUtils';

function formatSecondPersonText(text: string | undefined | null): string {
  if (!text) return '';
  return String(text)
    .replace(/\bthe candidate['’]s\b/gi, 'your')
    .replace(/\bcandidate['’]s\b/gi, 'your')
    .replace(/\bthe applicant['’]s\b/gi, 'your')
    .replace(/\bthe candidate\b/gi, 'you')
    .replace(/\bcandidate\b/gi, 'you')
    .replace(/\bthe applicant\b/gi, 'you')
    .replace(
      /\bYou (matches|demonstrates|lacks|requires|shows|holds|exceeds|meets)\b/g,
      (_m, v) => `You ${v.replace(/e?s$/, '')}`
    )
    .replace(
      /\byou (matches|demonstrates|lacks|requires|shows|holds|exceeds|meets)\b/g,
      (_m, v) => `you ${v.replace(/e?s$/, '')}`
    )
    .replace(/\bYou has\b/g, 'You have')
    .replace(/\byou has\b/g, 'you have')
    .trim();
}

interface DynamicJob extends Job {
  [key: string]: any;
}

const normalizeJobPayload = (raw: any): DynamicJob => ({
  ...raw,
  title: raw?.job_title || raw?.title || 'Open Position',
  job_title: raw?.job_title || raw?.title || 'Open Position',
  department: raw?.department || 'General',
  location: raw?.location || 'Philippines',
  job_type: raw?.job_type || raw?.employment_type || 'Full-time',
  salary_range: raw?.salary_range || 'Competitive Compensation',
  is_active: raw?.is_active !== false,
});

const StructuredContent: React.FC<{ text?: string | null; fallback: string }> = ({
  text,
  fallback,
}) => {
  const blocks = useMemo(() => parseStructuredTextBlocks(text || fallback), [text, fallback]);

  if (blocks.length === 0) {
    return <p className="text-sm sm:text-[15px] text-slate-700 leading-relaxed">{fallback}</p>;
  }

  return (
    <div className="space-y-4">
      {blocks.map((block, bIdx) =>
        block.type === 'bullets' ? (
          <ul key={bIdx} className="space-y-2.5">
            {block.items.map((item, iIdx) => (
              <li
                key={iIdx}
                className="flex items-start gap-2.5 text-sm sm:text-[15px] text-slate-700 leading-relaxed"
              >
                <CheckCircle2 size={16} className="text-[#D60041] shrink-0 mt-1" />
                <span className="break-words">{item}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p
            key={bIdx}
            className="text-sm sm:text-[15px] text-slate-700 leading-relaxed break-words"
          >
            {block.items[0]}
          </p>
        )
      )}
    </div>
  );
};

const JobDetailsPage: React.FC = () => {
  const { jobId } = useParams<{ jobId: string }>();
  const location = useLocation();
  const navigate = useNavigate();

  const initialStateJob = location.state?.job ? normalizeJobPayload(location.state.job) : null;
  const [job, setJob] = useState<DynamicJob | null>(initialStateJob);
  const [isLoading, setIsLoading] = useState<boolean>(!initialStateJob);
  const [relatedJobs, setRelatedJobs] = useState<DynamicJob[]>([]);
  const [copiedLink, setCopiedLink] = useState<boolean>(false);

  const matchData = location.state?.matchData;
  const extractedData = location.state?.extractedData;
  const fileName = location.state?.fileName;

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
    let cancelled = false;

    const loadJobData = async () => {
      if (location.state?.job) {
        setJob(normalizeJobPayload(location.state.job));
        setIsLoading(false);
      } else {
        setIsLoading(true);
      }

      if (!jobId) {
        setIsLoading(false);
        return;
      }

      try {
        const response = await jobService.getJobById(jobId);
        if (!cancelled && response.data) {
          setJob(normalizeJobPayload(response.data));
        }
      } catch (error) {
        console.error('Error loading job details:', error);
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    };

    loadJobData();

    return () => {
      cancelled = true;
    };
  }, [jobId, location.state]);

  // Load other active positions for the "Explore Other Open Positions" section
  useEffect(() => {
    let cancelled = false;

    const loadRelatedJobs = async () => {
      try {
        const response = await jobService.getAllJobs();
        const rawList = Array.isArray(response.data) ? response.data : [];
        if (cancelled) return;

        const currentKeys = new Set(
          [jobId, job?.job_id, job?.id]
            .filter((v) => v !== undefined && v !== null)
            .map((v) => String(v).toLowerCase())
        );

        const activeOthers = rawList
          .map(normalizeJobPayload)
          .filter((item) => {
            if (!item.is_active) return false;
            const itemJobId = String(item.job_id || '').toLowerCase();
            const itemId = String(item.id || '').toLowerCase();
            return !currentKeys.has(itemJobId) && !currentKeys.has(itemId);
          });

        const currentDept = String(job?.department || '').toLowerCase();
        activeOthers.sort((a, b) => {
          const aSame = String(a.department || '').toLowerCase() === currentDept ? 1 : 0;
          const bSame = String(b.department || '').toLowerCase() === currentDept ? 1 : 0;
          if (aSame !== bSame) return bSame - aSame;
          const aDate = new Date(a.posted_at || a.created_at || 0).getTime();
          const bDate = new Date(b.posted_at || b.created_at || 0).getTime();
          return bDate - aDate;
        });

        setRelatedJobs(activeOthers.slice(0, 4));
      } catch {
        // Non-critical related jobs fetch
      }
    };

    loadRelatedJobs();
    return () => {
      cancelled = true;
    };
  }, [jobId, job?.id, job?.job_id, job?.department]);

  const handleBack = () => {
    if (location.state?.matches) {
      navigate('/smart-matches', {
        state: {
          matches: location.state.matches,
          extractedData,
          fileName,
          file: location.state.file,
          resumeUrl: location.state.resumeUrl,
          rawText: location.state.rawText,
        },
      });
      return;
    }
    navigate('/careerspage');
  };

  const handleCopyJobLink = async () => {
    try {
      const shareUrl = typeof window !== 'undefined' ? window.location.href : '';
      if (!shareUrl) return;
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2200);
    } catch (err) {
      console.error('Failed to copy job link:', err);
    }
  };

  const targetApplyId = job?.job_id || job?.id || jobId;
  const skillTags = useMemo(() => parseSkillTags(job?.skills_requirements), [job?.skills_requirements]);
  const deadline = useMemo(
    () => getClosingDeadlineInfo(job?.closing_at, job?.is_active !== false),
    [job?.closing_at, job?.is_active]
  );
  const postedDate = useMemo(
    () => formatJobCalendarDate(job?.posted_at || job?.created_at),
    [job?.posted_at, job?.created_at]
  );
  const experienceLevel = useMemo(
    () => getExperienceLevelLabel(job?.title || job?.job_title, job?.experience_requirements),
    [job?.title, job?.job_title, job?.experience_requirements]
  );
  const includesAssessment = useMemo(() => hasJobAssessment(job), [job]);

  const educationReq = useMemo(
    () => formatApplicantRequirement(job?.education_requirements || job?.education_required, 'education'),
    [job?.education_requirements, job?.education_required]
  );
  const experienceReq = useMemo(
    () => formatApplicantRequirement(job?.experience_requirements || job?.experience_required, 'experience'),
    [job?.experience_requirements, job?.experience_required]
  );
  const certificationsReq = useMemo(
    () => formatApplicantRequirement(job?.certifications_requirements, 'certifications'),
    [job?.certifications_requirements]
  );

  const requiredDocsList = useMemo(() => {
    const rawDocs = Array.isArray(job?.required_documents)
      ? job.required_documents.filter((d: unknown) => typeof d === 'string' && d.trim().length > 0)
      : [];
    return rawDocs;
  }, [job?.required_documents]);

  const isClosed = job?.is_active === false;

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900 antialiased flex flex-col selection:bg-rose-100 selection:text-rose-900 overflow-x-clip">
      <Helmet>
        <title>
          {job ? `${job.title || job.job_title} | Mariwasa Careers` : 'Job Details | Mariwasa Careers'}
        </title>
      </Helmet>

      <Header />

      {isLoading ? (
        <main className="flex-grow max-w-6xl mx-auto px-4 sm:px-6 py-10 w-full space-y-6 animate-pulse">
          <div className="h-56 bg-slate-900/10 rounded-2xl" />
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
            <div className="lg:col-span-8 space-y-6">
              <div className="h-52 bg-white rounded-2xl border border-slate-200/80" />
              <div className="h-44 bg-white rounded-2xl border border-slate-200/80" />
            </div>
            <div className="lg:col-span-4">
              <div className="h-80 bg-white rounded-2xl border border-slate-200/80" />
            </div>
          </div>
        </main>
      ) : job ? (
        <>
          {/* Vibrant Executive Job Hero Banner */}
          <section className="relative overflow-hidden bg-gradient-to-br from-slate-950 via-[#151824] to-[#2e0a19] text-white pt-8 pb-12 sm:pt-10 sm:pb-16">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 opacity-[0.06]"
              style={{
                backgroundImage:
                  'linear-gradient(to right, rgba(255,255,255,0.6) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.6) 1px, transparent 1px)',
                backgroundSize: '48px 48px',
              }}
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-24 right-0 w-[440px] h-[440px] rounded-full bg-[#D60041]/25 blur-[110px]"
            />

            <div className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6">
              {/* Top Navigation & Share Row */}
              <div className="flex flex-wrap items-center justify-between gap-3 mb-7">
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
                  <button
                    type="button"
                    onClick={handleBack}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 text-white font-semibold transition-colors cursor-pointer"
                  >
                    <ArrowLeft size={14} />
                    <span>{location.state?.matches ? 'Back to Job Matches' : 'Back to Careers'}</span>
                  </button>

                  <span className="hidden sm:inline-flex items-center gap-1.5 text-slate-400">
                    <ChevronRight size={13} />
                    <span>{job.department}</span>
                  </span>
                </div>

                <button
                  type="button"
                  onClick={handleCopyJobLink}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-semibold text-white transition-colors cursor-pointer"
                >
                  {copiedLink ? (
                    <>
                      <Check size={14} className="text-emerald-400" />
                      <span className="text-emerald-300">Link Copied</span>
                    </>
                  ) : (
                    <>
                      <Share2 size={14} />
                      <span>Share Position</span>
                    </>
                  )}
                </button>
              </div>

              {/* Hero Main Heading + Action Row */}
              <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
                <div className="max-w-3xl">
                  <div className="flex flex-wrap items-center gap-2 mb-3.5">
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 border border-white/15 text-xs font-semibold text-rose-200">
                      <Building2 size={13} />
                      <span>{job.department} Department</span>
                    </span>

                    <span
                      className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border ${
                        !isClosed
                          ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30'
                          : 'bg-slate-700/70 text-slate-300 border-slate-600'
                      }`}
                    >
                      <CircleDot size={11} className={!isClosed ? 'animate-pulse' : ''} />
                      <span>{!isClosed ? 'Now Hiring' : 'Applications Closed'}</span>
                    </span>

                    {deadline?.isUrgent && !isClosed && (
                      <span className="px-3 py-1 rounded-full bg-amber-500/20 text-amber-200 border border-amber-400/30 text-xs font-semibold">
                        {deadline.label}
                      </span>
                    )}

                    {job.job_id && (
                      <span className="px-2.5 py-1 rounded-lg bg-white/5 border border-white/10 text-[11px] font-mono text-slate-300">
                        Ref: {job.job_id}
                      </span>
                    )}
                  </div>

                  <h1 className="text-2xl sm:text-4xl lg:text-[42px] font-bold tracking-tight text-white leading-[1.15] break-words">
                    {job.title || job.job_title}
                  </h1>

                  <p className="mt-3 text-sm sm:text-base text-slate-300 leading-relaxed">
                    Mariwasa Siam Ceramics Inc. · Review the full role details, qualifications, and
                    what to expect when you apply.
                  </p>
                </div>

                {/* Immediate Apply Button in Hero */}
                <div className="flex flex-wrap items-center gap-3 w-full lg:w-auto shrink-0">
                  <button
                    type="button"
                    disabled={isClosed}
                    onClick={() => navigate(resolveApplyPath(targetApplyId))}
                    className={`w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl text-sm font-semibold transition-all shadow-lg ${
                      isClosed
                        ? 'bg-slate-700 text-slate-300 cursor-not-allowed'
                        : 'bg-[#D60041] hover:bg-[#b50037] text-white cursor-pointer active:scale-[0.99] shadow-rose-950/40'
                    }`}
                  >
                    <span>{isClosed ? 'Applications Closed' : 'Apply for This Position'}</span>
                    {!isClosed && <ArrowRight size={16} />}
                  </button>
                </div>
              </div>

              {/* 4 Key Role Highlights Inside Hero */}
              <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {[
                  {
                    icon: MapPin,
                    label: 'Location',
                    value: job.location || 'Philippines',
                    iconStyle: 'bg-rose-500/20 text-rose-300 border-rose-400/25',
                  },
                  {
                    icon: Clock,
                    label: 'Work Type',
                    value: job.job_type || 'Full-time',
                    iconStyle: 'bg-sky-500/20 text-sky-300 border-sky-400/25',
                  },
                  {
                    icon: Banknote,
                    label: 'Salary Range',
                    value: job.salary_range || 'Competitive Compensation',
                    iconStyle: 'bg-emerald-500/20 text-emerald-300 border-emerald-400/25',
                  },
                  {
                    icon: Target,
                    label: 'Experience Level',
                    value: experienceLevel,
                    iconStyle: 'bg-amber-500/20 text-amber-300 border-amber-400/25',
                  },
                ].map((fact) => {
                  const Icon = fact.icon;
                  return (
                    <div
                      key={fact.label}
                      className="rounded-xl bg-white/[0.07] border border-white/10 backdrop-blur-sm p-3.5 flex items-start gap-3"
                    >
                      <div
                        className={`w-9 h-9 rounded-lg border flex items-center justify-center shrink-0 mt-0.5 ${fact.iconStyle}`}
                      >
                        <Icon size={17} />
                      </div>
                      <div className="min-w-0">
                        <span className="block text-[11px] font-medium text-slate-300">
                          {fact.label}
                        </span>
                        <span className="block text-sm font-semibold text-white leading-snug break-words mt-0.5">
                          {fact.value}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>

          {/* Main Reading & Sticky Action Area */}
          <main className="flex-grow max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-10 w-full space-y-8">
            {/* Applicant-Safe Qualification Alignment Summary (Shown when coming from Smart Matches) */}
            {matchData && (
              <section className="bg-white p-5 sm:p-7 rounded-2xl border border-slate-200/90 shadow-xs space-y-6">
                <div className="pb-5 border-b border-slate-100">
                  <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#D60041] mb-1">
                    <Zap size={14} />
                    <span>Resume Match Overview</span>
                  </div>
                  <h2 className="text-lg sm:text-xl font-bold text-slate-950 tracking-tight">
                    How Your Background Fits This Role
                  </h2>
                  <p className="text-sm text-slate-600 leading-relaxed mt-1.5">
                    {(
                      matchData.ai_summary ||
                      'Here is how your resume aligns with the key qualifications for this position.'
                    )
                      .replace(/\b\d+(?:\.\d+)?\s*%/g, '')
                      .trim()}
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                  {[
                    {
                      label: 'Skills',
                      status: resolveCriterionStatus({
                        explicitStatus: matchData.skills_status,
                        reason: matchData.skills_reason,
                        score: matchData.skills_score,
                      }),
                      reason: matchData.skills_reason,
                      icon: <Cpu size={16} />,
                    },
                    {
                      label: 'Experience',
                      status: resolveCriterionStatus({
                        explicitStatus: matchData.experience_status,
                        reason: matchData.experience_reason,
                        score: matchData.experience_score,
                        isBelowMinimum: Boolean(matchData.experience_below_minimum),
                      }),
                      reason: matchData.experience_reason,
                      icon: <Briefcase size={16} />,
                    },
                    {
                      label: 'Education',
                      status: resolveCriterionStatus({
                        explicitStatus: matchData.education_status,
                        reason: matchData.education_reason,
                        score: matchData.education_score,
                      }),
                      reason: matchData.education_reason,
                      icon: <GraduationCap size={16} />,
                    },
                    {
                      label: 'Certifications',
                      status: resolveCriterionStatus({
                        explicitStatus: matchData.certifications_status,
                        reason: matchData.certifications_reason,
                        score: matchData.certifications_score,
                      }),
                      reason: matchData.certifications_reason,
                      icon: <Award size={16} />,
                    },
                  ].map((item) => {
                    const style = getCriterionStatusBadgeStyle(item.status);
                    const cleanReason = formatSecondPersonText(stripStatusPrefix(item.reason));
                    return (
                      <div
                        key={item.label}
                        className="bg-slate-50/90 border border-slate-200/80 p-4 rounded-xl flex flex-col"
                      >
                        <div className="flex items-center justify-between gap-2 mb-2">
                          <div className="flex items-center gap-2">
                            <span className={style.textClass}>{item.icon}</span>
                            <span className="text-xs font-semibold text-slate-800">{item.label}</span>
                          </div>
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${style.badgeClass}`}
                          >
                            {item.status}
                          </span>
                        </div>
                        {cleanReason && (
                          <p className="text-xs text-slate-600 leading-relaxed mt-1 break-words">
                            {cleanReason}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-2">
                  <div className="p-4 rounded-xl bg-emerald-50/50 border border-emerald-200/70">
                    <h3 className="text-xs font-semibold text-emerald-800 mb-2.5 flex items-center gap-1.5">
                      <CheckCircle2 size={15} />
                      <span>Skills You Already Have</span>
                    </h3>
                    {matchData.matched_skills?.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {matchData.matched_skills.map((skill: string, idx: number) => (
                          <span
                            key={idx}
                            className="px-2.5 py-1 bg-white text-emerald-700 border border-emerald-200 rounded-lg text-xs font-semibold"
                          >
                            {skill}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-slate-600">
                        No direct skill keywords were automatically matched from your resume.
                      </p>
                    )}
                  </div>

                  <div className="p-4 rounded-xl bg-amber-50/50 border border-amber-200/70">
                    <h3 className="text-xs font-semibold text-amber-900 mb-2.5 flex items-center gap-1.5">
                      <XCircle size={15} className="text-amber-600" />
                      <span>Additional Skills Listed for This Role</span>
                    </h3>
                    {matchData.missing_skills?.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {matchData.missing_skills.map((skill: string, idx: number) => (
                          <span
                            key={idx}
                            className="px-2.5 py-1 bg-white text-amber-800 border border-amber-200 rounded-lg text-xs font-semibold"
                          >
                            {skill}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-emerald-700 font-medium">
                        Your resume covers all key skill areas listed for this role.
                      </p>
                    )}
                  </div>
                </div>
              </section>
            )}

            {/* Two-Column Content Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 items-start">
              {/* Left Main Details Column */}
              <div className="lg:col-span-8 space-y-5 sm:space-y-6 min-w-0">
                {/* 1. About This Role */}
                <section className="bg-white p-4 sm:p-8 rounded-2xl border border-slate-200/90 shadow-xs">
                  <div className="flex items-center gap-3 pb-4 mb-5 border-b border-slate-100">
                    <div className="w-10 h-10 rounded-xl bg-rose-50 text-[#D60041] border border-rose-200/70 flex items-center justify-center shrink-0">
                      <FileText size={19} />
                    </div>
                    <div>
                      <h2 className="text-lg sm:text-xl font-bold text-slate-950 tracking-tight">
                        About This Role
                      </h2>
                      <p className="text-xs text-slate-500">
                        Overview of the position and day-to-day scope
                      </p>
                    </div>
                  </div>

                  <StructuredContent
                    text={job.description}
                    fallback="Join our Mariwasa team and contribute to high-quality operations, collaboration, and continuous improvement across the department."
                  />
                </section>

                {/* 2. Key Responsibilities (Shown if populated separately) */}
                {job.responsibilities && String(job.responsibilities).trim().length > 0 && (
                  <section className="bg-white p-4 sm:p-8 rounded-2xl border border-slate-200/90 shadow-xs">
                    <div className="flex items-center gap-3 pb-4 mb-5 border-b border-slate-100">
                      <div className="w-10 h-10 rounded-xl bg-sky-50 text-sky-700 border border-sky-200/70 flex items-center justify-center shrink-0">
                        <ClipboardCheck size={19} />
                      </div>
                      <div>
                        <h2 className="text-lg sm:text-xl font-bold text-slate-950 tracking-tight">
                          Key Responsibilities
                        </h2>
                        <p className="text-xs text-slate-500">
                          What you will handle as part of the {job.department} team
                        </p>
                      </div>
                    </div>

                    <StructuredContent
                      text={job.responsibilities}
                      fallback="Support core team tasks and deliver dependable day-to-day results."
                    />
                  </section>
                )}

                {/* 3. Required Skills & Tools */}
                <section className="bg-white p-4 sm:p-8 rounded-2xl border border-slate-200/90 shadow-xs">
                  <div className="flex flex-wrap items-center justify-between gap-3 pb-4 mb-5 border-b border-slate-100">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200/70 flex items-center justify-center shrink-0">
                        <ListChecks size={19} />
                      </div>
                      <div>
                        <h2 className="text-lg sm:text-xl font-bold text-slate-950 tracking-tight">
                          Skills We Are Looking For
                        </h2>
                        <p className="text-xs text-slate-500">
                          Core skills and competencies that help you succeed in this role
                        </p>
                      </div>
                    </div>

                    {skillTags.length > 0 && (
                      <span className="text-xs font-semibold text-slate-600 bg-slate-100 px-2.5 py-1 rounded-full shrink-0 tabular-nums">
                        {skillTags.length} {skillTags.length === 1 ? 'skill' : 'skills'}
                      </span>
                    )}
                  </div>

                  {skillTags.length > 0 ? (
                    <div className="flex flex-wrap gap-2">
                      {skillTags.map((skill) => (
                        <span
                          key={skill}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-50 hover:bg-rose-50/70 border border-slate-200/90 hover:border-rose-200 text-xs sm:text-sm font-semibold text-slate-800 hover:text-[#D60041] transition-colors"
                        >
                          <span className="w-1.5 h-1.5 rounded-full bg-[#D60041]/70 shrink-0" />
                          <span>{skill}</span>
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="text-sm text-slate-600 leading-relaxed">
                      General role proficiency, teamwork, and willingness to learn on the job.
                    </p>
                  )}
                </section>

                {/* 4. Qualifications & Background */}
                <section className="bg-white p-4 sm:p-8 rounded-2xl border border-slate-200/90 shadow-xs space-y-5">
                  <div className="flex items-center gap-3 pb-4 border-b border-slate-100">
                    <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-700 border border-indigo-200/70 flex items-center justify-center shrink-0">
                      <GraduationCap size={19} />
                    </div>
                    <div>
                      <h2 className="text-lg sm:text-xl font-bold text-slate-950 tracking-tight">
                        Qualifications and Background
                      </h2>
                      <p className="text-xs text-slate-500">
                        Education, experience, and credentials for this position
                      </p>
                    </div>
                  </div>

                  <div className="space-y-3.5">
                    {/* Education */}
                    <div className="p-4 rounded-xl bg-slate-50/85 border border-slate-200/80 flex items-start gap-3.5">
                      <div className="w-9 h-9 rounded-lg bg-blue-50 text-blue-700 border border-blue-200/70 flex items-center justify-center shrink-0 mt-0.5">
                        <GraduationCap size={17} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 mb-1">
                          <h3 className="text-sm font-bold text-slate-900">Education</h3>
                          {educationReq.isOptional && (
                            <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200/80 px-2 py-0.5 rounded-full">
                              Flexible
                            </span>
                          )}
                        </div>
                        <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line break-words">
                          {educationReq.text}
                        </p>
                      </div>
                    </div>

                    {/* Work Experience */}
                    <div className="p-4 rounded-xl bg-slate-50/85 border border-slate-200/80 flex items-start gap-3.5">
                      <div className="w-9 h-9 rounded-lg bg-amber-50 text-amber-700 border border-amber-200/70 flex items-center justify-center shrink-0 mt-0.5">
                        <Briefcase size={17} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 mb-1">
                          <h3 className="text-sm font-bold text-slate-900">Work Experience</h3>
                          {experienceReq.isOptional && (
                            <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200/80 px-2 py-0.5 rounded-full">
                              Entry-Friendly
                            </span>
                          )}
                        </div>
                        <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line break-words">
                          {experienceReq.text}
                        </p>
                      </div>
                    </div>

                    {/* Certifications & Licenses */}
                    <div className="p-4 rounded-xl bg-slate-50/85 border border-slate-200/80 flex items-start gap-3.5">
                      <div className="w-9 h-9 rounded-lg bg-purple-50 text-purple-700 border border-purple-200/70 flex items-center justify-center shrink-0 mt-0.5">
                        <Award size={17} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 mb-1">
                          <h3 className="text-sm font-bold text-slate-900">
                            Certifications and Preferred Credentials
                          </h3>
                          {certificationsReq.isOptional && (
                            <span className="text-[11px] font-semibold text-slate-600 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded-full">
                              Optional
                            </span>
                          )}
                        </div>
                        <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line break-words">
                          {certificationsReq.text}
                        </p>
                      </div>
                    </div>

                    {/* Additional Qualifications if provided */}
                    {job.qualifications && String(job.qualifications).trim().length > 0 && (
                      <div className="p-4 rounded-xl bg-slate-50/85 border border-slate-200/80">
                        <h3 className="text-sm font-bold text-slate-900 mb-2">
                          Additional Qualifications
                        </h3>
                        <StructuredContent text={job.qualifications} fallback="" />
                      </div>
                    )}
                  </div>
                </section>

                {/* 5. Application Checklist & What to Expect */}
                <section className="bg-white p-4 sm:p-8 rounded-2xl border border-slate-200/90 shadow-xs space-y-6">
                  <div className="flex items-center gap-3 pb-4 border-b border-slate-100">
                    <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-700 border border-amber-200/70 flex items-center justify-center shrink-0">
                      <ShieldCheck size={19} />
                    </div>
                    <div>
                      <h2 className="text-lg sm:text-xl font-bold text-slate-950 tracking-tight">
                        What to Expect When You Apply
                      </h2>
                      <p className="text-xs text-slate-500">
                        Preparation tips and hiring stages for this role
                      </p>
                    </div>
                  </div>

                  {/* Documents & Assessment Preparation */}
                  <div className="p-4 rounded-xl bg-slate-50/90 border border-slate-200/80 space-y-3">
                    <h3 className="text-xs font-semibold text-slate-700">
                      Before You Start Your Application
                    </h3>
                    <div className="flex flex-wrap gap-2">
                      <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-800">
                        <FileText size={13} className="text-[#D60041]" />
                        <span>
                          {job.require_resume_upload
                            ? 'Updated Resume / CV (Required)'
                            : 'Updated Resume / CV (Recommended)'}
                        </span>
                      </span>

                      {requiredDocsList.map((docName: string) => (
                        <span
                          key={docName}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-800"
                        >
                          <CheckCircle2 size={13} className="text-emerald-600" />
                          <span>{docName}</span>
                        </span>
                      ))}

                      {includesAssessment && (
                        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-50 border border-indigo-200 text-xs font-semibold text-indigo-800">
                          <ClipboardCheck size={13} />
                          <span>
                            Online Skills Assessment
                            {job.assessment_deadline_days
                              ? ` (${job.assessment_deadline_days}-day window)`
                              : ''}
                          </span>
                        </span>
                      )}
                    </div>
                  </div>

                  {/* 3-Step Hiring Timeline */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                    {[
                      {
                        num: '1',
                        title: 'Submit Online',
                        desc: 'Complete the application form as a guest or signed-in candidate in just a few minutes.',
                      },
                      {
                        num: '2',
                        title: includesAssessment ? 'Review & Assessment' : 'HR Screening',
                        desc: includesAssessment
                          ? 'Our team reviews your profile and sends the online assessment link to shortlisted applicants.'
                          : 'Our hiring team carefully reviews your background and qualifications for this opening.',
                      },
                      {
                        num: '3',
                        title: 'Interview & Update',
                        desc: 'Receive clear interview schedules, email notifications, and timely hiring feedback.',
                      },
                    ].map((step) => (
                      <div
                        key={step.num}
                        className="p-4 rounded-xl bg-slate-50/75 border border-slate-200/75"
                      >
                        <div className="w-7 h-7 rounded-lg bg-slate-900 text-white text-xs font-bold flex items-center justify-center mb-2.5">
                          {step.num}
                        </div>
                        <h3 className="text-sm font-bold text-slate-900 mb-1">{step.title}</h3>
                        <p className="text-xs text-slate-600 leading-relaxed">{step.desc}</p>
                      </div>
                    ))}
                  </div>
                </section>
              </div>

              {/* Right Sticky Sidebar */}
              <aside className="lg:col-span-4 space-y-5 lg:sticky lg:top-24">
                {/* Primary Apply & Role Summary Card */}
                <div className="bg-white rounded-2xl border border-slate-200/90 shadow-lg shadow-slate-200/60 overflow-hidden">
                  <div className="h-1.5 w-full bg-gradient-to-r from-[#D60041] via-rose-500 to-amber-400" />

                  <div className="p-4 sm:p-6 space-y-5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h2 className="text-lg font-bold text-slate-950">Role Summary</h2>
                        <p className="text-xs text-slate-500 mt-0.5">
                          Key details for this opening
                        </p>
                      </div>
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold border shrink-0 ${
                          !isClosed
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200/80'
                            : 'bg-slate-100 text-slate-600 border-slate-200'
                        }`}
                      >
                        <CircleDot size={10} />
                        <span>{!isClosed ? 'Open' : 'Closed'}</span>
                      </span>
                    </div>

                    <dl className="divide-y divide-slate-100 text-xs sm:text-[13px]">
                      <div className="py-2.5 flex items-start justify-between gap-3">
                        <dt className="text-slate-500 font-medium shrink-0">Department</dt>
                        <dd className="text-slate-900 font-semibold text-right break-words">
                          {job.department}
                        </dd>
                      </div>
                      <div className="py-2.5 flex items-start justify-between gap-3">
                        <dt className="text-slate-500 font-medium shrink-0">Location</dt>
                        <dd className="text-slate-900 font-semibold text-right break-words">
                          {job.location}
                        </dd>
                      </div>
                      <div className="py-2.5 flex items-start justify-between gap-3">
                        <dt className="text-slate-500 font-medium shrink-0">Work Type</dt>
                        <dd className="text-slate-900 font-semibold text-right break-words">
                          {job.job_type}
                        </dd>
                      </div>
                      <div className="py-2.5 flex items-start justify-between gap-3">
                        <dt className="text-slate-500 font-medium shrink-0">Salary Range</dt>
                        <dd className="text-slate-900 font-semibold text-right break-words">
                          {job.salary_range}
                        </dd>
                      </div>
                      {postedDate && (
                        <div className="py-2.5 flex items-start justify-between gap-3">
                          <dt className="text-slate-500 font-medium shrink-0">Date Posted</dt>
                          <dd className="text-slate-900 font-semibold text-right">{postedDate}</dd>
                        </div>
                      )}
                      {deadline && (
                        <div className="py-2.5 flex items-start justify-between gap-3">
                          <dt className="text-slate-500 font-medium shrink-0">Deadline</dt>
                          <dd className="text-right">
                            <span className="block text-slate-900 font-semibold">
                              {deadline.formattedDate}
                            </span>
                            {deadline.isUrgent && !isClosed && (
                              <span className="inline-block mt-0.5 text-[11px] font-semibold text-amber-700">
                                {deadline.label}
                              </span>
                            )}
                          </dd>
                        </div>
                      )}
                      <div className="py-2.5 flex items-start justify-between gap-3">
                        <dt className="text-slate-500 font-medium shrink-0">Resume Upload</dt>
                        <dd className="text-slate-900 font-semibold text-right">
                          {job.require_resume_upload ? 'Required' : 'Recommended'}
                        </dd>
                      </div>
                      <div className="py-2.5 flex items-start justify-between gap-3">
                        <dt className="text-slate-500 font-medium shrink-0">Skills Assessment</dt>
                        <dd className="text-slate-900 font-semibold text-right">
                          {includesAssessment ? 'Included' : 'Not Required'}
                        </dd>
                      </div>
                    </dl>

                    <div className="space-y-2.5 pt-1">
                      <button
                        type="button"
                        disabled={isClosed}
                        onClick={() => navigate(resolveApplyPath(targetApplyId))}
                        className={`w-full py-3.5 px-5 rounded-xl text-sm font-semibold transition-all flex items-center justify-center gap-2 ${
                          isClosed
                            ? 'bg-slate-200 text-slate-500 cursor-not-allowed'
                            : 'bg-[#D60041] hover:bg-[#b50037] text-white shadow-md shadow-rose-200 cursor-pointer active:scale-[0.99]'
                        }`}
                      >
                        <span>{isClosed ? 'Applications Closed' : 'Apply Now'}</span>
                        {!isClosed && <ArrowRight size={16} />}
                      </button>

                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={handleCopyJobLink}
                          className="py-2.5 px-3 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          {copiedLink ? (
                            <>
                              <Check size={13} className="text-emerald-600" />
                              <span className="text-emerald-700">Copied</span>
                            </>
                          ) : (
                            <>
                              <Share2 size={13} />
                              <span>Copy Link</span>
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => navigate('/careerspage')}
                          className="py-2.5 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <span>All Roles</span>
                          <ArrowUpRight size={13} />
                        </button>
                      </div>
                    </div>

                    <p className="text-[11px] text-slate-500 leading-relaxed text-center pt-1">
                      No account is needed to start. You can apply as a guest or sign in to track
                      your status anytime.
                    </p>
                  </div>
                </div>

                {/* Smart Job Suggestions Secondary Card */}
                <div className="bg-slate-950 text-white rounded-2xl p-6 border border-slate-800 shadow-md relative overflow-hidden">
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -top-10 -right-10 w-36 h-36 rounded-full bg-[#D60041]/25 blur-2xl"
                  />
                  <div className="relative z-10">
                    <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-300 mb-2">
                      <Sparkles size={14} />
                      <span>Explore Your Fit</span>
                    </div>
                    <h3 className="text-base font-bold text-white leading-snug">
                      Want to see other Mariwasa roles that match your resume?
                    </h3>
                    <p className="text-xs text-slate-300 mt-2 leading-relaxed">
                      Upload your resume once to receive personalized role suggestions across all
                      open departments.
                    </p>
                    <button
                      type="button"
                      onClick={() => navigate(resolveApplyPath())}
                      className="mt-4 w-full py-2.5 px-4 rounded-xl bg-white hover:bg-rose-50 text-slate-950 hover:text-[#D60041] text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <span>Get Job Suggestions</span>
                      <ArrowRight size={14} />
                    </button>
                  </div>
                </div>
              </aside>
            </div>

            {/* Explore Other Open Positions */}
            {relatedJobs.length > 0 && (
              <section className="pt-4">
                <div className="flex flex-wrap items-end justify-between gap-3 mb-5">
                  <div>
                    <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#D60041] mb-1">
                      <Users size={14} />
                      <span>More Opportunities</span>
                    </div>
                    <h2 className="text-xl sm:text-2xl font-bold text-slate-950 tracking-tight">
                      Explore Other Open Positions
                    </h2>
                  </div>

                  <button
                    type="button"
                    onClick={() => navigate('/careerspage')}
                    className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-[#D60041] hover:text-[#B50037] transition-colors cursor-pointer"
                  >
                    <span>View All Open Positions</span>
                    <ArrowRight size={15} />
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5">
                  {relatedJobs.map((relJob) => {
                    const relTargetId = relJob.job_id || relJob.id;
                    return (
                      <article
                        key={String(relJob.id ?? relJob.job_id)}
                        onClick={() =>
                          navigate(`/job-details/${encodeURIComponent(String(relTargetId))}`, {
                            state: { job: relJob },
                          })
                        }
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            navigate(`/job-details/${encodeURIComponent(String(relTargetId))}`, {
                              state: { job: relJob },
                            });
                          }
                        }}
                        className="group bg-white rounded-2xl border border-slate-200/90 hover:border-[#D60041]/40 p-5 shadow-2xs hover:shadow-md transition-all cursor-pointer flex flex-col justify-between gap-4"
                      >
                        <div>
                          <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-rose-50 text-[#D60041] border border-rose-200/70 text-[11px] font-semibold">
                              {relJob.department}
                            </span>
                            <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200/80 px-2 py-0.5 rounded-full">
                              Now Hiring
                            </span>
                          </div>
                          <h3 className="text-base font-bold text-slate-950 group-hover:text-[#D60041] transition-colors leading-snug break-words">
                            {relJob.title || relJob.job_title}
                          </h3>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100 text-xs text-slate-600">
                          <div className="flex flex-wrap items-center gap-3">
                            <span className="inline-flex items-center gap-1">
                              <MapPin size={13} className="text-slate-400" />
                              <span>{relJob.location}</span>
                            </span>
                            <span className="inline-flex items-center gap-1">
                              <Clock size={13} className="text-slate-400" />
                              <span>{relJob.job_type}</span>
                            </span>
                          </div>

                          <span className="inline-flex items-center gap-1 font-semibold text-[#D60041] group-hover:translate-x-0.5 transition-transform">
                            <span>View Details</span>
                            <ArrowUpRight size={14} />
                          </span>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            )}
          </main>
        </>
      ) : (
        <main className="flex-grow max-w-4xl mx-auto px-4 sm:px-6 py-16 w-full">
          <div className="text-center py-16 px-6 bg-white rounded-2xl border border-dashed border-slate-300 shadow-xs">
            <div className="w-14 h-14 bg-slate-100 text-slate-400 rounded-2xl flex items-center justify-center mx-auto mb-4">
              <AlertCircle size={28} />
            </div>
            <h1 className="text-2xl font-bold text-slate-950">Position Not Found</h1>
            <p className="text-sm text-slate-600 mt-2 max-w-md mx-auto leading-relaxed">
              This job opening may have been closed, updated, or removed. You can browse all
              currently available roles on our Careers page.
            </p>
            <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => navigate('/careerspage')}
                className="inline-flex items-center gap-2 px-6 py-3 bg-slate-950 hover:bg-[#D60041] text-white rounded-xl font-semibold text-sm transition-colors cursor-pointer"
              >
                <ArrowLeft size={16} />
                <span>Back to Open Positions</span>
              </button>
              <button
                type="button"
                onClick={() => navigate(resolveApplyPath())}
                className="inline-flex items-center gap-2 px-6 py-3 bg-rose-50 hover:bg-rose-100 text-[#D60041] border border-rose-200 rounded-xl font-semibold text-sm transition-colors cursor-pointer"
              >
                <Sparkles size={16} />
                <span>Get Job Suggestions</span>
              </button>
            </div>
          </div>
        </main>
      )}

      <Footer />
    </div>
  );
};

export default JobDetailsPage;
