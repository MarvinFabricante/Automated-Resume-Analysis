'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from '@/utils/navigation';
import toast from 'react-hot-toast';
import { AlertCircle, ArrowLeft, CheckCircle2, Info, Loader2 } from 'lucide-react';
import Header from '../../components/layout/Header';
import Footer from '../../components/layout/Footer';
import ApplicationFormWizard, { mergeApplicantProfile } from '../../components/application/ApplicationFormWizard';
import ReminderModal, { ReminderContext, ReminderTipsButton } from '../../components/application/ReminderModal';
import GuestBanner from '../../components/guest/GuestBanner';
import GuestAuthSubmitModal from '../../components/guest/GuestAuthSubmitModal';
import TurnstileWidget from '../../components/guest/TurnstileWidget';
import guestFlowService, { GuestConfigResponse, GuestSessionData } from '../../services/guestFlowService';
import {
  ApplicantJobSummary,
  ApplicantProfileData,
  FollowupQuestionItem,
  SoftEligibilityCheckResponse,
  buildFormSnapshot,
} from '../../services/recruitmentFlowService';
import {
  NEUTRAL_BELOW_MINIMUM_MESSAGE,
  SUBMIT_ANYWAY_CONFIRMATION_TEXT,
  areAllFollowupsAnswered,
  buildFollowupAnswersPayload,
  stripApplicantPercentages,
} from '../../utils/softEligibilityHelpers';
import { hasAttachedResume } from '../../utils/applicationFormHelpers';

type Stage = 'loading' | 'blocked' | 'form' | 'verify_followups' | 'followups' | 'result';
type AnswerMap = Record<string, { answer?: string; details?: string; years?: string | number | null }>;

const ANSWER_LABELS: Record<string, string> = {
  yes: 'Yes',
  some: 'Some experience',
  no: 'No',
};

const errorDetail = (err: any, fallback: string) => {
  const d = err?.response?.data?.detail;
  if (typeof d === 'string') return stripApplicantPercentages(d);
  return fallback;
};

const GuestSpecificJobApplyFlow: React.FC = () => {
  const navigate = useNavigate();
  const params = useParams<{ jobId?: string }>();
  const jobId = String(params.jobId || '');

  const [stage, setStage] = useState<Stage>('loading');
  const [blockedMessage, setBlockedMessage] = useState('');
  const [config, setConfig] = useState<GuestConfigResponse | null>(null);
  const [sessionData, setSessionData] = useState<GuestSessionData | null>(null);
  const [job, setJob] = useState<ApplicantJobSummary | null>(null);
  const [profile, setProfile] = useState<ApplicantProfileData | null>(null);
  const [savingForm, setSavingForm] = useState(false);
  const [discarding, setDiscarding] = useState(false);

  const [questions, setQuestions] = useState<FollowupQuestionItem[]>([]);
  const [answers, setAnswers] = useState<AnswerMap>({});
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<SoftEligibilityCheckResponse | null>(null);

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [acknowledging, setAcknowledging] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileReset, setTurnstileReset] = useState(0);

  const [reminder, setReminder] = useState<ReminderContext | null>(null);
  const pendingAfterReminder = useRef<(() => void) | null>(null);

  const mapSessionToProfile = (sess: GuestSessionData): ApplicantProfileData => {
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

  const runCheck = useCallback(
    async (currentProfile: ApplicantProfileData, qs: FollowupQuestionItem[], ans: AnswerMap) => {
      setChecking(true);
      try {
        const payloadAnswers = buildFollowupAnswersPayload(qs, ans);
        const res = await guestFlowService.runEligibilityCheck(
          jobId,
          buildFormSnapshot(currentProfile),
          payloadAnswers,
          qs
        );
        setResult(res.data);
        setStage('result');
      } catch (err) {
        toast.error(errorDetail(err, 'Could not check your details right now. Please try again.'));
      } finally {
        setChecking(false);
      }
    },
    [jobId]
  );

  useEffect(() => {
    if (!jobId) return;
    let active = true;
    setStage('loading');
    Promise.all([guestFlowService.getConfig(), guestFlowService.startSpecificJob(jobId)])
      .then(async ([cfgRes, startRes]) => {
        if (!active) return;
        setConfig(cfgRes.data);
        setJob(startRes.data.job);
        const sess = startRes.data.session;
        setSessionData(sess);
        const loadedProfile = mapSessionToProfile(sess);
        setProfile(loadedProfile);

        const requestedStage =
          typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('stage') : null;
        const hasPopulatedForm = Boolean(loadedProfile.personal_info?.full_name?.trim());

        if (requestedStage === 'followups' && hasPopulatedForm) {
          if (Boolean(startRes.data.job?.require_resume_upload) && !hasAttachedResume(loadedProfile)) {
            toast('This position requires a resume/CV upload. Please upload your resume first.');
            setStage('form');
            return;
          }
          if (cfgRes.data?.turnstile_enabled) {
            setStage('verify_followups');
            return;
          }
          try {
            const fq = await guestFlowService.getFollowupQuestions(jobId, buildFormSnapshot(loadedProfile), []);
            if (!active) return;
            const qs = fq.data.questions || [];
            setQuestions(qs);
            if (qs.length === 0) {
              await runCheck(loadedProfile, [], {});
            } else {
              setStage('followups');
            }
            return;
          } catch {
            // fallback to form
          }
        }
        setStage('form');
      })
      .catch((err) => {
        if (!active) return;
        setBlockedMessage(errorDetail(err, 'This position cannot accept applications right now.'));
        setStage('blocked');
      });

    return () => {
      active = false;
    };
  }, [jobId, runCheck]);

  const handleSaveGuestDraft = useCallback(
    async (nextProfile: ApplicantProfileData, step: number) => {
      const res = await guestFlowService.updateDraft({
        selected_job_id: jobId,
        draft_step: step,
        form_snapshot: buildFormSnapshot(nextProfile),
        field_sources: nextProfile.field_sources,
        uncertain_fields: nextProfile.uncertain_fields,
      });
      if (res.data?.session) setSessionData(res.data.session);
    },
    [jobId]
  );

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
        localStorage.removeItem(`mariwasa_guest_app_draft_guest_job_${jobId}`);
      }
      toast.success('Your temporary guest data has been deleted.');
      navigate('/careerspage');
    } catch {
      toast.error('Could not discard session.');
    } finally {
      setDiscarding(false);
    }
  };

  const fetchFollowupsWithToken = async (
    targetProfile: ApplicantProfileData,
    tok?: string | null
  ) => {
    setSavingForm(true);
    try {
      const existing = buildFollowupAnswersPayload(questions, answers);
      const fq = await guestFlowService.getFollowupQuestions(
        jobId,
        buildFormSnapshot(targetProfile),
        existing,
        tok
      );
      setTurnstileReset((n) => n + 1);
      setTurnstileToken(null);
      const qs = fq.data.questions || [];
      const prefilled: AnswerMap = { ...answers };
      qs.forEach((q) => {
        if (!prefilled[q.id] && q.current_answer) {
          prefilled[q.id] = {
            answer: q.current_answer,
            details: q.current_details || '',
            years: q.current_years ?? '',
          };
        }
      });
      setQuestions(qs);
      setAnswers(prefilled);

      if (qs.length === 0) {
        await runCheck(targetProfile, [], {});
      } else {
        setStage('followups');
      }
    } catch (err) {
      toast.error(errorDetail(err, 'Could not continue to follow-up questions.'));
    } finally {
      setSavingForm(false);
    }
  };

  const handleFormComplete = async (completed: ApplicantProfileData) => {
    setSavingForm(true);
    try {
      await handleSaveGuestDraft(completed, 8);
      setProfile(completed);
      if (config?.turnstile_enabled && !turnstileToken) {
        setStage('verify_followups');
        return;
      }
    } catch (err) {
      toast.error(errorDetail(err, 'Could not save your draft details.'));
      setSavingForm(false);
      return;
    }
    setSavingForm(false);
    await fetchFollowupsWithToken(completed, turnstileToken);
  };

  const setAnswer = (id: string, patch: Partial<AnswerMap[string]>) =>
    setAnswers((prev) => ({ ...prev, [id]: { ...(prev[id] || {}), ...patch } }));

  const handleProceedPassed = () => {
    setAuthModalOpen(true);
  };

  const handleConfirmSubmitAnyway = async () => {
    if (!result) return;
    setAcknowledging(true);
    try {
      await guestFlowService.acknowledgeBelowMinimum(result.inputs_hash);
      setConfirmOpen(false);
      setAuthModalOpen(true);
    } catch (err) {
      toast.error(errorDetail(err, 'Could not record your confirmation. Please run the check again.'));
    } finally {
      setAcknowledging(false);
    }
  };

  const allAnswered = areAllFollowupsAnswered(questions, answers);
  const tipsContext: ReminderContext =
    stage === 'form' ? 'before_upload' : stage === 'followups' ? 'before_followups' : 'before_submit';

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col text-slate-900 overflow-x-clip">
      <Header />
      <main className="flex-1 max-w-5xl w-full mx-auto px-3.5 sm:px-6 py-5 sm:py-8 space-y-5 min-w-0">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="min-w-0">
            <button
              type="button"
              onClick={() => navigate('/careerspage')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 mb-2 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
              <span>Back to Open Positions</span>
            </button>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-950 break-words leading-snug">
              {job ? `Apply: ${job.job_title}` : 'Apply for This Position'}
            </h1>
            {job?.closing_at && (
              <p className="text-xs text-slate-600 mt-1">
                Applications close on {new Date(job.closing_at).toLocaleDateString()}
                {job.closing_soon ? ' · Closing soon' : ''}
              </p>
            )}
          </div>
          {stage !== 'loading' && stage !== 'blocked' && (
            <div className="shrink-0 self-start">
              <ReminderTipsButton onClick={() => setReminder(tipsContext)} />
            </div>
          )}
        </div>

        <GuestBanner ttlHours={config?.ttl_hours || 24} onDiscard={handleDiscard} discarding={discarding} />

        {stage === 'loading' && (
          <div className="rounded-xl border border-slate-200 bg-white p-8 flex items-center justify-center gap-2.5 text-sm text-slate-600">
            <Loader2 className="w-4 h-4 animate-spin text-slate-500" />
            Checking this position...
          </div>
        )}

        {stage === 'blocked' && (
          <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
            <div className="flex items-start gap-2.5 text-sm text-slate-800">
              <AlertCircle className="w-5 h-5 text-slate-500 shrink-0" />
              <p>{blockedMessage}</p>
            </div>
            <button
              type="button"
              onClick={() => navigate('/careerspage')}
              className="px-4 py-2 rounded-lg bg-slate-900 text-white text-sm cursor-pointer"
            >
              See other positions
            </button>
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
            requiredDocuments={job?.required_documents || []}
            requireResumeUpload={Boolean(job?.require_resume_upload)}
            initialPendingExtractedData={sessionData?.extracted_data || null}
            onDiscardGuestExtractedData={async () => {
              const res = await guestFlowService.updateDraft({ discard_extracted_data: true });
              if (res.data?.session) setSessionData(res.data.session);
            }}
            finalButtonLabel="Continue"
            submittingFinal={savingForm}
            applicationSessionKey={`guest_job_${jobId}`}
            onSaveGuestDraft={handleSaveGuestDraft}
            onUploadGuestResume={handleUploadGuestResume}
            onRecordGuestConsent={handleRecordGuestConsent}
            onComplete={handleFormComplete}
            onProfileChange={setProfile}
          />
        )}

        {stage === 'verify_followups' && profile && (
          <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 space-y-4 shadow-2xs">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Quick Verification Before Follow-Up Questions</h2>
                <p className="text-xs sm:text-sm text-slate-600 mt-0.5 leading-relaxed">
                  Complete the security check below so we can prepare tailored follow-up questions for this position.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setStage('form')}
                className="text-xs font-semibold text-[#D10043] hover:underline shrink-0 self-start cursor-pointer"
              >
                Back to Application Form
              </button>
            </div>

            <div className="overflow-x-auto max-w-full">
              <TurnstileWidget
                enabled={Boolean(config?.turnstile_enabled)}
                siteKey={config?.turnstile_site_key}
                onToken={setTurnstileToken}
                resetSignal={turnstileReset}
              />
            </div>

            <div className="flex justify-end pt-2 border-t border-slate-200">
              <button
                type="button"
                disabled={savingForm || (Boolean(config?.turnstile_enabled) && !turnstileToken)}
                onClick={() => fetchFollowupsWithToken(profile, turnstileToken)}
                className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 inline-flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                {savingForm && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>Continue to Follow-Up Questions</span>
              </button>
            </div>
          </div>
        )}

        {stage === 'followups' && (
          <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 space-y-5 shadow-2xs">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Quick Follow-Up Questions</h2>
                <p className="text-xs sm:text-sm text-slate-600 mt-0.5 leading-relaxed">
                  Please answer honestly — your details were not yet confirmed for these requirements.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setStage('form')}
                className="text-xs font-semibold text-[#D10043] hover:underline shrink-0 self-start cursor-pointer"
              >
                Back to Application Form
              </button>
            </div>

            <div className="space-y-4">
              {questions.map((q, idx) => {
                const current = answers[q.id] || {};
                const selected = (current.answer || '').toLowerCase();
                return (
                  <div key={q.id} className="rounded-xl border border-slate-200 p-3.5 sm:p-4 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                      <p className="text-sm font-semibold text-slate-900 leading-snug break-words">
                        {idx + 1}. {q.question}
                      </p>
                      {q.match_hint === 'possible_match' && q.related_profile_evidence && (
                        <span className="text-[11px] rounded-md bg-slate-100 border border-slate-200 px-2 py-0.5 text-slate-600 shrink-0 self-start break-words">
                          Found: {q.related_profile_evidence}
                        </span>
                      )}
                    </div>
                    {q.helper_text && <p className="text-xs text-slate-500">{q.helper_text}</p>}

                    <div className="flex flex-wrap gap-2">
                      {(q.options || ['yes', 'some', 'no']).map((opt) => (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => setAnswer(q.id, { answer: opt })}
                          className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                            selected === opt
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                          }`}
                        >
                          {ANSWER_LABELS[opt] || opt}
                        </button>
                      ))}
                    </div>

                    {(selected === 'yes' || selected === 'some') && (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
                        {q.ask_years && (
                          <input
                            type="number"
                            min={0}
                            step="0.5"
                            value={current.years ?? ''}
                            onChange={(e) => setAnswer(q.id, { years: e.target.value })}
                            placeholder="Years of experience"
                            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                          />
                        )}
                        <input
                          type="text"
                          value={current.details || ''}
                          onChange={(e) => setAnswer(q.id, { details: e.target.value })}
                          placeholder="Brief details or examples (optional)"
                          className={`rounded-lg border border-slate-300 px-3 py-1.5 text-xs ${
                            q.ask_years ? 'sm:col-span-2' : 'sm:col-span-3'
                          }`}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="flex justify-end pt-3 border-t border-slate-200">
              <button
                type="button"
                disabled={!allAnswered || checking}
                onClick={() => profile && runCheck(profile, questions, answers)}
                className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 inline-flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                {checking && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>Check Eligibility</span>
              </button>
            </div>
          </div>
        )}

        {stage === 'result' && result && (
          <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 space-y-5 shadow-2xs">
            {result.passed ? (
              <div className="space-y-4">
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">Your Details Are Ready to Submit</h2>
                    <p className="text-xs sm:text-sm text-slate-600 mt-1 leading-relaxed">
                      Sign in or create an account to review your saved details and send your application for{' '}
                      <strong>{job?.job_title}</strong>.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 min-[420px]:grid-cols-2 sm:flex sm:flex-wrap gap-2.5">
                  <button
                    type="button"
                    onClick={handleProceedPassed}
                    className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-[#D10043] hover:bg-[#b00038] text-white text-sm font-semibold cursor-pointer text-center"
                  >
                    Submit Application
                  </button>
                  <button
                    type="button"
                    onClick={() => setStage(questions.length > 0 ? 'followups' : 'form')}
                    className="w-full sm:w-auto px-4 py-2.5 rounded-xl border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer text-center"
                  >
                    Review My Answers
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex items-start gap-3">
                  <Info className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <h2 className="text-base font-semibold text-slate-900 leading-snug">
                      {stripApplicantPercentages(result.neutral_message || '') || NEUTRAL_BELOW_MINIMUM_MESSAGE}
                    </h2>
                    <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                      You can review your answers, explore other open roles, or submit anyway for HR review.
                    </p>
                  </div>
                </div>

                {result.areas_needing_attention?.length > 0 && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 space-y-1.5">
                    <p className="text-xs font-semibold text-amber-900">Areas Needing Attention:</p>
                    <ul className="list-disc pl-5 text-xs text-amber-950 space-y-1">
                      {result.areas_needing_attention.map((a, idx) => (
                        <li key={idx} className="break-words">{stripApplicantPercentages(a)}</li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:flex sm:flex-wrap gap-2.5">
                  <button
                    type="button"
                    onClick={() => setStage(questions.length > 0 ? 'followups' : 'form')}
                    className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 cursor-pointer text-center"
                  >
                    Review My Answers
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmOpen(true)}
                    className="w-full sm:w-auto px-4 py-2.5 rounded-xl border border-slate-300 text-sm font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer text-center"
                  >
                    Submit Anyway
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('/careerspage')}
                    className="w-full sm:w-auto px-4 py-2.5 rounded-xl border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer text-center"
                  >
                    Browse Other Positions
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </main>
      <Footer />

      {confirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="guest-submit-anyway-title"
            className="w-full max-w-md rounded-xl bg-white border border-slate-200 shadow-lg p-5 space-y-4"
          >
            <h2 id="guest-submit-anyway-title" className="text-base font-semibold text-slate-900">
              Submit anyway?
            </h2>
            <p className="text-sm text-slate-700 leading-relaxed">{SUBMIT_ANYWAY_CONFIRMATION_TEXT}</p>
            <div className="grid grid-cols-1 min-[380px]:grid-cols-2 sm:flex sm:justify-end gap-2">
              <button
                type="button"
                disabled={acknowledging}
                onClick={() => setConfirmOpen(false)}
                className="w-full sm:w-auto px-4 py-2.5 rounded-xl border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer text-center"
              >
                Go Back
              </button>
              <button
                type="button"
                disabled={acknowledging}
                onClick={handleConfirmSubmitAnyway}
                className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 inline-flex items-center justify-center gap-1.5 disabled:opacity-60 cursor-pointer"
              >
                {acknowledging && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>Yes, Continue to Sign In</span>
              </button>
            </div>
          </div>
        </div>
      )}

      <GuestAuthSubmitModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={() => {
          setAuthModalOpen(false);
          navigate('/candidate/guest-attach');
        }}
        defaultEmail={profile?.personal_info?.contact_email || ''}
        defaultFullName={profile?.personal_info?.full_name || ''}
      />

      {reminder && (
        <ReminderModal
          open={true}
          context={reminder}
          guestNotice={
            config?.guest_notice ||
            "You can explore without an account. You'll need to sign in or sign up to submit your application."
          }
          onClose={() => {
            pendingAfterReminder.current = null;
            setReminder(null);
          }}
          onComplete={() => {
            setReminder(null);
            const cb = pendingAfterReminder.current;
            pendingAfterReminder.current = null;
            cb?.();
          }}
        />
      )}
    </div>
  );
};

export default GuestSpecificJobApplyFlow;
