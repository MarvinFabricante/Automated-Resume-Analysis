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
import ReminderModal, { ReminderTipsButton } from '../../components/application/ReminderModal';
import assessmentService from '../../services/assessmentService';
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

      <div className="flex flex-1">
        <Sidebar />
        <main className="flex-1 max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-10 w-full space-y-6">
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

                  {/* Embedded Google Form (shown after instructions modal is acknowledged) */}
                  {rulesAcknowledged ? (
                    <div className="rounded-xl border border-slate-200 overflow-hidden bg-slate-50">
                      <iframe
                        src={assessment.embed_url}
                        title="Position Assessment Form"
                        data-testid="assessment-google-form-iframe"
                        className="w-full h-[680px] border-0 bg-white"
                      />
                    </div>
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

                  {/* Footer Action: "I have submitted" */}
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
    </div>
  );
};

export default TakeAssessmentFlow;
