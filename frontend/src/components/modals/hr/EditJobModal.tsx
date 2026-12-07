import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Helmet } from 'react-helmet-async';
import {
  X,
  Briefcase,
  MapPin,
  Building2,
  Wallet,
  ListChecks,
  FileText,
  Loader2,
  Check,
  CheckCircle2,
  AlertCircle,
  ChevronRight,
  ChevronLeft,
  Trophy,
  Target,
  Sparkles,
  GraduationCap,
  Award,
  Sliders,
  Lock,
} from 'lucide-react';

import {
  useUpdateJobMutation,
  useRecalculateJobScoresMutation,
  useGetMatchingConfigQuery,
} from '../../../redux/api/apiSlice';
import { useAppSelector } from '../../../redux/store';
import api from '../../../services/api';
import { Job, JobScoringWeights, DEFAULT_JOB_SCORING_WEIGHTS } from '../../../types';
import { cleanRequirementInput } from '../../../utils/criterionStatus';
import JobScoringWeightsEditor, {
  isWeightsBalanced,
  areWeightsEqual,
} from './JobScoringWeightsEditor';
import GoogleFormAssessmentSetup from '../../hr/jobManagement/GoogleFormAssessmentSetup';
import JobFinalScoreWeightsEditor from '../../hr/jobManagement/JobFinalScoreWeightsEditor';
import { validateGoogleFormResponderLink } from '../../../utils/googleFormsAssessmentHelpers';
import {
  DEFAULT_FINAL_PERFORMANCE_WEIGHTS,
  FinalPerformanceWeights,
  validateFinalPerformanceWeights,
} from '../../../utils/phase7Helpers';
import { SelectWithOther, MultiSelectDropdownWithOther } from '../../common/SelectWithOther';
import {
  COMMON_JOB_TITLES,
  JOB_DEPARTMENTS,
  JOB_WORK_LOCATIONS,
  SALARY_RANGE_OPTIONS,
  SKILL_OPTIONS,
  JOB_EDUCATION_REQUIREMENTS,
  JOB_EXPERIENCE_REQUIREMENTS,
  CERTIFICATION_OPTIONS,
} from '../../../data/formOptions';
import { useDrawerScrollLock, useDrawerTransition } from '../../../hooks/useDrawerScrollLock';

interface EditJobModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: (result: any) => void;
  jobData: Job | null;
}

interface EditFormDataState {
  job_id: string;
  job_title: string;
  department: string;
  location: string;
  job_type: string;
  salary_range: string;
  description: string;
  skills_requirements: string;
  education_requirements: string;
  experience_requirements: string;
  certifications_requirements: string;
  eligibility_threshold: string;
  duration_mode: 'none' | 'datetime' | 'days';
  closing_at: string;
  close_after_days: string;
  max_applications: string;
  close_non_shortlisted_action: 'not_selected' | 'keep';
  assessment_form_url: string;
  assessment_form_id: string;
  assessment_prefill_entry: string;
  assessment_deadline_days: string;
  assessment_instructions: string;
  assessment_auto_send: boolean;
  require_resume_upload: boolean;
  use_custom_final_weights: boolean;
  final_score_weights: FinalPerformanceWeights;
  is_active: boolean;
  scoring_weights: JobScoringWeights;
}

const STEP_META = [
  { step: 1, title: 'General Info', hint: 'Title, department & type' },
  { step: 2, title: 'Logistics & Rules', hint: 'Location, pay & intake' },
  { step: 3, title: 'Requirements', hint: 'Description & criteria' },
  { step: 4, title: 'Scoring Weights', hint: 'AI & HR evaluation' },
] as const;

const toLocalDateTimeInput = (iso?: string | null): string => {
  if (!iso) return '';
  const trimmed = String(iso).trim();
  if (!trimmed) return '';
  // Backend stores timestamps in UTC; if a legacy string lacks a timezone suffix,
  // treat it as UTC so local datetime-local inputs never drift backwards on save.
  const normalized =
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(trimmed) && !/(Z|[+-]\d{2}:?\d{2})$/i.test(trimmed)
      ? `${trimmed}Z`
      : trimmed;
  const dt = new Date(normalized);
  if (Number.isNaN(dt.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
};

const EditJobModal: React.FC<EditJobModalProps> = ({ isOpen, onClose, onSuccess, jobData }) => {
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const scrollBodyRef = useRef<HTMLDivElement | null>(null);

  const role = useAppSelector((state) => state.auth.role);
  const isHR = String(role || '').toUpperCase() === 'HR';
  const totalSteps = 4;
  const { data: matchingConfig } = useGetMatchingConfigQuery(undefined, {
    skip: !isOpen || !isHR,
  });
  const globalDefaultWeights: JobScoringWeights = {
    skills_weight:
      matchingConfig?.weights?.skills_weight ?? DEFAULT_JOB_SCORING_WEIGHTS.skills_weight,
    experience_weight:
      matchingConfig?.weights?.experience_weight ?? DEFAULT_JOB_SCORING_WEIGHTS.experience_weight,
    education_weight:
      matchingConfig?.weights?.education_weight ?? DEFAULT_JOB_SCORING_WEIGHTS.education_weight,
    certifications_weight:
      matchingConfig?.weights?.certifications_weight ??
      DEFAULT_JOB_SCORING_WEIGHTS.certifications_weight,
    completeness_weight:
      matchingConfig?.weights?.completeness_weight ??
      DEFAULT_JOB_SCORING_WEIGHTS.completeness_weight,
  };

  const [updateJob, { isLoading: isUpdating }] = useUpdateJobMutation();
  const [recalculateJobScores, { isLoading: isRecalculating }] = useRecalculateJobScoresMutation();
  const [currentStep, setCurrentStep] = useState<number>(1);
  const [status, setStatus] = useState<{ type: 'success' | 'error' | null; message: string }>({
    type: null,
    message: '',
  });
  const [showRescoreConfirm, setShowRescoreConfirm] = useState<boolean>(false);
  const [rescoreProgress, setRescoreProgress] = useState<{
    percent: number;
    label: string;
  } | null>(null);
  const [formData, setFormData] = useState<EditFormDataState>({
    job_id: '',
    job_title: '',
    department: 'Human Resources',
    location: '',
    job_type: 'Full-Time',
    salary_range: '',
    description: '',
    skills_requirements: '',
    education_requirements: '',
    experience_requirements: '',
    certifications_requirements: '',
    eligibility_threshold: '',
    duration_mode: 'none',
    closing_at: '',
    close_after_days: '',
    max_applications: '',
    close_non_shortlisted_action: 'not_selected',
    assessment_form_url: '',
    assessment_form_id: '',
    assessment_prefill_entry: '',
    assessment_deadline_days: '3',
    assessment_instructions: '',
    assessment_auto_send: false,
    require_resume_upload: false,
    use_custom_final_weights: false,
    final_score_weights: { ...DEFAULT_FINAL_PERFORMANCE_WEIGHTS },
    is_active: true,
    scoring_weights: { ...DEFAULT_JOB_SCORING_WEIGHTS },
  });

  const [errors, setErrors] = useState<Record<string, string | null>>({});

  const [prevJobData, setPrevJobData] = useState<Job | null>(null);
  const [prevIsOpen, setPrevIsOpen] = useState<boolean>(isOpen);

  if (isOpen !== prevIsOpen || (isOpen && jobData !== prevJobData)) {
    setPrevIsOpen(isOpen);
    setPrevJobData(jobData);
    if (isOpen && jobData) {
      const hasCloseDt = Boolean(jobData.closing_at);
      const hasCloseDays =
        jobData.close_after_days !== undefined && jobData.close_after_days !== null;
      setFormData({
        job_id: String(jobData.job_id || ''),
        job_title: jobData.job_title || jobData.title || '',
        department: jobData.department || 'Human Resources',
        location: jobData.location || '',
        job_type: jobData.job_type || 'Full-Time',
        salary_range: jobData.salary_range || '',
        description: jobData.description || '',
        skills_requirements: Array.isArray(jobData.skills_requirements)
          ? jobData.skills_requirements.join(', ')
          : cleanRequirementInput(jobData.skills_requirements),
        education_requirements: cleanRequirementInput(jobData.education_requirements),
        experience_requirements: cleanRequirementInput(jobData.experience_requirements),
        certifications_requirements: cleanRequirementInput(jobData.certifications_requirements),
        eligibility_threshold:
          jobData.eligibility_threshold !== undefined && jobData.eligibility_threshold !== null
            ? String(jobData.eligibility_threshold)
            : '',
        duration_mode: hasCloseDt ? 'datetime' : hasCloseDays ? 'days' : 'none',
        closing_at: toLocalDateTimeInput(jobData.closing_at),
        close_after_days: hasCloseDays ? String(jobData.close_after_days) : '',
        max_applications:
          jobData.max_applications !== undefined && jobData.max_applications !== null
            ? String(jobData.max_applications)
            : '',
        close_non_shortlisted_action:
          jobData.close_non_shortlisted_action === 'keep' ? 'keep' : 'not_selected',
        assessment_form_url: jobData.assessment_form_url || '',
        assessment_form_id: jobData.assessment_form_id || '',
        assessment_prefill_entry: jobData.assessment_prefill_entry || '',
        assessment_deadline_days:
          jobData.assessment_deadline_days !== undefined &&
          jobData.assessment_deadline_days !== null
            ? String(jobData.assessment_deadline_days)
            : '3',
        assessment_instructions: jobData.assessment_instructions || '',
        assessment_auto_send: Boolean(jobData.assessment_auto_send),
        require_resume_upload: Boolean(jobData.require_resume_upload),
        use_custom_final_weights: Boolean(jobData.final_score_weights),
        final_score_weights: jobData.final_score_weights
          ? { ...jobData.final_score_weights }
          : { ...DEFAULT_FINAL_PERFORMANCE_WEIGHTS },
        is_active: jobData.is_active ?? true,
        scoring_weights: jobData.scoring_weights
          ? { ...jobData.scoring_weights }
          : { ...globalDefaultWeights },
      });
      setStatus({ type: null, message: '' });
      setCurrentStep(1);
      setErrors({});
      setShowRescoreConfirm(false);
      setRescoreProgress(null);
    }
  }

  const isBusy = isUpdating || isRecalculating;
  const { shouldRender, isVisible } = useDrawerTransition(isOpen, 300);

  const handleRequestClose = () => {
    if (isBusy) return;
    if (showRescoreConfirm) {
      setShowRescoreConfirm(false);
      return;
    }
    if (status.type === 'error') {
      setStatus({ type: null, message: '' });
      return;
    }
    if (status.type === 'success') return;
    onClose();
  };

  useDrawerScrollLock({
    isOpen,
    isRendered: shouldRender,
    backdropRef,
    onEscape: handleRequestClose,
  });

  useEffect(() => {
    if (isOpen && scrollBodyRef.current) {
      scrollBodyRef.current.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [currentStep, isOpen]);

  const validateStep = (step: number) => {
    const newErrors: Record<string, string | null> = {};
    if (step === 1) {
      if (!formData.job_title) newErrors.job_title = 'Job title is required';
      if (!formData.job_id) newErrors.job_id = 'Job ID is required';
    } else if (step === 2) {
      if (!formData.location) newErrors.location = 'Location is required';
      if (!formData.salary_range) newErrors.salary_range = 'Salary range is required';
      const jobStatusUpper = String(
        jobData?.status || (jobData?.is_active !== false ? 'ACTIVE' : 'CLOSED')
      ).toUpperCase();
      if (
        jobStatusUpper === 'ACTIVE' &&
        formData.duration_mode === 'datetime' &&
        formData.closing_at.trim() !== ''
      ) {
        const parsedClose = new Date(formData.closing_at);
        if (!Number.isNaN(parsedClose.getTime()) && parsedClose.getTime() <= Date.now()) {
          newErrors.closing_at =
            "Closing date & time must be in the future for an active job, or select 'No deadline'.";
        }
      }
      if (formData.assessment_form_url.trim()) {
        const linkCheck = validateGoogleFormResponderLink(formData.assessment_form_url);
        if (!linkCheck.valid) {
          newErrors.assessment_form_url = linkCheck.error || 'Invalid Google Form responder link.';
        }
      }
    } else if (step === 3) {
      if (!formData.description) newErrors.description = 'Description is required';
      if (!formData.skills_requirements) newErrors.skills_requirements = 'Skills are required';
    } else if (step === 4) {
      if (!isWeightsBalanced(formData.scoring_weights)) {
        newErrors.scoring_weights = 'Scoring weights must add up to 100%.';
      }
      if (formData.use_custom_final_weights) {
        const fwCheck = validateFinalPerformanceWeights(formData.final_score_weights);
        if (!fwCheck.valid) {
          newErrors.final_score_weights =
            fwCheck.error || 'Final performance weights must add up to 100%.';
        }
      }
    }
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const nextStep = () => {
    if (validateStep(currentStep)) {
      setCurrentStep((prev) => Math.min(prev + 1, totalSteps));
    }
  };

  const prevStep = () => {
    setCurrentStep((prev) => Math.max(prev - 1, 1));
  };

  const handleStepSelect = (targetStep: number) => {
    if (targetStep === currentStep || isBusy) return;
    if (targetStep < currentStep) {
      setCurrentStep(targetStep);
      return;
    }
    if (validateStep(currentStep)) {
      setCurrentStep(targetStep);
    }
  };

  const initialWeights: JobScoringWeights = jobData?.scoring_weights
    ? { ...jobData.scoring_weights }
    : { ...globalDefaultWeights };
  const weightsWereChanged = !areWeightsEqual(formData.scoring_weights, initialWeights);
  const existingApplicantsCount = jobData?.applicant_count ?? 0;

  const performSave = async (shouldRescoreExisting: boolean) => {
    setStatus({ type: null, message: '' });

    try {
      const parsedThreshold =
        formData.eligibility_threshold.trim() !== ''
          ? Math.max(0, Math.min(100, Number(formData.eligibility_threshold)))
          : null;
      const parsedCap =
        formData.max_applications.trim() !== ''
          ? Math.max(1, Math.floor(Number(formData.max_applications)))
          : null;
      const parsedDays =
        formData.duration_mode === 'days' && formData.close_after_days.trim() !== ''
          ? Math.max(1, Math.floor(Number(formData.close_after_days)))
          : null;
      const parsedClosingAt =
        formData.duration_mode === 'datetime' && formData.closing_at.trim() !== ''
          ? new Date(formData.closing_at).toISOString()
          : null;
      const linkCheck = validateGoogleFormResponderLink(formData.assessment_form_url);
      const parsedAssessDays =
        formData.assessment_deadline_days.trim() !== ''
          ? Math.max(1, Math.min(90, Math.floor(Number(formData.assessment_deadline_days))))
          : null;

      const body = {
        job_title: formData.job_title,
        department: formData.department,
        location: formData.location,
        job_type: formData.job_type,
        salary_range: formData.salary_range,
        description: formData.description,
        skills_requirements: cleanRequirementInput(formData.skills_requirements),
        education_requirements: cleanRequirementInput(formData.education_requirements),
        experience_requirements: cleanRequirementInput(formData.experience_requirements),
        certifications_requirements: cleanRequirementInput(formData.certifications_requirements),
        eligibility_threshold: Number.isFinite(parsedThreshold) ? parsedThreshold : null,
        closing_at: parsedClosingAt,
        close_after_days: Number.isFinite(parsedDays) ? parsedDays : null,
        max_applications: Number.isFinite(parsedCap) ? parsedCap : null,
        close_non_shortlisted_action: formData.close_non_shortlisted_action,
        assessment_form_url: linkCheck.normalizedUrl || null,
        assessment_form_id: formData.assessment_form_id.trim() || null,
        assessment_prefill_entry: formData.assessment_prefill_entry.trim() || null,
        assessment_deadline_days: Number.isFinite(parsedAssessDays) ? parsedAssessDays : null,
        assessment_instructions: formData.assessment_instructions.trim() || null,
        assessment_auto_send: Boolean(formData.assessment_auto_send),
        require_resume_upload: Boolean(formData.require_resume_upload),
        final_score_weights: formData.use_custom_final_weights
          ? formData.final_score_weights
          : null,
        scoring_weights: formData.scoring_weights,
      };
      const result = await updateJob({
        jobId: formData.job_id,
        body,
      }).unwrap();

      if (shouldRescoreExisting) {
        setRescoreProgress({ percent: 10, label: 'Starting score recalculation...' });
        const recalcRes = await recalculateJobScores(formData.job_id).unwrap();

        if (recalcRes?.task_id) {
          for (let attempt = 0; attempt < 30; attempt++) {
            await new Promise((r) => setTimeout(r, 1000));
            const taskRes = await api.get(`/admins/tasks/${recalcRes.task_id}`);
            const taskData = taskRes.data;
            if (taskData?.progress?.percent !== undefined) {
              setRescoreProgress({
                percent: taskData.progress.percent,
                label: `Updating ${taskData.progress.current} of ${taskData.progress.total} applications...`,
              });
            }
            if (
              taskData?.status === 'FAILURE' ||
              (taskData?.ready && taskData?.successful === false)
            ) {
              const errDetail =
                typeof taskData?.result === 'string' && taskData.result
                  ? taskData.result
                  : 'Score recalculation failed in background worker.';
              throw new Error(errDetail);
            }
            if (taskData?.ready) {
              setRescoreProgress({ percent: 100, label: 'All application scores updated!' });
              break;
            }
          }
        }
      }

      setShowRescoreConfirm(false);
      setRescoreProgress(null);
      setStatus({
        type: 'success',
        message: shouldRescoreExisting
          ? `Job updated and ${existingApplicantsCount} application score(s) recalculated.`
          : 'Job posting has been updated successfully.',
      });

      setTimeout(() => {
        if (onSuccess) onSuccess(result);
        onClose();
      }, 1500);
    } catch (err: any) {
      setShowRescoreConfirm(false);
      setRescoreProgress(null);
      const errorMessage = err?.data?.detail || 'An error occurred while updating the job.';
      setStatus({ type: 'error', message: errorMessage });
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (currentStep < totalSteps) {
      nextStep();
      return;
    }

    if (!validateStep(totalSteps)) return;

    if (weightsWereChanged && existingApplicantsCount > 0) {
      setShowRescoreConfirm(true);
      return;
    }

    await performSave(false);
  };

  if (!shouldRender || typeof document === 'undefined') {
    return null;
  }

  const inputClasses = (hasError?: boolean | string | null) =>
    `w-full px-3.5 py-2.5 bg-white border ${
      hasError
        ? 'border-rose-400 ring-2 ring-rose-100'
        : 'border-slate-200 hover:border-slate-300'
    } rounded-lg text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#D10043] focus:ring-2 focus:ring-[#D10043]/15 transition-all`;

  const labelClasses = 'flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-1.5';

  const activeStepMeta = STEP_META[currentStep - 1];

  return createPortal(
    <div
      className={`fixed inset-0 flex justify-end ${
        isVisible ? 'z-[61]' : 'z-[60] pointer-events-none'
      }`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-job-drawer-title"
    >
      {isOpen && (
        <Helmet>
          <title>Editing: {formData.job_title || 'Position'} | HR Portal</title>
        </Helmet>
      )}

      {/* Dimmed Backdrop */}
      <div
        ref={backdropRef}
        onClick={handleRequestClose}
        aria-hidden="true"
        className={`fixed inset-0 bg-slate-950/45 backdrop-blur-[2px] transition-opacity duration-300 ease-out ${
          isVisible ? 'opacity-100' : 'opacity-0'
        }`}
      />

      {/* Right-Side Slide-Over Drawer */}
      <aside
        className={`relative z-10 w-full max-w-[780px] bg-white h-full shadow-2xl border-l border-slate-200/90 flex flex-col overflow-hidden transform transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          isVisible ? 'translate-x-0' : 'translate-x-full'
        }`}
      >
        {/* Rescore Confirmation Overlay */}
        {showRescoreConfirm && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="rescore-confirm-title"
            className="absolute inset-0 z-[110] flex items-center justify-center p-5 bg-white/95 backdrop-blur-xs"
          >
            <div className="max-w-md w-full p-6 rounded-2xl bg-white border border-slate-200 shadow-xl space-y-4">
              <div className="flex items-start gap-3.5">
                <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200/80 text-amber-600 flex items-center justify-center shrink-0">
                  <AlertCircle size={20} />
                </div>
                <div>
                  <h3
                    id="rescore-confirm-title"
                    className="text-base font-semibold text-slate-900"
                  >
                    Update existing application scores?
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-600 mt-1 leading-relaxed">
                    This will recalculate match scores for{' '}
                    <strong className="text-slate-900">{existingApplicantsCount}</strong> existing
                    application{existingApplicantsCount === 1 ? '' : 's'} using the updated weights.
                  </p>
                </div>
              </div>

              <p className="text-xs text-slate-500 bg-slate-50 border border-slate-200/80 rounded-lg px-3 py-2">
                Application statuses and shortlist rosters will remain unchanged.
              </p>

              {rescoreProgress && (
                <div className="space-y-1.5 bg-slate-50 p-3.5 rounded-xl border border-slate-200/80">
                  <div className="flex justify-between text-xs font-semibold text-slate-700">
                    <span>{rescoreProgress.label}</span>
                    <span className="tabular-nums">{rescoreProgress.percent}%</span>
                  </div>
                  <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#D10043] transition-all duration-300"
                      style={{ width: `${rescoreProgress.percent}%` }}
                    />
                  </div>
                </div>
              )}

              <div className="flex flex-col gap-2 pt-1">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => performSave(true)}
                  className="w-full h-10 px-4 bg-[#D10043] hover:bg-[#b5003a] text-white rounded-lg text-xs sm:text-sm font-semibold transition-colors disabled:opacity-50 cursor-pointer flex items-center justify-center gap-2"
                >
                  {isBusy && <Loader2 size={15} className="animate-spin" />}
                  <span>Update scores now</span>
                </button>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => performSave(false)}
                  className="w-full h-10 px-4 bg-white border border-slate-200 hover:bg-slate-50 text-slate-800 rounded-lg text-xs sm:text-sm font-semibold transition-colors disabled:opacity-50 cursor-pointer"
                >
                  Apply to new applications only
                </button>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => setShowRescoreConfirm(false)}
                  className="w-full py-2 text-xs font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Save Status Overlay */}
        {status.type && (
          <div className="absolute inset-0 z-[100] flex items-center justify-center p-5 bg-white/95 backdrop-blur-xs">
            <div className="relative max-w-sm w-full p-7 rounded-2xl text-center bg-white shadow-xl border border-slate-200">
              {status.type === 'error' && (
                <button
                  type="button"
                  onClick={() => setStatus({ type: null, message: '' })}
                  aria-label="Dismiss error"
                  className="absolute top-3.5 right-3.5 w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  <X size={16} />
                </button>
              )}
              <div className="flex justify-center mb-4">
                <div
                  className={`w-12 h-12 rounded-xl flex items-center justify-center border ${
                    status.type === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-600'
                      : 'bg-rose-50 border-rose-200 text-rose-600'
                  }`}
                >
                  {status.type === 'success' ? (
                    <CheckCircle2 size={24} />
                  ) : (
                    <AlertCircle size={24} />
                  )}
                </div>
              </div>
              <h3 className="text-lg font-semibold text-slate-900 mb-1.5">
                {status.type === 'success' ? 'Position Updated' : 'Unable to Save Changes'}
              </h3>
              <p className="text-sm text-slate-600 leading-relaxed">{status.message}</p>
              {status.type === 'error' && (
                <button
                  type="button"
                  onClick={() => setStatus({ type: null, message: '' })}
                  className="mt-5 w-full h-10 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-semibold transition-colors cursor-pointer"
                >
                  Review Form
                </button>
              )}
            </div>
          </div>
        )}

        {/* Drawer Top Header */}
        <header className="shrink-0 px-6 py-4 border-b border-slate-200/80 bg-white flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200/80 text-[11px] font-mono font-semibold text-slate-700">
                {formData.job_id || 'JOB'}
              </span>
              <span className="text-[11px] font-medium text-slate-500">
                Step {currentStep} of {totalSteps} · {activeStepMeta.title}
              </span>
            </div>
            <h2
              id="edit-job-drawer-title"
              className="mt-1 text-lg sm:text-xl font-bold text-slate-950 tracking-tight truncate"
            >
              Edit Position{formData.job_title ? ` — ${formData.job_title}` : ''}
            </h2>
          </div>

          <button
            type="button"
            onClick={handleRequestClose}
            aria-label="Close edit position drawer"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors shrink-0 cursor-pointer"
          >
            <X size={18} />
          </button>
        </header>

        {/* Horizontal Interactive Stepper */}
        <div className="shrink-0 border-b border-slate-200/80 bg-slate-50/75">
          <nav
            aria-label="Edit position steps"
            className="px-6 py-3 grid grid-cols-2 sm:grid-cols-4 gap-2"
          >
            {STEP_META.map((item) => {
              const isCompleted = currentStep > item.step;
              const isActive = currentStep === item.step;
              return (
                <button
                  key={item.step}
                  type="button"
                  onClick={() => handleStepSelect(item.step)}
                  aria-current={isActive ? 'step' : undefined}
                  className={`flex items-center gap-2.5 px-3 py-2 rounded-lg border text-left transition-all cursor-pointer ${
                    isActive
                      ? 'bg-white border-[#D10043]/40 shadow-2xs ring-1 ring-[#D10043]/15'
                      : isCompleted
                        ? 'bg-white/70 border-slate-200/80 hover:bg-white hover:border-slate-300'
                        : 'bg-transparent border-transparent hover:bg-white/70 hover:border-slate-200/70'
                  }`}
                >
                  <span
                    className={`w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0 transition-colors ${
                      isCompleted
                        ? 'bg-[#D10043] text-white'
                        : isActive
                          ? 'bg-rose-50 text-[#D10043] border border-[#D10043]'
                          : 'bg-white text-slate-500 border border-slate-300'
                    }`}
                  >
                    {isCompleted ? <Check size={13} strokeWidth={2.5} /> : item.step}
                  </span>
                  <div className="min-w-0">
                    <p
                      className={`text-xs font-semibold truncate ${
                        isActive
                          ? 'text-slate-950'
                          : isCompleted
                            ? 'text-slate-800'
                            : 'text-slate-500'
                      }`}
                    >
                      {item.title}
                    </p>
                    <p className="text-[10px] text-slate-400 truncate hidden sm:block">
                      {item.hint}
                    </p>
                  </div>
                </button>
              );
            })}
          </nav>
          <div className="h-[2px] w-full bg-slate-200/70">
            <div
              className="h-full bg-[#D10043] transition-all duration-300 ease-out"
              style={{ width: `${(currentStep / totalSteps) * 100}%` }}
            />
          </div>
        </div>

        {/* Scrollable Form Body */}
        <div
          ref={scrollBodyRef}
          className="flex-1 overflow-y-auto overscroll-contain bg-[#F8FAFC] px-6 py-6"
        >
          <form
            id="edit-job-drawer-form"
            onSubmit={handleSubmit}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.target as HTMLElement).tagName !== 'TEXTAREA') {
                e.preventDefault();
                if (currentStep < totalSteps) {
                  nextStep();
                }
              }
            }}
            className="space-y-5"
          >
            {/* Step 1: General Info */}
            {currentStep === 1 && (
              <>
                <section className="rounded-xl bg-white border border-slate-200/85 p-5 shadow-2xs space-y-5">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">Role Identity</h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Core title, tracking reference, and department ownership for this opening.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="md:col-span-2">
                      <SelectWithOther
                        id="edit-job-title"
                        label={
                          <span className="inline-flex items-center gap-1.5">
                            <Briefcase size={13} className="text-slate-400" />
                            <span>Job Title</span>
                          </span>
                        }
                        labelClassName={labelClasses}
                        selectClassName={`${inputClasses(errors.job_title)} appearance-none pr-10 cursor-pointer`}
                        value={formData.job_title}
                        onChange={(val) => {
                          setFormData((prev) => ({ ...prev, job_title: val }));
                          setErrors((prev) => (prev.job_title ? { ...prev, job_title: null } : prev));
                        }}
                        options={COMMON_JOB_TITLES}
                        placeholder="Select a job title..."
                        otherPlaceholder="Enter custom job title..."
                        required
                        error={errors.job_title}
                      />
                    </div>

                    <div>
                      <label htmlFor="edit-job-id" className={labelClasses}>
                        <Lock size={13} className="text-slate-400" />
                        <span>Job ID</span>
                        <span className="ml-auto text-[10px] font-medium text-slate-400">
                          Read-only
                        </span>
                      </label>
                      <input
                        id="edit-job-id"
                        disabled
                        type="text"
                        className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-lg text-sm font-mono font-medium text-slate-500 cursor-not-allowed"
                        value={formData.job_id}
                      />
                    </div>

                    <div>
                      <SelectWithOther
                        id="edit-job-department"
                        label={
                          <span className="inline-flex items-center gap-1.5">
                            <Building2 size={13} className="text-slate-400" />
                            <span>Department</span>
                          </span>
                        }
                        labelClassName={labelClasses}
                        selectClassName={`${inputClasses()} appearance-none pr-10 cursor-pointer`}
                        value={formData.department}
                        onChange={(val) => setFormData((prev) => ({ ...prev, department: val }))}
                        options={JOB_DEPARTMENTS}
                        allowEmpty={false}
                        otherPlaceholder="Enter custom department..."
                      />
                    </div>
                  </div>
                </section>

                <section className="rounded-xl bg-white border border-slate-200/85 p-5 shadow-2xs space-y-3.5">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">Employment Type</h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Choose the contract classification displayed on the Careers Portal.
                    </p>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    {['Full-Time', 'Part-Time', 'Contract', 'Freelance', 'Internship'].map(
                      (type) => {
                        const selected = formData.job_type === type;
                        return (
                          <button
                            key={type}
                            type="button"
                            onClick={() => setFormData((prev) => ({ ...prev, job_type: type }))}
                            className={`h-10 px-3.5 rounded-lg text-xs font-semibold transition-all border cursor-pointer ${
                              selected
                                ? 'bg-[#D10043] border-[#D10043] text-white shadow-xs'
                                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50 hover:border-slate-300'
                            }`}
                          >
                            {type}
                          </button>
                        );
                      }
                    )}
                  </div>
                </section>
              </>
            )}

            {/* Step 2: Logistics, Rules & Assessment */}
            {currentStep === 2 && (
              <>
                <section className="rounded-xl bg-white border border-slate-200/85 p-5 shadow-2xs space-y-4">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      Location &amp; Compensation
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Work setup location and monthly salary bracket in PHP.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 gap-4">
                    <SelectWithOther
                      id="edit-job-location"
                      label={
                        <span className="inline-flex items-center gap-1.5">
                          <MapPin size={13} className="text-slate-400" />
                          <span>Work Location</span>
                        </span>
                      }
                      labelClassName={labelClasses}
                      selectClassName={`${inputClasses(errors.location)} appearance-none pr-10 cursor-pointer`}
                      value={formData.location}
                      onChange={(val) => {
                        setFormData((prev) => ({ ...prev, location: val }));
                        setErrors((prev) => (prev.location ? { ...prev, location: null } : prev));
                      }}
                      options={JOB_WORK_LOCATIONS}
                      placeholder="Select work location..."
                      otherPlaceholder="e.g. Sto. Tomas, Batangas (On-site)"
                      required
                      error={errors.location}
                    />

                    <SelectWithOther
                      id="edit-job-salary"
                      label={
                        <span className="inline-flex items-center gap-1.5">
                          <Wallet size={13} className="text-slate-400" />
                          <span>Salary Range (Monthly PHP)</span>
                        </span>
                      }
                      labelClassName={labelClasses}
                      selectClassName={`${inputClasses(errors.salary_range)} appearance-none pr-10 cursor-pointer`}
                      value={formData.salary_range}
                      onChange={(val) => {
                        setFormData((prev) => ({ ...prev, salary_range: val }));
                        setErrors((prev) =>
                          prev.salary_range ? { ...prev, salary_range: null } : prev
                        );
                      }}
                      options={SALARY_RANGE_OPTIONS}
                      placeholder="Select monthly salary bracket..."
                      otherPlaceholder="e.g. ₱50,000 - ₱80,000"
                      required
                      error={errors.salary_range}
                    />
                  </div>
                </section>

                {/* Automatic Closing Rules */}
                <section className="rounded-xl bg-white border border-slate-200/85 p-5 shadow-2xs space-y-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900">
                        Automatic Closing Rules
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Extend the closing deadline, adjust the application cap, or clear either rule at any time.
                      </p>
                    </div>
                    <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-slate-100 text-slate-500 shrink-0">
                      Optional
                    </span>
                  </div>

                  <div className="space-y-2.5">
                    <label className="block text-xs font-semibold text-slate-700">
                      Close by duration
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      {[
                        { id: 'none', label: 'No deadline' },
                        { id: 'datetime', label: 'Closing date & time' },
                        { id: 'days', label: 'Close after N days' },
                      ].map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() =>
                            setFormData((prev) => ({
                              ...prev,
                              duration_mode: opt.id as 'none' | 'datetime' | 'days',
                            }))
                          }
                          className={`h-9 px-3 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                            formData.duration_mode === opt.id
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>

                    {formData.duration_mode === 'datetime' && (
                      <div>
                        <input
                          type="datetime-local"
                          className={inputClasses(errors.closing_at)}
                          value={formData.closing_at}
                          onChange={(e) => {
                            setFormData((prev) => ({ ...prev, closing_at: e.target.value }));
                            if (errors.closing_at) {
                              setErrors((prev) => ({ ...prev, closing_at: null }));
                            }
                          }}
                        />
                        {errors.closing_at && (
                          <p className="mt-1 text-xs font-medium text-rose-600">{errors.closing_at}</p>
                        )}
                      </div>
                    )}
                    {formData.duration_mode === 'days' && (
                      <input
                        type="number"
                        min={1}
                        placeholder="Number of days from posting (e.g. 14)"
                        className={inputClasses()}
                        value={formData.close_after_days}
                        onChange={(e) =>
                          setFormData((prev) => ({ ...prev, close_after_days: e.target.value }))
                        }
                      />
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className={labelClasses}>Close after N submitted applications</label>
                      <input
                        type="number"
                        min={1}
                        placeholder="Leave blank for no cap"
                        className={inputClasses()}
                        value={formData.max_applications}
                        onChange={(e) =>
                          setFormData((prev) => ({ ...prev, max_applications: e.target.value }))
                        }
                      />
                      <p className="mt-1 text-[11px] text-slate-500">
                        Counts submitted applications, excluding withdrawn.
                      </p>
                    </div>

                    <div>
                      <label className={labelClasses}>Non-shortlisted applications on close</label>
                      <select
                        className={inputClasses()}
                        value={formData.close_non_shortlisted_action}
                        onChange={(e) =>
                          setFormData((prev) => ({
                            ...prev,
                            close_non_shortlisted_action: e.target.value as
                              | 'not_selected'
                              | 'keep',
                          }))
                        }
                      >
                        <option value="not_selected">
                          Mark as Not Selected (&quot;Position closed&quot;)
                        </option>
                        <option value="keep">Keep for HR screening</option>
                      </select>
                    </div>
                  </div>
                </section>

                {/* Applicant Submission & Assessment */}
                <section className="rounded-xl bg-white border border-slate-200/85 p-5 shadow-2xs space-y-4">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      Applicant Intake &amp; Assessment
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Control resume upload requirements and optional Google Form screening tests.
                    </p>
                  </div>

                  <div className="p-4 rounded-xl border border-slate-200/90 bg-slate-50/70 flex items-center justify-between gap-4">
                    <div>
                      <p className="text-xs font-semibold text-slate-900">
                        Require resume/CV upload
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                        Applicants must upload a valid resume or CV before moving past Step 1 or submitting.
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={formData.require_resume_upload}
                      aria-label="Require resume/CV upload"
                      onClick={() =>
                        setFormData((prev) => ({
                          ...prev,
                          require_resume_upload: !prev.require_resume_upload,
                        }))
                      }
                      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-[#D10043]/30 ${
                        formData.require_resume_upload ? 'bg-[#D10043]' : 'bg-slate-300'
                      }`}
                    >
                      <span
                        className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-xs ring-0 transition duration-200 ${
                          formData.require_resume_upload ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

                  <GoogleFormAssessmentSetup
                    values={{
                      assessment_form_url: formData.assessment_form_url,
                      assessment_form_id: formData.assessment_form_id,
                      assessment_prefill_entry: formData.assessment_prefill_entry,
                      assessment_deadline_days: formData.assessment_deadline_days,
                      assessment_instructions: formData.assessment_instructions,
                      assessment_auto_send: formData.assessment_auto_send,
                    }}
                    onChange={(patch) => {
                      setFormData((prev) => ({ ...prev, ...patch }));
                      if (patch.assessment_form_url !== undefined && errors.assessment_form_url) {
                        setErrors((prev) => ({ ...prev, assessment_form_url: null }));
                      }
                    }}
                    error={errors.assessment_form_url}
                  />
                </section>
              </>
            )}

            {/* Step 3: Requirements */}
            {currentStep === 3 && (
              <>
                <section className="rounded-xl bg-white border border-slate-200/85 p-5 shadow-2xs space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900">
                        Position Description
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Summarize the role scope, daily responsibilities, and team context.
                      </p>
                    </div>
                    <span className="text-[11px] font-medium text-slate-400 tabular-nums">
                      {formData.description.length} chars
                    </span>
                  </div>

                  <div>
                    <label htmlFor="edit-job-description" className={labelClasses}>
                      <FileText size={13} className="text-slate-400" />
                      <span>Description</span>
                    </label>
                    <textarea
                      id="edit-job-description"
                      autoFocus
                      required
                      rows={5}
                      placeholder="Describe the role, responsibilities, and team environment..."
                      className={`${inputClasses(errors.description)} resize-y min-h-[120px] leading-relaxed`}
                      value={formData.description}
                      onChange={(e) => {
                        const val = e.target.value;
                        setFormData((prev) => ({ ...prev, description: val }));
                        setErrors((prev) =>
                          prev.description ? { ...prev, description: null } : prev
                        );
                      }}
                    />
                    {errors.description && (
                      <p className="mt-1 text-xs font-medium text-rose-600">{errors.description}</p>
                    )}
                  </div>
                </section>

                <section className="rounded-xl bg-white border border-slate-200/85 p-5 shadow-2xs space-y-4">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">Required Skills</h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Used by the AI matching engine to score technical and interpersonal skill alignment.
                    </p>
                  </div>

                  <MultiSelectDropdownWithOther
                    id="edit-job-skills"
                    label={
                      <span className="inline-flex items-center gap-1.5">
                        <ListChecks size={13} className="text-slate-400" />
                        <span>Key Skills &amp; Competencies</span>
                      </span>
                    }
                    labelClassName={labelClasses}
                    selectClassName={`${inputClasses(errors.skills_requirements)} appearance-none pr-10 cursor-pointer`}
                    selectedItems={formData.skills_requirements
                      .split(',')
                      .map((s) => s.trim())
                      .filter(Boolean)}
                    onChange={(items) => {
                      setFormData((prev) => ({ ...prev, skills_requirements: items.join(', ') }));
                      setErrors((prev) =>
                        prev.skills_requirements ? { ...prev, skills_requirements: null } : prev
                      );
                    }}
                    options={SKILL_OPTIONS}
                    placeholder="Select required skills from dropdown..."
                    otherPlaceholder="Enter custom required skill..."
                    error={errors.skills_requirements}
                    emptyStateText="Select at least one required skill from the dropdown above."
                    chipClassName="inline-flex items-center gap-1.5 px-2.5 py-1 bg-rose-50 text-[#D10043] text-xs font-semibold rounded-lg border border-rose-200/80"
                  />
                </section>

                <section className="rounded-xl bg-white border border-slate-200/85 p-5 shadow-2xs space-y-4">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      Qualification Criteria
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Define baseline education, experience, and licensing expectations.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <SelectWithOther
                      id="edit-job-education"
                      label={
                        <span className="inline-flex items-center gap-1.5">
                          <GraduationCap size={13} className="text-slate-400" />
                          <span>Education</span>
                        </span>
                      }
                      labelClassName={labelClasses}
                      selectClassName={`${inputClasses()} appearance-none pr-10 cursor-pointer`}
                      value={formData.education_requirements}
                      onChange={(val) =>
                        setFormData((prev) => ({
                          ...prev,
                          education_requirements: val === 'None' ? '' : val,
                        }))
                      }
                      options={JOB_EDUCATION_REQUIREMENTS}
                      placeholder="Select education..."
                      otherPlaceholder="Specify required degree..."
                      helperText="Select 'None' if not required."
                    />

                    <SelectWithOther
                      id="edit-job-experience"
                      label={
                        <span className="inline-flex items-center gap-1.5">
                          <Trophy size={13} className="text-slate-400" />
                          <span>Work Experience</span>
                        </span>
                      }
                      labelClassName={labelClasses}
                      selectClassName={`${inputClasses()} appearance-none pr-10 cursor-pointer`}
                      value={formData.experience_requirements}
                      onChange={(val) =>
                        setFormData((prev) => ({
                          ...prev,
                          experience_requirements: val.startsWith('None') ? '' : val,
                        }))
                      }
                      options={JOB_EXPERIENCE_REQUIREMENTS}
                      placeholder="Select experience..."
                      otherPlaceholder="e.g. 4+ years in QA"
                      helperText="Select 'None' if open to fresh grads."
                    />
                  </div>

                  <MultiSelectDropdownWithOther
                    id="edit-job-certifications"
                    label={
                      <span className="inline-flex items-center gap-1.5">
                        <Award size={13} className="text-slate-400" />
                        <span>Certifications &amp; Licenses</span>
                      </span>
                    }
                    labelClassName={labelClasses}
                    selectClassName={`${inputClasses()} appearance-none pr-10 cursor-pointer`}
                    selectedItems={formData.certifications_requirements
                      .split(',')
                      .map((s) => s.trim())
                      .filter(Boolean)}
                    onChange={(items) =>
                      setFormData((prev) => ({
                        ...prev,
                        certifications_requirements: items.join(', '),
                      }))
                    }
                    options={CERTIFICATION_OPTIONS}
                    placeholder="Select certifications (optional)..."
                    otherPlaceholder="Specify license or certification..."
                    emptyStateText="None required."
                    chipClassName="inline-flex items-center gap-1.5 px-2.5 py-1 bg-slate-100 text-slate-700 text-xs font-semibold rounded-lg border border-slate-200"
                  />
                </section>

                <section className="rounded-xl bg-white border border-slate-200/85 p-5 shadow-2xs space-y-2">
                  <label htmlFor="edit-job-eligibility-threshold" className={labelClasses}>
                    <Target size={13} className="text-slate-400" />
                    <span>Soft Eligibility Threshold Override (% — Optional)</span>
                  </label>
                  <input
                    id="edit-job-eligibility-threshold"
                    type="number"
                    min={0}
                    max={100}
                    placeholder="Leave blank to use global default (80%)"
                    className={inputClasses()}
                    value={formData.eligibility_threshold}
                    onChange={(e) =>
                      setFormData((prev) => ({ ...prev, eligibility_threshold: e.target.value }))
                    }
                  />
                  <p className="text-xs text-slate-500">
                    Internal cutoff for the soft eligibility advisory check (never shown as a percentage to applicants).
                  </p>
                </section>
              </>
            )}

            {/* Step 4: Scoring Weights */}
            {currentStep === 4 && (
              <div className="space-y-4">
                <div className="rounded-xl bg-white border border-slate-200/85 border-l-4 border-l-[#D10043] p-4 shadow-2xs flex items-start gap-3">
                  <Sliders size={16} className="text-[#D10043] shrink-0 mt-0.5" />
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      Per-Job Matching Priorities
                    </h3>
                    <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                      Adjust how much each criterion contributes toward candidate match scores for this opening.
                      {existingApplicantsCount > 0 && (
                        <>
                          {' '}
                          If weights change, you will be prompted whether to recalculate scores for{' '}
                          <strong className="text-slate-900">{existingApplicantsCount}</strong>{' '}
                          existing applicant{existingApplicantsCount === 1 ? '' : 's'}.
                        </>
                      )}
                    </p>
                  </div>
                </div>

                <JobScoringWeightsEditor
                  weights={formData.scoring_weights}
                  defaultWeights={globalDefaultWeights}
                  defaultExpanded={true}
                  onChange={(next) => {
                    setFormData((prev) => ({ ...prev, scoring_weights: next }));
                    setErrors((prev) =>
                      prev.scoring_weights ? { ...prev, scoring_weights: null } : prev
                    );
                  }}
                  error={errors.scoring_weights}
                />

                <JobFinalScoreWeightsEditor
                  useCustomWeights={formData.use_custom_final_weights}
                  weights={formData.final_score_weights}
                  onToggleCustom={(enabled) => {
                    setFormData((prev) => ({ ...prev, use_custom_final_weights: enabled }));
                    setErrors((prev) => ({ ...prev, final_score_weights: null }));
                  }}
                  onChange={(next) => {
                    setFormData((prev) => ({ ...prev, final_score_weights: next }));
                    setErrors((prev) => ({ ...prev, final_score_weights: null }));
                  }}
                  error={errors.final_score_weights}
                />
              </div>
            )}
          </form>
        </div>

        {/* Pinned Drawer Footer */}
        <footer className="shrink-0 px-6 py-3.5 border-t border-slate-200/85 bg-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleRequestClose}
              disabled={isBusy}
              className="h-9 px-3.5 rounded-lg text-xs font-semibold text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors disabled:opacity-50 cursor-pointer"
            >
              Cancel
            </button>
          </div>

          <div className="flex items-center gap-2.5">
            {currentStep > 1 && (
              <button
                type="button"
                onClick={prevStep}
                disabled={isBusy}
                className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer"
              >
                <ChevronLeft size={15} />
                <span>Back</span>
              </button>
            )}

            {currentStep < totalSteps ? (
              <button
                key="continue-btn"
                type="button"
                onClick={nextStep}
                className="inline-flex items-center gap-1.5 h-9 px-5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors shadow-xs cursor-pointer"
              >
                <span>Continue</span>
                <ChevronRight size={15} />
              </button>
            ) : (
              <button
                key="submit-btn"
                type="submit"
                form="edit-job-drawer-form"
                disabled={isBusy || !isWeightsBalanced(formData.scoring_weights)}
                className="inline-flex items-center gap-1.5 h-9 px-5 rounded-lg bg-[#D10043] hover:bg-[#b5003a] text-white text-xs font-semibold transition-colors shadow-xs disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                {isUpdating ? (
                  <>
                    <Loader2 size={14} className="animate-spin" />
                    <span>Saving...</span>
                  </>
                ) : (
                  <>
                    <Sparkles size={14} />
                    <span>Save Changes</span>
                  </>
                )}
              </button>
            )}
          </div>
        </footer>
      </aside>
    </div>,
    document.body
  );
};

export default EditJobModal;
