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
  Info,
  Loader2,
  MapPin,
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
    <div className="min-h-screen bg-slate-50 flex flex-col text-slate-900">
      <Header />
      <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-5">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div>
            <button
              type="button"
              onClick={() => navigate('/careerspage')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 mb-2 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              Back to Careers
            </button>
            <h1 className="text-xl sm:text-2xl font-semibold text-slate-900">Find Job Suggestions</h1>
            <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
              Upload your resume or fill in the form to see open roles that fit your background.
            </p>
          </div>
        </div>

        <GuestBanner ttlHours={config?.ttl_hours || 24} onDiscard={handleDiscard} discarding={discarding} />

        {stage === 'loading' && (
          <div className="rounded-xl border border-slate-200 bg-white p-8 flex items-center justify-center gap-2.5 text-sm text-slate-600">
            <Loader2 className="w-4 h-4 animate-spin text-slate-500" />
            Starting your guest session...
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
            finalButtonLabel="Find job suggestions"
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
            <div className="rounded-xl border border-slate-200 bg-white p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm sm:text-base font-semibold text-slate-900">
                  Suggested Open Positions
                </h2>
                <p className="text-xs text-slate-600">
                  Choose a position to answer short follow-up questions and preview eligibility.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setStage('form')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5" />
                Edit my details
              </button>
            </div>

            {config?.turnstile_enabled && recommendations.length === 0 && (
              <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
                <p className="text-sm font-medium text-slate-800">
                  Complete the verification below to generate your job suggestions:
                </p>
                <TurnstileWidget
                  enabled={true}
                  siteKey={config.turnstile_site_key}
                  onToken={setTurnstileToken}
                  resetSignal={turnstileReset}
                />
                <button
                  type="button"
                  disabled={!turnstileToken || findingJobs}
                  onClick={() => profile && fetchRecommendations(profile, turnstileToken)}
                  className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                >
                  {findingJobs && <Loader2 className="w-4 h-4 animate-spin" />}
                  Get Job Suggestions
                </button>
              </div>
            )}

            {findingJobs ? (
              <div className="rounded-xl border border-slate-200 bg-white p-8 flex items-center justify-center gap-2.5 text-sm text-slate-600">
                <Loader2 className="w-4 h-4 animate-spin text-slate-500" />
                Finding open roles that fit your profile...
              </div>
            ) : recommendations.length === 0 && !config?.turnstile_enabled ? (
              <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-3">
                <div className="flex items-start gap-2.5 text-sm text-slate-700">
                  <Info className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                  <p>{emptyMessage}</p>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('/careerspage')}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Browse all open positions
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {recommendations.map((item) => {
                  const j = item.job;
                  const reasons = sanitizeRecommendationReasons(item.reasons);
                  return (
                    <div
                      key={j.job_id}
                      className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 hover:border-slate-300 transition-colors"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                        <div>
                          <span className="inline-block px-2.5 py-0.5 rounded-full bg-rose-50 text-[#D10043] text-[11px] font-semibold">
                            {j.department || 'Open Role'}
                          </span>
                          {j.require_resume_upload && (
                            <span className="ml-2 inline-block px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-[11px] font-semibold">
                              Resume/CV required
                            </span>
                          )}
                          <h3 className="text-base font-semibold text-slate-900 mt-1">{j.job_title}</h3>
                          <p className="text-xs text-slate-500 flex items-center gap-1.5 mt-0.5">
                            <MapPin className="w-3.5 h-3.5" />
                            <span>{j.location || 'Mariwasa'}</span>
                            {j.job_type && (
                              <>
                                <span>·</span>
                                <Briefcase className="w-3.5 h-3.5" />
                                <span>{j.job_type}</span>
                              </>
                            )}
                          </p>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => setDetailsJob(j)}
                            className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                          >
                            View details
                          </button>
                          <button
                            type="button"
                            onClick={() => handleChoosePosition(j.job_id)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#D10043] hover:bg-[#b00038] text-white text-xs font-medium cursor-pointer"
                          >
                            Choose this job
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {reasons.length > 0 && (
                        <ul className="space-y-1 text-xs text-slate-700 pt-2 border-t border-slate-100">
                          {reasons.map((r, i) => (
                            <li key={i} className="flex items-start gap-1.5">
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                              <span>{r}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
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
