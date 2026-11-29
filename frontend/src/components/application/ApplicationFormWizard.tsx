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
  WorkExperienceEntry,
  CertificationTrainingEntry,
  LanguageEntry,
} from '../../services/recruitmentFlowService';
import { ReminderTipsButton } from './ReminderModal';

const STEPS = [
  { id: 1, title: 'Personal & Contact', short: 'Personal', icon: User },
  { id: 2, title: 'Education', short: 'Education', icon: GraduationCap },
  { id: 3, title: 'Work Experience', short: 'Experience', icon: Briefcase },
  { id: 4, title: 'Skills', short: 'Skills', icon: Wrench },
  { id: 5, title: 'Certifications & Trainings', short: 'Certifications', icon: Award },
  { id: 6, title: 'Languages & Availability', short: 'Availability', icon: Globe },
  { id: 7, title: 'Documents', short: 'Documents', icon: Paperclip },
  { id: 8, title: 'Review & Confirm', short: 'Review', icon: CheckSquare },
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

interface ApplicationFormWizardProps {
  initialProfile?: ApplicantProfileData | null;
  accountEmail?: string;
  requiredDocuments?: string[];
  finalButtonLabel: string;
  submittingFinal?: boolean;
  onOpenTips?: () => void;
  onComplete: (profile: ApplicantProfileData) => void;
  onProfileChange?: (profile: ApplicantProfileData) => void;
}

const mergeProfile = (
  incoming?: Partial<ApplicantProfileData> | null,
  accountEmail?: string
): ApplicantProfileData => {
  const email = incoming?.account_email || accountEmail || '';
  return {
    ...EMPTY_PROFILE,
    ...incoming,
    account_email: email,
    personal_info: {
      ...EMPTY_PROFILE.personal_info,
      ...(incoming?.personal_info || {}),
      contact_email: incoming?.personal_info?.contact_email || email,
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
    field_sources: { ...(incoming?.field_sources || {}) },
    uncertain_fields: Array.isArray(incoming?.uncertain_fields) ? incoming!.uncertain_fields : [],
    saved_job_ids: Array.isArray(incoming?.saved_job_ids) ? incoming!.saved_job_ids : [],
    dismissed_tip_modals: { ...(incoming?.dismissed_tip_modals || {}) },
    draft_step: incoming?.draft_step || 1,
  };
};

export const ApplicationFormWizard: React.FC<ApplicationFormWizardProps> = ({
  initialProfile,
  accountEmail = '',
  requiredDocuments = [],
  finalButtonLabel,
  submittingFinal = false,
  onOpenTips,
  onComplete,
  onProfileChange,
}) => {
  const [profile, setProfile] = useState<ApplicantProfileData>(() =>
    mergeProfile(initialProfile, accountEmail)
  );
  const [step, setStep] = useState<number>(Math.min(8, Math.max(1, initialProfile?.draft_step || 1)));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [confirmedCorrect, setConfirmedCorrect] = useState(false);

  // Draft save status
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isMountedRef = useRef(true);

  // Resume upload & auto-fill state
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploadingResume, setUploadingResume] = useState(false);
  const [autofillFeedback, setAutofillFeedback] = useState<{
    type: 'success' | 'warning' | 'info';
    text: string;
  } | null>(null);
  const [pendingOverwriteFile, setPendingOverwriteFile] = useState<{
    file: File;
    skippedFields: string[];
  } | null>(null);
  const [inlineConsentSaving, setInlineConsentSaving] = useState(false);

  // Quick input states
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

  // Sync if initialProfile arrives asynchronously
  useEffect(() => {
    if (initialProfile) {
      const merged = mergeProfile(initialProfile, accountEmail);
      setProfile(merged);
      if (merged.draft_step && merged.draft_step >= 1 && merged.draft_step <= 8) {
        setStep(merged.draft_step);
      }
    }
  }, [initialProfile, accountEmail]);

  const storageKey = `mariwasa_app_draft_${profile.account_email || accountEmail || 'current'}`;

  const scheduleAutosave = useCallback(
    (nextProfile: ApplicantProfileData, nextStep: number) => {
      onProfileChange?.(nextProfile);
      try {
        localStorage.setItem(storageKey, JSON.stringify({ ...nextProfile, draft_step: nextStep }));
      } catch {
        // ignore storage quota errors
      }
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      setSaveState('saving');
      saveTimerRef.current = setTimeout(async () => {
        try {
          await recruitmentFlowService.saveMyProfile({
            personal_info: nextProfile.personal_info,
            education_entries: nextProfile.education_entries,
            work_experience_entries: nextProfile.work_experience_entries,
            skills: nextProfile.skills,
            certifications_trainings: nextProfile.certifications_trainings,
            languages: nextProfile.languages,
            availability: nextProfile.availability,
            expected_salary: nextProfile.expected_salary,
            documents: nextProfile.documents,
            field_sources: nextProfile.field_sources,
            uncertain_fields: nextProfile.uncertain_fields,
            draft_step: nextStep,
          });
          if (isMountedRef.current) setSaveState('saved');
        } catch {
          if (isMountedRef.current) setSaveState('idle');
        }
      }, 900);
    },
    [onProfileChange, storageKey]
  );

  const updateProfile = (updater: (prev: ApplicantProfileData) => ApplicantProfileData) => {
    setProfile((prev) => {
      const next = updater(prev);
      scheduleAutosave(next, step);
      return next;
    });
  };

  const markFieldTyped = (fieldKey: string) => (prev: ApplicantProfileData) => ({
    ...prev,
    field_sources: { ...prev.field_sources, [fieldKey]: 'typed' },
    uncertain_fields: prev.uncertain_fields.filter((f) => f !== fieldKey),
  });

  const isAutoFilled = (fieldKey: string) => profile.field_sources?.[fieldKey] === 'resume';
  const isUncertain = (fieldKey: string) => profile.uncertain_fields?.includes(fieldKey);

  const renderFieldBadge = (fieldKey: string) => {
    if (isUncertain(fieldKey)) {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 text-[11px] font-medium text-amber-800">
          <AlertTriangle className="w-3 h-3" />
          Please check or fill in
        </span>
      );
    }
    if (isAutoFilled(fieldKey)) {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
          <CheckCircle2 className="w-3 h-3" />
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
        : isUncertain(fieldKey)
        ? 'border-amber-400 bg-amber-50/40 focus:border-amber-500 focus:ring-amber-200'
        : 'border-slate-300 bg-white focus:border-[#D60041] focus:ring-rose-100'
    }`;

  // Consent toggle for resume auto-fill
  const handleToggleConsent = async (checked: boolean) => {
    setInlineConsentSaving(true);
    try {
      const res = await recruitmentFlowService.recordAIConsent(checked, 'v1');
      const merged = mergeProfile(res.data, accountEmail);
      setProfile(merged);
      onProfileChange?.(merged);
    } catch {
      toast.error('Could not save your consent choice. Please try again.');
    } finally {
      setInlineConsentSaving(false);
    }
  };

  const runResumeAutofill = async (file: File, overwriteTyped: boolean) => {
    setUploadingResume(true);
    setAutofillFeedback(null);
    setPendingOverwriteFile(null);
    try {
      // Save current typed state first so backend knows which fields were typed
      await recruitmentFlowService.saveMyProfile({
        personal_info: profile.personal_info,
        education_entries: profile.education_entries,
        work_experience_entries: profile.work_experience_entries,
        skills: profile.skills,
        certifications_trainings: profile.certifications_trainings,
        languages: profile.languages,
        availability: profile.availability,
        expected_salary: profile.expected_salary,
        field_sources: profile.field_sources,
      });

      const res = await recruitmentFlowService.autofillFromResume(file, overwriteTyped);
      const data = res.data;
      const merged = mergeProfile(data.profile, accountEmail);
      setProfile(merged);
      onProfileChange?.(merged);

      if (data.ok) {
        if (data.skipped_typed_fields && data.skipped_typed_fields.length > 0 && !overwriteTyped) {
          setPendingOverwriteFile({
            file,
            skippedFields: data.skipped_typed_fields,
          });
        }
        setAutofillFeedback({
          type: 'success',
          text:
            data.message ||
            'Your resume has been read. Auto-filled fields are marked "Filled from your resume" — please review them.',
        });
        toast.success('Resume details loaded into the form.');
      } else {
        setAutofillFeedback({
          type: 'warning',
          text:
            data.message ||
            'We could not read your resume automatically. Your file is saved and you can fill in the form manually below.',
        });
      }
    } catch (err: any) {
      const detail = err?.response?.data?.detail;
      setAutofillFeedback({
        type: 'warning',
        text:
          typeof detail === 'string' && !detail.includes('Traceback')
            ? detail
            : 'We could not read your resume right now. No problem — you can fill in your details manually below.',
      });
    } finally {
      setUploadingResume(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleResumeFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!profile.ai_consent_given) {
      toast.error('Please check the consent box above before uploading a resume for auto-fill.');
      e.target.value = '';
      return;
    }
    await runResumeAutofill(file, false);
  };

  // Step validation
  const validateStep = (targetStep: number): boolean => {
    const nextErrors: Record<string, string> = {};

    if (targetStep === 1) {
      if (!profile.personal_info.full_name.trim()) {
        nextErrors['personal_info.full_name'] = 'Please enter your full name.';
      }
      if (!profile.personal_info.phone.trim()) {
        nextErrors['personal_info.phone'] = 'Please enter a mobile or contact number.';
      }
      if (!profile.personal_info.location.trim()) {
        nextErrors['personal_info.location'] = 'Please enter your city or province.';
      }
    }

    if (targetStep === 2) {
      if (profile.education_entries.length === 0) {
        nextErrors['education_entries'] =
          'Please add at least one education entry (such as High School, Vocational, or College).';
      } else {
        profile.education_entries.forEach((ed, idx) => {
          if (!ed.level.trim()) {
            nextErrors[`education.${idx}.level`] = 'Select an education level.';
          }
          if (!ed.institution.trim()) {
            nextErrors[`education.${idx}.institution`] = 'Enter school or institution name.';
          }
        });
      }
    }

    if (targetStep === 3) {
      profile.work_experience_entries.forEach((exp, idx) => {
        if (!exp.job_title.trim()) {
          nextErrors[`work.${idx}.job_title`] = 'Enter your job title or role.';
        }
        if (!exp.company.trim()) {
          nextErrors[`work.${idx}.company`] = 'Enter the company or organization name.';
        }
      });
    }

    if (targetStep === 4) {
      if (profile.skills.length === 0) {
        nextErrors['skills'] = 'Please add at least one skill relevant to your work or training.';
      }
    }

    if (targetStep === 8) {
      if (!confirmedCorrect) {
        nextErrors['confirm'] = 'Please confirm that your details are correct before continuing.';
      }
    }

    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const goToStep = (nextStep: number) => {
    const clamped = Math.min(8, Math.max(1, nextStep));
    setErrors({});
    setStep(clamped);
    scheduleAutosave(profile, clamped);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleNext = () => {
    if (!validateStep(step)) {
      toast.error('Please fix the highlighted fields before moving on.');
      return;
    }
    if (step < 8) {
      goToStep(step + 1);
    } else {
      // Save immediately and invoke parent callback
      recruitmentFlowService
        .saveMyProfile({
          personal_info: profile.personal_info,
          education_entries: profile.education_entries,
          work_experience_entries: profile.work_experience_entries,
          skills: profile.skills,
          certifications_trainings: profile.certifications_trainings,
          languages: profile.languages,
          availability: profile.availability,
          expected_salary: profile.expected_salary,
          documents: profile.documents,
          field_sources: profile.field_sources,
          uncertain_fields: profile.uncertain_fields,
          draft_step: 8,
        })
        .catch(() => {});
      onComplete(profile);
    }
  };

  // Helpers for adding/removing list items
  const addEducation = () =>
    updateProfile((prev) => ({
      ...prev,
      field_sources: { ...prev.field_sources, education_entries: 'typed' },
      uncertain_fields: prev.uncertain_fields.filter((f) => f !== 'education_entries'),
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
      ...prev,
      field_sources: { ...prev.field_sources, education_entries: 'typed' },
      education_entries: prev.education_entries.map((item, i) =>
        i === idx ? { ...item, ...patch } : item
      ),
    }));

  const removeEducation = (idx: number) =>
    updateProfile((prev) => ({
      ...prev,
      education_entries: prev.education_entries.filter((_, i) => i !== idx),
    }));

  const addExperience = () =>
    updateProfile((prev) => ({
      ...prev,
      field_sources: { ...prev.field_sources, work_experience_entries: 'typed' },
      uncertain_fields: prev.uncertain_fields.filter((f) => f !== 'work_experience_entries'),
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
      ...prev,
      field_sources: { ...prev.field_sources, work_experience_entries: 'typed' },
      work_experience_entries: prev.work_experience_entries.map((item, i) =>
        i === idx ? { ...item, ...patch } : item
      ),
    }));

  const removeExperience = (idx: number) =>
    updateProfile((prev) => ({
      ...prev,
      work_experience_entries: prev.work_experience_entries.filter((_, i) => i !== idx),
    }));

  const addSkill = () => {
    const clean = newSkillName.trim();
    if (!clean) return;
    if (profile.skills.some((s) => s.name.toLowerCase() === clean.toLowerCase())) {
      toast('That skill is already listed.');
      setNewSkillName('');
      return;
    }
    updateProfile((prev) => ({
      ...prev,
      field_sources: { ...prev.field_sources, skills: 'typed' },
      uncertain_fields: prev.uncertain_fields.filter((f) => f !== 'skills'),
      skills: [...prev.skills, { name: clean, proficiency: newSkillLevel, years: null }],
    }));
    setNewSkillName('');
  };

  const removeSkill = (idx: number) =>
    updateProfile((prev) => ({
      ...prev,
      skills: prev.skills.filter((_, i) => i !== idx),
    }));

  const addCertification = () =>
    updateProfile((prev) => ({
      ...prev,
      field_sources: { ...prev.field_sources, certifications_trainings: 'typed' },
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
      ...prev,
      certifications_trainings: prev.certifications_trainings.map((item, i) =>
        i === idx ? { ...item, ...patch } : item
      ),
    }));

  const removeCertification = (idx: number) =>
    updateProfile((prev) => ({
      ...prev,
      certifications_trainings: prev.certifications_trainings.filter((_, i) => i !== idx),
    }));

  const addLanguage = () =>
    updateProfile((prev) => ({
      ...prev,
      languages: [...prev.languages, { language: '', proficiency: 'Fluent' }],
    }));

  const updateLanguage = (idx: number, patch: Partial<LanguageEntry>) =>
    updateProfile((prev) => ({
      ...prev,
      languages: prev.languages.map((item, i) => (i === idx ? { ...item, ...patch } : item)),
    }));

  const removeLanguage = (idx: number) =>
    updateProfile((prev) => ({
      ...prev,
      languages: prev.languages.filter((_, i) => i !== idx),
    }));

  const handleUploadSupportingDoc = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingDoc(true);
    try {
      const res = await recruitmentFlowService.uploadSupportingDocument(file, selectedDocType);
      const uploadedDoc = res.data?.document;
      const docs = res.data?.documents || (uploadedDoc ? [...profile.documents, uploadedDoc] : profile.documents);
      updateProfile((prev) => ({ ...prev, documents: docs }));
      toast.success(`Uploaded ${file.name}`);
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || 'Could not upload document. Please check file type and size.');
    } finally {
      setUploadingDoc(false);
      e.target.value = '';
    }
  };

  const removeDocument = (idx: number) =>
    updateProfile((prev) => ({
      ...prev,
      documents: prev.documents.filter((_, i) => i !== idx),
    }));

  const currentStepMeta = STEPS[step - 1];

  return (
    <div className="space-y-6">
      {/* Top Status & Stepper Card */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[#D60041]">
              Step {step} of {STEPS.length}
            </p>
            <h2 className="text-lg sm:text-xl font-bold text-slate-900">{currentStepMeta.title}</h2>
          </div>

          <div className="flex items-center gap-2.5">
            <span
              className="inline-flex items-center gap-1.5 text-xs text-slate-500"
              aria-live="polite"
            >
              {saveState === 'saving' && (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-400" />
                  Saving draft...
                </>
              )}
              {saveState === 'saved' && (
                <>
                  <Save className="w-3.5 h-3.5 text-emerald-600" />
                  Draft saved
                </>
              )}
            </span>
            {onOpenTips && <ReminderTipsButton onClick={onOpenTips} label="Tips" />}
          </div>
        </div>

        {/* Progress Bar (Mobile & Tablet) */}
        <div className="lg:hidden space-y-2">
          <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
            <div
              className="h-full rounded-full bg-[#D60041] transition-all duration-300"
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
                  className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                    active
                      ? 'bg-[#D60041] text-white'
                      : done
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {s.id}. {s.short}
                </button>
              );
            })}
          </div>
        </div>

        {/* Full 8-step horizontal stepper (Desktop 1024px+) */}
        <nav aria-label="Application steps" className="hidden lg:grid grid-cols-8 gap-2">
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
                className={`flex flex-col items-center gap-1.5 rounded-xl p-2 text-center border transition-all ${
                  active
                    ? 'border-[#D60041] bg-rose-50/70 text-[#D60041] shadow-xs'
                    : done
                    ? 'border-emerald-200 bg-emerald-50/50 text-emerald-800 hover:bg-emerald-50'
                    : 'border-slate-200 bg-white text-slate-500 hover:border-slate-300 hover:text-slate-700'
                }`}
              >
                <span
                  className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${
                    active
                      ? 'bg-[#D60041] text-white'
                      : done
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {done ? <CheckCircle2 className="w-4 h-4" /> : <Icon className="w-3.5 h-3.5" />}
                </span>
                <span className="text-[11px] font-semibold leading-tight">{s.short}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Main Step Content Card */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-xs space-y-6">
        {/* STEP 1: PERSONAL & CONTACT + OPTIONAL RESUME UPLOAD */}
        {step === 1 && (
          <div className="space-y-6">
            {/* Optional Resume Auto-Fill Box */}
            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/80 p-4 sm:p-5 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                      Optional
                    </span>
                    <h3 className="text-sm sm:text-base font-bold text-slate-900">
                      Upload your resume to fill in the form, or fill it in yourself.
                    </h3>
                  </div>
                  <p className="text-xs sm:text-sm text-slate-600 mt-1">
                    Supported formats: PDF or DOCX (up to 10 MB). Missing or unclear fields will be
                    left blank for you to review.
                  </p>
                </div>

                <div>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".pdf,.doc,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                    onChange={handleResumeFilePicked}
                    className="hidden"
                    id="optional-resume-upload"
                  />
                  <button
                    type="button"
                    disabled={uploadingResume || !profile.ai_consent_given}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 hover:border-[#D60041] hover:text-[#D60041] disabled:opacity-50 disabled:cursor-not-allowed transition-colors w-full sm:w-auto"
                  >
                    {uploadingResume ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin text-[#D60041]" />
                        Reading your resume...
                      </>
                    ) : (
                      <>
                        <Upload className="w-4 h-4" />
                        Upload resume (optional)
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* Consent Checkbox (required before sending resume to Gemini) */}
              <label className="flex items-start gap-2.5 rounded-lg bg-white border border-slate-200 p-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={!!profile.ai_consent_given}
                  disabled={inlineConsentSaving}
                  onChange={(e) => handleToggleConsent(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#D60041] focus:ring-[#D60041]"
                />
                <span className="text-xs text-slate-700 leading-relaxed">
                  I agree to let the system read my uploaded resume to pre-fill this application form.
                  {profile.ai_consent_at && (
                    <span className="ml-1.5 text-emerald-700 font-medium">(Consent recorded)</span>
                  )}
                </span>
              </label>

              {/* Loading Skeleton during extraction */}
              {uploadingResume && (
                <div className="rounded-lg bg-white border border-rose-100 p-4 space-y-2 animate-pulse">
                  <div className="h-3 w-48 bg-rose-100 rounded" />
                  <div className="h-3 w-full bg-slate-100 rounded" />
                  <div className="h-3 w-3/4 bg-slate-100 rounded" />
                </div>
              )}

              {/* Friendly Auto-fill Feedback */}
              {autofillFeedback && (
                <div
                  className={`rounded-lg border p-3 text-xs sm:text-sm flex items-start gap-2.5 ${
                    autofillFeedback.type === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-amber-50 border-amber-200 text-amber-900'
                  }`}
                >
                  {autofillFeedback.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  )}
                  <span>{autofillFeedback.text}</span>
                </div>
              )}

              {/* Prompt before overwriting typed fields */}
              {pendingOverwriteFile && (
                <div className="rounded-lg border border-blue-200 bg-blue-50 p-3.5 text-xs sm:text-sm text-blue-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="font-semibold">We kept details you already typed.</p>
                    <p className="text-blue-800 mt-0.5">
                      Some fields already had your entries, so we didn&apos;t replace them. Would
                      you like to keep what you typed or replace them with details from your resume?
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setPendingOverwriteFile(null)}
                      className="rounded-lg border border-blue-300 bg-white px-3 py-1.5 text-xs font-semibold text-blue-900 hover:bg-blue-100"
                    >
                      Keep what I typed
                    </button>
                    <button
                      type="button"
                      onClick={() => runResumeAutofill(pendingOverwriteFile.file, true)}
                      className="rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800"
                    >
                      Replace from resume
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Personal & Contact Form Fields */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label htmlFor="full-name" className="text-sm font-semibold text-slate-800">
                    Full Name <span className="text-[#D60041]">*</span>
                  </label>
                  {renderFieldBadge('personal_info.full_name')}
                </div>
                <input
                  id="full-name"
                  type="text"
                  value={profile.personal_info.full_name}
                  onChange={(e) =>
                    updateProfile((prev) => ({
                      ...markFieldTyped('personal_info.full_name')(prev),
                      personal_info: { ...prev.personal_info, full_name: e.target.value },
                    }))
                  }
                  placeholder="e.g., Juan Dela Cruz"
                  className={inputClass(
                    'personal_info.full_name',
                    !!errors['personal_info.full_name']
                  )}
                />
                {errors['personal_info.full_name'] && (
                  <p className="mt-1 text-xs text-red-600">{errors['personal_info.full_name']}</p>
                )}
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label htmlFor="account-email" className="text-sm font-semibold text-slate-800">
                    Login Account Email
                  </label>
                  <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                    <Lock className="w-3 h-3" /> Account email
                  </span>
                </div>
                <input
                  id="account-email"
                  type="email"
                  readOnly
                  value={profile.account_email || accountEmail}
                  className="w-full rounded-lg border border-slate-200 bg-slate-100 px-3 py-2 text-sm text-slate-600 cursor-not-allowed"
                />
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label htmlFor="phone" className="text-sm font-semibold text-slate-800">
                    Mobile / Contact Number <span className="text-[#D60041]">*</span>
                  </label>
                  {renderFieldBadge('personal_info.phone')}
                </div>
                <input
                  id="phone"
                  type="tel"
                  value={profile.personal_info.phone}
                  onChange={(e) =>
                    updateProfile((prev) => ({
                      ...markFieldTyped('personal_info.phone')(prev),
                      personal_info: { ...prev.personal_info, phone: e.target.value },
                    }))
                  }
                  placeholder="e.g., 0917 123 4567"
                  className={inputClass('personal_info.phone', !!errors['personal_info.phone'])}
                />
                {errors['personal_info.phone'] && (
                  <p className="mt-1 text-xs text-red-600">{errors['personal_info.phone']}</p>
                )}
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label htmlFor="location" className="text-sm font-semibold text-slate-800">
                    City / Province <span className="text-[#D60041]">*</span>
                  </label>
                  {renderFieldBadge('personal_info.location')}
                </div>
                <input
                  id="location"
                  type="text"
                  value={profile.personal_info.location}
                  onChange={(e) =>
                    updateProfile((prev) => ({
                      ...markFieldTyped('personal_info.location')(prev),
                      personal_info: { ...prev.personal_info, location: e.target.value },
                    }))
                  }
                  placeholder="e.g., Santo Tomas, Batangas"
                  className={inputClass(
                    'personal_info.location',
                    !!errors['personal_info.location']
                  )}
                />
                {errors['personal_info.location'] && (
                  <p className="mt-1 text-xs text-red-600">{errors['personal_info.location']}</p>
                )}
              </div>

              <div className="md:col-span-2">
                <label htmlFor="address" className="block text-sm font-semibold text-slate-800 mb-1">
                  Complete Address (optional)
                </label>
                <input
                  id="address"
                  type="text"
                  value={profile.personal_info.address}
                  onChange={(e) =>
                    updateProfile((prev) => ({
                      ...prev,
                      personal_info: { ...prev.personal_info, address: e.target.value },
                    }))
                  }
                  placeholder="House/Unit, Street, Barangay"
                  className={inputClass('personal_info.address')}
                />
              </div>

              <div className="md:col-span-2">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label htmlFor="summary" className="text-sm font-semibold text-slate-800">
                    Short Professional Summary (optional)
                  </label>
                  {renderFieldBadge('personal_info.summary')}
                </div>
                <textarea
                  id="summary"
                  rows={3}
                  value={profile.personal_info.summary}
                  onChange={(e) =>
                    updateProfile((prev) => ({
                      ...markFieldTyped('personal_info.summary')(prev),
                      personal_info: { ...prev.personal_info, summary: e.target.value },
                    }))
                  }
                  placeholder="Briefly describe your background, strengths, and career goals."
                  className={inputClass('personal_info.summary')}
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
                <h3 className="text-base font-bold text-slate-900">Educational Background</h3>
                <p className="text-xs sm:text-sm text-slate-600">
                  Add your highest education first, plus any vocational or college courses.
                </p>
              </div>
              <div className="flex items-center gap-2">
                {renderFieldBadge('education_entries')}
                <button
                  type="button"
                  onClick={addEducation}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm font-semibold text-slate-800 hover:border-[#D60041] hover:text-[#D60041]"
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
              <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center">
                <GraduationCap className="w-8 h-8 text-slate-400 mx-auto mb-2" />
                <p className="text-sm font-medium text-slate-700">No education entries added yet</p>
                <p className="text-xs text-slate-500 mt-1 mb-4">
                  Click the button below to add your school, course, and graduation year.
                </p>
                <button
                  type="button"
                  onClick={addEducation}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  <Plus className="w-4 h-4" /> Add first education entry
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                {profile.education_entries.map((ed, idx) => (
                  <div
                    key={idx}
                    className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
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
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Education Level <span className="text-[#D60041]">*</span>
                        </label>
                        <select
                          value={ed.level}
                          onChange={(e) => updateEducation(idx, { level: e.target.value })}
                          className={inputClass(
                            `education.${idx}.level`,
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
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          School / University <span className="text-[#D60041]">*</span>
                        </label>
                        <input
                          type="text"
                          value={ed.institution}
                          onChange={(e) => updateEducation(idx, { institution: e.target.value })}
                          placeholder="e.g., Batangas State University"
                          className={inputClass(
                            `education.${idx}.institution`,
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
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Degree / Course / Track
                        </label>
                        <input
                          type="text"
                          value={ed.degree_or_course}
                          onChange={(e) =>
                            updateEducation(idx, { degree_or_course: e.target.value })
                          }
                          placeholder="e.g., BS Industrial Engineering"
                          className={inputClass(`education.${idx}.degree`)}
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Field of Study / Major
                        </label>
                        <input
                          type="text"
                          value={ed.field_of_study}
                          onChange={(e) => updateEducation(idx, { field_of_study: e.target.value })}
                          placeholder="e.g., Manufacturing / Operations"
                          className={inputClass(`education.${idx}.field`)}
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            Start Year
                          </label>
                          <input
                            type="text"
                            value={ed.start_year}
                            onChange={(e) => updateEducation(idx, { start_year: e.target.value })}
                            placeholder="2019"
                            className={inputClass(`education.${idx}.start`)}
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            End / Graduation Year
                          </label>
                          <input
                            type="text"
                            disabled={ed.is_current}
                            value={ed.is_current ? 'Present' : ed.end_year}
                            onChange={(e) => updateEducation(idx, { end_year: e.target.value })}
                            placeholder="2023"
                            className={inputClass(`education.${idx}.end`)}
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
                            className="h-4 w-4 rounded border-slate-300 text-[#D60041]"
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
                <h3 className="text-base font-bold text-slate-900">Work Experience</h3>
                <p className="text-xs sm:text-sm text-slate-600">
                  Include full-time jobs, part-time roles, OJT, or internships. Fresh graduates with
                  no work history can leave this empty and continue.
                </p>
              </div>
              <div className="flex items-center gap-2">
                {renderFieldBadge('work_experience_entries')}
                <button
                  type="button"
                  onClick={addExperience}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm font-semibold text-slate-800 hover:border-[#D60041] hover:text-[#D60041]"
                >
                  <Plus className="w-4 h-4" /> Add experience
                </button>
              </div>
            </div>

            {profile.work_experience_entries.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center">
                <Briefcase className="w-8 h-8 text-slate-400 mx-auto mb-2" />
                <p className="text-sm font-medium text-slate-700">No work experience listed yet</p>
                <p className="text-xs text-slate-500 mt-1 mb-4">
                  Add past roles or OJT/internships, or click Next if you are a fresh graduate with
                  no prior work experience.
                </p>
                <button
                  type="button"
                  onClick={addExperience}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  <Plus className="w-4 h-4" /> Add work experience
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                {profile.work_experience_entries.map((exp, idx) => (
                  <div
                    key={idx}
                    className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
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
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Job Title <span className="text-[#D60041]">*</span>
                        </label>
                        <input
                          type="text"
                          value={exp.job_title}
                          onChange={(e) => updateExperience(idx, { job_title: e.target.value })}
                          placeholder="e.g., Production Supervisor"
                          className={inputClass(
                            `work.${idx}.job_title`,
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
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Company / Organization <span className="text-[#D60041]">*</span>
                        </label>
                        <input
                          type="text"
                          value={exp.company}
                          onChange={(e) => updateExperience(idx, { company: e.target.value })}
                          placeholder="e.g., ABC Manufacturing Corp."
                          className={inputClass(
                            `work.${idx}.company`,
                            !!errors[`work.${idx}.company`]
                          )}
                        />
                        {errors[`work.${idx}.company`] && (
                          <p className="mt-1 text-xs text-red-600">
                            {errors[`work.${idx}.company`]}
                          </p>
                        )}
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            Start Date
                          </label>
                          <input
                            type="text"
                            value={exp.start_date}
                            onChange={(e) => updateExperience(idx, { start_date: e.target.value })}
                            placeholder="YYYY-MM or 2022"
                            className={inputClass(`work.${idx}.start`)}
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            End Date
                          </label>
                          <input
                            type="text"
                            disabled={exp.is_current}
                            value={exp.is_current ? 'Present' : exp.end_date}
                            onChange={(e) => updateExperience(idx, { end_date: e.target.value })}
                            placeholder="YYYY-MM or 2025"
                            className={inputClass(`work.${idx}.end`)}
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
                            className="h-4 w-4 rounded border-slate-300 text-[#D60041]"
                          />
                          I currently work here
                        </label>
                      </div>

                      <div className="md:col-span-2">
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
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
                          placeholder="Supervised daily kiln line output&#10;Performed ISO 9001 quality inspections"
                          className={inputClass(`work.${idx}.resp`)}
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
                <h3 className="text-base font-bold text-slate-900">Skills & Tools</h3>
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
                className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#D60041] focus:outline-none focus:ring-2 focus:ring-rose-100"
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
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
              >
                <Plus className="w-4 h-4" /> Add
              </button>
            </div>

            {errors['skills'] && <p className="text-xs text-red-600">{errors['skills']}</p>}

            {profile.skills.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
                No skills added yet. Type a skill above and press Enter or click Add.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {profile.skills.map((sk, idx) => (
                  <span
                    key={`${sk.name}-${idx}`}
                    className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-sm text-slate-800"
                  >
                    <span className="font-medium">{sk.name}</span>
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
                <h3 className="text-base font-bold text-slate-900">
                  Certifications, Licenses & Trainings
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
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm font-semibold text-slate-800 hover:border-[#D60041] hover:text-[#D60041]"
                >
                  <Plus className="w-4 h-4" /> Add certification or training
                </button>
              </div>
            </div>

            {profile.certifications_trainings.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center">
                <Award className="w-8 h-8 text-slate-400 mx-auto mb-2" />
                <p className="text-sm font-medium text-slate-700">
                  No certifications or trainings added
                </p>
                <p className="text-xs text-slate-500 mt-1 mb-4">
                  Add any licenses or trainings you hold, or continue to the next step.
                </p>
                <button
                  type="button"
                  onClick={addCertification}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  <Plus className="w-4 h-4" /> Add entry
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                {profile.certifications_trainings.map((cert, idx) => (
                  <div
                    key={idx}
                    className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                        Entry #{idx + 1}
                      </span>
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
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Title / Certificate Name
                        </label>
                        <input
                          type="text"
                          value={cert.name}
                          onChange={(e) => updateCertification(idx, { name: e.target.value })}
                          placeholder="e.g., PRC Mechanical Engineer / TESDA NC II"
                          className={inputClass(`cert.${idx}.name`)}
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Issuing Organization
                        </label>
                        <input
                          type="text"
                          value={cert.issuer}
                          onChange={(e) => updateCertification(idx, { issuer: e.target.value })}
                          placeholder="e.g., PRC, TESDA, DOLE"
                          className={inputClass(`cert.${idx}.issuer`)}
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Type
                        </label>
                        <select
                          value={cert.kind || 'certification'}
                          onChange={(e) => updateCertification(idx, { kind: e.target.value })}
                          className={inputClass(`cert.${idx}.kind`)}
                        >
                          <option value="certification">Certification / License</option>
                          <option value="training">Training / Seminar</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Year Obtained
                        </label>
                        <input
                          type="text"
                          value={cert.year}
                          onChange={(e) => updateCertification(idx, { year: e.target.value })}
                          placeholder="e.g., 2024"
                          className={inputClass(`cert.${idx}.year`)}
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* STEP 6: LANGUAGES, AVAILABILITY & OPTIONAL SALARY */}
        {step === 6 && (
          <div className="space-y-6">
            {/* Languages */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-base font-bold text-slate-900">Languages</h3>
                  <p className="text-xs text-slate-600">Languages you speak or write.</p>
                </div>
                <button
                  type="button"
                  onClick={addLanguage}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:border-[#D60041] hover:text-[#D60041]"
                >
                  <Plus className="w-3.5 h-3.5" /> Add language
                </button>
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
                        placeholder="e.g., English, Tagalog"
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

            {/* Availability */}
            <div className="space-y-3">
              <h3 className="text-base font-bold text-slate-900">Availability</h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    When can you start?
                  </label>
                  <select
                    value={profile.availability.start_availability}
                    onChange={(e) =>
                      updateProfile((prev) => ({
                        ...prev,
                        availability: { ...prev.availability, start_availability: e.target.value },
                      }))
                    }
                    className={inputClass('availability.start')}
                  >
                    <option value="">Select availability...</option>
                    <option value="Immediately">Immediately</option>
                    <option value="Within 2 weeks">Within 2 weeks</option>
                    <option value="Within 30 days">Within 30 days (1 month notice)</option>
                    <option value="More than 30 days">More than 30 days</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Preferred Work Setup
                  </label>
                  <select
                    value={profile.availability.work_setup}
                    onChange={(e) =>
                      updateProfile((prev) => ({
                        ...prev,
                        availability: { ...prev.availability, work_setup: e.target.value },
                      }))
                    }
                    className={inputClass('availability.setup')}
                  >
                    <option value="">Select work setup...</option>
                    <option value="Onsite">Onsite</option>
                    <option value="Hybrid">Hybrid</option>
                    <option value="Remote">Remote</option>
                    <option value="Open to any">Open to any setup</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Preferred Schedule (optional)
                  </label>
                  <input
                    type="text"
                    value={profile.availability.preferred_schedule}
                    onChange={(e) =>
                      updateProfile((prev) => ({
                        ...prev,
                        availability: { ...prev.availability, preferred_schedule: e.target.value },
                      }))
                    }
                    placeholder="e.g., Day shift / Open to shifting schedule"
                    className={inputClass('availability.schedule')}
                  />
                </div>

                <div className="flex items-end pb-2">
                  <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={!!profile.availability.willing_to_relocate}
                      onChange={(e) =>
                        updateProfile((prev) => ({
                          ...prev,
                          availability: {
                            ...prev.availability,
                            willing_to_relocate: e.target.checked,
                          },
                        }))
                      }
                      className="h-4 w-4 rounded border-slate-300 text-[#D60041]"
                    />
                    Willing to relocate or commute to workplace
                  </label>
                </div>
              </div>
            </div>

            <hr className="border-slate-200" />

            {/* Optional Expected Salary */}
            <div className="space-y-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">Expected Salary (Optional)</h3>
                <p className="text-xs text-slate-600">
                  Leave blank if you prefer to discuss this during the interview.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Minimum Monthly (PHP)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={profile.expected_salary?.min ?? ''}
                    onChange={(e) =>
                      updateProfile((prev) => ({
                        ...prev,
                        expected_salary: {
                          ...(prev.expected_salary || {
                            min: null,
                            max: null,
                            currency: 'PHP',
                            period: 'monthly',
                            negotiable: true,
                          }),
                          min: e.target.value ? Number(e.target.value) : null,
                        },
                      }))
                    }
                    placeholder="e.g., 25000"
                    className={inputClass('salary.min')}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Maximum Monthly (PHP)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={profile.expected_salary?.max ?? ''}
                    onChange={(e) =>
                      updateProfile((prev) => ({
                        ...prev,
                        expected_salary: {
                          ...(prev.expected_salary || {
                            min: null,
                            max: null,
                            currency: 'PHP',
                            period: 'monthly',
                            negotiable: true,
                          }),
                          max: e.target.value ? Number(e.target.value) : null,
                        },
                      }))
                    }
                    placeholder="e.g., 35000"
                    className={inputClass('salary.max')}
                  />
                </div>
                <div className="pb-2">
                  <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={profile.expected_salary?.negotiable ?? true}
                      onChange={(e) =>
                        updateProfile((prev) => ({
                          ...prev,
                          expected_salary: {
                            ...(prev.expected_salary || {
                              min: null,
                              max: null,
                              currency: 'PHP',
                              period: 'monthly',
                              negotiable: true,
                            }),
                            negotiable: e.target.checked,
                          },
                        }))
                      }
                      className="h-4 w-4 rounded border-slate-300 text-[#D60041]"
                    />
                    Negotiable
                  </label>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* STEP 7: DOCUMENTS */}
        {step === 7 && (
          <div className="space-y-5">
            <div>
              <h3 className="text-base font-bold text-slate-900">Supporting Documents</h3>
              <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                Upload optional or job-requested files such as a resume, license, transcript, or
                portfolio (PDF, DOCX, JPG, PNG — up to 10 MB).
              </p>
            </div>

            {requiredDocuments.length > 0 && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
                <p className="text-xs font-bold uppercase tracking-wider text-amber-800 mb-1.5">
                  Documents requested for this position
                </p>
                <ul className="list-disc pl-5 text-sm text-amber-900 space-y-1">
                  {requiredDocuments.map((doc, idx) => (
                    <li key={idx}>{doc}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center rounded-xl border border-slate-200 bg-slate-50 p-4">
              <select
                value={selectedDocType}
                onChange={(e) => setSelectedDocType(e.target.value)}
                aria-label="Document type"
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800"
              >
                <option value="resume">Resume / CV</option>
                <option value="license">PRC License / Certificate</option>
                <option value="transcript">Transcript of Records / Diploma</option>
                <option value="portfolio">Portfolio / Work Sample</option>
                <option value="other">Other Supporting Document</option>
              </select>

              <label className="inline-flex items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 cursor-pointer">
                {uploadingDoc ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" /> Uploading...
                  </>
                ) : (
                  <>
                    <Upload className="w-4 h-4" /> Choose file to upload
                  </>
                )}
                <input
                  type="file"
                  disabled={uploadingDoc}
                  accept=".pdf,.doc,.docx,.jpg,.jpeg,.png"
                  onChange={handleUploadSupportingDoc}
                  className="hidden"
                />
              </label>
            </div>

            {profile.documents.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
                No documents attached yet. Uploading is optional unless requested by the position.
              </p>
            ) : (
              <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 overflow-hidden">
                {profile.documents.map((doc, idx) => (
                  <li
                    key={`${doc.filename}-${idx}`}
                    className="flex items-center justify-between gap-3 px-4 py-3 bg-white"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <FileText className="w-5 h-5 text-[#D60041] shrink-0" />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 truncate">
                          {doc.filename || 'Attached document'}
                        </p>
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

        {/* STEP 8: REVIEW & CONFIRM */}
        {step === 8 && (
          <div className="space-y-5">
            <div>
              <h3 className="text-base sm:text-lg font-bold text-slate-900">
                Review and correct your details
              </h3>
              <p className="text-xs sm:text-sm text-slate-600">
                Check each section below. Click Edit next to any section if you want to make
                changes — your progress is kept automatically.
              </p>
            </div>

            {profile.uncertain_fields.length > 0 && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs sm:text-sm text-amber-900 flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  Some fields were left blank or marked for review after reading your resume. Please
                  double-check the highlighted sections below.
                </span>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Section 1 */}
              <div className="rounded-xl border border-slate-200 p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-bold text-slate-900">1. Personal & Contact</h4>
                  <button
                    type="button"
                    onClick={() => goToStep(1)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#D60041] hover:underline"
                  >
                    <Edit3 className="w-3.5 h-3.5" /> Edit
                  </button>
                </div>
                <dl className="text-xs sm:text-sm space-y-1 text-slate-700">
                  <div>
                    <span className="text-slate-500">Full Name: </span>
                    <span className="font-medium">{profile.personal_info.full_name || '—'}</span>
                  </div>
                  <div>
                    <span className="text-slate-500">Account Email: </span>
                    <span className="font-medium">{profile.account_email || accountEmail}</span>
                  </div>
                  <div>
                    <span className="text-slate-500">Phone: </span>
                    <span className="font-medium">{profile.personal_info.phone || '—'}</span>
                  </div>
                  <div>
                    <span className="text-slate-500">Location: </span>
                    <span className="font-medium">{profile.personal_info.location || '—'}</span>
                  </div>
                </dl>
              </div>

              {/* Section 2 */}
              <div className="rounded-xl border border-slate-200 p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-bold text-slate-900">2. Education</h4>
                  <button
                    type="button"
                    onClick={() => goToStep(2)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#D60041] hover:underline"
                  >
                    <Edit3 className="w-3.5 h-3.5" /> Edit
                  </button>
                </div>
                {profile.education_entries.length === 0 ? (
                  <p className="text-xs text-slate-500">None listed</p>
                ) : (
                  <ul className="space-y-1.5 text-xs sm:text-sm text-slate-700">
                    {profile.education_entries.map((ed, i) => (
                      <li key={i}>
                        <span className="font-semibold">{ed.level}</span>
                        {ed.degree_or_course ? ` — ${ed.degree_or_course}` : ''}
                        {ed.institution ? `, ${ed.institution}` : ''}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Section 3 */}
              <div className="rounded-xl border border-slate-200 p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-bold text-slate-900">3. Work Experience</h4>
                  <button
                    type="button"
                    onClick={() => goToStep(3)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#D60041] hover:underline"
                  >
                    <Edit3 className="w-3.5 h-3.5" /> Edit
                  </button>
                </div>
                {profile.work_experience_entries.length === 0 ? (
                  <p className="text-xs text-slate-500">No work experience listed (Fresh graduate / Entry level)</p>
                ) : (
                  <ul className="space-y-1.5 text-xs sm:text-sm text-slate-700">
                    {profile.work_experience_entries.map((ex, i) => (
                      <li key={i}>
                        <span className="font-semibold">{ex.job_title}</span> at {ex.company}{' '}
                        <span className="text-slate-500">
                          ({ex.start_date || '?'} – {ex.is_current ? 'Present' : ex.end_date || '?'})
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Section 4 */}
              <div className="rounded-xl border border-slate-200 p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-bold text-slate-900">4. Skills</h4>
                  <button
                    type="button"
                    onClick={() => goToStep(4)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#D60041] hover:underline"
                  >
                    <Edit3 className="w-3.5 h-3.5" /> Edit
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {profile.skills.length === 0 ? (
                    <span className="text-xs text-slate-500">None listed</span>
                  ) : (
                    profile.skills.map((sk, i) => (
                      <span
                        key={i}
                        className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700"
                      >
                        {sk.name}
                      </span>
                    ))
                  )}
                </div>
              </div>

              {/* Section 5 */}
              <div className="rounded-xl border border-slate-200 p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-bold text-slate-900">
                    5. Certifications & Trainings
                  </h4>
                  <button
                    type="button"
                    onClick={() => goToStep(5)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#D60041] hover:underline"
                  >
                    <Edit3 className="w-3.5 h-3.5" /> Edit
                  </button>
                </div>
                {profile.certifications_trainings.length === 0 ? (
                  <p className="text-xs text-slate-500">None listed</p>
                ) : (
                  <ul className="space-y-1 text-xs sm:text-sm text-slate-700">
                    {profile.certifications_trainings.map((c, i) => (
                      <li key={i}>
                        <span className="font-medium">{c.name}</span>
                        {c.issuer ? ` (${c.issuer})` : ''}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Section 6 & 7 */}
              <div className="rounded-xl border border-slate-200 p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-bold text-slate-900">
                    6 & 7. Availability & Documents
                  </h4>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => goToStep(6)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#D60041] hover:underline"
                    >
                      <Edit3 className="w-3.5 h-3.5" /> Availability
                    </button>
                    <button
                      type="button"
                      onClick={() => goToStep(7)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#D60041] hover:underline"
                    >
                      <Edit3 className="w-3.5 h-3.5" /> Docs
                    </button>
                  </div>
                </div>
                <p className="text-xs sm:text-sm text-slate-700">
                  <span className="text-slate-500">Start: </span>
                  {profile.availability.start_availability || 'Not specified'} ·{' '}
                  <span className="text-slate-500">Setup: </span>
                  {profile.availability.work_setup || 'Not specified'}
                </p>
                <p className="text-xs sm:text-sm text-slate-700">
                  <span className="text-slate-500">Languages: </span>
                  {profile.languages.length > 0
                    ? profile.languages.map((l) => l.language).filter(Boolean).join(', ')
                    : 'Not specified'}
                </p>
                <p className="text-xs sm:text-sm text-slate-700">
                  <span className="text-slate-500">Attached Documents: </span>
                  {profile.documents.length > 0
                    ? profile.documents.map((d) => d.filename).join(', ')
                    : 'None'}
                </p>
              </div>
            </div>

            {/* Required Confirmation Checkbox */}
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={confirmedCorrect}
                  onChange={(e) => {
                    setConfirmedCorrect(e.target.checked);
                    setErrors((prev) => ({ ...prev, confirm: '' }));
                  }}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#D60041] focus:ring-[#D60041]"
                />
                <span className="text-sm font-semibold text-slate-900">
                  These details are correct.
                  <span className="block text-xs font-normal text-slate-600 mt-0.5">
                    Your profile will also be saved so you don&apos;t need to re-type it for future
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

        {/* Footer Navigation: Back + One Clear Primary Action */}
        <div className="flex items-center justify-between gap-3 pt-4 border-t border-slate-100">
          {step > 1 ? (
            <button
              type="button"
              onClick={() => goToStep(step - 1)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
              Back
            </button>
          ) : (
            <div />
          )}

          <button
            type="button"
            disabled={submittingFinal}
            onClick={handleNext}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#D60041] px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-[#b80037] disabled:opacity-60 transition-colors"
          >
            {submittingFinal ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Processing...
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
