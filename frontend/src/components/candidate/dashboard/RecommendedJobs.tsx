import React, { useState } from 'react';
import { useNavigate } from '@/utils/navigation';
import { Sparkles, Briefcase, ChevronRight } from 'lucide-react';
import { useGetJobsQuery } from '../../../redux/api/apiSlice';
import CandidateJobDetailsModal from '../../modals/candidate/CandidateJobDetailsModal';
import JobOfferingCard, { JobOfferingItem } from '../JobOfferingCard';
import { Job } from '../../../types';

interface RecommendedJobsProps {
  onBookmarkChange?: () => void;
}

const RecommendedJobs: React.FC<RecommendedJobsProps> = ({ onBookmarkChange }) => {
  const navigate = useNavigate();
  const { data: jobs = [], isLoading } = useGetJobsQuery({ include_inactive: false });

  // Right-side Drawer State
  const [selectedJob, setSelectedJob] = useState<Job | null>(null);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);

  // Bookmarking in localStorage
  const [bookmarkedIds, setBookmarkedIds] = useState<(string | number)[]>(() => {
    try {
      const saved = localStorage.getItem('candidate_bookmarked_jobs');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const isJobBookmarked = (jobId: string | number | undefined): boolean => {
    if (jobId === undefined || jobId === null) return false;
    return bookmarkedIds.some((id) => String(id) === String(jobId));
  };

  const handleToggleBookmark = (jobId: string | number | undefined) => {
    if (jobId === undefined || jobId === null) return;

    const isSaved = isJobBookmarked(jobId);
    const updated = isSaved
      ? bookmarkedIds.filter((id) => String(id) !== String(jobId))
      : [...bookmarkedIds, jobId];

    setBookmarkedIds(updated);
    try {
      localStorage.setItem('candidate_bookmarked_jobs', JSON.stringify(updated));
    } catch (err) {
      console.error('Failed to save bookmarks:', err);
    }
    if (onBookmarkChange) onBookmarkChange();
  };

  const handleOpenDetails = (job: any) => {
    setSelectedJob(job);
    setIsDrawerOpen(true);
  };

  const handleCloseDetails = () => {
    setIsDrawerOpen(false);
    setSelectedJob(null);
  };

  const handleApply = (jobId: string | number | undefined) => {
    setIsDrawerOpen(false);
    if (jobId !== undefined && jobId !== null && String(jobId).trim() !== '') {
      navigate(`/candidate/apply/${jobId}`);
    } else {
      navigate('/candidate/findjobs');
    }
  };

  // Normalize active jobs, limit to top 4 featured openings (2 balanced rows of 2 cards)
  const activeJobs: (JobOfferingItem & Job)[] = (jobs || [])
    .filter((j: any) => j.is_active !== false)
    .map((j: any) => ({
      ...j,
      id: j.job_id || j.id,
      title: j.job_title || j.title || 'Open Position',
      department: j.department || 'General',
      location: j.location || 'Sto. Tomas, Batangas',
      job_type: j.job_type || 'Full-Time',
      salary_range: j.salary_range || 'Competitive',
    }));

  const displayJobs = activeJobs.slice(0, 4);

  return (
    <>
      <section className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-6 space-y-5 shadow-2xs">
        {/* SECTION HEADER */}
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 pb-4 border-b border-slate-200/80">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-rose-50 text-[#D10043] flex items-center justify-center shrink-0 border border-rose-200/80 mt-0.5">
              <Sparkles size={17} className="text-[#D10043]" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-base font-semibold text-slate-950 tracking-tight">
                  Featured Open Positions
                </h3>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200/80">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                  Actively Hiring
                </span>
              </div>
              <p className="text-xs sm:text-[13px] text-slate-500 mt-0.5 leading-relaxed">
                Select any role below to inspect full responsibilities, required skills, and application criteria.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => navigate('/candidate/findjobs')}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-1 px-3 py-2 sm:py-1.5 rounded-lg border border-rose-200/80 bg-rose-50/70 hover:bg-rose-50 text-xs font-semibold text-[#D10043] transition-colors cursor-pointer shrink-0"
          >
            <span>Browse All Positions ({activeJobs.length})</span>
            <ChevronRight size={14} />
          </button>
        </div>

        {/* LOADING SKELETON */}
        {isLoading ? (
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 sm:gap-5">
            {[1, 2, 3, 4].map((n) => (
              <div
                key={n}
                className="p-5 rounded-2xl border border-slate-200 bg-slate-50/70 animate-pulse space-y-3"
              >
                <div className="flex items-center justify-between">
                  <div className="h-5 bg-slate-200 rounded w-28" />
                  <div className="h-8 w-8 bg-slate-200 rounded-xl" />
                </div>
                <div className="h-5 bg-slate-200 rounded w-2/3" />
                <div className="grid grid-cols-2 gap-3">
                  <div className="h-10 bg-slate-200/70 rounded-xl" />
                  <div className="h-10 bg-slate-200/70 rounded-xl" />
                </div>
                <div className="h-4 bg-slate-200/60 rounded w-5/6" />
              </div>
            ))}
          </div>
        ) : displayJobs.length === 0 ? (
          <div className="py-10 text-center bg-slate-50 rounded-xl border border-dashed border-slate-200 p-6">
            <Briefcase size={24} className="mx-auto text-slate-400 mb-2" />
            <p className="text-sm font-semibold text-slate-800">
              No active positions posted at the moment
            </p>
            <p className="text-xs text-slate-500 mt-1 leading-relaxed">
              Check back soon as our talent acquisition team publishes new career opportunities.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 sm:gap-5">
            {displayJobs.map((job) => {
              const jobId = job.id ?? job.job_id;
              return (
                <JobOfferingCard
                  key={String(jobId)}
                  job={job}
                  layout="grid"
                  isBookmarked={isJobBookmarked(jobId)}
                  onToggleBookmark={handleToggleBookmark}
                  onOpenDetails={handleOpenDetails}
                  onApply={handleApply}
                  maxDescriptionChars={175}
                  initialSkillCount={4}
                />
              );
            })}
          </div>
        )}
      </section>

      {/* RIGHT-SIDE SLIDE-OVER JOB DETAILS DRAWER */}
      <CandidateJobDetailsModal
        isOpen={isDrawerOpen}
        onClose={handleCloseDetails}
        job={selectedJob}
        onApply={handleApply}
        isBookmarked={
          selectedJob
            ? isJobBookmarked(selectedJob.id ?? selectedJob.job_id)
            : false
        }
        onToggleBookmark={(id) => handleToggleBookmark(id)}
      />
    </>
  );
};

export default RecommendedJobs;
