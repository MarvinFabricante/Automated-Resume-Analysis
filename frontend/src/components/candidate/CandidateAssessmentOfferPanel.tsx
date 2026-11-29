'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from '@/utils/navigation';
import toast from 'react-hot-toast';
import {
  FileCheck2,
  Gift,
  CheckCircle2,
  XCircle,
  Clock,
  Download,
  Loader2,
  ArrowRight,
  MessageSquare,
} from 'lucide-react';
import recruitmentFlowService, { JobOfferItem } from '../../services/recruitmentFlowService';
import { getAssetUrl } from '../../services/api';

interface CandidateAssessmentOfferPanelProps {
  applicationId: number;
  status: string;
  assessmentStatus?: string | null;
  hrDecision?: string | null;
  hrDecisionMessage?: string | null;
  isWithdrawn?: boolean;
  onUpdated?: () => void;
}

const CandidateAssessmentOfferPanel: React.FC<CandidateAssessmentOfferPanelProps> = ({
  applicationId,
  status,
  assessmentStatus,
  hrDecision,
  hrDecisionMessage,
  isWithdrawn = false,
  onUpdated,
}) => {
  const navigate = useNavigate();
  const [offer, setOffer] = useState<JobOfferItem | null>(null);
  const [loadingOffer, setLoadingOffer] = useState(false);
  const [applicantNote, setApplicantNote] = useState('');
  const [responding, setResponding] = useState<'ACCEPT' | 'DECLINE' | null>(null);

  const normStatus = (status || '').trim().toUpperCase();
  const normAssess = (assessmentStatus || '').trim().toUpperCase();

  const shouldShowAssessmentCard =
    !isWithdrawn &&
    (['SENT', 'IN_PROGRESS', 'SUBMITTED', 'REVIEWED'].includes(normAssess) ||
      normStatus.includes('ASSESSMENT'));

  const shouldCheckOffer =
    !isWithdrawn &&
    ((hrDecision || '').toUpperCase() === 'SELECTED' ||
      normStatus.includes('SELECTED') ||
      normStatus.includes('OFFER'));

  const loadOffer = useCallback(async () => {
    if (!shouldCheckOffer || !applicationId) return;
    setLoadingOffer(true);
    try {
      const res = await recruitmentFlowService.getJobOffer(applicationId);
      setOffer(res.data?.has_offer ? res.data.offer : null);
    } catch {
      // ignore if no offer yet
    } finally {
      setLoadingOffer(false);
    }
  }, [applicationId, shouldCheckOffer]);

  useEffect(() => {
    loadOffer();
  }, [loadOffer]);

  const handleOfferResponse = async (action: 'ACCEPT' | 'DECLINE') => {
    if (
      action === 'DECLINE' &&
      !window.confirm('Are you sure you want to decline this job offer?')
    ) {
      return;
    }
    setResponding(action);
    try {
      const res = await recruitmentFlowService.respondToJobOffer(
        applicationId,
        action,
        applicantNote.trim() || undefined
      );
      setOffer(res.data);
      toast.success(
        action === 'ACCEPT'
          ? 'Congratulations! You have accepted the job offer.'
          : 'You have declined the job offer.'
      );
      onUpdated?.();
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || 'Could not record your offer response.');
    } finally {
      setResponding(null);
    }
  };

  if (!shouldShowAssessmentCard && !offer && !hrDecisionMessage && !loadingOffer) {
    return null;
  }

  return (
    <div className="space-y-4">
      {/* Job-Specific Assessment Action Card */}
      {shouldShowAssessmentCard && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50/40 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="h-10 w-10 rounded-xl bg-[#D60041] text-white flex items-center justify-center shrink-0">
              <FileCheck2 className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-bold text-slate-900">
                Job-Specific Assessment
              </h3>
              <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                {normAssess === 'SUBMITTED' || normAssess === 'REVIEWED' || normStatus === 'ASSESSMENT COMPLETED' || normStatus === 'ASSESSMENT REVIEWED'
                  ? 'Your assessment answers have been submitted. HR is reviewing your responses.'
                  : normAssess === 'IN_PROGRESS'
                  ? 'Your assessment is in progress. Resume now before the timer runs out.'
                  : 'HR has assigned a job-specific assessment for this role. You have one attempt with autosave.'}
              </p>
            </div>
          </div>

          {normAssess === 'SUBMITTED' ||
          normAssess === 'REVIEWED' ||
          normStatus === 'ASSESSMENT COMPLETED' ||
          normStatus === 'ASSESSMENT REVIEWED' ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3.5 py-1.5 text-xs font-bold text-emerald-800 shrink-0">
              <CheckCircle2 className="w-4 h-4" />
              {normAssess === 'REVIEWED' || normStatus === 'ASSESSMENT REVIEWED'
                ? 'Reviewed by HR'
                : 'Submitted'}
            </span>
          ) : (
            <button
              type="button"
              onClick={() => navigate(`/candidate/assessment/${applicationId}`)}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#D60041] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#b80037] shrink-0 transition-colors"
            >
              {normAssess === 'IN_PROGRESS' ? 'Resume Assessment' : 'Take Assessment'}
              <ArrowRight className="w-4 h-4" />
            </button>
          )}
        </div>
      )}

      {/* HR Decision Message */}
      {hrDecisionMessage && !isWithdrawn && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500">
            <MessageSquare className="w-4 h-4 text-[#D60041]" />
            Message from Mariwasa HR
          </div>
          <p className="text-sm text-slate-700 leading-relaxed">{hrDecisionMessage}</p>
        </div>
      )}

      {/* Job Offer Card */}
      {loadingOffer && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 flex items-center gap-2.5 text-xs text-slate-500">
          <Loader2 className="w-4 h-4 animate-spin text-[#D60041]" />
          Checking job offer details...
        </div>
      )}

      {offer && (
        <div className="rounded-2xl border-2 border-emerald-200 bg-white p-5 sm:p-6 shadow-xs space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="h-11 w-11 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                <Gift className="w-5 h-5" />
              </div>
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-emerald-700">
                  Formal Job Offer
                </p>
                <h3 className="text-lg font-bold text-slate-900">{offer.position_title}</h3>
              </div>
            </div>

            <span
              className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-bold uppercase tracking-wider ${
                offer.status === 'ACCEPTED'
                  ? 'bg-emerald-100 text-emerald-800'
                  : offer.status === 'DECLINED'
                  ? 'bg-rose-100 text-rose-800'
                  : offer.status === 'EXPIRED'
                  ? 'bg-slate-200 text-slate-700'
                  : 'bg-amber-100 text-amber-800'
              }`}
            >
              {offer.status === 'ACCEPTED' && <CheckCircle2 className="w-3.5 h-3.5" />}
              {offer.status === 'DECLINED' && <XCircle className="w-3.5 h-3.5" />}
              {offer.status === 'OFFER_SENT' && <Clock className="w-3.5 h-3.5" />}
              {offer.status.replace('_', ' ')}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Compensation
              </p>
              <p className="text-sm font-bold text-slate-900 mt-0.5">{offer.salary}</p>
            </div>
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Target Start Date
              </p>
              <p className="text-sm font-bold text-slate-900 mt-0.5">{offer.start_date}</p>
            </div>
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Offer Valid Until
              </p>
              <p className="text-sm font-bold text-slate-900 mt-0.5">
                {offer.expiry_date
                  ? new Date(offer.expiry_date).toLocaleDateString('en-US', {
                      month: 'short',
                      day: 'numeric',
                      year: 'numeric',
                    })
                  : '—'}
              </p>
            </div>
          </div>

          {offer.notes && (
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 text-sm text-slate-700">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-1">
                Offer Details &amp; Notes
              </p>
              <p className="whitespace-pre-line">{offer.notes}</p>
            </div>
          )}

          {offer.attachment_url && (
            <a
              href={getAssetUrl(offer.attachment_url)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-800 hover:border-[#D60041] hover:text-[#D60041]"
            >
              <Download className="w-4 h-4" />
              Download {offer.attachment_filename || 'Offer Letter'}
            </a>
          )}

          {offer.status === 'OFFER_SENT' ? (
            <div className="space-y-3 pt-2 border-t border-slate-100">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Optional note to HR
                </label>
                <input
                  type="text"
                  value={applicantNote}
                  onChange={(e) => setApplicantNote(e.target.value)}
                  placeholder="e.g., Thank you! Excited to start on the proposed date."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#D60041] focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  disabled={responding !== null}
                  onClick={() => handleOfferResponse('ACCEPT')}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                >
                  {responding === 'ACCEPT' ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4" />
                  )}
                  Accept Offer
                </button>
                <button
                  type="button"
                  disabled={responding !== null}
                  onClick={() => handleOfferResponse('DECLINE')}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-white px-5 py-2.5 text-sm font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-60"
                >
                  {responding === 'DECLINE' ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <XCircle className="w-4 h-4" />
                  )}
                  Decline Offer
                </button>
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-600 bg-slate-50 rounded-xl p-3 border border-slate-200">
              {offer.status === 'ACCEPTED'
                ? offer.onboarding_note ||
                  'Contract signing and onboarding will be coordinated directly with HR outside the system.'
                : offer.status === 'DECLINED'
                ? 'You declined this job offer. Thank you for applying with Mariwasa.'
                : 'This offer has expired. Please contact HR if you have questions.'}
            </p>
          )}
        </div>
      )}
    </div>
  );
};

export default CandidateAssessmentOfferPanel;
