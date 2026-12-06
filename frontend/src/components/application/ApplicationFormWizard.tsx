'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import {
  User,
  GraduationCap,
  Briefcase,
  Wrench,
  Award,
  Globe,
  Paperclip,
  CheckSquare,
  Upload,
  Plus,
  Trash2,
  Edit3,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  ChevronLeft,
  ChevronRight,
  Lock,
  FileText,
  Save,
} from 'lucide-react';
import recruitmentFlowService, {
  ApplicantProfileData,
  EMPTY_PROFILE,
  EducationEntry,
  ExtractedResumeData,
  WorkExperienceEntry,
  CertificationTrainingEntry,
  LanguageEntry,
} from '../../services/recruitmentFlowService';
import ReminderModal, {
  ReminderContext,
  ReminderTipsButton,
} from './ReminderModal';
import AutofillConfirmModal from './AutofillConfirmModal';
import GuestPrivacyConsentBox from '../guest/GuestPrivacyConsentBox';
import TurnstileWidget from '../guest/TurnstileWidget';
import {
  canonicalizeFieldKey,
  clearProfileFieldSource,
  hasAttachedResume,
  isFieldFilledFromResume,
  isFieldUncertain,
  markProfileFieldTyped,
  shouldAutoShowReminderModal,
  validateApplicationStep,
} from '../../utils/applicationFormHelpers';
import {
  AutofillSectionKey,
  analyzeExtractedResume,
  applySelectedAutofill,
} from '../../utils/autofillHelpers';

const STEPS = [
  { id: 1, title: 'Personal and contact', short: 'Personal', icon: User },
  { id: 2, title: 'Education', short: 'Education', icon: GraduationCap },
  { id: 3, title: 'Work experience', short: 'Experience', icon: Briefcase },
  { id: 4, title: 'Skills', short: 'Skills', icon: Wrench },
  { id: 5, title: 'Certifications and trainings', short: 'Certifications', icon: Award },
  { id: 6, title: 'Languages and availability', short: 'Availability', icon: Globe },
  { id: 7, title: 'Documents', short: 'Documents', icon: Paperclip },
  { id: 8, title: 'Review', short: 'Review', icon: CheckSquare },
] as const;

const EDUCATION_LEVELS = [
  'Elementary',
  'High School',
  'Senior High School',
  'Vocational / TESDA',
  'Associate Degree',
  "Bachelor's Degree",
  "Master's Degree",
  'Doctorate / PhD',
];

const PROFICIENCY_LEVELS = ['Beginner', 'Intermediate', 'Advanced', 'Expert'];
const LANGUAGE_LEVELS = ['Basic', 'Conversational', 'Fluent', 'Native / Bilingual'];

export interface ApplicationFormWizardProps {
  initialProfile?: ApplicantProfileData | null;
  accountEmail?: string;
  requiredDocuments?: string[];
  requireResumeUpload?: boolean;
  initialPendingExtractedData?: ExtractedResumeData | null;
  onConsumePendingExtractedData?: () => void;
  onPendingExtractedChange?: (data: ExtractedResumeData | null) => void;
  onDiscardGuestExtractedData?: () => Promise<void> | void;
  finalButtonLabel: string;
  submittingFinal?: boolean;
  /** Optional external tips handler; when omitted, wizard manages its own `before_upload` modal */
  onOpenTips?: () => void;
  /** Whether to auto-show `before_upload` modal once per application session (default true) */
  autoShowUploadReminder?: boolean;
  /** When true, Step 7 Documents starts empty for each new job application instead of carrying over prior uploads */
  startWithEmptyDocuments?: boolean;
  applicationSessionKey?: string;
  onComplete: (profile: ApplicantProfileData) => void;
  onProfileChange?: (profile: ApplicantProfileData) => void;
  mode?: 'authenticated' | 'guest';
  guestNotice?: string;
  guestTtlHours?: number;
  guestAiRemaining?: number;
  turnstileSiteKey?: string;
  turnstileEnabled?: boolean;
  onSaveGuestDraft?: (profile: ApplicantProfileData, step: number) => Promise<void>;
  onUploadGuestResume?: (file: File, turnstileToken?: string | null) => Promise<any>;
  onRecordGuestConsent?: (consentGiven: boolean) => Promise<void>;
}

export const mergeApplicantProfile = (
  incoming?: Partial<ApplicantProfileData> | null,
  accountEmail?: string
): ApplicantProfileData => {
  const email = incoming?.account_email || accountEmail || '';
  const rawSources = incoming?.field_sources || {};
  const normalizedSources: Record<string, string> = {};
  Object.entries(rawSources).forEach(([k, v]) => {
    normalizedSources[canonicalizeFieldKey(k)] = String(v);
  });
  const normalizedUncertain = Array.isArray(incoming?.uncertain_fields)
    ? Array.from(new Set(incoming!.uncertain_fields.map((u) => canonicalizeFieldKey(u))))
    : [];

  return {
    ...EMPTY_PROFILE,
    ...incoming,
    account_email: email,
    account_fullname: incoming?.account_fullname || '',
    account_prefilled_fields: Array.isArray(incoming?.account_prefilled_fields)
      ? [...incoming!.account_prefilled_fields]
      : [],
    personal_info: {
      ...EMPTY_PROFILE.personal_info,
      ...(incoming?.personal_info || {}),
      contact_email: email || incoming?.personal_info?.contact_email || '',
    },
    education_entries: Array.isArray(incoming?.education_entries)
      ? incoming!.education_entries
      : [],
    work_experience_entries: Array.isArray(incoming?.work_experience_entries)
      ? incoming!.work_experience_entries
      : [],
    skills: Array.isArray(incoming?.skills) ? incoming!.skills : [],
    certifications_trainings: Array.isArray(incoming?.certifications_trainings)
      ? incoming!.certifications_trainings
      : [],
    languages: Array.isArray(incoming?.languages) ? incoming!.languages : [],
    availability: {
      ...EMPTY_PROFILE.availability,
      ...(incoming?.availability || {}),
    },
    expected_salary: incoming?.expected_salary
      ? {
          ...EMPTY_PROFILE.expected_salary!,
          ...incoming.expected_salary,
        }
      : { ...EMPTY_PROFILE.expected_salary! },
    documents: Array.isArray(incoming?.documents) ? incoming!.documents : [],
    field_sources: normalizedSources,
    uncertain_fields: normalizedUncertain,
    saved_job_ids: Array.isArray(incoming?.saved_job_ids) ? incoming!.saved_job_ids : [],
    dismissed_tip_modals: { ...(incoming?.dismissed_tip_modals || {}) },
    draft_step: incoming?.draft_step || 1,
  };
};

export const ApplicationFormWizard: React.FC<ApplicationFormWizardProps> = ({
  initialProfile,
  accountEmail = '',
  requiredDocuments = [],
  requireResumeUpload = false,
  initialPendingExtractedData = null,
  onConsumePendingExtractedData,
  onPendingExtractedChange,
  onDiscardGuestExtractedData,
  finalButtonLabel,
  submittingFinal = false,
  onOpenTips,
  autoShowUploadReminder = true,
  startWithEmptyDocuments = false,
  applicationSessionKey = 'default',
  onComplete,
  onProfileChange,
  mode = 'authenticated',
  guestNotice,
  guestTtlHours = 24,
  guestAiRemaining,
  turnstileSiteKey,
  turnstileEnabled = false,
  onSaveGuestDraft,
  onUploadGuestResume,
  onRecordGuestConsent,
}) => {
  const isGuest = mode === 'guest';
  const [profile, setProfile] = useState<ApplicantProfileData>(() => {
    const base = mergeApplicantProfile(initialProfile, accountEmail);
    return startWithEmptyDocuments ? { ...base, documents: [] } : base;
  });
  const [step, setStep] = useState<number>(
    startWithEmptyDocuments ? 1 : Math.min(8, Math.max(1, initialProfile?.draft_step || 1))
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [confirmedCorrect, setConfirmedCorrect] = useState(false);

  // Autosave state
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isMountedRef = useRef(true);
  const initializedStepFromServerRef = useRef(Boolean(initialProfile));

  // Resume upload & opt-in auto-fill modal state
  const fileInputRef = useRef<HTMLInputElement>(null);
  const pendingOpenPickerAfterConsentRef = useRef(false);
  const consumedInitialExtractedRef = useRef(false);
  const [uploadingResume, setUploadingResume] = useState(false);
  const [pendingExtracted, setPendingExtracted] = useState<ExtractedResumeData | null>(null);
  const [autofillModalOpen, setAutofillModalOpen] = useState(false);
  const [autofillFeedback, setAutofillFeedback] = useState<{
    type: 'success' | 'warning' | 'error' | 'info';
    text: string;
  } | null>(null);
  const [docUploadError, setDocUploadError] = useState<string | null>(null);
  const [guestTurnstileToken, setGuestTurnstileToken] = useState<string | null>(null);
  const [guestTurnstileReset, setGuestTurnstileReset] = useState(0);

  // Separate accessible reminder modal state (shown once per application, reopenable via tips icon)
  const sessionShownKey = `mariwasa_reminder_shown_${applicationSessionKey}`;
  const [shownInApp, setShownInApp] = useState<Record<string, boolean>>(() => {
    if (typeof sessionStorage === 'undefined') return {};
    try {
      const raw = sessionStorage.getItem(sessionShownKey);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });
  const [modalOpen, setModalOpen] = useState(false);
  const [modalContext, setModalContext] = useState<ReminderContext>('before_upload');
  const [modalInitialPage, setModalInitialPage] = useState(0);

  // Supporting inputs
  const [newSkillName, setNewSkillName] = useState('');
  const [newSkillLevel, setNewSkillLevel] = useState('Intermediate');
  const [uploadingDoc, setUploadingDoc] = useState(false);
  const [selectedDocType, setSelectedDocType] = useState('other');

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (initialProfile) {
      const merged = mergeApplicantProfile(initialProfile, accountEmail);
      setProfile((prev) => ({
        ...merged,
        documents: startWithEmptyDocuments ? prev.documents : merged.documents,
      }));
      if (!initializedStepFromServerRef.current && !startWithEmptyDocuments && merged.draft_step >= 1 && merged.draft_step <= 8) {
        setStep(merged.draft_step);
        initializedStepFromServerRef.current = true;
      }
    }
  }, [initialProfile, accountEmail, startWithEmptyDocuments]);

  const markReminderShown = useCallback(
    (ctx: ReminderContext) => {
      setShownInApp((prev) => {
        const next = { ...prev, [ctx]: true };
        if (typeof sessionStorage !== 'undefined') {
          try {
            sessionStorage.setItem(sessionShownKey, JSON.stringify(next));
          } catch {
            // ignore storage errors
          }
        }
        return next;
      });
    },
    [sessionShownKey]
  );

  // Show `before_upload` modal once per application when entering Step 1 (if not externally managed)
  useEffect(() => {
    if (!autoShowUploadReminder || onOpenTips) return;
    if (!initialProfile) return;
    if (
      shouldAutoShowReminderModal({
        context: 'before_upload',
        shownInApplication: shownInApp,
        dismissedTipModals: initialProfile.dismissed_tip_modals,
      })
    ) {
      setModalContext('before_upload');
      setModalInitialPage(0);
      setModalOpen(true);
      markReminderShown('before_upload');
    }
  }, [autoShowUploadReminder, initialProfile, markReminderShown, onOpenTips, shownInApp]);

  const draftStorageKey = isGuest
    ? `mariwasa_guest_app_draft_${applicationSessionKey}`
    : `mariwasa_app_draft_${profile.account_email || accountEmail || 'current'}`;

  const persistProfileNow = useCallback(
    async (targetProfile: ApplicantProfileData, targetStep: number, confirmed = false) => {
      if (isGuest) {
        if (onSaveGuestDraft) {
          await onSaveGuestDraft(targetProfile, targetStep);
        }
        return;
      }
      await recruitmentFlowService.saveMyProfile({
        personal_info: targetProfile.personal_info,
        education_entries: targetProfile.education_entries,
        work_experience_entries: targetProfile.work_experience_entries,
        skills: targetProfile.skills,
        certifications_trainings: targetProfile.certifications_trainings,
        languages: targetProfile.languages,
        availability: targetProfile.availability,
        expected_salary: targetProfile.expected_salary,
        documents: targetProfile.documents,
        field_sources: targetProfile.field_sources,
        uncertain_fields: targetProfile.uncertain_fields,
        draft_step: targetStep,
        ...(confirmed ? { confirmed_details_correct: true } : {}),
      });
    },
    [isGuest, onSaveGuestDraft]
  );

  const scheduleAutosave = useCallback(
    (nextProfile: ApplicantProfileData, nextStep: number) => {
      onProfileChange?.(nextProfile);
      if (typeof localStorage !== 'undefined') {
        try {
          localStorage.setItem(
            draftStorageKey,
            JSON.stringify({ ...nextProfile, draft_step: nextStep })
          );
        } catch {
          // ignore storage quota errors
        }
      }
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      setSaveState('saving');
      saveTimerRef.current = setTimeout(async () => {
        try {
          await persistProfileNow(nextProfile, nextStep);
          if (isMountedRef.current) setSaveState('saved');
        } catch (err: any) {
          if (isMountedRef.current) {
            setSaveState('idle');
            const status = err?.response?.status;
            const detail = err?.response?.data?.detail;
            if (status === 422 && typeof detail === 'string') {
              setErrors((prev) => ({ ...prev, 'personal.full_name': detail }));
              toast.error(detail);
            }
          }
        }
      }, 750);
    },
    [draftStorageKey, onProfileChange, persistProfileNow]
  );

  const updateProfile = (updater: (prev: ApplicantProfileData) => ApplicantProfileData) => {
    setProfile((prev) => {
      const next = updater(prev);
      scheduleAutosave(next, step);
      return next;
    });
  };

  const renderFieldBadge = (fieldKey: string) => {
    if (isFieldUncertain(profile.uncertain_fields, fieldKey)) {
      return (
        <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 border border-amber-300 px-2 py-0.5 text-[11px] font-medium text-amber-900">
          <AlertTriangle className="w-3 h-3" />
          Missing or uncertain — please check
        </span>
      );
    }
    if (isFieldFilledFromResume(profile.field_sources, fieldKey)) {
      return (
        <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 border border-slate-300 px-2 py-0.5 text-[11px] font-medium text-slate-700">
          <CheckCircle2 className="w-3 h-3 text-slate-600" />
          Filled from your resume
        </span>
      );
    }
    return null;
  };

  const inputClass = (fieldKey: string, hasError?: boolean) =>
    `w-full rounded-lg border px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 transition-colors ${
      hasError
        ? 'border-red-400 bg-red-50/40 focus:border-red-500 focus:ring-red-200'
        : isFieldUncertain(profile.uncertain_fields, fieldKey)
        ? 'border-amber-400 bg-amber-50/50 focus:border-amber-500 focus:ring-amber-200'
        : 'border-slate-300 bg-white focus:border-slate-700 focus:ring-slate-200'
    }`;

  const handleOpenTipsModal = () => {
    if (onOpenTips) {
      onOpenTips();
      return;
    }
    setModalContext('before_upload');
    setModalInitialPage(0);
    setModalOpen(true);
  };

  const handleClickUploadResumeButton = () => {
    if (uploadingResume) return;
    if (isGuest) {
      if (!profile.ai_consent_given) {
        toast.error('Please accept the privacy notice and consent checkbox before uploading.');
        return;
      }
      if (turnstileEnabled && !guestTurnstileToken) {
        toast.error('Please complete the security verification check before uploading.');
        return;
      }
      fileInputRef.current?.click();
      return;
    }
    if (!profile.ai_consent_given) {
      pendingOpenPickerAfterConsentRef.current = true;
      setModalContext('before_upload');
      setModalInitialPage(shownInApp.before_upload ? 2 : 0);
      setModalOpen(true);
      markReminderShown('before_upload');
      return;
    }
    fileInputRef.current?.click();
  };

  const handleModalComplete = async (opts?: {
    skipped?: boolean;
    dontShowAgain?: boolean;
    consentGiven?: boolean;
  }) => {
    setModalOpen(false);
    if (isGuest) {
      if (modalContext === 'before_upload' && opts?.consentGiven !== undefined) {
        const wantConsent = Boolean(opts.consentGiven);
        if (wantConsent !== profile.ai_consent_given) {
          try {
            await onRecordGuestConsent?.(wantConsent);
            setProfile((prev) => ({ ...prev, ai_consent_given: wantConsent }));
          } catch {
            // ignore
          }
        }
      }
      return;
    }
    const nextDismissed = opts?.dontShowAgain
      ? { ...profile.dismissed_tip_modals, [modalContext]: true }
      : profile.dismissed_tip_modals;

    if (opts?.dontShowAgain) {
      recruitmentFlowService
        .saveMyProfile({ dismissed_tip_modals: nextDismissed })
        .catch(() => {});
    }

    if (modalContext === 'before_upload') {
      const wantConsent = Boolean(opts?.consentGiven);
      if (wantConsent !== profile.ai_consent_given) {
        try {
          const res = await recruitmentFlowService.recordAIConsent(wantConsent, 'v1');
          const merged = mergeApplicantProfile(
            { ...res.data, dismissed_tip_modals: nextDismissed },
            accountEmail
          );
          setProfile(merged);
          onProfileChange?.(merged);
        } catch {
          toast.error('Could not save your consent preference. You can still fill in the form manually.');
          pendingOpenPickerAfterConsentRef.current = false;
          return;
        }
      } else if (opts?.dontShowAgain) {
        setProfile((prev) => ({ ...prev, dismissed_tip_modals: nextDismissed }));
      }

      if (pendingOpenPickerAfterConsentRef.current) {
        pendingOpenPickerAfterConsentRef.current = false;
        if (wantConsent && !opts?.skipped) {
          requestAnimationFrame(() => fileInputRef.current?.click());
        } else if (!opts?.skipped) {
          toast('Resume auto-fill requires consent — you can type your details manually below.');
        }
      }
    }
  };

  useEffect(() => {
    if (consumedInitialExtractedRef.current || !initialPendingExtractedData) return;
    const summary = analyzeExtractedResume(profile, initialPendingExtractedData, {
      allowContactEmail: isGuest,
    });
    if (summary.totalWillFill > 0) {
      consumedInitialExtractedRef.current = true;
      setPendingExtracted(initialPendingExtractedData);
      setAutofillModalOpen(true);
    } else {
      consumedInitialExtractedRef.current = true;
      onConsumePendingExtractedData?.();
    }
  }, [initialPendingExtractedData, isGuest, onConsumePendingExtractedData, profile]);

  const handleConfirmAutofill = async (selectedSections: AutofillSectionKey[]) => {
    if (!pendingExtracted) {
      setAutofillModalOpen(false);
      return;
    }
    const { profile: updated, filledCount, skippedCount } = applySelectedAutofill(
      profile,
      pendingExtracted,
      selectedSections,
      { allowContactEmail: isGuest }
    );
    setProfile(updated);
    onProfileChange?.(updated);
    setAutofillModalOpen(false);
    setPendingExtracted(null);
    onPendingExtractedChange?.(null);
    consumedInitialExtractedRef.current = true;
    onConsumePendingExtractedData?.();
    await persistProfileNow(updated, step);
    if (isGuest) {
      try {
        await onDiscardGuestExtractedData?.();
      } catch {
        // non-fatal
      }
    }
    if (filledCount > 0) {
      const preservedMsg =
        skippedCount > 0
          ? ` ${skippedCount} already-filled ${skippedCount === 1 ? 'field/section was' : 'fields/sections were'} kept as typed.`
          : '';
      setAutofillFeedback({
        type: 'success',
        text: `Empty fields were filled from your resume and marked "Filled from your resume".${preservedMsg}`,
      });
      toast.success('Selected resume details filled into empty fields.');
    } else {
      setAutofillFeedback({
        type: 'info',
        text: 'All selected fields already had your entries, so nothing was overwritten.',
      });
    }
  };

  const handleDeclineAutofill = async () => {
    setAutofillModalOpen(false);
    setPendingExtracted(null);
    onPendingExtractedChange?.(null);
    consumedInitialExtractedRef.current = true;
    onConsumePendingExtractedData?.();
    if (isGuest) {
      try {
        await onDiscardGuestExtractedData?.();
      } catch {
        // non-fatal
      }
    }
    setAutofillFeedback({
      type: 'info',
      text: hasAttachedResume(profile)
        ? 'Your resume file stays attached for your application. Auto-fill was skipped and your form was left unchanged.'
        : 'Auto-fill skipped. Your form was left unchanged.',
    });
  };

  const MAX_RESUME_BYTES = 10 * 1024 * 1024; // Strict 10 MB cap (any page count >10 pages allowed if <= 10 MB)

  const runResumeAutofill = async (file: File) => {
    if (file.size === 0) {
      const msg = `"${file.name}" is empty (0 bytes). Please upload a valid resume or CV.`;
      setAutofillFeedback({ type: 'error', text: msg });
      setErrors((prev) => ({ ...prev, resume_upload: msg }));
      toast.error(msg);
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }
    if (file.size > MAX_RESUME_BYTES) {
      const actualMb = (file.size / (1024 * 1024)).toFixed(2);
      const msg = `File size (${actualMb} MB) exceeds the 10 MB maximum limit. Resumes or CVs larger than 10 MB are not accepted. Please compress or upload a file that is 10 MB or smaller.`;
      setAutofillFeedback({ type: 'error', text: msg });
      setErrors((prev) => ({ ...prev, resume_upload: msg }));
      toast.error(msg);
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    setUploadingResume(true);
    setAutofillFeedback(null);
    setPendingExtracted(null);
    onPendingExtractedChange?.(null);
    setAutofillModalOpen(false);
    try {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      if (isGuest) {
        if (!onUploadGuestResume) return;
        await persistProfileNow(profile, step);
        const res = await onUploadGuestResume(file, guestTurnstileToken);
        const data = res?.data ?? res;
        setGuestTurnstileReset((n) => n + 1);
        setGuestTurnstileToken(null);

        let updatedProfile = profile;
        if (data?.resume_document) {
          updatedProfile = {
            ...profile,
            documents: [data.resume_document, ...profile.documents.filter((d) => d.type !== 'resume')],
          };
          setProfile(updatedProfile);
          onProfileChange?.(updatedProfile);
          setErrors((prev) => {
            if (!prev.resume_upload) return prev;
            const nextErrs = { ...prev };
            delete nextErrs.resume_upload;
            return nextErrs;
          });
          await persistProfileNow(updatedProfile, step);
        }

        const analysis = analyzeExtractedResume(updatedProfile, data?.extracted_data, {
          allowContactEmail: true,
        });
        if (data?.autofill_ok && data?.extracted_data && analysis.totalFound > 0) {
          setPendingExtracted(data.extracted_data);
          onPendingExtractedChange?.(data.extracted_data);
          setAutofillModalOpen(true);
          setAutofillFeedback({
            type: 'info',
            text: 'Resume uploaded and reviewed. Choose whether to auto-fill empty form fields.',
          });
        } else {
          setAutofillFeedback({
            type: 'warning',
            text:
              data?.message ||
              'We kept your uploaded file, but could not extract details automatically. You can fill in the form manually below.',
          });
        }
        return;
      }

      // Flush any typed inputs first so server state matches form before attaching resume
      await persistProfileNow(profile, step);

      const res = await recruitmentFlowService.autofillFromResume(file, { extractOnly: true });
      const data = res.data;
      const mergedRaw = mergeApplicantProfile(data.profile, accountEmail);
      const merged = startWithEmptyDocuments
        ? {
            ...mergedRaw,
            documents: data.resume_document
              ? [
                  data.resume_document,
                  ...profile.documents.filter((d) => d.type !== 'resume'),
                ]
              : profile.documents,
          }
        : mergedRaw;
      setProfile(merged);
      onProfileChange?.(merged);
      if (data.resume_document) {
        setErrors((prev) => {
          if (!prev.resume_upload) return prev;
          const nextErrs = { ...prev };
          delete nextErrs.resume_upload;
          return nextErrs;
        });
      }

      const analysis = analyzeExtractedResume(merged, data.extracted_data, {
        allowContactEmail: false,
      });
      if (data.autofill_ok && data.extracted_data && analysis.totalFound > 0) {
        setPendingExtracted(data.extracted_data);
        onPendingExtractedChange?.(data.extracted_data);
        setAutofillModalOpen(true);
        setAutofillFeedback({
          type: 'info',
          text: 'Your resume is attached. Choose in the pop-up whether to fill in empty fields.',
        });
      } else {
        const isOwnershipWarning =
          data.error_category === 'ownership_ambiguous' ||
          data.error_category === 'ownership_verification_unavailable';
        const msg =
          data.message ||
          'We attached your resume file, but could not automatically extract details right now. Please fill in the form manually below.';
        setAutofillFeedback({
          type: 'warning',
          text: msg,
        });
        if (isOwnershipWarning) {
          toast.error(msg);
        }
      }
    } catch (err: any) {
      const status = err?.response?.status;
      const detail = err?.response?.data?.detail;
      const isHardReject = status === 413 || status === 422 || status === 400;
      const fallbackMsg =
        status === 413
          ? (typeof detail === 'string' && detail.trim()
              ? detail
              : 'File size exceeds the 10 MB maximum limit. Resumes or CVs larger than 10 MB are not accepted.')
          : typeof detail === 'string' && !detail.includes('Traceback')
            ? detail
            : 'Automatic reading is unavailable right now. You can continue filling in the form manually below.';
      setAutofillFeedback({
        type: isHardReject ? 'error' : 'warning',
        text: fallbackMsg,
      });
      if (status === 413) {
        setErrors((prev) => ({ ...prev, resume_upload: fallbackMsg }));
      }
      if (isHardReject || status === 503) {
        toast.error(fallbackMsg);
      }
    } finally {
      setUploadingResume(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleResumeFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await runResumeAutofill(file);
  };

  const goToStep = (nextStep: number) => {
    const clamped = Math.min(8, Math.max(1, nextStep));
    if (step === 1 && clamped > 1 && requireResumeUpload && !hasAttachedResume(profile)) {
      setErrors((prev) => ({
        ...prev,
        resume_upload: 'Please upload your resume or CV before continuing.',
      }));
      toast.error('Please upload your resume or CV before moving past Step 1.');
      return;
    }
    setErrors({});
    setStep(clamped);
    scheduleAutosave(profile, clamped);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleNext = async () => {
    const stepErrors = validateApplicationStep(profile, step, confirmedCorrect, {
      requireResumeUpload,
    });
    setErrors(stepErrors);
    if (Object.keys(stepErrors).length > 0) {
      toast.error(
        stepErrors['resume_upload'] || 'Please review the highlighted fields before continuing.'
      );
      return;
    }
    if (step < 8) {
      goToStep(step + 1);
      return;
    }

    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    try {
      await persistProfileNow(profile, 8, true);
      if (isMountedRef.current) setSaveState('saved');
    } catch {
      // keep local state intact
    }
    onComplete(profile);
  };

  // List mutators (always transition edited sections to 'typed')
  const addEducation = () =>
    updateProfile((prev) => ({
      ...markProfileFieldTyped(prev, 'education_entries'),
      education_entries: [
        ...prev.education_entries,
        {
          level: "Bachelor's Degree",
          degree_or_course: '',
          field_of_study: '',
          institution: '',
          start_year: '',
          end_year: '',
          is_current: false,
          honors: '',
        },
      ],
    }));

  const updateEducation = (idx: number, patch: Partial<EducationEntry>) =>
    updateProfile((prev) => ({
      ...markProfileFieldTyped(prev, 'education_entries'),
      education_entries: prev.education_entries.map((item, i) =>
        i === idx ? { ...item, ...patch } : item
      ),
    }));

  const removeEducation = (idx: number) =>
    updateProfile((prev) => {
      const nextList = prev.education_entries.filter((_, i) => i !== idx);
      return {
        ...(nextList.length === 0
          ? clearProfileFieldSource(prev, 'education_entries')
          : markProfileFieldTyped(prev, 'education_entries')),
        education_entries: nextList,
      };
    });

  const addExperience = () =>
    updateProfile((prev) => ({
      ...markProfileFieldTyped(prev, 'work_experience_entries'),
      work_experience_entries: [
        ...prev.work_experience_entries,
        {
          job_title: '',
          company: '',
          employment_type: 'Full-time',
          location: '',
          start_date: '',
          end_date: '',
          is_current: false,
          duration_months: null,
          responsibilities: [],
        },
      ],
    }));

  const updateExperience = (idx: number, patch: Partial<WorkExperienceEntry>) =>
    updateProfile((prev) => ({
      ...markProfileFieldTyped(prev, 'work_experience_entries'),
      work_experience_entries: prev.work_experience_entries.map((item, i) =>
        i === idx ? { ...item, ...patch } : item
      ),
    }));

  const removeExperience = (idx: number) =>
    updateProfile((prev) => {
      const nextList = prev.work_experience_entries.filter((_, i) => i !== idx);
      return {
        ...(nextList.length === 0
          ? clearProfileFieldSource(prev, 'work_experience_entries')
          : markProfileFieldTyped(prev, 'work_experience_entries')),
        work_experience_entries: nextList,
      };
    });

  const addSkill = () => {
    const clean = newSkillName.trim();
    if (!clean) return;
    if (profile.skills.some((s) => s.name.toLowerCase() === clean.toLowerCase())) {
      toast('That skill is already listed.');
      setNewSkillName('');
      return;
    }
    updateProfile((prev) => ({
      ...markProfileFieldTyped(prev, 'skills'),
      skills: [...prev.skills, { name: clean, proficiency: newSkillLevel, years: null }],
    }));
    setNewSkillName('');
  };

  const removeSkill = (idx: number) =>
    updateProfile((prev) => {
      const nextList = prev.skills.filter((_, i) => i !== idx);
      return {
        ...(nextList.length === 0
          ? clearProfileFieldSource(prev, 'skills')
          : markProfileFieldTyped(prev, 'skills')),
        skills: nextList,
      };
    });

  const addCertification = () =>
    updateProfile((prev) => ({
      ...markProfileFieldTyped(prev, 'certifications_trainings'),
      certifications_trainings: [
        ...prev.certifications_trainings,
        {
          name: '',
          issuer: '',
          year: '',
          credential_id: '',
          expiry_date: '',
          kind: 'certification',
        },
      ],
    }));

  const updateCertification = (idx: number, patch: Partial<CertificationTrainingEntry>) =>
    updateProfile((prev) => ({
      ...markProfileFieldTyped(prev, 'certifications_trainings'),
      certifications_trainings: prev.certifications_trainings.map((item, i) =>
        i === idx ? { ...item, ...patch } : item
      ),
    }));

  const removeCertification = (idx: number) =>
    updateProfile((prev) => {
      const nextList = prev.certifications_trainings.filter((_, i) => i !== idx);
      return {
        ...(nextList.length === 0
          ? clearProfileFieldSource(prev, 'certifications_trainings')
          : markProfileFieldTyped(prev, 'certifications_trainings')),
        certifications_trainings: nextList,
      };
    });

  const addLanguage = () =>
    updateProfile((prev) => ({
      ...markProfileFieldTyped(prev, 'languages'),
      languages: [...prev.languages, { language: '', proficiency: 'Fluent' }],
    }));

  const updateLanguage = (idx: number, patch: Partial<LanguageEntry>) =>
    updateProfile((prev) => ({
      ...markProfileFieldTyped(prev, 'languages'),
      languages: prev.languages.map((item, i) => (i === idx ? { ...item, ...patch } : item)),
    }));

  const removeLanguage = (idx: number) =>
    updateProfile((prev) => {
      const nextList = prev.languages.filter((_, i) => i !== idx);
      return {
        ...(nextList.length === 0
          ? clearProfileFieldSource(prev, 'languages')
          : markProfileFieldTyped(prev, 'languages')),
        languages: nextList,
      };
    });

  const handleUploadSupportingDoc = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size === 0) {
      const msg = `"${file.name}" is empty (0 bytes). Please choose a valid file.`;
      setDocUploadError(msg);
      toast.error(msg);
      e.target.value = '';
      return;
    }
    if (file.size > MAX_RESUME_BYTES) {
      const actualMb = (file.size / (1024 * 1024)).toFixed(2);
      const msg = `File size (${actualMb} MB) exceeds the 10 MB maximum limit. Files larger than 10 MB are not accepted.`;
      setDocUploadError(msg);
      toast.error(msg);
      e.target.value = '';
      return;
    }
    setUploadingDoc(true);
    setDocUploadError(null);
    try {
      const res = await recruitmentFlowService.uploadSupportingDocument(file, selectedDocType);
      const uploadedDoc = res.data?.document;
      const docs = startWithEmptyDocuments
        ? uploadedDoc
          ? [...profile.documents, uploadedDoc]
          : profile.documents
        : res.data?.documents ||
          (uploadedDoc ? [...profile.documents, uploadedDoc] : profile.documents);
      updateProfile((prev) => ({ ...prev, documents: docs }));
      toast.success(`Uploaded ${file.name}`);
    } catch (err: any) {
      const detail = err?.response?.data?.detail;
      const errMsg =
        typeof detail === 'string' && !detail.includes('Traceback')
          ? detail
          : 'Could not upload document. Check file type and size.';
      setDocUploadError(errMsg);
      toast.error(errMsg);
    } finally {
      setUploadingDoc(false);
      e.target.value = '';
    }
  };

  const removeDocument = async (idx: number) => {
    if (startWithEmptyDocuments) {
      updateProfile((prev) => ({
        ...prev,
        documents: prev.documents.filter((_, i) => i !== idx),
      }));
      return;
    }
    try {
      const res = await recruitmentFlowService.deleteSupportingDocument(idx);
      const docs = res.data?.documents ?? profile.documents.filter((_, i) => i !== idx);
      setProfile((prev) => ({ ...prev, documents: docs }));
    } catch {
      updateProfile((prev) => ({
        ...prev,
        documents: prev.documents.filter((_, i) => i !== idx),
      }));
    }
  };

  const currentStepMeta = STEPS[step - 1];

  return (
    <div className="space-y-5">
      {/* Separate Accessible Reminder Modal (never inline on the page) */}
      {!onOpenTips && (
        <ReminderModal
          open={modalOpen}
          context={modalContext}
          initialConsentGiven={profile.ai_consent_given}
          initialPageIndex={modalInitialPage}
          allowDontShowAgain={!isGuest}
          guestNotice={guestNotice}
          onClose={() => {
            pendingOpenPickerAfterConsentRef.current = false;
            setModalOpen(false);
          }}
          onComplete={handleModalComplete}
        />
      )}

      {/* Part 2B: Opt-In Auto-Fill Confirmation Modal */}
      <AutofillConfirmModal
        open={autofillModalOpen}
        profile={profile}
        extractedData={pendingExtracted}
        allowContactEmail={isGuest}
        onConfirmFill={handleConfirmAutofill}
        onDecline={handleDeclineAutofill}
      />

      {/* Plain Progress Stepper Header */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <p className="text-xs font-medium text-slate-500">
              Step {step} of {STEPS.length}
            </p>
            <h2 className="text-base sm:text-lg font-semibold text-slate-900">
              {currentStepMeta.title}
            </h2>
          </div>

          <div className="flex items-center gap-2.5">
            <span
              className="inline-flex items-center gap-1.5 text-xs text-slate-500"
              aria-live="polite"
            >
              {saveState === 'saving' && (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-400" />
                  Saving...
                </>
              )}
              {saveState === 'saved' && (
                <>
                  <Save className="w-3.5 h-3.5 text-slate-600" />
                  Saved
                </>
              )}
            </span>
            <ReminderTipsButton onClick={handleOpenTipsModal} label="Tips" />
          </div>
        </div>

        {/* Compact Progress Bar (Mobile, Tablet & Small Laptops < xl) */}
        <div className="xl:hidden space-y-2">
          <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
            <div
              className="h-full rounded-full bg-slate-900 transition-all duration-200"
              style={{ width: `${(step / STEPS.length) * 100}%` }}
            />
          </div>
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {STEPS.map((s) => {
              const active = s.id === step;
              const done = s.id < step;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => goToStep(s.id)}
                  className={`shrink-0 rounded-md px-2.5 py-1.5 text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-slate-900 text-white border-slate-900'
                      : done
                      ? 'bg-slate-50 text-slate-800 border-slate-300'
                      : 'bg-white text-slate-500 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {s.id}. {s.short}
                </button>
              );
            })}
          </div>
        </div>

        {/* 8-Step Horizontal Stepper (Desktop 1280px+) */}
        <nav aria-label="Application form steps" className="hidden xl:grid grid-cols-8 gap-2">
          {STEPS.map((s) => {
            const Icon = s.icon;
            const active = s.id === step;
            const done = s.id < step;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => goToStep(s.id)}
                aria-current={active ? 'step' : undefined}
                className={`flex flex-col items-center gap-1.5 rounded-lg p-2 text-center border transition-colors ${
                  active
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : done
                    ? 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
                    : 'border-slate-200 bg-white text-slate-500 hover:border-slate-300 hover:text-slate-700'
                }`}
              >
                <span
                  className={`flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold ${
                    active
                      ? 'bg-white/15 text-white'
                      : done
                      ? 'bg-slate-200 text-slate-800'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {done ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Icon className="w-3.5 h-3.5" />}
                </span>
                <span className="text-[11px] font-medium leading-tight">{s.short}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Main Step Card */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6 space-y-6">
        {/* STEP 1: PERSONAL & CONTACT + RESUME UPLOAD */}
        {step === 1 && (
          <div className="space-y-6">
            {requireResumeUpload && (
              <p className="text-xs text-slate-600">
                <span className="text-red-600 font-semibold">*</span> Required
              </p>
            )}

            <div
              className={`rounded-lg border border-dashed p-4 space-y-3 ${
                errors['resume_upload']
                  ? 'border-red-400 bg-red-50/40'
                  : 'border-slate-300 bg-slate-50'
              }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-semibold text-slate-900">
                      {requireResumeUpload ? (
                        <>
                          Upload your resume/CV <span className="text-red-600">*</span>
                        </>
                      ) : (
                        'Upload your resume/CV'
                      )}
                    </h3>
                  </div>
                  <p className="text-xs text-slate-600 mt-1">
                    {requireResumeUpload
                      ? isGuest
                        ? `Required for this position. Upload your resume/CV to continue (PDF or DOCX, multi-page CVs supported up to 10 MB max${typeof guestAiRemaining === 'number' ? `, ${guestAiRemaining} analyses remaining` : ''}).`
                        : 'Required for this position. Upload your own resume/CV containing your registered account name and email address (PDF or DOCX, multi-page CVs supported up to 10 MB max).'
                      : isGuest
                        ? `Upload your resume to help fill in this form (PDF or DOCX, multi-page CVs supported up to 10 MB max${typeof guestAiRemaining === 'number' ? `, ${guestAiRemaining} analyses remaining` : ''}).`
                        : 'Upload your resume to help fill in this form (PDF or DOCX, multi-page CVs supported up to 10 MB max with your registered account name and email).'}
                  </p>
                </div>

                <div className="shrink-0">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept={
                      isGuest
                        ? '.pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document'
                        : '.pdf,.doc,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document'
                    }
                    onChange={handleResumeFilePicked}
                    className="hidden"
                    id="resume-upload"
                  />
                  <button
                    type="button"
                    disabled={uploadingResume || (isGuest && typeof guestAiRemaining === 'number' && guestAiRemaining <= 0)}
                    onClick={handleClickUploadResumeButton}
                    className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-50 transition-colors w-full sm:w-auto cursor-pointer"
                  >
                    {uploadingResume ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin text-slate-600" />
                        Reading resume...
                      </>
                    ) : (
                      <>
                        <Upload className="w-4 h-4" />
                        {hasAttachedResume(profile) ? 'Replace resume' : 'Upload resume'}
                      </>
                    )}
                  </button>
                </div>
              </div>

              {(() => {
                const attachedResume = (profile.documents || []).find(
                  (d) => d && String(d.type || '').toLowerCase() === 'resume' && (d.url || d.filename)
                );
                if (!attachedResume) return null;
                return (
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700">
                    <span className="inline-flex items-center gap-2 min-w-0">
                      <FileText className="w-4 h-4 text-slate-600 shrink-0" />
                      <span className="font-medium truncate">
                        Attached: {attachedResume.filename || 'Resume file'}
                      </span>
                    </span>
                    <span className="text-[11px] text-emerald-700 font-medium shrink-0">
                      Ready
                    </span>
                  </div>
                );
              })()}

              {errors['resume_upload'] && (
                <p className="text-xs font-medium text-red-600" role="alert">
                  {errors['resume_upload']}
                </p>
              )}

              {isGuest && (
                <div className="space-y-2 pt-1">
                  <GuestPrivacyConsentBox
                    checked={Boolean(profile.ai_consent_given)}
                    ttlHours={guestTtlHours}
                    disabled={uploadingResume}
                    onChange={async (checked) => {
                      try {
                        await onRecordGuestConsent?.(checked);
                        setProfile((prev) => ({ ...prev, ai_consent_given: checked }));
                      } catch {
                        toast.error('Could not save your consent preference.');
                      }
                    }}
                  />
                  <TurnstileWidget
                    enabled={turnstileEnabled}
                    siteKey={turnstileSiteKey}
                    onToken={setGuestTurnstileToken}
                    resetSignal={guestTurnstileReset}
                  />
                </div>
              )}

              {uploadingResume && (
                <div className="rounded-lg bg-white border border-slate-200 p-3.5 space-y-2 animate-pulse">
                  <p className="text-xs text-slate-600">
                    Extracting details from your resume into the form...
                  </p>
                  <div className="h-2.5 w-1/2 bg-slate-200 rounded" />
                  <div className="h-2.5 w-3/4 bg-slate-100 rounded" />
                </div>
              )}

              {autofillFeedback && (
                <div
                  role={autofillFeedback.type === 'error' ? 'alert' : 'status'}
                  className={`rounded-lg border p-3 text-xs sm:text-sm flex items-start gap-2 ${
                    autofillFeedback.type === 'success'
                      ? 'bg-slate-50 border-slate-300 text-slate-800'
                      : autofillFeedback.type === 'error'
                        ? 'bg-red-50 border-red-300 text-red-900'
                        : 'bg-amber-50 border-amber-300 text-amber-900'
                  }`}
                >
                  {autofillFeedback.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-slate-700" />
                  ) : autofillFeedback.type === 'error' ? (
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-700" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
                  )}
                  <span>{autofillFeedback.text}</span>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                  <label htmlFor="full-name" className="text-sm font-medium text-slate-800">
                    Full Name <span className="text-red-600">*</span>
                  </label>
                  {renderFieldBadge('personal.full_name')}
                </div>
                <input
                  id="full-name"
                  type="text"
                  value={profile.personal_info.full_name}
                  onChange={(e) => {
                    const value = e.target.value;
                    updateProfile((prev) => ({
                      ...(value.trim()
                        ? markProfileFieldTyped(prev, 'personal.full_name')
                        : clearProfileFieldSource(prev, 'personal.full_name')),
                      personal_info: { ...prev.personal_info, full_name: value },
                    }));
                  }}
                  placeholder="e.g., Juan Dela Cruz"
                  className={inputClass('personal.full_name', !!errors['personal.full_name'])}
                />
                {errors['personal.full_name'] && (
                  <p className="mt-1 text-xs text-red-600">{errors['personal.full_name']}</p>
                )}
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label htmlFor="account-email" className="text-sm font-medium text-slate-800">
                    Email Address
                  </label>
                  <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                    {isGuest ? 'Account email set on sign-in' : <><Lock className="w-3 h-3" /> Account email</>}
                  </span>
                </div>
                {isGuest ? (
                  <input
                    id="account-email"
                    type="email"
                    value={profile.personal_info.contact_email || ''}
                    onChange={(e) => {
                      const value = e.target.value;
                      updateProfile((prev) => ({
                        ...(value.trim()
                          ? markProfileFieldTyped(prev, 'personal.contact_email')
                          : clearProfileFieldSource(prev, 'personal.contact_email')),
                        personal_info: { ...prev.personal_info, contact_email: value },
                      }));
                    }}
                    placeholder="Optional now — your sign-in email is used at submission"
                    className={inputClass('personal.contact_email')}
                  />
                ) : (
                  <input
                    id="account-email"
                    type="email"
                    readOnly
                    value={profile.account_email || accountEmail}
                    className="w-full rounded-lg border border-slate-200 bg-slate-100 px-3 py-2 text-sm text-slate-600 cursor-not-allowed"
                  />
                )}
              </div>

              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                  <label htmlFor="phone" className="text-sm font-medium text-slate-800">
                    Mobile / Contact Number <span className="text-red-600">*</span>
                  </label>
                  {renderFieldBadge('personal.phone')}
                </div>
                <input
                  id="phone"
                  type="tel"
                  value={profile.personal_info.phone}
                  onChange={(e) => {
                    const value = e.target.value;
                    updateProfile((prev) => ({
                      ...(value.trim()
                        ? markProfileFieldTyped(prev, 'personal.phone')
                        : clearProfileFieldSource(prev, 'personal.phone')),
                      personal_info: { ...prev.personal_info, phone: value },
                    }));
                  }}
                  placeholder="e.g., 0917 123 4567"
                  className={inputClass('personal.phone', !!errors['personal.phone'])}
                />
                {errors['personal.phone'] && (
                  <p className="mt-1 text-xs text-red-600">{errors['personal.phone']}</p>
                )}
              </div>

              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                  <label htmlFor="location" className="text-sm font-medium text-slate-800">
                    City / Province <span className="text-red-600">*</span>
                  </label>
                  {renderFieldBadge('personal.location')}
                </div>
                <input
                  id="location"
                  type="text"
                  value={profile.personal_info.location}
                  onChange={(e) => {
                    const value = e.target.value;
                    updateProfile((prev) => ({
                      ...(value.trim()
                        ? markProfileFieldTyped(prev, 'personal.location')
                        : clearProfileFieldSource(prev, 'personal.location')),
                      personal_info: { ...prev.personal_info, location: value },
                    }));
                  }}
                  placeholder="e.g., Santo Tomas, Batangas"
                  className={inputClass('personal.location', !!errors['personal.location'])}
                />
                {errors['personal.location'] && (
                  <p className="mt-1 text-xs text-red-600">{errors['personal.location']}</p>
                )}
              </div>

              <div className="md:col-span-2">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                  <label htmlFor="address" className="text-sm font-medium text-slate-800">
                    Complete Address (optional)
                  </label>
                  {renderFieldBadge('personal.address')}
                </div>
                <input
                  id="address"
                  type="text"
                  value={profile.personal_info.address}
                  onChange={(e) => {
                    const value = e.target.value;
                    updateProfile((prev) => ({
                      ...(value.trim()
                        ? markProfileFieldTyped(prev, 'personal.address')
                        : clearProfileFieldSource(prev, 'personal.address')),
                      personal_info: { ...prev.personal_info, address: value },
                    }));
                  }}
                  placeholder="House/Unit, Street, Barangay"
                  className={inputClass('personal.address')}
                />
              </div>

              <div className="md:col-span-2">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                  <label htmlFor="summary" className="text-sm font-medium text-slate-800">
                    Short Summary (optional)
                  </label>
                  {renderFieldBadge('personal.summary')}
                </div>
                <textarea
                  id="summary"
                  rows={3}
                  value={profile.personal_info.summary}
                  onChange={(e) => {
                    const value = e.target.value;
                    updateProfile((prev) => ({
                      ...(value.trim()
                        ? markProfileFieldTyped(prev, 'personal.summary')
                        : clearProfileFieldSource(prev, 'personal.summary')),
                      personal_info: { ...prev.personal_info, summary: value },
                    }));
                  }}
                  placeholder="Briefly summarize your work background or strengths."
                  className={inputClass('personal.summary')}
                />
              </div>
            </div>
          </div>
        )}

        {/* STEP 2: EDUCATION */}
        {step === 2 && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm sm:text-base font-semibold text-slate-900">Education</h3>
                <p className="text-xs sm:text-sm text-slate-600">
                  List your highest educational attainment first, plus any vocational or college
                  courses.
                </p>
              </div>
              <div className="flex items-center gap-2">
                {renderFieldBadge('education_entries')}
                <button
                  type="button"
                  onClick={addEducation}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs sm:text-sm font-medium text-slate-800 hover:bg-slate-100"
                >
                  <Plus className="w-4 h-4" /> Add education
                </button>
              </div>
            </div>

            {errors['education_entries'] && (
              <p className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
                {errors['education_entries']}
              </p>
            )}

            {profile.education_entries.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-300 p-7 text-center">
                <GraduationCap className="w-7 h-7 text-slate-400 mx-auto mb-2" />
                <p className="text-sm font-medium text-slate-700">No education entries added yet</p>
                <p className="text-xs text-slate-500 mt-1 mb-3">
                  Add your school, degree or track, and graduation year.
                </p>
                <button
                  type="button"
                  onClick={addEducation}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800"
                >
                  <Plus className="w-4 h-4" /> Add education
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                {profile.education_entries.map((ed, idx) => (
                  <div
                    key={idx}
                    className="rounded-lg border border-slate-200 bg-slate-50/60 p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-slate-600">
                        Education #{idx + 1}
                      </span>
                      <button
                        type="button"
                        onClick={() => removeEducation(idx)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-red-600 hover:text-red-700"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Remove
                      </button>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Education Level <span className="text-red-600">*</span>
                        </label>
                        <select
                          value={ed.level}
                          onChange={(e) => updateEducation(idx, { level: e.target.value })}
                          className={inputClass(
                            `education_entries[${idx}].level`,
                            !!errors[`education.${idx}.level`]
                          )}
                        >
                          <option value="">Select level...</option>
                          {EDUCATION_LEVELS.map((lv) => (
                            <option key={lv} value={lv}>
                              {lv}
                            </option>
                          ))}
                        </select>
                        {errors[`education.${idx}.level`] && (
                          <p className="mt-1 text-xs text-red-600">
                            {errors[`education.${idx}.level`]}
                          </p>
                        )}
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          School / Institution <span className="text-red-600">*</span>
                        </label>
                        <input
                          type="text"
                          value={ed.institution}
                          onChange={(e) => updateEducation(idx, { institution: e.target.value })}
                          placeholder="e.g., Batangas State University"
                          className={inputClass(
                            `education_entries[${idx}].institution`,
                            !!errors[`education.${idx}.institution`]
                          )}
                        />
                        {errors[`education.${idx}.institution`] && (
                          <p className="mt-1 text-xs text-red-600">
                            {errors[`education.${idx}.institution`]}
                          </p>
                        )}
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Degree / Course / Track
                        </label>
                        <input
                          type="text"
                          value={ed.degree_or_course}
                          onChange={(e) =>
                            updateEducation(idx, { degree_or_course: e.target.value })
                          }
                          placeholder="e.g., BS Industrial Engineering"
                          className={inputClass(`education_entries[${idx}].degree_or_course`)}
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Field of Study / Major
                        </label>
                        <input
                          type="text"
                          value={ed.field_of_study}
                          onChange={(e) => updateEducation(idx, { field_of_study: e.target.value })}
                          placeholder="e.g., Manufacturing / Operations"
                          className={inputClass(`education_entries[${idx}].field_of_study`)}
                        />
                      </div>

                      <div className="grid grid-cols-1 min-[380px]:grid-cols-2 gap-2">
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Start Year
                          </label>
                          <input
                            type="text"
                            value={ed.start_year}
                            onChange={(e) => updateEducation(idx, { start_year: e.target.value })}
                            placeholder="2019"
                            className={inputClass(`education_entries[${idx}].start_year`)}
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            End / Graduation Year
                          </label>
                          <input
                            type="text"
                            disabled={ed.is_current}
                            value={ed.is_current ? 'Present' : ed.end_year}
                            onChange={(e) => updateEducation(idx, { end_year: e.target.value })}
                            placeholder="2023"
                            className={inputClass(`education_entries[${idx}].end_year`)}
                          />
                        </div>
                      </div>

                      <div className="flex items-end pb-2">
                        <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={!!ed.is_current}
                            onChange={(e) =>
                              updateEducation(idx, {
                                is_current: e.target.checked,
                                end_year: e.target.checked ? '' : ed.end_year,
                              })
                            }
                            className="h-4 w-4 rounded border-slate-300 text-slate-900"
                          />
                          Currently studying here
                        </label>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* STEP 3: WORK EXPERIENCE */}
        {step === 3 && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm sm:text-base font-semibold text-slate-900">
                  Work experience
                </h3>
                <p className="text-xs sm:text-sm text-slate-600">
                  Include full-time roles, part-time work, OJT, or internships. Fresh graduates with
                  no work history can leave this empty and continue.
                </p>
              </div>
              <div className="flex items-center gap-2">
                {renderFieldBadge('work_experience_entries')}
                <button
                  type="button"
                  onClick={addExperience}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs sm:text-sm font-medium text-slate-800 hover:bg-slate-100"
                >
                  <Plus className="w-4 h-4" /> Add experience
                </button>
              </div>
            </div>

            {profile.work_experience_entries.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-300 p-7 text-center">
                <Briefcase className="w-7 h-7 text-slate-400 mx-auto mb-2" />
                <p className="text-sm font-medium text-slate-700">No work experience listed yet</p>
                <p className="text-xs text-slate-500 mt-1 mb-3">
                  Add past roles or OJT/internships, or click Next if you have no prior work
                  experience.
                </p>
                <button
                  type="button"
                  onClick={addExperience}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800"
                >
                  <Plus className="w-4 h-4" /> Add work experience
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                {profile.work_experience_entries.map((exp, idx) => (
                  <div
                    key={idx}
                    className="rounded-lg border border-slate-200 bg-slate-50/60 p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-slate-600">
                        Experience #{idx + 1}
                      </span>
                      <button
                        type="button"
                        onClick={() => removeExperience(idx)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-red-600 hover:text-red-700"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Remove
                      </button>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Job Title <span className="text-red-600">*</span>
                        </label>
                        <input
                          type="text"
                          value={exp.job_title}
                          onChange={(e) => updateExperience(idx, { job_title: e.target.value })}
                          placeholder="e.g., Production Operator / QA Inspector"
                          className={inputClass(
                            `work_experience_entries[${idx}].job_title`,
                            !!errors[`work.${idx}.job_title`]
                          )}
                        />
                        {errors[`work.${idx}.job_title`] && (
                          <p className="mt-1 text-xs text-red-600">
                            {errors[`work.${idx}.job_title`]}
                          </p>
                        )}
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Company / Organization <span className="text-red-600">*</span>
                        </label>
                        <input
                          type="text"
                          value={exp.company}
                          onChange={(e) => updateExperience(idx, { company: e.target.value })}
                          placeholder="e.g., ABC Manufacturing Corp."
                          className={inputClass(
                            `work_experience_entries[${idx}].company`,
                            !!errors[`work.${idx}.company`]
                          )}
                        />
                        {errors[`work.${idx}.company`] && (
                          <p className="mt-1 text-xs text-red-600">
                            {errors[`work.${idx}.company`]}
                          </p>
                        )}
                      </div>

                      <div className="grid grid-cols-1 min-[380px]:grid-cols-2 gap-2">
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Start Date
                          </label>
                          <input
                            type="text"
                            value={exp.start_date}
                            onChange={(e) => updateExperience(idx, { start_date: e.target.value })}
                            placeholder="YYYY-MM or 2022"
                            className={inputClass(`work_experience_entries[${idx}].start_date`)}
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            End Date
                          </label>
                          <input
                            type="text"
                            disabled={exp.is_current}
                            value={exp.is_current ? 'Present' : exp.end_date}
                            onChange={(e) => updateExperience(idx, { end_date: e.target.value })}
                            placeholder="YYYY-MM or 2025"
                            className={inputClass(`work_experience_entries[${idx}].end_date`)}
                          />
                        </div>
                      </div>

                      <div className="flex items-end pb-2">
                        <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={!!exp.is_current}
                            onChange={(e) =>
                              updateExperience(idx, {
                                is_current: e.target.checked,
                                end_date: e.target.checked ? '' : exp.end_date,
                              })
                            }
                            className="h-4 w-4 rounded border-slate-300 text-slate-900"
                          />
                          I currently work here
                        </label>
                      </div>

                      <div className="md:col-span-2">
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Key Responsibilities (one per line)
                        </label>
                        <textarea
                          rows={3}
                          value={(exp.responsibilities || []).join('\n')}
                          onChange={(e) =>
                            updateExperience(idx, {
                              responsibilities: e.target.value
                                .split('\n')
                                .map((l) => l.trim())
                                .filter(Boolean),
                            })
                          }
                          placeholder={'Supervised daily line output\nPerformed quality inspections'}
                          className={inputClass(`work_experience_entries[${idx}].responsibilities`)}
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* STEP 4: SKILLS */}
        {step === 4 && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm sm:text-base font-semibold text-slate-900">Skills</h3>
                <p className="text-xs sm:text-sm text-slate-600">
                  Add technical, trade, software, and workplace skills you actually use.
                </p>
              </div>
              {renderFieldBadge('skills')}
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={newSkillName}
                onChange={(e) => setNewSkillName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addSkill();
                  }
                }}
                placeholder="Type a skill (e.g., Quality Control, AutoCAD, Excel, Forklift Operation)"
                className={inputClass('skills', !!errors['skills'])}
              />
              <select
                value={newSkillLevel}
                onChange={(e) => setNewSkillLevel(e.target.value)}
                aria-label="Skill proficiency"
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700"
              >
                {PROFICIENCY_LEVELS.map((lv) => (
                  <option key={lv} value={lv}>
                    {lv}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={addSkill}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 shrink-0"
              >
                <Plus className="w-4 h-4" /> Add
              </button>
            </div>

            {errors['skills'] && <p className="text-xs text-red-600">{errors['skills']}</p>}

            {profile.skills.length === 0 ? (
              <p className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
                No skills added yet. Type a skill above and press Enter or click Add.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {profile.skills.map((sk, idx) => (
                  <span
                    key={`${sk.name}-${idx}`}
                    className="inline-flex items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-sm text-slate-800"
                  >
                    <span>{sk.name}</span>
                    {sk.proficiency && (
                      <span className="text-xs text-slate-500">({sk.proficiency})</span>
                    )}
                    <button
                      type="button"
                      onClick={() => removeSkill(idx)}
                      aria-label={`Remove ${sk.name}`}
                      className="text-slate-400 hover:text-red-600"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {/* STEP 5: CERTIFICATIONS & TRAININGS */}
        {step === 5 && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm sm:text-base font-semibold text-slate-900">
                  Certifications and trainings
                </h3>
                <p className="text-xs sm:text-sm text-slate-600">
                  Include PRC licenses, TESDA NC certificates, safety trainings (BOSH/COSH), or
                  seminars. Optional if none apply.
                </p>
              </div>
              <div className="flex items-center gap-2">
                {renderFieldBadge('certifications_trainings')}
                <button
                  type="button"
                  onClick={addCertification}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs sm:text-sm font-medium text-slate-800 hover:bg-slate-100"
                >
                  <Plus className="w-4 h-4" /> Add entry
                </button>
              </div>
            </div>

            {profile.certifications_trainings.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-300 p-7 text-center">
                <Award className="w-7 h-7 text-slate-400 mx-auto mb-2" />
                <p className="text-sm font-medium text-slate-700">
                  No certifications or trainings listed
                </p>
                <p className="text-xs text-slate-500 mt-1 mb-3">
                  Add any licenses or trainings you hold, or continue to the next step.
                </p>
                <button
                  type="button"
                  onClick={addCertification}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800"
                >
                  <Plus className="w-4 h-4" /> Add certification or training
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                {profile.certifications_trainings.map((cert, idx) => (
                  <div
                    key={idx}
                    className="rounded-lg border border-slate-200 bg-slate-50/60 p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-slate-600">Entry #{idx + 1}</span>
                      <button
                        type="button"
                        onClick={() => removeCertification(idx)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-red-600 hover:text-red-700"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Remove
                      </button>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Title / Certificate Name
                        </label>
                        <input
                          type="text"
                          value={cert.name}
                          onChange={(e) => updateCertification(idx, { name: e.target.value })}
                          placeholder="e.g., PRC Mechanical Engineer / TESDA NC II"
                          className={inputClass(`certifications_trainings[${idx}].name`)}
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Issuing Organization
                        </label>
                        <input
                          type="text"
                          value={cert.issuer}
                          onChange={(e) => updateCertification(idx, { issuer: e.target.value })}
                          placeholder="e.g., PRC, TESDA, DOLE"
                          className={inputClass(`certifications_trainings[${idx}].issuer`)}
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Type
                        </label>
                        <select
                          value={cert.kind || 'certification'}
                          onChange={(e) => updateCertification(idx, { kind: e.target.value })}
                          className={inputClass(`certifications_trainings[${idx}].kind`)}
                        >
                          <option value="certification">Certification</option>
                          <option value="license">License</option>
                          <option value="training">Training / Seminar</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Year Obtained
                        </label>
                        <input
                          type="text"
                          value={cert.year}
                          onChange={(e) => updateCertification(idx, { year: e.target.value })}
                          placeholder="e.g., 2024"
                          className={inputClass(`certifications_trainings[${idx}].year`)}
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* STEP 6: LANGUAGES & AVAILABILITY */}
        {step === 6 && (
          <div className="space-y-6">
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm sm:text-base font-semibold text-slate-900">Languages</h3>
                  <p className="text-xs text-slate-600">Languages you speak or write.</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {renderFieldBadge('languages')}
                  <button
                    type="button"
                    onClick={addLanguage}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-100"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add language
                  </button>
                </div>
              </div>

              {profile.languages.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No languages added yet (e.g., English, Filipino / Tagalog).
                </p>
              ) : (
                <div className="space-y-2">
                  {profile.languages.map((lang, idx) => (
                    <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                      <input
                        type="text"
                        value={lang.language}
                        onChange={(e) => updateLanguage(idx, { language: e.target.value })}
                        placeholder="e.g., English, Filipino"
                        className="sm:col-span-6 rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      />
                      <select
                        value={lang.proficiency}
                        onChange={(e) => updateLanguage(idx, { proficiency: e.target.value })}
                        className="sm:col-span-4 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                      >
                        {LANGUAGE_LEVELS.map((lv) => (
                          <option key={lv} value={lv}>
                            {lv}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => removeLanguage(idx)}
                        className="sm:col-span-2 inline-flex items-center justify-center gap-1 text-xs text-red-600 hover:text-red-700 py-2"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Remove
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <hr className="border-slate-200" />

            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm sm:text-base font-semibold text-slate-900">Availability</h3>
                {renderFieldBadge('availability')}
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    When can you start?
                  </label>
                  <select
                    value={profile.availability.start_availability}
                    onChange={(e) =>
                      updateProfile((prev) => ({
                        ...markProfileFieldTyped(prev, 'availability'),
                        availability: { ...prev.availability, start_availability: e.target.value },
                      }))
                    }
                    className={inputClass('availability')}
                  >
                    <option value="">Select availability...</option>
                    <option value="Immediately">Immediately</option>
                    <option value="Within 2 weeks">Within 2 weeks</option>
                    <option value="Within 30 days">Within 30 days (1 month notice)</option>
                    <option value="More than 30 days">More than 30 days</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Preferred Work Setup
                  </label>
                  <select
                    value={profile.availability.work_setup}
                    onChange={(e) =>
                      updateProfile((prev) => ({
                        ...markProfileFieldTyped(prev, 'availability'),
                        availability: { ...prev.availability, work_setup: e.target.value },
                      }))
                    }
                    className={inputClass('availability')}
                  >
                    <option value="">Select work setup...</option>
                    <option value="Onsite">Onsite</option>
                    <option value="Hybrid">Hybrid</option>
                    <option value="Remote">Remote</option>
                    <option value="Open to any">Open to any setup</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Preferred Schedule (optional)
                  </label>
                  <input
                    type="text"
                    value={profile.availability.preferred_schedule}
                    onChange={(e) =>
                      updateProfile((prev) => ({
                        ...markProfileFieldTyped(prev, 'availability'),
                        availability: { ...prev.availability, preferred_schedule: e.target.value },
                      }))
                    }
                    placeholder="e.g., Day shift / Open to shifting schedule"
                    className={inputClass('availability')}
                  />
                </div>

                <div className="flex items-end pb-2">
                  <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={!!profile.availability.willing_to_relocate}
                      onChange={(e) =>
                        updateProfile((prev) => ({
                          ...markProfileFieldTyped(prev, 'availability'),
                          availability: {
                            ...prev.availability,
                            willing_to_relocate: e.target.checked,
                          },
                        }))
                      }
                      className="h-4 w-4 rounded border-slate-300 text-slate-900"
                    />
                    Willing to relocate or commute to workplace
                  </label>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* STEP 7: DOCUMENTS */}
        {step === 7 && (
          <div className="space-y-4">
            <div>
              <h3 className="text-sm sm:text-base font-semibold text-slate-900">Documents</h3>
              <p className="text-xs sm:text-sm text-slate-600">
                Attach supporting documents (resume, certificates, licenses, transcript, or
                portfolio) if applicable. Uploading documents is optional unless requested by the
                job.
              </p>
              {requiredDocuments.length > 0 && (
                <p className="mt-1.5 text-xs font-medium text-slate-700">
                  Requested for this role: {requiredDocuments.join(', ')}
                </p>
              )}
            </div>

            {isGuest ? (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-600">
                Your uploaded resume (if any) is attached temporarily. Additional supporting documents can be uploaded after you sign in at submission.
              </div>
            ) : (
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 rounded-lg border border-slate-200 bg-slate-50 p-3.5">
              <select
                value={selectedDocType}
                onChange={(e) => {
                  setSelectedDocType(e.target.value);
                  setDocUploadError(null);
                }}
                aria-label="Document type"
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700"
              >
                <option value="resume">Resume / CV</option>
                <option value="certificate">Certificate / Training</option>
                <option value="license">License / Eligibility</option>
                <option value="transcript">Transcript / Diploma</option>
                <option value="portfolio">Portfolio</option>
                <option value="other">Other Supporting Document</option>
              </select>

              <label className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-100 cursor-pointer">
                {uploadingDoc ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Uploading...
                  </>
                ) : (
                  <>
                    <Upload className="w-4 h-4" />
                    Choose file to attach
                  </>
                )}
                <input
                  type="file"
                  accept=".pdf,.doc,.docx,.png,.jpg,.jpeg,.txt"
                  disabled={uploadingDoc}
                  onChange={handleUploadSupportingDoc}
                  className="hidden"
                />
              </label>
            </div>
            )}

            {docUploadError && (
              <div
                role="alert"
                className="rounded-lg border border-red-300 bg-red-50 p-3 text-xs sm:text-sm text-red-900 flex items-start gap-2"
              >
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-700" />
                <span>{docUploadError}</span>
              </div>
            )}

            {profile.documents.length === 0 ? (
              <p className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
                No documents attached yet. You can attach files above or continue to Review.
              </p>
            ) : (
              <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200">
                {profile.documents.map((doc, idx) => (
                  <li
                    key={`${doc.filename}-${idx}`}
                    className="flex items-center justify-between gap-3 px-4 py-3 text-sm"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <FileText className="w-4 h-4 text-slate-500 shrink-0" />
                      <div className="min-w-0">
                        <p className="font-medium text-slate-900 truncate">{doc.filename}</p>
                        <p className="text-xs text-slate-500 capitalize">{doc.type || 'document'}</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeDocument(idx)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-red-600 hover:text-red-700 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Remove
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {/* STEP 8: REVIEW */}
        {step === 8 && (
          <div className="space-y-4">
            <div>
              <h3 className="text-sm sm:text-base font-semibold text-slate-900">
                Review your details
              </h3>
              <p className="text-xs sm:text-sm text-slate-600">
                Check each section below. Click Edit on any section if you need to correct anything.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {/* 1. Personal */}
              <div className="rounded-lg border border-slate-200 p-4 space-y-1.5">
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-semibold text-slate-900">1. Personal & Contact</h4>
                  <button
                    type="button"
                    onClick={() => goToStep(1)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-900 underline"
                  >
                    <Edit3 className="w-3.5 h-3.5" /> Edit
                  </button>
                </div>
                <p className="text-sm text-slate-800">
                  {profile.personal_info.full_name || 'Name missing'}
                </p>
                <p className="text-xs text-slate-600 break-all">
                  {profile.account_email || accountEmail} ·{' '}
                  {profile.personal_info.phone || 'Phone missing'}
                </p>
                <p className="text-xs text-slate-600">
                  {profile.personal_info.location || 'Location missing'}
                </p>
              </div>

              {/* 2. Education */}
              <div className="rounded-lg border border-slate-200 p-4 space-y-1.5">
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-semibold text-slate-900">2. Education</h4>
                  <button
                    type="button"
                    onClick={() => goToStep(2)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-900 underline"
                  >
                    <Edit3 className="w-3.5 h-3.5" /> Edit
                  </button>
                </div>
                {profile.education_entries.length === 0 ? (
                  <p className="text-xs text-amber-800">No education listed</p>
                ) : (
                  profile.education_entries.slice(0, 3).map((e, i) => (
                    <p key={i} className="text-xs text-slate-700">
                      <span className="font-medium">{e.degree_or_course || e.level}</span> —{' '}
                      {e.institution}
                    </p>
                  ))
                )}
              </div>

              {/* 3. Work Experience */}
              <div className="rounded-lg border border-slate-200 p-4 space-y-1.5">
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-semibold text-slate-900">3. Work Experience</h4>
                  <button
                    type="button"
                    onClick={() => goToStep(3)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-900 underline"
                  >
                    <Edit3 className="w-3.5 h-3.5" /> Edit
                  </button>
                </div>
                {profile.work_experience_entries.length === 0 ? (
                  <p className="text-xs text-slate-500">None listed (entry-level / fresh graduate)</p>
                ) : (
                  profile.work_experience_entries.slice(0, 3).map((w, i) => (
                    <p key={i} className="text-xs text-slate-700">
                      <span className="font-medium">{w.job_title}</span> at {w.company}
                    </p>
                  ))
                )}
              </div>

              {/* 4 & 5. Skills & Certifications */}
              <div className="rounded-lg border border-slate-200 p-4 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-semibold text-slate-900">
                    4 & 5. Skills & Certifications
                  </h4>
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => goToStep(4)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-900 underline"
                    >
                      <Edit3 className="w-3.5 h-3.5" /> Skills
                    </button>
                    <button
                      type="button"
                      onClick={() => goToStep(5)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-900 underline"
                    >
                      <Edit3 className="w-3.5 h-3.5" /> Certs
                    </button>
                  </div>
                </div>
                <p className="text-xs text-slate-700">
                  <span className="text-slate-500">Skills: </span>
                  {profile.skills.length > 0
                    ? profile.skills.map((s) => s.name).join(', ')
                    : 'None listed'}
                </p>
                <p className="text-xs text-slate-700">
                  <span className="text-slate-500">Certifications/Trainings: </span>
                  {profile.certifications_trainings.length > 0
                    ? profile.certifications_trainings
                        .map((c) => c.name)
                        .filter(Boolean)
                        .join(', ')
                    : 'None listed'}
                </p>
              </div>

              {/* 6 & 7. Languages, Availability & Documents */}
              <div className="md:col-span-2 rounded-lg border border-slate-200 p-4 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-semibold text-slate-900">
                    6 & 7. Languages, Availability & Documents
                  </h4>
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => goToStep(6)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-900 underline"
                    >
                      <Edit3 className="w-3.5 h-3.5" /> Availability
                    </button>
                    <button
                      type="button"
                      onClick={() => goToStep(7)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-900 underline"
                    >
                      <Edit3 className="w-3.5 h-3.5" /> Documents
                    </button>
                  </div>
                </div>
                <p className="text-xs text-slate-700">
                  <span className="text-slate-500">Start: </span>
                  {profile.availability.start_availability || 'Not specified'} ·{' '}
                  <span className="text-slate-500">Setup: </span>
                  {profile.availability.work_setup || 'Not specified'} ·{' '}
                  <span className="text-slate-500">Languages: </span>
                  {profile.languages.length > 0
                    ? profile.languages
                        .map((l) => l.language)
                        .filter(Boolean)
                        .join(', ')
                    : 'Not specified'}
                </p>
                <p className="text-xs text-slate-700 break-words">
                  <span className="text-slate-500">Documents: </span>
                  {profile.documents.length > 0
                    ? profile.documents.map((d) => d.filename).join(', ')
                    : 'None'}
                </p>
              </div>
            </div>

            {/* Required Confirmation Checkbox */}
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={confirmedCorrect}
                  onChange={(e) => {
                    setConfirmedCorrect(e.target.checked);
                    setErrors((prev) => ({ ...prev, confirm: '' }));
                  }}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-500"
                />
                <span className="text-sm font-medium text-slate-900">
                  These details are correct.
                  <span className="block text-xs font-normal text-slate-600 mt-0.5">
                    Your structured profile is saved automatically so you can reuse it across
                    applications.
                  </span>
                </span>
              </label>
              {errors['confirm'] && (
                <p className="mt-2 text-xs font-medium text-red-600">{errors['confirm']}</p>
              )}
            </div>
          </div>
        )}

        {/* Footer Navigation: Back + Primary Action */}
        <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 sm:gap-3 pt-4 border-t border-slate-200">
          {step > 1 ? (
            <button
              type="button"
              onClick={() => goToStep(step - 1)}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 sm:px-4 py-2.5 sm:py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4 shrink-0" />
              <span>Back</span>
            </button>
          ) : (
            <div className="hidden sm:block" />
          )}

          <button
            type="button"
            disabled={submittingFinal}
            onClick={handleNext}
            className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3.5 sm:px-4 py-2.5 sm:py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60 transition-colors cursor-pointer"
          >
            {submittingFinal ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Saving...
              </>
            ) : step < 8 ? (
              <>
                Next: {STEPS[step].short}
                <ChevronRight className="w-4 h-4" />
              </>
            ) : (
              <>
                {finalButtonLabel}
                <ChevronRight className="w-4 h-4" />
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};

export default ApplicationFormWizard;
