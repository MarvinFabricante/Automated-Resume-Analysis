'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from '@/utils/navigation';
import toast from 'react-hot-toast';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Edit3,
  Info,
  Loader2,
  Lock,
  Send,
  Upload,
} from 'lucide-react';
import Header from '../../components/layout/Header';
import Sidebar from '../../components/layout/Sidebar';
import { portalPageClassName } from '@/styles/portal';
import AutofillConfirmModal from '../../components/application/AutofillConfirmModal';
import guestFlowService, {
  AttachedDraftResponse,
  ProfileComparisonField,
} from '../../services/guestFlowService';
import recruitmentFlowService, {
  ApplicantProfileData,
  EMPTY_PROFILE,
  SoftEligibilityCheckResponse,
} from '../../services/recruitmentFlowService';
import { hasAttachedResume } from '../../utils/applicationFormHelpers';
import {
  AutofillSectionKey,
  analyzeExtractedResume,
  applySelectedAutofill,
} from '../../utils/autofillHelpers';
import {
  NEUTRAL_BELOW_MINIMUM_MESSAGE,
  SUBMIT_ANYWAY_CONFIRMATION_TEXT,
  stripApplicantPercentages,
} from '../../utils/softEligibilityHelpers';

type Choice = 'keep_saved' | 'use_new' | 'edit';

const formatFieldValue = (field: ProfileComparisonField, val: any): string => {
  if (val === null || val === undefined || val === '') return 'Empty';
  if (typeof val === 'string') return val.trim() || 'Empty';
  if (Array.isArray(val)) {
    if (val.length === 0) return 'None';
    if (field.key === 'skills') {
      return val.map((s: any) => (typeof s === 'string' ? s : s?.name)).filter(Boolean).join(', ');
    }
    if (field.key === 'education_entries') {
      return val.map((e: any) => `${e.degree_or_course || e.level || 'Degree'} — ${e.institution || ''}`).join('; ');
    }
    if (field.key === 'work_experience_entries') {
      return val.map((w: any) => `${w.job_title || 'Role'} at ${w.company || ''}`).join('; ');
    }
    if (field.key === 'certifications_trainings') {
      return val.map((c: any) => (typeof c === 'string' ? c : c?.name)).filter(Boolean).join(', ');
    }
    if (field.key === 'languages') {
      return val.map((l: any) => l?.language || l).filter(Boolean).join(', ');
    }
    return `${val.length} item(s)`;
  }
  if (typeof val === 'object') {
    const entries = Object.entries(val).filter(([, v]) => v !== null && v !== undefined && v !== '');
    if (entries.length === 0) return 'Empty';
    return entries.map(([k, v]) => `${k.replace(/_/g, ' ')}: ${String(v)}`).join(' · ');
  }
  return String(val);
};

const GuestAttachReview: React.FC = () => {
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState<AttachedDraftResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const [editedScalars, setEditedScalars] = useState<Record<string, string>>({});
  const [saveMergedToProfile, setSaveMergedToProfile] = useState(true);
  const [comparisonConfirmed, setComparisonConfirmed] = useState(false);

  const [sending, setSending] = useState(false);
  const [sendBlockMessage, setSendBlockMessage] = useState<string | null>(null);
  const [recheckEval, setRecheckEval] = useState<SoftEligibilityCheckResponse | null>(null);
  const [confirmBelowOpen, setConfirmBelowOpen] = useState(false);
  const [acknowledging, setAcknowledging] = useState(false);
  const [autofillModalOpen, setAutofillModalOpen] = useState(false);
  const [dismissedDraftAutofill, setDismissedDraftAutofill] = useState(false);
  const [uploadingRequiredResume, setUploadingRequiredResume] = useState(false);

  const draftToProfile = useCallback((d: AttachedDraftResponse): ApplicantProfileData => {
    const snap = d.form_snapshot || ({} as any);
    const docs = Array.isArray(snap.documents) ? [...snap.documents] : [];
    if (d.resume_file_meta && !docs.some((doc: any) => doc?.type === 'resume')) {
      docs.unshift(d.resume_file_meta as any);
    }
    return {
      ...EMPTY_PROFILE,
      account_email: d.account_email || '',
      personal_info: {
        ...EMPTY_PROFILE.personal_info,
        ...(snap.personal_info || {}),
        contact_email: d.account_email || snap.personal_info?.contact_email || '',
      },
      education_entries: Array.isArray(snap.education_entries) ? snap.education_entries : [],
      work_experience_entries: Array.isArray(snap.work_experience_entries) ? snap.work_experience_entries : [],
      skills: Array.isArray(snap.skills) ? snap.skills : [],
      certifications_trainings: Array.isArray(snap.certifications_trainings) ? snap.certifications_trainings : [],
      languages: Array.isArray(snap.languages) ? snap.languages : [],
      availability: { ...EMPTY_PROFILE.availability, ...(snap.availability || {}) },
      documents: docs,
      field_sources: d.field_sources || {},
      uncertain_fields: d.uncertain_fields || [],
    };
  }, []);

  useEffect(() => {
    if (!draft || draft.already_applied || draft.reapplication_cooldown?.blocked || !comparisonConfirmed || dismissedDraftAutofill) return;
    if (!draft.extracted_data) return;
    const analysis = analyzeExtractedResume(draftToProfile(draft), draft.extracted_data, {
      allowContactEmail: false,
    });
    if (analysis.totalFound > 0) {
      setAutofillModalOpen(true);
    }
  }, [draft, comparisonConfirmed, dismissedDraftAutofill, draftToProfile]);

  const handleConfirmDraftAutofill = async (selectedSections: AutofillSectionKey[]) => {
    if (!draft || !draft.extracted_data) {
      setAutofillModalOpen(false);
      return;
    }
    const asProfile = draftToProfile(draft);
    const { profile: applied, filledCount } = applySelectedAutofill(
      asProfile,
      draft.extracted_data,
      selectedSections,
      { allowContactEmail: false }
    );
    const updatedSnap = {
      ...(draft.form_snapshot || {}),
      personal_info: applied.personal_info,
      education_entries: applied.education_entries,
      work_experience_entries: applied.work_experience_entries,
      skills: applied.skills,
      certifications_trainings: applied.certifications_trainings,
      languages: applied.languages,
      availability: applied.availability,
      documents: applied.documents,
    };
    setSending(true);
    try {
      const updated = await guestFlowService.updateAttachedDraft(draft.id, {
        form_snapshot: updatedSnap as any,
        field_sources: applied.field_sources,
        uncertain_fields: applied.uncertain_fields,
        discard_extracted_data: true,
        save_to_profile: saveMergedToProfile,
      });
      setDraft(updated.data);
      setDismissedDraftAutofill(true);
      setAutofillModalOpen(false);
      if (filledCount > 0) {
        toast.success('Selected resume details filled into empty fields.');
      }
    } catch (err: any) {
      const detail = err?.response?.data?.detail;
      toast.error(typeof detail === 'string' ? detail : 'Could not update your draft.');
    } finally {
      setSending(false);
    }
  };

  const handleDeclineDraftAutofill = async () => {
    setAutofillModalOpen(false);
    setDismissedDraftAutofill(true);
    if (!draft) return;
    try {
      const updated = await guestFlowService.updateAttachedDraft(draft.id, {
        discard_extracted_data: true,
      });
      setDraft(updated.data);
    } catch {
      setDraft({ ...draft, extracted_data: null });
    }
  };

  const handleUploadRequiredDraftResume = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !draft) return;
    if (file.size === 0) {
      toast.error(`"${file.name}" is empty (0 bytes). Please choose a valid resume or CV.`);
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      const actualMb = (file.size / (1024 * 1024)).toFixed(2);
      toast.error(
        `File size (${actualMb} MB) exceeds the 10 MB maximum limit. Resumes or CVs larger than 10 MB are not accepted.`
      );
      return;
    }
    setUploadingRequiredResume(true);
    try {
      const res = await recruitmentFlowService.autofillFromResume(file, { extractOnly: true });
      const data = res.data;
      if (data.resume_document) {
        const docs = [
          data.resume_document,
          ...((draft.form_snapshot?.documents || []) as any[]).filter((d: any) => d?.type !== 'resume'),
        ];
        const nextSnap = { ...(draft.form_snapshot || {}), documents: docs };
        const updated = await guestFlowService.updateAttachedDraft(draft.id, {
          form_snapshot: nextSnap as any,
        });
        const nextDraft = {
          ...updated.data,
          resume_file_meta: data.resume_document,
          extracted_data: data.extracted_data || null,
        };
        setDraft(nextDraft);
        if (data.autofill_ok && data.extracted_data) {
          setDismissedDraftAutofill(false);
          setAutofillModalOpen(true);
        } else {
          toast.success('Resume attached to your application.');
        }
      }
    } catch (err: any) {
      const detail = err?.response?.data?.detail;
      toast.error(typeof detail === 'string' ? detail : 'Could not upload resume.');
    } finally {
      setUploadingRequiredResume(false);
    }
  };

  const initComparisonChoices = useCallback((d: AttachedDraftResponse) => {
    const comp = d.profile_comparison;
    if (!comp || !comp.has_existing_profile || !comp.has_differences) {
      setComparisonConfirmed(true);
      return;
    }
    const nextChoices: Record<string, Choice> = {};
    const nextEdits: Record<string, string> = {};
    comp.fields.forEach((f) => {
      if (f.is_different) {
        nextChoices[f.key] = f.default_choice;
        if (f.kind === 'scalar') {
          nextEdits[f.key] = String(f.guest_value || f.saved_value || '');
        } else if (f.key === 'skills') {
          const sourceSkills = Array.isArray(f.guest_value) && f.guest_value.length > 0
            ? f.guest_value
            : Array.isArray(f.saved_value)
              ? f.saved_value
              : [];
          nextEdits[f.key] = sourceSkills
            .map((s: any) => (typeof s === 'string' ? s : s?.name))
            .filter(Boolean)
            .join(', ');
        }
      }
    });
    setChoices(nextChoices);
    setEditedScalars(nextEdits);
    setComparisonConfirmed(false);
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      try {
        const res = await guestFlowService.attachGuestSession();
        if (!active) return;
        setDraft(res.data);
        initComparisonChoices(res.data);
      } catch (err: any) {
        if (!active) return;
        if (err?.response?.status === 404) {
          try {
            const latest = await guestFlowService.getLatestDraft();
            if (!active) return;
            setDraft(latest.data);
            initComparisonChoices(latest.data);
            return;
          } catch {
            if (!active) return;
            setLoadError('No saved guest draft was found. You can browse open positions to apply.');
          }
        } else {
          const detail = err?.response?.data?.detail;
          setLoadError(typeof detail === 'string' ? detail : 'Could not attach your guest session.');
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [initComparisonChoices]);

  const buildMergedSnapshot = () => {
    if (!draft) return null;
    const snap = JSON.parse(JSON.stringify(draft.form_snapshot || {}));
    snap.personal_info = { ...(snap.personal_info || {}), contact_email: draft.account_email };

    const comp = draft.profile_comparison;
    if (comp && comp.has_existing_profile && comp.has_differences) {
      comp.fields.forEach((f) => {
        if (!f.is_different) return;
        const choice = choices[f.key] || f.default_choice;
        let resolvedVal = f.guest_value;
        if (choice === 'keep_saved') {
          resolvedVal = f.saved_value;
        } else if (choice === 'edit' && f.kind === 'scalar') {
          resolvedVal = editedScalars[f.key] ?? f.guest_value ?? '';
        } else if (choice === 'edit' && f.key === 'skills') {
          const existingPool = [
            ...(Array.isArray(f.guest_value) ? f.guest_value : []),
            ...(Array.isArray(f.saved_value) ? f.saved_value : []),
          ];
          const existingByName = new Map<string, any>();
          existingPool.forEach((item: any) => {
            const nm = typeof item === 'string' ? item : item?.name;
            if (nm && !existingByName.has(nm.trim().toLowerCase())) {
              existingByName.set(nm.trim().toLowerCase(), typeof item === 'string' ? { name: item, proficiency: 'Intermediate', years: null } : item);
            }
          });
          const rawNames = (editedScalars[f.key] ?? '')
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);
          const seen = new Set<string>();
          resolvedVal = rawNames
            .filter((nm) => {
              const key = nm.toLowerCase();
              if (seen.has(key)) return false;
              seen.add(key);
              return true;
            })
            .map((nm) => existingByName.get(nm.toLowerCase()) || { name: nm, proficiency: 'Intermediate', years: null });
        }

        if (f.key.startsWith('personal.')) {
          const piKey = f.key.replace('personal.', '');
          snap.personal_info[piKey] = resolvedVal;
        } else {
          snap[f.key] = resolvedVal;
        }
      });
    }
    return snap;
  };

  const handleConfirmComparison = async () => {
    if (!draft) return;
    const mergedSnap = buildMergedSnapshot();
    if (!mergedSnap) return;
    setSending(true);
    try {
      const updated = await guestFlowService.updateAttachedDraft(draft.id, {
        form_snapshot: mergedSnap,
        save_to_profile: saveMergedToProfile,
      });
      setDraft(updated.data);
      setComparisonConfirmed(true);
      toast.success('Merged details prepared for review.');
    } catch (err: any) {
      const detail = err?.response?.data?.detail;
      toast.error(typeof detail === 'string' ? detail : 'Could not save your choices.');
    } finally {
      setSending(false);
    }
  };

  const handleSendApplication = async () => {
    if (!draft) return;
    setSending(true);
    setSendBlockMessage(null);
    setRecheckEval(null);
    try {
      const mergedSnap = buildMergedSnapshot();
      if (mergedSnap) {
        await guestFlowService.updateAttachedDraft(draft.id, {
          form_snapshot: mergedSnap,
          save_to_profile: saveMergedToProfile,
        });
      }
      await guestFlowService.sendDraft(draft.id);
      toast.success('Your application was sent!');
      navigate(`/submissionsuccess/${draft.job_id || ''}`);
    } catch (err: any) {
      const detail = err?.response?.data?.detail;
      if (detail && typeof detail === 'object') {
        const code = detail.code;
        if (code === 'ELIGIBILITY_RECHECK_REQUIRED' || code === 'BELOW_THRESHOLD_ACK_REQUIRED') {
          setRecheckEval(detail.evaluation || null);
          setConfirmBelowOpen(true);
        } else {
          setSendBlockMessage(stripApplicantPercentages(detail.message || 'Could not send your application.'));
        }
      } else {
        setSendBlockMessage(
          typeof detail === 'string' ? stripApplicantPercentages(detail) : 'Could not send your application.'
        );
      }
    } finally {
      setSending(false);
    }
  };

  const handleConfirmBelowAndSend = async () => {
    if (!draft || !recheckEval) return;
    setAcknowledging(true);
    try {
      await guestFlowService.acknowledgeDraft(draft.id, recheckEval.inputs_hash);
      setConfirmBelowOpen(false);
      await guestFlowService.sendDraft(draft.id);
      toast.success('Your application was sent!');
      navigate(`/submissionsuccess/${draft.job_id || ''}`);
    } catch (err: any) {
      const detail = err?.response?.data?.detail;
      setSendBlockMessage(
        typeof detail === 'string'
          ? stripApplicantPercentages(detail)
          : detail?.message || 'Could not complete submission.'
      );
      setConfirmBelowOpen(false);
    } finally {
      setAcknowledging(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col">
      <Header />
      <div className="flex flex-1 min-w-0">
        <Sidebar />
        <main className={`${portalPageClassName} space-y-5`}>
          <div>
            <button
              type="button"
              onClick={() => navigate('/candidate/findjobs')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 mb-2 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              Open positions
            </button>
            <h1 className="text-xl sm:text-2xl font-semibold text-slate-900">
              {draft?.job ? `Review & Send: ${draft.job.job_title}` : 'Review Saved Details'}
            </h1>
          </div>

          {loading && (
            <div className="rounded-xl border border-slate-200 bg-white p-8 flex items-center justify-center gap-2.5 text-sm text-slate-600">
              <Loader2 className="w-4 h-4 animate-spin text-slate-500" />
              Restoring your guest draft...
            </div>
          )}

          {!loading && loadError && (
            <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
              <div className="flex items-start gap-2.5 text-sm text-slate-800">
                <AlertCircle className="w-5 h-5 text-slate-500 shrink-0" />
                <p>{loadError}</p>
              </div>
              <button
                type="button"
                onClick={() => navigate('/candidate/findjobs')}
                className="px-4 py-2 rounded-lg bg-slate-900 text-white text-sm cursor-pointer"
              >
                Browse open positions
              </button>
            </div>
          )}

          {!loading && draft && (
            <div className="space-y-5">
              {/* Account Email Lock Notice */}
              <div className="rounded-xl border border-slate-200 bg-white p-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 text-xs sm:text-sm text-slate-700">
                  <Lock className="w-4 h-4 text-slate-500 shrink-0" />
                  <span>
                    Submitting as <strong>{draft.account_email}</strong> (account email stays locked regardless of resume text).
                  </span>
                </div>
              </div>

              {draft.already_applied && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-5 space-y-3">
                  <div className="flex items-start gap-2.5 text-sm text-amber-900">
                    <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-semibold">You already have an active application for this position.</p>
                      <p className="text-xs mt-1">
                        Only one active application per account per position is allowed. Your draft was kept safely.
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => navigate('/candidate/applicationtracking')}
                      className="px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-medium cursor-pointer"
                    >
                      View my applications
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate('/candidate/findjobs')}
                      className="px-4 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-medium cursor-pointer"
                    >
                      See other positions
                    </button>
                  </div>
                </div>
              )}

              {sendBlockMessage && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-5 space-y-3">
                  <div className="flex items-start gap-2.5 text-sm text-rose-900">
                    <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                    <p>{sendBlockMessage}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => navigate('/candidate/findjobs')}
                      className="px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-medium cursor-pointer"
                    >
                      See other positions
                    </button>
                  </div>
                </div>
              )}

              {draft.reapplication_cooldown?.blocked && !draft.already_applied && (
                <div
                  data-testid="guest-reapplication-cooldown-banner"
                  className="rounded-xl border border-amber-200 bg-amber-50 p-5 space-y-3"
                >
                  <div className="flex items-start gap-2.5 text-sm text-amber-950">
                    <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <p className="font-semibold">
                        Cannot reapply for this position within{' '}
                        {draft.reapplication_cooldown.period_label || '3 months'}
                      </p>
                      <p className="text-xs sm:text-sm text-amber-900 leading-relaxed">
                        {draft.reapplication_cooldown.message}
                      </p>
                      <p className="text-xs text-amber-800">
                        Your draft details have been saved safely so you can apply for other open positions.
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => navigate('/candidate/findjobs')}
                      className="px-4 py-2 rounded-lg bg-[#D10043] hover:bg-[#b00038] text-white text-xs font-semibold cursor-pointer"
                    >
                      Browse other open positions
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate('/candidate/applicationtracking')}
                      className="px-4 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-medium cursor-pointer"
                    >
                      View my applications
                    </button>
                  </div>
                </div>
              )}

              {/* Field-by-field comparison when existing account has a saved profile */}
              {!draft.already_applied &&
                !draft.reapplication_cooldown?.blocked &&
                draft.profile_comparison?.has_existing_profile &&
                draft.profile_comparison?.has_differences &&
                !comparisonConfirmed && (
                  <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
                    <div>
                      <h2 className="text-base font-semibold text-slate-900">Review saved details</h2>
                      <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                        Your account already has a saved profile. Choose whether to keep your saved details, use the new guest details, or edit each field before sending.
                      </p>
                    </div>

                    <div className="space-y-3">
                      {draft.profile_comparison.fields
                        .filter((f) => f.is_different)
                        .map((f) => {
                          const choice = choices[f.key] || f.default_choice;
                          return (
                            <div key={f.key} className="rounded-lg border border-slate-200 p-4 space-y-2.5">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-sm font-semibold text-slate-900">{f.label}</span>
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => setChoices((prev) => ({ ...prev, [f.key]: 'keep_saved' }))}
                                    className={`px-2.5 py-1 rounded-md text-xs font-medium border cursor-pointer ${
                                      choice === 'keep_saved'
                                        ? 'bg-slate-900 text-white border-slate-900'
                                        : 'bg-white text-slate-700 border-slate-300'
                                    }`}
                                  >
                                    Keep saved
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setChoices((prev) => ({ ...prev, [f.key]: 'use_new' }))}
                                    className={`px-2.5 py-1 rounded-md text-xs font-medium border cursor-pointer ${
                                      choice === 'use_new'
                                        ? 'bg-[#D10043] text-white border-[#D10043]'
                                        : 'bg-white text-slate-700 border-slate-300'
                                    }`}
                                  >
                                    Use new
                                  </button>
                                  {(f.kind === 'scalar' || f.key === 'skills') && (
                                    <button
                                      type="button"
                                      onClick={() => setChoices((prev) => ({ ...prev, [f.key]: 'edit' }))}
                                      className={`px-2.5 py-1 rounded-md text-xs font-medium border inline-flex items-center gap-1 cursor-pointer ${
                                        choice === 'edit'
                                          ? 'bg-blue-700 text-white border-blue-700'
                                          : 'bg-white text-slate-700 border-slate-300'
                                      }`}
                                    >
                                      <Edit3 className="w-3 h-3" />
                                      Edit
                                    </button>
                                  )}
                                </div>
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                                <div className="rounded-md bg-slate-50 border border-slate-200 p-2.5">
                                  <span className="font-semibold text-slate-500 block mb-0.5">Saved profile</span>
                                  <p className="text-slate-800 break-words">
                                    {formatFieldValue(f, f.saved_value)}
                                  </p>
                                </div>
                                <div className="rounded-md bg-rose-50/50 border border-rose-200 p-2.5">
                                  <span className="font-semibold text-[#D10043] block mb-0.5">New guest details</span>
                                  <p className="text-slate-800 break-words">
                                    {formatFieldValue(f, f.guest_value)}
                                  </p>
                                </div>
                              </div>

                              {choice === 'edit' && (f.kind === 'scalar' || f.key === 'skills') && (
                                <div className="space-y-1">
                                  <input
                                    type="text"
                                    value={editedScalars[f.key] ?? ''}
                                    onChange={(e) =>
                                      setEditedScalars((prev) => ({ ...prev, [f.key]: e.target.value }))
                                    }
                                    placeholder={
                                      f.key === 'skills'
                                        ? 'Comma-separated skills, e.g. AutoCAD, Quality Assurance, Welding'
                                        : `Enter ${f.label.toLowerCase()}`
                                    }
                                    className="w-full rounded-lg border border-blue-300 px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-200"
                                  />
                                  {f.key === 'skills' && (
                                    <p className="text-[11px] text-slate-500">
                                      Separate skills with commas. Existing skill details are preserved automatically.
                                    </p>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                    </div>

                    <label className="flex items-center gap-2 text-xs text-slate-700 pt-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={saveMergedToProfile}
                        onChange={(e) => setSaveMergedToProfile(e.target.checked)}
                        className="h-4 w-4 rounded border-slate-300 text-[#D10043]"
                      />
                      Also save these selected details to my reusable account profile
                    </label>

                    <div className="flex justify-end pt-2 border-t border-slate-200">
                      <button
                        type="button"
                        disabled={sending}
                        onClick={handleConfirmComparison}
                        className="px-4 py-2 rounded-lg bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 inline-flex items-center gap-2 cursor-pointer"
                      >
                        {sending && <Loader2 className="w-4 h-4 animate-spin" />}
                        Continue to final review
                      </button>
                    </div>
                  </div>
                )}

              {/* Final Review & Send Application */}
              {!draft.already_applied && !draft.reapplication_cooldown?.blocked && comparisonConfirmed && (
                <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h2 className="text-base font-semibold text-slate-900">Ready to send your application</h2>
                      <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                        Review your application summary below. Your application will only be shared with HR when you click &quot;Send application&quot;.
                      </p>
                    </div>
                    {draft.profile_comparison?.has_existing_profile && draft.profile_comparison?.has_differences && (
                      <button
                        type="button"
                        onClick={() => setComparisonConfirmed(false)}
                        className="text-xs font-medium text-slate-700 underline shrink-0 cursor-pointer"
                      >
                        Compare saved details
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                    <div className="rounded-lg border border-slate-200 p-3.5 space-y-1">
                      <span className="font-semibold text-slate-500 uppercase tracking-wider">Personal</span>
                      <p className="text-sm font-semibold text-slate-900">
                        {draft.form_snapshot?.personal_info?.full_name || 'Applicant'}
                      </p>
                      <p className="text-slate-600">{draft.account_email}</p>
                      <p className="text-slate-600">
                        {draft.form_snapshot?.personal_info?.phone || 'No phone'} ·{' '}
                        {draft.form_snapshot?.personal_info?.location || 'No location'}
                      </p>
                    </div>

                    <div className="rounded-lg border border-slate-200 p-3.5 space-y-1">
                      <span className="font-semibold text-slate-500 uppercase tracking-wider">Position &amp; Files</span>
                      <p className="text-sm font-semibold text-slate-900">
                        {draft.job?.job_title || 'Selected position'}
                      </p>
                      <p className="text-slate-600">
                        Resume: {draft.resume_file_meta?.filename || 'Form-only application'}
                      </p>
                      <p className="text-slate-600">
                        Active applications: {draft.active_applications_count} / {draft.max_active_applications}
                      </p>
                    </div>
                  </div>

                  {(() => {
                    const needsResume =
                      Boolean(draft.job?.require_resume_upload) &&
                      !draft.resume_file_meta?.filename &&
                      !hasAttachedResume(draftToProfile(draft));
                    if (!needsResume) return null;
                    return (
                      <div className="rounded-lg border border-red-200 bg-red-50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-red-900">
                        <div>
                          <p className="font-semibold">
                            Resume/CV upload required <span className="text-red-600">*</span>
                          </p>
                          <p className="mt-0.5">
                            This position requires a resume/CV file before you can send your application (PDF or DOCX, multi-page CVs supported up to 10 MB max).
                          </p>
                        </div>
                        <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white border border-red-300 text-slate-900 font-medium hover:bg-red-100/50 cursor-pointer shrink-0">
                          {uploadingRequiredResume ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <Upload className="w-4 h-4" />
                          )}
                          <span>{uploadingRequiredResume ? 'Uploading...' : 'Upload resume'}</span>
                          <input
                            type="file"
                            accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                            disabled={uploadingRequiredResume}
                            onChange={handleUploadRequiredDraftResume}
                            className="hidden"
                          />
                        </label>
                      </div>
                    );
                  })()}

                  {!draft.job_id ? (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900 flex items-center justify-between gap-3">
                      <span>No position is selected for this draft yet.</span>
                      <button
                        type="button"
                        onClick={() => navigate('/candidate/findjobs')}
                        className="px-3 py-1.5 rounded-lg bg-slate-900 text-white font-medium cursor-pointer"
                      >
                        Choose a position
                      </button>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200">
                      <button
                        type="button"
                        disabled={sending}
                        onClick={() => navigate(`/candidate/apply/${draft.job_id}?from=draft`)}
                        className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        Edit in full form
                      </button>

                      <button
                        type="button"
                        disabled={
                          sending ||
                          draft.at_application_limit ||
                          (Boolean(draft.job?.require_resume_upload) &&
                            !draft.resume_file_meta?.filename &&
                            !hasAttachedResume(draftToProfile(draft)))
                        }
                        onClick={handleSendApplication}
                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#D10043] hover:bg-[#b00038] text-white text-sm font-medium disabled:opacity-50 cursor-pointer"
                      >
                        {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                        Send application
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </main>
      </div>

      {draft && (
        <AutofillConfirmModal
          open={autofillModalOpen}
          profile={draftToProfile(draft)}
          extractedData={draft.extracted_data || null}
          allowContactEmail={false}
          onConfirmFill={handleConfirmDraftAutofill}
          onDecline={handleDeclineDraftAutofill}
        />
      )}

      {confirmBelowOpen && recheckEval && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="attach-below-min-title"
            className="w-full max-w-md rounded-xl bg-white border border-slate-200 shadow-lg p-5 space-y-4"
          >
            <div className="flex items-start gap-2.5">
              <Info className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <h2 id="attach-below-min-title" className="text-base font-semibold text-slate-900">
                  {NEUTRAL_BELOW_MINIMUM_MESSAGE}
                </h2>
                <p className="text-xs text-slate-600 mt-1">{SUBMIT_ANYWAY_CONFIRMATION_TEXT}</p>
              </div>
            </div>

            {recheckEval.areas_needing_attention?.length > 0 && (
              <ul className="list-disc pl-5 text-xs text-amber-900 bg-amber-50 rounded-lg p-3 space-y-1">
                {recheckEval.areas_needing_attention.map((a, idx) => (
                  <li key={idx}>{stripApplicantPercentages(a)}</li>
                ))}
              </ul>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={acknowledging}
                onClick={() => setConfirmBelowOpen(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 text-sm text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Go back
              </button>
              <button
                type="button"
                disabled={acknowledging}
                onClick={handleConfirmBelowAndSend}
                className="px-4 py-2 rounded-lg bg-[#D10043] hover:bg-[#b00038] text-white text-sm font-medium inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
              >
                {acknowledging && <Loader2 className="w-4 h-4 animate-spin" />}
                Yes, send application
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default GuestAttachReview;
