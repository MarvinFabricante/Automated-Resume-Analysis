import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Helmet } from 'react-helmet-async';
import {
  Settings2,
  Sliders,
  Save,
  RotateCcw,
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  Sparkles,
  Scale,
  ShieldCheck,
  Target,
  Percent,
  SlidersHorizontal,
  Cpu,
  Zap,
  Users,
  MessageSquare,
  ClipboardList,
  ChevronRight,
  X,
  Info,
  Trash2,
} from 'lucide-react';
import toast from 'react-hot-toast';
import Header from '../../components/layout/Header';
import Sidebar from '../../components/layout/Sidebar';
import NotificationTemplatesEditor from '../../components/notifications/NotificationTemplatesEditor';
import ResumeTipsEditor from '../../components/admin/ResumeTipsEditor';
import Phase7SystemConfigSection from '../../components/admin/Phase7SystemConfigSection';
import { useDrawerScrollLock, useDrawerTransition } from '../../hooks/useDrawerScrollLock';
import api from '../../services/api';
import { useDispatch } from 'react-redux';
import {
  apiSlice,
  useGetMatchingConfigQuery,
  useUpdateMatchingWeightsMutation,
  useUpdateMatchingThresholdsMutation,
  useRecalculateMatchingScoresMutation,
  useTriggerMLRetrainMutation,
} from '../../redux/api/apiSlice';

interface MatchingWeights {
  skills_weight: number;
  experience_weight: number;
  education_weight: number;
  certifications_weight: number;
  completeness_weight: number;
  location_weight?: number;
}

interface MatchingThresholds {
  fuzzy_match_threshold: number;
  minimum_match_score: number;
  eligibility_threshold?: number;
  transferable_skills_cap: number;
  ai_score_weight?: number;
  rule_score_weight?: number;
}

interface MatchingConfig {
  weights: MatchingWeights;
  thresholds: MatchingThresholds;
}

interface RecruitmentPolicyState {
  maxActiveApps: number;
  retentionMonths: number;
  reapplicationCooldownDays: number;
  messagingClosureDays: number;
  allowHiredElsewhere: boolean;
  eligibilityThreshold: number;
  guestTtlHours: number;
  guestMaxAiCalls: number;
}

type SettingsTabId = 'scoring' | 'policies' | 'interviews' | 'templates' | 'tips';

const DEFAULT_WEIGHTS: MatchingWeights = {
  skills_weight: 0.4,
  experience_weight: 0.3,
  education_weight: 0.15,
  certifications_weight: 0.1,
  completeness_weight: 0.05,
  location_weight: 0.05,
};

const DEFAULT_THRESHOLDS: MatchingThresholds = {
  fuzzy_match_threshold: 0.75,
  minimum_match_score: 80.0,
  eligibility_threshold: 80.0,
  transferable_skills_cap: 2,
};

const DEFAULT_POLICY: RecruitmentPolicyState = {
  maxActiveApps: 3,
  retentionMonths: 12,
  reapplicationCooldownDays: 90,
  messagingClosureDays: 30,
  allowHiredElsewhere: false,
  eligibilityThreshold: 80,
  guestTtlHours: 24,
  guestMaxAiCalls: 3,
};

const NUMBER_INPUT_CLS =
  'h-10 w-28 px-3.5 bg-white rounded-xl border border-slate-300 text-sm font-semibold text-slate-900 tabular-nums focus:outline-none focus:border-[#D10043] focus:ring-4 focus:ring-[#D10043]/10 transition-all';

/* Right-Side Slide-Over Confirmation Drawer for Recalculating Scores */
interface RecalculateConfirmDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
}

const RecalculateConfirmDrawer: React.FC<RecalculateConfirmDrawerProps> = ({
  isOpen,
  onClose,
  onConfirm,
}) => {
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const { shouldRender, isVisible } = useDrawerTransition(isOpen, 280);

  useDrawerScrollLock({
    isOpen,
    isRendered: shouldRender,
    backdropRef,
    onEscape: onClose,
  });

  if (!shouldRender || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className={`fixed inset-0 z-[75] flex justify-end overflow-hidden ${
        isVisible ? 'pointer-events-auto' : 'pointer-events-none'
      }`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="recalc-drawer-title"
    >
      <div
        ref={backdropRef}
        aria-hidden="true"
        onClick={onClose}
        className={`fixed inset-0 bg-slate-950/40 backdrop-blur-[2px] transition-opacity duration-250 ease-out touch-none overscroll-none ${
          isVisible ? 'opacity-100' : 'opacity-0'
        }`}
      />

      <aside
        className={`relative z-10 w-full max-w-[460px] h-full bg-white shadow-[-16px_0_48px_rgba(15,23,42,0.18)] border-l border-slate-200/90 flex flex-col overflow-hidden overscroll-contain transform transition-transform duration-280 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform ${
          isVisible ? 'translate-x-0' : 'translate-x-full'
        }`}
      >
        <header className="shrink-0 px-4 sm:px-6 py-4 border-b border-slate-200/80 flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-rose-50 text-[#D10043] border border-rose-100 flex items-center justify-center shrink-0 mt-0.5">
              <RefreshCw size={18} />
            </div>
            <div className="min-w-0">
              <h2
                id="recalc-drawer-title"
                className="text-base sm:text-lg font-semibold text-slate-950 leading-snug"
              >
                Recalculate All Scores
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Update match scores for existing job applications
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close confirmation drawer"
            className="h-9 w-9 inline-flex items-center justify-center rounded-lg border border-slate-200/80 text-slate-400 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
          >
            <X size={18} />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto bg-[#F8FAFC] px-4 sm:px-6 py-5 space-y-4">
          <div className="rounded-xl bg-white border border-slate-200/85 p-4 space-y-2">
            <h3 className="text-xs font-semibold text-slate-500">What This Does</h3>
            <p className="text-sm text-slate-700 leading-relaxed">
              This will re-score all existing candidate applications across every job using your currently saved weights and matching rules.
            </p>
          </div>

          <div className="rounded-xl bg-emerald-50/70 border border-emerald-200 p-4 flex items-start gap-2.5 text-xs sm:text-[13px] text-emerald-900 leading-relaxed">
            <CheckCircle2 size={16} className="text-emerald-600 shrink-0 mt-0.5" />
            <span>
              Candidate statuses, interview schedules, and saved shortlists will not be changed.
            </span>
          </div>

          <div className="rounded-xl bg-amber-50/80 border border-amber-200 p-4 flex items-start gap-2.5 text-xs sm:text-[13px] text-amber-950 leading-relaxed">
            <Info size={16} className="text-amber-600 shrink-0 mt-0.5" />
            <span>
              Make sure you click <strong>Save Settings</strong> first if you just edited any scoring weights or cutoffs.
            </span>
          </div>
        </div>

        <footer className="shrink-0 px-4 sm:px-6 py-3.5 sm:py-4 border-t border-slate-200/80 bg-white grid grid-cols-2 sm:flex items-center sm:justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs sm:text-sm font-semibold transition-colors cursor-pointer text-center"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="px-5 py-2.5 rounded-xl bg-[#D10043] hover:bg-[#b00038] text-white text-xs sm:text-sm font-semibold transition-colors shadow-2xs cursor-pointer text-center"
          >
            Start Recalculation
          </button>
        </footer>
      </aside>
    </div>,
    document.body
  );
};

const SystemSettings: React.FC = () => {
  const { data: config, isLoading, refetch } = useGetMatchingConfigQuery() as {
    data: MatchingConfig | undefined;
    isLoading: boolean;
    refetch: () => void;
  };

  const [updateWeights] = useUpdateMatchingWeightsMutation();
  const [updateThresholds] = useUpdateMatchingThresholdsMutation();
  const dispatch = useDispatch();
  const [recalculateScores, { isLoading: isRecalculating }] =
    useRecalculateMatchingScoresMutation();
  const [triggerMLRetrain, { isLoading: isRetraining }] =
    useTriggerMLRetrainMutation();

  const [activeTab, setActiveTab] = useState<SettingsTabId>('scoring');

  const [weights, setWeights] = useState<MatchingWeights>(DEFAULT_WEIGHTS);
  const [thresholds, setThresholds] = useState<MatchingThresholds>(DEFAULT_THRESHOLDS);

  const [savedPolicy, setSavedPolicy] = useState<RecruitmentPolicyState>(DEFAULT_POLICY);
  const [maxActiveApps, setMaxActiveApps] = useState<number>(3);
  const [maxActiveAppsInput, setMaxActiveAppsInput] = useState<string>('3');
  const [maxActiveAppsError, setMaxActiveAppsError] = useState<string | null>(null);
  const [retentionMonths, setRetentionMonths] = useState<number>(12);
  const [reapplicationCooldownDays, setReapplicationCooldownDays] = useState<number>(90);
  const [messagingClosureDays, setMessagingClosureDays] = useState<number>(30);
  const [allowHiredElsewhere, setAllowHiredElsewhere] = useState<boolean>(false);
  const [eligibilityThreshold, setEligibilityThreshold] = useState<number>(80);
  const [guestTtlHours, setGuestTtlHours] = useState<number>(24);
  const [guestMaxAiCalls, setGuestMaxAiCalls] = useState<number>(3);

  const [retentionLogs, setRetentionLogs] = useState<any[]>([]);
  const [isRunningRetention, setIsRunningRetention] = useState<boolean>(false);
  const [confirmLiveCleanup, setConfirmLiveCleanup] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [showRecalcConfirm, setShowRecalcConfirm] = useState<boolean>(false);
  const [recalcProgress, setRecalcProgress] = useState<{
    percent: number;
    label: string;
  } | null>(null);

  const loadRetentionLogs = async () => {
    try {
      const res = await api.get('/system-config/retention/logs?limit=10');
      if (Array.isArray(res.data)) setRetentionLogs(res.data);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    const fetchRecruitmentConfig = async () => {
      try {
        const res = await api.get('/system-config/recruitment');
        if (res.data) {
          const loaded: RecruitmentPolicyState = {
            maxActiveApps:
              res.data.max_active_applications !== undefined
                ? Number(res.data.max_active_applications) || 3
                : 3,
            retentionMonths:
              res.data.retention_months !== undefined
                ? Number(res.data.retention_months) || 12
                : 12,
            reapplicationCooldownDays:
              res.data.reapplication_cooldown_days !== undefined
                ? Number(res.data.reapplication_cooldown_days)
                : 90,
            messagingClosureDays:
              res.data.messaging_closure_days !== undefined
                ? Number(res.data.messaging_closure_days) || 30
                : 30,
            allowHiredElsewhere:
              res.data.allow_hired_elsewhere_withdrawal !== undefined
                ? Boolean(res.data.allow_hired_elsewhere_withdrawal)
                : false,
            eligibilityThreshold:
              res.data.eligibility_threshold !== undefined
                ? Number(res.data.eligibility_threshold) ?? 80
                : 80,
            guestTtlHours:
              res.data.guest_session_ttl_hours !== undefined
                ? Number(res.data.guest_session_ttl_hours) || 24
                : 24,
            guestMaxAiCalls:
              res.data.guest_max_ai_calls !== undefined
                ? Number(res.data.guest_max_ai_calls) || 3
                : 3,
          };

          setSavedPolicy(loaded);
          setMaxActiveApps(loaded.maxActiveApps);
          setMaxActiveAppsInput(String(loaded.maxActiveApps));
          setMaxActiveAppsError(null);
          setRetentionMonths(loaded.retentionMonths);
          setReapplicationCooldownDays(loaded.reapplicationCooldownDays);
          setMessagingClosureDays(loaded.messagingClosureDays);
          setAllowHiredElsewhere(loaded.allowHiredElsewhere);
          setEligibilityThreshold(loaded.eligibilityThreshold);
          setGuestTtlHours(loaded.guestTtlHours);
          setGuestMaxAiCalls(loaded.guestMaxAiCalls);
        }
      } catch (err) {
        console.error('Failed to load recruitment config:', err);
      }
    };
    fetchRecruitmentConfig();
    loadRetentionLogs();
  }, []);

  useEffect(() => {
    if (config) {
      if (config.weights) {
        setWeights({
          skills_weight: config.weights.skills_weight ?? DEFAULT_WEIGHTS.skills_weight,
          experience_weight:
            config.weights.experience_weight ?? DEFAULT_WEIGHTS.experience_weight,
          education_weight:
            config.weights.education_weight ?? DEFAULT_WEIGHTS.education_weight,
          certifications_weight:
            config.weights.certifications_weight ?? DEFAULT_WEIGHTS.certifications_weight,
          completeness_weight:
            (config.weights as any).completeness_weight ??
            config.weights.location_weight ??
            DEFAULT_WEIGHTS.completeness_weight,
          location_weight:
            config.weights.location_weight ?? DEFAULT_WEIGHTS.location_weight,
        });
      }
      if (config.thresholds) {
        setThresholds({
          fuzzy_match_threshold:
            config.thresholds.fuzzy_match_threshold ??
            DEFAULT_THRESHOLDS.fuzzy_match_threshold,
          minimum_match_score:
            config.thresholds.minimum_match_score ??
            DEFAULT_THRESHOLDS.minimum_match_score,
          transferable_skills_cap:
            config.thresholds.transferable_skills_cap ??
            DEFAULT_THRESHOLDS.transferable_skills_cap,
        });
      }
    }
  }, [config]);

  const handleWeightChange = (key: keyof MatchingWeights, rawValue: string) => {
    const val = parseFloat(rawValue) || 0;
    setWeights((prev) => ({ ...prev, [key]: Math.max(0, Math.min(1, val)) }));
  };

  const handleThresholdChange = (key: keyof MatchingThresholds, rawValue: string) => {
    const val = parseFloat(rawValue) || 0;
    setThresholds((prev) => ({ ...prev, [key]: val }));
  };

  const handleAutoBalance = () => {
    const total =
      weights.skills_weight +
      weights.experience_weight +
      weights.education_weight +
      weights.certifications_weight +
      (weights.completeness_weight || 0.05);
    if (total <= 0) {
      setWeights(DEFAULT_WEIGHTS);
      toast.success('Weights reset to default balance.');
      return;
    }
    const factor = 1.0 / total;
    setWeights({
      skills_weight: Math.round(weights.skills_weight * factor * 100) / 100,
      experience_weight: Math.round(weights.experience_weight * factor * 100) / 100,
      education_weight: Math.round(weights.education_weight * factor * 100) / 100,
      certifications_weight:
        Math.round(weights.certifications_weight * factor * 100) / 100,
      completeness_weight:
        Math.round((weights.completeness_weight || 0.05) * factor * 100) / 100,
      location_weight:
        Math.round((weights.location_weight || 0.05) * factor * 100) / 100,
    });
    toast.success('Weights balanced to add up to 100%.');
  };

  const validateMaxActiveApps = (
    rawValue: string
  ): { valid: boolean; num: number; error: string | null } => {
    const trimmed = rawValue.trim();
    if (!trimmed) {
      return {
        valid: false,
        num: maxActiveApps,
        error: 'Please enter a number between 1 and 20.',
      };
    }
    if (!/^\d+$/.test(trimmed)) {
      return {
        valid: false,
        num: maxActiveApps,
        error: 'Please enter a whole number between 1 and 20.',
      };
    }
    const parsed = Number(trimmed);
    if (parsed < 1 || parsed > 20) {
      return {
        valid: false,
        num: parsed,
        error: 'Limit must be between 1 and 20 active applications.',
      };
    }
    return { valid: true, num: parsed, error: null };
  };

  const handleMaxActiveAppsChange = (rawValue: string) => {
    setMaxActiveAppsInput(rawValue);
    const check = validateMaxActiveApps(rawValue);
    setMaxActiveAppsError(check.error);
    if (check.valid) {
      setMaxActiveApps(check.num);
    }
  };

  const handleMaxActiveAppsSelect = (val: number) => {
    const clamped = Math.max(1, Math.min(20, Math.round(val)));
    setMaxActiveApps(clamped);
    setMaxActiveAppsInput(String(clamped));
    setMaxActiveAppsError(null);
  };

  const handleResetDefaults = () => {
    setWeights(DEFAULT_WEIGHTS);
    setThresholds(DEFAULT_THRESHOLDS);
    setEligibilityThreshold(DEFAULT_POLICY.eligibilityThreshold);
    toast.success('Scoring weights and rules reset to recommended defaults.');
  };

  const handleDiscard = () => {
    setMaxActiveApps(savedPolicy.maxActiveApps);
    setMaxActiveAppsInput(String(savedPolicy.maxActiveApps));
    setMaxActiveAppsError(null);
    setRetentionMonths(savedPolicy.retentionMonths);
    setReapplicationCooldownDays(savedPolicy.reapplicationCooldownDays);
    setMessagingClosureDays(savedPolicy.messagingClosureDays);
    setAllowHiredElsewhere(savedPolicy.allowHiredElsewhere);
    setEligibilityThreshold(savedPolicy.eligibilityThreshold);
    setGuestTtlHours(savedPolicy.guestTtlHours);
    setGuestMaxAiCalls(savedPolicy.guestMaxAiCalls);

    if (config) {
      if (config.weights) setWeights(config.weights);
      if (config.thresholds) setThresholds(config.thresholds);
    } else {
      setWeights(DEFAULT_WEIGHTS);
      setThresholds(DEFAULT_THRESHOLDS);
    }
    toast('Unsaved changes discarded.');
  };

  const handleSave = async () => {
    const check = validateMaxActiveApps(maxActiveAppsInput);
    if (!check.valid) {
      setMaxActiveAppsError(check.error);
      toast.error(check.error || 'Please fix the active application limit before saving.');
      return;
    }

    setIsSaving(true);
    try {
      await updateWeights(weights).unwrap();
      await updateThresholds({
        ...thresholds,
        eligibility_threshold: eligibilityThreshold,
      }).unwrap();
      await api.put('/system-config/recruitment', {
        max_active_applications: check.num,
        retention_months: retentionMonths,
        reapplication_cooldown_days: reapplicationCooldownDays,
        messaging_closure_days: messagingClosureDays,
        allow_hired_elsewhere_withdrawal: allowHiredElsewhere,
        eligibility_threshold: eligibilityThreshold,
        guest_session_ttl_hours: guestTtlHours,
        guest_max_ai_calls: guestMaxAiCalls,
      });

      const nextSaved: RecruitmentPolicyState = {
        maxActiveApps: check.num,
        retentionMonths,
        reapplicationCooldownDays,
        messagingClosureDays,
        allowHiredElsewhere,
        eligibilityThreshold,
        guestTtlHours,
        guestMaxAiCalls,
      };
      setSavedPolicy(nextSaved);
      setMaxActiveApps(check.num);
      setMaxActiveAppsInput(String(check.num));
      setMaxActiveAppsError(null);
      toast.success('System settings saved.');
      refetch();
    } catch (err: any) {
      console.error('Failed to save settings:', err);
      toast.error(err?.data?.detail || 'Could not save settings. Please try again.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleRecalculateApplications = async () => {
    setShowRecalcConfirm(false);
    try {
      const res = await recalculateScores().unwrap();
      if (res?.task_id) {
        setRecalcProgress({ percent: 5, label: 'Starting score update for all jobs' });
        for (let attempt = 0; attempt < 60; attempt++) {
          await new Promise((r) => setTimeout(r, 1000));
          const taskRes = await api.get(`/admins/tasks/${res.task_id}`);
          const taskData = taskRes.data;
          if (
            taskData?.status === 'FAILURE' ||
            (taskData?.ready && taskData?.successful === false)
          ) {
            const errDetail =
              typeof taskData?.result === 'string' && taskData.result
                ? taskData.result
                : 'Score update failed in background task.';
            setRecalcProgress(null);
            toast.error(errDetail);
            return;
          }
          if (taskData?.progress?.percent !== undefined) {
            setRecalcProgress({
              percent: taskData.progress.percent,
              label: `Updating ${taskData.progress.current} of ${taskData.progress.total} applications`,
            });
          }
          if (taskData?.ready) {
            const count = taskData?.result?.updated_applications ?? 0;
            setRecalcProgress(null);
            dispatch(
              apiSlice.util.invalidateTags([
                'Applications',
                'Dashboard',
                'Candidates',
                'Shortlists',
              ])
            );
            toast.success(`Updated match scores for ${count} applications.`);
            return;
          }
        }
        setRecalcProgress(null);
        dispatch(
          apiSlice.util.invalidateTags([
            'Applications',
            'Dashboard',
            'Candidates',
            'Shortlists',
          ])
        );
        toast.success(res?.message || 'Score recalculation is running in the background.');
      } else {
        const updatedCount = res?.updated_applications ?? 0;
        dispatch(
          apiSlice.util.invalidateTags([
            'Applications',
            'Dashboard',
            'Candidates',
            'Shortlists',
          ])
        );
        toast.success(`Updated scores for ${updatedCount} candidate applications.`);
      }
    } catch (err: any) {
      setRecalcProgress(null);
      console.error('Failed to recalculate scores:', err);
      toast.error(err?.data?.detail || 'Could not update application scores.');
    }
  };

  const handleTriggerContinuousRetrain = async () => {
    try {
      const res = await triggerMLRetrain().unwrap();
      toast.success(
        res?.message || 'Matching model refresh started in the background.'
      );
    } catch (err: any) {
      toast.error(err?.data?.detail || 'Could not start matching model refresh.');
    }
  };

  const handleRunCleanup = async (dryRun: boolean) => {
    setIsRunningRetention(true);
    try {
      const res = await api.post('/system-config/retention/run', { dry_run: dryRun });
      if (dryRun) {
        toast.success(
          `Test run finished: ${res.data?.candidates_anonymized ?? 0} account(s) and ${
            res.data?.applications_anonymized ?? 0
          } application(s) are ready for cleanup (${res.data?.skipped_active ?? 0} active skipped).`
        );
      } else {
        setConfirmLiveCleanup(false);
        toast.success(
          `Cleanup finished: ${res.data?.candidates_anonymized ?? 0} account(s), ${
            res.data?.applications_anonymized ?? 0
          } application(s), and ${res.data?.files_deleted ?? 0} old file(s) cleaned.`
        );
      }
      loadRetentionLogs();
    } catch (err: any) {
      toast.error(
        err?.response?.data?.detail ||
          (dryRun ? 'Cleanup preview failed.' : 'Data cleanup failed.')
      );
    } finally {
      setIsRunningRetention(false);
    }
  };

  const totalWeight =
    weights.skills_weight +
    weights.experience_weight +
    weights.education_weight +
    weights.certifications_weight +
    (weights.completeness_weight || 0.05);
  const totalWeightPct = Math.round(totalWeight * 100);
  const isBalanced = Math.abs(totalWeight - 1.0) <= 0.01;

  const weightFields: Array<{
    key: keyof MatchingWeights;
    label: string;
    defaultHint: string;
    description: string;
    color: string;
  }> = [
    {
      key: 'skills_weight',
      label: 'Skills',
      defaultHint: 'Default 40%',
      description: 'How closely the candidate\u2019s skills match what the job requires.',
      color: 'bg-rose-500',
    },
    {
      key: 'experience_weight',
      label: 'Work Experience',
      defaultHint: 'Default 30%',
      description: 'Relevant past job titles, duties, and total years of experience.',
      color: 'bg-blue-500',
    },
    {
      key: 'education_weight',
      label: 'Education',
      defaultHint: 'Default 15%',
      description: 'School level, degree, and field of study compared to job needs.',
      color: 'bg-emerald-500',
    },
    {
      key: 'certifications_weight',
      label: 'Certificates & Licenses',
      defaultHint: 'Default 10%',
      description: 'Required or helpful licenses, trainings, and certifications.',
      color: 'bg-violet-500',
    },
    {
      key: 'completeness_weight',
      label: 'Resume Completeness',
      defaultHint: 'Default 5%',
      description: 'Whether contact info, work history, education, and skills are filled in.',
      color: 'bg-amber-500',
    },
  ];

  const NAV_TABS: Array<{
    id: SettingsTabId;
    label: string;
    desc: string;
    icon: React.ReactNode;
  }> = [
    {
      id: 'scoring',
      label: 'Resume Scoring',
      desc: 'Weights, cutoffs, and score refresh',
      icon: <Sliders size={16} />,
    },
    {
      id: 'policies',
      label: 'Hiring Rules & Cleanup',
      desc: 'Limits, chat rules, and old records',
      icon: <Users size={16} />,
    },
    {
      id: 'interviews',
      label: 'Interview & Final Score',
      desc: 'Rating criteria and stage weights',
      icon: <ClipboardList size={16} />,
    },
    {
      id: 'templates',
      label: 'Email & SMS Templates',
      desc: 'Messages sent to applicants',
      icon: <MessageSquare size={16} />,
    },
    {
      id: 'tips',
      label: 'Applicant Resume Tips',
      desc: 'Guide shown to job seekers',
      icon: <Sparkles size={16} />,
    },
  ];

  const showMainSaveBar = activeTab === 'scoring' || activeTab === 'policies';

  return (
    <div className="bg-slate-50 text-slate-900 antialiased min-h-screen font-['Inter',_sans-serif] flex flex-col overflow-x-clip">
      <Helmet>
        <title>System Settings | Mariwasa Recruitment Admin Portal</title>
      </Helmet>

      <Header />

      <div className="flex flex-1 min-w-0">
        <Sidebar />

        <main className="flex-1 min-w-0 w-full overflow-x-clip">
          {/* Executive Page Header */}
          <section className="bg-white border-b border-slate-200 px-4 sm:px-6 xl:px-8 py-5 sm:py-6">
            <div className="w-full max-w-none flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-rose-50 border border-rose-100 text-xs font-semibold text-[#D10043]">
                  <Settings2 size={13} />
                  <span>Admin Configuration</span>
                </div>
                <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-slate-950">
                  System Settings
                </h1>
                <p className="text-xs sm:text-sm text-slate-600 max-w-2xl leading-relaxed">
                  Control how resumes are scored, set applicant limits and data cleanup rules, edit interview rating items, and customize messages sent to candidates.
                </p>
              </div>

              <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-emerald-50 border border-emerald-200/90 text-emerald-800 text-xs font-semibold w-fit shrink-0">
                <span className="w-2 h-2 rounded-full bg-emerald-500" />
                <span>Scoring Engine Ready</span>
              </div>
            </div>
          </section>

          {/* Main Workspace Body */}
          <section className="w-full max-w-none px-4 sm:px-6 xl:px-8 py-5 sm:py-6">
            {isLoading ? (
              <div className="bg-white border border-slate-200 rounded-2xl py-20 text-center shadow-2xs">
                <div className="w-9 h-9 border-2 border-[#D10043] border-t-transparent rounded-full animate-spin mx-auto mb-3" />
                <p className="text-sm font-semibold text-slate-800">
                  Loading system settings
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Fetching saved weights and hiring rules
                </p>
              </div>
            ) : (
              <>
                {/* Mobile / Tablet / Small-Laptop Horizontal Category Tabs (< xl) */}
                <div className="xl:hidden mb-5 overflow-x-auto pb-1 max-w-full">
                  <div className="flex items-center gap-2 min-w-max">
                    {NAV_TABS.map((tab) => {
                      const isActive = activeTab === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setActiveTab(tab.id)}
                          className={`inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                            isActive
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          <span className={isActive ? 'text-rose-300' : 'text-slate-400'}>
                            {tab.icon}
                          </span>
                          <span>{tab.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Desktop 2-Column Workspace (Sticky Left Section Menu + Clean Right Panel) */}
                <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
                  {/* Left Section Menu */}
                  <aside className="hidden xl:block xl:col-span-3">
                    <div className="bg-white border border-slate-200/90 rounded-2xl p-4 shadow-2xs sticky top-24 space-y-3">
                      <div className="px-2 pb-2 border-b border-slate-100">
                        <p className="text-xs font-semibold text-slate-500">
                          Settings Sections
                        </p>
                      </div>

                      <nav className="space-y-1.5" aria-label="System settings categories">
                        {NAV_TABS.map((tab) => {
                          const isActive = activeTab === tab.id;
                          return (
                            <button
                              key={tab.id}
                              type="button"
                              onClick={() => setActiveTab(tab.id)}
                              className={`w-full flex items-center gap-3 px-3 py-3 rounded-xl text-left transition-colors cursor-pointer border ${
                                isActive
                                  ? 'bg-slate-900 text-white border-slate-900'
                                  : 'bg-white text-slate-700 border-transparent hover:bg-slate-50 hover:text-slate-950'
                              }`}
                            >
                              <div
                                className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                                  isActive
                                    ? 'bg-white/15 text-white'
                                    : 'bg-slate-100 text-slate-500'
                                }`}
                              >
                                {tab.icon}
                              </div>
                              <div className="min-w-0 flex-1">
                                <span className="block text-sm font-semibold leading-snug">
                                  {tab.label}
                                </span>
                                <span
                                  className={`block text-xs mt-0.5 leading-snug ${
                                    isActive ? 'text-slate-300' : 'text-slate-500'
                                  }`}
                                >
                                  {tab.desc}
                                </span>
                              </div>
                              {isActive && (
                                <ChevronRight size={15} className="text-rose-300 shrink-0" />
                              )}
                            </button>
                          );
                        })}
                      </nav>
                    </div>
                  </aside>

                  {/* Right Active Section Content */}
                  <div className="xl:col-span-9 min-w-0 space-y-5 sm:space-y-6">
                    {/* ─── TAB 1: RESUME SCORING ─── */}
                    {activeTab === 'scoring' && (
                      <div className="space-y-6">
                        {/* Unbalanced Weight Notice */}
                        {!isBalanced && (
                          <div className="bg-amber-50 border border-amber-200 text-amber-950 p-4 sm:p-5 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div className="flex items-start gap-3">
                              <AlertTriangle
                                size={19}
                                className="text-amber-600 shrink-0 mt-0.5"
                              />
                              <div>
                                <h3 className="font-semibold text-sm">
                                  Weights currently add up to {totalWeightPct}% (recommended: 100%)
                                </h3>
                                <p className="text-xs text-amber-800 mt-0.5 leading-relaxed">
                                  Click Balance to 100% so each category weight shows an exact percentage of the total score.
                                </p>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={handleAutoBalance}
                              className="w-full sm:w-auto sm:self-center px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-semibold transition-colors shrink-0 cursor-pointer inline-flex items-center justify-center gap-1.5"
                            >
                              <Scale size={14} />
                              <span>Balance to 100%</span>
                            </button>
                          </div>
                        )}

                        {/* Card 1: Resume Scoring Weights */}
                        <section className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-6 shadow-2xs space-y-5">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
                            <div className="flex items-start gap-3">
                              <div className="w-10 h-10 rounded-xl bg-rose-50 text-[#D10043] border border-rose-100 flex items-center justify-center shrink-0 mt-0.5">
                                <Sliders size={18} />
                              </div>
                              <div>
                                <h2 className="text-base font-semibold text-slate-950">
                                  Resume Scoring Weights
                                </h2>
                                <p className="text-xs sm:text-sm text-slate-500 mt-0.5 leading-relaxed">
                                  Choose how much each section of a candidate&apos;s resume counts toward their job match score.
                                </p>
                              </div>
                            </div>

                            <span
                              className={`self-start sm:self-center px-3 py-1 rounded-full text-xs font-semibold border whitespace-nowrap tabular-nums ${
                                isBalanced
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : 'bg-amber-50 text-amber-800 border-amber-200'
                              }`}
                            >
                              Total: {totalWeightPct}%
                            </span>
                          </div>

                          {/* Visual Proportion Bar */}
                          <div className="space-y-2">
                            <div className="bg-slate-100 h-3 rounded-full overflow-hidden flex border border-slate-200/70">
                              {weightFields.map((field) => {
                                const val = weights[field.key] ?? 0;
                                const share = totalWeight > 0 ? (val / totalWeight) * 100 : 0;
                                return (
                                  <div
                                    key={field.key}
                                    style={{ width: `${share}%` }}
                                    className={`${field.color} transition-all duration-300 h-full`}
                                    title={`${field.label}: ${Math.round(val * 100)}%`}
                                  />
                                );
                              })}
                            </div>
                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                              {weightFields.map((field) => (
                                <span
                                  key={field.key}
                                  className="inline-flex items-center gap-1.5"
                                >
                                  <span
                                    className={`w-2 h-2 rounded-full ${field.color}`}
                                  />
                                  <span>
                                    {field.label}:{' '}
                                    <strong className="font-semibold text-slate-900 tabular-nums">
                                      {Math.round((weights[field.key] ?? 0) * 100)}%
                                    </strong>
                                  </span>
                                </span>
                              ))}
                            </div>
                          </div>

                          {/* Weight Sliders */}
                          <div className="space-y-3.5">
                            {weightFields.map((item) => {
                              const val = weights[item.key] ?? 0;
                              const pct = Math.round(val * 100);
                              return (
                                <div
                                  key={item.key}
                                  className="bg-slate-50/85 hover:bg-slate-50 transition-colors p-4 rounded-xl border border-slate-200/80 space-y-2.5"
                                >
                                  <div className="flex items-start sm:items-center justify-between gap-3">
                                    <div>
                                      <div className="flex flex-wrap items-center gap-2">
                                        <span
                                          className={`w-2.5 h-2.5 rounded-full ${item.color} shrink-0`}
                                        />
                                        <span className="text-sm font-semibold text-slate-900">
                                          {item.label}
                                        </span>
                                        <span className="text-xs text-slate-500">
                                          ({item.defaultHint})
                                        </span>
                                      </div>
                                      <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                                        {item.description}
                                      </p>
                                    </div>
                                    <span className="text-sm font-semibold text-[#D10043] bg-white px-3 py-1 rounded-lg border border-slate-200 tabular-nums shrink-0">
                                      {pct}%
                                    </span>
                                  </div>

                                  <input
                                    type="range"
                                    aria-label={`${item.label} weight`}
                                    min="0"
                                    max="1"
                                    step="0.01"
                                    value={val}
                                    onChange={(e) =>
                                      handleWeightChange(item.key, e.target.value)
                                    }
                                    className="w-full accent-[#D10043] cursor-pointer"
                                  />
                                </div>
                              );
                            })}
                          </div>

                          {/* Weight Utility Buttons */}
                          <div className="pt-4 border-t border-slate-100 grid grid-cols-1 min-[380px]:grid-cols-2 sm:flex sm:flex-wrap sm:justify-end gap-2.5">
                            <button
                              type="button"
                              onClick={handleAutoBalance}
                              className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-semibold text-xs transition-colors cursor-pointer inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                            >
                              <Scale size={14} className="text-slate-500 shrink-0" />
                              <span>Balance to 100%</span>
                            </button>
                            <button
                              type="button"
                              onClick={handleResetDefaults}
                              className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-semibold text-xs transition-colors cursor-pointer inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                            >
                              <RefreshCw size={14} className="text-slate-500 shrink-0" />
                              <span>Reset to Defaults</span>
                            </button>
                          </div>
                        </section>

                        {/* Card 2: Matching Rules & Cutoffs */}
                        <section className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-6 shadow-2xs space-y-5">
                          <div className="flex items-start gap-3 pb-4 border-b border-slate-100">
                            <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 border border-blue-100 flex items-center justify-center shrink-0 mt-0.5">
                              <SlidersHorizontal size={18} />
                            </div>
                            <div>
                              <h2 className="text-base font-semibold text-slate-950">
                                Matching Rules &amp; Score Cutoffs
                              </h2>
                              <p className="text-xs sm:text-sm text-slate-500 mt-0.5 leading-relaxed">
                                Fine-tune how strict skill matching is and set the default qualifying score levels.
                              </p>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            {/* Spelling & Word Flexibility */}
                            <div className="p-4 rounded-xl bg-slate-50/85 border border-slate-200/80 flex flex-col justify-between gap-3">
                              <div>
                                <div className="flex justify-between items-center gap-2 mb-1">
                                  <label
                                    htmlFor="fuzzy-threshold"
                                    className="text-sm font-semibold text-slate-900 flex items-center gap-1.5"
                                  >
                                    <Target size={14} className="text-[#D10043] shrink-0" />
                                    <span>Spelling &amp; Word Flexibility</span>
                                  </label>
                                  <span className="text-xs font-semibold text-slate-800 bg-white px-2.5 py-0.5 rounded-lg border border-slate-200 tabular-nums">
                                    {Math.round(thresholds.fuzzy_match_threshold * 100)}%
                                  </span>
                                </div>
                                <p className="text-xs text-slate-600 leading-relaxed">
                                  How closely words must match to count small typos or spelling differences as the same skill.
                                </p>
                              </div>
                              <div>
                                <input
                                  id="fuzzy-threshold"
                                  type="range"
                                  min="0.50"
                                  max="1.00"
                                  step="0.05"
                                  value={thresholds.fuzzy_match_threshold}
                                  onChange={(e) =>
                                    handleThresholdChange(
                                      'fuzzy_match_threshold',
                                      e.target.value
                                    )
                                  }
                                  className="w-full accent-[#D10043] cursor-pointer"
                                />
                                <div className="flex justify-between gap-1 text-[10px] sm:text-[11px] text-slate-500 mt-1">
                                  <span>50% (Flexible)</span>
                                  <span>75% (Recommended)</span>
                                  <span>100% (Exact)</span>
                                </div>
                              </div>
                            </div>

                            {/* Default Job Fit Cutoff */}
                            <div className="p-4 rounded-xl bg-slate-50/85 border border-slate-200/80 flex flex-col justify-between gap-3">
                              <div>
                                <div className="flex justify-between items-center gap-2 mb-1">
                                  <label
                                    htmlFor="eligibility-cutoff"
                                    className="text-sm font-semibold text-slate-900 flex items-center gap-1.5"
                                  >
                                    <Percent size={14} className="text-[#D10043] shrink-0" />
                                    <span>Default Job Fit Cutoff</span>
                                  </label>
                                  <span className="text-xs font-semibold text-slate-800 bg-white px-2.5 py-0.5 rounded-lg border border-slate-200 tabular-nums">
                                    {eligibilityThreshold}%
                                  </span>
                                </div>
                                <p className="text-xs text-slate-600 leading-relaxed">
                                  Default score (80%) used to check if a candidate fits a specific job. Can be changed per job. Candidates never see percentages.
                                </p>
                              </div>
                              <div>
                                <input
                                  id="eligibility-cutoff"
                                  type="range"
                                  min="0"
                                  max="100"
                                  step="5"
                                  value={eligibilityThreshold}
                                  onChange={(e) =>
                                    setEligibilityThreshold(Number(e.target.value) || 0)
                                  }
                                  className="w-full accent-[#D10043] cursor-pointer"
                                />
                                <div className="flex justify-between gap-1 text-[10px] sm:text-[11px] text-slate-500 mt-1">
                                  <span>0%</span>
                                  <span>80% (Default)</span>
                                  <span>100%</span>
                                </div>
                              </div>
                            </div>

                            {/* Minimum Qualifying Score */}
                            <div className="p-4 rounded-xl bg-slate-50/85 border border-slate-200/80 flex flex-col justify-between gap-3">
                              <div>
                                <div className="flex justify-between items-center gap-2 mb-1">
                                  <label
                                    htmlFor="min-qualifying-score"
                                    className="text-sm font-semibold text-slate-900 flex items-center gap-1.5"
                                  >
                                    <Percent size={14} className="text-[#D10043] shrink-0" />
                                    <span>Minimum Qualifying Score</span>
                                  </label>
                                  <span className="text-xs font-semibold text-slate-800 bg-white px-2.5 py-0.5 rounded-lg border border-slate-200 tabular-nums">
                                    {thresholds.minimum_match_score}%
                                  </span>
                                </div>
                                <p className="text-xs text-slate-600 leading-relaxed">
                                  Lowest overall match score required for an application to be marked as qualified.
                                </p>
                              </div>
                              <div>
                                <input
                                  id="min-qualifying-score"
                                  type="range"
                                  min="10"
                                  max="80"
                                  step="5"
                                  value={thresholds.minimum_match_score}
                                  onChange={(e) =>
                                    handleThresholdChange(
                                      'minimum_match_score',
                                      e.target.value
                                    )
                                  }
                                  className="w-full accent-[#D10043] cursor-pointer"
                                />
                                <div className="flex justify-between gap-1 text-[10px] sm:text-[11px] text-slate-500 mt-1">
                                  <span>10% (Open)</span>
                                  <span>30% (Standard)</span>
                                  <span>80% (Strict)</span>
                                </div>
                              </div>
                            </div>

                            {/* Related Skills Bonus Limit */}
                            <div className="p-4 rounded-xl bg-slate-50/85 border border-slate-200/80 flex flex-col justify-between gap-3">
                              <div>
                                <div className="flex justify-between items-center gap-2 mb-1">
                                  <span className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                                    <ShieldCheck size={14} className="text-[#D10043] shrink-0" />
                                    <span>Related Skills Bonus Limit</span>
                                  </span>
                                  <span className="text-xs font-semibold text-slate-800 bg-white px-2.5 py-0.5 rounded-lg border border-slate-200 tabular-nums">
                                    {thresholds.transferable_skills_cap} pts max
                                  </span>
                                </div>
                                <p className="text-xs text-slate-600 leading-relaxed">
                                  Maximum extra points given for useful general or related skills when exact technical skills are missing.
                                </p>
                              </div>
                              <div className="grid grid-cols-6 gap-1.5">
                                {[0, 1, 2, 3, 4, 5].map((cap) => (
                                  <button
                                    key={cap}
                                    type="button"
                                    aria-pressed={thresholds.transferable_skills_cap === cap}
                                    onClick={() =>
                                      handleThresholdChange(
                                        'transferable_skills_cap',
                                        cap.toString()
                                      )
                                    }
                                    className={`h-9 w-full rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                                      thresholds.transferable_skills_cap === cap
                                        ? 'bg-[#D10043] border-[#D10043] text-white'
                                        : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                                    }`}
                                  >
                                    {cap}
                                  </button>
                                ))}
                              </div>
                            </div>
                          </div>
                        </section>

                        {/* Card 3: Score Update & Model Maintenance (2-Column Row) */}
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                          {/* Update Existing Applications */}
                          <section className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-2xs flex flex-col justify-between gap-4">
                            <div className="flex items-start gap-3">
                              <div className="w-10 h-10 rounded-xl bg-rose-50 text-[#D10043] border border-rose-100 flex items-center justify-center shrink-0 mt-0.5">
                                <RefreshCw size={17} />
                              </div>
                              <div>
                                <h3 className="text-sm font-semibold text-slate-950">
                                  Update Existing Application Scores
                                </h3>
                                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                                  Re-score all submitted applications across every job using your latest saved weights and cutoffs.
                                </p>
                              </div>
                            </div>

                            <div className="space-y-2.5">
                              <button
                                type="button"
                                onClick={() => setShowRecalcConfirm(true)}
                                disabled={isRecalculating || Boolean(recalcProgress)}
                                className="w-full py-2.5 px-4 rounded-xl border border-rose-200 bg-rose-50/70 hover:bg-rose-50 text-[#D10043] font-semibold text-xs sm:text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
                              >
                                <RefreshCw
                                  size={14}
                                  className={
                                    isRecalculating || recalcProgress ? 'animate-spin' : ''
                                  }
                                />
                                <span>
                                  {recalcProgress
                                    ? `${recalcProgress.label} (${recalcProgress.percent}%)`
                                    : isRecalculating
                                      ? 'Updating Scores'
                                      : 'Recalculate All Scores'}
                                </span>
                              </button>

                              {recalcProgress && (
                                <div className="w-full h-2 bg-rose-100 rounded-full overflow-hidden">
                                  <div
                                    className="h-full bg-[#D10043] transition-all duration-300"
                                    style={{ width: `${recalcProgress.percent}%` }}
                                  />
                                </div>
                              )}
                            </div>
                          </section>

                          {/* Refresh Matching Model */}
                          <section className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-2xs flex flex-col justify-between gap-4">
                            <div className="flex items-start gap-3">
                              <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 border border-indigo-100 flex items-center justify-center shrink-0 mt-0.5">
                                <Cpu size={17} />
                              </div>
                              <div>
                                <div className="flex flex-wrap items-center gap-2">
                                  <h3 className="text-sm font-semibold text-slate-950">
                                    Refresh Matching Model
                                  </h3>
                                  <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-semibold">
                                    Background Task
                                  </span>
                                </div>
                                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                                  Learn from recent HR hiring decisions to improve future candidate rankings automatically without interrupting the portal.
                                </p>
                              </div>
                            </div>

                            <button
                              type="button"
                              onClick={handleTriggerContinuousRetrain}
                              disabled={isRetraining}
                              className="w-full py-2.5 px-4 rounded-xl border border-indigo-200 bg-indigo-50/70 hover:bg-indigo-50 text-indigo-700 font-semibold text-xs sm:text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
                            >
                              <Zap size={14} />
                              <span>
                                {isRetraining
                                  ? 'Starting Refresh'
                                  : 'Refresh Matching Model'}
                              </span>
                            </button>
                          </section>
                        </div>
                      </div>
                    )}

                    {/* ─── TAB 2: HIRING RULES & DATA CLEANUP ─── */}
                    {activeTab === 'policies' && (
                      <div className="space-y-6">
                        {/* Card 1: Application Limits */}
                        <section className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-6 shadow-2xs space-y-5">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
                            <div className="flex items-start gap-3">
                              <div className="w-10 h-10 rounded-xl bg-rose-50 text-[#D10043] border border-rose-100 flex items-center justify-center shrink-0 mt-0.5">
                                <Users size={18} />
                              </div>
                              <div>
                                <h2 className="text-base font-semibold text-slate-950">
                                  Application Limits per Candidate
                                </h2>
                                <p className="text-xs sm:text-sm text-slate-500 mt-0.5 leading-relaxed">
                                  Set how many open jobs one candidate can apply to at the same time.
                                </p>
                              </div>
                            </div>

                            <span className="self-start sm:self-center px-3 py-1 rounded-full bg-rose-50 text-[#D10043] border border-rose-200 text-xs font-semibold tabular-nums">
                              Current Limit: {maxActiveApps}
                            </span>
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-stretch">
                            <div className="p-4 sm:p-5 rounded-xl bg-slate-50/85 border border-slate-200/80 flex flex-col justify-between gap-4">
                              <div>
                                <label
                                  htmlFor="max-active-apps"
                                  className="block text-sm font-semibold text-slate-900"
                                >
                                  Maximum Active Applications
                                </label>
                                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                                  Limits how many active applications one candidate can hold at once (Default: 3). Helps prevent spam while still letting applicants apply across teams.
                                </p>
                              </div>

                              <div>
                                <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
                                  <input
                                    id="max-active-apps"
                                    type="number"
                                    inputMode="numeric"
                                    min={1}
                                    max={20}
                                    step={1}
                                    value={maxActiveAppsInput}
                                    onChange={(e) =>
                                      handleMaxActiveAppsChange(e.target.value)
                                    }
                                    aria-invalid={Boolean(maxActiveAppsError)}
                                    aria-describedby="max-active-apps-feedback"
                                    className={`${NUMBER_INPUT_CLS} ${
                                      maxActiveAppsError
                                        ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-500/15'
                                        : ''
                                    }`}
                                  />
                                  <span className="text-xs sm:text-sm text-slate-600 font-medium">
                                    active applications per person
                                  </span>
                                </div>
                                <p
                                  id="max-active-apps-feedback"
                                  aria-live="polite"
                                  className={`mt-2 text-xs leading-relaxed ${
                                    maxActiveAppsError
                                      ? 'font-semibold text-rose-600'
                                      : 'text-slate-500'
                                  }`}
                                >
                                  {maxActiveAppsError || 'Allowed range: 1 to 20 (Default: 3)'}
                                </p>
                              </div>
                            </div>

                            <div className="p-4 sm:p-5 rounded-xl bg-slate-50/85 border border-slate-200/80 flex flex-col justify-between gap-4">
                              <div>
                                <span className="block text-sm font-semibold text-slate-900">
                                  Quick Limit Presets
                                </span>
                                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                                  Submitted, Under Review, Shortlisted, and Scheduled applications count toward this limit. Rejected, Withdrawn, and Hired ones do not count.
                                </p>
                              </div>

                              <div>
                                <div className="grid grid-cols-5 gap-2">
                                  {[1, 2, 3, 5, 10].map((preset) => (
                                    <button
                                      key={preset}
                                      type="button"
                                      aria-pressed={
                                        !maxActiveAppsError && maxActiveApps === preset
                                      }
                                      onClick={() => handleMaxActiveAppsSelect(preset)}
                                      className={`h-10 w-full rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
                                        !maxActiveAppsError && maxActiveApps === preset
                                          ? 'bg-[#D10043] border-[#D10043] text-white'
                                          : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                                      }`}
                                    >
                                      {preset}
                                    </button>
                                  ))}
                                </div>
                                <p className="mt-2 text-xs text-slate-500">
                                  Applies to new applications as soon as you save.
                                </p>
                              </div>
                            </div>
                          </div>
                        </section>

                        {/* Card 2: Hiring, Chat & Guest Rules */}
                        <section className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-6 shadow-2xs space-y-5">
                          <div className="pb-4 border-b border-slate-100">
                            <h2 className="text-base font-semibold text-slate-950">
                              Hiring, Messaging &amp; Guest Rules
                            </h2>
                            <p className="text-xs sm:text-sm text-slate-500 mt-0.5 leading-relaxed">
                              Manage record keeping timelines, message closure periods, reapplication waiting days, and guest visitor limits.
                            </p>
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <div className="p-4 rounded-xl bg-slate-50/85 border border-slate-200/80 flex flex-col justify-between gap-3">
                              <div>
                                <label
                                  htmlFor="retention-months"
                                  className="block text-sm font-semibold text-slate-900"
                                >
                                  Keep Old Records For (Months)
                                </label>
                                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                                  How long to keep deactivated accounts and finished applications before removing personal details. Active applicants are never removed.
                                </p>
                              </div>
                              <div className="flex flex-wrap items-center gap-2.5">
                                <input
                                  id="retention-months"
                                  type="number"
                                  min={1}
                                  max={120}
                                  value={retentionMonths}
                                  onChange={(e) =>
                                    setRetentionMonths(
                                      Math.max(
                                        1,
                                        Math.min(120, Number(e.target.value) || 12)
                                      )
                                    )
                                  }
                                  className={NUMBER_INPUT_CLS}
                                />
                                <span className="text-xs text-slate-500">months (Default: 12)</span>
                              </div>
                            </div>

                            <div className="p-4 rounded-xl bg-slate-50/85 border border-slate-200/80 flex flex-col justify-between gap-3">
                              <div>
                                <label
                                  htmlFor="messaging-closure-days"
                                  className="block text-sm font-semibold text-slate-900"
                                >
                                  Close Chat After Decision (Days)
                                </label>
                                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                                  Days after an application finishes before messages become read-only. Withdrawn applications close immediately.
                                </p>
                              </div>
                              <div className="flex flex-wrap items-center gap-2.5">
                                <input
                                  id="messaging-closure-days"
                                  type="number"
                                  min={1}
                                  max={365}
                                  value={messagingClosureDays}
                                  onChange={(e) =>
                                    setMessagingClosureDays(
                                      Math.max(
                                        1,
                                        Math.min(365, Number(e.target.value) || 30)
                                      )
                                    )
                                  }
                                  className={NUMBER_INPUT_CLS}
                                />
                                <span className="text-xs text-slate-500">days (Default: 30)</span>
                              </div>
                            </div>

                            <div className="p-4 rounded-xl bg-slate-50/85 border border-slate-200/80 flex flex-col justify-between gap-3">
                              <div>
                                <label
                                  htmlFor="reapp-cooldown-days"
                                  className="block text-sm font-semibold text-slate-900"
                                >
                                  Waiting Period Before Reapplying After Not Selected (Days)
                                </label>
                                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                                  Number of days an applicant marked Not Selected must wait before reapplying to the same position. Default is 90 days (3 months). Set to 0 for no waiting period.
                                </p>
                              </div>
                              <div className="flex flex-wrap items-center gap-2.5">
                                <input
                                  id="reapp-cooldown-days"
                                  type="number"
                                  min={0}
                                  max={365}
                                  value={reapplicationCooldownDays}
                                  onChange={(e) =>
                                    setReapplicationCooldownDays(
                                      Math.max(0, Math.min(365, Number(e.target.value) || 0))
                                    )
                                  }
                                  className={NUMBER_INPUT_CLS}
                                />
                                <span className="text-xs text-slate-500">days (90 = 3 months, 0 = None)</span>
                              </div>
                            </div>

                            <div className="p-4 rounded-xl bg-slate-50/85 border border-slate-200/80 flex flex-col justify-between gap-3">
                              <div>
                                <span className="block text-sm font-semibold text-slate-900">
                                  Allow &ldquo;Hired Elsewhere in Company&rdquo; Option
                                </span>
                                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                                  When turned on, HR can mark a candidate&apos;s other open applications as withdrawn if they were hired into another company role.
                                </p>
                              </div>
                              <label className="inline-flex items-center gap-2.5 text-xs sm:text-sm font-semibold text-slate-800 cursor-pointer pt-1">
                                <input
                                  type="checkbox"
                                  checked={allowHiredElsewhere}
                                  onChange={(e) => setAllowHiredElsewhere(e.target.checked)}
                                  className="w-4 h-4 rounded border-slate-300 accent-[#D10043] cursor-pointer"
                                />
                                <span>
                                  {allowHiredElsewhere
                                    ? 'Enabled for HR Staff'
                                    : 'Disabled (Default)'}
                                </span>
                              </label>
                            </div>

                            <div className="p-4 rounded-xl bg-slate-50/85 border border-slate-200/80 flex flex-col justify-between gap-3">
                              <div>
                                <label
                                  htmlFor="guest-ttl-hours"
                                  className="block text-sm font-semibold text-slate-900"
                                >
                                  Guest Session Time Limit (Hours)
                                </label>
                                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                                  Temporary guest forms and uploaded resume files are automatically removed after this many hours of no activity.
                                </p>
                              </div>
                              <div className="flex flex-wrap items-center gap-2.5">
                                <input
                                  id="guest-ttl-hours"
                                  type="number"
                                  min={1}
                                  max={168}
                                  value={guestTtlHours}
                                  onChange={(e) =>
                                    setGuestTtlHours(
                                      Math.max(
                                        1,
                                        Math.min(168, Number(e.target.value) || 24)
                                      )
                                    )
                                  }
                                  className={NUMBER_INPUT_CLS}
                                />
                                <span className="text-xs text-slate-500">hours (Default: 24)</span>
                              </div>
                            </div>

                            <div className="p-4 rounded-xl bg-slate-50/85 border border-slate-200/80 flex flex-col justify-between gap-3">
                              <div>
                                <label
                                  htmlFor="guest-max-ai-calls"
                                  className="block text-sm font-semibold text-slate-900"
                                >
                                  Max Resume Checks per Guest Visit
                                </label>
                                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                                  Limits how many times a guest visitor can check their resume before creating an account or signing in.
                                </p>
                              </div>
                              <div className="flex flex-wrap items-center gap-2.5">
                                <input
                                  id="guest-max-ai-calls"
                                  type="number"
                                  min={1}
                                  max={20}
                                  value={guestMaxAiCalls}
                                  onChange={(e) =>
                                    setGuestMaxAiCalls(
                                      Math.max(1, Math.min(20, Number(e.target.value) || 3))
                                    )
                                  }
                                  className={NUMBER_INPUT_CLS}
                                />
                                <span className="text-xs text-slate-500">checks (Default: 3)</span>
                              </div>
                            </div>
                          </div>
                        </section>

                        {/* Card 3: Old Data Cleanup & Run History */}
                        <section className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-6 shadow-2xs space-y-4">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100">
                            <div className="flex items-start gap-3">
                              <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 border border-amber-100 flex items-center justify-center shrink-0 mt-0.5">
                                <Trash2 size={17} />
                              </div>
                              <div>
                                <h2 className="text-base font-semibold text-slate-950">
                                  Old Data Cleanup
                                </h2>
                                <p className="text-xs sm:text-sm text-slate-500 mt-0.5 leading-relaxed">
                                  Preview or clean up personal details and old resume files past {retentionMonths}{' '}
                                  {retentionMonths === 1 ? 'month' : 'months'}. Hiring numbers stay saved, and active applicants are never touched.
                                </p>
                              </div>
                            </div>

                            <div className="grid grid-cols-1 min-[420px]:grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto shrink-0">
                              <button
                                type="button"
                                disabled={isRunningRetention}
                                onClick={() => handleRunCleanup(true)}
                                className="w-full sm:w-auto px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer disabled:opacity-50 text-center whitespace-nowrap"
                              >
                                Preview Cleanup (Test Run)
                              </button>
                              <button
                                type="button"
                                disabled={isRunningRetention}
                                onClick={() => setConfirmLiveCleanup(true)}
                                className="w-full sm:w-auto px-4 py-2 rounded-xl bg-[#D10043] hover:bg-[#b00038] text-white text-xs font-semibold cursor-pointer disabled:opacity-50 text-center whitespace-nowrap"
                              >
                                Run Cleanup Now
                              </button>
                            </div>
                          </div>

                          {/* Inline Cleanup Confirmation */}
                          {confirmLiveCleanup && (
                            <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                              <div className="text-xs sm:text-sm text-rose-950 leading-relaxed">
                                <strong className="font-semibold block">
                                  Confirm live cleanup?
                                </strong>
                                <span>
                                  Personal details and uploaded resume files older than {retentionMonths}{' '}
                                  {retentionMonths === 1 ? 'month' : 'months'} will be permanently removed while keeping overall hiring statistics.
                                </span>
                              </div>
                              <div className="grid grid-cols-2 sm:flex items-center gap-2 w-full sm:w-auto shrink-0">
                                <button
                                  type="button"
                                  onClick={() => setConfirmLiveCleanup(false)}
                                  className="px-3.5 py-2 rounded-lg bg-white border border-slate-300 text-slate-700 text-xs font-semibold hover:bg-slate-50 cursor-pointer text-center"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  disabled={isRunningRetention}
                                  onClick={() => handleRunCleanup(false)}
                                  className="px-3.5 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 text-center whitespace-nowrap"
                                >
                                  {isRunningRetention ? 'Running Cleanup' : 'Yes, Run Cleanup'}
                                </button>
                              </div>
                            </div>
                          )}

                          {/* Cleanup History: Responsive Cards (< xl) + Full Table (xl+) */}
                          {retentionLogs.length > 0 ? (
                            <>
                              <div className="xl:hidden space-y-2.5">
                                {retentionLogs.slice(0, 5).map((log: any) => (
                                  <div
                                    key={log.id}
                                    className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5 text-xs"
                                  >
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <div className="flex items-center gap-2 min-w-0">
                                        <span className="font-semibold text-slate-900">
                                          {log.dry_run ? 'Test Run' : 'Live Cleanup'}
                                        </span>
                                        <span className="text-slate-500 tabular-nums">
                                          · {log.retention_months} months
                                        </span>
                                      </div>
                                      <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold text-[11px]">
                                        {log.status}
                                      </span>
                                    </div>
                                    <p className="text-[11px] text-slate-500">
                                      {log.started_at
                                        ? new Date(log.started_at).toLocaleString()
                                        : '—'}
                                    </p>
                                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-slate-200/70">
                                      <div>
                                        <span className="block text-[11px] text-slate-500">Checked</span>
                                        <span className="font-semibold text-slate-900 tabular-nums">
                                          {log.candidates_evaluated}
                                        </span>
                                      </div>
                                      <div>
                                        <span className="block text-[11px] text-slate-500">Cleaned</span>
                                        <span className="font-semibold text-slate-900 tabular-nums">
                                          {log.candidates_anonymized} acct / {log.applications_anonymized} app
                                        </span>
                                      </div>
                                      <div>
                                        <span className="block text-[11px] text-slate-500">Files Removed</span>
                                        <span className="font-semibold text-slate-900 tabular-nums">
                                          {log.files_deleted}
                                        </span>
                                      </div>
                                      <div>
                                        <span className="block text-[11px] text-slate-500">Active Skipped</span>
                                        <span className="font-semibold text-slate-900 tabular-nums">
                                          {log.skipped_active}
                                        </span>
                                      </div>
                                    </div>
                                  </div>
                                ))}
                              </div>

                              <div className="hidden xl:block overflow-x-auto rounded-xl border border-slate-200 bg-white">
                                <table className="w-full text-left text-xs">
                                  <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
                                    <tr>
                                      <th className="py-2.5 px-3.5">Date</th>
                                      <th className="py-2.5 px-3.5">Run Type</th>
                                      <th className="py-2.5 px-3.5">Keep Period</th>
                                      <th className="py-2.5 px-3.5">Checked</th>
                                      <th className="py-2.5 px-3.5">Cleaned</th>
                                      <th className="py-2.5 px-3.5">Files Removed</th>
                                      <th className="py-2.5 px-3.5">Active Skipped</th>
                                      <th className="py-2.5 px-3.5">Status</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100">
                                    {retentionLogs.slice(0, 5).map((log: any) => (
                                      <tr key={log.id} className="hover:bg-slate-50/70">
                                        <td className="py-2.5 px-3.5 text-slate-700 whitespace-nowrap">
                                          {log.started_at
                                            ? new Date(log.started_at).toLocaleString()
                                            : '—'}
                                        </td>
                                        <td className="py-2.5 px-3.5 font-semibold text-slate-800 whitespace-nowrap">
                                          {log.dry_run ? 'Test Run' : 'Live Cleanup'}
                                        </td>
                                        <td className="py-2.5 px-3.5 tabular-nums">
                                          {log.retention_months} months
                                        </td>
                                        <td className="py-2.5 px-3.5 tabular-nums">
                                          {log.candidates_evaluated}
                                        </td>
                                        <td className="py-2.5 px-3.5 tabular-nums">
                                          {log.candidates_anonymized} accounts /{' '}
                                          {log.applications_anonymized} apps
                                        </td>
                                        <td className="py-2.5 px-3.5 tabular-nums">
                                          {log.files_deleted}
                                        </td>
                                        <td className="py-2.5 px-3.5 tabular-nums">
                                          {log.skipped_active}
                                        </td>
                                        <td className="py-2.5 px-3.5 font-semibold text-emerald-700">
                                          {log.status}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            </>
                          ) : (
                            <p className="text-xs text-slate-500 bg-slate-50 border border-slate-200/80 rounded-xl px-4 py-3">
                              No cleanup runs recorded yet. Click Preview Cleanup (Test Run) to check how many old records are ready.
                            </p>
                          )}
                        </section>
                      </div>
                    )}

                    {/* ─── TAB 3: INTERVIEW & FINAL SCORE ─── */}
                    {activeTab === 'interviews' && <Phase7SystemConfigSection />}

                    {/* ─── TAB 4: EMAIL & SMS TEMPLATES ─── */}
                    {activeTab === 'templates' && (
                      <section className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-6 shadow-2xs space-y-5">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
                          <div className="flex items-start gap-3">
                            <div className="w-10 h-10 rounded-xl bg-rose-50 text-[#D10043] border border-rose-100 flex items-center justify-center shrink-0 mt-0.5">
                              <MessageSquare size={18} />
                            </div>
                            <div>
                              <h2 className="text-base font-semibold text-slate-950">
                                Email &amp; SMS Message Templates
                              </h2>
                              <p className="text-xs sm:text-sm text-slate-500 mt-0.5 leading-relaxed">
                                Edit the default email subjects, email messages, and SMS alerts sent to applicants.
                              </p>
                            </div>
                          </div>
                          <span className="self-start sm:self-center px-3 py-1 rounded-full bg-rose-50 text-[#D10043] border border-rose-200 text-xs font-semibold shrink-0">
                            Email &amp; SMS
                          </span>
                        </div>

                        <NotificationTemplatesEditor />
                      </section>
                    )}

                    {/* ─── TAB 5: APPLICANT RESUME TIPS ─── */}
                    {activeTab === 'tips' && (
                      <section className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-6 shadow-2xs space-y-5">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
                          <div className="flex items-start gap-3">
                            <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 border border-amber-100 flex items-center justify-center shrink-0 mt-0.5">
                              <Sparkles size={18} />
                            </div>
                            <div>
                              <h2 className="text-base font-semibold text-slate-950">
                                Applicant Resume Tips
                              </h2>
                              <p className="text-xs sm:text-sm text-slate-500 mt-0.5 leading-relaxed">
                                Edit the resume formatting tips shown to job seekers when they upload and review their resume.
                              </p>
                            </div>
                          </div>
                          <span className="self-start sm:self-center px-3 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-xs font-semibold shrink-0">
                            Candidate Portal
                          </span>
                        </div>

                        <ResumeTipsEditor />
                      </section>
                    )}

                    {/* Scoped Sticky Save Bar (ONLY on tabs that use the main Save Settings action) */}
                    {showMainSaveBar && (
                      <div className="sticky bottom-3 sm:bottom-4 z-30 bg-white/95 backdrop-blur-md border border-slate-200/90 rounded-2xl p-3.5 sm:p-4 shadow-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-start sm:items-center gap-2.5 text-xs sm:text-[13px] text-slate-600">
                          <CheckCircle2
                            size={16}
                            className="text-emerald-600 shrink-0 mt-0.5 sm:mt-0"
                          />
                          <span>
                            Saved settings take effect right away for new applications and scoring tasks.
                          </span>
                        </div>

                        <div className="grid grid-cols-2 sm:flex items-center gap-2.5 w-full sm:w-auto shrink-0">
                          <button
                            type="button"
                            onClick={handleDiscard}
                            className="w-full sm:w-auto px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-semibold text-xs sm:text-sm inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <RotateCcw size={14} className="shrink-0" />
                            <span>Discard</span>
                          </button>

                          <button
                            type="button"
                            onClick={handleSave}
                            disabled={isSaving || Boolean(maxActiveAppsError)}
                            className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-[#D10043] hover:bg-[#b00038] text-white font-semibold text-xs sm:text-sm inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50 disabled:cursor-not-allowed shadow-2xs cursor-pointer whitespace-nowrap"
                          >
                            <Save size={14} className="shrink-0" />
                            <span>{isSaving ? 'Saving Settings' : 'Save Settings'}</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </>
            )}
          </section>
        </main>
      </div>

      {/* Right-Side Slide-Over Confirmation Drawer for Recalculate Scores */}
      <RecalculateConfirmDrawer
        isOpen={showRecalcConfirm}
        onClose={() => setShowRecalcConfirm(false)}
        onConfirm={handleRecalculateApplications}
      />
    </div>
  );
};

export default SystemSettings;
