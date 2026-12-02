'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import {
  Award,
  BarChart3,
  CheckCircle2,
  Clock,
  FileText,
  Loader2,
  Send,
  Trophy,
  Upload,
  XCircle,
} from 'lucide-react';
import { getAssetUrl } from '../../services/api';
import phase7Service, {
  JobFinalistRankingRow,
  StaffApplicationEvaluationBundle,
} from '../../services/phase7Service';
import { computeRubricScore100 } from '../../utils/phase7Helpers';

interface Phase7EvaluationHRPanelProps {
  applicationId: number | string;
  jobId?: number | string | null;
  defaultPositionTitle?: string;
  isWithdrawn?: boolean;
  readOnly?: boolean;
  onStatusChanged?: () => void;
}

type RatingDraftMap = Record<string, { rating: number; note: string }>;

const Phase7EvaluationHRPanel: React.FC<Phase7EvaluationHRPanelProps> = ({
  applicationId,
  jobId,
  defaultPositionTitle = '',
  isWithdrawn = false,
  readOnly = false,
  onStatusChanged,
}) => {
  const [loading, setLoading] = useState(true);
  const [bundle, setBundle] = useState<StaffApplicationEvaluationBundle | null>(null);
  const [activeRubricStage, setActiveRubricStage] = useState<'initial' | 'final'>('initial');

  const [initialDraft, setInitialDraft] = useState<RatingDraftMap>({});
  const [initialNotes, setInitialNotes] = useState('');
  const [initialResult, setInitialResult] = useState<'Passed' | 'Not Selected'>('Passed');
  const [savingInitial, setSavingInitial] = useState(false);

  const [finalDraft, setFinalDraft] = useState<RatingDraftMap>({});
  const [finalNotes, setFinalNotes] = useState('');
  const [savingFinal, setSavingFinal] = useState(false);

  const [showRanking, setShowRanking] = useState(false);
  const [rankingLoading, setRankingLoading] = useState(false);
  const [rankingRows, setRankingRows] = useState<JobFinalistRankingRow[]>([]);

  const [decisionChoice, setDecisionChoice] = useState<'Selected' | 'Not Selected'>('Selected');
  const [decisionNote, setDecisionNote] = useState('');
  const [decisionApplicantMsg, setDecisionApplicantMsg] = useState('');
  const [savingDecision, setSavingDecision] = useState(false);

  const [offerTitle, setOfferTitle] = useState(defaultPositionTitle);
  const [offerSalary, setOfferSalary] = useState('');
  const [offerStartDate, setOfferStartDate] = useState('');
  const [offerExpiryAt, setOfferExpiryAt] = useState('');
  const [offerNotes, setOfferNotes] = useState('');
  const [offerFileUrl, setOfferFileUrl] = useState<string | null>(null);
  const [uploadingOfferFile, setUploadingOfferFile] = useState(false);
  const [savingOffer, setSavingOffer] = useState(false);

  const offerFileRef = useRef<HTMLInputElement | null>(null);

  const initDraftFromBundle = useCallback((b: StaffApplicationEvaluationBundle) => {
    const criteria = b.rubric_config?.criteria || [];

    const buildDraft = (existing?: any): RatingDraftMap => {
      const map: RatingDraftMap = {};
      for (const c of criteria) {
        map[c.id] = { rating: 3, note: '' };
      }
      if (existing && Array.isArray(existing.criteria_ratings)) {
        for (const r of existing.criteria_ratings) {
          map[r.criterion_id] = {
            rating: Number(r.rating || 3),
            note: String(r.note || ''),
          };
        }
      }
      return map;
    };

    setInitialDraft(buildDraft(b.initial_interview));
    setInitialNotes(b.initial_interview?.overall_notes || '');
    if (b.initial_interview?.result === 'Not Selected') {
      setInitialResult('Not Selected');
    } else {
      setInitialResult('Passed');
    }

    setFinalDraft(buildDraft(b.final_interview));
    setFinalNotes(b.final_interview?.overall_notes || '');

    if (b.hr_decision === 'Selected' || b.hr_decision === 'Not Selected') {
      setDecisionChoice(b.hr_decision);
    }
    setDecisionNote(b.hr_decision_note || '');

    if (b.offer) {
      setOfferTitle(b.offer.position_title || defaultPositionTitle);
      setOfferSalary(b.offer.salary || '');
      setOfferStartDate(b.offer.start_date || '');
      if (b.offer.expiry_at) {
        const d = new Date(b.offer.expiry_at);
        if (!Number.isNaN(d.getTime())) {
          const pad = (n: number) => String(n).padStart(2, '0');
          setOfferExpiryAt(
            `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
              d.getHours()
            )}:${pad(d.getMinutes())}`
          );
        }
      }
      setOfferNotes(b.offer.notes || '');
      setOfferFileUrl(b.offer.offer_file_url || null);
    } else if (defaultPositionTitle) {
      setOfferTitle(defaultPositionTitle);
    }
  }, [defaultPositionTitle]);

  const loadBundle = useCallback(async () => {
    if (!applicationId) return;
    setLoading(true);
    try {
      const data = await phase7Service.getApplicationEvaluation(applicationId);
      setBundle(data);
      initDraftFromBundle(data);
    } catch {
      // Non-blocking
    } finally {
      setLoading(false);
    }
  }, [applicationId, initDraftFromBundle]);

  useEffect(() => {
    loadBundle();
  }, [loadBundle]);

  const loadRanking = async () => {
    const targetJid = jobId ?? bundle?.job_id;
    if (!targetJid) return;
    setRankingLoading(true);
    try {
      const res = await phase7Service.getJobRanking(targetJid);
      setRankingRows(res.candidates || []);
    } catch {
      toast.error('Could not load finalist ranking.');
    } finally {
      setRankingLoading(false);
    }
  };

  const handleToggleRanking = () => {
    const next = !showRanking;
    setShowRanking(next);
    if (next) loadRanking();
  };

  const handleSaveInterviewScore = async (stage: 'initial' | 'final') => {
    if (!bundle) return;
    const criteria = bundle.rubric_config?.criteria || [];
    const draft = stage === 'initial' ? initialDraft : finalDraft;
    const ratingsPayload = criteria.map((c) => ({
      criterion_id: c.id,
      label: c.label,
      rating: Number(draft[c.id]?.rating || 3),
      note: draft[c.id]?.note || '',
    }));

    if (stage === 'initial') setSavingInitial(true);
    else setSavingFinal(true);

    try {
      await phase7Service.recordInterviewScore(applicationId, {
        stage,
        criteria_ratings: ratingsPayload,
        overall_notes: stage === 'initial' ? initialNotes : finalNotes,
        result: stage === 'initial' ? initialResult : 'Completed',
      });
      toast.success(
        stage === 'initial'
          ? `Initial interview score saved (${initialResult}).`
          : 'Final interview score saved and performance score updated.'
      );
      await loadBundle();
      if (showRanking) await loadRanking();
      if (onStatusChanged) onStatusChanged();
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || 'Could not save interview scorecard.');
    } finally {
      if (stage === 'initial') setSavingInitial(false);
      else setSavingFinal(false);
    }
  };

  const handleSaveDecision = async () => {
    setSavingDecision(true);
    try {
      const updated = await phase7Service.recordDecision(applicationId, {
        decision: decisionChoice,
        note: decisionNote || undefined,
        message_to_applicant: decisionApplicantMsg || undefined,
      });
      setBundle(updated);
      setDecisionApplicantMsg('');
      toast.success(`Decision recorded: ${decisionChoice}.`);
      if (showRanking) await loadRanking();
      if (onStatusChanged) onStatusChanged();
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || 'Could not save HR decision.');
    } finally {
      setSavingDecision(false);
    }
  };

  const handleOfferFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (e.target) e.target.value = '';
    if (!f) return;
    setUploadingOfferFile(true);
    try {
      const res = await phase7Service.uploadOfferFile(applicationId, f);
      setOfferFileUrl(res.offer_file_url);
      toast.success(`Attached offer document: ${res.filename}`);
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || 'Could not upload offer file.');
    } finally {
      setUploadingOfferFile(false);
    }
  };

  const handleSendOffer = async () => {
    if (!offerTitle.trim() || !offerSalary.trim() || !offerStartDate.trim()) {
      toast.error('Position, salary, and start date are required to send a job offer.');
      return;
    }
    setSavingOffer(true);
    try {
      await phase7Service.saveOffer(applicationId, {
        position_title: offerTitle.trim(),
        salary: offerSalary.trim(),
        start_date: offerStartDate.trim(),
        expiry_at: offerExpiryAt ? new Date(offerExpiryAt).toISOString() : null,
        notes: offerNotes || undefined,
        offer_file_url: offerFileUrl,
      });
      toast.success('Job offer sent to applicant.');
      await loadBundle();
      if (onStatusChanged) onStatusChanged();
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || 'Could not send job offer.');
    } finally {
      setSavingOffer(false);
    }
  };

  const handleMarkOfferSigned = async () => {
    setSavingOffer(true);
    try {
      await phase7Service.markOfferSigned(applicationId);
      toast.success('Job offer marked as Signed by applicant.');
      await loadBundle();
      if (onStatusChanged) onStatusChanged();
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || 'Could not mark offer as signed.');
    } finally {
      setSavingOffer(false);
    }
  };

  if (loading) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-6 flex items-center gap-2 text-xs text-slate-500">
        <Loader2 className="w-4 h-4 animate-spin" />
        <span>Loading interview scorecards, final performance score, and offer details...</span>
      </div>
    );
  }

  if (!bundle) return null;

  const criteria = bundle.rubric_config?.criteria || [];
  const activeDraft = activeRubricStage === 'initial' ? initialDraft : finalDraft;
  const setActiveDraft =
    activeRubricStage === 'initial' ? setInitialDraft : setFinalDraft;
  const liveRubricScore =
    criteria.length > 0
      ? computeRubricScore100(
          criteria.map((c) => ({ rating: Number(activeDraft[c.id]?.rating || 3) }))
        )
      : 0;

  const fp = bundle.final_performance;
  const isCandidateSelected =
    bundle.hr_decision === 'Selected' ||
    bundle.application_status === 'Selected' ||
    bundle.application_status === 'Offer Sent' ||
    bundle.application_status === 'Offer Accepted' ||
    bundle.application_status === 'Offer Signed';

  return (
    <div data-testid="phase7-hr-evaluation-panel" className="space-y-6">
      {/* 1. INTERVIEW SCORING RUBRIC (Initial & Final) */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div>
            <h4 className="text-sm font-semibold text-slate-900">
              Interview Scoring Rubric (1–5 Scale → 0–100 Score)
            </h4>
            <p className="text-xs text-slate-500">
              Criteria are configured in System Configuration. Scores are visible to HR only.
            </p>
          </div>

          <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl">
            {(
              [
                ['initial', 'Initial Interview', bundle.initial_interview?.interview_score],
                ['final', 'Final Interview', bundle.final_interview?.interview_score],
              ] as const
            ).map(([stg, label, savedScore]) => (
              <button
                key={stg}
                type="button"
                onClick={() => setActiveRubricStage(stg)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  activeRubricStage === stg
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
                {savedScore !== undefined && savedScore !== null
                  ? ` (${savedScore.toFixed(0)})`
                  : ''}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2.5">
          {criteria.map((c) => {
            const curRating = Number(activeDraft[c.id]?.rating || 3);
            const curNote = activeDraft[c.id]?.note || '';
            return (
              <div
                key={c.id}
                className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-slate-900">{c.label}</p>
                    {c.description && (
                      <p className="text-xs text-slate-500">{c.description}</p>
                    )}
                  </div>

                  <div className="flex items-center gap-1">
                    {[1, 2, 3, 4, 5].map((num) => (
                      <button
                        key={num}
                        type="button"
                        disabled={readOnly || isWithdrawn}
                        onClick={() =>
                          setActiveDraft((prev) => ({
                            ...prev,
                            [c.id]: {
                              rating: num,
                              note: prev[c.id]?.note || '',
                            },
                          }))
                        }
                        className={`w-8 h-8 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                          curRating === num
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {num}
                      </button>
                    ))}
                  </div>
                </div>

                <input
                  type="text"
                  disabled={readOnly || isWithdrawn}
                  placeholder="Criterion notes / examples observed..."
                  value={curNote}
                  onChange={(e) =>
                    setActiveDraft((prev) => ({
                      ...prev,
                      [c.id]: {
                        rating: prev[c.id]?.rating || 3,
                        note: e.target.value,
                      },
                    }))
                  }
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-800"
                />
              </div>
            );
          })}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Overall Interview Notes
            </label>
            <textarea
              rows={2}
              disabled={readOnly || isWithdrawn}
              placeholder="Summary notes for this interview..."
              value={activeRubricStage === 'initial' ? initialNotes : finalNotes}
              onChange={(e) =>
                activeRubricStage === 'initial'
                  ? setInitialNotes(e.target.value)
                  : setFinalNotes(e.target.value)
              }
              className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-800 resize-none"
            />
          </div>

          {activeRubricStage === 'initial' ? (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Initial Interview Result
              </label>
              <div className="grid grid-cols-2 gap-2">
                {(['Passed', 'Not Selected'] as const).map((resOpt) => (
                  <button
                    key={resOpt}
                    type="button"
                    disabled={readOnly || isWithdrawn}
                    onClick={() => setInitialResult(resOpt)}
                    className={`py-2.5 px-3 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                      initialResult === resOpt
                        ? resOpt === 'Passed'
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-rose-600 text-white border-rose-600'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {resOpt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 flex flex-col justify-center">
              <span className="text-xs font-semibold text-slate-500">
                Final Interview Outcome
              </span>
              <p className="text-xs text-slate-700 mt-0.5">
                Feeds into the Final Performance Score below. Record the final hiring decision in the Decision section.
              </p>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <span className="text-xs font-semibold text-slate-800">
            Converted Interview Score: <strong className="text-sm">{liveRubricScore.toFixed(1)} / 100</strong>
          </span>

          {!readOnly && !isWithdrawn && (
            <button
              type="button"
              disabled={activeRubricStage === 'initial' ? savingInitial : savingFinal}
              onClick={() => handleSaveInterviewScore(activeRubricStage)}
              data-testid={`save-${activeRubricStage}-interview-score-btn`}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
            >
              {(activeRubricStage === 'initial' ? savingInitial : savingFinal) && (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              )}
              <span>
                Save {activeRubricStage === 'initial' ? 'Initial' : 'Final'} Interview Score
              </span>
            </button>
          )}
        </div>
      </div>

      {/* 2. FINAL PERFORMANCE SCORE BREAKDOWN & FINALIST RANKING (HR ONLY) */}
      <div
        data-testid="final-performance-score-card"
        className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
      >
        <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-slate-100">
          <div>
            <div className="flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-slate-700" />
              <h4 className="text-sm font-semibold text-slate-900">
                Final Performance Score (HR Only)
              </h4>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Supports the HR decision — never selects or rejects anyone automatically, and never shown to applicants.
            </p>
          </div>

          <div className="text-right">
            {fp.status === 'Complete' && fp.final_score !== null && fp.final_score !== undefined ? (
              <div>
                <span className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
                  Final Performance Score
                </span>
                <p className="text-2xl font-semibold text-slate-900">
                  {fp.final_score.toFixed(1)} <span className="text-xs font-semibold text-slate-400">/ 100</span>
                </p>
              </div>
            ) : (
              <div>
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 text-xs font-semibold uppercase">
                  <Clock className="w-3 h-3" /> Pending
                </span>
                <p className="text-xs font-semibold text-slate-600 mt-1">
                  Partial total so far: <strong>{fp.partial_score.toFixed(1)} pts</strong> ({fp.completed_weight_pct.toFixed(0)}% of weights completed)
                </p>
              </div>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <th className="py-2 pr-3">Component</th>
                <th className="py-2 px-3">Score</th>
                <th className="py-2 px-3">Configured Wt.</th>
                <th className="py-2 px-3">Effective Wt.</th>
                <th className="py-2 px-3">Contribution</th>
                <th className="py-2 pl-3 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(fp.breakdown || []).map((row) => (
                <tr key={row.key} className="text-slate-800">
                  <td className="py-2.5 pr-3 font-semibold">{row.label}</td>
                  <td className="py-2.5 px-3">
                    {row.raw_score !== null && row.raw_score !== undefined
                      ? `${row.raw_score.toFixed(1)}`
                      : '—'}
                  </td>
                  <td className="py-2.5 px-3 text-slate-500">{row.configured_weight}%</td>
                  <td className="py-2.5 px-3">
                    {row.applicable ? `${row.effective_weight}%` : '—'}
                  </td>
                  <td className="py-2.5 px-3 font-semibold">
                    {row.contribution !== null && row.contribution !== undefined
                      ? `${row.contribution.toFixed(2)} pts`
                      : '—'}
                  </td>
                  <td className="py-2.5 pl-3 text-right">
                    <span
                      className={`px-2 py-0.5 rounded text-xs font-semibold ${
                        row.status_label === 'Scored'
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : row.status_label === 'Not applicable'
                            ? 'bg-slate-100 text-slate-500'
                            : 'bg-amber-50 text-amber-800 border border-amber-200'
                      }`}
                    >
                      {row.status_label}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs text-slate-500">
          <span>
            Weights stored with result: Job Match {fp.weights_used?.job_match}% · Assessment{' '}
            {fp.weights_used?.assessment}% · Initial {fp.weights_used?.initial_interview}% · Final{' '}
            {fp.weights_used?.final_interview}%
          </span>

          <button
            type="button"
            onClick={handleToggleRanking}
            className="inline-flex items-center gap-1 text-xs font-semibold text-slate-800 hover:underline cursor-pointer"
          >
            <Trophy className="w-3.5 h-3.5 text-amber-600" />
            <span>{showRanking ? 'Hide finalist ranking' : 'View finalist ranking for this job'}</span>
          </button>
        </div>

        {showRanking && (
          <div
            data-testid="job-finalists-ranking-table"
            className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2"
          >
            <h5 className="text-xs font-semibold text-slate-900">
              Finalist Ranking (HR View)
            </h5>
            {rankingLoading ? (
              <div className="py-4 flex items-center gap-2 text-xs text-slate-500">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Loading ranking...</span>
              </div>
            ) : rankingRows.length === 0 ? (
              <p className="text-xs text-slate-500">No candidates found for this job.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs font-semibold uppercase text-slate-500">
                      <th className="py-1.5 pr-2">Rank</th>
                      <th className="py-1.5 px-2">Candidate</th>
                      <th className="py-1.5 px-2">Final / Partial Score</th>
                      <th className="py-1.5 px-2">Decision</th>
                      <th className="py-1.5 pl-2 text-right">Offer</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/70">
                    {rankingRows.map((r) => (
                      <tr
                        key={r.application_id}
                        className={
                          String(r.application_id) === String(applicationId)
                            ? 'bg-white font-semibold'
                            : ''
                        }
                      >
                        <td className="py-2 pr-2 font-semibold">#{r.rank}</td>
                        <td className="py-2 px-2">{r.candidate_name}</td>
                        <td className="py-2 px-2">
                          {r.final_performance.status === 'Complete' &&
                          r.final_performance.final_score !== null &&
                          r.final_performance.final_score !== undefined
                            ? `${r.final_performance.final_score.toFixed(1)}`
                            : `Pending (${r.final_performance.partial_score.toFixed(1)} partial)`}
                        </td>
                        <td className="py-2 px-2">{r.hr_decision || '—'}</td>
                        <td className="py-2 pl-2 text-right">{r.offer_status || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {/* 3. HR FINAL DECISION (Selected / Not Selected) */}
      {!readOnly && !isWithdrawn && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
            <div>
              <h4 className="text-sm font-semibold text-slate-900">HR Final Decision</h4>
              <p className="text-xs text-slate-500">
                Record Selected or Not Selected. Not Selected keeps the applicant&apos;s feedback view accessible.
              </p>
            </div>
            {bundle.hr_decision && (
              <span
                className={`px-2.5 py-1 rounded-full text-xs font-semibold ${
                  bundle.hr_decision === 'Selected'
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : 'bg-rose-50 text-rose-700 border border-rose-200'
                }`}
              >
                Current: {bundle.hr_decision}
              </span>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            {(['Selected', 'Not Selected'] as const).map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => setDecisionChoice(opt)}
                className={`py-2.5 px-4 rounded-xl text-xs font-semibold border flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  decisionChoice === opt
                    ? opt === 'Selected'
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-rose-600 text-white border-rose-600'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {opt === 'Selected' ? <CheckCircle2 className="w-4 h-4" /> : <XCircle className="w-4 h-4" />}
                <span>{opt}</span>
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Internal HR Note (Optional — Not shown to applicant)
              </label>
              <input
                type="text"
                placeholder="Internal selection rationale..."
                value={decisionNote}
                onChange={(e) => setDecisionNote(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-800"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Message to Applicant (Optional)
              </label>
              <input
                type="text"
                placeholder="Sent in application messages & notification..."
                value={decisionApplicantMsg}
                onChange={(e) => setDecisionApplicantMsg(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-800"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={savingDecision}
              onClick={handleSaveDecision}
              data-testid="save-hr-decision-btn"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
            >
              {savingDecision && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Confirm Decision ({decisionChoice})</span>
            </button>
          </div>
        </div>
      )}

      {/* 4. JOB OFFER (Selected Candidates Only) */}
      {isCandidateSelected && !isWithdrawn && (
        <div
          data-testid="hr-job-offer-section"
          className="bg-white border border-emerald-200 rounded-xl p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <Award className="w-4 h-4 text-emerald-600" />
              <div>
                <h4 className="text-sm font-semibold text-slate-900">Job Offer</h4>
                <p className="text-xs text-slate-500">
                  Send offer details for applicant response. Contract signing and onboarding happen outside the system.
                </p>
              </div>
            </div>

            {(bundle.offer || bundle.application_status === 'Offer Signed') && (
              <span
                className={`px-2.5 py-1 rounded-full text-xs font-semibold border ${
                  bundle.offer?.status === 'Signed' || bundle.application_status === 'Offer Signed'
                    ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                    : bundle.offer?.status === 'Accepted'
                      ? 'bg-teal-50 text-teal-800 border-teal-200'
                      : bundle.offer?.status === 'Declined'
                        ? 'bg-rose-50 text-rose-800 border-rose-200'
                        : bundle.offer?.status === 'Expired'
                          ? 'bg-amber-50 text-amber-800 border-amber-200'
                          : 'bg-blue-50 text-blue-800 border-blue-200'
                }`}
              >
                Status:{' '}
                {bundle.offer?.status === 'Signed' || bundle.application_status === 'Offer Signed'
                  ? 'Signed by Applicant'
                  : bundle.offer?.status === 'Offer Sent'
                    ? 'Offer Sent (Online)'
                    : bundle.offer?.status}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Position Title
              </label>
              <input
                type="text"
                value={offerTitle}
                onChange={(e) => setOfferTitle(e.target.value)}
                placeholder="e.g. Quality Assurance Chemist"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-900"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Salary / Compensation Package
              </label>
              <input
                type="text"
                value={offerSalary}
                onChange={(e) => setOfferSalary(e.target.value)}
                placeholder="e.g. ₱38,000 / month + benefits"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-900"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Target Start Date
              </label>
              <input
                type="date"
                value={offerStartDate}
                onChange={(e) => setOfferStartDate(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-900"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Offer Expiry Date &amp; Time (Optional)
              </label>
              <input
                type="datetime-local"
                value={offerExpiryAt}
                onChange={(e) => setOfferExpiryAt(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-900"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Offer Notes / Next Steps
            </label>
            <textarea
              rows={2}
              value={offerNotes}
              onChange={(e) => setOfferNotes(e.target.value)}
              placeholder="Include reporting instructions or contact details for contract signing..."
              className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-900 resize-none"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <input
                ref={offerFileRef}
                type="file"
                accept=".pdf,.doc,.docx"
                className="hidden"
                onChange={handleOfferFileUpload}
              />
              <button
                type="button"
                disabled={uploadingOfferFile}
                onClick={() => offerFileRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                {uploadingOfferFile ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Upload className="w-3.5 h-3.5" />
                )}
                <span>{offerFileUrl ? 'Replace offer file' : 'Attach offer file (Optional)'}</span>
              </button>

              {offerFileUrl && (
                <a
                  href={getAssetUrl(offerFileUrl)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:underline"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>View attached file</span>
                </a>
              )}
            </div>

            {!readOnly && (
              <div className="flex flex-wrap items-center gap-2">
                {bundle.offer?.status !== 'Signed' && bundle.application_status !== 'Offer Signed' && (
                  <button
                    type="button"
                    disabled={savingOffer}
                    onClick={handleMarkOfferSigned}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold disabled:opacity-50 cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Mark Signed by Applicant</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={savingOffer}
                  onClick={handleSendOffer}
                  data-testid="send-job-offer-btn"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                >
                  {savingOffer ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Send className="w-3.5 h-3.5" />
                  )}
                  <span>{bundle.offer ? 'Update & Resend Offer' : 'Send Job Offer'}</span>
                </button>
              </div>
            )}
          </div>

          {bundle.offer?.applicant_response_note && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
              <strong>Applicant response note:</strong> {bundle.offer.applicant_response_note}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default Phase7EvaluationHRPanel;
