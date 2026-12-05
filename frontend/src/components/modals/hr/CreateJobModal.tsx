import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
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
  Hash,
} from 'lucide-react';

import { useCreateJobMutation, useGetMatchingConfigQuery } from '../../../redux/api/apiSlice';
import { useAppSelector } from '../../../redux/store';
import { JobScoringWeights, DEFAULT_JOB_SCORING_WEIGHTS } from '../../../types';
import { cleanRequirementInput } from '../../../utils/criterionStatus';
import JobScoringWeightsEditor, { isWeightsBalanced } from './JobScoringWeightsEditor';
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

interface CreateJobModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: (result: any) => void;
}

interface FormDataState {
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

const buildEmptyFormData = (weights: JobScoringWeights): FormDataState => ({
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
  scoring_weights: { ...weights },
});

const CreateJobModal: React.FC<CreateJobModalProps> = ({ isOpen, onClose, onSuccess }) => {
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

  const [createJob, { isLoading: isCreating }] = useCreateJobMutation();
  const [currentStep, setCurrentStep] = useState<number>(1);
  const [maxStepReached, setMaxStepReached] = useState<number>(1);
  const [status, setStatus] = useState<{ type: 'success' | 'error' | null; message: string }>({
    type: null,
    message: '',
  });
  const [formData, setFormData] = useState<FormDataState>(() =>
    buildEmptyFormData(DEFAULT_JOB_SCORING_WEIGHTS)
  );
  const [errors, setErrors] = useState<Record<string, string | null>>({});
  const [weightsTouched, setWeightsTouched] = useState<boolean>(false);

  const [prevIsOpen, setPrevIsOpen] = useState(isOpen);

  if (isOpen !== prevIsOpen) {
    setPrevIsOpen(isOpen);
    if (isOpen) {
      setStatus({ type: null, message: '' });
      setCurrentStep(1);
      setMaxStepReached(1);
      setErrors({});
      setWeightsTouched(false);
    }
  }

  const effectiveWeights = weightsTouched ? formData.scoring_weights : globalDefaultWeights;

  const { shouldRender, isVisible } = useDrawerTransition(isOpen, 300);

  const handleRequestClose = () => {
    if (isCreating) return;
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
    if (isOpen && !formData.job_id) {
      const timer = setTimeout(() => {
        const generatedId = `JOB-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
        setFormData((prev) => (prev.job_id ? prev : { ...prev, job_id: generatedId }));
      }, 0);
      return () => clearTimeout(timer);
    }
  }, [isOpen, formData.job_id]);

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
      if (!isWeightsBalanced(effectiveWeights)) {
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
      const next = Math.min(currentStep + 1, totalSteps);
      setCurrentStep(next);
      setMaxStepReached((prev) => Math.max(prev, next));
    }
  };

  const prevStep = () => {
    setCurrentStep((prev) => Math.max(prev - 1, 1));
  };

  const handleStepSelect = (targetStep: number) => {
    if (targetStep === currentStep || isCreating) return;
    if (targetStep < currentStep) {
      setCurrentStep(targetStep);
      return;
    }
    if (targetStep <= maxStepReached) {
      if (validateStep(currentStep)) {
        setCurrentStep(targetStep);
      }
      return;
    }
    if (targetStep === currentStep + 1) {
      nextStep();
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (currentStep < totalSteps) {
      nextStep();
      return;
    }

    if (!validateStep(totalSteps)) return;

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

      const payload = {
        job_id: formData.job_id,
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
        is_active: formData.is_active,
        status: formData.is_active ? 'ACTIVE' : 'DRAFT',
        scoring_weights: effectiveWeights,
      };
      const result = await createJob(payload).unwrap();

      setStatus({
        type: 'success',
        message: formData.is_active
          ? 'Job posting has been published and is now live for applicants.'
          : 'Job posting has been saved as a draft.',
      });

      setTimeout(() => {
        if (onSuccess) onSuccess(result);
        onClose();
        setTimeout(() => {
          setFormData(buildEmptyFormData(globalDefaultWeights));
        }, 320);
      }, 1500);
    } catch (err: any) {
      const errorMessage = err?.data?.detail || 'An error occurred while creating the job.';
      setStatus({ type: 'error', message: errorMessage });
    }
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
  const submitLabel = formData.is_active ? 'Publish Position' : 'Save as Draft';

  return createPortal(
    <div
      className={`fixed inset-0 flex justify-end ${
        isVisible ? 'z-[61]' : 'z-[60] pointer-events-none'
      }`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-job-drawer-title"
    >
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
        {/* Status Overlay */}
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
                {status.type === 'success'
                  ? formData.is_active
                    ? 'Position Published'
                    : 'Draft Saved'
                  : 'Unable to Create Position'}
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
              <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-rose-50 border border-rose-200/80 text-[11px] font-semibold text-[#D10043]">
                New Opening
              </span>
              {formData.job_id && (
                <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200/80 text-[11px] font-mono font-semibold text-slate-600">
                  {formData.job_id}
                </span>
              )}
              <span className="text-[11px] font-medium text-slate-500">
                Step {currentStep} of {totalSteps} · {activeStepMeta.title}
              </span>
            </div>
            <h2
              id="create-job-drawer-title"
              className="mt-1 text-lg sm:text-xl font-bold text-slate-950 tracking-tight truncate"
            >
              Create Position{formData.job_title ? ` — ${formData.job_title}` : ''}
            </h2>
          </div>

          <button
            type="button"
            onClick={handleRequestClose}
            aria-label="Close create position drawer"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors shrink-0 cursor-pointer"
          >
            <X size={18} />
          </button>
        </header>

        {/* Horizontal Interactive Stepper */}
        <div className="shrink-0 border-b border-slate-200/80 bg-slate-50/75">
          <nav
            aria-label="Create position steps"
            className="px-6 py-3 grid grid-cols-2 sm:grid-cols-4 gap-2"
          >
            {STEP_META.map((item) => {
              const isCompleted = currentStep > item.step;
              const isActive = currentStep === item.step;
              const isReachable = item.step <= maxStepReached || item.step === currentStep + 1;
              return (
                <button
                  key={item.step}
                  type="button"
                  disabled={!isReachable}
                  onClick={() => handleStepSelect(item.step)}
                  aria-current={isActive ? 'step' : undefined}
                  className={`flex items-center gap-2.5 px-3 py-2 rounded-lg border text-left transition-all ${
                    isActive
                      ? 'bg-white border-[#D10043]/40 shadow-2xs ring-1 ring-[#D10043]/15 cursor-pointer'
                      : isCompleted
                        ? 'bg-white/70 border-slate-200/80 hover:bg-white hover:border-slate-300 cursor-pointer'
                        : isReachable
                          ? 'bg-transparent border-transparent hover:bg-white/70 hover:border-slate-200/70 cursor-pointer'
                          : 'bg-transparent border-transparent opacity-65 cursor-default'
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
            id="create-job-drawer-form"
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
                      Define the job title, internal reference ID, and hiring department.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="md:col-span-2">
                      <SelectWithOther
                        id="create-job-title"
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
                          setErrors((prev) =>
                            prev.job_title ? { ...prev, job_title: null } : prev
                          );
                        }}
                        options={COMMON_JOB_TITLES}
                        placeholder="Select a job title..."
                        otherPlaceholder="Enter custom job title..."
                        required
                        error={errors.job_title}
                      />
                    </div>

                    <div>
                      <label htmlFor="create-job-id" className={labelClasses}>
                        <Hash size={13} className="text-slate-400" />
                        <span>Job ID</span>
                      </label>
                      <input
                        id="create-job-id"
                        required
                        type="text"
                        placeholder="e.g. JOB-2026-1024"
                        className={`${inputClasses(errors.job_id)} font-mono`}
                        value={formData.job_id}
                        onChange={(e) => {
                          const val = e.target.value;
                          setFormData((prev) => ({ ...prev, job_id: val }));
                          setErrors((prev) => (prev.job_id ? { ...prev, job_id: null } : prev));
                        }}
                      />
                      {errors.job_id && (
                        <p className="mt-1 text-xs font-medium text-rose-600">{errors.job_id}</p>
                      )}
                    </div>

                    <div>
                      <SelectWithOther
                        id="create-job-department"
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

            {/* Step 2: Logistics, Publishing & Rules */}
            {currentStep === 2 && (
              <>
                <section className="rounded-xl bg-white border border-slate-200/85 p-5 shadow-2xs space-y-4">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      Location, Compensation &amp; Visibility
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Work setup location, monthly PHP salary range, and initial publishing state.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 gap-4">
                    <SelectWithOther
                      id="create-job-location"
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
                      id="create-job-salary"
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

                    <div className="p-4 rounded-xl border border-slate-200/90 bg-slate-50/70 flex items-center justify-between gap-4">
                      <div>
                        <div className="flex items-center gap-2">
                          <p className="text-xs font-semibold text-slate-900">Publish immediately</p>
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                              formData.is_active
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200/80'
                                : 'bg-white text-slate-600 border-slate-200'
                            }`}
                          >
                            {formData.is_active ? 'Active' : 'Draft'}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                          {formData.is_active
                            ? 'Makes this opening immediately visible to applicants on the Careers Portal.'
                            : 'Saves as a Draft so HR can review before making it public.'}
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={formData.is_active}
                        aria-label="Publish immediately"
                        onClick={() =>
                          setFormData((prev) => ({ ...prev, is_active: !prev.is_active }))
                        }
                        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 ${
                          formData.is_active ? 'bg-emerald-600' : 'bg-slate-300'
                        }`}
                      >
                        <span
                          className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-xs ring-0 transition duration-200 ${
                            formData.is_active ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>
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
                        Set a closing duration, an application cap, or both — whichever is reached first closes the opening automatically.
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
                      <input
                        type="datetime-local"
                        className={inputClasses()}
                        value={formData.closing_at}
                        onChange={(e) =>
                          setFormData((prev) => ({ ...prev, closing_at: e.target.value }))
                        }
                      />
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
                        Require resume / CV upload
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
                    <label htmlFor="create-job-description" className={labelClasses}>
                      <FileText size={13} className="text-slate-400" />
                      <span>Description</span>
                    </label>
                    <textarea
                      id="create-job-description"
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
                    id="create-job-skills"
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
                      id="create-job-education"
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
                      id="create-job-experience"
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
                    id="create-job-certifications"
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
                  <label htmlFor="create-job-eligibility-threshold" className={labelClasses}>
                    <Target size={13} className="text-slate-400" />
                    <span>Soft Eligibility Threshold Override (% — Optional)</span>
                  </label>
                  <input
                    id="create-job-eligibility-threshold"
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

            {/* Step 4: Per-Job Matching Priorities */}
            {currentStep === 4 && (
              <div className="space-y-4">
                <div className="rounded-xl bg-white border border-slate-200/85 border-l-4 border-l-[#D10043] p-4 shadow-2xs flex items-start gap-3">
                  <Sliders size={16} className="text-[#D10043] shrink-0 mt-0.5" />
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      Per-Job Matching Priorities
                    </h3>
                    <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                      Adjust how much each criterion counts toward candidate match scores for this posting. Starts from System Config defaults, or click{' '}
                      <strong className="text-slate-900">{submitLabel}</strong> to finish right away.
                    </p>
                  </div>
                </div>

                <JobScoringWeightsEditor
                  weights={effectiveWeights}
                  defaultWeights={globalDefaultWeights}
                  defaultExpanded={true}
                  onChange={(next) => {
                    setWeightsTouched(true);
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
              disabled={isCreating}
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
                disabled={isCreating}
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
                form="create-job-drawer-form"
                disabled={isCreating || !isWeightsBalanced(effectiveWeights)}
                className="inline-flex items-center gap-1.5 h-9 px-5 rounded-lg bg-[#D10043] hover:bg-[#b5003a] text-white text-xs font-semibold transition-colors shadow-xs disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                {isCreating ? (
                  <>
                    <Loader2 size={14} className="animate-spin" />
                    <span>{formData.is_active ? 'Publishing...' : 'Saving...'}</span>
                  </>
                ) : (
                  <>
                    <Sparkles size={14} />
                    <span>{submitLabel}</span>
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

export default CreateJobModal;
