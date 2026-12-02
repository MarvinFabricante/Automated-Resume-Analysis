import React, { useState, useEffect } from 'react';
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
  MessageSquare
} from 'lucide-react';
import toast from 'react-hot-toast';
import Header from '../../components/layout/Header';
import Sidebar from '../../components/layout/Sidebar';
import NotificationTemplatesEditor from '../../components/notifications/NotificationTemplatesEditor';
import ResumeTipsEditor from '../../components/admin/ResumeTipsEditor';
import Phase7SystemConfigSection from '../../components/admin/Phase7SystemConfigSection';
import api from '../../services/api';
import { useDispatch } from 'react-redux';
import {
  apiSlice,
  useGetMatchingConfigQuery,
  useUpdateMatchingWeightsMutation,
  useUpdateMatchingThresholdsMutation,
  useRecalculateMatchingScoresMutation,
  useTriggerMLRetrainMutation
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

const DEFAULT_WEIGHTS: MatchingWeights = {
  skills_weight: 0.40,
  experience_weight: 0.30,
  education_weight: 0.15,
  certifications_weight: 0.10,
  completeness_weight: 0.05,
  location_weight: 0.05
};

const DEFAULT_THRESHOLDS: MatchingThresholds = {
  fuzzy_match_threshold: 0.75,
  minimum_match_score: 80.0,
  eligibility_threshold: 80.0,
  transferable_skills_cap: 2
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
  const [recalculateScores, { isLoading: isRecalculating }] = useRecalculateMatchingScoresMutation();
  const [triggerMLRetrain, { isLoading: isRetraining }] = useTriggerMLRetrainMutation();

  const [weights, setWeights] = useState<MatchingWeights>(DEFAULT_WEIGHTS);
  const [thresholds, setThresholds] = useState<MatchingThresholds>(DEFAULT_THRESHOLDS);
  const [maxActiveApps, setMaxActiveApps] = useState<number>(3);
  const [savedMaxActiveApps, setSavedMaxActiveApps] = useState<number>(3);
  const [maxActiveAppsInput, setMaxActiveAppsInput] = useState<string>('3');
  const [maxActiveAppsError, setMaxActiveAppsError] = useState<string | null>(null);
  const [retentionMonths, setRetentionMonths] = useState<number>(12);
  const [reapplicationCooldownDays, setReapplicationCooldownDays] = useState<number>(0);
  const [messagingClosureDays, setMessagingClosureDays] = useState<number>(30);
  const [allowHiredElsewhere, setAllowHiredElsewhere] = useState<boolean>(false);
  const [eligibilityThreshold, setEligibilityThreshold] = useState<number>(80);
  const [guestTtlHours, setGuestTtlHours] = useState<number>(24);
  const [guestMaxAiCalls, setGuestMaxAiCalls] = useState<number>(3);
  const [retentionLogs, setRetentionLogs] = useState<any[]>([]);
  const [isRunningRetention, setIsRunningRetention] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [showRecalcConfirm, setShowRecalcConfirm] = useState<boolean>(false);
  const [recalcProgress, setRecalcProgress] = useState<{ percent: number; label: string } | null>(null);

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
          if (res.data.max_active_applications !== undefined) {
            const serverVal = Number(res.data.max_active_applications) || 3;
            setMaxActiveApps(serverVal);
            setSavedMaxActiveApps(serverVal);
            setMaxActiveAppsInput(String(serverVal));
            setMaxActiveAppsError(null);
          }
          if (res.data.retention_months !== undefined) setRetentionMonths(Number(res.data.retention_months) || 12);
          if (res.data.reapplication_cooldown_days !== undefined) setReapplicationCooldownDays(Number(res.data.reapplication_cooldown_days) || 0);
          if (res.data.messaging_closure_days !== undefined) setMessagingClosureDays(Number(res.data.messaging_closure_days) || 30);
          if (res.data.allow_hired_elsewhere_withdrawal !== undefined) setAllowHiredElsewhere(Boolean(res.data.allow_hired_elsewhere_withdrawal));
          if (res.data.eligibility_threshold !== undefined) setEligibilityThreshold(Number(res.data.eligibility_threshold) ?? 80);
          if (res.data.guest_session_ttl_hours !== undefined) setGuestTtlHours(Number(res.data.guest_session_ttl_hours) || 24);
          if (res.data.guest_max_ai_calls !== undefined) setGuestMaxAiCalls(Number(res.data.guest_max_ai_calls) || 3);
        }
      } catch (err) {
        console.error("Failed to load recruitment config:", err);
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
          experience_weight: config.weights.experience_weight ?? DEFAULT_WEIGHTS.experience_weight,
          education_weight: config.weights.education_weight ?? DEFAULT_WEIGHTS.education_weight,
          certifications_weight: config.weights.certifications_weight ?? DEFAULT_WEIGHTS.certifications_weight,
          completeness_weight: (config.weights as any).completeness_weight ?? config.weights.location_weight ?? DEFAULT_WEIGHTS.completeness_weight,
          location_weight: config.weights.location_weight ?? DEFAULT_WEIGHTS.location_weight,
        });
      }
      if (config.thresholds) {
        setThresholds({
          fuzzy_match_threshold: config.thresholds.fuzzy_match_threshold ?? DEFAULT_THRESHOLDS.fuzzy_match_threshold,
          minimum_match_score: config.thresholds.minimum_match_score ?? DEFAULT_THRESHOLDS.minimum_match_score,
          transferable_skills_cap: config.thresholds.transferable_skills_cap ?? DEFAULT_THRESHOLDS.transferable_skills_cap,
        });
      }
    }
  }, [config]);

  const handleWeightChange = (key: keyof MatchingWeights, rawValue: string) => {
    const val = parseFloat(rawValue) || 0;
    setWeights(prev => ({ ...prev, [key]: Math.max(0, Math.min(1, val)) }));
  };

  const handleThresholdChange = (key: keyof MatchingThresholds, rawValue: string) => {
    const val = parseFloat(rawValue) || 0;
    setThresholds(prev => ({ ...prev, [key]: val }));
  };

  // Auto-normalize weights so they sum to exactly 1.0 (100%)
  const handleAutoBalance = () => {
    const total = (weights.skills_weight + weights.experience_weight + weights.education_weight + weights.certifications_weight + (weights.completeness_weight || 0.05));
    if (total <= 0) {
      setWeights(DEFAULT_WEIGHTS);
      toast.success("Reset weights to standard default distribution.");
      return;
    }
    const factor = 1.0 / total;
    setWeights({
      skills_weight: Math.round(weights.skills_weight * factor * 100) / 100,
      experience_weight: Math.round(weights.experience_weight * factor * 100) / 100,
      education_weight: Math.round(weights.education_weight * factor * 100) / 100,
      certifications_weight: Math.round(weights.certifications_weight * factor * 100) / 100,
      completeness_weight: Math.round((weights.completeness_weight || 0.05) * factor * 100) / 100,
      location_weight: Math.round((weights.location_weight || 0.05) * factor * 100) / 100,
    });
    toast.success("Weights automatically balanced to sum to 100%.");
  };

  const validateMaxActiveApps = (rawValue: string): { valid: boolean; num: number; error: string | null } => {
    const trimmed = rawValue.trim();
    if (!trimmed) {
      return { valid: false, num: maxActiveApps, error: 'Please enter a limit between 1 and 20.' };
    }
    if (!/^\d+$/.test(trimmed)) {
      return { valid: false, num: maxActiveApps, error: 'Enter a whole number between 1 and 20.' };
    }
    const parsed = Number(trimmed);
    if (parsed < 1 || parsed > 20) {
      return { valid: false, num: parsed, error: 'Limit must be between 1 and 20 active applications.' };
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
    setMaxActiveApps(3);
    setMaxActiveAppsInput('3');
    setMaxActiveAppsError(null);
    toast.success("Restored system settings to recommended defaults.");
  };

  const handleDiscard = () => {
    setMaxActiveApps(savedMaxActiveApps);
    setMaxActiveAppsInput(String(savedMaxActiveApps));
    setMaxActiveAppsError(null);
    if (config) {
      if (config.weights) setWeights(config.weights);
      if (config.thresholds) setThresholds(config.thresholds);
      toast("Changes discarded, restored to saved server configuration.", { icon: "↩️" });
    } else {
      setWeights(DEFAULT_WEIGHTS);
      setThresholds(DEFAULT_THRESHOLDS);
    }
  };

  const handleSave = async () => {
    const check = validateMaxActiveApps(maxActiveAppsInput);
    if (!check.valid) {
      setMaxActiveAppsError(check.error);
      toast.error(check.error || 'Please fix the multi-application limit before saving.');
      return;
    }

    setIsSaving(true);
    try {
      await updateWeights(weights).unwrap();
      await updateThresholds({ ...thresholds, eligibility_threshold: eligibilityThreshold }).unwrap();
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
      setSavedMaxActiveApps(check.num);
      setMaxActiveApps(check.num);
      setMaxActiveAppsInput(String(check.num));
      setMaxActiveAppsError(null);
      toast.success("System configuration and application limits saved successfully!");
      refetch();
    } catch (err: any) {
      console.error("Failed to save matching parameters:", err);
      toast.error(err?.data?.detail || "Failed to save configuration. Please try again.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleRecalculateApplications = async () => {
    setShowRecalcConfirm(false);
    try {
      const res = await recalculateScores().unwrap();
      if (res?.task_id) {
        setRecalcProgress({ percent: 5, label: 'Queued recalculation for all jobs...' });
        for (let attempt = 0; attempt < 60; attempt++) {
          await new Promise((r) => setTimeout(r, 1000));
          const taskRes = await api.get(`/admins/tasks/${res.task_id}`);
          const taskData = taskRes.data;
          if (taskData?.status === 'FAILURE' || (taskData?.ready && taskData?.successful === false)) {
            const errDetail =
              typeof taskData?.result === 'string' && taskData.result
                ? taskData.result
                : 'Background score recalculation failed.';
            setRecalcProgress(null);
            toast.error(errDetail);
            return;
          }
          if (taskData?.progress?.percent !== undefined) {
            setRecalcProgress({
              percent: taskData.progress.percent,
              label: `Updating ${taskData.progress.current} of ${taskData.progress.total} applications...`,
            });
          }
          if (taskData?.ready) {
            const count = taskData?.result?.updated_applications ?? 0;
            setRecalcProgress(null);
            dispatch(apiSlice.util.invalidateTags(['Applications', 'Dashboard', 'Candidates', 'Shortlists']));
            toast.success(`Recalculated scores for ${count} applications across all jobs.`);
            return;
          }
        }
        setRecalcProgress(null);
        dispatch(apiSlice.util.invalidateTags(['Applications', 'Dashboard', 'Candidates', 'Shortlists']));
        toast.success(res?.message || "Recalculation is running in the background.");
      } else {
        const updatedCount = res?.updated_applications ?? 0;
        dispatch(apiSlice.util.invalidateTags(['Applications', 'Dashboard', 'Candidates', 'Shortlists']));
        toast.success(`Successfully re-evaluated ${updatedCount} candidate applications with active parameters!`);
      }
    } catch (err: any) {
      setRecalcProgress(null);
      console.error("Failed to recalculate scores:", err);
      toast.error(err?.data?.detail || "Failed to recalculate application scores.");
    }
  };

  const handleTriggerContinuousRetrain = async () => {
    try {
      const res = await triggerMLRetrain().unwrap();
      toast.success(res?.message || "Continuous ML retraining task queued in Celery worker!");
    } catch (err: any) {
      toast.error(err?.data?.detail || "Failed to trigger continuous ML retraining.");
    }
  };

  const totalWeight = weights.skills_weight + weights.experience_weight + weights.education_weight + weights.certifications_weight + (weights.completeness_weight || 0.05);
  const totalWeightPct = Math.round(totalWeight * 100);
  const isBalanced = Math.abs(totalWeight - 1.0) <= 0.01;

  const weightFields: Array<{
    key: keyof MatchingWeights;
    label: string;
    description: string;
    color: string;
  }> = [
    { 
      key: 'skills_weight', 
      label: 'Skills Match (40%)', 
      description: 'Direct and semantic alignment of candidate technical and transferable skills against required competencies.',
      color: 'bg-rose-500' 
    },
    { 
      key: 'experience_weight', 
      label: 'Work Experience Relevance (30%)', 
      description: 'Domain alignment, responsibilities matching via NLP verb-object analysis, and career years.',
      color: 'bg-blue-500' 
    },
    { 
      key: 'education_weight', 
      label: 'Educational Background (15%)', 
      description: 'Degree level comparison according to educational hierarchy and relevant majors.',
      color: 'bg-emerald-500' 
    },
    { 
      key: 'certifications_weight', 
      label: 'Certifications & Trainings (10%)', 
      description: 'Presence of mandatory and preferred industry certifications, licenses, and accreditations.',
      color: 'bg-purple-500' 
    },
    { 
      key: 'completeness_weight', 
      label: 'Resume Completeness (5%)', 
      description: 'Evaluation of document completeness across personal info, work history, education, skills, and summary sections.',
      color: 'bg-amber-500' 
    },
  ];

  return (
    <div className="bg-[#FCFCFC] text-gray-800 antialiased min-h-screen font-['Inter'] flex flex-col">
      <Helmet>
        <title>System Settings - Matching Algorithm | Mariwasa ARA</title>
      </Helmet>
      
      <Header />
      
      <div className="flex flex-1">
        <Sidebar />
        
        <main className="flex-1 min-w-0 max-w-[1400px] w-full mx-auto px-4 sm:px-6 lg:px-10 pt-6 pb-10 sm:py-10">
          
          {/* Header section */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-8">
            <div>
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-red-50 text-[#D10043] flex items-center justify-center shadow-sm">
                  <Settings2 size={22} />
                </div>
                <div>
                  <h1 className="text-2xl lg:text-3xl font-extrabold tracking-tight text-gray-900">
                    System Settings
                  </h1>
                  <p className="text-xs text-gray-500 font-medium mt-0.5">
                    Configure matching algorithm weights, similarity thresholds, and qualification cutoffs.
                  </p>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200/60 text-emerald-700 text-xs font-semibold">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                Local spaCy NLP Engine Active
              </span>
            </div>
          </div>

          {isLoading ? (
            <div className="py-24 text-center">
              <div className="w-10 h-10 border-3 border-[#D10043] border-t-transparent rounded-full animate-spin mx-auto mb-4"></div>
              <p className="text-sm font-semibold text-gray-500">Loading system configuration...</p>
            </div>
          ) : (
            <div className="@container space-y-8 animate-in fade-in duration-300">
              
              {/* Weight balance status notice */}
              {!isBalanced && (
                <div className="bg-amber-50/90 border border-amber-200 text-amber-900 px-5 py-4 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
                  <div className="flex items-start gap-3">
                    <AlertTriangle size={20} className="text-amber-600 shrink-0 mt-0.5" />
                    <div>
                      <h4 className="font-bold text-sm">Weights sum to {totalWeightPct}% (Target: 100%)</h4>
                      <p className="text-xs text-amber-700 mt-0.5">
                        The matching algorithm automatically normalizes weights proportionally, but balancing to 100% ensures exact intuitive breakdowns.
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={handleAutoBalance}
                    className="self-start sm:self-center px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold transition-all shadow-xs shrink-0 cursor-pointer flex items-center gap-1.5"
                  >
                    <Scale size={14} /> Auto-Balance to 100%
                  </button>
                </div>
              )}

              {/* Main 2-column Grid */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
                
                {/* Left Column: Algorithm Weights (7 cols) */}
                <div className="lg:col-span-7 bg-white border border-gray-100 rounded-3xl p-5 sm:p-6 lg:p-8 shadow-xs">
                  <div className="flex flex-wrap items-center justify-between gap-3 mb-6 pb-4 border-b border-gray-100">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-8 h-8 rounded-xl bg-red-50 text-[#D10043] flex items-center justify-center shrink-0">
                        <Sliders size={18} />
                      </div>
                      <div className="min-w-0">
                        <h2 className="text-base font-bold text-gray-900">Base Algorithm Component Weights</h2>
                        <p className="text-xs text-gray-400">Relative contribution of each dimension to candidate composite scores</p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span className={`text-xs font-bold px-2.5 py-1 rounded-full border whitespace-nowrap ${
                        isBalanced 
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200' 
                          : 'bg-amber-50 text-amber-700 border-amber-200'
                      }`}>
                        Total: {totalWeightPct}%
                      </span>
                    </div>
                  </div>

                  {/* Total Weight Visual Bar */}
                  <div className="mb-6 bg-gray-100 h-2.5 rounded-full overflow-hidden flex">
                    {weightFields.map(field => {
                      const share = totalWeight > 0 ? (weights[field.key] / totalWeight) * 100 : 0;
                      return (
                        <div
                          key={field.key}
                          style={{ width: `${share}%` }}
                          className={`${field.color} transition-all duration-300 h-full`}
                          title={`${field.label}: ${Math.round(weights[field.key] * 100)}%`}
                        />
                      );
                    })}
                  </div>

                  {/* Sliders list */}
                  <div className="space-y-6">
                    {weightFields.map(item => {
                      const pct = Math.round(weights[item.key] * 100);
                      return (
                        <div key={item.key} className="bg-gray-50/70 hover:bg-gray-50 transition-colors p-4 rounded-2xl border border-gray-100">
                          <div className="flex items-center justify-between mb-1.5">
                            <span className="text-xs font-bold text-gray-900 flex items-center gap-2">
                              <span className={`w-2.5 h-2.5 rounded-full ${item.color}`}></span>
                              {item.label}
                            </span>
                            <div className="flex items-center gap-1.5">
                              <span className="text-xs font-extrabold text-[#D10043] bg-white px-2.5 py-0.5 rounded-lg border border-gray-200 shadow-2xs">
                                {pct}%
                              </span>
                            </div>
                          </div>
                          <p className="text-[11px] text-gray-500 mb-3 leading-relaxed">
                            {item.description}
                          </p>
                          <div className="flex items-center gap-3">
                            <input 
                              type="range" 
                              min="0" 
                              max="1" 
                              step="0.01" 
                              value={weights[item.key]}
                              onChange={(e) => handleWeightChange(item.key, e.target.value)}
                              className="w-full accent-[#D10043] cursor-pointer"
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Weight Quick Actions */}
                  <div className="mt-6 pt-4 border-t border-gray-100 flex flex-wrap gap-2 justify-end">
                    <button
                      type="button"
                      onClick={handleAutoBalance}
                      className="px-3.5 py-1.5 rounded-xl border border-gray-200 text-gray-700 font-semibold text-xs hover:bg-gray-50 transition-all cursor-pointer flex items-center gap-1.5"
                    >
                      <Scale size={13} className="text-gray-500" /> Auto-Normalize
                    </button>
                    <button
                      type="button"
                      onClick={handleResetDefaults}
                      className="px-3.5 py-1.5 rounded-xl border border-gray-200 text-gray-700 font-semibold text-xs hover:bg-gray-50 transition-all cursor-pointer flex items-center gap-1.5"
                    >
                      <RefreshCw size={13} className="text-gray-500" /> Standard ATS Defaults
                    </button>
                  </div>
                </div>

                {/* Right Column: Thresholds & Sensitivity (5 cols) */}
                <div className="lg:col-span-5 space-y-6">
                  
                  {/* Thresholds Card */}
                  <div className="bg-white border border-gray-100 rounded-3xl p-5 sm:p-6 lg:p-8 shadow-xs">
                    <div className="flex items-center gap-2.5 mb-6 pb-4 border-b border-gray-100">
                      <div className="w-8 h-8 rounded-xl bg-red-50 text-[#D10043] flex items-center justify-center shrink-0">
                        <SlidersHorizontal size={18} />
                      </div>
                      <div className="min-w-0">
                        <h2 className="text-base font-bold text-gray-900">Algorithm Sensitivity & Limits</h2>
                        <p className="text-xs text-gray-400">Similarity cutoffs and qualification rules</p>
                      </div>
                    </div>

                    <div className="space-y-6">
                      
                      {/* Fuzzy Match Threshold */}
                      <div className="p-4 rounded-2xl bg-gray-50/70 border border-gray-100">
                        <div className="flex justify-between items-center mb-1.5">
                          <label className="text-xs font-bold text-gray-900 flex items-center gap-1.5">
                            <Target size={14} className="text-[#D10043]" /> Fuzzy Match Threshold
                          </label>
                          <span className="text-xs font-extrabold text-gray-800 bg-white px-2 py-0.5 rounded-md border border-gray-200">
                            {Math.round(thresholds.fuzzy_match_threshold * 100)}%
                          </span>
                        </div>
                        <p className="text-[11px] text-gray-500 mb-3 leading-relaxed">
                          Minimum character/token sequence similarity required to recognize variations and typos in skill and certification keywords.
                        </p>
                        <input 
                          type="range" 
                          min="0.50" 
                          max="1.00" 
                          step="0.05" 
                          value={thresholds.fuzzy_match_threshold}
                          onChange={(e) => handleThresholdChange('fuzzy_match_threshold', e.target.value)}
                          className="w-full accent-[#D10043] cursor-pointer"
                        />
                        <div className="flex justify-between text-[10px] text-gray-400 mt-1">
                          <span>0.50 (Loose)</span>
                          <span>0.75 (Recommended)</span>
                          <span>1.00 (Strict)</span>
                        </div>
                      </div>

                      {/* Soft Eligibility Threshold (Default 80%) */}
                      <div className="p-4 rounded-2xl bg-gray-50/70 border border-gray-100">
                        <div className="flex justify-between items-center mb-1.5">
                          <label className="text-xs font-bold text-gray-900 flex items-center gap-1.5">
                            <Percent size={14} className="text-[#D10043]" /> Soft Eligibility Threshold
                          </label>
                          <span className="text-xs font-extrabold text-gray-800 bg-white px-2 py-0.5 rounded-md border border-gray-200">
                            {eligibilityThreshold}%
                          </span>
                        </div>
                        <p className="text-[11px] text-gray-500 mb-3 leading-relaxed">
                          Global default threshold (80%) for the specific-job soft eligibility check (can be overridden per job). Applicants never see percentages.
                        </p>
                        <input
                          type="range"
                          min="0"
                          max="100"
                          step="5"
                          value={eligibilityThreshold}
                          onChange={(e) => setEligibilityThreshold(Number(e.target.value) || 0)}
                          className="w-full accent-[#D10043] cursor-pointer"
                        />
                        <div className="flex justify-between text-[10px] text-gray-400 mt-1">
                          <span>50%</span>
                          <span>80% (Default)</span>
                          <span>100%</span>
                        </div>
                      </div>

                      {/* Minimum Match Score */}
                      <div className="p-4 rounded-2xl bg-gray-50/70 border border-gray-100">
                        <div className="flex justify-between items-center mb-1.5">
                          <label className="text-xs font-bold text-gray-900 flex items-center gap-1.5">
                            <Percent size={14} className="text-[#D10043]" /> Minimum Qualification Score
                          </label>
                          <span className="text-xs font-extrabold text-gray-800 bg-white px-2 py-0.5 rounded-md border border-gray-200">
                            {thresholds.minimum_match_score}%
                          </span>
                        </div>
                        <p className="text-[11px] text-gray-500 mb-3 leading-relaxed">
                          Overall score percentage cutoff required for candidate applications to be flagged as qualified for job positions.
                        </p>
                        <input 
                          type="range" 
                          min="10" 
                          max="80" 
                          step="5" 
                          value={thresholds.minimum_match_score}
                          onChange={(e) => handleThresholdChange('minimum_match_score', e.target.value)}
                          className="w-full accent-[#D10043] cursor-pointer"
                        />
                        <div className="flex justify-between text-[10px] text-gray-400 mt-1">
                          <span>10% (Permissive)</span>
                          <span>30% (Standard)</span>
                          <span>80% (Strict)</span>
                        </div>
                      </div>

                      {/* Transferable Skills Cap */}
                      <div className="p-4 rounded-2xl bg-gray-50/70 border border-gray-100">
                        <div className="flex justify-between items-center mb-1.5">
                          <label className="text-xs font-bold text-gray-900 flex items-center gap-1.5">
                            <ShieldCheck size={14} className="text-[#D10043]" /> Transferable Skills Cap
                          </label>
                          <span className="text-xs font-extrabold text-gray-800 bg-white px-2 py-0.5 rounded-md border border-gray-200">
                            {thresholds.transferable_skills_cap} pts max
                          </span>
                        </div>
                        <p className="text-[11px] text-gray-500 mb-3 leading-relaxed">
                          Maximum points awarded for cross-domain soft or transferable skills when candidate lacks direct technical alignment.
                        </p>
                        <div className="grid grid-cols-6 gap-1.5 sm:gap-2">
                          {[0, 1, 2, 3, 4, 5].map(cap => (
                            <button
                              key={cap}
                              type="button"
                              aria-pressed={thresholds.transferable_skills_cap === cap}
                              onClick={() => handleThresholdChange('transferable_skills_cap', cap.toString())}
                              className={`h-9 w-full rounded-xl border text-xs font-bold transition-all cursor-pointer touch-manipulation flex items-center justify-center ${
                                thresholds.transferable_skills_cap === cap
                                  ? 'bg-[#D10043] border-[#D10043] text-white shadow-xs'
                                  : 'bg-white border-gray-200 text-gray-700 hover:bg-gray-100'
                              }`}
                            >
                              {cap}
                            </button>
                          ))}
                        </div>
                      </div>

                    </div>
                  </div>

                  {/* Applications Re-evaluation Card */}
                  <div className="bg-linear-to-br from-red-50/60 to-rose-50/30 border border-red-100 rounded-3xl p-6 shadow-xs">
                    <div className="flex items-start gap-3">
                      <div className="w-8 h-8 rounded-xl bg-white text-[#D10043] flex items-center justify-center shrink-0 shadow-2xs">
                        <Sparkles size={16} />
                      </div>
                      <div>
                        <h3 className="text-xs font-bold text-gray-900">Synchronize Existing Applications</h3>
                        <p className="text-[11px] text-gray-600 mt-1 leading-relaxed">
                          Re-score all existing candidate applications in the database using the updated algorithm weights and threshold rules.
                        </p>
                        <button
                          type="button"
                          onClick={() => setShowRecalcConfirm(true)}
                          disabled={isRecalculating || Boolean(recalcProgress)}
                          className="mt-3.5 px-4 py-2 bg-white hover:bg-gray-50 text-[#D10043] border border-red-200 rounded-xl font-bold text-xs transition-all shadow-2xs hover:shadow-xs flex items-center gap-2 cursor-pointer disabled:opacity-60"
                        >
                          <RefreshCw size={13} className={(isRecalculating || recalcProgress) ? "animate-spin" : ""} />
                          {recalcProgress
                            ? `${recalcProgress.label} (${recalcProgress.percent}%)`
                            : isRecalculating
                            ? "Re-evaluating..."
                            : "Recalculate scores for all jobs"}
                        </button>
                        {recalcProgress && (
                          <div className="mt-2.5 w-full h-1.5 bg-red-100 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-[#D10043] transition-all duration-300"
                              style={{ width: `${recalcProgress.percent}%` }}
                            />
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Celery-Powered Continuous ML Retraining Card */}
                  <div className="bg-linear-to-br from-indigo-50/60 to-purple-50/30 border border-indigo-100 rounded-3xl p-6 shadow-xs card-hover-smooth">
                    <div className="flex items-start gap-3">
                      <div className="w-8 h-8 rounded-xl bg-white text-indigo-600 flex items-center justify-center shrink-0 shadow-2xs">
                        <Cpu size={16} />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="text-xs font-bold text-gray-900">Continuous Self-Improving ML Engine</h3>
                          <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 tracking-wider">
                            Celery Powered
                          </span>
                        </div>
                        <p className="text-[11px] text-gray-600 mt-1 leading-relaxed">
                          Hot-swap production embeddings, retrain with human-in-the-loop recruiter decisions (1.5x weighting), and validate without application downtime.
                        </p>
                        <button
                          type="button"
                          onClick={handleTriggerContinuousRetrain}
                          disabled={isRetraining}
                          className="mt-3.5 px-4 py-2 bg-white hover:bg-indigo-50 text-indigo-600 border border-indigo-200 rounded-xl font-bold text-xs transition-all shadow-2xs hover:shadow-xs flex items-center gap-2 cursor-pointer disabled:opacity-60 btn-press"
                        >
                          <Zap size={13} className={isRetraining ? "animate-pulse text-amber-500" : ""} />
                          {isRetraining ? "Queueing Retrain Task..." : "Trigger Continuous Retraining"}
                        </button>
                      </div>
                    </div>
                  </div>

                </div>

              </div>

              {/* Recruitment Policy & Application Limit (REQ081 & REQ082) */}
              <section aria-labelledby="recruitment-limits-heading" className="bg-white border border-gray-100 rounded-3xl p-5 sm:p-6 lg:p-8 shadow-xs">
                <div className="flex flex-col @[520px]:flex-row @[520px]:items-center justify-between gap-3 pb-4 mb-6 border-b border-gray-100">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-8 h-8 rounded-xl bg-red-50 text-[#D10043] flex items-center justify-center shrink-0">
                      <Users size={18} />
                    </div>
                    <div className="min-w-0">
                      <h2 id="recruitment-limits-heading" className="text-base font-bold text-gray-900 tracking-tight">
                        Recruitment & Multi-Application Limits
                      </h2>
                      <p className="text-xs text-gray-400 mt-0.5">
                        Configure applicant multi-application quotas and submission policies (REQ081 & REQ082).
                      </p>
                    </div>
                  </div>
                  <span className="self-start @[520px]:self-center shrink-0 whitespace-nowrap px-3 py-1 bg-rose-50 text-[#D10043] rounded-full text-xs font-bold border border-rose-200">
                    Multi-App Policy
                  </span>
                </div>

                <div className="grid grid-cols-1 @[620px]:grid-cols-2 gap-4 lg:gap-5 items-stretch">
                  <div className="min-w-0 h-full p-4 sm:p-5 rounded-2xl bg-gray-50/70 border border-gray-100 flex flex-col justify-between gap-4">
                    <div className="min-w-0">
                      <div className="flex items-start sm:items-center justify-between gap-2 mb-1.5">
                        <label htmlFor="max-active-apps" className="flex items-center gap-2 text-xs font-bold text-gray-900 min-w-0">
                          <Users size={14} className="text-[#D10043] shrink-0" />
                          <span>Maximum Active Applications per Applicant</span>
                        </label>
                        <span className="text-xs font-extrabold text-gray-800 bg-white px-2 py-0.5 rounded-md border border-gray-200 shrink-0 whitespace-nowrap">
                          {maxActiveApps} max
                        </span>
                      </div>
                      <p className="text-[11px] text-gray-500 leading-relaxed">
                        Enforces an active application ceiling across different job openings for a single applicant account (Default: 3). Prevents candidate overloading while allowing cross-department applications.
                      </p>
                    </div>

                    <div className="min-w-0">
                      <div className="flex items-center gap-3">
                        <input
                          id="max-active-apps"
                          type="number"
                          inputMode="numeric"
                          min={1}
                          max={20}
                          step={1}
                          value={maxActiveAppsInput}
                          onChange={(e) => handleMaxActiveAppsChange(e.target.value)}
                          aria-invalid={Boolean(maxActiveAppsError)}
                          aria-describedby="max-active-apps-feedback"
                          className={`h-10 w-24 shrink-0 px-3.5 bg-white rounded-xl border text-sm font-bold text-gray-900 focus:outline-none focus:ring-2 transition-colors ${
                            maxActiveAppsError
                              ? 'border-rose-400 focus:ring-rose-500/20 focus:border-rose-500'
                              : 'border-gray-200 focus:ring-[#D10043]/20 focus:border-[#D10043]'
                          }`}
                        />
                        <span className="text-xs text-gray-600 font-medium leading-tight min-w-0">
                          active applications per applicant
                        </span>
                      </div>
                      <p
                        id="max-active-apps-feedback"
                        aria-live="polite"
                        className={`min-h-[32px] mt-2 text-[11px] leading-4 ${
                          maxActiveAppsError ? 'font-semibold text-rose-600' : 'text-gray-400'
                        }`}
                      >
                        {maxActiveAppsError || 'Allowed range: 1 to 20 (Default: 3)'}
                      </p>
                    </div>
                  </div>

                  <div className="min-w-0 h-full p-4 sm:p-5 rounded-2xl bg-gray-50/70 border border-gray-100 flex flex-col justify-between gap-4">
                    <div className="min-w-0">
                      <div className="flex items-start sm:items-center justify-between gap-2 mb-1.5">
                        <span className="flex items-center gap-2 text-xs font-bold text-gray-900 min-w-0">
                          <SlidersHorizontal size={14} className="text-[#D10043] shrink-0" />
                          <span>Quick Limit Presets</span>
                        </span>
                        <span className="text-xs font-extrabold text-gray-800 bg-white px-2 py-0.5 rounded-md border border-gray-200 shrink-0 whitespace-nowrap">
                          Default: 3
                        </span>
                      </div>
                      <p className="text-[11px] text-gray-500 leading-relaxed">
                        Pending/Submitted, Under Review, Shortlisted, and Scheduled applications count toward the active limit; Rejected, Withdrawn, and Hired applications are excluded.
                      </p>
                    </div>

                    <div className="min-w-0">
                      <div className="grid grid-cols-5 gap-1.5 sm:gap-2">
                        {[1, 2, 3, 5, 10].map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            aria-pressed={!maxActiveAppsError && maxActiveApps === preset}
                            onClick={() => handleMaxActiveAppsSelect(preset)}
                            className={`h-10 w-full rounded-xl border text-xs font-bold transition-all cursor-pointer touch-manipulation flex items-center justify-center ${
                              !maxActiveAppsError && maxActiveApps === preset
                                ? 'bg-[#D10043] border-[#D10043] text-white shadow-xs'
                                : 'bg-white border-gray-200 text-gray-700 hover:bg-gray-100'
                            }`}
                          >
                            {preset}
                          </button>
                        ))}
                      </div>
                      <p className="min-h-[32px] mt-2 text-[11px] text-gray-400 leading-4">
                        Applies to new submissions immediately after saving.
                      </p>
                    </div>
                  </div>
                </div>

                {/* Data Retention, Messaging Closure, Cooldown & Hired-Elsewhere Rules */}
                <div className="mt-5 pt-5 border-t border-gray-100 grid grid-cols-1 @[620px]:grid-cols-2 gap-4">
                  <div className="p-4 rounded-2xl bg-gray-50/70 border border-gray-100 space-y-2">
                    <label htmlFor="retention-months" className="text-xs font-bold text-gray-900 block">
                      Data Retention Window (Months)
                    </label>
                    <p className="text-[11px] text-gray-500">
                      Default: 12 months. Counted from deactivation date (deactivated accounts) or decision date (resolved applications). Active applicants are never purged.
                    </p>
                    <input
                      id="retention-months"
                      type="number"
                      min={1}
                      max={120}
                      value={retentionMonths}
                      onChange={(e) => setRetentionMonths(Math.max(1, Math.min(120, Number(e.target.value) || 12)))}
                      className="h-9 w-28 px-3 bg-white rounded-xl border border-gray-200 text-sm font-bold text-gray-900"
                    />
                  </div>

                  <div className="p-4 rounded-2xl bg-gray-50/70 border border-gray-100 space-y-2">
                    <label htmlFor="messaging-closure-days" className="text-xs font-bold text-gray-900 block">
                      Messaging Closure Window (Days after Resolution)
                    </label>
                    <p className="text-[11px] text-gray-500">
                      Default: 30 days. Message threads for finished applications become read-only after this period (withdrawn applications close immediately).
                    </p>
                    <input
                      id="messaging-closure-days"
                      type="number"
                      min={1}
                      max={365}
                      value={messagingClosureDays}
                      onChange={(e) => setMessagingClosureDays(Math.max(1, Math.min(365, Number(e.target.value) || 30)))}
                      className="h-9 w-28 px-3 bg-white rounded-xl border border-gray-200 text-sm font-bold text-gray-900"
                    />
                  </div>

                  <div className="p-4 rounded-2xl bg-gray-50/70 border border-gray-100 space-y-2">
                    <label htmlFor="reapp-cooldown-days" className="text-xs font-bold text-gray-900 block">
                      Reapplication Cooldown (Days — 0 = None)
                    </label>
                    <p className="text-[11px] text-gray-500">
                      Default: 0 (no cooldown enforced). Uses salted one-way email hash without exposing anonymized personal data.
                    </p>
                    <input
                      id="reapp-cooldown-days"
                      type="number"
                      min={0}
                      max={365}
                      value={reapplicationCooldownDays}
                      onChange={(e) => setReapplicationCooldownDays(Math.max(0, Math.min(365, Number(e.target.value) || 0)))}
                      className="h-9 w-28 px-3 bg-white rounded-xl border border-gray-200 text-sm font-bold text-gray-900"
                    />
                  </div>

                  <div className="p-4 rounded-2xl bg-gray-50/70 border border-gray-100 flex flex-col justify-between gap-2">
                    <div>
                      <span className="text-xs font-bold text-gray-900 block">
                        Allow &ldquo;Withdrawn – hired elsewhere in company&rdquo;
                      </span>
                      <p className="text-[11px] text-gray-500 mt-1">
                        Switchable per Mariwasa HR policy. When enabled, HR can mark remaining active applications after an applicant accepts an offer outside the system.
                      </p>
                    </div>
                    <label className="inline-flex items-center gap-2.5 text-xs font-bold text-gray-800 cursor-pointer pt-1">
                      <input
                        type="checkbox"
                        checked={allowHiredElsewhere}
                        onChange={(e) => setAllowHiredElsewhere(e.target.checked)}
                        className="rounded border-gray-300 text-[#D10043] focus:ring-[#D10043]"
                      />
                      <span>{allowHiredElsewhere ? 'Enabled for HR' : 'Disabled (Default)'}</span>
                    </label>
                  </div>

                  <div className="p-4 rounded-2xl bg-gray-50/70 border border-gray-100 space-y-2">
                    <label htmlFor="guest-ttl-hours" className="text-xs font-bold text-gray-900 block">
                      Guest Session Inactivity Expiry (Hours)
                    </label>
                    <p className="text-[11px] text-gray-500">
                      Default: 24 hours. Temporary guest forms and uploaded resume files are deleted after this period of inactivity.
                    </p>
                    <input
                      id="guest-ttl-hours"
                      type="number"
                      min={1}
                      max={168}
                      value={guestTtlHours}
                      onChange={(e) => setGuestTtlHours(Math.max(1, Math.min(168, Number(e.target.value) || 24)))}
                      className="h-9 w-28 px-3 bg-white rounded-xl border border-gray-200 text-sm font-bold text-gray-900"
                    />
                  </div>

                  <div className="p-4 rounded-2xl bg-gray-50/70 border border-gray-100 space-y-2">
                    <label htmlFor="guest-max-ai-calls" className="text-xs font-bold text-gray-900 block">
                      Guest Max Resume AI Analyses per Session
                    </label>
                    <p className="text-[11px] text-gray-500">
                      Default: 3 analyses. Caps temporary guest AI calls to prevent abuse before sign-up or login.
                    </p>
                    <input
                      id="guest-max-ai-calls"
                      type="number"
                      min={1}
                      max={20}
                      value={guestMaxAiCalls}
                      onChange={(e) => setGuestMaxAiCalls(Math.max(1, Math.min(20, Number(e.target.value) || 3)))}
                      className="h-9 w-28 px-3 bg-white rounded-xl border border-gray-200 text-sm font-bold text-gray-900"
                    />
                  </div>
                </div>

                {/* Retention Anonymization Job Runner & Audit Run Log */}
                <div className="mt-5 pt-5 border-t border-gray-100 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-xs font-bold text-gray-900 uppercase tracking-wider">
                        Retention Anonymization Job (Dry-Run &amp; Run Logs)
                      </h3>
                      <p className="text-[11px] text-gray-500">
                        Safely preview or execute PII anonymization for records older than {retentionMonths} month(s). Never purges applicants with active applications.
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={isRunningRetention}
                        onClick={async () => {
                          setIsRunningRetention(true);
                          try {
                            const res = await api.post('/system-config/retention/run', { dry_run: true });
                            toast.success(
                              `Dry run complete: ${res.data?.candidates_anonymized ?? 0} account(s) and ${res.data?.applications_anonymized ?? 0} application(s) eligible (${res.data?.skipped_active ?? 0} active skipped).`
                            );
                            loadRetentionLogs();
                          } catch (err: any) {
                            toast.error(err?.response?.data?.detail || 'Dry run failed.');
                          } finally {
                            setIsRunningRetention(false);
                          }
                        }}
                        className="px-3.5 py-2 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-xs font-bold text-gray-800 cursor-pointer disabled:opacity-50"
                      >
                        Run Dry Run
                      </button>
                      <button
                        type="button"
                        disabled={isRunningRetention}
                        onClick={async () => {
                          if (!window.confirm(`Run live anonymization for records past ${retentionMonths} month(s)? Personal identifiers and resume files will be permanently purged while preserving statistics.`)) {
                            return;
                          }
                          setIsRunningRetention(true);
                          try {
                            const res = await api.post('/system-config/retention/run', { dry_run: false });
                            toast.success(
                              `Anonymization finished: ${res.data?.candidates_anonymized ?? 0} account(s), ${res.data?.applications_anonymized ?? 0} app(s), ${res.data?.files_deleted ?? 0} file(s) purged.`
                            );
                            loadRetentionLogs();
                          } catch (err: any) {
                            toast.error(err?.response?.data?.detail || 'Anonymization run failed.');
                          } finally {
                            setIsRunningRetention(false);
                          }
                        }}
                        className="px-3.5 py-2 rounded-xl bg-[#D10043] hover:bg-[#b50039] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                      >
                        Run Anonymization Now
                      </button>
                    </div>
                  </div>

                  {retentionLogs.length > 0 && (
                    <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white">
                      <table className="w-full text-left text-[11px]">
                        <thead className="bg-gray-50 text-gray-500 uppercase font-bold border-b border-gray-200">
                          <tr>
                            <th className="py-2 px-3">Date</th>
                            <th className="py-2 px-3">Mode</th>
                            <th className="py-2 px-3">Window</th>
                            <th className="py-2 px-3">Evaluated</th>
                            <th className="py-2 px-3">Anonymized</th>
                            <th className="py-2 px-3">Files Deleted</th>
                            <th className="py-2 px-3">Active Skipped</th>
                            <th className="py-2 px-3">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100">
                          {retentionLogs.slice(0, 5).map((log: any) => (
                            <tr key={log.id}>
                              <td className="py-2 px-3 text-gray-700">{log.started_at ? new Date(log.started_at).toLocaleString() : '—'}</td>
                              <td className="py-2 px-3 font-bold">{log.dry_run ? 'Dry Run' : 'Live'}</td>
                              <td className="py-2 px-3">{log.retention_months} mo</td>
                              <td className="py-2 px-3">{log.candidates_evaluated}</td>
                              <td className="py-2 px-3">{log.candidates_anonymized} / {log.applications_anonymized} apps</td>
                              <td className="py-2 px-3">{log.files_deleted}</td>
                              <td className="py-2 px-3">{log.skipped_active}</td>
                              <td className="py-2 px-3 font-semibold text-emerald-700">{log.status}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </section>

              {/* Email & SMS Notification Templates */}
              <section aria-labelledby="notification-templates-heading" className="bg-white border border-gray-100 rounded-3xl p-5 sm:p-6 lg:p-8 shadow-xs">
                <div className="flex flex-col @[520px]:flex-row @[520px]:items-center justify-between gap-3 pb-4 mb-6 border-b border-gray-100">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-8 h-8 rounded-xl bg-red-50 text-[#D10043] flex items-center justify-center shrink-0">
                      <MessageSquare size={18} />
                    </div>
                    <div className="min-w-0">
                      <h2 id="notification-templates-heading" className="text-base font-bold text-gray-900 tracking-tight">
                        Email & SMS Notification Templates
                      </h2>
                      <p className="text-xs text-gray-400 mt-0.5">
                        Customize default Email subjects, Email bodies, and SMS messages with dynamic candidate and schedule details.
                      </p>
                    </div>
                  </div>
                  <span className="self-start @[520px]:self-center shrink-0 whitespace-nowrap px-3 py-1 bg-rose-50 text-[#D10043] rounded-full text-xs font-bold border border-rose-200">
                    Email + IPROG SMS
                  </span>
                </div>

                <NotificationTemplatesEditor />
              </section>

              {/* ATS-Friendly Resume Tips (Applicant Guidance) */}
              <section aria-labelledby="resume-tips-heading" className="bg-white border border-gray-100 rounded-3xl p-5 sm:p-6 lg:p-8 shadow-xs">
                <div className="flex flex-col @[520px]:flex-row @[520px]:items-center justify-between gap-3 pb-4 mb-6 border-b border-gray-100">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-8 h-8 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
                      <Sparkles size={18} />
                    </div>
                    <div className="min-w-0">
                      <h2 id="resume-tips-heading" className="text-base font-bold text-gray-900 tracking-tight">
                        Applicant Resume Tips (ATS-Friendly Guide)
                      </h2>
                      <p className="text-xs text-gray-400 mt-0.5">
                        Edit the collapsible resume formatting tips shown to applicants on upload, review, and submission steps.
                      </p>
                    </div>
                  </div>
                  <span className="self-start @[520px]:self-center shrink-0 whitespace-nowrap px-3 py-1 bg-amber-50 text-amber-700 rounded-full text-xs font-bold border border-amber-200">
                    Applicant Portal
                  </span>
                </div>

                <ResumeTipsEditor />
              </section>

              {/* Phase 7: Interview Rubric Criteria & Final Performance Score Weights */}
              <Phase7SystemConfigSection />

              {/* Bottom Sticky Action Bar */}
              <div className="sticky bottom-4 z-30 bg-white/95 backdrop-blur-sm border border-gray-200/80 rounded-2xl p-4 shadow-md flex flex-col @[680px]:flex-row @[680px]:items-center justify-between gap-3 @[680px]:gap-4">
                <div className="flex items-center gap-2 text-xs text-gray-500 min-w-0">
                  <CheckCircle2 size={16} className="text-emerald-500 shrink-0" />
                  <span>Changes take effect immediately across all candidate matching workflows and Celery background workers.</span>
                </div>

                <div className="flex flex-wrap sm:flex-nowrap items-center gap-2.5 sm:gap-3 w-full @[680px]:w-auto justify-end shrink-0">
                  <button 
                    type="button"
                    onClick={handleDiscard}
                    className="flex-1 @[680px]:flex-initial justify-center h-11 min-h-[44px] px-4 rounded-xl border border-gray-200 text-gray-700 font-bold text-xs hover:bg-gray-50 flex items-center gap-1.5 transition-all cursor-pointer touch-manipulation whitespace-nowrap"
                  >
                    <RotateCcw size={14} /> Discard Changes
                  </button>

                  <button 
                    type="button"
                    onClick={handleSave}
                    disabled={isSaving || Boolean(maxActiveAppsError)}
                    className="flex-1 @[680px]:flex-initial justify-center h-11 min-h-[44px] bg-[#D10043] border border-[#D10043] text-white px-5 rounded-xl font-bold text-xs hover:bg-[#b00038] hover:border-[#b00038] flex items-center gap-2 transition-all disabled:opacity-60 disabled:cursor-not-allowed shadow-md shadow-red-200 cursor-pointer touch-manipulation whitespace-nowrap"
                  >
                    <Save size={14} />
                    {isSaving ? 'Saving Changes...' : 'Save Configuration'}
                  </button>
                </div>
              </div>

            </div>
          )}

        </main>
      </div>

      {/* Recalculate Confirmation Modal */}
      {showRecalcConfirm && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-gray-100 animate-in fade-in zoom-in-95 duration-200">
            <div className="w-12 h-12 rounded-2xl bg-red-50 text-[#D10043] flex items-center justify-center mb-4">
              <RefreshCw size={24} />
            </div>
            <h3 className="text-lg font-extrabold text-gray-900">Re-evaluate Candidate Scores?</h3>
            <p className="text-xs text-gray-500 mt-2 leading-relaxed">
              This will recompute the ATS match percentage, skill breakdowns, and explanations for all existing job applications using your currently active configuration. Application statuses and shortlist rosters will not be modified.
            </p>
            <p className="text-xs font-semibold text-gray-700 mt-2 bg-gray-50 p-2.5 rounded-xl">
              Make sure you have saved your desired weights before proceeding.
            </p>

            <div className="flex gap-3 mt-6">
              <button
                type="button"
                onClick={() => setShowRecalcConfirm(false)}
                className="flex-1 py-2.5 rounded-xl border border-gray-200 text-gray-700 font-bold text-xs hover:bg-gray-50 transition-all cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleRecalculateApplications}
                className="flex-1 py-2.5 rounded-xl bg-[#D10043] hover:bg-[#b00038] text-white font-bold text-xs transition-all shadow-md shadow-red-100 cursor-pointer"
              >
                Start Re-evaluation
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};

export default SystemSettings;
