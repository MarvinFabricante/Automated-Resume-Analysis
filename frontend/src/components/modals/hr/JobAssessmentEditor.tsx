'use client';

import React, { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import {
  Sparkles,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  CheckCircle2,
  Eye,
  Edit3,
  Loader2,
  AlertTriangle,
  Save,
  RefreshCw,
} from 'lucide-react';
import recruitmentFlowService, {
  AssessmentQuestionHR,
} from '../../../services/recruitmentFlowService';

interface JobAssessmentEditorProps {
  jobId: string;
  jobTitle?: string;
  assessmentEnabled: boolean;
  assessmentAutoSend: boolean;
  onToggleEnabled: (enabled: boolean) => void;
  onToggleAutoSend: (autoSend: boolean) => void;
  onApprovedChange?: (approved: boolean) => void;
}

const JobAssessmentEditor: React.FC<JobAssessmentEditorProps> = ({
  jobId,
  jobTitle = 'This Position',
  assessmentEnabled,
  assessmentAutoSend,
  onToggleEnabled,
  onToggleAutoSend,
  onApprovedChange,
}) => {
  const [loading, setLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [approving, setApproving] = useState(false);
  const [previewMode, setPreviewMode] = useState(false);

  const [assessmentId, setAssessmentId] = useState<number | null>(null);
  const [version, setVersion] = useState<number>(1);
  const [isApproved, setIsApproved] = useState<boolean>(false);
  const [approvedBy, setApprovedBy] = useState<string | null>(null);
  const [title, setTitle] = useState<string>(`${jobTitle} Assessment`);
  const [instructions, setInstructions] = useState<string>(
    'Answer each question honestly based on your practical experience. You have one attempt.'
  );
  const [timeLimitMinutes, setTimeLimitMinutes] = useState<number>(30);
  const [passingScore, setPassingScore] = useState<number>(70);
  const [deadlineDays, setDeadlineDays] = useState<number>(5);
  const [questions, setQuestions] = useState<AssessmentQuestionHR[]>([]);

  const loadExisting = useCallback(async () => {
    if (!jobId) return;
    setLoading(true);
    try {
      const res = await recruitmentFlowService.getJobAssessmentHR(jobId);
      const data = res.data;
      if (data && data.has_assessment && data.assessment) {
        const a = data.assessment;
        setAssessmentId(a.id);
        setVersion(a.version || 1);
        setIsApproved(Boolean(a.is_approved));
        setApprovedBy(a.approved_by || null);
        setTitle(a.title || `${jobTitle} Assessment`);
        setInstructions(a.instructions || '');
        setTimeLimitMinutes(a.time_limit_minutes || 30);
        setPassingScore(a.passing_score ?? 70);
        setDeadlineDays(a.deadline_days || 5);
        setQuestions(Array.isArray(a.questions) ? a.questions : []);
        onApprovedChange?.(Boolean(a.is_approved));
      } else {
        setAssessmentId(null);
        setIsApproved(false);
        onApprovedChange?.(false);
      }
    } catch {
      // No assessment yet
    } finally {
      setLoading(false);
    }
  }, [jobId, jobTitle, onApprovedChange]);

  useEffect(() => {
    loadExisting();
  }, [loadExisting]);

  const handleGenerate = async (regenerate = false) => {
    if (!jobId) {
      toast.error('Please save the job posting first before generating an assessment.');
      return;
    }
    setGenerating(true);
    try {
      const res = await recruitmentFlowService.generateJobAssessmentHR(jobId, 10, regenerate);
      const a = res.data;
      setAssessmentId(a.id);
      setVersion(a.version || 1);
      setIsApproved(false);
      setApprovedBy(null);
      setTitle(a.title || `${jobTitle} Assessment`);
      setInstructions(a.instructions || '');
      setTimeLimitMinutes(a.time_limit_minutes || 30);
      setPassingScore(a.passing_score ?? 70);
      setDeadlineDays(a.deadline_days || 5);
      setQuestions(Array.isArray(a.questions) ? a.questions : []);
      onToggleEnabled(true);
      onApprovedChange?.(false);
      toast.success(
        regenerate
          ? 'New assessment draft generated. Review and approve before activating the job.'
          : 'Assessment draft generated! Review questions and click Approve when ready.'
      );
    } catch (err: any) {
      toast.error(
        err?.response?.data?.detail || 'Could not generate assessment draft. You can add questions manually.'
      );
    } finally {
      setGenerating(false);
    }
  };

  const handleSave = async () => {
    if (!jobId) return;
    setSaving(true);
    try {
      const res = await recruitmentFlowService.updateJobAssessmentHR(jobId, {
        title,
        instructions,
        questions,
        time_limit_minutes: timeLimitMinutes,
        passing_score: passingScore,
        deadline_days: deadlineDays,
        assessment_enabled: assessmentEnabled,
        assessment_auto_send: assessmentAutoSend,
      });
      const a = res.data;
      setAssessmentId(a.id);
      setVersion(a.version || version);
      setIsApproved(Boolean(a.is_approved));
      onApprovedChange?.(Boolean(a.is_approved));
      toast.success('Assessment changes saved.');
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || 'Could not save assessment changes.');
    } finally {
      setSaving(false);
    }
  };

  const handleApprove = async () => {
    if (!jobId) return;
    if (questions.length === 0) {
      toast.error('Add or generate at least one question before approving.');
      return;
    }
    setApproving(true);
    try {
      // Save latest edits first, then approve
      await recruitmentFlowService.updateJobAssessmentHR(jobId, {
        title,
        instructions,
        questions,
        time_limit_minutes: timeLimitMinutes,
        passing_score: passingScore,
        deadline_days: deadlineDays,
        assessment_enabled: true,
        assessment_auto_send: assessmentAutoSend,
      });
      const res = await recruitmentFlowService.approveJobAssessmentHR(jobId);
      setIsApproved(Boolean(res.data?.is_approved ?? true));
      setApprovedBy(res.data?.approved_by || 'HR');
      onApprovedChange?.(true);
      toast.success('Assessment approved! This job can now be set to Active.');
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || 'Could not approve assessment.');
    } finally {
      setApproving(false);
    }
  };

  const addQuestion = (type: 'mcq' | 'short_answer') => {
    setIsApproved(false);
    setQuestions((prev) => [
      ...prev,
      {
        id: `q_${Date.now()}_${prev.length + 1}`,
        question_type: type,
        prompt: '',
        options: type === 'mcq' ? ['Option A', 'Option B', 'Option C', 'Option D'] : [],
        correct_option_index: type === 'mcq' ? 0 : null,
        sample_answer: '',
        rubric: '',
        points: 10,
        competency_tag: '',
      },
    ]);
  };

  const updateQuestion = (idx: number, patch: Partial<AssessmentQuestionHR>) => {
    setIsApproved(false);
    setQuestions((prev) => prev.map((q, i) => (i === idx ? { ...q, ...patch } : q)));
  };

  const deleteQuestion = (idx: number) => {
    setIsApproved(false);
    setQuestions((prev) => prev.filter((_, i) => i !== idx));
  };

  const moveQuestion = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= questions.length) return;
    setIsApproved(false);
    setQuestions((prev) => {
      const next = [...prev];
      const [moved] = next.splice(idx, 1);
      next.splice(target, 0, moved);
      return next;
    });
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h4 className="text-sm sm:text-base font-bold text-slate-900">
            Job-Specific Assessment
          </h4>
          <p className="text-xs text-slate-600">
            Optional 10-question job assessment sent after a candidate passes the initial interview.
          </p>
        </div>

        <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-800 cursor-pointer">
          <input
            type="checkbox"
            checked={assessmentEnabled}
            onChange={(e) => onToggleEnabled(e.target.checked)}
            className="h-4 w-4 rounded border-slate-300 text-[#D60041]"
          />
          Enable assessment for this job
        </label>
      </div>

      {assessmentEnabled && (
        <div className="space-y-4 pt-2 border-t border-slate-200">
          {/* Approval Status Banner */}
          {isApproved ? (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900 flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 font-semibold">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                Assessment v{version} Approved{approvedBy ? ` by ${approvedBy}` : ''}
              </span>
              <span className="text-emerald-700">{questions.length} questions</span>
            </div>
          ) : (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <span>
                <strong>Review &amp; Approval Required:</strong> HR must review and approve the
                assessment before this job can be set to Active. Answer keys stay strictly on the
                server.
              </span>
            </div>
          )}

          {/* Action Toolbar */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={generating || !jobId}
              onClick={() => handleGenerate(Boolean(assessmentId))}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {generating ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> Generating draft...
                </>
              ) : assessmentId ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5" /> Regenerate Assessment
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5" /> Generate Assessment
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => addQuestion('mcq')}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Plus className="w-3.5 h-3.5" /> Add MCQ
            </button>

            <button
              type="button"
              onClick={() => addQuestion('short_answer')}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Plus className="w-3.5 h-3.5" /> Add Scenario Question
            </button>

            <button
              type="button"
              onClick={() => setPreviewMode((p) => !p)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 ml-auto"
            >
              {previewMode ? (
                <>
                  <Edit3 className="w-3.5 h-3.5" /> Edit Mode
                </>
              ) : (
                <>
                  <Eye className="w-3.5 h-3.5" /> Applicant Preview
                </>
              )}
            </button>
          </div>

          {/* Settings Row */}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Time Limit (min)
              </label>
              <input
                type="number"
                min={5}
                max={240}
                value={timeLimitMinutes}
                onChange={(e) => setTimeLimitMinutes(Number(e.target.value) || 30)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Reference Passing Score (%)
              </label>
              <input
                type="number"
                min={0}
                max={100}
                value={passingScore}
                onChange={(e) => setPassingScore(Number(e.target.value) || 70)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Deadline (days)
              </label>
              <input
                type="number"
                min={1}
                max={60}
                value={deadlineDays}
                onChange={(e) => setDeadlineDays(Number(e.target.value) || 5)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              />
            </div>
            <div className="flex items-end pb-1.5">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={assessmentAutoSend}
                  onChange={(e) => onToggleAutoSend(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-[#D60041]"
                />
                Auto-send after Passed Initial Interview
              </label>
            </div>
          </div>

          {loading ? (
            <div className="py-6 text-center text-xs text-slate-500">
              <Loader2 className="w-5 h-5 animate-spin mx-auto mb-1 text-[#D60041]" />
              Loading assessment...
            </div>
          ) : questions.length === 0 ? (
            <p className="rounded-xl border border-dashed border-slate-300 bg-white p-5 text-center text-xs text-slate-500">
              Click <strong>Generate Assessment</strong> to draft ~10 job-relevant questions using
              this job&apos;s description and requirements, or add questions manually.
            </p>
          ) : previewMode ? (
            /* APPLICANT PREVIEW (NO ANSWER KEYS!) */
            <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Applicant Preview (Answer keys hidden)
              </p>
              <h5 className="text-sm font-bold text-slate-900">{title}</h5>
              <p className="text-xs text-slate-600">{instructions}</p>
              <div className="space-y-3 pt-2">
                {questions.map((q, idx) => (
                  <div key={q.id || idx} className="rounded-lg border border-slate-200 p-3 space-y-2">
                    <p className="text-xs font-bold text-slate-800">
                      Q{idx + 1}. {q.prompt} ({q.points} pts)
                    </p>
                    {q.question_type === 'mcq' ? (
                      <ul className="space-y-1 pl-2 text-xs text-slate-600">
                        {q.options.map((opt, oi) => (
                          <li key={oi}>
                            {String.fromCharCode(65 + oi)}. {opt}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <div className="h-12 rounded border border-dashed border-slate-300 bg-slate-50 px-2 py-1 text-[11px] text-slate-400">
                        Short scenario text response box...
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ) : (
            /* HR EDIT MODE WITH ANSWER KEYS & RUBRICS */
            <div className="space-y-3 max-h-[380px] overflow-y-auto pr-1">
              {questions.map((q, idx) => (
                <div
                  key={q.id || idx}
                  className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-700">
                      Q{idx + 1} · {q.question_type === 'mcq' ? 'Multiple Choice' : 'Short Scenario'}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        min={1}
                        max={100}
                        value={q.points}
                        onChange={(e) =>
                          updateQuestion(idx, { points: Number(e.target.value) || 10 })
                        }
                        aria-label="Question points"
                        className="w-16 rounded border border-slate-300 px-2 py-0.5 text-xs text-center"
                      />
                      <span className="text-[11px] text-slate-500">pts</span>
                      <button
                        type="button"
                        onClick={() => moveQuestion(idx, -1)}
                        disabled={idx === 0}
                        className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-30"
                        title="Move up"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveQuestion(idx, 1)}
                        disabled={idx === questions.length - 1}
                        className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-30"
                        title="Move down"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteQuestion(idx)}
                        className="p-1 text-red-500 hover:text-red-700"
                        title="Delete question"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <textarea
                    rows={2}
                    value={q.prompt}
                    onChange={(e) => updateQuestion(idx, { prompt: e.target.value })}
                    placeholder="Question prompt..."
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                  />

                  {q.question_type === 'mcq' ? (
                    <div className="space-y-1.5">
                      <p className="text-[11px] font-semibold text-slate-500">
                        Options (select radio for correct answer key):
                      </p>
                      {(q.options || []).map((opt, oi) => (
                        <div key={oi} className="flex items-center gap-2">
                          <input
                            type="radio"
                            name={`correct-${idx}`}
                            checked={q.correct_option_index === oi}
                            onChange={() => updateQuestion(idx, { correct_option_index: oi })}
                            className="text-[#D60041]"
                          />
                          <input
                            type="text"
                            value={opt}
                            onChange={(e) => {
                              const nextOpts = [...q.options];
                              nextOpts[oi] = e.target.value;
                              updateQuestion(idx, { options: nextOpts });
                            }}
                            className="flex-1 rounded border border-slate-300 px-2 py-1 text-xs"
                          />
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-500 mb-0.5">
                          Sample Answer (HR only)
                        </label>
                        <textarea
                          rows={2}
                          value={q.sample_answer || ''}
                          onChange={(e) => updateQuestion(idx, { sample_answer: e.target.value })}
                          className="w-full rounded border border-slate-300 px-2 py-1 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-500 mb-0.5">
                          Scoring Rubric (HR only)
                        </label>
                        <textarea
                          rows={2}
                          value={q.rubric || ''}
                          onChange={(e) => updateQuestion(idx, { rubric: e.target.value })}
                          className="w-full rounded border border-slate-300 px-2 py-1 text-xs"
                        />
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Save & Approve Buttons */}
          {questions.length > 0 && (
            <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-200">
              <button
                type="button"
                disabled={saving}
                onClick={handleSave}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
              >
                {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                Save Draft
              </button>
              <button
                type="button"
                disabled={approving}
                onClick={handleApprove}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {approving ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                )}
                Approve Assessment
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default JobAssessmentEditor;
