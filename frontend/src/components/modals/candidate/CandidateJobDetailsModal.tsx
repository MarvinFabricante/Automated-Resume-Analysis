import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Briefcase,
  MapPin,
  Building2,
  Clock,
  Sparkles,
  ArrowRight,
  GraduationCap,
  Award,
  Calendar,
  Share2,
  Bookmark,
  Check,
  CheckCircle2,
  Coins,
  ChevronDown,
  ChevronUp,
  FileText,
  CalendarClock,
} from 'lucide-react';
import { Job } from '../../../types';
import { isNoValueRequirement } from '../../../utils/criterionStatus';
import { useDrawerScrollLock, useDrawerTransition } from '../../../hooks/useDrawerScrollLock';

interface DetailFactProps {
  icon: React.ComponentType<{ size?: number; className?: string }>;
  label: string;
  value?: string;
  colorClass?: string;
  bgClass?: string;
}

const DetailFact: React.FC<DetailFactProps> = ({
  icon: Icon,
  label,
  value,
  colorClass = 'text-[#D10043]',
  bgClass = 'bg-rose-50',
}) => (
  <div className="flex items-start gap-3 p-3.5 rounded-xl bg-slate-50/85 border border-slate-200/80">
    <div
      className={`w-9 h-9 rounded-lg ${bgClass} ${colorClass} flex items-center justify-center shrink-0 mt-0.5`}
    >
      <Icon size={17} />
    </div>
    <div className="min-w-0 flex-1">
      <span className="block text-[11px] font-medium text-slate-500 leading-snug">
        {label}
      </span>
      <span className="block text-[13px] sm:text-sm font-semibold text-slate-900 leading-snug break-words mt-0.5">
        {value || 'Not specified'}
      </span>
    </div>
  </div>
);

const formatClosingDate = (dateStr?: string | null): string | null => {
  if (!dateStr) return null;
  const parsed = new Date(dateStr);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
};

interface CandidateJobDetailsModalProps {
  isOpen: boolean;
  onClose: () => void;
  job: Job | null;
  onApply: (jobId: string | number | undefined) => void;
  isBookmarked?: boolean;
  onToggleBookmark?: (jobId: string | number | undefined) => void;
}

const INITIAL_DRAWER_SKILLS = 12;

const CandidateJobDetailsModal: React.FC<CandidateJobDetailsModalProps> = ({
  isOpen,
  onClose,
  job,
  onApply,
  isBookmarked = false,
  onToggleBookmark,
}) => {
  const [copied, setCopied] = useState<boolean>(false);
  const [skillsExpanded, setSkillsExpanded] = useState<boolean>(false);

  const backdropRef = useRef<HTMLDivElement | null>(null);
  const scrollBodyRef = useRef<HTMLDivElement | null>(null);
  const lastJobRef = useRef<Job | null>(null);

  if (job) {
    lastJobRef.current = job;
  }

  const displayJob = job || lastJobRef.current;
  const activeOpen = Boolean(isOpen && job);

  const { shouldRender, isVisible } = useDrawerTransition(activeOpen, 300);

  useDrawerScrollLock({
    isOpen: activeOpen,
    isRendered: shouldRender,
    backdropRef,
    onEscape: onClose,
  });

  const activeJobKey = displayJob ? String(displayJob.id ?? displayJob.job_id ?? '') : '';

  useEffect(() => {
    if (activeOpen && scrollBodyRef.current) {
      scrollBodyRef.current.scrollTop = 0;
    }
    setCopied(false);
    setSkillsExpanded(false);
  }, [activeOpen, activeJobKey]);

  const skillsArray = useMemo(() => {
    const raw = displayJob?.skills_requirements;
    const list =
      typeof raw === 'string'
        ? raw
            .split(/[,;\n•]+/)
            .map((s: string) => s.trim())
            .filter(Boolean)
        : Array.isArray(raw)
          ? raw.map((s) => String(s || '').trim()).filter(Boolean)
          : [];

    const seen = new Set<string>();
    const unique: string[] = [];
    for (const skill of list) {
      const key = skill.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        unique.push(skill);
      }
    }
    return unique;
  }, [displayJob?.skills_requirements]);

  const descriptionParagraphs = useMemo(() => {
    if (!displayJob?.description) return [];
    return displayJob.description
      .split(/\n\s*\n/)
      .map((p: string) => p.trim())
      .filter(Boolean);
  }, [displayJob?.description]);

  if (!shouldRender || !displayJob || typeof document === 'undefined') {
    return null;
  }

  const resolvedJobId = displayJob.id ?? displayJob.job_id;
  const jobTitle = displayJob.title || displayJob.job_title || 'Open Position';
  const jobRefCode = displayJob.job_id || (displayJob.id ? `JOB-${displayJob.id}` : null);
  const isPositionActive =
    displayJob.is_active !== false &&
    String(displayJob.status || 'ACTIVE').toUpperCase() === 'ACTIVE';
  const closingDateFormatted = formatClosingDate((displayJob as any).closing_at);
  const isClosingSoon = Boolean((displayJob as any).closing_soon) && isPositionActive;
  const cooldown = displayJob.reapplication_cooldown?.blocked
    ? displayJob.reapplication_cooldown
    : null;
  const cooldownEligibleFormatted = formatClosingDate(cooldown?.eligible_at);

  const hasExtraSkills = skillsArray.length > INITIAL_DRAWER_SKILLS;
  const visibleSkills = skillsExpanded
    ? skillsArray
    : skillsArray.slice(0, INITIAL_DRAWER_SKILLS);
  const hiddenSkillCount = Math.max(0, skillsArray.length - INITIAL_DRAWER_SKILLS);

  const handleShare = async () => {
    try {
      const shareUrl = window.location.href;
      if (navigator.clipboard) {
        await navigator.clipboard.writeText(shareUrl);
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    }
  };

  return createPortal(
    <div
      className={`fixed inset-0 z-[70] flex justify-end overflow-hidden ${
        isVisible ? 'pointer-events-auto' : 'pointer-events-none'
      }`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="candidate-job-drawer-title"
    >
      {/* Dimmed Backdrop */}
      <div
        ref={backdropRef}
        aria-hidden="true"
        onClick={onClose}
        className={`fixed inset-0 bg-slate-950/40 backdrop-blur-[2px] transition-opacity duration-300 ease-out touch-none overscroll-none ${
          isVisible ? 'opacity-100' : 'opacity-0'
        }`}
      />

      {/* Right-Side Slide-Over Drawer */}
      <aside
        className={`relative z-10 w-full max-w-[780px] xl:max-w-[820px] h-full bg-white shadow-[-16px_0_48px_rgba(15,23,42,0.16)] border-l border-slate-200/90 flex flex-col overflow-hidden overscroll-contain transform transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform ${
          isVisible ? 'translate-x-0' : 'translate-x-full'
        }`}
      >
        {/* Top Utility Bar */}
        <div className="shrink-0 px-4 sm:px-6 py-3 sm:py-3.5 border-b border-slate-200/80 bg-white flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            {jobRefCode && (
              <span className="inline-flex items-center px-2.5 py-1 rounded-md bg-slate-100 border border-slate-200/80 text-[11px] font-mono font-semibold text-slate-700">
                {jobRefCode}
              </span>
            )}

            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border ${
                isPositionActive
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200/80'
                  : 'bg-slate-100 text-slate-600 border-slate-200'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  isPositionActive ? 'bg-emerald-500' : 'bg-slate-400'
                }`}
              />
              {isPositionActive ? 'Actively Hiring' : 'Position Closed'}
            </span>

            {isClosingSoon && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200/90">
                <CalendarClock size={12} />
                Closing soon
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleShare}
              className={`inline-flex items-center gap-1.5 h-9 px-2.5 sm:px-3 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                copied
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              {copied ? <Check size={14} /> : <Share2 size={14} />}
              <span className="hidden min-[380px]:inline">{copied ? 'Link Copied' : 'Copy Link'}</span>
            </button>

            {onToggleBookmark && (
              <button
                type="button"
                onClick={() => onToggleBookmark(resolvedJobId)}
                aria-pressed={isBookmarked}
                className={`inline-flex items-center gap-1.5 h-9 px-2.5 sm:px-3 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                  isBookmarked
                    ? 'bg-rose-50 text-[#D10043] border-rose-200'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-rose-50/50 hover:text-[#D10043] hover:border-rose-200'
                }`}
              >
                <Bookmark size={14} className={isBookmarked ? 'fill-[#D10043]' : ''} />
                <span>{isBookmarked ? 'Saved' : 'Save'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="Close position details drawer"
              title="Close (Esc)"
              className="h-9 w-9 inline-flex items-center justify-center rounded-lg border border-slate-200/80 text-slate-400 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Unified Scrollable Content Area (ensures full scroll space on short mobile viewports) */}
        <div
          ref={scrollBodyRef}
          className="flex-1 overflow-y-auto overscroll-contain bg-[#F8FAFC]"
        >
          {/* Executive Position Summary Header */}
          <header className="px-4 sm:px-6 py-4 sm:py-5 border-b border-slate-200/80 bg-white space-y-4">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-rose-50 text-[#D10043] border border-rose-100">
                  <Building2 size={13} />
                  {displayJob.department || 'General'}
                </span>
                {closingDateFormatted && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-slate-100 text-slate-700 border border-slate-200/80">
                    <Calendar size={12} className="text-slate-500" />
                    Applications close on {closingDateFormatted}
                  </span>
                )}
              </div>

              <h2
                id="candidate-job-drawer-title"
                className="text-xl sm:text-2xl font-bold text-slate-950 tracking-tight leading-snug break-words"
              >
                {jobTitle}
              </h2>

              {cooldown && (
                <div className="mt-2 rounded-xl border border-amber-200 bg-amber-50 p-3.5 flex items-start gap-2.5 text-amber-950">
                  <CalendarClock size={17} className="text-amber-700 shrink-0 mt-0.5" />
                  <div className="space-y-0.5 text-xs sm:text-[13px]">
                    <p className="font-semibold text-amber-950">
                      Cannot reapply within {cooldown.period_label || '3 months'}
                    </p>
                    <p className="text-amber-900 leading-relaxed">{cooldown.message}</p>
                  </div>
                </div>
              )}

              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                <span className="font-semibold text-slate-800">Mariwasa Siam Ceramics</span>
                <span className="mx-2 text-slate-300" aria-hidden="true">
                  •
                </span>
                <span>{displayJob.location || 'Sto. Tomas, Batangas'}</span>
              </p>
            </div>

            {/* 2x2 Key Facts Grid (Spacious, zero ellipsis truncation) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <DetailFact
                icon={Building2}
                label="Department"
                value={displayJob.department || 'General'}
                colorClass="text-blue-600"
                bgClass="bg-blue-50"
              />
              <DetailFact
                icon={Clock}
                label="Employment Type"
                value={displayJob.job_type || 'Full-Time'}
                colorClass="text-violet-600"
                bgClass="bg-violet-50"
              />
              <DetailFact
                icon={MapPin}
                label="Work Location"
                value={displayJob.location || 'Sto. Tomas, Batangas'}
                colorClass="text-emerald-600"
                bgClass="bg-emerald-50"
              />
              <DetailFact
                icon={Coins}
                label="Compensation"
                value={displayJob.salary_range || 'Competitive'}
                colorClass="text-[#D10043]"
                bgClass="bg-rose-50"
              />
            </div>
          </header>

          {/* Main Details Sections */}
          <div className="px-4 sm:px-6 py-4 sm:py-5 space-y-5">
          {/* Role Overview & Responsibilities */}
          <section className="rounded-xl bg-white border border-slate-200/85 p-5 shadow-2xs space-y-3.5">
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-lg bg-rose-50 text-[#D10043] border border-rose-100 flex items-center justify-center shrink-0 mt-0.5">
                <FileText size={16} />
              </div>
              <div>
                <h3 className="text-sm sm:text-base font-semibold text-slate-900">
                  Role Overview &amp; Responsibilities
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Core responsibilities and day-to-day scope for this position
                </p>
              </div>
            </div>

            <div className="pt-1 space-y-3">
              {descriptionParagraphs.length > 0 ? (
                descriptionParagraphs.map((paragraph: string, index: number) => (
                  <p
                    key={index}
                    className="text-sm text-slate-700 leading-relaxed whitespace-pre-line break-words"
                  >
                    {paragraph}
                  </p>
                ))
              ) : displayJob.description ? (
                <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line break-words">
                  {displayJob.description}
                </p>
              ) : (
                <p className="text-sm text-slate-500 leading-relaxed">
                  Mariwasa Siam Ceramics is actively recruiting for this role. Detailed responsibilities and team expectations will be covered during the screening interview.
                </p>
              )}
            </div>
          </section>

          {/* Required Skills & Competencies */}
          <section className="rounded-xl bg-white border border-slate-200/85 p-5 shadow-2xs space-y-3.5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-violet-50 text-violet-600 border border-violet-100 flex items-center justify-center shrink-0 mt-0.5">
                  <Sparkles size={16} />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-semibold text-slate-900">
                    Required Skills &amp; Competencies
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Technical and functional capabilities evaluated during application review
                  </p>
                </div>
              </div>
              {skillsArray.length > 0 && (
                <span className="shrink-0 px-2.5 py-1 rounded-md bg-slate-100 border border-slate-200/80 text-xs font-semibold text-slate-700 tabular-nums">
                  {skillsArray.length} {skillsArray.length === 1 ? 'skill' : 'skills'}
                </span>
              )}
            </div>

            {skillsArray.length > 0 ? (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {visibleSkills.map((skill: string) => (
                  <span
                    key={skill}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs sm:text-[13px] font-medium bg-slate-50 border border-slate-200/90 text-slate-800 break-words"
                  >
                    <CheckCircle2 size={13} className="text-[#D10043] shrink-0" />
                    <span>{skill}</span>
                  </span>
                ))}

                {hasExtraSkills && (
                  <button
                    type="button"
                    aria-expanded={skillsExpanded}
                    onClick={() => setSkillsExpanded((prev) => !prev)}
                    className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                      skillsExpanded
                        ? 'bg-slate-900 text-white border-slate-900 hover:bg-slate-800'
                        : 'bg-rose-50 text-[#D10043] border-rose-200 hover:bg-rose-100'
                    }`}
                  >
                    <span>
                      {skillsExpanded ? 'Show less' : `+${hiddenSkillCount} more`}
                    </span>
                    {skillsExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                  </button>
                )}
              </div>
            ) : (
              <p className="text-sm text-slate-600 leading-relaxed pt-1">
                {(typeof displayJob.skills_requirements === 'string'
                  ? displayJob.skills_requirements
                  : '') || 'Standard professional qualifications for this discipline apply.'}
              </p>
            )}
          </section>

          {/* Qualifications & Credentials */}
          <section className="rounded-xl bg-white border border-slate-200/85 p-5 shadow-2xs space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 border border-blue-100 flex items-center justify-center shrink-0 mt-0.5">
                <GraduationCap size={16} />
              </div>
              <div>
                <h3 className="text-sm sm:text-base font-semibold text-slate-900">
                  Qualifications &amp; Credentials
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Experience, education, and licensing expectations for applicants
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 pt-1">
              <div className="rounded-xl bg-slate-50/85 border border-slate-200/80 p-4 flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-amber-50 text-amber-600 border border-amber-200/70 flex items-center justify-center shrink-0 mt-0.5">
                  <Briefcase size={15} />
                </div>
                <div className="min-w-0 flex-1">
                  <h4 className="text-xs font-semibold text-slate-500">
                    Experience Requirement
                  </h4>
                  <p className="text-sm font-medium text-slate-900 mt-1 leading-relaxed break-words">
                    {isNoValueRequirement(displayJob.experience_requirements)
                      ? 'Not required — open to qualified applicants of all experience levels'
                      : displayJob.experience_requirements}
                  </p>
                </div>
              </div>

              <div className="rounded-xl bg-slate-50/85 border border-slate-200/80 p-4 flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 border border-blue-200/70 flex items-center justify-center shrink-0 mt-0.5">
                  <GraduationCap size={15} />
                </div>
                <div className="min-w-0 flex-1">
                  <h4 className="text-xs font-semibold text-slate-500">
                    Educational Background
                  </h4>
                  <p className="text-sm font-medium text-slate-900 mt-1 leading-relaxed break-words">
                    {isNoValueRequirement(displayJob.education_requirements)
                      ? 'Not required'
                      : displayJob.education_requirements}
                  </p>
                </div>
              </div>

              <div className="rounded-xl bg-slate-50/85 border border-slate-200/80 p-4 flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 border border-emerald-200/70 flex items-center justify-center shrink-0 mt-0.5">
                  <Award size={15} />
                </div>
                <div className="min-w-0 flex-1">
                  <h4 className="text-xs font-semibold text-slate-500">
                    Certifications &amp; Licenses
                  </h4>
                  <p className="text-sm font-medium text-slate-900 mt-1 leading-relaxed break-words">
                    {isNoValueRequirement(displayJob.certifications_requirements)
                      ? 'Not required'
                      : displayJob.certifications_requirements}
                  </p>
                </div>
              </div>
            </div>
          </section>

          {/* About Mariwasa Callout */}
          <section className="rounded-xl bg-slate-900 text-white p-5 sm:p-6 relative overflow-hidden">
            <div className="absolute -right-8 -bottom-8 w-36 h-36 bg-[#D10043]/20 rounded-full blur-2xl pointer-events-none" />
            <div className="relative z-10 space-y-2">
              <span className="inline-block text-xs font-semibold text-rose-300">
                About Mariwasa Siam Ceramics
              </span>
              <h4 className="text-base sm:text-lg font-semibold tracking-tight leading-snug">
                Build a Long-Term Career with an Industry Leader
              </h4>
              <p className="text-slate-300 text-xs sm:text-sm leading-relaxed">
                Founded in 1963, Mariwasa is a premier ceramic tile manufacturer in the Philippines. Join a collaborative workforce supported by comprehensive health benefits, performance incentives, and structured career growth programs.
              </p>
            </div>
          </section>
          </div>
        </div>

        {/* Sticky Drawer Action Footer */}
        <footer className="shrink-0 px-4 sm:px-6 py-3.5 sm:py-4 border-t border-slate-200/80 bg-white flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-2.5 sm:gap-3">
          <div className="flex items-center justify-between sm:justify-start gap-3">
            <button
              type="button"
              onClick={onClose}
              className="w-full sm:w-auto px-4 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
            >
              Close
            </button>
            <span className="text-xs text-slate-500 hidden md:inline">
              {!isPositionActive
                ? 'This role is no longer accepting applications'
                : cooldown
                  ? cooldownEligibleFormatted
                    ? `Eligible to reapply starting ${cooldownEligibleFormatted}`
                    : `${cooldown.period_label || '3-month'} reapplication waiting period active`
                  : closingDateFormatted
                    ? `Accepting applications until ${closingDateFormatted}`
                    : 'Currently accepting applications'}
            </span>
          </div>

          <button
            type="button"
            onClick={() => onApply(resolvedJobId)}
            disabled={!isPositionActive}
            className={`px-6 py-2.5 rounded-lg font-semibold text-xs sm:text-sm flex items-center justify-center gap-2 transition-colors ${
              !isPositionActive
                ? 'bg-slate-200 text-slate-400 cursor-not-allowed'
                : cooldown
                  ? 'bg-amber-50 text-amber-900 border border-amber-300 hover:bg-amber-100 cursor-pointer'
                  : 'bg-[#D10043] text-white hover:bg-[#b00038] shadow-sm cursor-pointer'
            }`}
          >
            {!isPositionActive ? (
              <span>This position is closed</span>
            ) : cooldown ? (
              <>
                <Clock size={15} />
                <span>Cannot Reapply Yet</span>
              </>
            ) : (
              <>
                <span>Apply for this Position</span>
                <ArrowRight size={15} />
              </>
            )}
          </button>
        </footer>
      </aside>
    </div>,
    document.body
  );
};

export default CandidateJobDetailsModal;
