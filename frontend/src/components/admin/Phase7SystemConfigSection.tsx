'use client';

import React, { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import {
  Plus,
  Trash2,
  RotateCcw,
  Save,
  Loader2,
  Sliders,
  ClipboardList,
  ChevronDown,
} from 'lucide-react';
import phase7Service, { RubricCriterionConfig } from '../../services/phase7Service';
import {
  DEFAULT_FINAL_PERFORMANCE_WEIGHTS,
  FinalPerformanceWeights,
  validateFinalPerformanceWeights,
} from '../../utils/phase7Helpers';

const INPUT_CLS =
  'w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#D10043] focus:ring-4 focus:ring-[#D10043]/10 outline-none transition-all';

const Phase7SystemConfigSection: React.FC = () => {
  const [loading, setLoading] = useState(true);
  const [criteria, setCriteria] = useState<RubricCriterionConfig[]>([]);
  const [savingRubric, setSavingRubric] = useState(false);

  const [finalWeights, setFinalWeights] = useState<FinalPerformanceWeights>({
    ...DEFAULT_FINAL_PERFORMANCE_WEIGHTS,
  });
  const [missingPolicy, setMissingPolicy] = useState<string>(
    'renormalize_na_pending_incomplete'
  );
  const [savingFinalCfg, setSavingFinalCfg] = useState(false);

  useEffect(() => {
    let mounted = true;
    Promise.all([
      phase7Service.getInterviewRubricConfig(),
      phase7Service.getFinalPerformanceConfig(),
    ])
      .then(([rubricRes, finalRes]) => {
        if (!mounted) return;
        setCriteria(rubricRes.criteria || []);
        setFinalWeights(finalRes.weights || { ...DEFAULT_FINAL_PERFORMANCE_WEIGHTS });
        setMissingPolicy(
          finalRes.missing_component_policy || 'renormalize_na_pending_incomplete'
        );
      })
      .catch(() => {})
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const weightValidation = validateFinalPerformanceWeights(finalWeights);

  const handleAddCriterion = () => {
    if (criteria.length >= 15) return;
    setCriteria((prev) => [
      ...prev,
      {
        id: `criterion_${Date.now()}`,
        label: '',
        description: '',
      },
    ]);
  };

  const handleRemoveCriterion = (idx: number) => {
    if (criteria.length <= 1) {
      toast.error('Please keep at least one interview rating item.');
      return;
    }
    setCriteria((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSaveRubric = async () => {
    if (criteria.some((c) => !c.label.trim())) {
      toast.error('Please enter a name for every interview rating item.');
      return;
    }
    setSavingRubric(true);
    try {
      const updated = await phase7Service.updateInterviewRubricConfig(criteria);
      setCriteria(updated.criteria);
      toast.success('Interview rating items saved.');
    } catch (err: any) {
      toast.error(
        err?.response?.data?.detail || 'Could not save interview rating items.'
      );
    } finally {
      setSavingRubric(false);
    }
  };

  const handleResetRubric = async () => {
    setSavingRubric(true);
    try {
      const updated = await phase7Service.resetInterviewRubricConfig();
      setCriteria(updated.criteria);
      toast.success('Interview rating items reset to defaults.');
    } catch {
      toast.error('Could not reset interview rating items.');
    } finally {
      setSavingRubric(false);
    }
  };

  const handleSaveFinalConfig = async () => {
    if (!weightValidation.valid) {
      toast.error(weightValidation.error || 'Final score weights must add up to 100%.');
      return;
    }
    setSavingFinalCfg(true);
    try {
      const updated = await phase7Service.updateFinalPerformanceConfig({
        weights: finalWeights,
        missing_component_policy: missingPolicy,
      });
      setFinalWeights(updated.weights);
      setMissingPolicy(updated.missing_component_policy);
      toast.success('Final candidate score weights saved.');
    } catch (err: any) {
      toast.error(
        err?.response?.data?.detail || 'Could not save final candidate score weights.'
      );
    } finally {
      setSavingFinalCfg(false);
    }
  };

  if (loading) {
    return (
      <div className="bg-white border border-slate-200/90 rounded-2xl p-6 flex items-center gap-2.5 text-sm text-slate-500 shadow-2xs">
        <Loader2 className="w-4 h-4 animate-spin text-[#D10043]" />
        <span>Loading interview and final score settings</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* 1. Interview Rating Criteria (1 to 5 Scale) */}
      <section className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-6 shadow-2xs space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-rose-50 text-[#D10043] border border-rose-100 flex items-center justify-center shrink-0 mt-0.5">
              <ClipboardList size={18} />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-950">
                Interview Rating Criteria (1 to 5 Scale)
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 mt-0.5 leading-relaxed">
                Items HR interviewers rate from 1 to 5 during Initial and Final Interviews. Ratings are converted into a 0 to 100 interview score.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 min-[380px]:grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto shrink-0">
            <button
              type="button"
              disabled={savingRubric}
              onClick={handleResetRubric}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <RotateCcw size={13} className="shrink-0" />
              <span>Reset Defaults</span>
            </button>
            <button
              type="button"
              disabled={savingRubric}
              onClick={handleSaveRubric}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[#D10043] hover:bg-[#b00038] text-white text-xs font-semibold cursor-pointer disabled:opacity-50 shadow-2xs whitespace-nowrap"
            >
              {savingRubric ? (
                <Loader2 size={13} className="animate-spin shrink-0" />
              ) : (
                <Save size={13} className="shrink-0" />
              )}
              <span>{savingRubric ? 'Saving' : 'Save Criteria'}</span>
            </button>
          </div>
        </div>

        <div className="space-y-3">
          {criteria.map((c, idx) => (
            <div
              key={c.id || idx}
              className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end rounded-xl border border-slate-200/85 bg-slate-50/80 p-3.5"
            >
              <div className="md:col-span-4 space-y-1">
                <label className="block text-xs font-semibold text-slate-600">
                  Item Name #{idx + 1}
                </label>
                <input
                  type="text"
                  placeholder="e.g. Communication Skills"
                  value={c.label}
                  onChange={(e) => {
                    const val = e.target.value;
                    setCriteria((prev) =>
                      prev.map((item, i) => (i === idx ? { ...item, label: val } : item))
                    );
                  }}
                  className={INPUT_CLS}
                />
              </div>

              <div className="md:col-span-7 space-y-1">
                <label className="block text-xs font-semibold text-slate-600">
                  Short Guide for Interviewers (Optional)
                </label>
                <input
                  type="text"
                  placeholder="Explain what the interviewer should look for"
                  value={c.description || ''}
                  onChange={(e) => {
                    const val = e.target.value;
                    setCriteria((prev) =>
                      prev.map((item, i) =>
                        i === idx ? { ...item, description: val } : item
                      )
                    );
                  }}
                  className={INPUT_CLS}
                />
              </div>

              <div className="md:col-span-1 flex justify-end">
                <button
                  type="button"
                  onClick={() => handleRemoveCriterion(idx)}
                  aria-label={`Remove item ${idx + 1}`}
                  title="Remove item"
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 md:p-2.5 rounded-xl text-slate-500 md:text-slate-400 hover:text-rose-600 hover:bg-rose-50 border border-slate-200/80 md:border-transparent hover:border-rose-200 bg-white md:bg-transparent transition-colors cursor-pointer text-xs font-semibold w-full md:w-auto"
                >
                  <Trash2 size={15} />
                  <span className="md:hidden">Remove Item</span>
                </button>
              </div>
            </div>
          ))}
        </div>

        {criteria.length < 15 && (
          <button
            type="button"
            onClick={handleAddCriterion}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl border border-dashed border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition-colors cursor-pointer"
          >
            <Plus size={14} />
            <span>Add Rating Item</span>
          </button>
        )}
      </section>

      {/* 2. Final Candidate Score Weights */}
      <section className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-6 shadow-2xs space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 border border-blue-100 flex items-center justify-center shrink-0 mt-0.5">
              <Sliders size={18} />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-950">
                Final Candidate Score Weights
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 mt-0.5 leading-relaxed">
                Sets how much each hiring stage counts toward the final HR score (default: 25% Job Match, 35% Assessment, 10% Initial Interview, 30% Final Interview). Can be adjusted per job.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={savingFinalCfg || !weightValidation.valid}
            onClick={handleSaveFinalConfig}
            className="w-full sm:w-auto sm:self-center inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[#D10043] hover:bg-[#b00038] text-white text-xs font-semibold disabled:opacity-50 cursor-pointer shrink-0 shadow-2xs whitespace-nowrap"
          >
            {savingFinalCfg ? (
              <Loader2 size={13} className="animate-spin shrink-0" />
            ) : (
              <Save size={13} className="shrink-0" />
            )}
            <span>{savingFinalCfg ? 'Saving' : 'Save Final Weights'}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 min-[420px]:grid-cols-2 xl:grid-cols-4 gap-3.5 sm:gap-4">
          {(
            [
              ['job_match', 'Resume Job Match (%)', 'Match between resume and job'],
              ['assessment', 'Skill Assessment (%)', 'Online test or form score'],
              ['initial_interview', 'Initial Interview (%)', 'First screening interview'],
              ['final_interview', 'Final Interview (%)', 'Final hiring interview'],
            ] as const
          ).map(([key, label, hint]) => (
            <div
              key={key}
              className="rounded-xl border border-slate-200/85 bg-slate-50/85 p-4 space-y-2"
            >
              <div>
                <label className="block text-xs font-semibold text-slate-800">{label}</label>
                <span className="block text-[11px] text-slate-500 mt-0.5">{hint}</span>
              </div>
              <input
                type="number"
                min={0}
                max={100}
                step="1"
                value={finalWeights[key]}
                onChange={(e) =>
                  setFinalWeights((prev) => ({
                    ...prev,
                    [key]: Number(e.target.value || 0),
                  }))
                }
                className={`${INPUT_CLS} font-semibold tabular-nums`}
              />
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border tabular-nums ${
              weightValidation.valid
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-rose-50 text-rose-700 border-rose-200'
            }`}
          >
            Total: {weightValidation.sum}%{' '}
            {weightValidation.valid
              ? '(Balanced at 100%)'
              : weightValidation.error
                ? `— ${weightValidation.error}`
                : '(Must equal 100%)'}
          </span>

          <button
            type="button"
            onClick={() => setFinalWeights({ ...DEFAULT_FINAL_PERFORMANCE_WEIGHTS })}
            className="text-xs font-semibold text-[#D10043] hover:underline cursor-pointer"
          >
            Reset to Default (25 / 35 / 10 / 30)
          </button>
        </div>

        <div className="pt-4 border-t border-slate-100 space-y-1.5">
          <label
            htmlFor="missing-stage-policy"
            className="block text-xs font-semibold text-slate-700"
          >
            When a Hiring Stage Is Missing or Not Used
          </label>
          <p className="text-xs text-slate-500 leading-relaxed">
            Choose how the final score should behave if a job has no assessment or a stage is still waiting to be scored.
          </p>
          <div className="relative max-w-2xl pt-1">
            <select
              id="missing-stage-policy"
              value={missingPolicy}
              onChange={(e) => setMissingPolicy(e.target.value)}
              className={`${INPUT_CLS} appearance-none pr-10 cursor-pointer`}
            >
              <option value="renormalize_na_pending_incomplete">
                Skip unused stages and show Pending until all required stages are finished (Recommended)
              </option>
              <option value="renormalize_available">
                Calculate the final score right away using only the stages completed so far
              </option>
            </select>
            <ChevronDown
              size={15}
              className="absolute right-3.5 top-1/2 -translate-y-1/2 mt-0.5 text-slate-400 pointer-events-none"
            />
          </div>
        </div>
      </section>
    </div>
  );
};

export default Phase7SystemConfigSection;
