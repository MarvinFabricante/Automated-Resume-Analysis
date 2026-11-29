'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from '@/utils/navigation';
import { useSelector } from 'react-redux';
import toast from 'react-hot-toast';
import {
  Briefcase,
  Building2,
  MapPin,
  Bookmark,
  BookmarkCheck,
  Bell,
  BellRing,
  CheckCircle2,
  Edit3,
  Loader2,
  ArrowRight,
  SearchX,
} from 'lucide-react';
import { RootState } from '../../redux/store';
import recruitmentFlowService, {
  ApplicantProfileData,
  EMPTY_PROFILE,
  GeneralRecommendationsResponse,
  buildFormSnapshot,
} from '../../services/recruitmentFlowService';
import ApplicationFormWizard from '../../components/application/ApplicationFormWizard';
import ReminderModal from '../../components/application/ReminderModal';
import Header from '../../components/layout/Header';
import Sidebar from '../../components/layout/Sidebar';

type GeneralStage = 'loading' | 'form' | 'results';

const GeneralApplicationFlow: React.FC = () => {
  const navigate = useNavigate();
  const { user: accountEmail } = useSelector((state: RootState) => state.auth);

  const [stage, setStage] = useState<GeneralStage>('loading');
  const [profile, setProfile] = useState<ApplicantProfileData>(EMPTY_PROFILE);
  const [loadingRecs, setLoadingRecs] = useState(false);
  const [recsData, setRecsData] = useState<GeneralRecommendationsResponse | null>(null);
  const [savedIds, setSavedIds] = useState<Set<string>>(new Set());
  const [notifyOpenings, setNotifyOpenings] = useState(false);
  const [togglingNotify, setTogglingNotify] = useState(false);

  const [tipsModalOpen, setTipsModalOpen] = useState(false);
  const [shownTipsOnce, setShownTipsOnce] = useState(false);

  useEffect(() => {
    let active = true;
    const loadProfile = async () => {
      try {
        const res = await recruitmentFlowService.getMyProfile();
        if (!active) return;
        const prof = res.data;
        setProfile(prof);
        setSavedIds(new Set(prof.saved_job_ids || []));
        setNotifyOpenings(!!prof.notify_new_openings);
        setStage('form');
        if (!prof.dismissed_tip_modals?.before_upload && !shownTipsOnce) {
          setTipsModalOpen(true);
          setShownTipsOnce(true);
        }
      } catch {
        if (!active) return;
        setStage('form');
      }
    };
    loadProfile();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleTipsComplete = async (opts?: {
    dontShowAgain?: boolean;
    consentGiven?: boolean;
  }) => {
    setTipsModalOpen(false);
    if (opts?.consentGiven !== undefined && opts.consentGiven !== profile.ai_consent_given) {
      try {
        const res = await recruitmentFlowService.recordAIConsent(opts.consentGiven, 'v1');
        setProfile(res.data);
      } catch {
        // ignore
      }
    }
    if (opts?.dontShowAgain) {
      const nextDismissed = { ...(profile.dismissed_tip_modals || {}), before_upload: true };
      setProfile((prev) => ({ ...prev, dismissed_tip_modals: nextDismissed }));
      recruitmentFlowService
        .saveMyProfile({ dismissed_tip_modals: nextDismissed })
        .catch(() => {});
    }
  };

  const fetchRecommendations = useCallback(async (confirmedProfile: ApplicantProfileData) => {
    setProfile(confirmedProfile);
    setLoadingRecs(true);
    setStage('results');
    try {
      const res = await recruitmentFlowService.getGeneralRecommendations(
        buildFormSnapshot(confirmedProfile)
      );
      setRecsData(res.data);
      setNotifyOpenings(!!res.data.notify_new_openings);
      const saved = new Set<string>(confirmedProfile.saved_job_ids || []);
      (res.data.recommendations || []).forEach((r) => {
        if (r.saved) saved.add(r.job_id);
      });
      setSavedIds(saved);
    } catch (err: any) {
      toast.error(
        err?.response?.data?.detail ||
          'Could not find matching positions right now. Please try again.'
      );
      setStage('form');
    } finally {
      setLoadingRecs(false);
    }
  }, []);

  const handleToggleSave = async (jobId: string) => {
    const currentlySaved = savedIds.has(jobId);
    const next = new Set(savedIds);
    if (currentlySaved) next.delete(jobId);
    else next.add(jobId);
    setSavedIds(next);

    try {
      if (currentlySaved) {
        await recruitmentFlowService.unsaveJob(jobId);
        toast.success('Removed from saved jobs.');
      } else {
        await recruitmentFlowService.saveJob(jobId);
        toast.success('Saved for later.');
      }
    } catch {
      // revert on error
      setSavedIds(savedIds);
      toast.error('Could not update saved job.');
    }
  };

  const handleToggleNotify = async () => {
    setTogglingNotify(true);
    const nextVal = !notifyOpenings;
    try {
      await recruitmentFlowService.setNotifyOpenings(nextVal);
      setNotifyOpenings(nextVal);
      toast.success(
        nextVal
          ? 'We will notify you when new matching openings are posted.'
          : 'New opening alerts turned off.'
      );
    } catch {
      toast.error('Could not update notification preference.');
    } finally {
      setTogglingNotify(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50/70 flex flex-col">
      <Header />
      <div className="flex flex-1 min-w-0">
        <Sidebar />
        <main className="flex-1 min-w-0 py-6 px-4 sm:px-6 lg:px-8">
          <div className="max-w-4xl mx-auto space-y-6">
        {/* Page Header */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[#D60041]">
              General Application
            </p>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 mt-0.5">
              Find Open Positions That Fit Your Background
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 mt-1">
              Complete your profile once (optionally uploading a resume to fill in the form). We
              will recommend suitable active roles and reuse your profile when you apply.
            </p>
          </div>
          {stage === 'results' && (
            <button
              type="button"
              onClick={() => setStage('form')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs sm:text-sm font-semibold text-slate-700 hover:border-[#D60041] hover:text-[#D60041] shrink-0"
            >
              <Edit3 className="w-4 h-4" />
              Edit My Profile
            </button>
          )}
        </div>

        {stage === 'loading' && (
          <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center space-y-3">
            <Loader2 className="w-8 h-8 animate-spin text-[#D60041] mx-auto" />
            <p className="text-sm font-medium text-slate-700">Loading your saved profile...</p>
          </div>
        )}

        {stage === 'form' && (
          <ApplicationFormWizard
            initialProfile={profile}
            accountEmail={accountEmail || profile.account_email}
            finalButtonLabel="Find Matching Open Positions"
            submittingFinal={loadingRecs}
            onOpenTips={() => setTipsModalOpen(true)}
            onProfileChange={setProfile}
            onComplete={fetchRecommendations}
          />
        )}

        {stage === 'results' && (
          <div className="space-y-4">
            {loadingRecs ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-8 space-y-4">
                <div className="flex items-center gap-3">
                  <Loader2 className="w-5 h-5 animate-spin text-[#D60041]" />
                  <p className="text-sm font-semibold text-slate-900">
                    Looking for open positions that match your profile...
                  </p>
                </div>
                <div className="space-y-3 animate-pulse">
                  <div className="h-28 rounded-xl bg-slate-100" />
                  <div className="h-28 rounded-xl bg-slate-100" />
                </div>
              </div>
            ) : !recsData || recsData.recommendations.length === 0 ? (
              /* Respectful empty state with Notify Me toggle */
              <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center space-y-4 shadow-xs">
                <div className="h-14 w-14 rounded-2xl bg-slate-100 flex items-center justify-center mx-auto">
                  <SearchX className="w-7 h-7 text-slate-500" />
                </div>
                <h2 className="text-lg sm:text-xl font-bold text-slate-900">
                  No Matching Openings Right Now
                </h2>
                <p className="text-sm text-slate-600 max-w-lg mx-auto leading-relaxed">
                  {recsData?.empty_message ||
                    "We couldn't find an open position that matches your profile right now. You can check again when new positions are posted."}
                </p>

                <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
                  <button
                    type="button"
                    disabled={togglingNotify}
                    onClick={handleToggleNotify}
                    className={`inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold transition-colors ${
                      notifyOpenings
                        ? 'bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100'
                        : 'bg-[#D60041] text-white hover:bg-[#b80037]'
                    }`}
                  >
                    {notifyOpenings ? (
                      <>
                        <BellRing className="w-4 h-4" />
                        Notifications on for new openings
                      </>
                    ) : (
                      <>
                        <Bell className="w-4 h-4" />
                        Notify me of new openings
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => navigate('/candidate/findjobs')}
                    className="rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    View All Open Positions
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3 px-1">
                  <div>
                    <h2 className="text-base sm:text-lg font-bold text-slate-900">
                      Recommended Open Positions ({recsData.recommendations.length})
                    </h2>
                    <p className="text-xs sm:text-sm text-slate-600">
                      Ordered from best fit for your profile. Choosing a role takes you straight to
                      follow-up questions — no need to re-enter your details.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={togglingNotify}
                    onClick={handleToggleNotify}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
                      notifyOpenings
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                        : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                    }`}
                  >
                    {notifyOpenings ? (
                      <BellRing className="w-3.5 h-3.5" />
                    ) : (
                      <Bell className="w-3.5 h-3.5" />
                    )}
                    {notifyOpenings ? 'Notifying on new openings' : 'Notify me of new openings'}
                  </button>
                </div>

                {/* STRICTLY ZERO PERCENTAGES OR SCORES */}
                <div className="space-y-4">
                  {recsData.recommendations.map((job) => {
                    const isSaved = savedIds.has(job.job_id);
                    return (
                      <article
                        key={job.job_id}
                        className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-xs hover:border-rose-200 transition-colors space-y-4"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                          <div>
                            <h3 className="text-lg font-bold text-slate-900">{job.job_title}</h3>
                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs sm:text-sm text-slate-600 mt-1">
                              <span className="inline-flex items-center gap-1">
                                <Building2 className="w-3.5 h-3.5 text-slate-400" />
                                {job.department}
                              </span>
                              <span className="inline-flex items-center gap-1">
                                <MapPin className="w-3.5 h-3.5 text-slate-400" />
                                {job.location}
                              </span>
                              <span className="inline-flex items-center gap-1">
                                <Briefcase className="w-3.5 h-3.5 text-slate-400" />
                                {job.job_type}
                              </span>
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => handleToggleSave(job.job_id)}
                            aria-label={isSaved ? 'Remove from saved jobs' : 'Save job for later'}
                            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors shrink-0 ${
                              isSaved
                                ? 'border-rose-200 bg-rose-50 text-[#D60041]'
                                : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                            }`}
                          >
                            {isSaved ? (
                              <>
                                <BookmarkCheck className="w-4 h-4" /> Saved
                              </>
                            ) : (
                              <>
                                <Bookmark className="w-4 h-4" /> Save for later
                              </>
                            )}
                          </button>
                        </div>

                        {/* Plain-language reasons (1-2 reasons, NO percentages) */}
                        {job.reasons && job.reasons.length > 0 && (
                          <div className="rounded-xl bg-emerald-50/70 border border-emerald-200/80 p-3.5 space-y-1.5">
                            <p className="text-xs font-bold uppercase tracking-wider text-emerald-800">
                              Why this fits your background
                            </p>
                            <ul className="space-y-1">
                              {job.reasons.slice(0, 2).map((reason, idx) => (
                                <li
                                  key={idx}
                                  className="flex items-start gap-2 text-xs sm:text-sm text-emerald-950"
                                >
                                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                                  <span>{reason}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}

                        <p className="text-xs sm:text-sm text-slate-600 line-clamp-2">
                          {job.description}
                        </p>

                        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
                          <button
                            type="button"
                            onClick={() => navigate(`/job-details/${job.job_id}`)}
                            className="text-xs sm:text-sm font-semibold text-slate-600 hover:text-slate-900 hover:underline"
                          >
                            View full job details
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              navigate(`/candidate/apply/${job.job_id}?stage=followups`)
                            }
                            className="inline-flex items-center gap-1.5 rounded-xl bg-[#D60041] px-4 py-2 text-sm font-semibold text-white hover:bg-[#b80037] transition-colors"
                          >
                            Choose &amp; Continue
                            <ArrowRight className="w-4 h-4" />
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        )}
          </div>
        </main>
      </div>

      <ReminderModal
        open={tipsModalOpen}
        context="before_upload"
        initialConsentGiven={!!profile.ai_consent_given}
        onClose={() => setTipsModalOpen(false)}
        onComplete={handleTipsComplete}
      />
    </div>
  );
};

export default GeneralApplicationFlow;
