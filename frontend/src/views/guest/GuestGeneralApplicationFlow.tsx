'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from '@/utils/navigation';
import toast from 'react-hot-toast';
import {
  ArrowLeft,
  ArrowRight,
  Briefcase,
  CheckCircle2,
  Edit3,
  Eye,
  Info,
  Loader2,
  MapPin,
  Sparkles,
} from 'lucide-react';
import Header from '../../components/layout/Header';
import Footer from '../../components/layout/Footer';
import ApplicationFormWizard, { mergeApplicantProfile } from '../../components/application/ApplicationFormWizard';
import CandidateJobDetailsModal from '../../components/modals/candidate/CandidateJobDetailsModal';
import GuestBanner from '../../components/guest/GuestBanner';
import TurnstileWidget from '../../components/guest/TurnstileWidget';
import guestFlowService, { GuestConfigResponse, GuestSessionData } from '../../services/guestFlowService';
import {
  ApplicantJobSummary,
  ApplicantProfileData,
  RecommendedJobCardItem,
  buildFormSnapshot,
} from '../../services/recruitmentFlowService';
import { stripApplicantPercentages } from '../../utils/softEligibilityHelpers';
import { NO_SUITABLE_JOBS_MESSAGE, sanitizeRecommendationReasons } from '../../utils/generalApplicationHelpers';

type Stage = 'loading' | 'form' | 'recommendations';

const GuestGeneralApplicationFlow: React.FC = () => {
  const navigate = useNavigate();

  const [stage, setStage] = useState<Stage>('loading');
  const [config, setConfig] = useState<GuestConfigResponse | null>(null);
  const [sessionData, setSessionData] = useState<GuestSessionData | null>(null);
  const [profile, setProfile] = useState<ApplicantProfileData | null>(null);
  const [findingJobs, setFindingJobs] = useState(false);
  const [discarding, setDiscarding] = useState(false);

  const [recommendations, setRecommendations] = useState<RecommendedJobCardItem[]>([]);
  const [hasFetchedRecommendations, setHasFetchedRecommendations] = useState(false);
  const [emptyMessage, setEmptyMessage] = useState<string>(NO_SUITABLE_JOBS_MESSAGE);
  const [detailsJob, setDetailsJob] = useState<ApplicantJobSummary | null>(null);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileReset, setTurnstileReset] = useState(0);

  const syncProfileFromSession = (sess: GuestSessionData): ApplicantProfileData => {
    const snap = sess.form_snapshot || ({} as any);
    const docs = Array.isArray(snap.documents) ? [...snap.documents] : [];
    if (sess.resume_file_meta && !docs.some((d: any) => d?.type === 'resume')) {
      docs.unshift(sess.resume_file_meta as any);
    }
    return mergeApplicantProfile(
      {
        personal_info: snap.personal_info,
        education_entries: snap.education_entries,
        work_experience_entries: snap.work_experience_entries,
        skills: snap.skills,
        certifications_trainings: snap.certifications_trainings,
        languages: snap.languages,
        availability: snap.availability,
        expected_salary: snap.expected_salary,
        documents: docs,
        field_sources: sess.field_sources || {},
        uncertain_fields: sess.uncertain_fields || [],
        ai_consent_given: Boolean(sess.ai_consent_given),
        ai_consent_at: sess.ai_consent_at,
        draft_step: sess.draft_step || 1,
      },
      snap.personal_info?.contact_email || ''
    );
  };

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [cfgRes, sessRes] = await Promise.all([
          guestFlowService.getConfig(),
          guestFlowService.createOrRefreshSession(),
        ]);
        if (!active) return;
        setConfig(cfgRes.data);
        setSessionData(sessRes.data.session);
        setProfile(syncProfileFromSession(sessRes.data.session));
        setStage('form');
      } catch {
        if (!active) return;
        toast.error('Could not start a temporary guest session. Please try again.');
        navigate('/careerspage');
      }
    })();
    return () => {
      active = false;
    };
  }, [navigate]);

  const handleSaveGuestDraft = useCallback(async (nextProfile: ApplicantProfileData, step: number) => {
    const res = await guestFlowService.updateDraft({
      flow_type: 'general',
      draft_step: step,
      form_snapshot: buildFormSnapshot(nextProfile),
      field_sources: nextProfile.field_sources,
      uncertain_fields: nextProfile.uncertain_fields,
    });
    if (res.data?.session) setSessionData(res.data.session);
  }, []);

  const handleUploadGuestResume = useCallback(async (file: File, tok?: string | null) => {
    const res = await guestFlowService.uploadResume(file, tok);
    if (res.data?.session) setSessionData(res.data.session);
    return res;
  }, []);

  const handleRecordGuestConsent = useCallback(async (consentGiven: boolean) => {
    const res = await guestFlowService.recordConsent(consentGiven);
    if (res.data?.session) setSessionData(res.data.session);
  }, []);

  const handleDiscard = async () => {
    setDiscarding(true);
    try {
      await guestFlowService.discardSession();
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem('mariwasa_guest_app_draft_guest_general');
      }
      toast.success('Your temporary guest data has been deleted.');
      navigate('/careerspage');
    } catch {
      toast.error('Could not discard session.');
    } finally {
      setDiscarding(false);
    }
  };

  const fetchRecommendations = async (targetProfile: ApplicantProfileData, tok?: string | null) => {
    if (config?.turnstile_enabled && !tok) {
      setProfile(targetProfile);
      setStage('recommendations');
      return;
    }
    setFindingJobs(true);
    try {
      const res = await guestFlowService.getRecommendations(buildFormSnapshot(targetProfile), tok);
      setRecommendations(res.data.recommendations || []);
      setHasFetchedRecommendations(true);
      setEmptyMessage(
        res.data.empty_message ? stripApplicantPercentages(res.data.empty_message) : NO_SUITABLE_JOBS_MESSAGE
      );
      setTurnstileReset((n) => n + 1);
      setTurnstileToken(null);
      setStage('recommendations');
    } catch (err: any) {
      const detail = err?.response?.data?.detail;
      toast.error(typeof detail === 'string' ? stripApplicantPercentages(detail) : 'Could not load job suggestions.');
    } finally {
      setFindingJobs(false);
    }
  };

  const handleWizardComplete = async (completed: ApplicantProfileData) => {
    setProfile(completed);
    await handleSaveGuestDraft(completed, 8);
    if (config?.turnstile_enabled && !turnstileToken) {
      setStage('recommendations');
      return;
    }
    await fetchRecommendations(completed, turnstileToken);
  };

  const handleChoosePosition = async (jobId: string) => {
    try {
      await guestFlowService.updateDraft({
        flow_type: 'general',
        selected_job_id: jobId,
        form_snapshot: profile ? buildFormSnapshot(profile) : undefined,
      });
    } catch {
      // proceed
    }
    navigate(`/guest/apply/${encodeURIComponent(jobId)}?stage=followups`);
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col text-slate-900 overflow-x-clip">
      <Header />
      <main className="flex-1 max-w-5xl w-full mx-auto px-3.5 sm:px-6 py-5 sm:py-8 space-y-5 min-w-0">
        <div className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-6 shadow-2xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => navigate('/careerspage')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-[#D10043] transition-colors cursor-pointer py-1"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
              <span>Back to Careers</span>
            </button>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-rose-50 border border-rose-100 text-[11px] font-semibold text-[#D10043]">
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span>Smart Role Discovery</span>
            </span>
          </div>

          <div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-950">
              Find Job Suggestions
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 mt-1 leading-relaxed max-w-2xl">
              Upload your resume or complete your background details below to discover open Mariwasa positions that closely match your skills, education, and work experience.
            </p>
          </div>
        </div>

        <GuestBanner ttlHours={config?.ttl_hours || 24} onDiscard={handleDiscard} discarding={discarding} />

        {stage === 'loading' && (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 flex items-center justify-center gap-2.5 text-sm text-slate-600 shadow-2xs">
            <Loader2 className="w-4 h-4 animate-spin text-[#D10043]" />
            <span>Starting your temporary guest session</span>
          </div>
        )}

        {stage === 'form' && profile && (
          <ApplicationFormWizard
            mode="guest"
            guestNotice={
              config?.guest_notice ||
              "You can explore without an account. You'll need to sign in or sign up to submit your application."
            }
            guestTtlHours={config?.ttl_hours || 24}
            guestAiRemaining={sessionData?.ai_calls_remaining}
            turnstileEnabled={Boolean(config?.turnstile_enabled)}
            turnstileSiteKey={config?.turnstile_site_key}
            initialProfile={profile}
            initialPendingExtractedData={sessionData?.extracted_data || null}
            onDiscardGuestExtractedData={async () => {
              const res = await guestFlowService.updateDraft({ discard_extracted_data: true });
              if (res.data?.session) setSessionData(res.data.session);
            }}
            finalButtonLabel="Find Job Suggestions"
            submittingFinal={findingJobs}
            applicationSessionKey="guest_general"
            onSaveGuestDraft={handleSaveGuestDraft}
            onUploadGuestResume={handleUploadGuestResume}
            onRecordGuestConsent={handleRecordGuestConsent}
            onComplete={handleWizardComplete}
            onProfileChange={setProfile}
          />
        )}

        {stage === 'recommendations' && (
          <div className="space-y-4">
            <div className="rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base sm:text-lg font-bold text-slate-950">
                    Suggested Open Positions
                  </h2>
                  {recommendations.length > 0 && (
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-rose-50 border border-rose-200/80 text-[11px] font-semibold text-[#D10043] tabular-nums">
                      {recommendations.length}{' '}
                      {recommendations.length === 1 ? 'recommended role' : 'recommended roles'}
                    </span>
                  )}
                </div>
                <p className="text-xs sm:text-sm text-slate-600 mt-1 leading-relaxed">
                  Review why each position fits your profile, inspect full job details, or select a role to answer short follow-up questions.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setHasFetchedRecommendations(false);
                  setStage('form');
                }}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer shrink-0 whitespace-nowrap transition-colors"
              >
                <Edit3 className="w-3.5 h-3.5 shrink-0" />
                <span>Edit My Application Details</span>
              </button>
            </div>

            {config?.turnstile_enabled && !hasFetchedRecommendations && (
              <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-3.5 shadow-2xs">
                <p className="text-xs sm:text-sm font-semibold text-slate-800 leading-relaxed">
                  Complete the verification check below to generate your personalized job suggestions:
                </p>
                <div className="overflow-x-auto max-w-full">
                  <TurnstileWidget
                    enabled={true}
                    siteKey={config.turnstile_site_key}
                    onToken={setTurnstileToken}
                    resetSignal={turnstileReset}
                  />
                </div>
                <button
                  type="button"
                  disabled={!turnstileToken || findingJobs}
                  onClick={() => profile && fetchRecommendations(profile, turnstileToken)}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer transition-colors"
                >
                  {findingJobs && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>Generate Job Suggestions</span>
                </button>
              </div>
            )}

            {findingJobs ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-8 flex items-center justify-center gap-2.5 text-sm text-slate-600 shadow-2xs">
                <Loader2 className="w-4 h-4 animate-spin text-[#D10043]" />
                <span>Finding open roles that best fit your background</span>
              </div>
            ) : recommendations.length === 0 && (hasFetchedRecommendations || !config?.turnstile_enabled) ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4 shadow-2xs">
                <div className="flex items-start gap-3 text-xs sm:text-sm text-slate-700 leading-relaxed">
                  <Info className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                  <p>{emptyMessage}</p>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('/careerspage')}
                  className="w-full sm:w-auto inline-flex items-center justify-center px-4 py-2.5 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer transition-colors"
                >
                  Browse All Open Positions
                </button>
              </div>
            ) : (
              <div className="space-y-3.5">
                {recommendations.map((item) => {
                  const j = item.job;
                  const reasons = sanitizeRecommendationReasons(item.reasons);
                  return (
                    <article
                      key={j.job_id}
                      className="rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-6 space-y-4 hover:border-slate-300 shadow-2xs transition-colors"
                    >
                      <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
                        <div className="min-w-0 flex-1 space-y-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-rose-50 border border-rose-200/70 text-[#D10043] text-[11px] font-semibold">
                              {j.department || 'Open Position'}
                            </span>
                            {j.require_resume_upload && (
                              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-[11px] font-semibold">
                                Resume / CV Required
                              </span>
                            )}
                          </div>

                          <h3 className="text-base sm:text-lg font-bold text-slate-950 leading-snug break-words">
                            {j.job_title}
                          </h3>

                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600">
                            <span className="inline-flex items-center gap-1.5 min-w-0">
                              <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                              <span className="break-words">{j.location || 'Mariwasa'}</span>
                            </span>
                            {j.job_type && (
                              <span className="inline-flex items-center gap-1.5">
                                <Briefcase className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                <span>{j.job_type}</span>
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="grid grid-cols-1 min-[380px]:grid-cols-2 md:flex items-center gap-2 w-full md:w-auto shrink-0">
                          <button
                            type="button"
                            onClick={() => setDetailsJob(j)}
                            className="w-full md:w-auto inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <Eye className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                            <span>View Job Details</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleChoosePosition(j.job_id)}
                            className="w-full md:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#D10043] hover:bg-[#b00038] text-white text-xs font-semibold shadow-2xs transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <span>Select This Position</span>
                            <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                          </button>
                        </div>
                      </div>

                      {reasons.length > 0 && (
                        <div className="rounded-xl bg-slate-50/90 border border-slate-200/75 p-3.5 sm:p-4 space-y-2">
                          <p className="text-[11px] font-semibold text-slate-600 uppercase tracking-wide">
                            Why This Position Fits Your Background
                          </p>
                          <ul className="space-y-1.5 text-xs sm:text-[13px] text-slate-700">
                            {reasons.map((r, i) => (
                              <li key={i} className="flex items-start gap-2 leading-relaxed">
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                                <span className="break-words">{r}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </main>
      <Footer />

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
          const jid = id ? String(id) : detailsJob?.job_id;
          setDetailsJob(null);
          if (jid) handleChoosePosition(jid);
        }}
        isBookmarked={false}
        onToggleBookmark={() => {}}
      />
    </div>
  );
};

export default GuestGeneralApplicationFlow;
