'use client';

/**
 * Phase 6: Applicant "Take assessment" Page (`/candidate/assessment/[applicationId]`)
 * - Shows `ReminderModal` (`context="before_assessment"`) first (once per application, reopenable via Tips icon)
 * - Displays status stepper: Assigned -> In progress -> Submitted -> Scored
 * - Embeds prefilled Google Form inside the page with "Open in a new tab" fallback and copyable Application code
 * - "I have submitted" button triggers immediate response check
 * - NEVER shows answers, points, or numeric scores — only "Assessment completed" once Submitted or Scored.
 */

import React, { useCallback, useEffect, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { useNavigate, useParams } from '@/utils/navigation';
import toast from 'react-hot-toast';
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  Copy,
  Check,
  ExternalLink,
  Loader2,
  AlertCircle,
  ClipboardCheck,
} from 'lucide-react';
import Header from '../../components/layout/Header';
import Sidebar from '../../components/layout/Sidebar';
import { portalPageClassName } from '@/styles/portal';
import ReminderModal, { ReminderTipsButton } from '../../components/application/ReminderModal';
import assessmentService, {
  NativeAssessmentFormSchema,
} from '../../services/assessmentService';
import {
  ASSESSMENT_STATUS_STEPS,
  SanitizedApplicantAssessment,
  getApplicantAssessmentCompletionLabel,
} from '../../utils/googleFormsAssessmentHelpers';

const REMINDER_STORAGE_PREFIX = 'msc_assessment_reminder_seen_app_';

const TakeAssessmentFlow: React.FC = () => {
  const navigate = useNavigate();
  const params = useParams<{ applicationId?: string }>();
  const applicationId = params?.applicationId || '';

  const [assessment, setAssessment] = useState<SanitizedApplicantAssessment | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showRulesModal, setShowRulesModal] = useState(false);
  const [rulesAcknowledged, setRulesAcknowledged] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [nativeSchema, setNativeSchema] = useState<NativeAssessmentFormSchema | null>(null);
  const [loadingNativeSchema, setLoadingNativeSchema] = useState(false);
  const [nativeAnswers, setNativeAnswers] = useState<Record<string, string[]>>({});
  const [submittingNative, setSubmittingNative] = useState(false);
  const [showSubmitConfirmModal, setShowSubmitConfirmModal] = useState(false);
  const [showClearConfirmModal, setShowClearConfirmModal] = useState(false);

  const storageKey = `${REMINDER_STORAGE_PREFIX}${applicationId}`;

  const loadAssessment = useCallback(async () => {
    if (!applicationId) {
      setError('Missing application reference.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await assessmentService.getMyAssessment(applicationId);
      setAssessment(data);

      const isAlreadyDone = data.status === 'Submitted' || data.status === 'Scored';
      if (isAlreadyDone) {
        setRulesAcknowledged(true);
        setShowRulesModal(false);
      } else {
        setLoadingNativeSchema(true);
        assessmentService
          .getMyFormSchema(applicationId)
          .then((schema) => setNativeSchema(schema))
          .catch(() => setNativeSchema(null))
          .finally(() => setLoadingNativeSchema(false));

        const seen =
          typeof window !== 'undefined' && window.localStorage.getItem(storageKey) === '1';
        if (seen) {
          setRulesAcknowledged(true);
          if (data.status === 'Assigned') {
            assessmentService
              .startMyAssessment(applicationId)
              .then((updated) => setAssessment(updated))
              .catch(() => {});
          }
        } else {
          setShowRulesModal(true);
        }
      }
    } catch (err: any) {
      setError(
        err?.response?.data?.detail ||
          err?.message ||
          'Could not load your assessment right now.'
      );
    } finally {
      setLoading(false);
    }
  }, [applicationId, storageKey]);

  useEffect(() => {
    loadAssessment();
  }, [loadAssessment]);

  const handleRulesComplete = async () => {
    if (typeof window !== 'undefined' && applicationId) {
      window.localStorage.setItem(storageKey, '1');
    }
    setShowRulesModal(false);
    setRulesAcknowledged(true);
    if (assessment && assessment.status === 'Assigned') {
      try {
        const updated = await assessmentService.startMyAssessment(applicationId);
        setAssessment(updated);
      } catch {
        // Non-blocking if transition fails transiently
      }
    }
  };

  const handleCopyCode = async () => {
    if (!assessment?.application_code) return;
    try {
      await navigator.clipboard.writeText(assessment.application_code);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      toast.error('Please copy the Application code manually.');
    }
  };

  const handleConfirmSubmitted = async () => {
    if (!applicationId) return;
    setConfirming(true);
    try {
      const updated = await assessmentService.confirmSubmitted(applicationId);
      setAssessment(updated);
      toast.success('Assessment submission recorded.');
    } catch (err: any) {
      toast.error(
        err?.response?.data?.detail ||
          'Could not check your submission right now. Please try again in a moment.'
      );
    } finally {
      setConfirming(false);
    }
  };

  const setSingleAnswer = (questionId: string, value: string) => {
    setNativeAnswers((prev) => ({
      ...prev,
      [questionId]: value ? [value] : [],
    }));
  };

  const toggleCheckboxAnswer = (questionId: string, option: string) => {
    setNativeAnswers((prev) => {
      const current = prev[questionId] || [];
      const exists = current.includes(option);
      return {
        ...prev,
        [questionId]: exists ? current.filter((v) => v !== option) : [...current, option],
      };
    });
  };

  const handleRequestSubmitNativeAssessment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!applicationId || !nativeSchema) return;

    const missingRequired = nativeSchema.questions.find(
      (q) =>
        q.kind === 'question' &&
        q.required &&
        q.question_id &&
        !(nativeAnswers[q.question_id] || []).some((v) => v.trim().length > 0)
    );
    if (missingRequired) {
      toast.error(`Please answer the required question: ${missingRequired.title}`);
      return;
    }

    setShowSubmitConfirmModal(true);
  };

  const handleConfirmSubmitNativeAssessment = async () => {
    if (!applicationId || !nativeSchema) return;

    setSubmittingNative(true);
    try {
      const updated = await assessmentService.submitMyNativeAssessment(applicationId, nativeAnswers);
      setAssessment(updated);
      setShowSubmitConfirmModal(false);
      toast.success('Assessment submitted successfully!');
    } catch (err: any) {
      toast.error(
        err?.response?.data?.detail ||
          'Could not submit your assessment right now. Please try again.'
      );
    } finally {
      setSubmittingNative(false);
    }
  };

  const currentStepIdx = assessment
    ? Math.max(0, ASSESSMENT_STATUS_STEPS.indexOf(assessment.status))
    : 0;
  const completionHeadline = assessment
    ? getApplicantAssessmentCompletionLabel(assessment.status)
    : null;
  const isCompleted = Boolean(completionHeadline);

  const formattedDeadline = assessment?.deadline_at
    ? new Date(assessment.deadline_at).toLocaleString('en-PH', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      })
    : null;

  return (
    <div className="bg-slate-50 text-slate-900 min-h-screen flex flex-col">
      <Helmet>
        <title>Take Assessment | Mariwasa Recruitment</title>
      </Helmet>
      <Header />

      <div className="flex flex-1 min-w-0">
        <Sidebar />
        <main className={`${portalPageClassName} space-y-6`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() =>
                navigate(
                  applicationId
                    ? `/candidate/applicationtracking/${encodeURIComponent(applicationId)}`
                    : '/candidate/applicationtracking'
                )
              }
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back to My Application</span>
            </button>

            <ReminderTipsButton
              onClick={() => setShowRulesModal(true)}
              label="Assessment rules"
            />
          </div>

          {loading ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 space-y-4 animate-pulse">
              <div className="flex items-center gap-2.5 text-sm font-medium text-slate-600">
                <Loader2 className="w-4 h-4 animate-spin text-slate-500" />
                <span>Preparing your Google Form assessment...</span>
              </div>
              <div className="h-5 w-1/3 rounded bg-slate-200" />
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2">
                <div className="h-10 rounded-xl bg-slate-100" />
                <div className="h-10 rounded-xl bg-slate-100" />
                <div className="h-10 rounded-xl bg-slate-100" />
                <div className="h-10 rounded-xl bg-slate-100" />
              </div>
              <div className="h-64 rounded-xl bg-slate-100" />
            </div>
          ) : error || !assessment ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-3">
              <AlertCircle className="w-8 h-8 text-rose-500 mx-auto" />
              <h1 className="text-lg font-bold text-slate-900">Assessment Unavailable</h1>
              <p className="text-sm text-slate-600 max-w-md mx-auto">
                {error || 'No assessment was found for this application.'}
              </p>
              <button
                type="button"
                onClick={() => navigate('/candidate/applicationtracking')}
                className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer"
              >
                Return to My Applications
              </button>
            </div>
          ) : (
            <>
              {/* Header + Status Stepper */}
              <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <span className="text-xs font-semibold text-slate-500">
                      {assessment.job_code ? `${assessment.job_code} • ` : ''}Assessment Stage
                    </span>
                    <h1 className="text-xl sm:text-2xl font-bold text-slate-900 mt-0.5">
                      {assessment.job_title || 'Position Assessment'}
                    </h1>
                  </div>

                  {formattedDeadline && (
                    <div
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border ${
                        assessment.is_past_deadline && !isCompleted
                          ? 'bg-amber-50 border-amber-200 text-amber-800'
                          : 'bg-slate-50 border-slate-200 text-slate-700'
                      }`}
                    >
                      <Clock className="w-3.5 h-3.5" />
                      <span>
                        {assessment.is_past_deadline && !isCompleted
                          ? `Deadline passed (${formattedDeadline})`
                          : `Due by ${formattedDeadline}`}
                      </span>
                    </div>
                  )}
                </div>

                {/* Status Steps: Assigned -> In progress -> Submitted -> Scored */}
                <div
                  data-testid="assessment-status-stepper"
                  className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-slate-100"
                >
                  {ASSESSMENT_STATUS_STEPS.map((stepLabel, idx) => {
                    const reached = idx <= currentStepIdx;
                    const current = idx === currentStepIdx;
                    return (
                      <div
                        key={stepLabel}
                        className={`rounded-xl border px-3 py-2.5 flex items-center gap-2 text-xs font-semibold ${
                          current
                            ? 'border-slate-900 bg-slate-900 text-white'
                            : reached
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                              : 'border-slate-200 bg-slate-50 text-slate-400'
                        }`}
                      >
                        {reached && !current ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        ) : (
                          <span
                            className={`w-4 h-4 rounded-full text-[10px] flex items-center justify-center font-bold shrink-0 ${
                              current
                                ? 'bg-white text-slate-900'
                                : 'bg-slate-200 text-slate-500'
                            }`}
                          >
                            {idx + 1}
                          </span>
                        )}
                        <span>{stepLabel}</span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Completed State: Strictly "Assessment completed" — zero answers, zero scores */}
              {isCompleted ? (
                <div
                  data-testid="assessment-completed-panel"
                  className="bg-white rounded-2xl border border-emerald-200 p-8 text-center space-y-3"
                >
                  <div className="w-12 h-12 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-600 flex items-center justify-center mx-auto">
                    <CheckCircle2 className="w-6 h-6" />
                  </div>
                  <h2 className="text-xl font-bold text-slate-900">{completionHeadline}</h2>
                  <p className="text-sm text-slate-600 max-w-md mx-auto leading-relaxed">
                    Thank you for completing the assessment. Our HR team will review your submission and update your application status for the next stage.
                  </p>
                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={() =>
                        navigate(`/candidate/applicationtracking/${encodeURIComponent(applicationId)}`)
                      }
                      className="px-4 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer"
                    >
                      Back to Application Tracker
                    </button>
                  </div>
                </div>
              ) : (
                /* Active Form Panel */
                <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-5">
                  {/* Application Code + Instructions Bar */}
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <span className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                          Your Application Code
                        </span>
                        <code
                          data-testid="applicant-assessment-code"
                          className="text-sm sm:text-base font-mono font-bold text-slate-900"
                        >
                          {assessment.application_code}
                        </code>
                        <p className="text-xs text-slate-600 mt-0.5">
                          Make sure this exact code appears in the <strong>Application code</strong> question before submitting the Google Form.
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={handleCopyCode}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer"
                        >
                          {copiedCode ? (
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          <span>{copiedCode ? 'Copied' : 'Copy code'}</span>
                        </button>

                        <a
                          href={assessment.open_in_new_tab_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          data-testid="open-assessment-new-tab"
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>Open in a new tab</span>
                        </a>
                      </div>
                    </div>

                    {assessment.instructions && (
                      <div className="pt-2 border-t border-slate-200/80 text-xs text-slate-700 leading-relaxed whitespace-pre-line">
                        <strong className="text-slate-900">Instructions: </strong>
                        {assessment.instructions}
                      </div>
                    )}
                  </div>

                  {/* Embedded Assessment Form (Native In-App Form when Forms API is connected, else Google Form iframe fallback) */}
                  {rulesAcknowledged ? (
                    loadingNativeSchema ? (
                      <div className="rounded-xl border border-slate-200 bg-slate-50 p-8 flex items-center justify-center gap-2.5 text-sm text-slate-600">
                        <Loader2 className="w-4 h-4 animate-spin text-slate-500" />
                        <span>Loading assessment questions...</span>
                      </div>
                    ) : nativeSchema?.available ? (
                      <div className="rounded-xl border border-[#dadce0] bg-[#F0EBF8] px-3 sm:px-6 py-5 sm:py-7">
                        <form
                          onSubmit={handleRequestSubmitNativeAssessment}
                          data-testid="native-embedded-assessment-form"
                          className="max-w-[640px] mx-auto space-y-3"
                        >
                          {/* Google Forms Title Card */}
                          <div className="rounded-lg border border-[#dadce0] bg-white overflow-hidden shadow-[0_1px_2px_rgba(0,0,0,0.05)]">
                            <div className="h-[10px] bg-[#673AB7]" />
                            <div className="px-6 pt-5 pb-4 space-y-2.5">
                              <h2 className="text-[24px] sm:text-[28px] font-normal text-[#202124] leading-tight">
                                {nativeSchema.form_title || assessment.job_title || 'Assessment'}
                              </h2>
                              {nativeSchema.form_description && (
                                <p className="text-[14px] text-[#202124] whitespace-pre-line leading-relaxed">
                                  {nativeSchema.form_description}
                                </p>
                              )}
                            </div>

                            {/* Google Account Identity Row (Auto-assigned to candidate's Google account) */}
                            <div className="px-6 py-3 border-t border-[#dadce0] flex flex-wrap items-center justify-between gap-2 text-[13px]">
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="font-semibold text-[#3c4043] truncate">
                                  {nativeSchema.candidate_email || 'your candidate account'}
                                </span>
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#E8F5E9] text-[#1E8E3E] text-[11px] font-medium">
                                  <Check className="w-3 h-3" />
                                  Automatically linked
                                </span>
                              </div>
                              <span className="text-[12px] text-[#5f6368]">
                                Google Forms
                              </span>
                            </div>

                            <div className="px-6 py-2.5 border-t border-[#dadce0] text-[13px] text-[#d93025]">
                              * Indicates required question
                            </div>
                          </div>

                          {/* Auto-linked Email Card (Google Forms style) */}
                          <div className="rounded-lg border border-[#dadce0] bg-white px-6 py-5 space-y-3">
                            <p className="text-[15px] text-[#202124]">
                              Email <span className="text-[#d93025]">*</span>
                            </p>
                            <div className="flex items-center gap-3 text-[14px] text-[#202124]">
                              <input
                                type="checkbox"
                                checked
                                readOnly
                                className="w-4 h-4 accent-[#673AB7] rounded"
                              />
                              <span>
                                Record <strong className="font-medium">{nativeSchema.candidate_email}</strong> as the email to be included with my response
                              </span>
                            </div>
                          </div>

                          {/* Auto-linked Application Code Card (Google Forms style) */}
                          <div className="rounded-lg border border-[#dadce0] bg-white px-6 py-5 space-y-3">
                            <p className="text-[15px] text-[#202124]">
                              Application code <span className="text-[#d93025]">*</span>
                            </p>
                            <input
                              type="text"
                              value={nativeSchema.application_code}
                              readOnly
                              className="w-full sm:w-1/2 border-0 border-b border-[#dadce0] bg-transparent pb-1.5 text-[14px] font-mono text-[#202124] focus:outline-none focus:border-b-2 focus:border-[#673AB7]"
                            />
                          </div>

                          {/* Questions */}
                          {nativeSchema.questions.map((item, idx) => {
                            if (item.kind === 'section') {
                              return (
                                <div
                                  key={`sec-${idx}`}
                                  className="rounded-lg border border-[#dadce0] bg-white overflow-hidden"
                                >
                                  <div className="bg-[#673AB7] px-6 py-2.5 text-white text-[14px] font-medium">
                                    {item.title || 'Section'}
                                  </div>
                                  {item.description && (
                                    <div className="px-6 py-3.5 text-[14px] text-[#202124] whitespace-pre-line">
                                      {item.description}
                                    </div>
                                  )}
                                </div>
                              );
                            }

                            const qid = item.question_id || `q-${idx}`;
                            const selected = nativeAnswers[qid] || [];
                            const qType = item.question_type || 'SHORT_TEXT';

                            return (
                              <div
                                key={qid}
                                className="rounded-lg border border-[#dadce0] bg-white px-6 py-5 space-y-3.5"
                              >
                                <div>
                                  <p className="text-[15px] text-[#202124] leading-snug">
                                    {item.title}
                                    {item.required && <span className="text-[#d93025] ml-1">*</span>}
                                  </p>
                                  {item.description && (
                                    <p className="text-[13px] text-[#5f6368] mt-1 whitespace-pre-line">
                                      {item.description}
                                    </p>
                                  )}
                                </div>

                                {qType === 'RADIO' && (
                                  <div className="space-y-2.5 pt-0.5">
                                    {(item.options || []).map((opt) => (
                                      <label
                                        key={opt}
                                        className="flex items-start gap-3 py-1 cursor-pointer group"
                                      >
                                        <input
                                          type="radio"
                                          name={`q_${qid}`}
                                          value={opt}
                                          checked={selected[0] === opt}
                                          onChange={() => setSingleAnswer(qid, opt)}
                                          className="mt-0.5 w-[18px] h-[18px] accent-[#673AB7] cursor-pointer shrink-0"
                                        />
                                        <span className="text-[14px] text-[#202124] leading-snug group-hover:text-black">
                                          {opt}
                                        </span>
                                      </label>
                                    ))}
                                  </div>
                                )}

                                {qType === 'CHECKBOX' && (
                                  <div className="space-y-2.5 pt-0.5">
                                    {(item.options || []).map((opt) => (
                                      <label
                                        key={opt}
                                        className="flex items-start gap-3 py-1 cursor-pointer group"
                                      >
                                        <input
                                          type="checkbox"
                                          checked={selected.includes(opt)}
                                          onChange={() => toggleCheckboxAnswer(qid, opt)}
                                          className="mt-0.5 w-[18px] h-[18px] accent-[#673AB7] cursor-pointer shrink-0"
                                        />
                                        <span className="text-[14px] text-[#202124] leading-snug group-hover:text-black">
                                          {opt}
                                        </span>
                                      </label>
                                    ))}
                                  </div>
                                )}

                                {qType === 'DROP_DOWN' && (
                                  <select
                                    value={selected[0] || ''}
                                    onChange={(e) => setSingleAnswer(qid, e.target.value)}
                                    className="w-full sm:w-2/3 rounded border border-[#dadce0] bg-white px-3 py-2.5 text-[14px] text-[#202124] focus:outline-none focus:border-[#673AB7]"
                                  >
                                    <option value="">Choose</option>
                                    {(item.options || []).map((opt) => (
                                      <option key={opt} value={opt}>
                                        {opt}
                                      </option>
                                    ))}
                                  </select>
                                )}

                                {qType === 'SCALE' && (
                                  <div className="flex flex-wrap items-center gap-3 pt-1">
                                    {item.low_label && (
                                      <span className="text-[13px] text-[#5f6368]">{item.low_label}</span>
                                    )}
                                    {Array.from(
                                      { length: Math.max(1, (item.high || 5) - (item.low || 1) + 1) },
                                      (_, i) => String((item.low || 1) + i)
                                    ).map((val) => (
                                      <label key={val} className="flex flex-col items-center gap-1.5 cursor-pointer">
                                        <span className="text-[13px] text-[#202124]">{val}</span>
                                        <input
                                          type="radio"
                                          name={`q_${qid}`}
                                          value={val}
                                          checked={selected[0] === val}
                                          onChange={() => setSingleAnswer(qid, val)}
                                          className="w-[18px] h-[18px] accent-[#673AB7] cursor-pointer"
                                        />
                                      </label>
                                    ))}
                                    {item.high_label && (
                                      <span className="text-[13px] text-[#5f6368]">{item.high_label}</span>
                                    )}
                                  </div>
                                )}

                                {qType === 'PARAGRAPH' && (
                                  <textarea
                                    rows={3}
                                    value={selected[0] || ''}
                                    onChange={(e) => setSingleAnswer(qid, e.target.value)}
                                    placeholder="Your answer"
                                    className="w-full border-0 border-b border-[#dadce0] bg-transparent pb-1.5 text-[14px] text-[#202124] placeholder:text-[#80868b] focus:outline-none focus:border-b-2 focus:border-[#673AB7] resize-y"
                                  />
                                )}

                                {(qType === 'SHORT_TEXT' || qType === 'DATE' || qType === 'TIME') && (
                                  <input
                                    type={qType === 'DATE' ? 'date' : qType === 'TIME' ? 'time' : 'text'}
                                    value={selected[0] || ''}
                                    onChange={(e) => setSingleAnswer(qid, e.target.value)}
                                    placeholder="Your answer"
                                    className="w-full sm:w-2/3 border-0 border-b border-[#dadce0] bg-transparent pb-1.5 text-[14px] text-[#202124] placeholder:text-[#80868b] focus:outline-none focus:border-b-2 focus:border-[#673AB7]"
                                  />
                                )}
                              </div>
                            );
                          })}

                          {/* Google Forms Footer Actions */}
                          <div className="flex items-center justify-between pt-2">
                            <button
                              type="submit"
                              disabled={submittingNative}
                              data-testid="submit-native-assessment-btn"
                              className="inline-flex items-center gap-2 px-6 py-2.5 rounded bg-[#673AB7] hover:bg-[#5e35b1] text-white text-[14px] font-medium shadow-sm transition-colors disabled:opacity-60 cursor-pointer"
                            >
                              {submittingNative && <Loader2 className="w-4 h-4 animate-spin" />}
                              <span>{submittingNative ? 'Submitting...' : 'Submit'}</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => setShowClearConfirmModal(true)}
                              className="text-[14px] font-medium text-[#673AB7] hover:bg-[#673AB7]/10 px-3 py-1.5 rounded transition-colors cursor-pointer"
                            >
                              Clear form
                            </button>
                          </div>
                        </form>
                      </div>
                    ) : (
                      <>
                        <div className="rounded-xl border border-slate-200 overflow-hidden bg-slate-50">
                          <iframe
                            src={assessment.embed_url}
                            title="Position Assessment Form"
                            data-testid="assessment-google-form-iframe"
                            className="w-full h-[680px] border-0 bg-white"
                          />
                        </div>

                        {/* Footer Action: "I have submitted" (for external Google Form fallback) */}
                        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
                          <p className="text-xs text-slate-500">
                            After clicking <strong>Submit</strong> inside the Google Form above, click <strong>I have submitted</strong> so we can verify your response right away.
                          </p>
                          <button
                            type="button"
                            disabled={confirming}
                            onClick={handleConfirmSubmitted}
                            data-testid="confirm-assessment-submitted-btn"
                            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#D10043] hover:bg-slate-900 text-white text-xs font-bold transition-colors disabled:opacity-60 cursor-pointer"
                          >
                            {confirming ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <CheckCircle2 className="w-4 h-4" />
                            )}
                            <span>{confirming ? 'Checking submission...' : 'I have submitted'}</span>
                          </button>
                        </div>
                      </>
                    )
                  ) : (
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-8 text-center space-y-3">
                      <ClipboardCheck className="w-8 h-8 text-slate-600 mx-auto" />
                      <p className="text-sm font-semibold text-slate-800">
                        Please review the assessment rules before opening the Google Form.
                      </p>
                      <button
                        type="button"
                        onClick={() => setShowRulesModal(true)}
                        className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer"
                      >
                        Read instructions &amp; open form
                      </button>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </main>
      </div>

      <ReminderModal
        open={showRulesModal}
        context="before_assessment"
        onClose={handleRulesComplete}
        onComplete={handleRulesComplete}
        allowDontShowAgain={false}
        primaryLabel="Open assessment"
      />

      {/* Styled In-App Confirmation Modal: Submit Assessment */}
      {showSubmitConfirmModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150"
          role="dialog"
          aria-modal="true"
          aria-labelledby="assessment-submit-confirm-title"
          onClick={() => {
            if (!submittingNative) setShowSubmitConfirmModal(false);
          }}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full p-6 space-y-4 animate-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3.5">
              <div className="w-10 h-10 rounded-xl bg-[#673AB7]/10 border border-[#673AB7]/20 text-[#673AB7] flex items-center justify-center shrink-0">
                <ClipboardCheck className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h3
                  id="assessment-submit-confirm-title"
                  className="text-base font-semibold text-slate-900"
                >
                  Submit Assessment?
                </h3>
                <p className="text-xs sm:text-sm text-slate-600 mt-1.5 leading-relaxed">
                  Your registered account email
                  {nativeSchema?.candidate_email && (
                    <>
                      {' '}
                      <span className="font-semibold text-slate-900">
                        ({nativeSchema.candidate_email})
                      </span>
                    </>
                  )}{' '}
                  and Application Code{' '}
                  <span className="font-mono font-semibold text-slate-900">
                    {nativeSchema?.application_code || assessment?.application_code}
                  </span>{' '}
                  will be recorded with your response. Once submitted, you cannot edit your answers.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={submittingNative}
                onClick={() => setShowSubmitConfirmModal(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs sm:text-sm font-medium transition-colors cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submittingNative}
                onClick={handleConfirmSubmitNativeAssessment}
                data-testid="confirm-submit-native-assessment-btn"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#673AB7] hover:bg-[#5e35b1] text-white text-xs sm:text-sm font-medium transition-colors cursor-pointer disabled:opacity-60"
              >
                {submittingNative && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{submittingNative ? 'Submitting...' : 'Submit Assessment'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Styled In-App Confirmation Modal: Clear Form */}
      {showClearConfirmModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150"
          role="dialog"
          aria-modal="true"
          aria-labelledby="assessment-clear-confirm-title"
          onClick={() => setShowClearConfirmModal(false)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full p-6 space-y-4 animate-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3.5">
              <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center shrink-0">
                <AlertCircle className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h3
                  id="assessment-clear-confirm-title"
                  className="text-base font-semibold text-slate-900"
                >
                  Clear Form?
                </h3>
                <p className="text-xs sm:text-sm text-slate-600 mt-1.5 leading-relaxed">
                  This will remove all of your selected answers on this assessment form. Your email and application code will remain linked automatically.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowClearConfirmModal(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs sm:text-sm font-medium transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setNativeAnswers({});
                  setShowClearConfirmModal(false);
                }}
                className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-medium transition-colors cursor-pointer"
              >
                Clear Answers
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default TakeAssessmentFlow;
