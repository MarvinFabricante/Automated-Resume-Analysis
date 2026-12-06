import React from 'react';
import {
  Search,
  Eye,
  Edit3,
  Archive,
  ArchiveRestore,
  Trash2,
  Users,
  Sliders,
  RotateCcw,
  Lock,
  Play,
} from 'lucide-react';
import JobCard from './JobCard';
import { Job, DEFAULT_JOB_SCORING_WEIGHTS } from '../../../types';
import { JobViewMode } from './JobSearchAndFilter';
import {
  WEIGHT_FIELDS,
  areWeightsEqual,
  formatPrioritySummary,
} from '../../modals/hr/JobScoringWeightsEditor';

interface JobListProps {
  jobs: Job[];
  viewMode?: JobViewMode;
  onEdit: (job: Job) => void;
  onView: (job: Job) => void;
  onViewApplicants?: (job: Job) => void;
  onCloseJob?: (jobId: string | number | undefined, title: string) => void;
  onReopenJob?: (jobId: string | number | undefined, title: string) => void;
  onPublishJob?: (jobId: string | number | undefined, title: string) => void;
  onArchive: (jobId: string | number | undefined, title: string) => void;
  onUnarchive: (jobId: string | number | undefined, title: string) => void;
  onDelete: (jobId: string | number | undefined, title: string) => void;
  onResetFilters?: () => void;
}

const JobList: React.FC<JobListProps> = ({
  jobs,
  viewMode = 'cards',
  onEdit,
  onView,
  onViewApplicants,
  onCloseJob,
  onReopenJob,
  onPublishJob,
  onArchive,
  onUnarchive,
  onDelete,
  onResetFilters,
}) => {
  if (jobs.length === 0) {
    return (
      <div className="text-center py-14 sm:py-20 px-4 bg-white rounded-xl border border-slate-200/90 shadow-2xs">
        <div className="w-12 h-12 bg-slate-50 rounded-xl flex items-center justify-center mx-auto mb-3.5 border border-slate-200/70">
          <Search className="w-5 h-5 text-slate-400" />
        </div>
        <h4 className="text-base font-semibold text-slate-900">No matching positions found</h4>
        <p className="text-sm text-slate-500 mt-1 max-w-sm mx-auto">
          Try adjusting your search query, status tab, or department filters.
        </p>
        {onResetFilters && (
          <button
            type="button"
            onClick={onResetFilters}
            className="mt-4 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors cursor-pointer"
          >
            <RotateCcw size={13} />
            <span>Reset all filters</span>
          </button>
        )}
      </div>
    );
  }

  if (viewMode === 'table') {
    return (
      <>
        {/* Responsive Cards on Mobile/Tablet (< xl) */}
        <div className="xl:hidden space-y-4">
          {jobs.map((job) => (
            <JobCard
              key={job.id || job.job_id}
              job={job}
              onEdit={onEdit}
              onView={onView}
              onViewApplicants={onViewApplicants}
              onCloseJob={onCloseJob}
              onReopenJob={onReopenJob}
              onPublishJob={onPublishJob}
              onArchive={onArchive}
              onUnarchive={onUnarchive}
              onDelete={onDelete}
            />
          ))}
        </div>

        {/* Desktop Table (>= xl) */}
        <div className="hidden xl:block bg-white rounded-2xl border border-slate-200/85 shadow-[0_1px_3px_rgba(15,23,42,0.04)] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50/90 border-b border-slate-200/80 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <th className="py-3.5 px-5">Position &amp; Code</th>
                <th className="py-3.5 px-4">Department &amp; Location</th>
                <th className="py-3.5 px-4">Compensation</th>
                <th className="py-3.5 px-4">Applicants</th>
                <th className="py-3.5 px-4">Scoring Priority</th>
                <th className="py-3.5 px-4">Status</th>
                <th className="py-3.5 px-5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs sm:text-sm">
              {jobs.map((job) => {
                const jobTitle = job.job_title || job.title || 'Untitled Position';
                const jobId = job.job_id || String(job.id);
                const jobType = job.job_type || job.employment_type;
                const applicantCount = Number(job.applicant_count ?? 0);
                const activeWeights = job.scoring_weights || DEFAULT_JOB_SCORING_WEIGHTS;
                const isCustomWeights = Boolean(
                  job.scoring_weights &&
                    !areWeightsEqual(job.scoring_weights, DEFAULT_JOB_SCORING_WEIGHTS)
                );
                const lifecycleStatus = (job.status || (job.is_active ? 'ACTIVE' : 'ARCHIVED')).toUpperCase();
                const statusMeta =
                  lifecycleStatus === 'ACTIVE'
                    ? { label: 'Active', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200/80', dot: 'bg-emerald-500' }
                    : lifecycleStatus === 'CLOSED'
                      ? { label: 'Closed', cls: 'bg-amber-50 text-amber-800 border-amber-200/90', dot: 'bg-amber-500' }
                      : lifecycleStatus === 'DRAFT'
                        ? { label: 'Draft', cls: 'bg-blue-50 text-blue-700 border-blue-200/80', dot: 'bg-blue-500' }
                        : { label: 'Archived', cls: 'bg-slate-100 text-slate-600 border-slate-200', dot: 'bg-slate-400' };

                return (
                  <tr
                    key={job.id || job.job_id}
                    className="hover:bg-slate-50/80 transition-colors group"
                  >
                    <td className="py-4 px-5 min-w-[230px]">
                      <button
                        type="button"
                        onClick={() => onView(job)}
                        className="font-semibold text-slate-900 group-hover:text-[#D10043] transition-colors text-left cursor-pointer block leading-snug"
                      >
                        {jobTitle}
                      </button>
                      <span className="text-xs font-mono text-slate-500 mt-0.5 block">
                        {jobId}
                        {jobType ? ` · ${jobType}` : ''}
                      </span>
                    </td>

                    <td className="py-4 px-4 text-xs text-slate-600 min-w-[180px]">
                      <div className="font-semibold text-slate-800 leading-snug">{job.department || '—'}</div>
                      <div className="text-xs text-slate-500 mt-0.5 leading-snug">
                        {job.location || '—'}
                      </div>
                    </td>

                    <td className="py-4 px-4 text-xs font-semibold text-slate-800 whitespace-nowrap">
                      {job.salary_range || '—'}
                    </td>

                    <td className="py-4 px-4 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onViewApplicants?.(job)}
                        title={`View applicants for ${jobTitle}`}
                        aria-label={`View ${applicantCount} applicants for ${jobTitle}`}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold bg-slate-100/80 hover:bg-rose-50 text-slate-700 hover:text-[#D10043] border border-slate-200/70 hover:border-rose-200 transition-colors tabular-nums cursor-pointer"
                      >
                        <Users size={12} className="shrink-0" />
                        <span>
                          {applicantCount}
                          {job.max_applications ? ` / ${job.max_applications}` : ''}
                        </span>
                      </button>
                    </td>

                    <td
                      className="py-4 px-4 min-w-[185px]"
                      title={WEIGHT_FIELDS.map(
                        (f) => `${f.shortLabel}: ${Math.round((activeWeights[f.key] ?? 0) * 100)}%`
                      ).join(' · ')}
                    >
                      <div className="flex flex-col gap-1.5">
                        <span
                          className={`inline-flex items-center gap-1.5 text-xs font-semibold leading-snug ${
                            isCustomWeights ? 'text-[#D10043]' : 'text-slate-600'
                          }`}
                        >
                          <Sliders size={11} className="shrink-0" />
                          <span>{formatPrioritySummary(job.scoring_weights)}</span>
                        </span>
                        <div className="w-28 h-1.5 rounded-full bg-slate-100 overflow-hidden flex">
                          {WEIGHT_FIELDS.map((field) => (
                            <div
                              key={field.key}
                              style={{
                                width: `${Math.round((activeWeights[field.key] ?? 0) * 100)}%`,
                              }}
                              className={`${field.color} h-full`}
                            />
                          ))}
                        </div>
                      </div>
                    </td>

                    <td className="py-4 px-4 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold border ${statusMeta.cls}`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${statusMeta.dot}`} />
                        <span>{statusMeta.label}</span>
                      </span>
                    </td>

                    <td className="py-4 px-5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => onView(job)}
                          title="Preview details"
                          aria-label={`Preview ${jobTitle}`}
                          className="p-2 rounded-lg text-slate-600 hover:bg-slate-900 hover:text-white transition-colors cursor-pointer"
                        >
                          <Eye size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={() => onEdit(job)}
                          title="Edit position"
                          aria-label={`Edit ${jobTitle}`}
                          className="p-2 rounded-lg text-slate-600 hover:bg-slate-100 hover:text-[#D10043] transition-colors cursor-pointer"
                        >
                          <Edit3 size={14} />
                        </button>
                        {lifecycleStatus === 'DRAFT' && onPublishJob && (
                          <button
                            type="button"
                            onClick={() => onPublishJob(job.job_id || job.id, jobTitle)}
                            title="Publish position"
                            aria-label={`Publish ${jobTitle}`}
                            className="p-2 rounded-lg text-emerald-600 hover:bg-emerald-50 transition-colors cursor-pointer"
                          >
                            <Play size={14} />
                          </button>
                        )}
                        {lifecycleStatus === 'ACTIVE' && onCloseJob && (
                          <button
                            type="button"
                            onClick={() => onCloseJob(job.job_id || job.id, jobTitle)}
                            title="Close position"
                            aria-label={`Close ${jobTitle}`}
                            className="p-2 rounded-lg text-amber-600 hover:bg-amber-50 transition-colors cursor-pointer"
                          >
                            <Lock size={14} />
                          </button>
                        )}
                        {lifecycleStatus === 'CLOSED' && (
                          <button
                            type="button"
                            onClick={() => (onReopenJob || onUnarchive)(job.job_id || job.id, jobTitle)}
                            title="Reopen position"
                            aria-label={`Reopen ${jobTitle}`}
                            className="p-2 rounded-lg text-emerald-600 hover:bg-emerald-50 transition-colors cursor-pointer"
                          >
                            <ArchiveRestore size={14} />
                          </button>
                        )}
                        {lifecycleStatus !== 'ARCHIVED' && (
                          <button
                            type="button"
                            onClick={() => onArchive(job.job_id || job.id, jobTitle)}
                            title="Archive position"
                            aria-label={`Archive ${jobTitle}`}
                            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer"
                          >
                            <Archive size={14} />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onDelete(job.job_id || job.id, jobTitle)}
                          title="Delete permanently"
                          aria-label={`Remove ${jobTitle}`}
                          className="p-2 rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition-colors cursor-pointer"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      </>
    );
  }

  return (
    <div className="space-y-4">
      {jobs.map((job) => (
        <JobCard
          key={job.id || job.job_id}
          job={job}
          onEdit={onEdit}
          onView={onView}
          onViewApplicants={onViewApplicants}
          onCloseJob={onCloseJob}
          onReopenJob={onReopenJob}
          onPublishJob={onPublishJob}
          onArchive={onArchive}
          onUnarchive={onUnarchive}
          onDelete={onDelete}
        />
      ))}
    </div>
  );
};

export default JobList;
