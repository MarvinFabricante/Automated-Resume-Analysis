'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useNavigate } from '@/utils/navigation';
import toast from 'react-hot-toast';
import {
  ArrowLeft,
  Clock,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  ChevronLeft,
  ChevronRight,
  Send,
  Save,
  FileCheck2,
} from 'lucide-react';
import recruitmentFlowService, {
  AssessmentQuestionApplicant,
} from '../../services/recruitmentFlowService';
import Header from '../../components/layout/Header';
import Sidebar from '../../components/layout/Sidebar';

interface AssessmentPayload {
  attempt_id: number;
  application_id: number;
  status: string; // SENT | IN_PROGRESS | SUBMITTED | REVIEWED | EXPIRED
  title: string;
  instructions: string;
  time_limit_minutes: number;
  deadline_at?: string | null;
  started_at?: string | null;
  submitted_at?: string | null;
  questions: AssessmentQuestionApplicant[];
  answers: Record<string, { selected_option?: number | null; text_answer?: string }>;
}

const formatCountdown = (seconds: number): string => {
  const s = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
};

const TakeAssessmentPage: React.FC = () => {
  const { applicationId } = useParams<{ applicationId: string }>();
  const navigate = useNavigate();
  const appIdNum = Number(applicationId);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<AssessmentPayload | null>(null);

  const [honestyChecked, setHonestyChecked] = useState(false);
  const [starting, setStarting] = useState(false);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [answers, setAnswers] = useState<
    Record<string, { selected_option?: number | null; text_answer?: string }>
  >({});
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [submitting, setSubmitting] = useState(false);
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);

  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoSubmittedRef = useRef(false);
  const answersRef = useRef(answers);
  answersRef.current = answers;

  const loadAssessment = useCallback(async () => {
    if (!appIdNum) return;
    setLoading(true);
    setError(null);
    try {
      const res = await recruitmentFlowService.getCandidateAssessment(appIdNum);
      const payload: AssessmentPayload = res.data;
      setData(payload);
      setAnswers(payload.answers || {});
      if (payload.status === 'IN_PROGRESS' && payload.started_at) {
        const startedMs = new Date(payload.started_at).getTime();
        const limitMs = (payload.time_limit_minutes || 30) * 60 * 1000;
        const left = Math.max(0, Math.floor((startedMs + limitMs - Date.now()) / 1000));
        setRemainingSeconds(left);
      }
    } catch (err: any) {
      setError(
        err?.response?.data?.detail ||
          'We could not load this assessment. It may not have been sent yet.'
      );
    } finally {
      setLoading(false);
    }
  }, [appIdNum]);

  useEffect(() => {
    loadAssessment();
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, [loadAssessment]);

  const handleSubmit = useCallback(
    async (auto = false) => {
      if (!appIdNum || submitting) return;
      setSubmitting(true);
      try {
        if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
        await recruitmentFlowService.submitCandidateAssessment(appIdNum, answersRef.current);
        toast.success(
          auto
            ? 'Time is up — your assessment answers were automatically submitted.'
            : 'Assessment submitted! Our hiring team will review your answers.'
        );
        await loadAssessment();
      } catch (err: any) {
        toast.error(err?.response?.data?.detail || 'Could not submit assessment. Please try again.');
      } finally {
        setSubmitting(false);
      }
    },
    [appIdNum, submitting, loadAssessment]
  );

  // Live countdown timer while IN_PROGRESS
  useEffect(() => {
    if (data?.status !== 'IN_PROGRESS' || remainingSeconds === null) return;
    if (remainingSeconds <= 0) {
      if (!autoSubmittedRef.current) {
        autoSubmittedRef.current = true;
        handleSubmit(true);
      }
      return;
    }
    const timer = setInterval(() => {
      setRemainingSeconds((prev) => {
        if (prev === null) return null;
        return Math.max(0, prev - 1);
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [data?.status, remainingSeconds, handleSubmit]);

  const handleStart = async () => {
    if (!honestyChecked) {
      toast.error('Please confirm the honesty statement before starting.');
      return;
    }
    setStarting(true);
    try {
      const res = await recruitmentFlowService.startCandidateAssessment(appIdNum, true);
      const started = res.data;
      setData((prev) =>
        prev
          ? {
              ...prev,
              status: 'IN_PROGRESS',
              started_at: started.started_at || new Date().toISOString(),
            }
          : prev
      );
      setRemainingSeconds((data?.time_limit_minutes || 30) * 60);
      toast.success('Assessment started. Good luck!');
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || 'Could not start the assessment.');
    } finally {
      setStarting(false);
    }
  };

  const scheduleAutosave = (nextAnswers: typeof answers) => {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    setSaveState('saving');
    saveTimerRef.current = setTimeout(async () => {
      try {
        await recruitmentFlowService.autosaveCandidateAssessment(appIdNum, nextAnswers);
        setSaveState('saved');
      } catch {
        setSaveState('idle');
      }
    }, 600);
  };

  const updateAnswer = (
    questionId: string,
    patch: { selected_option?: number | null; text_answer?: string }
  ) => {
    setAnswers((prev) => {
      const next = {
        ...prev,
        [questionId]: { ...(prev[questionId] || {}), ...patch },
      };
      scheduleAutosave(next);
      return next;
    });
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="text-center space-y-3">
          <Loader2 className="w-8 h-8 animate-spin text-[#D60041] mx-auto" />
          <p className="text-sm font-medium text-slate-600">Loading assessment...</p>
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-screen bg-slate-50 py-10 px-4">
        <div className="max-w-xl mx-auto rounded-2xl border border-slate-200 bg-white p-6 text-center space-y-4">
          <AlertTriangle className="w-10 h-10 text-amber-600 mx-auto" />
          <h1 className="text-lg font-bold text-slate-900">Assessment Unavailable</h1>
          <p className="text-sm text-slate-600">{error || 'Assessment not found.'}</p>
          <button
            type="button"
            onClick={() => navigate('/candidate/applicationtracking')}
            className="rounded-xl bg-[#D60041] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#b80037]"
          >
            Back to My Applications
          </button>
        </div>
      </div>
    );
  }

  const questions = data.questions || [];
  const currentQ = questions[currentIdx];
  const answeredCount = questions.filter((q) => {
    const a = answers[q.id];
    if (!a) return false;
    return q.question_type === 'mcq'
      ? a.selected_option !== undefined && a.selected_option !== null
      : Boolean((a.text_answer || '').trim());
  }).length;

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <Header />
      <div className="flex flex-1 min-w-0">
        <Sidebar />
        <main className="flex-1 min-w-0 py-6 px-4 sm:px-6 lg:px-8">
          <div className="max-w-3xl mx-auto space-y-6">
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => navigate(`/candidate/applicationtracking/${appIdNum}`)}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Application
          </button>

          {data.status === 'IN_PROGRESS' && remainingSeconds !== null && (
            <div
              role="timer"
              aria-live="polite"
              className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-sm font-bold ${
                remainingSeconds < 300
                  ? 'border-red-300 bg-red-50 text-red-700 animate-pulse'
                  : 'border-slate-200 bg-white text-slate-900'
              }`}
            >
              <Clock className="w-4 h-4 text-[#D60041]" />
              <span>{formatCountdown(remainingSeconds)} left</span>
            </div>
          )}
        </div>

        {/* NOT STARTED YET: INTRO & HONESTY REMINDER */}
        {data.status === 'SENT' && (
          <div className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 shadow-xs space-y-6">
            <div className="flex items-start gap-3.5">
              <div className="h-12 w-12 rounded-2xl bg-rose-50 border border-rose-100 flex items-center justify-center shrink-0">
                <FileCheck2 className="w-6 h-6 text-[#D60041]" />
              </div>
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-[#D60041]">
                  Job-Specific Assessment
                </p>
                <h1 className="text-xl sm:text-2xl font-bold text-slate-900 mt-0.5">{data.title}</h1>
                <p className="text-sm text-slate-600 mt-1">{data.instructions}</p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                <p className="text-xs text-slate-500">Questions</p>
                <p className="text-lg font-bold text-slate-900">{questions.length}</p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                <p className="text-xs text-slate-500">Time Limit</p>
                <p className="text-lg font-bold text-slate-900">{data.time_limit_minutes} minutes</p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                <p className="text-xs text-slate-500">Attempts Allowed</p>
                <p className="text-lg font-bold text-slate-900">1 attempt</p>
              </div>
            </div>

            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 space-y-2">
              <div className="flex items-center gap-2 text-amber-900 font-bold text-sm">
                <ShieldCheck className="w-4 h-4" />
                Honesty &amp; Assessment Guidelines
              </div>
              <ul className="list-disc pl-5 text-xs sm:text-sm text-amber-950 space-y-1">
                <li>Please complete this assessment honestly and on your own without external help.</li>
                <li>Your answers are autosaved as you go, and you have one attempt once started.</li>
                <li>Our hiring team reviews all responses — there is no automatic rejection.</li>
              </ul>
            </div>

            <label className="flex items-start gap-3 rounded-xl border border-slate-200 p-4 cursor-pointer hover:border-rose-300">
              <input
                type="checkbox"
                checked={honestyChecked}
                onChange={(e) => setHonestyChecked(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#D60041] focus:ring-[#D60041]"
              />
              <span className="text-sm font-medium text-slate-800">
                I agree to complete this assessment honestly on my own and understand I have one
                attempt once I begin.
              </span>
            </label>

            <div className="flex justify-end">
              <button
                type="button"
                disabled={!honestyChecked || starting}
                onClick={handleStart}
                className="inline-flex items-center gap-2 rounded-xl bg-[#D60041] px-6 py-3 text-sm font-semibold text-white hover:bg-[#b80037] disabled:opacity-50 transition-colors"
              >
                {starting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Starting...
                  </>
                ) : (
                  'Start Assessment'
                )}
              </button>
            </div>
          </div>
        )}

        {/* IN PROGRESS: ONE QUESTION PER PAGE WITH AUTOSAVE */}
        {data.status === 'IN_PROGRESS' && currentQ && (
          <div className="space-y-4">
            {/* Progress & Question Navigator */}
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                <span className="font-bold text-slate-900">
                  Question {currentIdx + 1} of {questions.length}
                </span>
                <div className="flex items-center gap-3">
                  <span>
                    Answered: <strong>{answeredCount}</strong> / {questions.length}
                  </span>
                  <span className="inline-flex items-center gap-1 text-slate-500" aria-live="polite">
                    {saveState === 'saving' && (
                      <>
                        <Loader2 className="w-3 h-3 animate-spin" /> Saving...
                      </>
                    )}
                    {saveState === 'saved' && (
                      <>
                        <Save className="w-3 h-3 text-emerald-600" /> Saved
                      </>
                    )}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5" role="navigation" aria-label="Assessment questions">
                {questions.map((q, idx) => {
                  const a = answers[q.id];
                  const isAnswered =
                    q.question_type === 'mcq'
                      ? a?.selected_option !== undefined && a?.selected_option !== null
                      : Boolean((a?.text_answer || '').trim());
                  const isCurrent = idx === currentIdx;
                  return (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => setCurrentIdx(idx)}
                      aria-current={isCurrent ? 'step' : undefined}
                      className={`h-8 w-8 rounded-lg text-xs font-bold border transition-colors ${
                        isCurrent
                          ? 'border-[#D60041] bg-[#D60041] text-white'
                          : isAnswered
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {idx + 1}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Active Question Card */}
            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs space-y-5">
              <div className="flex items-center justify-between gap-2">
                <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">
                  {currentQ.question_type === 'mcq' ? 'Multiple Choice' : 'Short Scenario Answer'}
                </span>
                <span className="text-xs font-medium text-slate-500">{currentQ.points} pts</span>
              </div>

              <h2 className="text-base sm:text-lg font-bold text-slate-900 leading-relaxed">
                {currentQ.prompt}
              </h2>

              {currentQ.question_type === 'mcq' ? (
                <div className="space-y-2.5" role="radiogroup" aria-label={currentQ.prompt}>
                  {(currentQ.options || []).map((opt, optIdx) => {
                    const checked = answers[currentQ.id]?.selected_option === optIdx;
                    return (
                      <button
                        key={optIdx}
                        type="button"
                        role="radio"
                        aria-checked={checked}
                        onClick={() => updateAnswer(currentQ.id, { selected_option: optIdx })}
                        className={`w-full text-left rounded-xl border p-4 text-sm transition-all flex items-start gap-3 ${
                          checked
                            ? 'border-[#D60041] bg-rose-50/70 text-slate-900 ring-1 ring-[#D60041]'
                            : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                        }`}
                      >
                        <span
                          className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-xs font-bold ${
                            checked
                              ? 'border-[#D60041] bg-[#D60041] text-white'
                              : 'border-slate-300 text-slate-500'
                          }`}
                        >
                          {String.fromCharCode(65 + optIdx)}
                        </span>
                        <span className="leading-snug">{opt}</span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="space-y-1.5">
                  <label htmlFor="short-answer-box" className="sr-only">
                    Your answer
                  </label>
                  <textarea
                    id="short-answer-box"
                    rows={6}
                    value={answers[currentQ.id]?.text_answer || ''}
                    onChange={(e) => updateAnswer(currentQ.id, { text_answer: e.target.value })}
                    placeholder="Write your clear, practical response here..."
                    className="w-full rounded-xl border border-slate-300 p-3.5 text-sm text-slate-900 focus:border-[#D60041] focus:outline-none focus:ring-2 focus:ring-rose-100"
                  />
                  <p className="text-xs text-slate-500">
                    Tip: Explain the key steps you would take in a real workplace situation.
                  </p>
                </div>
              )}

              {/* Prev / Next / Submit */}
              <div className="flex items-center justify-between gap-3 pt-4 border-t border-slate-100">
                <button
                  type="button"
                  disabled={currentIdx === 0}
                  onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                >
                  <ChevronLeft className="w-4 h-4" />
                  Previous
                </button>

                {currentIdx < questions.length - 1 ? (
                  <button
                    type="button"
                    onClick={() => setCurrentIdx((i) => Math.min(questions.length - 1, i + 1))}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#D60041] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#b80037]"
                  >
                    Next Question
                    <ChevronRight className="w-4 h-4" />
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => handleSubmit(false)}
                    className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Submitting...
                      </>
                    ) : (
                      <>
                        <Send className="w-4 h-4" />
                        Submit Assessment
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ALREADY SUBMITTED / REVIEWED / EXPIRED */}
        {['SUBMITTED', 'REVIEWED', 'EXPIRED'].includes(data.status) && (
          <div className="rounded-2xl border border-emerald-200 bg-white p-8 text-center space-y-4 shadow-xs">
            <div className="h-14 w-14 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-8 h-8 text-emerald-600" />
            </div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
              {data.status === 'EXPIRED' ? 'Assessment Window Closed' : 'Assessment Submitted'}
            </h1>
            <p className="text-sm text-slate-600 max-w-md mx-auto">
              {data.status === 'EXPIRED'
                ? 'The deadline for this assessment has passed. Please reach out to HR if you have questions.'
                : 'Thank you for completing the job-specific assessment. Our hiring team will review your responses and update your application status in your portal.'}
            </p>
            <div className="pt-2">
              <button
                type="button"
                onClick={() => navigate(`/candidate/applicationtracking/${appIdNum}`)}
                className="rounded-xl bg-[#D60041] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#b80037]"
              >
                Return to Application Tracker
              </button>
            </div>
          </div>
        )}
          </div>
        </main>
      </div>
    </div>
  );
};

export default TakeAssessmentPage;
