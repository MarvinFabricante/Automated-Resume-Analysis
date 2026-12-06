import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Bookmark,
  Building2,
  Calendar,
  CalendarClock,
  ChevronDown,
  ChevronUp,
  Clock,
  Coins,
  FileText,
  MapPin,
} from 'lucide-react';

import { ReapplicationCooldownInfo } from '../../types';

export interface JobOfferingItem {
  id: string | number;
  job_id?: string;
  title?: string;
  job_title?: string;
  department?: string;
  location?: string;
  job_type?: string;
  salary_range?: string;
  description?: string;
  skills_requirements?: string | string[];
  education_requirements?: string;
  certifications_requirements?: string;
  experience_requirements?: string;
  is_active?: boolean;
  status?: string;
  closing_at?: string | null;
  closing_soon?: boolean;
  reapplication_cooldown?: ReapplicationCooldownInfo | null;
}

interface JobOfferingCardProps<T extends JobOfferingItem> {
  job: T;
  layout?: 'grid' | 'list';
  isBookmarked: boolean;
  onToggleBookmark: (jobId: string | number) => void;
  onOpenDetails: (job: T) => void;
  onApply: (jobId: string | number) => void;
  maxDescriptionChars?: number;
  initialSkillCount?: number;
}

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

const parseUniqueSkills = (raw?: string | string[]): string[] => {
  const list =
    typeof raw === 'string'
      ? raw
          .split(/[,;\n•]+/)
          .map((s) => s.trim())
          .filter(Boolean)
      : Array.isArray(raw)
        ? raw.map((s) => String(s || '').trim()).filter(Boolean)
        : [];

  const seen = new Set<string>();
  const unique: string[] = [];
  for (const item of list) {
    const key = item.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(item);
    }
  }
  return unique;
};

/**
 * Builds a clean word-boundary preview without appending trailing ellipsis ("...").
 * When the text exceeds maxChars, callers display an explicit "See more" toggle instead.
 */
const buildWordBoundaryPreview = (
  rawText: string,
  maxChars: number
): { preview: string; isLong: boolean } => {
  const normalized = rawText.replace(/\s+/g, ' ').trim();
  if (!normalized || normalized.length <= maxChars) {
    return { preview: normalized, isLong: false };
  }

  const candidate = normalized.slice(0, maxChars);
  const lastSpace = candidate.lastIndexOf(' ');
  const cut = lastSpace > Math.floor(maxChars * 0.55) ? candidate.slice(0, lastSpace) : candidate;
  const cleaned = cut.replace(/[,;:\-–—.\s]+$/, '').trim();

  return {
    preview: cleaned || candidate.trim(),
    isLong: true,
  };
};

function JobOfferingCard<T extends JobOfferingItem>({
  job,
  layout = 'grid',
  isBookmarked,
  onToggleBookmark,
  onOpenDetails,
  onApply,
  maxDescriptionChars,
  initialSkillCount,
}: JobOfferingCardProps<T>) {
  const [isDescExpanded, setIsDescExpanded] = useState(false);
  const [isSkillsExpanded, setIsSkillsExpanded] = useState(false);

  const resolvedId = job.id ?? job.job_id ?? '';
  const jobTitle = job.title || job.job_title || 'Open Position';
  const department = job.department || 'General';
  const location = job.location || 'Sto. Tomas, Batangas';
  const jobType = job.job_type || 'Full-Time';
  const salaryRange = job.salary_range || 'Competitive';
  const isPositionActive =
    job.is_active !== false && String(job.status || 'ACTIVE').toUpperCase() === 'ACTIVE';
  const closingDateFormatted = formatClosingDate(job.closing_at);
  const isClosingSoon = Boolean(job.closing_soon) && isPositionActive;
  const cooldown = job.reapplication_cooldown?.blocked ? job.reapplication_cooldown : null;
  const cooldownEligibleFormatted = formatClosingDate(cooldown?.eligible_at);

  const skills = useMemo(
    () => parseUniqueSkills(job.skills_requirements),
    [job.skills_requirements]
  );

  const fullDescription = useMemo(() => {
    const desc = (job.description || '').trim();
    if (desc) return desc;
    return 'Mariwasa Siam Ceramics invites qualified applicants to review full role scope and submit an application.';
  }, [job.description]);

  const charLimit = maxDescriptionChars ?? (layout === 'list' ? 210 : 145);
  const skillLimit = initialSkillCount ?? (layout === 'list' ? 4 : 3);

  const { preview: descriptionPreview, isLong: isDescriptionLong } = useMemo(
    () => buildWordBoundaryPreview(fullDescription, charLimit),
    [fullDescription, charLimit]
  );

  const hasMoreSkills = skills.length > skillLimit;
  const visibleSkills = isSkillsExpanded ? skills : skills.slice(0, skillLimit);
  const hiddenSkillsCount = Math.max(0, skills.length - skillLimit);

  const handleCardClick = (e: React.MouseEvent<HTMLElement>) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, a')) return;
    if (typeof window !== 'undefined' && window.getSelection()?.toString()) return;
    onOpenDetails(job);
  };

  if (layout === 'list') {
    return (
      <article
        onClick={handleCardClick}
        className="group bg-white rounded-2xl p-4 sm:p-6 border border-slate-200/90 hover:border-slate-300 hover:shadow-[0_10px_28px_-14px_rgba(15,23,42,0.14)] transition-all duration-200 flex flex-col xl:flex-row xl:items-start justify-between gap-5 cursor-pointer"
      >
        {/* Left & Center Content */}
        <div className="flex-1 min-w-0 space-y-4">
          {/* Status & Department Header */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-rose-50 text-[#D10043] border border-rose-100">
              <Building2 size={12} className="shrink-0" />
              <span>{department}</span>
            </span>

            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border ${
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
              <span>{isPositionActive ? 'Hiring Now' : 'Closed'}</span>
            </span>

            {isClosingSoon && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200/90">
                <CalendarClock size={12} className="shrink-0" />
                <span>Closing soon</span>
              </span>
            )}

            {cooldown && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-50 text-amber-900 border border-amber-200/90">
                <Clock size={12} className="shrink-0 text-amber-700" />
                <span>
                  {cooldownEligibleFormatted
                    ? `Reapply after ${cooldownEligibleFormatted}`
                    : `${cooldown.period_label || '3-month'} waiting period`}
                </span>
              </span>
            )}
          </div>

          {cooldown && (
            <p className="text-xs text-amber-900 bg-amber-50/90 border border-amber-200/80 rounded-xl px-3 py-2 leading-relaxed">
              Previously not selected — you cannot reapply for this position within{' '}
              <strong>{cooldown.period_label || '3 months'}</strong>
              {cooldownEligibleFormatted ? ` (eligible starting ${cooldownEligibleFormatted}).` : '.'}
            </p>
          )}

          {/* Role Title */}
          <div>
            <h3 className="text-base sm:text-lg font-semibold text-slate-950 group-hover:text-[#D10043] transition-colors leading-snug tracking-tight break-words">
              {jobTitle}
            </h3>
          </div>

          {/* Structured Key Facts Row */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2.5">
            <div className="rounded-xl bg-slate-50/90 border border-slate-200/75 px-3 py-2">
              <span className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
                <MapPin size={12} className="text-slate-400 shrink-0" />
                <span>Work Location</span>
              </span>
              <span className="block text-xs font-semibold text-slate-800 mt-0.5 leading-snug break-words">
                {location}
              </span>
            </div>

            <div className="rounded-xl bg-slate-50/90 border border-slate-200/75 px-3 py-2">
              <span className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
                <Clock size={12} className="text-slate-400 shrink-0" />
                <span>Employment Type</span>
              </span>
              <span className="block text-xs font-semibold text-slate-800 mt-0.5 leading-snug break-words">
                {jobType}
              </span>
            </div>

            <div className="rounded-xl bg-slate-50/90 border border-slate-200/75 px-3 py-2">
              <span className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
                <Coins size={12} className="text-amber-500 shrink-0" />
                <span>Compensation</span>
              </span>
              <span className="block text-xs font-semibold text-slate-800 mt-0.5 leading-snug break-words">
                {salaryRange}
              </span>
            </div>

            <div className="rounded-xl bg-slate-50/90 border border-slate-200/75 px-3 py-2">
              <span className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
                <Calendar size={12} className="text-slate-400 shrink-0" />
                <span>Closing Date</span>
              </span>
              <span className="block text-xs font-semibold text-slate-800 mt-0.5 leading-snug break-words">
                {closingDateFormatted || 'Open until filled'}
              </span>
            </div>
          </div>

          {/* Role Summary with inline See more / Show less */}
          <div className="space-y-1">
            <span className="block text-[11px] font-semibold text-slate-500">
              Role Summary
            </span>
            <p className="text-slate-600 text-xs sm:text-sm leading-relaxed break-words whitespace-pre-line">
              {isDescExpanded || !isDescriptionLong ? fullDescription : descriptionPreview}
              {isDescriptionLong && (
                <button
                  type="button"
                  aria-expanded={isDescExpanded}
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsDescExpanded((prev) => !prev);
                  }}
                  className="inline-flex items-center gap-0.5 ml-1.5 text-xs font-semibold text-[#D10043] hover:text-[#9e0033] underline decoration-[#D10043]/35 underline-offset-2 hover:decoration-[#D10043] transition-colors cursor-pointer align-baseline"
                >
                  <span>{isDescExpanded ? 'Show less' : 'See more'}</span>
                  {isDescExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                </button>
              )}
            </p>
          </div>

          {/* Expandable Required Skills */}
          {skills.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-semibold text-slate-500">
                  Required Skills
                </span>
                <span className="text-[11px] font-medium text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded tabular-nums">
                  {skills.length}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {visibleSkills.map((skill) => (
                  <span
                    key={skill}
                    className="px-2.5 py-1 rounded-lg text-xs font-medium bg-slate-50 border border-slate-200/90 text-slate-700 break-words"
                  >
                    {skill}
                  </span>
                ))}
                {hasMoreSkills && (
                  <button
                    type="button"
                    aria-expanded={isSkillsExpanded}
                    onClick={(e) => {
                      e.stopPropagation();
                      setIsSkillsExpanded((prev) => !prev);
                    }}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                      isSkillsExpanded
                        ? 'bg-slate-900 text-white border-slate-900 hover:bg-slate-800'
                        : 'bg-rose-50 text-[#D10043] border-rose-200 hover:bg-rose-100'
                    }`}
                  >
                    <span>
                      {isSkillsExpanded ? 'Show less' : `+${hiddenSkillsCount} more`}
                    </span>
                    {isSkillsExpanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Right Action Rail */}
        <div className="grid grid-cols-1 min-[380px]:grid-cols-2 sm:flex sm:flex-nowrap xl:flex-col items-stretch justify-end gap-2.5 shrink-0 xl:w-[196px] pt-4 xl:pt-0 border-t xl:border-t-0 xl:border-l border-slate-200/80 xl:pl-5">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onApply(resolvedId);
            }}
            disabled={!isPositionActive}
            className={`sm:flex-1 xl:flex-none px-4 py-2.5 rounded-xl font-semibold text-xs sm:text-sm flex items-center justify-center gap-1.5 transition-colors ${
              !isPositionActive
                ? 'bg-slate-100 text-slate-400 cursor-not-allowed'
                : cooldown
                  ? 'bg-amber-50 text-amber-900 border border-amber-300 hover:bg-amber-100 cursor-pointer'
                  : 'bg-[#D10043] text-white hover:bg-[#b00038] shadow-2xs cursor-pointer'
            }`}
          >
            {!isPositionActive ? (
              <span>Position Closed</span>
            ) : cooldown ? (
              <>
                <Clock size={14} />
                <span>Cannot Reapply Yet</span>
              </>
            ) : (
              <>
                <span>Apply Now</span>
                <ArrowRight size={14} />
              </>
            )}
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpenDetails(job);
            }}
            className="sm:flex-1 xl:flex-none px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-semibold text-xs sm:text-sm flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            <FileText size={14} className="text-slate-500" />
            <span>View Details</span>
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleBookmark(resolvedId);
            }}
            aria-pressed={isBookmarked}
            aria-label={isBookmarked ? 'Remove saved position' : 'Save position'}
            className={`min-[380px]:col-span-2 sm:col-span-1 px-3.5 py-2.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
              isBookmarked
                ? 'bg-rose-50 text-[#D10043] border-rose-200'
                : 'bg-white text-slate-600 hover:text-[#D10043] hover:bg-rose-50/50 border-slate-200 hover:border-rose-200'
            }`}
          >
            <Bookmark size={14} className={isBookmarked ? 'fill-[#D10043]' : ''} />
            <span>{isBookmarked ? 'Saved' : 'Save Position'}</span>
          </button>
        </div>
      </article>
    );
  }

  /* GRID VIEW CARD */
  return (
    <article
      onClick={handleCardClick}
      className="group bg-white rounded-2xl p-4 sm:p-6 border border-slate-200/90 hover:border-slate-300 hover:shadow-[0_12px_30px_-14px_rgba(15,23,42,0.14)] transition-all duration-200 flex flex-col h-full cursor-pointer text-left"
    >
      {/* Top Row: Department, Status, Bookmark */}
      <div className="flex items-start justify-between gap-3 mb-3.5">
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-rose-50 text-[#D10043] border border-rose-100">
            <Building2 size={12} className="shrink-0" />
            <span>{department}</span>
          </span>

          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border ${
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
            <span>{isPositionActive ? 'Hiring Now' : 'Closed'}</span>
          </span>

          {isClosingSoon && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200/90">
              <CalendarClock size={12} className="shrink-0" />
              <span>Closing soon</span>
            </span>
          )}

          {cooldown && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-50 text-amber-900 border border-amber-200/90">
              <Clock size={12} className="shrink-0 text-amber-700" />
              <span>
                {cooldownEligibleFormatted
                  ? `Reapply ${cooldownEligibleFormatted}`
                  : '3-month cooldown'}
              </span>
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleBookmark(resolvedId);
          }}
          aria-pressed={isBookmarked}
          aria-label={isBookmarked ? 'Remove saved position' : 'Save position'}
          title={isBookmarked ? 'Remove from Saved Positions' : 'Save Position'}
          className={`p-2 rounded-xl border transition-colors cursor-pointer shrink-0 ${
            isBookmarked
              ? 'bg-rose-50 text-[#D10043] border-rose-200'
              : 'bg-white text-slate-400 hover:text-[#D10043] hover:bg-rose-50/50 border-slate-200 hover:border-rose-200'
          }`}
        >
          <Bookmark size={16} className={isBookmarked ? 'fill-[#D10043]' : ''} />
        </button>
      </div>

      {/* Full Job Title (No ellipsis truncation) */}
      <h3 className="text-[16px] sm:text-[17px] font-semibold text-slate-950 group-hover:text-[#D10043] transition-colors leading-snug tracking-tight break-words mb-4">
        {jobTitle}
      </h3>

      {/* 2x2 Key Role Details Grid */}
      <div className="rounded-xl bg-slate-50/90 border border-slate-200/75 p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-3 mb-4">
        <div className="min-w-0">
          <span className="flex items-center gap-1 text-[11px] font-medium text-slate-500">
            <MapPin size={11} className="text-slate-400 shrink-0" />
            <span>Work Location</span>
          </span>
          <span className="block text-xs font-semibold text-slate-800 mt-0.5 leading-snug break-words">
            {location}
          </span>
        </div>

        <div className="min-w-0">
          <span className="flex items-center gap-1 text-[11px] font-medium text-slate-500">
            <Clock size={11} className="text-slate-400 shrink-0" />
            <span>Employment Type</span>
          </span>
          <span className="block text-xs font-semibold text-slate-800 mt-0.5 leading-snug break-words">
            {jobType}
          </span>
        </div>

        <div className="min-w-0">
          <span className="flex items-center gap-1 text-[11px] font-medium text-slate-500">
            <Coins size={11} className="text-amber-500 shrink-0" />
            <span>Compensation</span>
          </span>
          <span className="block text-xs font-semibold text-slate-800 mt-0.5 leading-snug break-words">
            {salaryRange}
          </span>
        </div>

        <div className="min-w-0">
          <span className="flex items-center gap-1 text-[11px] font-medium text-slate-500">
            <Calendar size={11} className="text-slate-400 shrink-0" />
            <span>Closing Date</span>
          </span>
          <span className="block text-xs font-semibold text-slate-800 mt-0.5 leading-snug break-words">
            {closingDateFormatted || 'Open until filled'}
          </span>
        </div>
      </div>

      {/* Role Summary with inline See more / Show less */}
      <div className="space-y-1.5 mb-4">
        <span className="block text-[11px] font-semibold text-slate-500">
          Role Summary
        </span>
        <p className="text-slate-600 text-xs sm:text-[13px] leading-relaxed break-words whitespace-pre-line">
          {isDescExpanded || !isDescriptionLong ? fullDescription : descriptionPreview}
          {isDescriptionLong && (
            <button
              type="button"
              aria-expanded={isDescExpanded}
              onClick={(e) => {
                e.stopPropagation();
                setIsDescExpanded((prev) => !prev);
              }}
              className="inline-flex items-center gap-0.5 ml-1.5 text-xs font-semibold text-[#D10043] hover:text-[#9e0033] underline decoration-[#D10043]/35 underline-offset-2 hover:decoration-[#D10043] transition-colors cursor-pointer align-baseline"
            >
              <span>{isDescExpanded ? 'Show less' : 'See more'}</span>
              {isDescExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
            </button>
          )}
        </p>
      </div>

      {/* Expandable Required Skills */}
      {skills.length > 0 && (
        <div className="space-y-2 mb-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-slate-500">
              Required Skills
            </span>
            <span className="text-[11px] font-medium text-slate-500 tabular-nums">
              {skills.length} {skills.length === 1 ? 'skill' : 'skills'}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {visibleSkills.map((skill) => (
              <span
                key={skill}
                className="px-2.5 py-1 rounded-lg text-xs font-medium bg-slate-50 border border-slate-200/90 text-slate-700 break-words"
              >
                {skill}
              </span>
            ))}
            {hasMoreSkills && (
              <button
                type="button"
                aria-expanded={isSkillsExpanded}
                onClick={(e) => {
                  e.stopPropagation();
                  setIsSkillsExpanded((prev) => !prev);
                }}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                  isSkillsExpanded
                    ? 'bg-slate-900 text-white border-slate-900 hover:bg-slate-800'
                    : 'bg-rose-50 text-[#D10043] border-rose-200 hover:bg-rose-100'
                }`}
              >
                <span>
                  {isSkillsExpanded ? 'Show less' : `+${hiddenSkillsCount} more`}
                </span>
                {isSkillsExpanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
              </button>
            )}
          </div>
        </div>
      )}

      {cooldown && (
        <p className="text-xs text-amber-900 bg-amber-50/90 border border-amber-200/80 rounded-xl px-3 py-2 mb-4 leading-relaxed">
          Previously not selected — you cannot reapply for this position within{' '}
          <strong>{cooldown.period_label || '3 months'}</strong>
          {cooldownEligibleFormatted ? ` (eligible starting ${cooldownEligibleFormatted}).` : '.'}
        </p>
      )}

      {/* Action Footer pinned cleanly to card bottom */}
      <div className="mt-auto pt-4 border-t border-slate-200/80 grid grid-cols-1 min-[380px]:grid-cols-2 sm:flex items-center gap-2.5">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onOpenDetails(job);
          }}
          className="sm:flex-1 py-2.5 px-3.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-semibold text-xs sm:text-[13px] flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
        >
          <FileText size={14} className="text-slate-500 shrink-0" />
          <span>View Details</span>
        </button>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onApply(resolvedId);
          }}
          disabled={!isPositionActive}
          className={`sm:flex-1 py-2.5 px-3.5 rounded-xl font-semibold text-xs sm:text-[13px] flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
            !isPositionActive
              ? 'bg-slate-100 text-slate-400 cursor-not-allowed'
              : cooldown
                ? 'bg-amber-50 text-amber-900 border border-amber-300 hover:bg-amber-100 cursor-pointer'
                : 'bg-[#D10043] text-white hover:bg-[#b00038] shadow-2xs cursor-pointer'
          }`}
        >
          {!isPositionActive ? (
            <span>Closed</span>
          ) : cooldown ? (
            <>
              <Clock size={14} className="shrink-0" />
              <span>Cannot Reapply Yet</span>
            </>
          ) : (
            <>
              <span>Apply Now</span>
              <ArrowRight size={14} className="shrink-0" />
            </>
          )}
        </button>
      </div>
    </article>
  );
}

export default JobOfferingCard;
