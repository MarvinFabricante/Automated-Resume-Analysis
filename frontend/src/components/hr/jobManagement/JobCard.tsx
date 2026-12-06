import React, { useMemo, useState } from 'react';
import {
  Building2,
  MapPin,
  Eye,
  Edit3,
  Archive,
  ArchiveRestore,
  Trash2,
  Clock,
  Sliders,
  Users,
  Wallet,
  Calendar,
  Lock,
  Play,
  ChevronDown,
  ChevronUp,
  FileCheck2,
  CalendarClock,
  ChevronRight,
} from 'lucide-react';
import { Job, DEFAULT_JOB_SCORING_WEIGHTS } from '../../../types';
import {
  WEIGHT_FIELDS,
  areWeightsEqual,
  formatPrioritySummary,
} from '../../modals/hr/JobScoringWeightsEditor';
import { formatClosedReasonLabel } from '../../../utils/phase5JobAutoCloseHelpers';

interface JobCardProps {
  job: Job;
  onEdit: (job: Job) => void;
  onView: (job: Job) => void;
  onViewApplicants?: (job: Job) => void;
  onCloseJob?: (jobId: string | number | undefined, title: string) => void;
  onReopenJob?: (jobId: string | number | undefined, title: string) => void;
  onPublishJob?: (jobId: string | number | undefined, title: string) => void;
  onArchive: (jobId: string | number | undefined, title: string) => void;
  onUnarchive: (jobId: string | number | undefined, title: string) => void;
  onDelete: (jobId: string | number | undefined, title: string) => void;
}

const INITIAL_VISIBLE_SKILLS = 6;

const formatShortDate = (dateStr?: string | null): string | null => {
  if (!dateStr) return null;
  const parsed = new Date(dateStr);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
};

const JobCard: React.FC<JobCardProps> = ({
  job,
  onEdit,
  onView,
  onViewApplicants,
  onCloseJob,
  onReopenJob,
  onPublishJob,
  onArchive,
  onUnarchive,
  onDelete,
}) => {
  const [skillsExpanded, setSkillsExpanded] = useState<boolean>(false);

  const lifecycleStatus = (job.status || (job.is_active ? 'ACTIVE' : 'ARCHIVED')).toUpperCase();
  const statusBadge =
    lifecycleStatus === 'ACTIVE'
      ? {
          label: 'Active',
          cls: 'bg-emerald-50 text-emerald-700 border-emerald-200/80',
          dot: 'bg-emerald-500',
          accent: 'bg-[#D10043]',
        }
      : lifecycleStatus === 'CLOSED'
        ? {
            label: 'Closed',
            cls: 'bg-amber-50 text-amber-800 border-amber-200/90',
            dot: 'bg-amber-500',
            accent: 'bg-amber-400',
          }
        : lifecycleStatus === 'DRAFT'
          ? {
              label: 'Draft',
              cls: 'bg-blue-50 text-blue-700 border-blue-200/80',
              dot: 'bg-blue-500',
              accent: 'bg-blue-500',
            }
          : {
              label: 'Archived',
              cls: 'bg-slate-100 text-slate-600 border-slate-200',
              dot: 'bg-slate-400',
              accent: 'bg-slate-300',
            };

  const skillsArray = useMemo(() => {
    const raw =
      typeof job.skills_requirements === 'string'
        ? job.skills_requirements.split(',')
        : Array.isArray(job.skills_requirements)
          ? job.skills_requirements
          : [];
    const seen = new Set<string>();
    const cleaned: string[] = [];
    for (const item of raw) {
      const s = String(item || '').trim();
      if (!s) continue;
      const key = s.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        cleaned.push(s);
      }
    }
    return cleaned;
  }, [job.skills_requirements]);

  const hasExtraSkills = skillsArray.length > INITIAL_VISIBLE_SKILLS;
  const visibleSkills = skillsExpanded
    ? skillsArray
    : skillsArray.slice(0, INITIAL_VISIBLE_SKILLS);
  const hiddenSkillsCount = Math.max(0, skillsArray.length - INITIAL_VISIBLE_SKILLS);

  const jobTitle = job.job_title || job.title || 'Untitled Position';
  const jobId = job.job_id || String(job.id);
  const jobType = job.job_type || job.employment_type;
  const applicantCount = Number(job.applicant_count ?? 0);
  const maxApps = job.max_applications ? Number(job.max_applications) : null;
  const capPercent =
    maxApps && maxApps > 0 ? Math.min(100, Math.round((applicantCount / maxApps) * 100)) : null;

  const postedDate = formatShortDate(job.created_at);
  const closingDate = formatShortDate(job.closing_at);
  const closedReason = lifecycleStatus === 'CLOSED' ? formatClosedReasonLabel(job.closed_reason) : null;

  const activeWeights = job.scoring_weights || DEFAULT_JOB_SCORING_WEIGHTS;
  const isCustomWeights = Boolean(
    job.scoring_weights && !areWeightsEqual(job.scoring_weights, DEFAULT_JOB_SCORING_WEIGHTS)
  );
  const weightsTooltip = WEIGHT_FIELDS.map(
    (f) => `${f.shortLabel}: ${Math.round((activeWeights[f.key] ?? 0) * 100)}%`
  ).join(' · ');

  return (
    <article
      data-testid="job-offer-card"
      className={`relative rounded-2xl border transition-all duration-200 overflow-hidden group ${
        lifecycleStatus === 'ARCHIVED'
          ? 'bg-slate-50/70 border-slate-200/80 hover:border-slate-300'
          : 'bg-white border-slate-200/85 shadow-[0_1px_3px_rgba(15,23,42,0.04)] hover:border-slate-300 hover:shadow-[0_10px_24px_-12px_rgba(15,23,42,0.12)]'
      }`}
    >
      {/* Subtle Top Status Accent Line on Hover */}
      <div
        className={`absolute inset-x-0 top-0 h-[2.5px] opacity-0 group-hover:opacity-100 transition-opacity duration-200 ${statusBadge.accent}`}
      />

      {/* Main Card Body */}
      <div className="p-4 sm:p-6 space-y-4 sm:space-y-5">
        {/* Band 1: Position Identity & Metadata (Left) + Applicant Volume Card (Right) */}
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="min-w-0 flex-1 space-y-2.5">
            {/* Eyebrow Metadata Badges */}
            <div className="flex flex-wrap items-center gap-2">
              {jobId && (
                <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-mono font-semibold bg-slate-100 text-slate-600 border border-slate-200/70">
                  {jobId}
                </span>
              )}

              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold border whitespace-nowrap ${statusBadge.cls}`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${statusBadge.dot}`} />
                <span>{statusBadge.label}</span>
              </span>

              {closedReason && (
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-amber-50/70 text-amber-700 border border-amber-200/70">
                  {closedReason}
                </span>
              )}

              {job.require_resume_upload && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-50 text-[#D10043] border border-rose-200/80 whitespace-nowrap">
                  <FileCheck2 size={12} className="shrink-0" />
                  <span>Resume/CV Required</span>
                </span>
              )}

              {closingDate && lifecycleStatus !== 'ARCHIVED' && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-100/80 text-slate-600 border border-slate-200/70 whitespace-nowrap">
                  <CalendarClock size={12} className="text-slate-400 shrink-0" />
                  <span>Closes {closingDate}</span>
                </span>
              )}
            </div>

            {/* Position Title */}
            <div>
              <button
                type="button"
                onClick={() => onView(job)}
                className="text-left text-lg sm:text-[19px] font-semibold text-slate-950 group-hover:text-[#D10043] transition-colors tracking-tight leading-snug break-words cursor-pointer"
              >
                {jobTitle}
              </button>
            </div>

            {/* Clean Structured Key Metadata */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs sm:text-[13px] text-slate-600">
              {job.department && (
                <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                  <Building2 size={14} className="text-slate-400 shrink-0" />
                  <span>{job.department}</span>
                </span>
              )}
              {job.location && (
                <span className="inline-flex items-center gap-1.5">
                  <MapPin size={14} className="text-slate-400 shrink-0" />
                  <span>{job.location}</span>
                </span>
              )}
              {jobType && (
                <span className="inline-flex items-center gap-1.5">
                  <Clock size={14} className="text-slate-400 shrink-0" />
                  <span>{jobType}</span>
                </span>
              )}
              {job.salary_range && (
                <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900">
                  <Wallet size={14} className="text-[#D10043] shrink-0" />
                  <span>{job.salary_range}</span>
                </span>
              )}
              {postedDate && (
                <span className="inline-flex items-center gap-1.5 text-slate-500">
                  <Calendar size={13} className="text-slate-400 shrink-0" />
                  <span>Posted {postedDate}</span>
                </span>
              )}
            </div>
          </div>

          {/* Right Metric Card: Clickable Applicants & Optional Cap Bar */}
          <button
            type="button"
            onClick={() => onViewApplicants?.(job)}
            aria-label={`View ${applicantCount} ${applicantCount === 1 ? 'applicant' : 'applicants'} for ${jobTitle}`}
            title={`Click to view applicants who applied to ${jobTitle}`}
            className="text-left flex flex-wrap sm:flex-row lg:flex-col items-center lg:items-stretch justify-between gap-2.5 sm:gap-3 px-4 py-3 rounded-xl bg-slate-50/90 border border-slate-200/80 hover:border-rose-300 hover:bg-rose-50/40 focus:outline-none focus:ring-2 focus:ring-[#D10043]/25 transition-all w-full lg:w-auto lg:min-w-[176px] shrink-0 cursor-pointer group/applicants"
          >
            <div className="flex items-center justify-between gap-2.5 lg:w-full">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 group-hover/applicants:text-[#D10043] transition-colors">
                Applicants
              </span>
              <Users
                size={14}
                className="text-slate-400 group-hover/applicants:text-[#D10043] transition-colors shrink-0"
              />
            </div>
            <div className="flex items-baseline gap-1.5 lg:mt-0.5">
              <span className="text-2xl font-bold text-slate-950 group-hover/applicants:text-[#D10043] transition-colors tabular-nums leading-none">
                {applicantCount.toLocaleString()}
              </span>
              {maxApps ? (
                <span className="text-xs font-semibold text-slate-500 tabular-nums">
                  / {maxApps.toLocaleString()} cap
                </span>
              ) : (
                <span className="text-xs font-medium text-slate-500">submitted</span>
              )}
            </div>
            {capPercent !== null && (
              <div className="w-24 lg:w-full space-y-1">
                <div className="h-1.5 w-full bg-slate-200/80 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${
                      capPercent >= 90
                        ? 'bg-[#D10043]'
                        : capPercent >= 70
                          ? 'bg-amber-500'
                          : 'bg-emerald-500'
                    }`}
                    style={{ width: `${capPercent}%` }}
                  />
                </div>
                <div className="text-[10px] font-semibold text-slate-500 tabular-nums">
                  {capPercent}% of limit
                </div>
              </div>
            )}
            <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#D10043] group-hover/applicants:underline">
              <span>View applicants</span>
              <ChevronRight size={12} className="group-hover/applicants:translate-x-0.5 transition-transform" />
            </span>
          </button>
        </div>

        {/* Band 2: Required Skills (Expandable) + Matching Priorities */}
        <div className="pt-4 border-t border-slate-100 flex flex-col xl:flex-row xl:items-start justify-between gap-4">
          {/* Required Skills Section */}
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Required Skills
              </span>
              {skillsArray.length > 0 && (
                <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-600 tabular-nums">
                  {skillsArray.length}
                </span>
              )}
            </div>

            {skillsArray.length > 0 ? (
              <div
                className={`transition-all ${
                  skillsExpanded
                    ? 'p-3 rounded-xl bg-slate-50/90 border border-slate-200/75'
                    : ''
                }`}
              >
                <div
                  className={`flex flex-wrap items-center gap-1.5 ${
                    skillsExpanded && skillsArray.length > 18
                      ? 'max-h-44 overflow-y-auto pr-1'
                      : ''
                  }`}
                >
                  {visibleSkills.map((skill: string, idx: number) => (
                    <span
                      key={`${skill}-${idx}`}
                      className={`px-2.5 py-1 rounded-lg text-xs font-medium leading-snug ${
                        skillsExpanded
                          ? 'bg-white text-slate-700 border border-slate-200/80'
                          : 'bg-slate-100/85 text-slate-700'
                      }`}
                    >
                      {skill}
                    </span>
                  ))}

                  {hasExtraSkills && (
                    <button
                      type="button"
                      data-testid="toggle-job-skills"
                      aria-expanded={skillsExpanded}
                      onClick={() => setSkillsExpanded((prev) => !prev)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold text-[#D10043] bg-rose-50 hover:bg-rose-100 border border-rose-200/80 transition-colors cursor-pointer shrink-0"
                    >
                      {skillsExpanded ? (
                        <>
                          <span>Show less</span>
                          <ChevronUp size={13} />
                        </>
                      ) : (
                        <>
                          <span>+{hiddenSkillsCount} more</span>
                          <ChevronDown size={13} />
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-400">No specific required skills listed yet.</p>
            )}
          </div>

          {/* Matching Priorities Summary Box */}
          <div
            className={`px-3.5 py-2.5 rounded-xl border text-xs shrink-0 self-start w-full xl:w-auto xl:min-w-[245px] ${
              isCustomWeights
                ? 'bg-rose-50/50 border-rose-200/80 text-slate-800'
                : 'bg-slate-50/80 border-slate-200/80 text-slate-700'
            }`}
            title={weightsTooltip}
          >
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <span
                className={`inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider ${
                  isCustomWeights ? 'text-[#D10043]' : 'text-slate-500'
                }`}
              >
                <Sliders size={12} className="shrink-0" />
                <span>{isCustomWeights ? 'Custom Scoring' : 'Standard Scoring'}</span>
              </span>
            </div>
            <div className="text-xs font-semibold text-slate-800 leading-snug mb-2">
              {formatPrioritySummary(job.scoring_weights)}
            </div>
            <div
              className="w-full h-1.5 rounded-full bg-slate-200/80 overflow-hidden flex"
              aria-hidden="true"
            >
              {WEIGHT_FIELDS.map((field) => (
                <div
                  key={field.key}
                  style={{ width: `${Math.round((activeWeights[field.key] ?? 0) * 100)}%` }}
                  className={`${field.color} h-full`}
                />
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Band 3: Clean Dedicated Action Footer */}
      <div className="px-4 sm:px-6 py-3 bg-slate-50/70 border-t border-slate-100 flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2.5">
        {/* Left: Lifecycle & Destructive Controls */}
        <div className="flex flex-wrap items-center gap-2">
          {lifecycleStatus === 'DRAFT' && onPublishJob && (
            <button
              type="button"
              onClick={() => onPublishJob(job.job_id || job.id, jobTitle)}
              className="inline-flex items-center justify-center gap-1.5 h-8 px-3 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200/90 text-emerald-700 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              title="Publish job opening to Active"
            >
              <Play size={13} className="shrink-0" />
              <span>Publish</span>
            </button>
          )}

          {lifecycleStatus === 'ACTIVE' && onCloseJob && (
            <button
              type="button"
              onClick={() => onCloseJob(job.job_id || job.id, jobTitle)}
              className="inline-flex items-center justify-center gap-1.5 h-8 px-3 bg-white hover:bg-amber-50 border border-slate-200 hover:border-amber-200 text-slate-700 hover:text-amber-800 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              title="Close job opening (stops new applications)"
            >
              <Lock size={13} className="shrink-0" />
              <span>Close Position</span>
            </button>
          )}

          {lifecycleStatus === 'CLOSED' && (
            <button
              type="button"
              onClick={() => (onReopenJob || onUnarchive)(job.job_id || job.id, jobTitle)}
              className="inline-flex items-center justify-center gap-1.5 h-8 px-3 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200/90 text-emerald-700 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              title="Reopen closed job opening"
            >
              <ArchiveRestore size={13} className="shrink-0" />
              <span>Reopen Position</span>
            </button>
          )}

          {lifecycleStatus !== 'ARCHIVED' && (
            <button
              type="button"
              onClick={() => onArchive(job.job_id || job.id, jobTitle)}
              className="inline-flex items-center justify-center gap-1.5 h-8 px-3 bg-white hover:bg-slate-100 border border-slate-200 text-slate-600 hover:text-slate-900 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              title="Archive job opening (permanent; hidden from active lists)"
            >
              <Archive size={13} className="shrink-0" />
              <span>Archive</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => onDelete(job.job_id || job.id, jobTitle)}
            aria-label={`Remove ${jobTitle}`}
            className="inline-flex items-center justify-center gap-1.5 h-8 px-2.5 bg-white hover:bg-rose-50 border border-slate-200 hover:border-rose-200 text-slate-500 hover:text-rose-600 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            title="Delete job permanently"
          >
            <Trash2 size={13} className="shrink-0" />
            <span className="hidden sm:inline">Delete</span>
          </button>
        </div>

        {/* Right: Primary View & Edit Actions */}
        <div className="flex items-center gap-2 w-full sm:w-auto sm:ml-auto">
          <button
            type="button"
            onClick={() => onEdit(job)}
            className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 h-9 sm:h-8 px-3.5 bg-white hover:bg-slate-100 border border-slate-200 hover:border-slate-300 text-slate-700 hover:text-slate-900 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            title="Edit job details & scoring weights"
          >
            <Edit3 size={13} className="shrink-0" />
            <span>Edit</span>
          </button>

          <button
            type="button"
            onClick={() => onView(job)}
            className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 h-9 sm:h-8 px-4 bg-slate-900 hover:bg-[#D10043] text-white rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shadow-2xs"
            title="Preview full job details"
          >
            <Eye size={13} className="shrink-0" />
            <span>Preview</span>
          </button>
        </div>
      </div>
    </article>
  );
};

export default JobCard;
