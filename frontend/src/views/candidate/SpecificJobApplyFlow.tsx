'use client';

/**
 * Phase 3: Specific Job Application Flow
 * Start check -> before_upload modal -> 8-step form -> follow-up questions (before_followups modal)
 * -> soft eligibility check -> (below: Review my answers / Submit anyway / See other positions)
 * -> before_submit modal -> submit.
 * Applicants never see match percentages, scores, or weights anywhere in this flow.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from '@/utils/navigation';
import { useSelector } from 'react-redux';
import toast from 'react-hot-toast';
import { ArrowLeft, Loader2, AlertCircle, CheckCircle2, Info, CalendarClock, Clock } from 'lucide-react';
import { RootState } from '../../redux/store';
import { ReapplicationCooldownInfo } from '../../types';
import Header from '../../components/layout/Header';
import Sidebar from '../../components/layout/Sidebar';
import { portalPageClassName } from '@/styles/portal';
import ApplicationFormWizard from '../../components/application/ApplicationFormWizard';
import ReminderModal, { ReminderContext, ReminderTipsButton } from '../../components/application/ReminderModal';
import recruitmentFlowService, {
  ApplicantJobSummary,
  ApplicantProfileData,
  FollowupQuestionItem,
  SoftEligibilityCheckResponse,
  buildFormSnapshot,
} from '../../services/recruitmentFlowService';
import { hasAttachedResume, shouldAutoShowReminderModal } from '../../utils/applicationFormHelpers';
import { ExtractedResumeData } from '../../services/recruitmentFlowService';
import {
  NEUTRAL_BELOW_MINIMUM_MESSAGE,
  SUBMIT_ANYWAY_CONFIRMATION_TEXT,
  areAllFollowupsAnswered,
  buildApplicationSubmitPayload,
  buildFollowupAnswersPayload,
  stripApplicantPercentages,
} from '../../utils/softEligibilityHelpers';

type Stage = 'loading' | 'blocked' | 'form' | 'followups' | 'result' | 'submitting';

type AnswerMap = Record<string, { answer?: string; details?: string; years?: string | number | null }>;

const ANSWER_LABELS: Record<string, string> = {
  yes: 'Yes',
  some: 'Some experience',
  no: 'No',
};

const errorDetail = (err: any, fallback: string) => {
  const d = err?.response?.data?.detail;
  if (typeof d === 'string') return stripApplicantPercentages(d);
  if (d && typeof d === 'object' && typeof d.message === 'string') {
    return stripApplicantPercentages(d.message);
  }
  return fallback;
};

const extractCooldownDetail = (err: any): ReapplicationCooldownInfo | null => {
  const d = err?.response?.data?.detail;
  if (d && typeof d === 'object' && d.code === 'REAPPLICATION_COOLDOWN' && d.blocked) {
    return d as ReapplicationCooldownInfo;
  }
  return null;
};

const formatDisplayDate = (iso?: string | null): string | null => {
  if (!iso) return null;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
};

const SubmitAnywayConfirmModal: React.FC<{
  open: boolean;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}> = ({ open, busy, onConfirm, onCancel }) => {
  const goBackRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    goBackRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onCancel();
      if (e.key === 'Tab') {
        const items = [goBackRef.current, confirmRef.current].filter(Boolean) as HTMLElement[];
        const idx = items.indexOf(document.activeElement as HTMLElement);
        e.preventDefault();
        const next = e.shiftKey ? (idx <= 0 ? items.length - 1 : idx - 1) : (idx + 1) % items.length;
        items[next]?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, busy, onCancel]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="submit-anyway-title"
        className="w-full max-w-md rounded-xl bg-white border border-slate-200 shadow-lg p-5 space-y-4"
      >
        <h2 id="submit-anyway-title" className="text-base font-semibold text-slate-900">
          Submit anyway?
        </h2>
        <p className="text-sm text-slate-700 leading-relaxed">{SUBMIT_ANYWAY_CONFIRMATION_TEXT}</p>
        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
          <button
            ref={goBackRef}
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="w-full sm:w-auto px-4 py-2 rounded-lg border border-slate-300 text-sm text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            Go back
          </button>
          <button
            ref={confirmRef}
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className="w-full sm:w-auto px-4 py-2 rounded-lg bg-slate-900 text-white text-sm hover:bg-slate-800 inline-flex items-center justify-center gap-1.5 disabled:opacity-60 cursor-pointer"
          >
            {busy && <Loader2 className="w-4 h-4 animate-spin" />}
            Yes, submit
          </button>
        </div>
      </div>
    </div>
  );
};

const SpecificJobApplyFlow: React.FC = () => {
  const navigate = useNavigate();
  const params = useParams<{ jobId?: string }>();
  const jobId = String(params.jobId || '');
  const { user: accountEmail } = useSelector((state: RootState) => state.auth);

  const [stage, setStage] = useState<Stage>('loading');
  const [blockedMessage, setBlockedMessage] = useState('');
  const [blockedCooldown, setBlockedCooldown] = useState<ReapplicationCooldownInfo | null>(null);
  const [job, setJob] = useState<ApplicantJobSummary | null>(null);
  const [profile, setProfile] = useState<ApplicantProfileData | null>(null);
  const [keepCarriedDocuments, setKeepCarriedDocuments] = useState(false);
  const [pendingGeneralExtracted, setPendingGeneralExtracted] = useState<ExtractedResumeData | null>(null);
  const [savingForm, setSavingForm] = useState(false);

  const [questions, setQuestions] = useState<FollowupQuestionItem[]>([]);
  const [answers, setAnswers] = useState<AnswerMap>({});
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<SoftEligibilityCheckResponse | null>(null);

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [acknowledging, setAcknowledging] = useState(false);

  const [reminder, setReminder] = useState<ReminderContext | null>(null);
  const pendingAfterReminder = useRef<(() => void) | null>(null);

  const sessionKey = `reminders_shown_job_${jobId}`;
  const readShown = (): Record<string, boolean> => {
    try {
      return JSON.parse(sessionStorage.getItem(sessionKey) || '{}');
    } catch {
      return {};
    }
  };
  const markShown = (ctx: ReminderContext) => {
    try {
      sessionStorage.setItem(sessionKey, JSON.stringify({ ...readShown(), [ctx]: true }));
    } catch {
      /* ignore */
    }
  };

  /** Show a reminder modal once per application, then continue with `next`. */
  const withReminder = (ctx: ReminderContext, next: () => void, force = false) => {
    const show = shouldAutoShowReminderModal({
      context: ctx,
      shownInApplication: readShown(),
      dismissedTipModals: profile?.dismissed_tip_modals || {},
      force,
    });
    if (!show) {
      next();
      return;
    }
    pendingAfterReminder.current = next;
    setReminder(ctx);
  };

  // 1. Start check: 3-active limit, job Active, not closed, not full
  useEffect(() => {
    if (!jobId) return;
    let active = true;
    setStage('loading');
    recruitmentFlowService
      .startSpecificJobFlow(jobId)
      .then(async (res) => {
        if (!active) return;
        const loadedJob = res.data.job;
        const loadedProfile = res.data.profile;
        setJob(loadedJob);
        setProfile(loadedProfile);

        const searchParams =
          typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
        const requestedStage = searchParams ? searchParams.get('stage') : null;
        const fromDraft = searchParams?.get('from') === 'draft';
        const hasPopulatedForm = Boolean(
          loadedProfile?.personal_info?.full_name?.trim() &&
            (loadedProfile?.personal_info?.contact_email?.trim() || loadedProfile?.account_email?.trim())
        );

        if (requestedStage === 'followups' || fromDraft) {
          setKeepCarriedDocuments(hasAttachedResume(loadedProfile));
        }

        if (requestedStage === 'followups' && hasPopulatedForm) {
          if (Boolean(loadedJob?.require_resume_upload) && !hasAttachedResume(loadedProfile)) {
            toast('This position requires a resume/CV upload. Please upload your resume first.');
            setStage('form');
            return;
          }
          try {
            const fq = await recruitmentFlowService.getJobFollowupQuestions(
              jobId,
              buildFormSnapshot(loadedProfile),
              []
            );
            if (!active) return;
            const qs = fq.data.questions || [];
            setQuestions(qs);
            if (qs.length === 0) {
              await runCheck(loadedProfile, [], {});
            } else {
              const show = shouldAutoShowReminderModal({
                context: 'before_followups',
                shownInApplication: readShown(),
                dismissedTipModals: loadedProfile?.dismissed_tip_modals || {},
              });
              if (show) {
                pendingAfterReminder.current = () => setStage('followups');
                setReminder('before_followups');
                setStage('followups');
              } else {
                setStage('followups');
              }
            }
            return;
          } catch {
            if (!active) return;
          }
        }

        setStage('form');
        if (typeof sessionStorage !== 'undefined') {
          try {
            const rawPending = sessionStorage.getItem('mariwasa_pending_general_extracted');
            if (rawPending) {
              setPendingGeneralExtracted(JSON.parse(rawPending));
            }
          } catch {
            // ignore
          }
        }
      })
      .catch((err) => {
        if (!active) return;
        if (err?.response?.status === 401) {
          navigate(`/login?redirect=${encodeURIComponent(`/candidate/apply/${jobId}`)}`);
          return;
        }
        const cd = extractCooldownDetail(err);
        setBlockedCooldown(cd);
        setBlockedMessage(
          cd?.message || errorDetail(err, 'This position cannot accept your application right now.')
        );
        setStage('blocked');
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobId]);

  const formSnapshot = useCallback(() => (profile ? buildFormSnapshot(profile) : {}), [profile]);

  const runCheck = async (currentProfile: ApplicantProfileData, qs: FollowupQuestionItem[], ans: AnswerMap) => {
    setChecking(true);
    try {
      const payloadAnswers = buildFollowupAnswersPayload(qs, ans);
      const res = await recruitmentFlowService.runEligibilityCheck(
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
  };

  // 2. Form completed -> save -> follow-up questions
  const handleFormComplete = async (completed: ApplicantProfileData) => {
    setSavingForm(true);
    try {
      const saved = await recruitmentFlowService.saveMyProfile({
        personal_info: completed.personal_info,
        education_entries: completed.education_entries,
        work_experience_entries: completed.work_experience_entries,
        skills: completed.skills,
        certifications_trainings: completed.certifications_trainings,
        languages: completed.languages,
        availability: completed.availability,
        expected_salary: completed.expected_salary,
        documents: completed.documents,
        field_sources: completed.field_sources,
        uncertain_fields: completed.uncertain_fields,
        draft_step: 8,
        confirmed_details_correct: true,
      });
      const nextProfile = saved.data || completed;
      setProfile(nextProfile);

      const existing = buildFollowupAnswersPayload(questions, answers);
      const fq = await recruitmentFlowService.getJobFollowupQuestions(
        jobId,
        buildFormSnapshot(nextProfile),
        existing
      );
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
        await runCheck(nextProfile, [], {});
      } else {
        withReminder('before_followups', () => setStage('followups'));
      }
    } catch (err) {
      toast.error(errorDetail(err, 'Could not save your application form.'));
    } finally {
      setSavingForm(false);
    }
  };

  const setAnswer = (id: string, patch: Partial<AnswerMap[string]>) =>
    setAnswers((prev) => ({ ...prev, [id]: { ...(prev[id] || {}), ...patch } }));

  // 4. Submit (after passed result, or after recorded acknowledgement)
  const submitApplication = async (evaluation: SoftEligibilityCheckResponse) => {
    if (!profile) return;
    setStage('submitting');
    try {
      const payload = buildApplicationSubmitPayload({
        jobId: job?.job_id || jobId,
        profile,
        formSnapshot: buildFormSnapshot(profile),
        followupQuestions: questions,
        followupAnswers: buildFollowupAnswersPayload(questions, answers),
        evaluationId: evaluation.evaluation_id,
        inputsHash: evaluation.inputs_hash,
      });
      await recruitmentFlowService.submitApplication(payload);
      toast.success('Your application was submitted.');
      navigate(`/submissionsuccess/${job?.job_id || jobId}`);
    } catch (err) {
      toast.error(errorDetail(err, 'Your application could not be submitted.'));
      setStage('result');
    }
  };

  const handleProceedPassed = () => {
    if (!result) return;
    withReminder('before_submit', () => submitApplication(result));
  };

  const handleConfirmSubmitAnyway = async () => {
    if (!result) return;
    setAcknowledging(true);
    try {
      await recruitmentFlowService.acknowledgeBelowMinimum(result.evaluation_id, result.inputs_hash);
      setConfirmOpen(false);
      withReminder('before_submit', () => submitApplication(result));
    } catch (err) {
      toast.error(errorDetail(err, 'Could not record your choice. Please run the check again.'));
    } finally {
      setAcknowledging(false);
    }
  };

  const handleReviewAnswers = () => {
    setResult(null);
    setStage(questions.length > 0 ? 'followups' : 'form');
  };

  const allAnswered = areAllFollowupsAnswered(questions, answers);

  const tipsContext: ReminderContext =
    stage === 'form' ? 'before_upload' : stage === 'followups' ? 'before_followups' : 'before_submit';

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col overflow-x-clip">
      <Header />
      <div className="flex flex-1 min-w-0">
        <Sidebar />
        <main className={`${portalPageClassName} min-w-0 space-y-5 overflow-x-clip`}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <button
                type="button"
                onClick={() => navigate('/candidate/findjobs')}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 mb-2 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                Back to positions
              </button>
              <h1 className="text-xl sm:text-2xl font-semibold text-slate-900 break-words">
                {job ? `Apply: ${job.job_title}` : 'Apply for this position'}
              </h1>
              {job?.closing_at && (
                <p className="text-xs text-slate-600 mt-0.5">
                  Applications close on {new Date(job.closing_at).toLocaleDateString()}
                  {job.closing_soon ? ' · Closing soon' : ''}
                </p>
              )}
            </div>
            {stage !== 'loading' && stage !== 'blocked' && (
              <ReminderTipsButton onClick={() => setReminder(tipsContext)} />
            )}
          </div>

          {stage === 'loading' && (
            <div className="rounded-xl border border-slate-200 bg-white p-8 flex items-center justify-center gap-2.5 text-sm text-slate-600">
              <Loader2 className="w-4 h-4 animate-spin text-slate-500" />
              Checking this position
            </div>
          )}

          {stage === 'blocked' && (
            blockedCooldown ? (
              <div
                data-testid="reapplication-cooldown-card"
                className="rounded-2xl border border-amber-200 bg-white shadow-2xs overflow-hidden"
              >
                <div className="bg-amber-50/90 border-b border-amber-200/80 px-5 py-4 flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-amber-100 border border-amber-200 text-amber-700 flex items-center justify-center shrink-0">
                    <CalendarClock className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-800 border border-amber-200/80 mb-1">
                      {blockedCooldown.period_label
                        ? `${blockedCooldown.period_label.charAt(0).toUpperCase()}${blockedCooldown.period_label.slice(1)} Reapplication Waiting Period`
                        : '3-Month Reapplication Waiting Period'}
                    </span>
                    <h2 className="text-base sm:text-lg font-semibold text-slate-900 leading-snug">
                      You cannot reapply for{' '}
                      {blockedCooldown.job_title ? `"${blockedCooldown.job_title}"` : 'this position'}{' '}
                      within {blockedCooldown.period_label || '3 months'}
                    </h2>
                  </div>
                </div>

                <div className="p-5 sm:p-6 space-y-5">
                  <p className="text-sm text-slate-700 leading-relaxed">
                    {blockedCooldown.message}
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3.5">
                      <span className="block text-[11px] font-medium text-slate-500">
                        Previous Outcome
                      </span>
                      <span className="block text-sm font-semibold text-slate-900 mt-0.5">
                        Not Selected
                      </span>
                      {formatDisplayDate(blockedCooldown.decided_at) && (
                        <span className="block text-xs text-slate-500 mt-0.5">
                          Decided on {formatDisplayDate(blockedCooldown.decided_at)}
                        </span>
                      )}
                    </div>

                    <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3.5">
                      <span className="block text-[11px] font-medium text-slate-500">
                        Waiting Period
                      </span>
                      <span className="block text-sm font-semibold text-slate-900 mt-0.5">
                        {blockedCooldown.period_label || '3 months'} ({blockedCooldown.cooldown_days} days)
                      </span>
                      <span className="block text-xs text-slate-500 mt-0.5">
                        Applies to this position only
                      </span>
                    </div>

                    <div className="rounded-xl bg-amber-50/70 border border-amber-200/80 p-3.5">
                      <span className="flex items-center gap-1 text-[11px] font-medium text-amber-800">
                        <Clock className="w-3.5 h-3.5 shrink-0" />
                        <span>Eligible to Reapply On</span>
                      </span>
                      <span className="block text-sm font-semibold text-slate-900 mt-0.5">
                        {formatDisplayDate(blockedCooldown.eligible_at) || 'After waiting period'}
                      </span>
                      <span className="block text-xs text-amber-800 font-medium mt-0.5">
                        {blockedCooldown.remaining_days}{' '}
                        {blockedCooldown.remaining_days === 1 ? 'day' : 'days'} remaining
                      </span>
                    </div>
                  </div>

                  <p className="text-xs text-slate-500 leading-relaxed">
                    This waiting period applies only to this specific role. Your account remains active and you are welcome to apply for other open positions at Mariwasa right away.
                  </p>

                  <div className="flex flex-wrap gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={() => navigate('/candidate/findjobs')}
                      className="px-4 py-2.5 rounded-xl bg-[#D10043] hover:bg-[#b00038] text-white text-sm font-semibold transition-colors cursor-pointer"
                    >
                      Browse other open positions
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate('/candidate/applicationtracking')}
                      className="px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-700 transition-colors cursor-pointer"
                    >
                      View my applications
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
                <div className="flex items-start gap-2.5 text-sm text-slate-800">
                  <AlertCircle className="w-5 h-5 text-slate-500 shrink-0" />
                  <p>{blockedMessage}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => navigate('/candidate/findjobs')}
                    className="px-4 py-2 rounded-lg bg-slate-900 text-white text-sm cursor-pointer"
                  >
                    See other positions
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('/candidate/applicationtracking')}
                    className="px-4 py-2 rounded-lg border border-slate-300 text-sm text-slate-700 cursor-pointer"
                  >
                    My applications
                  </button>
                </div>
              </div>
            )
          )}

          {stage === 'form' && profile && (
            <ApplicationFormWizard
              initialProfile={profile}
              accountEmail={accountEmail || profile.account_email || ''}
              requiredDocuments={job?.required_documents || []}
              requireResumeUpload={Boolean(job?.require_resume_upload)}
              initialPendingExtractedData={pendingGeneralExtracted}
              onConsumePendingExtractedData={() => {
                setPendingGeneralExtracted(null);
                if (typeof sessionStorage !== 'undefined') {
                  sessionStorage.removeItem('mariwasa_pending_general_extracted');
                }
              }}
              finalButtonLabel="Continue"
              submittingFinal={savingForm}
              startWithEmptyDocuments={!keepCarriedDocuments}
              applicationSessionKey={`job_${jobId}`}
              onComplete={handleFormComplete}
              onProfileChange={setProfile}
            />
          )}

          {stage === 'followups' && (
            <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6 space-y-5">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Follow-up questions</h2>
                <p className="text-sm text-slate-600 mt-0.5">
                  Please confirm the requirements below that we could not confirm from your form.
                </p>
              </div>
              <ol className="space-y-4">
                {questions.map((q, idx) => {
                  const entry = answers[q.id] || {};
                  return (
                    <li key={q.id} className="rounded-lg border border-slate-200 p-4 space-y-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs text-slate-500">Question {idx + 1}</span>
                        {q.match_hint === 'possible_match' && (
                          <span className="text-[11px] px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                            Possible match
                          </span>
                        )}
                      </div>
                      <p className="text-sm font-medium text-slate-900">{q.question}</p>
                      {q.related_profile_evidence && (
                        <p className="text-xs text-slate-600">
                          Related in your profile: {q.related_profile_evidence}
                        </p>
                      )}
                      {q.helper_text && <p className="text-xs text-slate-500">{q.helper_text}</p>}
                      <div role="radiogroup" aria-label={q.question} className="flex flex-wrap gap-2">
                        {q.options.map((opt) => {
                          const selected = entry.answer === opt;
                          return (
                            <button
                              key={opt}
                              type="button"
                              role="radio"
                              aria-checked={selected}
                              onClick={() => setAnswer(q.id, { answer: opt })}
                              className={`px-3.5 py-1.5 rounded-lg border text-sm ${
                                selected
                                  ? 'bg-slate-900 text-white border-slate-900'
                                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                              }`}
                            >
                              {ANSWER_LABELS[opt] || opt}
                            </button>
                          );
                        })}
                      </div>
                      {(entry.answer === 'yes' || entry.answer === 'some') && (
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          {q.ask_years && (
                            <label className="text-xs text-slate-600 space-y-1">
                              <span>Years (optional)</span>
                              <input
                                type="number"
                                min={0}
                                step={0.5}
                                value={entry.years ?? ''}
                                onChange={(e) => setAnswer(q.id, { years: e.target.value })}
                                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                              />
                            </label>
                          )}
                          <label className={`text-xs text-slate-600 space-y-1 ${q.ask_years ? 'sm:col-span-2' : 'sm:col-span-3'}`}>
                            <span>Details (optional)</span>
                            <input
                              type="text"
                              value={entry.details || ''}
                              onChange={(e) => setAnswer(q.id, { details: e.target.value })}
                              placeholder="Where or how you gained this"
                              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                            />
                          </label>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ol>
              <div className="flex flex-col-reverse sm:flex-row sm:justify-between gap-2.5 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setStage('form')}
                  className="w-full sm:w-auto px-4 py-2.5 sm:py-2 rounded-lg border border-slate-300 text-sm text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Back to form
                </button>
                <button
                  type="button"
                  disabled={!allAnswered || checking || !profile}
                  onClick={() => profile && runCheck(profile, questions, answers)}
                  className="w-full sm:w-auto px-4 py-2.5 sm:py-2 rounded-lg bg-slate-900 text-white text-sm inline-flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  {checking && <Loader2 className="w-4 h-4 animate-spin" />}
                  Check my details
                </button>
              </div>
              {checking && (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-2 animate-pulse">
                  <p className="text-xs font-medium text-slate-700">
                    Reviewing your answers against this position&apos;s minimum requirements...
                  </p>
                  <div className="h-3 w-2/3 rounded bg-slate-200" />
                </div>
              )}
              {!allAnswered && (
                <p className="text-xs text-slate-500">Please answer every question to continue.</p>
              )}
            </section>
          )}

          {stage === 'result' && result && (
            <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6 space-y-4">
              {result.passed ? (
                <>
                  <div className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                    <div className="min-w-0">
                      <h2 className="text-base font-semibold text-slate-900">You can submit your application</h2>
                      <p className="text-sm text-slate-600 mt-0.5">
                        Your details meet the minimum requirements for this position.
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
                    <button
                      type="button"
                      onClick={handleReviewAnswers}
                      className="w-full sm:w-auto px-4 py-2.5 sm:py-2 rounded-lg border border-slate-300 text-sm text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      Review my answers
                    </button>
                    <button
                      type="button"
                      onClick={handleProceedPassed}
                      className="w-full sm:w-auto px-4 py-2.5 sm:py-2 rounded-lg bg-slate-900 text-white text-sm hover:bg-slate-800 cursor-pointer"
                    >
                      Continue to submit
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex items-start gap-2.5">
                    <Info className="w-5 h-5 text-slate-500 shrink-0" />
                    <div className="min-w-0">
                      <h2 className="text-base font-semibold text-slate-900">
                        {stripApplicantPercentages(result.neutral_message || NEUTRAL_BELOW_MINIMUM_MESSAGE)}
                      </h2>
                      {result.areas_needing_attention.length > 0 && (
                        <ul className="mt-2 list-disc pl-5 space-y-1 text-sm text-slate-700">
                          {result.areas_needing_attention.map((area, i) => (
                            <li key={i}>{stripApplicantPercentages(area)}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:flex sm:flex-wrap gap-2 pt-2 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={handleReviewAnswers}
                      className="px-4 py-2.5 sm:py-2 rounded-lg bg-slate-900 text-white text-sm hover:bg-slate-800 cursor-pointer"
                    >
                      Review my answers
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmOpen(true)}
                      className="px-4 py-2.5 sm:py-2 rounded-lg border border-slate-300 text-sm text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      Submit anyway
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate('/candidate/findjobs')}
                      className="px-4 py-2.5 sm:py-2 rounded-lg border border-slate-300 text-sm text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      See other positions
                    </button>
                  </div>
                </>
              )}
            </section>
          )}

          {stage === 'submitting' && (
            <div className="rounded-xl border border-slate-200 bg-white p-8 flex items-center justify-center gap-2.5 text-sm text-slate-600">
              <Loader2 className="w-4 h-4 animate-spin text-slate-500" />
              Submitting your application
            </div>
          )}
        </main>
      </div>

      <SubmitAnywayConfirmModal
        open={confirmOpen}
        busy={acknowledging}
        onConfirm={handleConfirmSubmitAnyway}
        onCancel={() => setConfirmOpen(false)}
      />

      {reminder && (
        <ReminderModal
          open
          context={reminder}
          onClose={() => {
            setReminder(null);
            pendingAfterReminder.current = null;
          }}
          onComplete={() => {
            const ctx = reminder;
            markShown(ctx);
            setReminder(null);
            const next = pendingAfterReminder.current;
            pendingAfterReminder.current = null;
            if (next) next();
          }}
        />
      )}
    </div>
  );
};

export default SpecificJobApplyFlow;
