'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import {
  CheckCircle2,
  Clock,
  AlertCircle,
  Loader2,
  RefreshCw,
  Upload,
  Sparkles,
  Send,
  FileSpreadsheet,
  Sliders,
  PlugZap,
} from 'lucide-react';
import assessmentService, {
  AssessmentReviewItem,
  HRAssessmentDetail,
  OpenAnswerSuggestionResponse,
  buildHrGoogleFormsConnectUrl,
} from '../../services/assessmentService';

interface AssessmentHRPanelProps {
  applicationId: number | string;
  jobId?: number | string | null;
  jobHasAssessmentForm?: boolean;
  candidateStatus?: string;
  isWithdrawn?: boolean;
  readOnly?: boolean;
}

const AssessmentHRPanel: React.FC<AssessmentHRPanelProps> = ({
  applicationId,
  jobId,
  jobHasAssessmentForm = true,
  isWithdrawn = false,
  readOnly = false,
}) => {
  const [loading, setLoading] = useState(true);
  const [assigned, setAssigned] = useState(false);
  const [assessment, setAssessment] = useState<HRAssessmentDetail | null>(null);
  const [serverHasForm, setServerHasForm] = useState<boolean | null>(null);
  const [jobFormUrl, setJobFormUrl] = useState<string | null>(null);
  const [reviewItems, setReviewItems] = useState<AssessmentReviewItem[]>([]);

  const [assigning, setAssigning] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [uploadingCsv, setUploadingCsv] = useState(false);
  const [savingOpenGrades, setSavingOpenGrades] = useState(false);
  const [savingManual, setSavingManual] = useState(false);

  const [syncBanner, setSyncBanner] = useState<{
    kind: 'ok' | 'warn' | 'error';
    text: string;
    errorCategory?: string | null;
  } | null>(null);

  const [openGradeInputs, setOpenGradeInputs] = useState<Record<string, string>>({});
  const [aiSuggestions, setAiSuggestions] = useState<
    Record<string, OpenAnswerSuggestionResponse & { loading?: boolean }>
  >({});

  const [showManualFallback, setShowManualFallback] = useState(false);
  const [manualScoreInput, setManualScoreInput] = useState('');
  const [manualNotesInput, setManualNotesInput] = useState('');

  const csvInputRef = useRef<HTMLInputElement | null>(null);

  const resolvedJobId = jobId ?? assessment?.job_id ?? null;

  const loadData = useCallback(async () => {
    if (!applicationId) return;
    setLoading(true);
    try {
      const res = await assessmentService.getApplicationAssessment(applicationId);
      setAssigned(Boolean(res.assigned));
      setAssessment(res.assessment);
      if (typeof res.job_has_assessment_form === 'boolean') {
        setServerHasForm(res.job_has_assessment_form);
      }
      if (res.job_assessment_form_url !== undefined) {
        setJobFormUrl(res.job_assessment_form_url || null);
      }
      if (res.assessment) {
        const initGrades: Record<string, string> = {};
        for (const ans of res.assessment.raw_answers || []) {
          if (ans.is_open_ended) {
            initGrades[ans.question_id] =
              ans.hr_points !== null && ans.hr_points !== undefined ? String(ans.hr_points) : '';
          }
        }
        setOpenGradeInputs(initGrades);
        setManualScoreInput(
          res.assessment.assessment_score !== null &&
            res.assessment.assessment_score !== undefined
            ? String(res.assessment.assessment_score)
            : ''
        );
        setManualNotesInput(res.assessment.hr_notes || '');
      }

      const jid = jobId ?? res.assessment?.job_id;
      if (jid) {
        const rev = await assessmentService.getJobReviewItems(jid, false);
        setReviewItems(rev);
      }
    } catch {
      // Non-blocking
    } finally {
      setLoading(false);
    }
  }, [applicationId, jobId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleAssign = async () => {
    setAssigning(true);
    setSyncBanner(null);
    try {
      const detail = await assessmentService.assignAssessment(applicationId);
      setAssigned(true);
      setAssessment(detail);
      toast.success('Assessment sent to applicant.');
    } catch (err: any) {
      toast.error(
        err?.response?.data?.detail ||
          'Could not send assessment. Check that a Google Form link is attached to this job.'
      );
    } finally {
      setAssigning(false);
    }
  };

  const handleSyncResponses = async () => {
    if (!resolvedJobId) return;
    setSyncing(true);
    setSyncBanner(null);
    try {
      const res = await assessmentService.syncJobResponses(resolvedJobId);
      setSyncBanner({
        kind: res.ok
          ? 'ok'
          : ['permission_denied', 'api_disabled', 'not_found', 'oauth_expired'].includes(
                res.error_category || ''
              )
            ? 'error'
            : 'warn',
        text: res.message,
        errorCategory: res.error_category,
      });
      await loadData();
    } catch (err: any) {
      setSyncBanner({
        kind: 'error',
        text:
          err?.response?.data?.detail ||
          'Google Forms sync encountered an error. You can retry, upload the Google Forms CSV export, or enter a score manually.',
      });
    } finally {
      setSyncing(false);
    }
  };

  const handleCsvSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (e.target) e.target.value = '';
    if (!file || !resolvedJobId) return;

    setUploadingCsv(true);
    setSyncBanner(null);
    try {
      const res = await assessmentService.importCsv(resolvedJobId, file);
      setSyncBanner({ kind: 'ok', text: res.message });
      await loadData();
    } catch (err: any) {
      setSyncBanner({
        kind: 'error',
        text: err?.response?.data?.detail || 'Could not import Google Forms CSV file.',
      });
    } finally {
      setUploadingCsv(false);
    }
  };

  const handleSuggestOpenScore = async (
    questionId: string,
    questionTitle: string,
    answerText: string,
    maxPoints: number
  ) => {
    setAiSuggestions((prev) => ({
      ...prev,
      [questionId]: {
        ok: false,
        max_points: maxPoints,
        rationale: '',
        requires_hr_confirmation: true,
        loading: true,
      },
    }));
    try {
      const suggestion = await assessmentService.suggestOpenScore(applicationId, {
        question_id: questionId,
        question_title: questionTitle,
        applicant_answer: answerText,
        max_points: maxPoints,
      });
      setAiSuggestions((prev) => ({
        ...prev,
        [questionId]: { ...suggestion, loading: false },
      }));
      if (
        suggestion.ok &&
        suggestion.suggested_score !== null &&
        suggestion.suggested_score !== undefined
      ) {
        setOpenGradeInputs((prev) => ({
          ...prev,
          [questionId]: String(suggestion.suggested_score),
        }));
      }
    } catch {
      setAiSuggestions((prev) => ({
        ...prev,
        [questionId]: {
          ok: false,
          max_points: maxPoints,
          rationale: 'AI suggestion is currently unavailable. Please enter the score manually.',
          requires_hr_confirmation: true,
          loading: false,
        },
      }));
    }
  };

  const handleSaveOpenGrades = async () => {
    if (!assessment) return;
    const grades: Array<{ question_id: string; points: number }> = [];
    for (const ans of assessment.raw_answers || []) {
      if (!ans.is_open_ended) continue;
      const raw = openGradeInputs[ans.question_id];
      if (raw === undefined || raw.trim() === '') continue;
      const pts = Number(raw);
      if (Number.isFinite(pts) && pts >= 0) {
        grades.push({ question_id: ans.question_id, points: pts });
      }
    }
    if (grades.length === 0) {
      toast.error('Enter points for at least one open-ended answer first.');
      return;
    }

    setSavingOpenGrades(true);
    try {
      const updated = await assessmentService.gradeOpenAnswers(
        applicationId,
        grades,
        manualNotesInput || undefined
      );
      setAssessment(updated);
      toast.success('Open-ended scores confirmed and assessment score updated.');
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || 'Could not save open-ended scores.');
    } finally {
      setSavingOpenGrades(false);
    }
  };

  const handleSaveManualScore = async () => {
    const scoreNum = Number(manualScoreInput);
    if (!Number.isFinite(scoreNum) || scoreNum < 0 || scoreNum > 100) {
      toast.error('Enter a valid assessment score between 0 and 100.');
      return;
    }
    setSavingManual(true);
    try {
      const updated = await assessmentService.setManualScore(applicationId, {
        assessment_score: scoreNum,
        hr_notes: manualNotesInput || null,
      });
      setAssigned(true);
      setAssessment(updated);
      setShowManualFallback(false);
      toast.success('Manual assessment score recorded.');
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || 'Could not save manual score.');
    } finally {
      setSavingManual(false);
    }
  };

  const handleResolveReviewItem = async (itemId: number) => {
    try {
      await assessmentService.resolveReviewItem(itemId, 'Reviewed by HR');
      setReviewItems((prev) => prev.filter((it) => it.id !== itemId));
      toast.success('Review item marked resolved.');
    } catch {
      toast.error('Could not resolve review item.');
    }
  };

  if (loading) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-6 flex items-center gap-2 text-xs text-slate-500">
        <Loader2 className="w-4 h-4 animate-spin" />
        <span>Loading assessment details...</span>
      </div>
    );
  }

  const effectiveJobHasForm = serverHasForm !== null ? serverHasForm : jobHasAssessmentForm;
  const attachedFormUrl = (jobFormUrl || assessment?.form_url || '').trim() || null;

  const renderAttachedFormLink = () =>
    attachedFormUrl ? (
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs">
        <span className="font-semibold text-slate-700 shrink-0">Attached Google Form:</span>
        <a
          href={attachedFormUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="text-[#D10043] hover:underline break-all font-medium"
        >
          {attachedFormUrl}
        </a>
      </div>
    ) : null;

  return (
    <div
      data-testid="hr-assessment-panel"
      className="bg-white border border-slate-200 rounded-xl p-5 space-y-5"
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-slate-100">
        <div>
          <h4 className="text-sm font-semibold text-slate-900">Google Form Assessment</h4>
          <p className="text-xs text-slate-500">
            Quiz responses are converted to a 0–100 assessment score (HR view only — never shown to applicants).
          </p>
        </div>

        {!readOnly && !isWithdrawn && (
          <div className="flex flex-wrap items-center gap-2">
            {!assigned ? (
              <button
                type="button"
                disabled={assigning || !(effectiveJobHasForm || attachedFormUrl)}
                onClick={handleAssign}
                data-testid="hr-assign-assessment-btn"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
              >
                {assigning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                <span>{assigning ? 'Sending...' : 'Send assessment'}</span>
              </button>
            ) : (
              resolvedJobId && (
                <>
                  <button
                    type="button"
                    disabled={syncing}
                    onClick={handleSyncResponses}
                    data-testid="hr-sync-assessment-btn"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 disabled:opacity-50 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                    <span>{syncing ? 'Syncing...' : 'Sync Google Form'}</span>
                  </button>

                  <input
                    ref={csvInputRef}
                    type="file"
                    accept=".csv,text/csv"
                    className="hidden"
                    onChange={handleCsvSelected}
                  />
                  <button
                    type="button"
                    disabled={uploadingCsv}
                    onClick={() => csvInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 disabled:opacity-50 cursor-pointer"
                  >
                    {uploadingCsv ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <FileSpreadsheet className="w-3.5 h-3.5" />
                    )}
                    <span>{uploadingCsv ? 'Importing...' : 'Upload CSV export'}</span>
                  </button>
                </>
              )
            )}

            <button
              type="button"
              onClick={() => setShowManualFallback((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>Manual score</span>
            </button>
          </div>
        )}
      </div>

      {/* Sync / Error Banner */}
      {(syncBanner || assessment?.last_sync_error) && (
        <div
          className={`rounded-xl border p-3 text-xs flex flex-wrap items-center justify-between gap-2 ${
            syncBanner?.kind === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : syncBanner?.kind === 'warn'
                ? 'bg-amber-50 border-amber-200 text-amber-900'
                : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <div className="flex items-start gap-2 flex-1 min-w-0">
            {syncBanner?.kind === 'ok' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            ) : syncBanner?.kind === 'warn' ? (
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            )}
            <span>{syncBanner?.text || assessment?.last_sync_error}</span>
          </div>
          {!readOnly &&
            ['api_not_configured', 'forms_scope_missing', 'oauth_expired'].includes(
              syncBanner?.errorCategory || ''
            ) && (
              <button
                type="button"
                onClick={() => {
                  window.location.href = buildHrGoogleFormsConnectUrl();
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer shrink-0"
              >
                <PlugZap className="w-3.5 h-3.5" />
                <span>Connect Google Forms</span>
              </button>
            )}
        </div>
      )}

      {/* Unassigned Empty State */}
      {!assigned || !assessment ? (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600 space-y-2">
          {effectiveJobHasForm || attachedFormUrl ? (
            <>
              <p>
                No assessment has been sent to this candidate yet. Click &ldquo;Send assessment&rdquo; after the initial interview is passed, or enter a manual score if conducted offline.
              </p>
              {renderAttachedFormLink()}
            </>
          ) : (
            <p>
              No Google Form link is attached to this job posting. You can attach one in Edit Job, or record a manual assessment score.
            </p>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {renderAttachedFormLink()}
          {/* Deadline Passed Without Submission Alert (No Auto-Reject) */}
          {assessment.is_past_deadline &&
            assessment.status !== 'Submitted' &&
            assessment.status !== 'Scored' && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 flex items-start gap-2">
                <Clock className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">Assessment deadline passed with no matched response</p>
                  <p className="text-amber-800 mt-0.5">
                    The system never auto-rejects an overdue assessment. You can sync again, follow up with the candidate, enter a manual score, or update their application status.
                  </p>
                </div>
              </div>
            )}

          {/* Summary Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <span className="block text-xs font-semibold uppercase tracking-wider text-slate-500">
                Status
              </span>
              <p className="text-sm font-semibold text-slate-900 mt-0.5">{assessment.status}</p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <span className="block text-xs font-semibold uppercase tracking-wider text-slate-500">
                Assessment Score (0–100)
              </span>
              <p
                data-testid="hr-assessment-score-value"
                className="text-base font-semibold text-slate-900 mt-0.5"
              >
                {assessment.assessment_score !== null && assessment.assessment_score !== undefined
                  ? `${assessment.assessment_score.toFixed(1)}`
                  : 'Pending'}
              </p>
              {assessment.total_earned_points !== null &&
                assessment.total_earned_points !== undefined &&
                assessment.total_max_points ? (
                  <span className="text-xs text-slate-500">
                    {assessment.total_earned_points} / {assessment.total_max_points} pts
                  </span>
                ) : null}
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <span className="block text-xs font-semibold uppercase tracking-wider text-slate-500">
                Application Code
              </span>
              <code className="text-xs font-mono font-semibold text-slate-900 mt-0.5 block">
                {assessment.application_code}
              </code>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <span className="block text-xs font-semibold uppercase tracking-wider text-slate-500">
                Respondent Email
              </span>
              <p className="text-xs font-medium text-slate-800 mt-0.5 truncate">
                {assessment.is_anonymized
                  ? 'Anonymized (retention policy)'
                  : assessment.respondent_email || '—'}
              </p>
            </div>
          </div>

          {/* Answers & Open-Ended Grading */}
          {assessment.raw_answers && assessment.raw_answers.length > 0 && (
            <div className="space-y-3 pt-2">
              <div className="flex items-center justify-between">
                <h5 className="text-xs font-semibold uppercase tracking-wider text-slate-700">
                  Submitted Responses ({assessment.raw_answers.length})
                </h5>
                {assessment.has_unscored_open_ended && (
                  <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-800 text-xs font-semibold">
                    Open-ended grading needed
                  </span>
                )}
              </div>

              <div className="space-y-2.5">
                {assessment.raw_answers.map((ans) => {
                  const maxPts = ans.max_points && ans.max_points > 0 ? ans.max_points : 10;
                  const suggestion = aiSuggestions[ans.question_id];

                  return (
                    <div
                      key={ans.question_id}
                      className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2 text-xs"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <p className="font-semibold text-slate-900">{ans.question_title}</p>
                        {!ans.is_open_ended ? (
                          <span className="px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-800">
                            Auto: {ans.auto_points ?? 0} / {ans.max_points ?? 0} pts
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded bg-slate-200/70 text-xs font-semibold text-slate-700">
                            Open-ended (max {maxPts} pts)
                          </span>
                        )}
                      </div>

                      <p className="text-slate-700 bg-white rounded-lg border border-slate-200/80 p-2.5 whitespace-pre-line">
                        {ans.answer_text || '(Blank)'}
                      </p>

                      {ans.is_open_ended && !readOnly && (
                        <div className="pt-1 space-y-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <label className="text-xs font-semibold text-slate-700">
                              HR Score (0–{maxPts}):
                            </label>
                            <input
                              type="number"
                              min={0}
                              max={maxPts}
                              step="0.5"
                              value={openGradeInputs[ans.question_id] ?? ''}
                              onChange={(e) =>
                                setOpenGradeInputs((prev) => ({
                                  ...prev,
                                  [ans.question_id]: e.target.value,
                                }))
                              }
                              className="w-24 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-900"
                            />
                            <button
                              type="button"
                              disabled={suggestion?.loading || !ans.answer_text}
                              onClick={() =>
                                handleSuggestOpenScore(
                                  ans.question_id,
                                  ans.question_title,
                                  ans.answer_text,
                                  maxPts
                                )
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 disabled:opacity-50 cursor-pointer"
                            >
                              {suggestion?.loading ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <Sparkles className="w-3 h-3 text-slate-600" />
                              )}
                              <span>Suggest score (AI)</span>
                            </button>
                          </div>

                          {suggestion && !suggestion.loading && (
                            <div className="rounded-lg border border-slate-200 bg-white p-2.5 text-xs text-slate-700">
                              {suggestion.ok ? (
                                <>
                                  <strong>
                                    AI Suggestion: {suggestion.suggested_score} /{' '}
                                    {suggestion.max_points} pts
                                  </strong>{' '}
                                  — {suggestion.rationale}{' '}
                                  <span className="text-slate-500">
                                    (Adjust if needed and click Confirm open-ended scores below.)
                                  </span>
                                </>
                              ) : (
                                <span>{suggestion.rationale}</span>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {assessment.raw_answers.some((a) => a.is_open_ended) && !readOnly && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={savingOpenGrades}
                    onClick={handleSaveOpenGrades}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                  >
                    {savingOpenGrades && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>Confirm open-ended scores</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Manual Score Fallback Drawer */}
      {showManualFallback && !readOnly && (
        <div
          data-testid="hr-manual-score-box"
          className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3"
        >
          <p className="text-xs font-semibold text-slate-900">
            Manual Assessment Score Override / Fallback (0–100)
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Score (0–100)
              </label>
              <input
                type="number"
                min={0}
                max={100}
                step="0.5"
                placeholder="e.g. 85"
                value={manualScoreInput}
                onChange={(e) => setManualScoreInput(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs text-slate-900"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                HR Notes
              </label>
              <input
                type="text"
                placeholder="Reason or assessment source note..."
                value={manualNotesInput}
                onChange={(e) => setManualNotesInput(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs text-slate-900"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowManualFallback(false)}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-200/60 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={savingManual}
              onClick={handleSaveManualScore}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
            >
              {savingManual && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Save manual score</span>
            </button>
          </div>
        </div>
      )}

      {/* Duplicate / Unmatched Responses Review List */}
      {reviewItems.length > 0 && (
        <div
          data-testid="hr-assessment-review-queue"
          className="rounded-xl border border-amber-200 bg-amber-50/50 p-4 space-y-2.5"
        >
          <div className="flex items-center justify-between">
            <h5 className="text-xs font-semibold text-amber-900">
              Duplicate / Unmatched Form Submissions ({reviewItems.length})
            </h5>
            <span className="text-xs text-amber-800">
              Only the first valid submission per application is scored automatically.
            </span>
          </div>

          <div className="space-y-2">
            {reviewItems.map((item) => (
              <div
                key={item.id}
                className="rounded-lg border border-amber-200 bg-white p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 text-xs font-semibold uppercase">
                      {item.issue_type}
                    </span>
                    <span className="font-mono font-semibold text-slate-800">
                      Code: {item.submitted_code || '(missing)'}
                    </span>
                    {item.respondent_email && (
                      <span className="text-slate-500">• {item.respondent_email}</span>
                    )}
                  </div>
                  <p className="text-xs text-slate-600">
                    Response ID: {item.response_id}
                  </p>
                </div>

                {!readOnly && (
                  <button
                    type="button"
                    onClick={() => handleResolveReviewItem(item.id)}
                    className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                  >
                    Dismiss
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export default AssessmentHRPanel;
