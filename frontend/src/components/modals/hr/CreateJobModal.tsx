import React, { useState, useEffect } from 'react';

import {
  X, Briefcase, MapPin, Building2, DollarSign,
  ListChecks, FileText, Loader2, CheckCircle2,
  AlertCircle, ChevronRight, ChevronLeft, Info,
  Trophy, Target, Sparkles, GraduationCap, Award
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

const CreateJobModal: React.FC<CreateJobModalProps> = ({ isOpen, onClose, onSuccess }) => {
  const role = useAppSelector((state) => state.auth.role);
  const isHR = String(role || '').toUpperCase() === 'HR';
  const totalSteps = 4;
  const { data: matchingConfig } = useGetMatchingConfigQuery(undefined, {
    skip: !isOpen || !isHR,
  });
  const globalDefaultWeights: JobScoringWeights = {
    skills_weight: matchingConfig?.weights?.skills_weight ?? DEFAULT_JOB_SCORING_WEIGHTS.skills_weight,
    experience_weight: matchingConfig?.weights?.experience_weight ?? DEFAULT_JOB_SCORING_WEIGHTS.experience_weight,
    education_weight: matchingConfig?.weights?.education_weight ?? DEFAULT_JOB_SCORING_WEIGHTS.education_weight,
    certifications_weight: matchingConfig?.weights?.certifications_weight ?? DEFAULT_JOB_SCORING_WEIGHTS.certifications_weight,
    completeness_weight: matchingConfig?.weights?.completeness_weight ?? DEFAULT_JOB_SCORING_WEIGHTS.completeness_weight,
  };

  const [createJob, { isLoading: isCreating }] = useCreateJobMutation();
  const [currentStep, setCurrentStep] = useState<number>(1);
  const [status, setStatus] = useState<{ type: 'success' | 'error' | null; message: string }>({ type: null, message: '' });
  const [formData, setFormData] = useState<FormDataState>({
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
    scoring_weights: { ...DEFAULT_JOB_SCORING_WEIGHTS }
  });

  const [errors, setErrors] = useState<Record<string, string | null>>({});
  const [weightsTouched, setWeightsTouched] = useState<boolean>(false);

  const [prevIsOpen, setPrevIsOpen] = useState(isOpen);

  if (isOpen !== prevIsOpen) {
    setPrevIsOpen(isOpen);
    if (!isOpen) {
      setStatus({ type: null, message: '' });
      setCurrentStep(1);
      setErrors({});
      setWeightsTouched(false);
    }
  }

  const effectiveWeights = weightsTouched ? formData.scoring_weights : globalDefaultWeights;

  useEffect(() => {
    if (isOpen && !formData.job_id) {
      const timer = setTimeout(() => {
        const generatedId = `JOB-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
        setFormData(prev => (prev.job_id ? prev : { ...prev, job_id: generatedId }));
      }, 0);
      return () => clearTimeout(timer);
    }
  }, [isOpen, formData.job_id]);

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
          newErrors.final_score_weights = fwCheck.error || 'Final performance weights must add up to 100%.';
        }
      }
    }
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const nextStep = () => {
    if (validateStep(currentStep)) {
      setCurrentStep(prev => Math.min(prev + 1, totalSteps));
    }
  };

  const prevStep = () => {
    setCurrentStep(prev => Math.max(prev - 1, 1));
  };

  const formatCurrency = (value: string) => {
    const digits = value.replace(/\D/g, '');
    if (!digits) return '';
    const formatted = new Intl.NumberFormat('en-PH').format(Number(digits));
    return `₱${formatted}`;
  };

  const handleSalaryChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawValue = e.target.value;
    const parts = rawValue.split('-').map(part => part.trim());

    let formattedValue = '';
    if (parts.length > 1) {
      const min = formatCurrency(parts[0]);
      const max = formatCurrency(parts[1]);
      formattedValue = min && max ? `${min} - ${max}` : rawValue;
    } else {
      formattedValue = formatCurrency(parts[0]);
    }

    setFormData(prev => ({ ...prev, salary_range: formattedValue }));
    setErrors(prev => (prev.salary_range ? { ...prev, salary_range: null } : prev));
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

      setStatus({ type: 'success', message: 'Job posting has been created successfully!' });

      setTimeout(() => {
        if (onSuccess) onSuccess(result);
        onClose();
        // Reset form
        setFormData({
          job_id: '', job_title: '', department: 'Human Resources',
          location: '', job_type: 'Full-Time', salary_range: '',
          description: '', skills_requirements: '',
          education_requirements: '', experience_requirements: '',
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
          scoring_weights: { ...globalDefaultWeights }
        });
      }, 2000);
    } catch (err: any) {
      const errorMessage = err?.data?.detail || 'An error occurred while creating the job.';
      setStatus({ type: 'error', message: errorMessage });
    }
  };

  if (!isOpen) return null;

  const inputClasses = (hasError?: boolean | string | null) => `w-full px-4 py-3 bg-slate-50 border ${hasError ? 'border-red-300 ring-1 ring-red-50' : 'border-slate-200'} rounded-xl text-sm focus:outline-none focus:border-[#D10043] focus:ring-4 focus:ring-pink-50 transition-all duration-200`;
  const labelClasses = "flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-700 mb-2 ml-1";

  const renderStepIndicator = () => {
    const steps = [1, 2, 3, 4];
    const stepLabels: Record<number, string> = {
      1: 'General',
      2: 'Details',
      3: 'Requirements',
      4: 'Weights',
    };
    return (
      <div className="px-4 sm:px-8 pt-4 sm:pt-6 pb-2">
        <div className="flex items-center justify-between relative">
          {/* Progress Line */}
          <div className="absolute top-1/2 left-0 w-full h-0.5 bg-slate-100 -translate-y-1/2 z-0" />
          <div
            className="absolute top-1/2 left-0 h-0.5 bg-gradient-to-r from-[#D10043] to-rose-400 -translate-y-1/2 z-0 transition-all duration-500 ease-out"
            style={{ width: `${((currentStep - 1) / (totalSteps - 1)) * 100}%` }}
          />

          {steps.map((step) => (
            <div key={step} className="relative z-10 flex flex-col items-center">
              <div
                className={`w-8 h-8 sm:w-10 sm:h-10 rounded-full flex items-center justify-center border-2 sm:border-4 transition-all duration-300 ${
                  currentStep >= step
                    ? 'bg-white border-[#D10043] text-[#D10043] shadow-sm sm:shadow-lg shadow-rose-100'
                    : 'bg-white border-slate-100 text-slate-300'
                }`}
              >
                {currentStep > step ? <CheckCircle2 size={16} className="sm:w-5 sm:h-5 fill-[#D10043] text-white" /> : <span className="font-semibold text-xs sm:text-sm">{step}</span>}
              </div>
              <span className={`mt-1.5 sm:mt-2 text-xs sm:text-xs font-semibold uppercase tracking-tighter ${currentStep >= step ? 'text-[#D10043]' : 'text-slate-400'}`}>
                {stepLabels[step]}
              </span>
            </div>
          ))}
        </div>
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-md transition-opacity duration-300">
      <div className="bg-white w-full max-w-2xl rounded-xl sm:rounded-xl shadow-[0_20px_50px_rgba(0,0,0,0.1)] overflow-hidden animate-in fade-in zoom-in duration-300 max-h-[92vh] sm:max-h-[90vh] flex flex-col relative border border-white/20">

        {/* Status Overlay */}
        {status.type && (
          <div className="absolute inset-0 z-[100] flex items-center justify-center p-4 sm:p-6 bg-white/95 backdrop-blur-sm animate-in fade-in duration-300">
            <div className={`relative max-w-sm w-full p-6 sm:p-10 rounded-xl sm:rounded-xl text-center shadow-lg border ${status.type === 'success' ? 'bg-emerald-50/50 border-emerald-100' : 'bg-red-50/50 border-red-100'}`}>
              <button
                onClick={() => setStatus({ type: null, message: '' })}
                className="absolute top-4 right-4 p-2 rounded-full hover:bg-black/5 text-slate-400 transition-colors"
              >
                <X size={18} />
              </button>
              <div className="flex justify-center mb-4 sm:mb-6">
                <div className={`p-3 sm:p-4 rounded-xl ${status.type === 'success' ? 'bg-emerald-100 text-emerald-600' : 'bg-red-100 text-red-600'}`}>
                  {status.type === 'success' ? <Trophy size={36} className="sm:w-12 sm:h-12" /> : <AlertCircle size={36} className="sm:w-12 sm:h-12" />}
                </div>
              </div>
              <h3 className={`text-xl sm:text-2xl font-semibold mb-2 sm:mb-3 ${status.type === 'success' ? 'text-emerald-900' : 'text-red-900'}`}>
                {status.type === 'success' ? 'Excellent!' : 'Oops!'}
              </h3>
              <p className={`text-sm sm:text-base font-medium leading-relaxed ${status.type === 'success' ? 'text-emerald-700/80' : 'text-red-700/80'}`}>
                {status.message}
              </p>
              {status.type === 'error' && (
                <button
                  onClick={() => setStatus({ type: null, message: '' })}
                  className="mt-6 sm:mt-8 w-full py-3 sm:py-4 bg-white border border-red-200 text-red-600 rounded-xl sm:rounded-xl text-xs sm:text-sm font-semibold hover:bg-red-50 transition-all shadow-sm active:scale-95"
                >
                  Try Again
                </button>
              )}
            </div>
          </div>
        )}

        {/* Modal Header */}
        <div className="px-4 sm:px-8 md:px-10 py-4 sm:py-6 md:py-7 border-b border-slate-50 flex justify-between items-center bg-white/80 backdrop-blur-md sticky top-0 z-10">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <div className="w-6 sm:w-8 h-1 sm:h-1.5 bg-[#D10043] rounded-full" />
              <span className="text-xs sm:text-xs font-semibold uppercase tracking-[0.2em] text-[#D10043]">Job Portal</span>
            </div>
            <h2 className="text-xl sm:text-2xl font-semibold text-slate-900 tracking-tight">Create Position</h2>
          </div>
          <button
            onClick={onClose}
            className="group p-2 sm:p-3 hover:bg-red-50 rounded-lg sm:rounded-lg transition-all duration-300 text-slate-400 hover:text-red-500 cursor-pointer"
          >
            <X size={20} className="group-hover:rotate-90 transition-transform duration-300" />
          </button>
        </div>

        {renderStepIndicator()}

        <form
          onSubmit={handleSubmit}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.target as HTMLElement).tagName !== 'TEXTAREA') {
              e.preventDefault();
              if (currentStep < totalSteps) {
                nextStep();
              }
            }
          }}
          className="flex-1 overflow-y-auto custom-scrollbar"
        >
          <div className="p-4 sm:p-6 md:p-10">
            {/* Step 1: General Info */}
            {currentStep === 1 && (
              <div className="space-y-4 sm:space-y-6 animate-in slide-in-from-right-4 duration-500">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
                  <div className="md:col-span-2">
                    <SelectWithOther
                      id="create-job-title"
                      label={<span className="inline-flex items-center gap-2"><Briefcase size={12} /> Job Title</span>}
                      labelClassName={labelClasses}
                      selectClassName={`${inputClasses(errors.job_title)} appearance-none pr-10 cursor-pointer`}
                      value={formData.job_title}
                      onChange={(val) => {
                        setFormData(prev => ({ ...prev, job_title: val }));
                        setErrors(prev => (prev.job_title ? { ...prev, job_title: null } : prev));
                      }}
                      options={COMMON_JOB_TITLES}
                      placeholder="Select a job title..."
                      otherPlaceholder="Enter custom job title..."
                      required
                      error={errors.job_title}
                    />
                  </div>

                  <div>
                    <label className={labelClasses}><Target size={12} /> Job ID</label>
                    <input
                      required
                      type="text"
                      className={inputClasses(errors.job_id)}
                      value={formData.job_id}
                      onChange={(e) => {
                        const val = e.target.value;
                        setFormData(prev => ({ ...prev, job_id: val }));
                        setErrors(prev => (prev.job_id ? { ...prev, job_id: null } : prev));
                      }}
                    />
                  </div>

                  <div>
                    <SelectWithOther
                      id="create-job-department"
                      label={<span className="inline-flex items-center gap-2"><Building2 size={12} /> Department</span>}
                      labelClassName={labelClasses}
                      selectClassName={`${inputClasses()} appearance-none pr-10 cursor-pointer`}
                      value={formData.department}
                      onChange={(val) => setFormData(prev => ({ ...prev, department: val }))}
                      options={JOB_DEPARTMENTS}
                      allowEmpty={false}
                      otherPlaceholder="Enter custom department..."
                    />
                  </div>

                  <div className="md:col-span-2">
                    <label className={labelClasses}>Job Type</label>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-3">
                      {['Full-Time', 'Part-Time', 'Contract', 'Freelance', 'Internship'].map((type) => (
                        <button
                          key={type}
                          type="button"
                          onClick={() => setFormData(prev => ({ ...prev, job_type: type }))}
                          className={`py-2.5 sm:py-3 px-3 sm:px-4 rounded-xl text-xs font-semibold transition-all border ${
                            formData.job_type === type
                              ? 'bg-[#D10043] border-[#D10043] text-white shadow-lg shadow-rose-100'
                              : 'bg-white border-slate-100 text-slate-500 hover:border-rose-200'
                          }`}
                        >
                          {type}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Step 2: Details */}
            {currentStep === 2 && (
              <div className="space-y-4 sm:space-y-6 animate-in slide-in-from-right-4 duration-500">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
                  <div className="md:col-span-2">
                    <SelectWithOther
                      id="create-job-location"
                      label={<span className="inline-flex items-center gap-2"><MapPin size={12} /> Work Location</span>}
                      labelClassName={labelClasses}
                      selectClassName={`${inputClasses(errors.location)} appearance-none pr-10 cursor-pointer`}
                      value={formData.location}
                      onChange={(val) => {
                        setFormData(prev => ({ ...prev, location: val }));
                        setErrors(prev => (prev.location ? { ...prev, location: null } : prev));
                      }}
                      options={JOB_WORK_LOCATIONS}
                      placeholder="Select work location..."
                      otherPlaceholder="e.g. Sto. Tomas, Batangas (On-site)"
                      required
                      error={errors.location}
                    />
                  </div>

                  <div className="md:col-span-2">
                    <SelectWithOther
                      id="create-job-salary"
                      label={<span className="inline-flex items-center gap-2"><DollarSign size={12} /> Salary Range (Monthly PHP)</span>}
                      labelClassName={labelClasses}
                      selectClassName={`${inputClasses(errors.salary_range)} appearance-none pr-10 cursor-pointer`}
                      value={formData.salary_range}
                      onChange={(val) => {
                        setFormData(prev => ({ ...prev, salary_range: val }));
                        setErrors(prev => (prev.salary_range ? { ...prev, salary_range: null } : prev));
                      }}
                      options={SALARY_RANGE_OPTIONS}
                      placeholder="Select monthly salary bracket..."
                      otherPlaceholder="e.g. ₱50,000 - ₱80,000"
                      required
                      error={errors.salary_range}
                    />
                  </div>

                  <div className="md:col-span-2 mt-2 sm:mt-4">
                    <div className="p-4 sm:p-5 rounded-xl bg-gradient-to-br from-slate-50 to-white border border-slate-100 flex items-center justify-between">
                      <div>
                        <span className="text-xs sm:text-sm font-semibold text-slate-800 block mb-0.5">Publish Immediately</span>
                        <span className="text-xs sm:text-xs text-slate-500 font-medium">
                          {formData.is_active ? 'Publishes as Active immediately' : 'Saves as Draft (not visible to applicants yet)'}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setFormData(prev => ({ ...prev, is_active: !prev.is_active }))}
                        className={`relative inline-flex h-6 sm:h-7 w-11 sm:w-12 items-center rounded-full transition-all duration-300 ${
                          formData.is_active ? 'bg-emerald-500 shadow-lg shadow-emerald-100' : 'bg-slate-200'
                        }`}
                      >
                        <span className={`inline-block h-4 sm:h-5 w-4 sm:w-5 transform rounded-full bg-white shadow-sm transition-transform duration-300 ${
                          formData.is_active ? 'translate-x-6 sm:translate-x-6' : 'translate-x-1'
                        }`} />
                      </button>
                    </div>
                  </div>

                  {/* Phase 5: Optional Auto-Close Rules (whichever comes first) */}
                  <div className="md:col-span-2 p-4 sm:p-5 rounded-xl border border-slate-200 bg-slate-50/60 space-y-4">
                    <div>
                      <span className="text-xs sm:text-sm font-semibold text-slate-900 block">
                        Automatic Closing Rules (Optional)
                      </span>
                      <span className="text-xs text-slate-500">
                        You can set a closing duration, an application cap, or both — whichever is reached first closes the position automatically.
                      </span>
                    </div>

                    <div className="space-y-2">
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
                              setFormData(prev => ({
                                ...prev,
                                duration_mode: opt.id as 'none' | 'datetime' | 'days',
                              }))
                            }
                            className={`py-2 px-3 rounded-xl text-xs font-semibold border transition-colors ${
                              formData.duration_mode === opt.id
                                ? 'bg-slate-900 text-white border-slate-900'
                                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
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
                          onChange={(e) => setFormData(prev => ({ ...prev, closing_at: e.target.value }))}
                        />
                      )}
                      {formData.duration_mode === 'days' && (
                        <input
                          type="number"
                          min={1}
                          placeholder="Number of days from posting (e.g. 14)"
                          className={inputClasses()}
                          value={formData.close_after_days}
                          onChange={(e) => setFormData(prev => ({ ...prev, close_after_days: e.target.value }))}
                        />
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Close after N submitted applications
                        </label>
                        <input
                          type="number"
                          min={1}
                          placeholder="Leave blank for no cap"
                          className={inputClasses()}
                          value={formData.max_applications}
                          onChange={(e) => setFormData(prev => ({ ...prev, max_applications: e.target.value }))}
                        />
                        <p className="mt-1 text-xs text-slate-500">
                          Counts submitted applications, excluding withdrawn.
                        </p>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Non-shortlisted applications on close
                        </label>
                        <select
                          className={inputClasses()}
                          value={formData.close_non_shortlisted_action}
                          onChange={(e) =>
                            setFormData(prev => ({
                              ...prev,
                              close_non_shortlisted_action: e.target.value as 'not_selected' | 'keep',
                            }))
                          }
                        >
                          <option value="not_selected">Mark as Not Selected (&quot;Position closed&quot;)</option>
                          <option value="keep">Keep for HR screening</option>
                        </select>
                      </div>
                    </div>
                  </div>

                  {/* Phase 6: Optional Google Form Assessment */}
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

                  {/* Part 2A: Require Resume / CV Upload Toggle */}
                  <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 flex items-center justify-between gap-4">
                    <div>
                      <p className="text-xs font-semibold text-slate-800">Require resume/CV upload</p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Applicants must upload a valid resume/CV before moving past Step 1 or submitting.
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={formData.require_resume_upload}
                      aria-label="Require resume/CV upload"
                      onClick={() =>
                        setFormData((prev) => ({ ...prev, require_resume_upload: !prev.require_resume_upload }))
                      }
                      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-[#D10043]/30 ${
                        formData.require_resume_upload ? 'bg-[#D10043]' : 'bg-slate-300'
                      }`}
                    >
                      <span
                        className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ${
                          formData.require_resume_upload ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Step 3: Requirements */}
            {currentStep === 3 && (
              <div className="space-y-4 sm:space-y-6 animate-in slide-in-from-right-4 duration-500">
                <div>
                  <label className={labelClasses}><FileText size={12} /> Position Description</label>
                  <textarea
                    autoFocus
                    required
                    rows={5}
                    placeholder="Describe the role, responsibilities, and team environment..."
                    className={`${inputClasses(errors.description)} resize-none leading-relaxed`}
                    value={formData.description}
                    onChange={(e) => {
                      const val = e.target.value;
                      setFormData(prev => ({ ...prev, description: val }));
                      setErrors(prev => (prev.description ? { ...prev, description: null } : prev));
                    }}
                  />
                </div>

                <div>
                  <MultiSelectDropdownWithOther
                    id="create-job-skills"
                    label={<span className="inline-flex items-center gap-2"><ListChecks size={12} /> Key Skills &amp; Requirements</span>}
                    labelClassName={labelClasses}
                    selectClassName={`${inputClasses(errors.skills_requirements)} appearance-none pr-10 cursor-pointer`}
                    selectedItems={formData.skills_requirements.split(',').map((s) => s.trim()).filter(Boolean)}
                    onChange={(items) => {
                      setFormData(prev => ({ ...prev, skills_requirements: items.join(', ') }));
                      setErrors(prev => (prev.skills_requirements ? { ...prev, skills_requirements: null } : prev));
                    }}
                    options={SKILL_OPTIONS}
                    placeholder="Select required skills from dropdown..."
                    otherPlaceholder="Enter custom required skill..."
                    error={errors.skills_requirements}
                    emptyStateText="Select at least one required skill from the dropdown above."
                    chipClassName="inline-flex items-center gap-1.5 px-2.5 py-1 bg-rose-50 text-[#D10043] text-xs font-semibold rounded-full border border-rose-100"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4 sm:gap-6">
                  <div>
                    <SelectWithOther
                      id="create-job-education"
                      label={<span className="inline-flex items-center gap-2"><GraduationCap size={12} /> Education</span>}
                      labelClassName={labelClasses}
                      selectClassName={`${inputClasses()} appearance-none pr-10 cursor-pointer`}
                      value={formData.education_requirements}
                      onChange={(val) => setFormData(prev => ({ ...prev, education_requirements: val === 'None' ? '' : val }))}
                      options={JOB_EDUCATION_REQUIREMENTS}
                      placeholder="Select education..."
                      otherPlaceholder="Specify required degree..."
                      helperText="Select 'None' if not required."
                    />
                  </div>

                  <div>
                    <SelectWithOther
                      id="create-job-experience"
                      label={<span className="inline-flex items-center gap-2"><Trophy size={12} /> Experience</span>}
                      labelClassName={labelClasses}
                      selectClassName={`${inputClasses()} appearance-none pr-10 cursor-pointer`}
                      value={formData.experience_requirements}
                      onChange={(val) =>
                        setFormData(prev => ({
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

                  <div className="sm:col-span-2 md:col-span-1">
                    <MultiSelectDropdownWithOther
                      id="create-job-certifications"
                      label={<span className="inline-flex items-center gap-2"><Award size={12} /> Certifications</span>}
                      labelClassName={labelClasses}
                      selectClassName={`${inputClasses()} appearance-none pr-10 cursor-pointer`}
                      selectedItems={formData.certifications_requirements.split(',').map((s) => s.trim()).filter(Boolean)}
                      onChange={(items) =>
                        setFormData(prev => ({ ...prev, certifications_requirements: items.join(', ') }))
                      }
                      options={CERTIFICATION_OPTIONS}
                      placeholder="Select certifications (optional)..."
                      otherPlaceholder="Specify license/certification..."
                      emptyStateText="None required."
                      chipClassName="inline-flex items-center gap-1.5 px-2.5 py-1 bg-slate-100 text-slate-700 text-xs font-semibold rounded-full border border-slate-200"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="create-job-eligibility-threshold" className={labelClasses}>
                    <Target size={12} /> Soft Eligibility Threshold Override (% — Optional)
                  </label>
                  <input
                    id="create-job-eligibility-threshold"
                    type="number"
                    min={0}
                    max={100}
                    placeholder="Leave blank to use global default (80%)"
                    className={inputClasses()}
                    value={formData.eligibility_threshold}
                    onChange={(e) => setFormData(prev => ({ ...prev, eligibility_threshold: e.target.value }))}
                  />
                  <p className="mt-1 text-xs text-slate-500">
                    Internal cutoff for the soft eligibility check (never shown as a percentage to applicants).
                  </p>
                </div>

              </div>
            )}

            {/* Step 4: Per-Job Matching Priorities (HR) */}
            {currentStep === 4 && (
              <div className="space-y-4 animate-in slide-in-from-right-4 duration-500">
                <div className="p-4 rounded-xl bg-rose-50/50 border border-rose-100">
                  <h3 className="text-sm font-semibold text-slate-900">Per-Job Matching Priorities</h3>
                  <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                    Adjust how much each criterion counts toward candidate match scores for this job posting. Starts from System Config defaults, or click <strong>Publish Position</strong> to save right away.
                  </p>
                </div>

                <JobScoringWeightsEditor
                  weights={effectiveWeights}
                  defaultWeights={globalDefaultWeights}
                  defaultExpanded={true}
                  onChange={(next) => {
                    setWeightsTouched(true);
                    setFormData(prev => ({ ...prev, scoring_weights: next }));
                    setErrors(prev => (prev.scoring_weights ? { ...prev, scoring_weights: null } : prev));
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
          </div>

          {/* Footer Actions */}
          <div className="px-4 sm:px-8 md:px-10 py-3.5 sm:py-6 md:py-8 border-t border-slate-50 bg-slate-50/30 flex items-center justify-between sticky bottom-0 z-10 backdrop-blur-md gap-2">
            <div className="flex items-center gap-1 sm:gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3 sm:px-6 py-2.5 sm:py-3.5 rounded-lg sm:rounded-lg text-xs sm:text-sm font-semibold text-slate-400 hover:bg-white hover:text-red-500 transition-all active:scale-95 cursor-pointer"
              >
                Cancel
              </button>
              {currentStep > 1 && (
                <button
                  type="button"
                  onClick={prevStep}
                  className="flex items-center gap-1 sm:gap-2 px-3 sm:px-6 py-2.5 sm:py-3.5 rounded-lg sm:rounded-lg text-xs sm:text-sm font-semibold text-slate-500 hover:bg-white hover:text-slate-900 transition-all active:scale-95 border border-transparent hover:border-slate-100 cursor-pointer"
                >
                  <ChevronLeft size={16} /> Back
                </button>
              )}
            </div>

            <div className="flex gap-2 sm:gap-3">
              {currentStep < totalSteps ? (
                <button
                  key="continue-btn"
                  type="button"
                  onClick={nextStep}
                  className="flex items-center gap-1.5 sm:gap-2 px-4 sm:px-8 py-2.5 sm:py-3.5 bg-slate-900 text-white rounded-lg sm:rounded-lg text-xs sm:text-sm font-semibold hover:bg-black transition-all shadow-lg active:scale-95 cursor-pointer"
                >
                  <span>Continue</span> <ChevronRight size={16} />
                </button>
              ) : (
                <button
                  key="submit-btn"
                  type="submit"
                  disabled={isCreating || !isWeightsBalanced(effectiveWeights)}
                  className="flex items-center gap-1.5 sm:gap-2 px-4 sm:px-10 py-2.5 sm:py-3.5 bg-[#D10043] text-white rounded-lg sm:rounded-lg text-xs sm:text-sm font-semibold hover:opacity-90 transition-all shadow-[0_10px_20px_rgba(216,17,89,0.2)] active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  {isCreating ? (
                    <><Loader2 size={16} className="animate-spin" /> Publishing...</>
                  ) : (
                    <><Sparkles size={16} /> Publish Position</>
                  )}
                </button>
              )}
            </div>
          </div>
        </form>
      </div>

      <style>{`
        .custom-scrollbar::-webkit-scrollbar {
          width: 6px;
        }
        .custom-scrollbar::-webkit-scrollbar-track {
          background: transparent;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb {
          background: #f1f1f1;
          border-radius: 10px;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover {
          background: #e5e5e5;
        }
      `}</style>
    </div>
  );
};

export default CreateJobModal;
