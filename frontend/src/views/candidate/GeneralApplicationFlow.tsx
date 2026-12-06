'use client';

/**
 * Phase 4: General Application Flow (System Finds Jobs)
 * Optional resume upload (or manual 8-step form) -> review & confirm -> Active, not-full job
 * recommendations ordered by fit with 1–2 plain-language reasons and NO percentages ->
 * choose a job -> continue Specific Job flow at follow-up questions with form pre-populated
 * (no second upload). Empty state offers optional "notify me of new openings".
 */

import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from '@/utils/navigation';
import { portalPageClassName } from '@/styles/portal';
import { useSelector } from 'react-redux';
import toast from 'react-hot-toast';
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  Bookmark,
  Briefcase,
  CheckCircle2,
  Clock,
  Edit3,
  Info,
  Loader2,
  MapPin,
} from 'lucide-react';
import { RootState } from '../../redux/store';
import Header from '../../components/layout/Header';
import Sidebar from '../../components/layout/Sidebar';
import ApplicationFormWizard from '../../components/application/ApplicationFormWizard';
import CandidateJobDetailsModal from '../../components/modals/candidate/CandidateJobDetailsModal';
import recruitmentFlowService, {
  ApplicantJobSummary,
  ApplicantProfileData,
  RecommendedJobCardItem,
  buildFormSnapshot,
} from '../../services/recruitmentFlowService';
import { stripApplicantPercentages } from '../../utils/softEligibilityHelpers';
import {
  NO_SUITABLE_JOBS_MESSAGE,
  buildChosenJobFollowupsUrl,
  canChooseRecommendedJob,
  sanitizeRecommendationReasons,
} from '../../utils/generalApplicationHelpers';

type Stage = 'loading' | 'form' | 'recommendations';

const GeneralApplicationFlow: React.FC = () => {
  const navigate = useNavigate();
  const { user: accountEmail } = useSelector((state: RootState) => state.auth);
  const resolvedEmail =
    typeof accountEmail === 'string' ? accountEmail : (accountEmail as any)?.email || '';

  const [stage, setStage] = useState<Stage>('loading');
  const [profile, setProfile] = useState<ApplicantProfileData | null>(null);
  const [findingJobs, setFindingJobs] = useState(false);

  const [recommendations, setRecommendations] = useState<RecommendedJobCardItem[]>([]);
  const [emptyMessage, setEmptyMessage] = useState<string>(NO_SUITABLE_JOBS_MESSAGE);
  const [notifyNewOpenings, setNotifyNewOpenings] = useState<boolean>(false);
  const [togglingNotify, setTogglingNotify] = useState<boolean>(false);
  const [activeAppsCount, setActiveAppsCount] = useState<number>(0);
  const [maxActiveApps, setMaxActiveApps] = useState<number>(3);
  const [atLimit, setAtLimit] = useState<boolean>(false);

  const [savedIds, setSavedIds] = useState<Set<string>>(new Set());
  const [detailsJob, setDetailsJob] = useState<ApplicantJobSummary | null>(null);

  const fetchRecommendations = useCallback(async (profileToMatch: ApplicantProfileData) => {
    setFindingJobs(true);
    try {
      const res = await recruitmentFlowService.getGeneralJobRecommendations(
        buildFormSnapshot(profileToMatch)
      );
      const data = res.data;
      setRecommendations(data.recommendations || []);
      setEmptyMessage(
        data.empty_message
          ? stripApplicantPercentages(data.empty_message)
          : NO_SUITABLE_JOBS_MESSAGE
      );
      setNotifyNewOpenings(Boolean(data.notify_new_openings));
      setActiveAppsCount(Number(data.active_applications_count || 0));
      setMaxActiveApps(Number(data.max_active_applications || 3));
      setAtLimit(Boolean(data.at_application_limit));

      const nextSaved = new Set<string>(profileToMatch.saved_job_ids || []);
      (data.recommendations || []).forEach((item) => {
        if (item.is_saved && item.job?.job_id) {
          nextSaved.add(String(item.job.job_id));
        }
      });
      setSavedIds(nextSaved);
      setStage('recommendations');
    } catch (err: any) {
      const detail = err?.response?.data?.detail;
      toast.error(
        typeof detail === 'string'
          ? stripApplicantPercentages(detail)
          : 'Could not load job recommendations right now. Please try again.'
      );
    } finally {
      setFindingJobs(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    setStage('loading');
    recruitmentFlowService
      .startGeneralApplicationFlow()
      .then(async (res) => {
        if (!active) return;
        const loadedProfile = res.data.profile;
        setProfile(loadedProfile);
        setNotifyNewOpenings(Boolean(loadedProfile?.notify_new_openings));
        setSavedIds(new Set((loadedProfile?.saved_job_ids || []).map(String)));
        setActiveAppsCount(Number(res.data.active_applications_count || 0));
        setMaxActiveApps(Number(res.data.max_active_applications || 3));
        setAtLimit(Boolean(res.data.at_application_limit));

        const requestedStage =
          typeof window !== 'undefined'
            ? new URLSearchParams(window.location.search).get('stage')
            : null;
        const hasPopulatedForm = Boolean(
          loadedProfile?.personal_info?.full_name?.trim() &&
            (loadedProfile?.personal_info?.contact_email?.trim() ||
              loadedProfile?.account_email?.trim())
        );

        if (requestedStage === 'recommendations' && hasPopulatedForm) {
          await fetchRecommendations(loadedProfile);
        } else {
          setStage('form');
        }
      })
      .catch((err) => {
        if (!active) return;
        const detail = err?.response?.data?.detail;
        toast.error(typeof detail === 'string' ? detail : 'Unable to load your profile.');
        setStage('form');
      });

    return () => {
      active = false;
    };
  }, [fetchRecommendations]);

  const handleWizardComplete = async (completedProfile: ApplicantProfileData) => {
    setFindingJobs(true);
    try {
      const savedRes = await recruitmentFlowService.saveMyProfile({
        ...completedProfile,
        confirmed_details_correct: true,
      });
      const updated = savedRes.data;
      setProfile(updated);
      await fetchRecommendations(updated);
    } catch (err: any) {
      setFindingJobs(false);
      const detail = err?.response?.data?.detail;
      toast.error(typeof detail === 'string' ? detail : 'Failed to save your profile.');
    }
  };

  const handleToggleNotify = async (nextChecked: boolean) => {
    setTogglingNotify(true);
    try {
      const res = await recruitmentFlowService.setNotifyOpenings(nextChecked);
      setNotifyNewOpenings(Boolean(res.data.notify_new_openings));
      setProfile(res.data);
      toast.success(
        nextChecked
          ? 'You will be notified when new positions open.'
          : 'New opening notifications turned off.'
      );
    } catch {
      toast.error('Could not update notification preference.');
    } finally {
      setTogglingNotify(false);
    }
  };

  const handleToggleBookmark = async (jobId: string) => {
    const isCurrentlySaved = savedIds.has(jobId);
    const optimistic = new Set(savedIds);
    if (isCurrentlySaved) {
      optimistic.delete(jobId);
    } else {
      optimistic.add(jobId);
    }
    setSavedIds(optimistic);
    try {
      if (isCurrentlySaved) {
        await recruitmentFlowService.unsaveJob(jobId);
      } else {
        await recruitmentFlowService.saveJob(jobId);
      }
      localStorage.setItem('candidate_bookmarked_jobs', JSON.stringify(Array.from(optimistic)));
    } catch {
      setSavedIds(savedIds);
      toast.error('Could not update saved position.');
    }
  };

  const handleChoosePosition = (jobId: string) => {
    if (!canChooseRecommendedJob({ atApplicationLimit: atLimit, jobId })) {
      toast.error(
        `You already have ${activeAppsCount} active applications (limit: ${maxActiveApps}). Resolve or withdraw an active application before applying to another role.`
      );
      return;
    }
    navigate(buildChosenJobFollowupsUrl(jobId));
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col text-slate-900 overflow-x-clip">
      <Header />
      <div className="flex flex-1 min-w-0">
        <Sidebar />
        <main className={`${portalPageClassName} min-w-0 overflow-x-clip`}>
          {/* Top header */}
          <div className="mb-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="min-w-0">
              <button
                type="button"
                onClick={() =>
                  stage === 'recommendations' ? setStage('form') : navigate('/candidate/findjobs')
                }
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 mb-2"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                {stage === 'recommendations' ? 'Back to profile review' : 'Back to open positions'}
              </button>
              <h1 className="text-xl sm:text-2xl font-semibold text-slate-900">
                {stage === 'recommendations' ? 'AI-Suggested Open Positions' : 'Find Job Suggestions'}
              </h1>
              <p className="text-sm text-slate-600 mt-0.5">
                {stage === 'recommendations'
                  ? 'Select an AI-suggested open position below to continue directly to its follow-up questions using your saved profile.'
                  : 'Complete your profile (or upload a resume to auto-fill it), review your details, and let the system suggest open positions related to your background.'}
              </p>
            </div>

            {stage === 'recommendations' && (
              <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => setStage('form')}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  Edit my profile
                </button>
              </div>
            )}
          </div>

          {atLimit && (
            <div className="mb-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 flex items-start gap-2.5 text-sm text-amber-900">
              <Info className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
              <div>
                You currently have <strong>{activeAppsCount}</strong> of{' '}
                <strong>{maxActiveApps}</strong> active applications. You can still update your
                reusable profile and review suggested openings, and apply once an active application
                is resolved or withdrawn.
              </div>
            </div>
          )}

          {stage === 'loading' && (
            <div className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8 space-y-4 animate-pulse">
              <div className="flex items-center gap-2.5 text-sm font-medium text-slate-600">
                <Loader2 className="w-4 h-4 animate-spin text-slate-500" />
                <span>Loading your application profile</span>
              </div>
              <div className="h-4 w-1/3 rounded bg-slate-200" />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                <div className="h-12 rounded-lg bg-slate-100" />
                <div className="h-12 rounded-lg bg-slate-100" />
              </div>
            </div>
          )}

          {findingJobs && (
            <div className="mb-4 rounded-xl border border-slate-200 bg-white p-5 space-y-3 animate-pulse">
              <div className="flex items-center gap-2.5 text-sm font-medium text-slate-700">
                <Loader2 className="w-4 h-4 animate-spin text-slate-500" />
                <span>Finding AI-suggested open positions related to your profile</span>
              </div>
              <div className="h-16 rounded-lg bg-slate-100" />
              <div className="h-16 rounded-lg bg-slate-100" />
            </div>
          )}

          {stage === 'form' && (
            <ApplicationFormWizard
              initialProfile={profile}
              accountEmail={resolvedEmail}
              finalButtonLabel="Find job suggestions"
              submittingFinal={findingJobs}
              startWithEmptyDocuments={true}
              applicationSessionKey="general_application"
              onPendingExtractedChange={(extracted) => {
                if (typeof sessionStorage === 'undefined') return;
                try {
                  if (extracted) {
                    sessionStorage.setItem('mariwasa_pending_general_extracted', JSON.stringify(extracted));
                  } else {
                    sessionStorage.removeItem('mariwasa_pending_general_extracted');
                  }
                } catch {
                  // ignore storage errors
                }
              }}
              onProfileChange={(next) => setProfile(next)}
              onComplete={handleWizardComplete}
            />
          )}

          {stage === 'recommendations' && (
            <div className="space-y-4">
              {recommendations.length > 0 ? (
                <>
                  <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-stretch">
                    {recommendations.map((item, idx) => {
                      const job = item.job;
                      const jid = String(job.job_id || job.id);
                      const cleanReasons = sanitizeRecommendationReasons(item.reasons);
                      const isSaved = savedIds.has(jid);
                      const canChoose = canChooseRecommendedJob({
                        atApplicationLimit: atLimit,
                        jobId: jid,
                      });

                      return (
                        <div
                          key={jid || idx}
                          className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 shadow-2xs space-y-4 flex flex-col justify-between"
                        >
                          <div className="space-y-4">
                          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                            <div className="space-y-1 min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                {job.department && (
                                  <span className="text-xs font-medium px-2.5 py-0.5 rounded-md bg-slate-100 text-slate-700">
                                    {job.department}
                                  </span>
                                )}
                                {job.closing_soon && (
                                  <span className="text-xs font-medium px-2.5 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200">
                                    Closing soon
                                  </span>
                                )}
                                {job.require_resume_upload && (
                                  <span className="text-xs font-medium px-2.5 py-0.5 rounded-md bg-rose-50 text-[#D10043] border border-rose-200">
                                    Resume/CV required
                                  </span>
                                )}
                              </div>
                              <h2 className="text-base sm:text-lg font-semibold text-slate-900">
                                {job.job_title}
                              </h2>
                              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                                {job.location && (
                                  <span className="inline-flex items-center gap-1">
                                    <MapPin className="w-3.5 h-3.5 text-slate-400" />
                                    {job.location}
                                  </span>
                                )}
                                {job.job_type && (
                                  <span className="inline-flex items-center gap-1">
                                    <Clock className="w-3.5 h-3.5 text-slate-400" />
                                    {job.job_type}
                                  </span>
                                )}
                                {job.closing_at && (
                                  <span>
                                    Applications close on{' '}
                                    {new Date(job.closing_at).toLocaleDateString()}
                                  </span>
                                )}
                              </div>
                            </div>

                            <button
                              type="button"
                              onClick={() => handleToggleBookmark(jid)}
                              aria-label={isSaved ? 'Remove saved position' : 'Save position'}
                              className={`self-start inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
                                isSaved
                                  ? 'border-amber-200 bg-amber-50 text-amber-800'
                                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                              }`}
                            >
                              <Bookmark
                                className={`w-3.5 h-3.5 ${isSaved ? 'fill-amber-500 text-amber-500' : ''}`}
                              />
                              {isSaved ? 'Saved' : 'Save'}
                            </button>
                          </div>

                          {cleanReasons.length > 0 && (
                            <div className="rounded-lg bg-slate-50 border border-slate-200/80 px-4 py-3 space-y-1.5">
                              <p className="text-xs font-semibold text-slate-700">
                                Why this role may suit your profile
                              </p>
                              <ul className="space-y-1">
                                {cleanReasons.map((reason, rIdx) => (
                                  <li
                                    key={rIdx}
                                    className="flex items-start gap-2 text-sm text-slate-700"
                                  >
                                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                                    <span>{reason}</span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}

                          </div>

                          <div className="grid grid-cols-1 min-[380px]:grid-cols-2 sm:flex sm:flex-wrap items-center justify-end gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => setDetailsJob(job)}
                              className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center justify-center cursor-pointer"
                            >
                              View details
                            </button>
                            <button
                              type="button"
                              disabled={!canChoose}
                              onClick={() => handleChoosePosition(jid)}
                              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 text-white text-xs sm:text-sm font-medium hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                            >
                              Choose this position
                              <ArrowRight className="w-4 h-4 shrink-0" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              ) : (
                <div className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8 space-y-5">
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-lg bg-slate-100 text-slate-600 flex items-center justify-center shrink-0">
                      <Briefcase className="w-5 h-5" />
                    </div>
                    <div className="space-y-1">
                      <h2 className="text-base font-semibold text-slate-900">
                        No suggested open positions right now
                      </h2>
                      <p className="text-sm text-slate-700 leading-relaxed">{emptyMessage}</p>
                    </div>
                  </div>

                  <label className="flex items-start gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={notifyNewOpenings}
                      disabled={togglingNotify}
                      onChange={(e) => handleToggleNotify(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
                    />
                    <span className="text-sm text-slate-800">
                      <span className="font-medium inline-flex items-center gap-1.5">
                        <Bell className="w-3.5 h-3.5 text-slate-600" />
                        Notify me of new openings
                      </span>
                      <span className="block text-xs text-slate-500 mt-0.5">
                        Receive an in-app notification when new positions are posted. Your profile
                        is saved and ready for future applications.
                      </span>
                    </span>
                  </label>

                  <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setStage('form')}
                      className="px-4 py-2 rounded-lg border border-slate-300 bg-white text-sm font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center justify-center cursor-pointer"
                    >
                      Edit my profile
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate('/candidate/findjobs')}
                      className="px-4 py-2 rounded-lg bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 inline-flex items-center justify-center cursor-pointer"
                    >
                      Browse all open positions
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </main>
      </div>

      <CandidateJobDetailsModal
        isOpen={Boolean(detailsJob)}
        onClose={() => setDetailsJob(null)}
        job={
          detailsJob
            ? ({
                ...detailsJob,
                title: detailsJob.job_title,
                is_active: detailsJob.status === 'ACTIVE',
              } as any)
            : null
        }
        onApply={(id) => {
          setDetailsJob(null);
          if (id) handleChoosePosition(String(id));
        }}
        isBookmarked={detailsJob ? savedIds.has(String(detailsJob.job_id || detailsJob.id)) : false}
        onToggleBookmark={(id) => {
          if (id) handleToggleBookmark(String(id));
        }}
      />
    </div>
  );
};

export default GeneralApplicationFlow;
