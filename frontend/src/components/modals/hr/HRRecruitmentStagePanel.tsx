'use client';

import React, { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import {
  FileCheck2,
  Send,
  Calendar,
  Award,
  Gift,
  CheckCircle2,
  XCircle,
  Loader2,
  Upload,
} from 'lucide-react';
import recruitmentFlowService, { JobOfferItem } from '../../../services/recruitmentFlowService';

interface HRRecruitmentStagePanelProps {
  applicationId: number;
  candidateName: string;
  jobTitle: string;
  status: string;
  assessmentStatus?: string | null;
  hrDecision?: string | null;
  isWithdrawn?: boolean;
  onScheduleFinalInterview?: () => void;
  onUpdated?: () => void;
}

const HRRecruitmentStagePanel: React.FC<HRRecruitmentStagePanelProps> = ({
  applicationId,
  candidateName,
  jobTitle,
  status,
  assessmentStatus,
  hrDecision,
  isWithdrawn = false,
  onScheduleFinalInterview,
  onUpdated,
}) => {
  const [sendingAssess, setSendingAssess] = useState(false);
  const [reviewData, setReviewData] = useState<any | null>(null);
  const [loadingReview, setLoadingReview] = useState(false);
  const [openScores, setOpenScores] = useState<Record<string, { score: number; max_points: number; hr_comment: string }>>({});
  const [reviewNotes, setReviewNotes] = useState('');
  const [savingReview, setSavingReview] = useState(false);

  // HR Decision state
  const [decisionNote, setDecisionNote] = useState('');
  const [decisionMessage, setDecisionMessage] = useState('');
  const [savingDecision, setSavingDecision] = useState<'SELECTED' | 'NOT_SELECTED' | null>(null);

  // Job Offer state
  const [offer, setOffer] = useState<JobOfferItem | null>(null);
  const [offerTitle, setOfferTitle] = useState(jobTitle || '');
  const [offerSalary, setOfferSalary] = useState('');
  const [offerStartDate, setOfferStartDate] = useState('');
  const [offerExpiry, setOfferExpiry] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 7);
    return d.toISOString().slice(0, 10);
  });
  const [offerNotes, setOfferNotes] = useState('');
  const [offerFile, setOfferFile] = useState<{ url: string; filename: string } | null>(null);
  const [uploadingOfferFile, setUploadingOfferFile] = useState(false);
  const [sendingOffer, setSendingOffer] = useState(false);

  const normStatus = (status || '').toUpperCase();
  const isSelected =
    (hrDecision || '').toUpperCase() === 'SELECTED' ||
    normStatus === 'SELECTED' ||
    normStatus.includes('OFFER');

  const loadStageDetails = useCallback(async () => {
    if (!applicationId) return;
    setLoadingReview(true);
    try {
      const [revRes, offRes] = await Promise.allSettled([
        recruitmentFlowService.getAssessmentReviewHR(applicationId),
        recruitmentFlowService.getJobOffer(applicationId),
      ]);
      if (revRes.status === 'fulfilled' && revRes.value.data?.has_attempt) {
        const rd = revRes.value.data;
        setReviewData(rd);
        setReviewNotes(rd.hr_notes || '');
        const initScores: Record<string, { score: number; max_points: number; hr_comment: string }> = {};
        (rd.questions || []).forEach((q: any) => {
          if (q.question_type !== 'mcq') {
            const confirmed = rd.open_confirmed_scores?.[q.id];
            const suggested = rd.open_suggested_scores?.[q.id];
            initScores[q.id] = {
              score: Number(confirmed?.score ?? suggested?.suggested_score ?? 0),
              max_points: Number(q.points || 10),
              hr_comment: confirmed?.hr_comment || '',
            };
          }
        });
        setOpenScores(initScores);
      } else {
        setReviewData(null);
      }
      if (offRes.status === 'fulfilled' && offRes.value.data?.has_offer) {
        const off = offRes.value.data.offer;
        setOffer(off);
        if (off) {
          setOfferTitle(off.position_title || jobTitle);
          setOfferSalary(off.salary || '');
          setOfferStartDate(off.start_date || '');
          setOfferNotes(off.notes || '');
        }
      } else {
        setOffer(null);
      }
    } finally {
      setLoadingReview(false);
    }
  }, [applicationId, jobTitle]);

  useEffect(() => {
    loadStageDetails();
  }, [loadStageDetails]);

  if (isWithdrawn) return null;

  const handleSendAssessment = async () => {
    setSendingAssess(true);
    try {
      await recruitmentFlowService.sendAssessmentToApplication(applicationId);
      toast.success(`Assessment sent to ${candidateName}.`);
      await loadStageDetails();
      onUpdated?.();
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || 'Could not send assessment.');
    } finally {
      setSendingAssess(false);
    }
  };

  const handleConfirmAssessmentReview = async () => {
    setSavingReview(true);
    try {
      await recruitmentFlowService.confirmAssessmentReviewHR(
        applicationId,
        openScores,
        reviewNotes
      );
      toast.success('Assessment scores confirmed and saved.');
      await loadStageDetails();
      onUpdated?.();
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || 'Could not confirm assessment scores.');
    } finally {
      setSavingReview(false);
    }
  };

  const handleRecordDecision = async (decision: 'SELECTED' | 'NOT_SELECTED') => {
    setSavingDecision(decision);
    try {
      await recruitmentFlowService.recordHRDecision(applicationId, {
        decision,
        note: decisionNote.trim() || undefined,
        message: decisionMessage.trim() || undefined,
      });
      toast.success(
        decision === 'SELECTED'
          ? `${candidateName} marked as Selected! You can now send a Job Offer.`
          : `${candidateName} marked as Not Selected.`
      );
      onUpdated?.();
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || 'Could not record hiring decision.');
    } finally {
      setSavingDecision(null);
    }
  };

  const handleUploadOfferAttachment = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingOfferFile(true);
    try {
      const res = await recruitmentFlowService.uploadOfferAttachment(applicationId, file);
      setOfferFile({
        url: res.data.attachment_url,
        filename: res.data.attachment_filename,
      });
      toast.success(`Attached ${file.name}`);
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || 'Could not upload offer file.');
    } finally {
      setUploadingOfferFile(false);
      e.target.value = '';
    }
  };

  const handleSendOffer = async () => {
    if (!offerTitle.trim() || !offerSalary.trim() || !offerStartDate.trim() || !offerExpiry) {
      toast.error('Please fill in position title, salary, start date, and offer expiry date.');
      return;
    }
    setSendingOffer(true);
    try {
      const res = await recruitmentFlowService.sendJobOffer(applicationId, {
        position_title: offerTitle.trim(),
        salary: offerSalary.trim(),
        start_date: offerStartDate.trim(),
        expiry_date: new Date(`${offerExpiry}T23:59:59`).toISOString(),
        notes: offerNotes.trim() || undefined,
        attachment_url: offerFile?.url,
        attachment_filename: offerFile?.filename,
      });
      setOffer(res.data);
      toast.success(`Job offer sent to ${candidateName}!`);
      onUpdated?.();
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || 'Could not send job offer.');
    } finally {
      setSendingOffer(false);
    }
  };

  return (
    <div className="space-y-4 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-black uppercase tracking-wider text-slate-800">
          Full Recruitment Pipeline Actions
        </h4>
        <span className="text-xs font-semibold text-slate-500">
          Assessment · Final Interview · Decision · Offer
        </span>
      </div>

      {/* 1. ASSESSMENT SECTION */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FileCheck2 className="w-4 h-4 text-[#D60041]" />
            <h5 className="text-sm font-bold text-slate-900">1. Job-Specific Assessment</h5>
          </div>
          {!reviewData && (
            <button
              type="button"
              disabled={sendingAssess}
              onClick={handleSendAssessment}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#D60041] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#b80037] disabled:opacity-50"
            >
              {sendingAssess ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Send className="w-3.5 h-3.5" />
              )}
              Send Assessment
            </button>
          )}
        </div>

        {loadingReview ? (
          <p className="text-xs text-slate-500">Checking assessment status...</p>
        ) : !reviewData ? (
          <p className="text-xs text-slate-500">
            Status: <strong>{assessmentStatus || 'Not sent yet'}</strong>. Send after the applicant
            passes the initial interview (or skip if not required for this job).
          </p>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-3 text-xs bg-slate-50 rounded-lg p-2.5 border border-slate-200">
              <span>
                Status: <strong>{reviewData.status}</strong>
              </span>
              {reviewData.mcq_max_score !== undefined && (
                <span>
                  MCQ Auto-Score:{' '}
                  <strong>
                    {reviewData.mcq_score ?? 0} / {reviewData.mcq_max_score}
                  </strong>
                </span>
              )}
              {reviewData.percentage_score !== null && reviewData.percentage_score !== undefined && (
                <span className="text-emerald-700 font-bold">
                  Confirmed Total: {reviewData.percentage_score}%
                </span>
              )}
            </div>

            {['SUBMITTED', 'REVIEWED'].includes(reviewData.status) && (
              <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
                {(reviewData.questions || []).map((q: any, idx: number) => {
                  const candAns = reviewData.answers?.[q.id] || {};
                  const suggested = reviewData.open_suggested_scores?.[q.id];
                  const hrItem = openScores[q.id];
                  return (
                    <div
                      key={q.id}
                      className="rounded-lg border border-slate-200 p-3 text-xs space-y-1.5"
                    >
                      <p className="font-bold text-slate-800">
                        Q{idx + 1}. {q.prompt} ({q.points} pts)
                      </p>
                      {q.question_type === 'mcq' ? (
                        <p className="text-slate-600">
                          Applicant chose:{' '}
                          <strong>
                            {candAns.selected_option !== undefined && candAns.selected_option !== null
                              ? q.options?.[candAns.selected_option] ?? `#${candAns.selected_option}`
                              : 'No answer'}
                          </strong>{' '}
                          (Key: {q.options?.[q.correct_option_index] ?? '—'})
                        </p>
                      ) : (
                        <div className="space-y-2">
                          <p className="bg-slate-50 rounded p-2 text-slate-700">
                            {candAns.text_answer || '(No text answer submitted)'}
                          </p>
                          {suggested && (
                            <p className="text-[11px] text-blue-700 bg-blue-50 border border-blue-200 rounded px-2 py-1">
                              Suggested score: <strong>{suggested.suggested_score}</strong> /{' '}
                              {q.points} — {suggested.rationale} (HR confirms below)
                            </p>
                          )}
                          {hrItem && (
                            <div className="flex flex-wrap items-center gap-2">
                              <label className="font-semibold text-slate-700">HR Score:</label>
                              <input
                                type="number"
                                min={0}
                                max={q.points}
                                step={0.5}
                                value={hrItem.score}
                                onChange={(e) =>
                                  setOpenScores((prev) => ({
                                    ...prev,
                                    [q.id]: { ...prev[q.id], score: Number(e.target.value) || 0 },
                                  }))
                                }
                                className="w-20 rounded border border-slate-300 px-2 py-1 text-xs"
                              />
                              <span className="text-slate-500">/ {q.points}</span>
                              <input
                                type="text"
                                value={hrItem.hr_comment}
                                onChange={(e) =>
                                  setOpenScores((prev) => ({
                                    ...prev,
                                    [q.id]: { ...prev[q.id], hr_comment: e.target.value },
                                  }))
                                }
                                placeholder="Optional HR comment..."
                                className="flex-1 min-w-[160px] rounded border border-slate-300 px-2 py-1 text-xs"
                              />
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}

                <div className="flex flex-col sm:flex-row gap-2 pt-2">
                  <input
                    type="text"
                    value={reviewNotes}
                    onChange={(e) => setReviewNotes(e.target.value)}
                    placeholder="Overall assessment review notes..."
                    className="flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    disabled={savingReview}
                    onClick={handleConfirmAssessmentReview}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    {savingReview ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    )}
                    Confirm Scores
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* 2. FINAL INTERVIEW */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Calendar className="w-4 h-4 text-[#D60041]" />
          <div>
            <h5 className="text-sm font-bold text-slate-900">2. Final Interview</h5>
            <p className="text-xs text-slate-500">
              Schedule onsite or online (meeting link required for online) with calendar invitation.
            </p>
          </div>
        </div>
        {onScheduleFinalInterview && (
          <button
            type="button"
            onClick={onScheduleFinalInterview}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:border-[#D60041] hover:text-[#D60041]"
          >
            <Calendar className="w-3.5 h-3.5" />
            Schedule Final Interview
          </button>
        )}
      </div>

      {/* 3. HR HIRING DECISION */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
        <div className="flex items-center gap-2">
          <Award className="w-4 h-4 text-[#D60041]" />
          <h5 className="text-sm font-bold text-slate-900">3. Final Hiring Decision</h5>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <input
            type="text"
            value={decisionNote}
            onChange={(e) => setDecisionNote(e.target.value)}
            placeholder="Internal HR note (optional)"
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <input
            type="text"
            value={decisionMessage}
            onChange={(e) => setDecisionMessage(e.target.value)}
            placeholder="Message to applicant (optional)"
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={savingDecision !== null}
            onClick={() => handleRecordDecision('SELECTED')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            {savingDecision === 'SELECTED' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5" />
            )}
            Mark as Selected
          </button>
          <button
            type="button"
            disabled={savingDecision !== null}
            onClick={() => handleRecordDecision('NOT_SELECTED')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-4 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
          >
            {savingDecision === 'NOT_SELECTED' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <XCircle className="w-3.5 h-3.5" />
            )}
            Mark as Not Selected
          </button>
        </div>
      </div>

      {/* 4. JOB OFFER (UNLOCKED WHEN SELECTED) */}
      {isSelected && (
        <div className="rounded-xl border-2 border-emerald-200 bg-white p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Gift className="w-4 h-4 text-emerald-600" />
              <h5 className="text-sm font-bold text-slate-900">4. Formal Job Offer</h5>
            </div>
            {offer && (
              <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                Status: {offer.status.replace('_', ' ')}
              </span>
            )}
          </div>

          {offer && ['ACCEPTED', 'DECLINED'].includes(offer.status) ? (
            <div className="text-xs text-slate-700 space-y-1 bg-slate-50 rounded-lg p-3 border border-slate-200">
              <p>
                <strong>{offer.position_title}</strong> · {offer.salary} · Start: {offer.start_date}
              </p>
              <p>
                Applicant response: <strong>{offer.status}</strong>
                {offer.applicant_note ? ` — "${offer.applicant_note}"` : ''}
              </p>
              <p className="text-slate-500">
                Contract signing and onboarding happen outside the system.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                    Position Title *
                  </label>
                  <input
                    type="text"
                    value={offerTitle}
                    onChange={(e) => setOfferTitle(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                    Salary / Package *
                  </label>
                  <input
                    type="text"
                    value={offerSalary}
                    onChange={(e) => setOfferSalary(e.target.value)}
                    placeholder="e.g., ₱35,000 / month + benefits"
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                    Target Start Date *
                  </label>
                  <input
                    type="date"
                    value={offerStartDate}
                    onChange={(e) => setOfferStartDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                    Offer Expiry Date *
                  </label>
                  <input
                    type="date"
                    value={offerExpiry}
                    onChange={(e) => setOfferExpiry(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                  />
                </div>
              </div>

              <textarea
                rows={2}
                value={offerNotes}
                onChange={(e) => setOfferNotes(e.target.value)}
                placeholder="Offer notes, benefits summary, or instructions..."
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
              />

              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer">
                  {uploadingOfferFile ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Upload className="w-3.5 h-3.5" />
                  )}
                  {offerFile ? `Attached: ${offerFile.filename}` : 'Attach Offer File (Optional)'}
                  <input
                    type="file"
                    accept=".pdf,.doc,.docx"
                    onChange={handleUploadOfferAttachment}
                    className="hidden"
                  />
                </label>

                <button
                  type="button"
                  disabled={sendingOffer}
                  onClick={handleSendOffer}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#D60041] px-4 py-2 text-xs font-semibold text-white hover:bg-[#b80037] disabled:opacity-50"
                >
                  {sendingOffer ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Send className="w-3.5 h-3.5" />
                  )}
                  {offer ? 'Update & Resend Offer' : 'Send Job Offer'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default HRRecruitmentStagePanel;
