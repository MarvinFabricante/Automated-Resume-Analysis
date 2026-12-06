import React, { useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Helmet } from 'react-helmet-async';
import {
  X,
  Briefcase,
  MapPin,
  Building2,
  ListChecks,
  FileText,
  Wallet,
  GraduationCap,
  Trophy,
  Award,
  Sliders,
  Edit3,
  Users,
  CalendarClock,
  FileCheck2,
  ClipboardList,
  ShieldCheck,
  ExternalLink,
  Calendar,
} from 'lucide-react';
import { Job, DEFAULT_JOB_SCORING_WEIGHTS } from '../../../types';
import { WEIGHT_FIELDS, areWeightsEqual } from './JobScoringWeightsEditor';
import { ExpandableSkillChips } from './candidateDetailsHelpers';
import { useDrawerScrollLock, useDrawerTransition } from '../../../hooks/useDrawerScrollLock';
import { formatClosedReasonLabel, isJobClosingSoon } from '../../../utils/phase5JobAutoCloseHelpers';
import { isNoValueRequirement } from '../../../utils/criterionStatus';

interface ViewJobDetailsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onEdit?: (job: Job) => void;
  job: (Job & { [key: string]: any }) | null;
}

const formatDisplayDate = (dateStr?: string | null, includeTime = false): string | null => {
  if (!dateStr) return null;
  const parsed = new Date(dateStr);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    ...(includeTime ? { hour: 'numeric', minute: '2-digit' } : {}),
  });
};

const formatCriterionValue = (val?: string | null): string => {
  if (!val || isNoValueRequirement(val)) return 'Not required';
  return String(val).trim();
};

const ViewJobDetailsModal: React.FC<ViewJobDetailsModalProps> = ({
  isOpen,
  onClose,
  onEdit,
  job,
}) => {
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const scrollBodyRef = useRef<HTMLDivElement | null>(null);
  const lastJobRef = useRef<(Job & { [key: string]: any }) | null>(null);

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

  useEffect(() => {
    if (activeOpen && scrollBodyRef.current) {
      scrollBodyRef.current.scrollTop = 0;
    }
  }, [activeOpen, displayJob?.job_id, displayJob?.id]);

  const uniqueSkills = useMemo(() => {
    const raw = displayJob?.skills_requirements;
    const list =
      typeof raw === 'string'
        ? raw
            .split(/[,\n]/)
            .map((s) => s.trim())
            .filter(Boolean)
        : Array.isArray(raw)
          ? raw.map((s) => String(s || '').trim()).filter(Boolean)
          : [];
    const seen = new Set<string>();
    const deduped: string[] = [];
    for (const item of list) {
      const lower = item.toLowerCase();
      if (!seen.has(lower)) {
        seen.add(lower);
        deduped.push(item);
      }
    }
    return deduped;
  }, [displayJob?.skills_requirements]);

  if (!shouldRender || !displayJob || typeof document === 'undefined') {
    return null;
  }

  const jobTitle = displayJob.job_title || displayJob.title || 'Untitled Position';
  const employmentType = displayJob.job_type || displayJob.employment_type || 'Full-Time';
  const lifecycleStatus = (
    displayJob.status || (displayJob.is_active ? 'ACTIVE' : 'ARCHIVED')
  ).toUpperCase();

  const statusMeta =
    lifecycleStatus === 'ACTIVE'
      ? {
          label: 'Active',
          badgeCls: 'bg-emerald-50 text-emerald-700 border-emerald-200/80',
          dotCls: 'bg-emerald-500',
          footerNote: 'Live on Careers Portal · Accepting applications',
        }
      : lifecycleStatus === 'CLOSED'
        ? {
            label: 'Closed',
            badgeCls: 'bg-amber-50 text-amber-800 border-amber-200/90',
            dotCls: 'bg-amber-500',
            footerNote: 'Position closed · Not accepting new applications',
          }
        : lifecycleStatus === 'DRAFT'
          ? {
              label: 'Draft',
              badgeCls: 'bg-slate-100 text-slate-700 border-slate-200',
              dotCls: 'bg-slate-400',
              footerNote: 'Saved as draft · Hidden from applicants',
            }
          : {
              label: 'Archived',
              badgeCls: 'bg-slate-100 text-slate-600 border-slate-200',
              dotCls: 'bg-slate-400',
              footerNote: 'Archived position · Read-only record',
            };

  const closedReasonLabel =
    lifecycleStatus === 'CLOSED' ? formatClosedReasonLabel(displayJob.closed_reason) : null;
  const closingSoon = isJobClosingSoon(displayJob);

  const applicantCount =
    displayJob.applicant_count ?? displayJob.submitted_applications_count ?? 0;
  const hasCap =
    displayJob.max_applications !== undefined &&
    displayJob.max_applications !== null &&
    displayJob.max_applications > 0;

  const closingLabel = displayJob.closing_at
    ? formatDisplayDate(displayJob.closing_at, true) || 'Scheduled'
    : displayJob.close_after_days
      ? `Closes after ${displayJob.close_after_days} day${displayJob.close_after_days === 1 ? '' : 's'}`
      : 'No closing deadline';

  const postedDateLabel = formatDisplayDate(displayJob.posted_at || displayJob.created_at);

  const activeWeights = displayJob.scoring_weights || DEFAULT_JOB_SCORING_WEIGHTS;
  const isCustomWeights =
    Boolean(displayJob.scoring_weights) &&
    !areWeightsEqual(activeWeights, DEFAULT_JOB_SCORING_WEIGHTS);

  const educationText = formatCriterionValue(
    displayJob.education_requirements ?? displayJob.education_required
  );
  const experienceText = formatCriterionValue(
    displayJob.experience_requirements ?? displayJob.experience_required
  );
  const certificationsText = formatCriterionValue(displayJob.certifications_requirements);

  const hasAssessment = Boolean(displayJob.assessment_form_url || displayJob.job_has_assessment);
  const eligibilityCutoff =
    displayJob.eligibility_threshold !== undefined && displayJob.eligibility_threshold !== null
      ? `${displayJob.eligibility_threshold}% (Custom)`
      : '80% (Global default)';

  return createPortal(
    <div
      className={`fixed inset-0 flex justify-end ${
        isVisible ? 'z-[61]' : 'z-[60] pointer-events-none'
      }`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="job-preview-drawer-title"
    >
      {activeOpen && (
        <Helmet>
          <title>{jobTitle} | Job Details</title>
        </Helmet>
      )}

      {/* Dimmed Backdrop */}
      <div
        ref={backdropRef}
        onClick={onClose}
        aria-hidden="true"
        className={`fixed inset-0 bg-slate-950/45 backdrop-blur-[2px] transition-opacity duration-300 ease-out ${
          isVisible ? 'opacity-100' : 'opacity-0'
        }`}
      />

      {/* Right-Side Slide-Over Drawer */}
      <aside
        className={`relative z-10 w-full max-w-[820px] xl:max-w-[860px] bg-white h-full shadow-2xl border-l border-slate-200/90 flex flex-col overflow-hidden transform transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          isVisible ? 'translate-x-0' : 'translate-x-full'
        }`}
      >
        {/* Top Utility Bar */}
        <div className="shrink-0 px-6 py-3 border-b border-slate-200/80 bg-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 flex-wrap min-w-0">
            <span className="inline-flex items-center px-2.5 py-1 rounded-md bg-slate-100 border border-slate-200/80 text-[11px] font-mono font-semibold text-slate-700">
              {displayJob.job_id || `JOB-${displayJob.id}`}
            </span>

            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border ${statusMeta.badgeCls}`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${statusMeta.dotCls}`} />
              <span>{statusMeta.label}</span>
            </span>

            {closingSoon && lifecycleStatus === 'ACTIVE' && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200/80">
                <CalendarClock size={12} />
                Closing soon
              </span>
            )}

            {closedReasonLabel && (
              <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-medium bg-slate-100 text-slate-600 border border-slate-200/80">
                {closedReasonLabel}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {onEdit && (
              <button
                type="button"
                onClick={() => onEdit(displayJob)}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors cursor-pointer"
              >
                <Edit3 size={13} />
                <span>Edit Position</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close position preview"
              className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Executive Position Summary Header */}
        <div className="shrink-0 px-6 py-5 border-b border-slate-200/80 bg-white">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <h2
                id="job-preview-drawer-title"
                className="text-xl sm:text-[22px] font-bold text-slate-950 tracking-tight leading-snug"
              >
                {jobTitle}
              </h2>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                  <Building2 size={13} className="text-slate-400" />
                  {displayJob.department || 'General'}
                </span>
                <span className="text-slate-300" aria-hidden="true">•</span>
                <span className="inline-flex items-center gap-1.5">
                  <MapPin size={13} className="text-slate-400" />
                  {displayJob.location || 'Location not specified'}
                </span>
                {postedDateLabel && (
                  <>
                    <span className="text-slate-300" aria-hidden="true">•</span>
                    <span className="inline-flex items-center gap-1.5">
                      <Calendar size={13} className="text-slate-400" />
                      Posted {postedDateLabel}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* 4-Tile Core Metadata Grid */}
          <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="rounded-xl bg-slate-50/85 border border-slate-200/80 px-3.5 py-2.5 min-w-0">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
                <Building2 size={12} className="text-slate-400 shrink-0" />
                <span className="truncate">Department</span>
              </div>
              <p
                className="mt-1 text-[13px] font-semibold text-slate-900 truncate"
                title={displayJob.department || 'Not specified'}
              >
                {displayJob.department || 'Not specified'}
              </p>
            </div>

            <div className="rounded-xl bg-slate-50/85 border border-slate-200/80 px-3.5 py-2.5 min-w-0">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
                <Briefcase size={12} className="text-slate-400 shrink-0" />
                <span className="truncate">Employment Type</span>
              </div>
              <p
                className="mt-1 text-[13px] font-semibold text-slate-900 truncate"
                title={employmentType}
              >
                {employmentType}
              </p>
            </div>

            <div className="rounded-xl bg-slate-50/85 border border-slate-200/80 px-3.5 py-2.5 min-w-0">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
                <MapPin size={12} className="text-slate-400 shrink-0" />
                <span className="truncate">Work Location</span>
              </div>
              <p
                className="mt-1 text-[13px] font-semibold text-slate-900 truncate"
                title={displayJob.location || 'Not specified'}
              >
                {displayJob.location || 'Not specified'}
              </p>
            </div>

            <div className="rounded-xl bg-slate-50/85 border border-slate-200/80 px-3.5 py-2.5 min-w-0">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
                <Wallet size={12} className="text-[#D10043] shrink-0" />
                <span className="truncate">Monthly Salary</span>
              </div>
              <p
                className="mt-1 text-[13px] font-semibold text-slate-900 truncate"
                title={displayJob.salary_range || 'Not specified'}
              >
                {displayJob.salary_range || 'Not specified'}
              </p>
            </div>
          </div>
        </div>

        {/* Scrollable Content Area */}
        <div
          ref={scrollBodyRef}
          className="flex-1 overflow-y-auto overscroll-contain bg-[#F8FAFC] px-6 py-5 space-y-5"
        >
          {/* Application Controls & Pipeline Rules */}
          <section className="rounded-xl bg-white border border-slate-200/85 p-5 shadow-2xs">
            <div className="flex items-center justify-between gap-2 mb-3.5">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Posting Controls &amp; Intake Rules
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Application volume, closing schedule, and candidate submission requirements.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="rounded-lg bg-slate-50/80 border border-slate-200/75 p-3">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
                  <Users size={12} className="text-slate-400" />
                  <span>Applications</span>
                </div>
                <p className="mt-1 text-sm font-semibold text-slate-900 tabular-nums">
                  {applicantCount}
                  {hasCap && (
                    <span className="text-xs font-medium text-slate-500">
                      {' '}
                      / {displayJob.max_applications} cap
                    </span>
                  )}
                </p>
              </div>

              <div className="rounded-lg bg-slate-50/80 border border-slate-200/75 p-3">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
                  <CalendarClock size={12} className="text-slate-400" />
                  <span>Closing Rule</span>
                </div>
                <p
                  className="mt-1 text-xs font-semibold text-slate-900 leading-snug truncate"
                  title={closingLabel}
                >
                  {closingLabel}
                </p>
              </div>

              <div className="rounded-lg bg-slate-50/80 border border-slate-200/75 p-3">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
                  <FileCheck2 size={12} className="text-slate-400" />
                  <span>Resume / CV Upload</span>
                </div>
                <p className="mt-1">
                  <span
                    className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold border ${
                      displayJob.require_resume_upload
                        ? 'bg-rose-50 text-[#D10043] border-rose-200/80'
                        : 'bg-white text-slate-600 border-slate-200'
                    }`}
                  >
                    {displayJob.require_resume_upload ? 'Required' : 'Not required'}
                  </span>
                </p>
              </div>

              <div className="rounded-lg bg-slate-50/80 border border-slate-200/75 p-3">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
                  <ShieldCheck size={12} className="text-slate-400" />
                  <span>Soft Eligibility Cutoff</span>
                </div>
                <p className="mt-1 text-xs font-semibold text-slate-900 tabular-nums">
                  {eligibilityCutoff}
                </p>
              </div>
            </div>

            {hasAssessment && (
              <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 text-slate-700">
                  <ClipboardList size={14} className="text-[#D10043] shrink-0" />
                  <span className="font-semibold text-slate-900">Google Form Assessment</span>
                  <span className="text-slate-500">
                    {displayJob.assessment_auto_send
                      ? '· Auto-sent after passing Initial Interview'
                      : '· Manual assignment by HR'}
                  </span>
                  {displayJob.assessment_deadline_days && (
                    <span className="text-slate-500">
                      · {displayJob.assessment_deadline_days}-day deadline
                    </span>
                  )}
                </div>
                {displayJob.assessment_form_url && (
                  <a
                    href={displayJob.assessment_form_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-semibold text-[#D10043] hover:underline"
                  >
                    <span>Open form</span>
                    <ExternalLink size={12} />
                  </a>
                )}
              </div>
            )}
          </section>

          {/* Position Description */}
          <section className="rounded-xl bg-white border border-slate-200/85 p-5 shadow-2xs">
            <div className="flex items-center gap-2 mb-3">
              <FileText size={16} className="text-slate-400 shrink-0" />
              <h3 className="text-sm font-semibold text-slate-900">Position Description</h3>
            </div>
            <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">
              {displayJob.description || 'No description provided for this position.'}
            </p>
          </section>

          {/* Required Skills */}
          <section className="rounded-xl bg-white border border-slate-200/85 p-5 shadow-2xs">
            <div className="flex items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2">
                <ListChecks size={16} className="text-slate-400 shrink-0" />
                <h3 className="text-sm font-semibold text-slate-900">Required Skills</h3>
              </div>
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-600 tabular-nums">
                {uniqueSkills.length} {uniqueSkills.length === 1 ? 'skill' : 'skills'}
              </span>
            </div>

            <ExpandableSkillChips
              skills={uniqueSkills}
              variant="neutral"
              initialCount={10}
              emptyText="No specific skills listed for this position."
            />
          </section>

          {/* Qualification Criteria */}
          <section className="rounded-xl bg-white border border-slate-200/85 p-5 shadow-2xs">
            <div className="mb-3.5">
              <h3 className="text-sm font-semibold text-slate-900">Qualification Criteria</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Minimum education, work experience, and credentials evaluated by automated screening.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-lg bg-slate-50/80 border border-slate-200/75 p-3.5">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
                  <GraduationCap size={13} className="text-slate-400 shrink-0" />
                  <span>Education</span>
                </div>
                <p
                  className={`text-xs sm:text-[13px] leading-snug ${
                    educationText === 'Not required'
                      ? 'text-slate-500 font-medium'
                      : 'text-slate-900 font-semibold'
                  }`}
                >
                  {educationText}
                </p>
              </div>

              <div className="rounded-lg bg-slate-50/80 border border-slate-200/75 p-3.5">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
                  <Trophy size={13} className="text-slate-400 shrink-0" />
                  <span>Work Experience</span>
                </div>
                <p
                  className={`text-xs sm:text-[13px] leading-snug ${
                    experienceText === 'Not required'
                      ? 'text-slate-500 font-medium'
                      : 'text-slate-900 font-semibold'
                  }`}
                >
                  {experienceText}
                </p>
              </div>

              <div className="rounded-lg bg-slate-50/80 border border-slate-200/75 p-3.5">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
                  <Award size={13} className="text-slate-400 shrink-0" />
                  <span>Certifications</span>
                </div>
                <p
                  className={`text-xs sm:text-[13px] leading-snug ${
                    certificationsText === 'Not required'
                      ? 'text-slate-500 font-medium'
                      : 'text-slate-900 font-semibold'
                  }`}
                >
                  {certificationsText}
                </p>
              </div>
            </div>
          </section>

          {/* AI Matching & Evaluation Weights */}
          <section className="rounded-xl bg-white border border-slate-200/85 p-5 shadow-2xs">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div className="flex items-center gap-2">
                <Sliders size={16} className="text-[#D10043] shrink-0" />
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">AI Matching Weights</h3>
                  <p className="text-xs text-slate-500">
                    Weighted scoring distribution applied to incoming applications.
                  </p>
                </div>
              </div>
              <span
                className={`inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
                  isCustomWeights
                    ? 'bg-rose-50 text-[#D10043] border-rose-200/80'
                    : 'bg-slate-100 text-slate-600 border-slate-200'
                }`}
              >
                {isCustomWeights ? 'Custom for this role' : 'Global Default'}
              </span>
            </div>

            {/* Stacked Progress Distribution */}
            <div
              className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden flex gap-0.5 mb-4"
              aria-hidden="true"
            >
              {WEIGHT_FIELDS.map((field) => {
                const pct = Math.round((activeWeights[field.key] ?? 0) * 100);
                if (pct <= 0) return null;
                return (
                  <div
                    key={field.key}
                    style={{ width: `${pct}%` }}
                    className={`${field.color} h-full first:rounded-l-full last:rounded-r-full`}
                    title={`${field.label}: ${pct}%`}
                  />
                );
              })}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2.5">
              {WEIGHT_FIELDS.map((field) => {
                const pct = Math.round((activeWeights[field.key] ?? 0) * 100);
                return (
                  <div
                    key={field.key}
                    className="flex items-center justify-between py-1.5 border-b border-slate-100 last:border-b-0 sm:border-b-0"
                  >
                    <span className="flex items-center gap-2 text-xs font-medium text-slate-700">
                      <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${field.color}`} />
                      <span>{field.label}</span>
                    </span>
                    <span className="text-xs font-bold text-slate-900 tabular-nums">{pct}%</span>
                  </div>
                );
              })}
            </div>

            {displayJob.final_score_weights && (
              <div className="mt-4 pt-4 border-t border-slate-100">
                <div className="flex items-center justify-between mb-2.5">
                  <span className="text-xs font-semibold text-slate-800">
                    Final HR Evaluation Weights
                  </span>
                  <span className="text-[11px] font-medium text-slate-500">Custom override</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {[
                    { label: 'Job Match', value: displayJob.final_score_weights.job_match },
                    { label: 'Assessment', value: displayJob.final_score_weights.assessment },
                    {
                      label: 'Initial Interview',
                      value: displayJob.final_score_weights.initial_interview,
                    },
                    {
                      label: 'Final Interview',
                      value: displayJob.final_score_weights.final_interview,
                    },
                  ].map((item) => (
                    <div
                      key={item.label}
                      className="rounded-lg bg-slate-50 border border-slate-200/75 px-3 py-2 flex items-center justify-between gap-2"
                    >
                      <span className="text-[11px] font-medium text-slate-600 truncate">
                        {item.label}
                      </span>
                      <span className="text-xs font-bold text-slate-900 tabular-nums">
                        {item.value}%
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        </div>

        {/* Pinned Drawer Footer */}
        <footer className="shrink-0 px-6 py-3.5 border-t border-slate-200/85 bg-white flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-slate-500 font-medium">{statusMeta.footerNote}</p>

          <div className="flex items-center gap-2.5 ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-4 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors cursor-pointer"
            >
              Close
            </button>
            {onEdit && (
              <button
                type="button"
                onClick={() => onEdit(displayJob)}
                className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-[#D10043] hover:bg-[#b5003a] text-white text-xs font-semibold transition-colors shadow-xs cursor-pointer"
              >
                <Edit3 size={13} />
                <span>Edit Position</span>
              </button>
            )}
          </div>
        </footer>
      </aside>
    </div>,
    document.body
  );
};

export default ViewJobDetailsModal;
