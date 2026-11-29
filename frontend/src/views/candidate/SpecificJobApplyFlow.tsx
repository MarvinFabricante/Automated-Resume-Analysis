'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams, useNavigate, useLocation } from '@/utils/navigation';
import { useSelector } from 'react-redux';
import toast from 'react-hot-toast';
import {
  ArrowLeft,
  Briefcase,
  Building2,
  MapPin,
  CheckCircle2,
  AlertCircle,
  Loader2,
  ClipboardList,
  RefreshCw,
  Compass,
  Send,
  FileCheck2,
  HelpCircle,
} from 'lucide-react';
import { RootState } from '../../redux/store';
import recruitmentFlowService, {
  ApplicantProfileData,
  EligibilityCheckResponse,
  FollowupAnswer,
  FollowupQuestionItem,
  StartJobFlowResponse,
  buildFormSnapshot,
} from '../../services/recruitmentFlowService';
import ApplicationFormWizard from '../../components/application/ApplicationFormWizard';
import ReminderModal, {
  ReminderContext,
  ReminderTipsButton,
} from '../../components/application/ReminderModal';
import Header from '../../components/layout/Header';
import Sidebar from '../../components/layout/Sidebar';

type FlowStage = 'loading' | 'blocked' | 'form' | 'followups' | 'eligibility' | 'submitted';

const GROUP_LABELS: Record<string, string> = {
  skills: 'Skills & Technical Requirements',
  experience: 'Work Experience',
  education: 'Education',
  certifications: 'Certifications & Licenses',
  general: 'Role-Specific Qualifications',
};

const SpecificJobApplyFlow: React.FC = () => {
  const { jobId } = useParams<{ jobId: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const { user: accountEmail } = useSelector((state: RootState) => state.auth);

  const queryParams = useMemo(
    () => new URLSearchParams(location.search || ''),
    [location.search]
  );
  const startAtFollowups = queryParams.get('stage') === 'followups';

  const [stage, setStage] = useState<FlowStage>('loading');
  const [startData, setStartData] = useState<StartJobFlowResponse | null>(null);
  const [profile, setProfile] = useState<ApplicantProfileData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Follow-up questions state
  const [loadingFollowups, setLoadingFollowups] = useState(false);
  const [questions, setQuestions] = useState<FollowupQuestionItem[]>([]);
  const [answersMap, setAnswersMap] = useState<Record<string, FollowupAnswer>>({});
  const [followupValidationError, setFollowupValidationError] = useState<string | null>(null);

  // Eligibility check state
  const [checkingEligibility, setCheckingEligibility] = useState(false);
  const [eligibilityResult, setEligibilityResult] = useState<EligibilityCheckResponse | null>(null);

  // Submission state
  const [submittingApp, setSubmittingApp] = useState(false);
  const [submittedApp, setSubmittedApp] = useState<{
    id: number;
    status_display?: string;
    status?: string;
  } | null>(null);

  // Modal reminders state (shown once per application context, reopenable anytime)
  const [modalOpen, setModalOpen] = useState(false);
  const [modalContext, setModalContext] = useState<ReminderContext>('before_upload');
  const [shownContexts, setShownContexts] = useState<Record<string, boolean>>({});
  const [pendingSubmitAfterModal, setPendingSubmitAfterModal] = useState(false);

  const openModalIfNeeded = useCallback(
    (ctx: ReminderContext, prof?: ApplicantProfileData | null, force = false) => {
      if (!force) {
        if (shownContexts[ctx]) return;
        if (ctx !== 'before_submit' && prof?.dismissed_tip_modals?.[ctx]) return;
      }
      setModalContext(ctx);
      setModalOpen(true);
      setShownContexts((prev) => ({ ...prev, [ctx]: true }));
    },
    [shownContexts]
  );

  const fetchFollowups = useCallback(
    async (prof: ApplicantProfileData, forceHonestyModal = false) => {
      if (!jobId) return;
      setLoadingFollowups(true);
      setStage('followups');
      setFollowupValidationError(null);
      try {
        const snapshot = buildFormSnapshot(prof);
        const existingArr = Object.values(answersMap);
        const res = await recruitmentFlowService.getJobFollowupQuestions(
          jobId,
          snapshot,
          existingArr
        );
        const qList: FollowupQuestionItem[] = res.data?.questions || [];
        setQuestions(qList);
        // Preserve already answered items keyed by question id
        setAnswersMap((prev) => {
          const next = { ...prev };
          qList.forEach((q) => {
            if (!next[q.id]) {
              next[q.id] = {
                field: q.field,
                requirement: q.requirement,
                answer: '' as any,
                details: '',
                years: null,
              };
            }
          });
          return next;
        });
        openModalIfNeeded('before_followups', prof, forceHonestyModal);
      } catch (err: any) {
        toast.error(
          err?.response?.data?.detail || 'Could not load follow-up questions. Please try again.'
        );
        setStage('form');
      } finally {
        setLoadingFollowups(false);
      }
    },
    [jobId, answersMap, openModalIfNeeded]
  );

  useEffect(() => {
    if (!jobId) return;
    let active = true;
    const init = async () => {
      setStage('loading');
      setLoadError(null);
      try {
        const res = await recruitmentFlowService.startSpecificJobFlow(jobId);
        if (!active) return;
        const data = res.data;
        setStartData(data);
        setProfile(data.profile);

        if (!data.can_apply) {
          setStage('blocked');
          return;
        }

        if (startAtFollowups && data.profile?.personal_info?.full_name) {
          await fetchFollowups(data.profile, false);
        } else {
          setStage('form');
          openModalIfNeeded('before_upload', data.profile, false);
        }
      } catch (err: any) {
        if (!active) return;
        setLoadError(
          err?.response?.data?.detail ||
            'Could not load this job application right now. Please try again.'
        );
        setStage('blocked');
      }
    };
    init();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobId]);

  const handleReminderComplete = async (opts?: {
    dontShowAgain?: boolean;
    consentGiven?: boolean;
  }) => {
    setModalOpen(false);
    if (opts?.consentGiven !== undefined && profile && opts.consentGiven !== profile.ai_consent_given) {
      try {
        const res = await recruitmentFlowService.recordAIConsent(opts.consentGiven, 'v1');
        setProfile(res.data);
      } catch {
        // non-blocking
      }
    }
    if (opts?.dontShowAgain && profile && modalContext !== 'before_submit') {
      const nextDismissed = { ...(profile.dismissed_tip_modals || {}), [modalContext]: true };
      setProfile({ ...profile, dismissed_tip_modals: nextDismissed });
      recruitmentFlowService
        .saveMyProfile({ dismissed_tip_modals: nextDismissed })
        .catch(() => {});
    }
    if (modalContext === 'before_submit' && pendingSubmitAfterModal) {
      setPendingSubmitAfterModal(false);
      await executeFinalSubmit();
    }
  };

  const handleFormCompleted = async (updatedProfile: ApplicantProfileData) => {
    setProfile(updatedProfile);
    await fetchFollowups(updatedProfile, false);
  };

  const setQuestionAnswer = (q: FollowupQuestionItem, patch: Partial<FollowupAnswer>) => {
    setFollowupValidationError(null);
    setAnswersMap((prev) => ({
      ...prev,
      [q.id]: {
        field: q.field,
        requirement: q.requirement,
        answer: prev[q.id]?.answer || ('' as any),
        details: prev[q.id]?.details || '',
        years: prev[q.id]?.years ?? null,
        ...patch,
        confirmed_at: new Date().toISOString(),
      },
    }));
  };

  const handleRunEligibilityCheck = async () => {
    if (!jobId || !profile) return;

    // Validate all follow-up questions have an answer
    const unanswered = questions.filter((q) => {
      const ans = answersMap[q.id]?.answer;
      return ans !== 'yes' && ans !== 'some' && ans !== 'no';
    });
    if (unanswered.length > 0) {
      setFollowupValidationError(
        `Please answer all ${unanswered.length} remaining follow-up question(s) before checking eligibility.`
      );
      toast.error('Please answer all follow-up questions first.');
      return;
    }

    const answerList: FollowupAnswer[] = questions.map((q) => {
      const a = answersMap[q.id];
      return {
        field: q.field,
        requirement: q.requirement,
        answer: a.answer,
        details: (a.details || '').trim(),
        years: a.years ?? null,
        confirmed_at: a.confirmed_at || new Date().toISOString(),
      };
    });

    setCheckingEligibility(true);
    setStage('eligibility');
    try {
      const res = await recruitmentFlowService.runEligibilityCheck(jobId, {
        form_snapshot: buildFormSnapshot(profile),
        followup_answers: answerList,
        followup_questions: questions,
        confirmed_details_accurate: true,
      });
      setEligibilityResult(res.data);
    } catch (err: any) {
      const detail = err?.response?.data?.detail;
      toast.error(
        typeof detail === 'string'
          ? detail
          : 'Could not check eligibility right now. Please try again.'
      );
      setStage('followups');
    } finally {
      setCheckingEligibility(false);
    }
  };

  const handleTriggerSubmitModal = () => {
    setPendingSubmitAfterModal(true);
    setModalContext('before_submit');
    setModalOpen(true);
  };

  const executeFinalSubmit = async () => {
    if (!profile || !startData?.job || !eligibilityResult) return;
    setSubmittingApp(true);
    try {
      const answerList: FollowupAnswer[] = questions
        .map((q) => answersMap[q.id])
        .filter((a) => a && (a.answer === 'yes' || a.answer === 'some' || a.answer === 'no'));

      const primaryResume = (profile.documents || []).find((d) => d.type === 'resume');
      const snapshot = buildFormSnapshot(profile);

      const res = await recruitmentFlowService.submitEligibleApplication({
        job_id: startData.job.job_id,
        candidate_name: profile.personal_info.full_name,
        candidate_email: profile.account_email || accountEmail || profile.personal_info.contact_email,
        candidate_phone: profile.personal_info.phone,
        resume_url: primaryResume?.url || null,
        skills: (profile.skills || []).map((s) => s.name),
        education: (profile.education_entries || []).map((e) =>
          [e.level, e.degree_or_course, e.institution].filter(Boolean).join(' - ')
        ),
        experience: (profile.work_experience_entries || []).map((w) =>
          `${w.job_title} at ${w.company} (${w.start_date || ''} - ${w.is_current ? 'Present' : w.end_date || ''})`
        ),
        certifications: (profile.certifications_trainings || []).map((c) => c.name),
        eligibility_evaluation_id: eligibilityResult.evaluation_id,
        eligibility_inputs_hash: eligibilityResult.inputs_hash,
        form_snapshot: snapshot,
        field_sources: profile.field_sources,
        followup_questions: questions,
        followup_answers: answerList,
      });

      setSubmittedApp({
        id: res.data?.id,
        status: res.data?.status,
        status_display: res.data?.status_display,
      });
      setStage('submitted');
      toast.success('Application submitted!');
    } catch (err: any) {
      const detail = err?.response?.data?.detail;
      toast.error(
        typeof detail === 'string'
          ? detail
          : 'Could not submit your application. Please re-check your eligibility and try again.'
      );
    } finally {
      setSubmittingApp(false);
    }
  };

  const handleRecheck = () => {
    // Repeat honesty reminder when re-checking after a not-eligible attempt
    setEligibilityResult(null);
    setStage('followups');
    openModalIfNeeded('before_followups', profile, true);
  };

  const groupedQuestions = useMemo(() => {
    const groups: Record<string, FollowupQuestionItem[]> = {};
    questions.forEach((q) => {
      const key = (q.group || q.field || 'general').toLowerCase();
      if (!groups[key]) groups[key] = [];
      groups[key].push(q);
    });
    return Object.entries(groups);
  }, [questions]);

  const job = startData?.job;

  return (
    <div className="min-h-screen bg-slate-50/70 flex flex-col">
      <Header />
      <div className="flex flex-1 min-w-0">
        <Sidebar />
        <main className="flex-1 min-w-0 py-6 px-4 sm:px-6 lg:px-8">
          <div className="max-w-4xl mx-auto space-y-6">
        {/* Top Back Navigation */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => navigate('/candidate/findjobs')}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Open Positions
          </button>

          {stage === 'followups' && (
            <ReminderTipsButton
              onClick={() => openModalIfNeeded('before_followups', profile, true)}
              label="Honesty guidelines"
            />
          )}
        </div>

        {/* Job Header Banner (Strictly NO percentages!) */}
        {job && (
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#D60041]">
                Applying for Position
              </p>
              <h1 className="text-xl sm:text-2xl font-bold text-slate-900">{job.job_title}</h1>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs sm:text-sm text-slate-600">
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
            {startData && (
              <div className="rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2 text-xs text-slate-600 shrink-0">
                Active applications:{' '}
                <span className="font-bold text-slate-900">
                  {startData.active_applications_count} / {startData.max_active_applications}
                </span>
              </div>
            )}
          </div>
        )}

        {/* LOADING */}
        {stage === 'loading' && (
          <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center space-y-3">
            <Loader2 className="w-8 h-8 animate-spin text-[#D60041] mx-auto" />
            <p className="text-sm font-medium text-slate-700">Preparing your application...</p>
          </div>
        )}

        {/* BLOCKED (Not Active / Already Applied / 3-Active Limit) */}
        {stage === 'blocked' && (
          <div className="rounded-2xl border border-amber-200 bg-white p-6 sm:p-8 shadow-xs space-y-4">
            <div className="flex items-start gap-3">
              <div className="h-10 w-10 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center shrink-0">
                <AlertCircle className="w-5 h-5 text-amber-700" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  You cannot apply for this position right now
                </h2>
                <p className="text-sm text-slate-600 mt-1">
                  {startData?.block_message ||
                    loadError ||
                    'This position is currently unavailable or you have reached the active application limit.'}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-3 pt-2">
              <button
                type="button"
                onClick={() => navigate('/candidate/findjobs')}
                className="rounded-xl bg-[#D60041] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#b80037]"
              >
                Browse Open Positions
              </button>
              <button
                type="button"
                onClick={() => navigate('/candidate/applicationtracking')}
                className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                View My Applications
              </button>
            </div>
          </div>
        )}

        {/* STAGE 1: 8-STEP STRUCTURED APPLICATION FORM */}
        {stage === 'form' && profile && (
          <ApplicationFormWizard
            initialProfile={profile}
            accountEmail={accountEmail || profile.account_email}
            requiredDocuments={job?.required_documents || []}
            finalButtonLabel="Continue to Follow-Up Questions"
            onOpenTips={() => openModalIfNeeded('before_upload', profile, true)}
            onProfileChange={setProfile}
            onComplete={handleFormCompleted}
          />
        )}

        {/* STAGE 2: FOLLOW-UP QUESTIONS */}
        {stage === 'followups' && (
          <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-xs space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-[#D60041]">
                  Follow-Up Questions
                </p>
                <h2 className="text-lg sm:text-xl font-bold text-slate-900 mt-0.5">
                  Confirm qualifications for {job?.job_title}
                </h2>
                <p className="text-xs sm:text-sm text-slate-600 mt-1">
                  Please answer honestly based on your actual experience. Selecting &quot;No&quot;
                  is okay, and your answers may be discussed during the interview.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setStage('form')}
                className="text-xs font-semibold text-[#D60041] hover:underline shrink-0"
              >
                Edit my application form
              </button>
            </div>

            {loadingFollowups ? (
              <div className="space-y-4 animate-pulse py-4">
                <div className="h-24 rounded-xl bg-slate-100" />
                <div className="h-24 rounded-xl bg-slate-100" />
                <div className="h-24 rounded-xl bg-slate-100" />
              </div>
            ) : questions.length === 0 ? (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-5 flex items-start gap-3">
                <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-semibold text-emerald-900">
                    No extra follow-up questions needed
                  </p>
                  <p className="text-xs sm:text-sm text-emerald-800 mt-0.5">
                    Your profile already gives us the details needed to check eligibility for this
                    position.
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-6">
                {groupedQuestions.map(([groupKey, groupItems]) => (
                  <div key={groupKey} className="space-y-3">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-2">
                      <ClipboardList className="w-4 h-4 text-[#D60041]" />
                      {GROUP_LABELS[groupKey] || groupKey}
                    </h3>

                    <div className="space-y-4">
                      {groupItems.map((q) => {
                        const ans = answersMap[q.id];
                        return (
                          <div
                            key={q.id}
                            className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 space-y-3"
                          >
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <p className="text-sm font-semibold text-slate-900">{q.question}</p>
                              {q.match_hint === 'possible_match' && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 border border-blue-200 px-2.5 py-0.5 text-[11px] font-semibold text-blue-700 shrink-0">
                                  <HelpCircle className="w-3 h-3" />
                                  Possible match
                                </span>
                              )}
                            </div>

                            {q.related_profile_evidence && (
                              <p className="text-xs text-slate-600 bg-white rounded-lg border border-slate-200 px-3 py-1.5">
                                Related detail on your profile: {q.related_profile_evidence}
                              </p>
                            )}

                            <div
                              className="grid grid-cols-1 sm:grid-cols-3 gap-2"
                              role="radiogroup"
                              aria-label={q.question}
                            >
                              {(
                                [
                                  { value: 'yes', label: 'Yes' },
                                  { value: 'some', label: 'Some experience' },
                                  { value: 'no', label: 'No' },
                                ] as const
                              ).map((opt) => {
                                const selected = ans?.answer === opt.value;
                                return (
                                  <button
                                    key={opt.value}
                                    type="button"
                                    role="radio"
                                    aria-checked={selected}
                                    onClick={() => setQuestionAnswer(q, { answer: opt.value })}
                                    className={`rounded-lg border px-3 py-2 text-sm font-semibold text-center transition-all ${
                                      selected
                                        ? 'border-[#D60041] bg-rose-50 text-[#D60041] ring-1 ring-[#D60041]'
                                        : 'border-slate-300 bg-white text-slate-700 hover:border-slate-400'
                                    }`}
                                  >
                                    {opt.label}
                                  </button>
                                );
                              })}
                            </div>

                            {(ans?.answer === 'yes' || ans?.answer === 'some') && (
                              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 pt-1">
                                <div className={q.asks_years ? 'sm:col-span-9' : 'sm:col-span-12'}>
                                  <label className="block text-xs font-medium text-slate-600 mb-1">
                                    Brief details (where or how you used this)
                                  </label>
                                  <input
                                    type="text"
                                    value={ans?.details || ''}
                                    onChange={(e) =>
                                      setQuestionAnswer(q, { details: e.target.value })
                                    }
                                    placeholder="e.g., Used daily during my 2 years as Production Operator"
                                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-[#D60041] focus:outline-none focus:ring-2 focus:ring-rose-100"
                                  />
                                </div>
                                {q.asks_years && (
                                  <div className="sm:col-span-3">
                                    <label className="block text-xs font-medium text-slate-600 mb-1">
                                      Years
                                    </label>
                                    <input
                                      type="number"
                                      min={0}
                                      step={0.5}
                                      value={ans?.years ?? ''}
                                      onChange={(e) =>
                                        setQuestionAnswer(q, {
                                          years: e.target.value ? Number(e.target.value) : null,
                                        })
                                      }
                                      placeholder="e.g., 2"
                                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-[#D60041] focus:outline-none"
                                    />
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {followupValidationError && (
              <p className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs sm:text-sm font-medium text-red-700">
                {followupValidationError}
              </p>
            )}

            <div className="flex items-center justify-between gap-3 pt-4 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setStage('form')}
                className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Back to Form
              </button>
              <button
                type="button"
                disabled={loadingFollowups || checkingEligibility}
                onClick={handleRunEligibilityCheck}
                className="inline-flex items-center gap-2 rounded-xl bg-[#D60041] px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-[#b80037] disabled:opacity-60"
              >
                {checkingEligibility ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Checking eligibility...
                  </>
                ) : (
                  <>
                    <FileCheck2 className="w-4 h-4" />
                    Check Eligibility
                  </>
                )}
              </button>
            </div>
          </div>
        )}

        {/* STAGE 3: ELIGIBILITY RESULT (STRICTLY ZERO PERCENTAGES OR SCORES!) */}
        {stage === 'eligibility' && (
          <div className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 shadow-xs space-y-6">
            {checkingEligibility || !eligibilityResult ? (
              <div className="py-8 text-center space-y-3">
                <Loader2 className="w-8 h-8 animate-spin text-[#D60041] mx-auto" />
                <p className="text-base font-semibold text-slate-900">
                  Checking your profile against the role requirements...
                </p>
                <p className="text-xs sm:text-sm text-slate-500">
                  This only takes a moment. Please stay on this page.
                </p>
              </div>
            ) : eligibilityResult.can_submit ? (
              <div className="space-y-5">
                <div className="flex items-start gap-3.5">
                  <div className="h-11 w-11 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center shrink-0">
                    <CheckCircle2 className="w-6 h-6 text-emerald-700" />
                  </div>
                  <div>
                    <h2 className="text-lg sm:text-xl font-bold text-slate-900">
                      {eligibilityResult.status === 'PENDING_AI'
                        ? 'Ready to submit (eligibility check pending)'
                        : 'You are eligible to apply for this position'}
                    </h2>
                    <p className="text-sm text-slate-600 mt-1">{eligibilityResult.message}</p>
                  </div>
                </div>

                {eligibilityResult.status === 'PENDING_AI' && (
                  <div className="rounded-xl border border-blue-200 bg-blue-50 p-4 text-xs sm:text-sm text-blue-900">
                    Our automated verification service is momentarily busy, so your application will
                    be queued as <strong>Eligibility check pending</strong> and processed
                    automatically. Your application will never be rejected due to a system delay.
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setStage('followups')}
                    className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Review Answers
                  </button>
                  <button
                    type="button"
                    disabled={submittingApp}
                    onClick={handleTriggerSubmitModal}
                    className="inline-flex items-center gap-2 rounded-xl bg-[#D60041] px-6 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-[#b80037] disabled:opacity-60"
                  >
                    {submittingApp ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Submitting...
                      </>
                    ) : (
                      <>
                        <Send className="w-4 h-4" />
                        Submit Application
                      </>
                    )}
                  </button>
                </div>
              </div>
            ) : (
              /* NOT ELIGIBLE (<80%) — STRICTLY NEUTRAL, NO PERCENTAGES/SCORES/WEIGHTS */
              <div className="space-y-5">
                <div className="flex items-start gap-3.5">
                  <div className="h-11 w-11 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center shrink-0">
                    <AlertCircle className="w-6 h-6 text-amber-700" />
                  </div>
                  <div>
                    <h2 className="text-lg sm:text-xl font-bold text-slate-900">
                      Main requirements not met at this time
                    </h2>
                    <p className="text-sm text-slate-700 mt-1 leading-relaxed">
                      {eligibilityResult.message}
                    </p>
                  </div>
                </div>

                {eligibilityResult.areas_needing_attention.length > 0 && (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2">
                    <p className="text-xs font-bold uppercase tracking-wider text-slate-600">
                      Areas needing attention
                    </p>
                    <ul className="space-y-1.5">
                      {eligibilityResult.areas_needing_attention.map((area, idx) => (
                        <li
                          key={idx}
                          className="flex items-start gap-2 text-sm text-slate-700"
                        >
                          <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-amber-600 shrink-0" />
                          <span>{area}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-100">
                  <div className="flex flex-wrap gap-2.5">
                    {eligibilityResult.can_recheck && eligibilityResult.rechecks_remaining > 0 && (
                      <button
                        type="button"
                        onClick={handleRecheck}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 hover:border-[#D60041] hover:text-[#D60041]"
                      >
                        <RefreshCw className="w-4 h-4" />
                        Review & Re-check ({eligibilityResult.rechecks_remaining} left)
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => navigate('/candidate/general-apply')}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Compass className="w-4 h-4" />
                      Find Matching Jobs
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => navigate('/candidate/findjobs')}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#D60041] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#b80037]"
                  >
                    Look at Other Open Positions
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* STAGE 4: SUBMITTED SUCCESS */}
        {stage === 'submitted' && (
          <div className="rounded-2xl border border-emerald-200 bg-white p-6 sm:p-10 shadow-xs text-center space-y-4">
            <div className="h-14 w-14 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-8 h-8 text-emerald-600" />
            </div>
            <h2 className="text-2xl font-bold text-slate-900">Application Submitted</h2>
            <p className="text-sm sm:text-base text-slate-600 max-w-lg mx-auto">
              Thank you for applying for <strong>{job?.job_title}</strong>. Our hiring team will
              review your application and keep you updated at every stage directly in your account.
            </p>
            {submittedApp?.status_display && (
              <p className="inline-flex items-center gap-2 rounded-full bg-slate-100 px-3.5 py-1 text-xs font-semibold text-slate-700">
                Current status: {submittedApp.status_display}
              </p>
            )}
            <div className="flex flex-wrap items-center justify-center gap-3 pt-4">
              <button
                type="button"
                onClick={() =>
                  navigate(
                    submittedApp?.id
                      ? `/candidate/applicationtracking/${submittedApp.id}`
                      : '/candidate/applicationtracking'
                  )
                }
                className="rounded-xl bg-[#D60041] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#b80037]"
              >
                Track My Application
              </button>
              <button
                type="button"
                onClick={() => navigate('/candidate/findjobs')}
                className="rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Explore More Positions
              </button>
            </div>
          </div>
        )}
          </div>
        </main>
      </div>

      {/* Accessible Multi-Page Reminder Modal */}
      <ReminderModal
        open={modalOpen}
        context={modalContext}
        initialConsentGiven={!!profile?.ai_consent_given}
        onClose={() => {
          setModalOpen(false);
          setPendingSubmitAfterModal(false);
        }}
        onComplete={handleReminderComplete}
      />
    </div>
  );
};

export default SpecificJobApplyFlow;
