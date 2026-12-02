import React, { useState, useMemo } from 'react';
import {
  X,
  Layers,
  Calendar,
  CheckCircle2,
  Clock,
  Sparkles,
  Phone,
  Mail,
  User,
  ArrowRight,
  Filter,
  Search,
  AlertCircle,
  MoreVertical,
  Trash2,
  Check,
  XCircle,
  FileText,
  GraduationCap,
  MessageSquare,
  ArrowLeft
} from 'lucide-react';
import {
  useGetShortlistRosterByIdQuery,
  useUpdateRosterStageMutation,
  useRemoveCandidateFromRosterMutation,
  useUpdateRosterNonShortlistedPolicyMutation,
  useFinalizeShortlistRosterMutation,
  useLazyGetRosterFinalizePreviewQuery,
  usePostPassActionMutation,
} from '../../../redux/api/apiSlice';
import api from '../../../services/api';
import {
  resolveCriterionStatus,
  getCriterionStatusBadgeStyle,
} from '../../../utils/criterionStatus';
import MessageApplicantModal from '../../modals/hr/MessageApplicantModal';

interface RosterPipelineModalProps {
  rosterId: number | string;
  isOpen: boolean;
  fullPage?: boolean;
  onClose: () => void;
  onScheduleInterview: (candidate: any) => void;
  onOpenDetails: (candidate: any) => void;
}

const STAGES = [
  { id: 'Shortlisted', label: 'Shortlisted', color: 'border-purple-200 bg-purple-50/50' },
  { id: 'Interview Scheduled', label: 'Interview Scheduled', color: 'border-blue-200 bg-blue-50/50' },
  { id: 'Interviewed', label: 'Interviewed', color: 'border-amber-200 bg-amber-50/50' },
  { id: 'Passed initial interview', label: 'Passed Initial', color: 'border-teal-200 bg-teal-50/50' },
  { id: 'Assessment', label: 'Assessment', color: 'border-indigo-200 bg-indigo-50/50' },
  { id: 'Final Interview', label: 'Final Interview', color: 'border-violet-200 bg-violet-50/50' },
  { id: 'Decision', label: 'Decision', color: 'border-slate-300 bg-slate-50/80' },
  { id: 'Job Offer', label: 'Job Offer', color: 'border-emerald-200 bg-emerald-50/50' },
];

const OFFER_STAGES = new Set(['offer sent', 'offer accepted', 'offer signed', 'offer declined', 'offer expired']);

const RosterPipelineModal: React.FC<RosterPipelineModalProps> = ({
  rosterId,
  isOpen,
  fullPage = false,
  onClose,
  onScheduleInterview,
  onOpenDetails,
}) => {
  const { data: roster, isLoading, refetch } = useGetShortlistRosterByIdQuery(rosterId, {
    skip: !isOpen || !rosterId,
  });

  const [updateStage] = useUpdateRosterStageMutation();
  const [removeCandidate] = useRemoveCandidateFromRosterMutation();
  const [updatePolicy] = useUpdateRosterNonShortlistedPolicyMutation();
  const [finalizeRoster, { isLoading: isFinalizing }] = useFinalizeShortlistRosterMutation();
  const [fetchFinalizePreview] = useLazyGetRosterFinalizePreviewQuery();
  const [postPassAction, { isLoading: isApplyingPostPass }] = usePostPassActionMutation();

  const [search, setSearch] = useState<string>('');
  const [stageFilter, setStageFilter] = useState<string>('All');
  const [reminderPrompt, setReminderPrompt] = useState<any | null>(null);
  const [postPassPrompt, setPostPassPrompt] = useState<{
    passedAppId: number | string;
    candidateName: string;
    otherActiveApps: Array<{ id: number; job_title: string; status: string }>;
  } | null>(null);
  const [finalizePreview, setFinalizePreview] = useState<any | null>(null);
  const [finalizeConfirmChecked, setFinalizeConfirmChecked] = useState<boolean>(false);
  const [messageTarget, setMessageTarget] = useState<{
    applicationId: number | string;
    candidateName: string;
    jobTitle: string;
  } | null>(null);
  const [confirmAction, setConfirmAction] = useState<{
    type: 'not_selected' | 'remove';
    applicationId: number | string;
    candidateName: string;
  } | null>(null);
  const [isConfirmingAction, setIsConfirmingAction] = useState<boolean>(false);

  if (!isOpen) return null;

  const items = roster?.items || [];

  const filteredItems = items.filter((item: any) => {
    const matchSearch =
      !search.trim() ||
      (item.candidate_name || '').toLowerCase().includes(search.toLowerCase()) ||
      (item.candidate_email || '').toLowerCase().includes(search.toLowerCase());
    const matchStage = stageFilter === 'All' || item.stage === stageFilter;
    return matchSearch && matchStage;
  });

  const handleSetStage = async (applicationId: number | string, stage: string) => {
    try {
      await updateStage({
        rosterId,
        applicationId,
        stage,
      }).unwrap();
      refetch();

      // If marked Passed initial interview, check whether applicant has other active applications
      if (stage === 'Passed initial interview') {
        const matchedItem = items.find((i: any) => String(i.application_id) === String(applicationId));
        const lookupKey = matchedItem?.user_id || matchedItem?.candidate_email || matchedItem?.application?.candidate_email;
        if (lookupKey) {
          try {
            const profRes = await api.get(`/hr/applicant-profile/${encodeURIComponent(String(lookupKey))}`);
            const activeApps = (profRes.data?.active_applications || []).filter(
              (a: any) => String(a.id) !== String(applicationId)
            );
            if (activeApps.length > 0) {
              setPostPassPrompt({
                passedAppId: applicationId,
                candidateName: matchedItem?.candidate_name || 'Applicant',
                otherActiveApps: activeApps,
              });
            }
          } catch {
            // non-fatal
          }
        }
      }
    } catch (err) {
      console.error('Failed to update stage:', err);
    }
  };

  const handleRemove = (applicationId: number | string, candidateName: string) => {
    setConfirmAction({
      type: 'remove',
      applicationId,
      candidateName,
    });
  };

  const handleConfirmActionExecute = async () => {
    if (!confirmAction) return;
    setIsConfirmingAction(true);
    try {
      if (confirmAction.type === 'not_selected') {
        await handleSetStage(confirmAction.applicationId, 'Not selected');
      } else if (confirmAction.type === 'remove') {
        await removeCandidate({
          rosterId,
          applicationId: confirmAction.applicationId,
        }).unwrap();
        refetch();
      }
      setConfirmAction(null);
    } catch (err) {
      console.error('Failed to complete roster action:', err);
    } finally {
      setIsConfirmingAction(false);
    }
  };

  const wrapperClass = fullPage
    ? 'w-full flex-1 flex flex-col'
    : 'fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 overflow-y-auto animate-in fade-in duration-200';

  const cardClass = fullPage
    ? 'bg-white rounded-xl shadow-xs flex-1 w-full flex flex-col overflow-hidden border border-slate-200 min-h-[calc(100vh-140px)]'
    : 'bg-white rounded-xl shadow-lg max-w-[95vw] xl:max-w-[1440px] w-full max-h-[92vh] flex flex-col overflow-hidden border border-slate-200 animate-in zoom-in-95 duration-200';

  return (
    <div className={wrapperClass}>
      <div className={cardClass}>
        {/* Header */}
        <div className="px-6 py-5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-4 bg-gradient-to-r from-slate-50 to-white shrink-0">
          <div>
            {fullPage && (
              <button
                type="button"
                onClick={onClose}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-900 mb-2 cursor-pointer"
              >
                <ArrowLeft size={14} />
                <span>Back to Shortlist Rosters</span>
              </button>
            )}
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="text-xs font-semibold uppercase tracking-wider text-purple-700 bg-purple-50 px-2.5 py-0.5 rounded-full border border-purple-200">
                {roster?.job_title || 'Shortlist'}
              </span>
              <h2 className="text-xl sm:text-2xl font-semibold text-slate-900 tracking-tight">
                {roster?.name || 'Roster Pipeline'}
              </h2>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Created {roster?.created_at ? new Date(roster.created_at).toLocaleDateString() : ''} • {items.length} {items.length === 1 ? 'candidate' : 'candidates'} in this pipeline
            </p>
          </div>

          <div className="flex items-center gap-3">
            <div className="relative w-48 sm:w-64">
              <Search size={14} className="absolute left-3 top-2.5 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search candidate..."
                className="w-full pl-8 pr-3 py-1.5 bg-white border border-slate-200 rounded-xl text-xs outline-none focus:border-purple-600"
              />
            </div>

            {!fullPage && (
              <button
                onClick={onClose}
                className="p-2 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-100 transition-colors"
              >
                <X size={18} />
              </button>
            )}
          </div>
        </div>

        {/* Auto-Removed Withdrawn Applicants Notice */}
        {(roster?.cleanup_notice || (Array.isArray(roster?.auto_removed_withdrawn) && roster.auto_removed_withdrawn.length > 0)) && (
          <div className="px-6 py-3 bg-amber-50 border-b border-amber-200 flex items-start gap-2.5 text-xs text-amber-900">
            <AlertCircle size={16} className="text-amber-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">Withdrawn applicant(s) removed automatically</p>
              <p className="mt-0.5">
                {roster.cleanup_notice ||
                  roster.auto_removed_withdrawn.map((n: any) => n.message).join(' ')}
              </p>
            </div>
          </div>
        )}

        {/* Non-Shortlisted Policy Bar (editable before finalizing) */}
        {roster && (
          <div className="px-6 py-2.5 bg-slate-50 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-semibold text-slate-600 uppercase tracking-wider text-xs">
                Non-Shortlisted Policy:
              </span>
              {roster.is_finalized ? (
                <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold">
                  Finalized ({roster.non_shortlisted_action || 'keep_under_review'})
                </span>
              ) : (
                <select
                  value={roster.non_shortlisted_action || 'keep_under_review'}
                  onChange={async (e) => {
                    await updatePolicy({ rosterId, non_shortlisted_action: e.target.value }).unwrap();
                    refetch();
                  }}
                  className="px-2.5 py-1 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-800"
                >
                  <option value="keep_under_review">Keep under review until job closes (Default)</option>
                  <option value="notify_on_finalize">Notify as Not Selected on finalize</option>
                  <option value="decide_later">Decide later</option>
                </select>
              )}
            </div>
            {!roster.is_finalized && (
              <button
                type="button"
                onClick={async () => {
                  const prev = await fetchFinalizePreview(rosterId).unwrap();
                  setFinalizePreview(prev);
                  setFinalizeConfirmChecked(false);
                }}
                className="px-3 py-1.5 rounded-lg bg-purple-700 hover:bg-purple-800 text-white text-xs font-semibold cursor-pointer"
              >
                Preview &amp; Finalize Shortlist
              </button>
            )}
          </div>
        )}

        {/* Finalize Preview Confirmation Banner */}
        {finalizePreview && !roster?.is_finalized && (
          <div className="px-6 py-3 bg-purple-50 border-b border-purple-200 space-y-2 text-xs">
            <p className="font-semibold text-purple-900">
              Finalize Shortlist — {finalizePreview.affected_count} non-shortlisted applicant(s) would be affected if set to Notify on Finalize.
            </p>
            {roster?.non_shortlisted_action === 'notify_on_finalize' && finalizePreview.message_preview && (
              <div className="bg-white rounded-xl p-2.5 border border-purple-200">
                <p className="font-semibold text-slate-900">Preview Subject: {finalizePreview.message_preview.subject}</p>
                <p className="text-slate-600 mt-1">{finalizePreview.message_preview.message}</p>
              </div>
            )}
            {roster?.non_shortlisted_action === 'notify_on_finalize' && (
              <label className="flex items-center gap-2 font-semibold text-purple-900 cursor-pointer">
                <input
                  type="checkbox"
                  checked={finalizeConfirmChecked}
                  onChange={(e) => setFinalizeConfirmChecked(e.target.checked)}
                />
                <span>I confirm notifying {finalizePreview.affected_count} non-shortlisted applicant(s) as Not Selected.</span>
              </label>
            )}
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={isFinalizing || (roster?.non_shortlisted_action === 'notify_on_finalize' && !finalizeConfirmChecked)}
                onClick={async () => {
                  await finalizeRoster({
                    rosterId,
                    non_shortlisted_action: roster?.non_shortlisted_action,
                    confirm: roster?.non_shortlisted_action === 'notify_on_finalize' ? finalizeConfirmChecked : true,
                  }).unwrap();
                  setFinalizePreview(null);
                  refetch();
                }}
                className="px-3 py-1.5 rounded-lg bg-purple-700 text-white font-semibold disabled:opacity-50 cursor-pointer"
              >
                Confirm Finalize
              </button>
              <button
                type="button"
                onClick={() => setFinalizePreview(null)}
                className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-600 font-semibold cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* Post-Pass Multi-Application Prompt (On Hold vs Continue) */}
        {postPassPrompt && (
          <div className="px-6 py-3.5 bg-emerald-50 border-b border-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <div>
              <p className="font-semibold text-emerald-900">
                {postPassPrompt.candidateName} passed initial interview and has {postPassPrompt.otherActiveApps.length} other active application(s):
              </p>
              <p className="text-emerald-800 mt-0.5">
                {postPassPrompt.otherActiveApps.map((a) => `${a.job_title} (${a.status})`).join(', ')}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={isApplyingPostPass}
                onClick={async () => {
                  await postPassAction({
                    applicationId: postPassPrompt.passedAppId,
                    action: 'on_hold',
                    target_application_ids: postPassPrompt.otherActiveApps.map((a) => a.id),
                  }).unwrap();
                  setPostPassPrompt(null);
                  refetch();
                }}
                className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-semibold cursor-pointer"
              >
                Place Remaining On Hold
              </button>
              <button
                type="button"
                disabled={isApplyingPostPass}
                onClick={async () => {
                  await postPassAction({
                    applicationId: postPassPrompt.passedAppId,
                    action: 'continue',
                    target_application_ids: postPassPrompt.otherActiveApps.map((a) => a.id),
                  }).unwrap();
                  setPostPassPrompt(null);
                }}
                className="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-semibold cursor-pointer"
              >
                Continue Remaining
              </button>
              <button
                type="button"
                onClick={() => setPostPassPrompt(null)}
                className="px-2 py-1 text-emerald-800 hover:underline cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {/* Reminder Prompt Banner (if a scheduled interview time passed) */}
        {reminderPrompt && (
          <div className="bg-amber-50 border-b border-amber-200 px-6 py-3 flex items-center justify-between gap-4 animate-in slide-in-from-top duration-150">
            <div className="flex items-center gap-2 text-xs text-amber-900">
              <Clock size={16} className="text-amber-600 shrink-0" />
              <span>
                Interview scheduled time for <strong>{reminderPrompt.candidate_name}</strong> has passed. Did the candidate attend the initial interview?
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => {
                  handleSetStage(reminderPrompt.application_id, 'Interviewed');
                  setReminderPrompt(null);
                }}
                className="px-3 py-1 bg-amber-600 text-white rounded-lg text-xs font-semibold hover:bg-amber-700 transition-colors cursor-pointer"
              >
                Mark as Interviewed
              </button>
              <button
                onClick={() => setReminderPrompt(null)}
                className="px-2 py-1 text-xs text-amber-700 hover:text-amber-900"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {/* ─── PIPELINE STAGES BOARD (Shortlisted -> Job Offer) ─── */}
        <div className="flex-1 overflow-x-auto p-5 bg-slate-50/50">
          <div className="flex gap-3.5 min-w-max h-full items-start pb-2">
            {STAGES.map((st) => {
              const stageItems = filteredItems.filter((i: any) => {
                const stNorm = String(i.stage || '').trim().toLowerCase();
                if (st.id === 'Decision') {
                  return stNorm === 'selected' || stNorm === 'not selected';
                }
                if (st.id === 'Job Offer') {
                  return OFFER_STAGES.has(stNorm);
                }
                return stNorm === st.id.toLowerCase();
              });

              return (
                <div
                  key={st.id}
                  className={`w-[285px] shrink-0 rounded-xl border ${st.color} p-3.5 flex flex-col ${
                    fullPage ? 'min-h-[520px] max-h-[calc(100vh-300px)]' : 'max-h-[68vh]'
                  } shadow-2xs`}
                >
                  {/* Column Stage Header */}
                  <div className="flex items-center justify-between pb-3 mb-3 border-b border-slate-200/80">
                    <h3 className="text-xs font-semibold text-slate-800 uppercase tracking-wider">
                      {st.label}
                    </h3>
                    <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-white text-slate-700 border border-slate-200">
                      {stageItems.length}
                    </span>
                  </div>

                  {/* Stage Items */}
                  <div className="space-y-3 overflow-y-auto flex-1 pr-1">
                    {stageItems.length === 0 ? (
                      <p className="text-xs text-slate-400 italic text-center py-8">
                        No candidates at this stage.
                      </p>
                    ) : (
                      stageItems.map((item: any) => {
                        const rawName = (item.candidate_name || item.application?.candidate_name || item.name || item.fullname || '').trim();
                        const rawEmail = (item.candidate_email || item.application?.candidate_email || item.email || '').trim();
                        const candName = rawName || rawEmail || `Candidate #${item.application_id || item.id || 'N/A'}`;
                        const candEmail = rawEmail;
                        const candScore = item.match_score ?? item.application?.match_score;
                        const eduScore = item.education_score ?? item.application?.education_score;
                        const eduReason = item.education_reason || item.application?.education_reason;
                        const eduExplicitStatus = item.education_status || item.application?.education_status;
                        const eduDegree =
                          item.candidate_degree ||
                          item.application?.candidate_degree ||
                          item.highest_educational_attainment ||
                          item.application?.highest_educational_attainment ||
                          item.degree ||
                          item.application?.degree;
                        const hasEduSignal = Boolean(eduExplicitStatus || eduReason || eduScore !== null && eduScore !== undefined);
                        const eduStatus = hasEduSignal
                          ? resolveCriterionStatus({
                            explicitStatus: eduExplicitStatus,
                            reason: eduReason,
                            score: eduScore,
                          })
                          : null;
                        const isImported = (item.source && !item.source.toLowerCase().includes('online')) || (item.application?.source && !item.application.source.toLowerCase().includes('online'));

                        return (
                          <div
                            key={item.id}
                            className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-2xs space-y-2 hover:border-purple-300 transition-colors"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <h4 className="text-xs sm:text-sm font-semibold text-slate-900 truncate">
                                    {candName}
                                  </h4>
                                  {isImported && (
                                    <span className="text-xs font-semibold px-1.5 py-0.2 rounded-md bg-amber-50 text-amber-800 border border-amber-200">
                                      Imported
                                    </span>
                                  )}
                                </div>
                                <p className="text-xs text-slate-500 truncate">{candEmail}</p>
                              </div>
                              <span className="text-xs font-semibold px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0">
                                {candScore !== null && candScore !== undefined ? `${Math.round(candScore)}%` : '-'}
                              </span>
                            </div>

                            {(eduDegree || eduStatus) && (
                              <div className="flex items-center justify-between gap-1.5 flex-wrap pt-0.5" title={eduReason || undefined}>
                                {eduDegree && (
                                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 truncate max-w-[140px]">
                                    <GraduationCap size={11} className="text-amber-500 shrink-0" />
                                    <span className="truncate">{eduDegree}</span>
                                  </span>
                                )}
                                {eduStatus && (
                                  <span className={`text-xs font-semibold px-1.5 py-0.5 rounded-full border shrink-0 ${getCriterionStatusBadgeStyle(eduStatus).badgeClass}`}>
                                    {eduStatus === 'Needs manual review' ? 'Edu: Manual Review' : `Edu: ${eduStatus}`}
                                  </span>
                                )}
                              </div>
                            )}

                            {/* Stage / Outcome Badge */}
                            {(() => {
                              const stNorm = String(item.stage || '').trim().toLowerCase();
                              if (stNorm === 'passed initial interview') {
                                return (
                                  <div className="pt-1">
                                    <span className="inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-md bg-teal-100 text-teal-800 border border-teal-200">
                                      <Check size={11} />
                                      <span>Passed Initial Interview</span>
                                    </span>
                                  </div>
                                );
                              }
                              if (stNorm === 'assessment') {
                                const asgStatus = item.assessment_status || 'Assigned';
                                const asgScore = item.assessment_score;
                                return (
                                  <div className="pt-1 flex items-center gap-1.5 flex-wrap">
                                    <span className="inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-md bg-indigo-100 text-indigo-800 border border-indigo-200">
                                      <FileText size={11} />
                                      <span>
                                        Assessment: {asgStatus}
                                        {asgScore !== null && asgScore !== undefined ? ` (${Math.round(asgScore)}%)` : ''}
                                      </span>
                                    </span>
                                  </div>
                                );
                              }
                              if (stNorm === 'final interview') {
                                return (
                                  <div className="pt-1">
                                    <span className="inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-md bg-violet-100 text-violet-800 border border-violet-200">
                                      <Calendar size={11} />
                                      <span>Final Interview</span>
                                    </span>
                                  </div>
                                );
                              }
                              if (stNorm === 'selected') {
                                return (
                                  <div className="pt-1">
                                    <span className="inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 border border-emerald-200">
                                      <CheckCircle2 size={11} />
                                      <span>Selected</span>
                                    </span>
                                  </div>
                                );
                              }
                              if (stNorm === 'not selected') {
                                return (
                                  <div className="pt-1">
                                    <span className="inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-md bg-rose-100 text-rose-800 border border-rose-200">
                                      <XCircle size={11} />
                                      <span>Not Selected</span>
                                    </span>
                                  </div>
                                );
                              }
                              if (OFFER_STAGES.has(stNorm)) {
                                const badgeClass =
                                  stNorm === 'offer signed'
                                    ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                                    : stNorm === 'offer accepted'
                                      ? 'bg-teal-100 text-teal-800 border-teal-200'
                                      : stNorm === 'offer declined'
                                        ? 'bg-rose-100 text-rose-800 border-rose-200'
                                        : stNorm === 'offer expired'
                                          ? 'bg-amber-100 text-amber-800 border-amber-200'
                                          : 'bg-blue-100 text-blue-800 border-blue-200';
                                const offerLabel =
                                  stNorm === 'offer signed'
                                    ? 'Signed by Applicant'
                                    : stNorm === 'offer accepted'
                                      ? 'Accepted Online'
                                      : stNorm === 'offer sent'
                                        ? 'Offer Sent (Online)'
                                        : item.stage;
                                return (
                                  <div className="pt-1">
                                    <span className={`inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-md border ${badgeClass}`}>
                                      <CheckCircle2 size={11} />
                                      <span>{offerLabel}</span>
                                    </span>
                                  </div>
                                );
                              }
                              return null;
                            })()}

                            {/* Quick Stage Controls */}
                            <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-1.5 justify-between">
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => onOpenDetails({ id: item.application_id, name: candName, email: candEmail })}
                                  className="text-xs font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
                                >
                                  Details
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setMessageTarget({
                                      applicationId: item.application_id,
                                      candidateName: candName,
                                      jobTitle: roster?.job_title || 'Shortlist Position',
                                    })
                                  }
                                  className="inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-lg bg-rose-50 text-[#D10043] hover:bg-[#D10043] hover:text-white border border-rose-200 transition-colors cursor-pointer"
                                >
                                  <MessageSquare size={10} />
                                  <span>Message applicant</span>
                                </button>
                              </div>

                              <div className="flex items-center gap-1 flex-wrap">
                                {item.stage === 'Shortlisted' && (
                                  <button
                                    type="button"
                                    onClick={() => onScheduleInterview({
                                      id: item.application_id,
                                      name: candName,
                                      email: candEmail,
                                      job_id: roster?.job_id,
                                      job_title: roster?.job_title
                                    })}
                                    className="text-xs font-semibold px-2 py-1 bg-blue-50 text-blue-700 hover:bg-blue-100 rounded-lg transition-colors cursor-pointer"
                                  >
                                    Schedule
                                  </button>
                                )}

                                {(item.stage === 'Interview Scheduled' || item.stage === 'Shortlisted') && (
                                  <button
                                    type="button"
                                    onClick={() => handleSetStage(item.application_id, 'Interviewed')}
                                    className="text-xs font-semibold px-2 py-1 bg-amber-50 text-amber-800 hover:bg-amber-100 rounded-lg transition-colors cursor-pointer"
                                    title="Mark interview completed"
                                  >
                                    Interviewed
                                  </button>
                                )}

                                {item.stage === 'Interviewed' && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => handleSetStage(item.application_id, 'Passed initial interview')}
                                      className="text-xs font-semibold px-2 py-1 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 rounded-lg transition-colors cursor-pointer"
                                    >
                                      Passed
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setConfirmAction({
                                          type: 'not_selected',
                                          applicationId: item.application_id,
                                          candidateName: candName,
                                        })
                                      }
                                      className="text-xs font-semibold px-2 py-1 bg-rose-50 text-rose-700 hover:bg-rose-100 rounded-lg transition-colors cursor-pointer"
                                    >
                                      Not Selected
                                    </button>
                                  </>
                                )}

                                {item.stage === 'Passed initial interview' && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => handleSetStage(item.application_id, 'Assessment')}
                                      className="text-xs font-semibold px-2 py-1 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 rounded-lg transition-colors cursor-pointer"
                                    >
                                      Assessment
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleSetStage(item.application_id, 'Final Interview')}
                                      className="text-xs font-semibold px-2 py-1 bg-violet-50 text-violet-700 hover:bg-violet-100 rounded-lg transition-colors cursor-pointer"
                                    >
                                      Final Interview
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleSetStage(item.application_id, 'Interviewed')}
                                      className="text-xs font-semibold px-2 py-1 bg-slate-100 text-slate-700 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
                                      title="Revert back to Interviewed stage"
                                    >
                                      Undo
                                    </button>
                                  </>
                                )}

                                {item.stage === 'Assessment' && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => handleSetStage(item.application_id, 'Final Interview')}
                                      className="text-xs font-semibold px-2 py-1 bg-violet-50 text-violet-700 hover:bg-violet-100 rounded-lg transition-colors cursor-pointer"
                                    >
                                      Final Interview
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setConfirmAction({
                                          type: 'not_selected',
                                          applicationId: item.application_id,
                                          candidateName: candName,
                                        })
                                      }
                                      className="text-xs font-semibold px-2 py-1 bg-rose-50 text-rose-700 hover:bg-rose-100 rounded-lg transition-colors cursor-pointer"
                                    >
                                      Not Selected
                                    </button>
                                  </>
                                )}

                                {item.stage === 'Final Interview' && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => handleSetStage(item.application_id, 'Selected')}
                                      className="text-xs font-semibold px-2 py-1 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 rounded-lg transition-colors cursor-pointer"
                                    >
                                      Selected
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setConfirmAction({
                                          type: 'not_selected',
                                          applicationId: item.application_id,
                                          candidateName: candName,
                                        })
                                      }
                                      className="text-xs font-semibold px-2 py-1 bg-rose-50 text-rose-700 hover:bg-rose-100 rounded-lg transition-colors cursor-pointer"
                                    >
                                      Not Selected
                                    </button>
                                  </>
                                )}

                                {item.stage === 'Selected' && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => onOpenDetails({ id: item.application_id, name: candName, email: candEmail })}
                                      className="text-xs font-semibold px-2 py-1 bg-emerald-600 text-white hover:bg-emerald-700 rounded-lg transition-colors cursor-pointer"
                                      title="Open applicant details to send Job Offer"
                                    >
                                      Send Offer
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleSetStage(item.application_id, 'Offer Signed')}
                                      className="text-xs font-semibold px-2 py-1 bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100 rounded-lg transition-colors cursor-pointer"
                                      title="Mark contract/offer signed by applicant"
                                    >
                                      Mark Signed
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleSetStage(item.application_id, 'Final Interview')}
                                      className="text-xs font-semibold px-2 py-1 bg-slate-100 text-slate-700 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
                                      title="Revert back to Final Interview"
                                    >
                                      Undo
                                    </button>
                                  </>
                                )}

                                {(item.stage === 'Not selected' || item.stage === 'Not Selected') && (
                                  <button
                                    type="button"
                                    onClick={() => handleSetStage(item.application_id, 'Interviewed')}
                                    className="text-xs font-semibold px-2 py-1 bg-slate-100 text-slate-700 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
                                    title="Revert outcome back to Interviewed stage"
                                  >
                                    Undo
                                  </button>
                                )}

                                {OFFER_STAGES.has(String(item.stage || '').trim().toLowerCase()) && (
                                  <>
                                    {['offer sent', 'offer accepted'].includes(String(item.stage || '').trim().toLowerCase()) && (
                                      <button
                                        type="button"
                                        onClick={() => handleSetStage(item.application_id, 'Offer Signed')}
                                        className="text-xs font-semibold px-2 py-1 bg-emerald-600 text-white hover:bg-emerald-700 rounded-lg transition-colors cursor-pointer"
                                        title="Mark job offer as Signed by Applicant"
                                      >
                                        Mark Signed
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => onOpenDetails({ id: item.application_id, name: candName, email: candEmail })}
                                      className="text-xs font-semibold px-2 py-1 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 rounded-lg transition-colors cursor-pointer"
                                    >
                                      View Offer
                                    </button>
                                  </>
                                )}

                                <button
                                  type="button"
                                  onClick={() => handleRemove(item.application_id, candName)}
                                  title="Remove from shortlist"
                                  aria-label="Remove from shortlist"
                                  className="p-1 text-slate-300 hover:text-rose-600 rounded transition-colors cursor-pointer"
                                >
                                  <Trash2 size={12} />
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <MessageApplicantModal
        isOpen={Boolean(messageTarget)}
        onClose={() => setMessageTarget(null)}
        applicationId={messageTarget?.applicationId ?? null}
        candidateName={messageTarget?.candidateName}
        jobTitle={messageTarget?.jobTitle}
      />

      {/* Styled In-App Confirmation Modal (Not Selected / Remove from Shortlist) */}
      {confirmAction && (
        <div
          className="fixed inset-0 z-[60] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150"
          role="dialog"
          aria-modal="true"
          aria-labelledby="roster-confirm-modal-title"
          onClick={() => {
            if (!isConfirmingAction) setConfirmAction(null);
          }}
        >
          <div
            className="bg-white rounded-xl shadow-lg border border-slate-200 max-w-md w-full p-6 space-y-4 animate-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3.5">
              <div className="w-10 h-10 rounded-xl bg-rose-50 border border-rose-200 text-rose-600 flex items-center justify-center shrink-0">
                {confirmAction.type === 'not_selected' ? (
                  <XCircle size={20} />
                ) : (
                  <Trash2 size={18} />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <h3
                  id="roster-confirm-modal-title"
                  className="text-base font-semibold text-slate-900"
                >
                  {confirmAction.type === 'not_selected'
                    ? 'Mark Candidate as Not Selected?'
                    : 'Remove Candidate from Shortlist?'}
                </h3>
                <p className="text-xs sm:text-sm text-slate-600 mt-1.5 leading-relaxed">
                  {confirmAction.type === 'not_selected' ? (
                    <>
                      Are you sure you want to mark{' '}
                      <span className="font-semibold text-slate-900">
                        {confirmAction.candidateName}
                      </span>{' '}
                      as <span className="font-semibold text-rose-700">Not Selected</span>? This will update their application status to Not Selected.
                    </>
                  ) : (
                    <>
                      Remove{' '}
                      <span className="font-semibold text-slate-900">
                        {confirmAction.candidateName}
                      </span>{' '}
                      from this shortlist roster? Their status will return to Under Review unless they are in another roster.
                    </>
                  )}
                </p>
              </div>
              <button
                type="button"
                disabled={isConfirmingAction}
                onClick={() => setConfirmAction(null)}
                aria-label="Close confirmation dialog"
                className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer disabled:opacity-50"
              >
                <X size={16} />
              </button>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={isConfirmingAction}
                onClick={() => setConfirmAction(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs sm:text-sm font-medium transition-colors cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isConfirmingAction}
                onClick={handleConfirmActionExecute}
                className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50"
              >
                {isConfirmingAction
                  ? 'Updating...'
                  : confirmAction.type === 'not_selected'
                    ? 'Mark as Not Selected'
                    : 'Remove Candidate'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default RosterPipelineModal;
