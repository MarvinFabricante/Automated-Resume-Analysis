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
} from 'lucide-react';
import phase7Service, { RubricCriterionConfig } from '../../services/phase7Service';
import {
  DEFAULT_FINAL_PERFORMANCE_WEIGHTS,
  FinalPerformanceWeights,
  validateFinalPerformanceWeights,
} from '../../utils/phase7Helpers';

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
      toast.error('At least one rubric criterion is required.');
      return;
    }
    setCriteria((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSaveRubric = async () => {
    if (criteria.some((c) => !c.label.trim())) {
      toast.error('Every rubric criterion must have a label.');
      return;
    }
    setSavingRubric(true);
    try {
      const updated = await phase7Service.updateInterviewRubricConfig(criteria);
      setCriteria(updated.criteria);
      toast.success('Interview rubric criteria saved.');
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || 'Could not save interview rubric criteria.');
    } finally {
      setSavingRubric(false);
    }
  };

  const handleResetRubric = async () => {
    setSavingRubric(true);
    try {
      const updated = await phase7Service.resetInterviewRubricConfig();
      setCriteria(updated.criteria);
      toast.success('Interview rubric reset to default 5 criteria.');
    } catch {
      toast.error('Could not reset interview rubric.');
    } finally {
      setSavingRubric(false);
    }
  };

  const handleSaveFinalConfig = async () => {
    if (!weightValidation.valid) {
      toast.error(weightValidation.error || 'Weights must add up to 100%.');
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
      toast.success('Final performance score configuration saved and logged.');
    } catch (err: any) {
      toast.error(
        err?.response?.data?.detail || 'Could not save final performance configuration.'
      );
    } finally {
      setSavingFinalCfg(false);
    }
  };

  if (loading) {
    return (
      <div className="bg-white border border-gray-100 rounded-3xl p-6 flex items-center gap-2 text-xs text-slate-500">
        <Loader2 className="w-4 h-4 animate-spin" />
        <span>Loading interview rubric and final performance score settings...</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* 1. Interview Rubric Criteria (1–5 scale) */}
      <section className="bg-white border border-gray-100 rounded-3xl p-5 sm:p-6 lg:p-8 shadow-xs space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-gray-100">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
              <ClipboardList size={18} />
            </div>
            <div>
              <h2 className="text-base font-bold text-gray-900">
                Interview Scoring Rubric Criteria (1–5 Scale)
              </h2>
              <p className="text-xs text-gray-500 mt-0.5">
                Used by HR for both Initial and Final Interviews and automatically converted to a 0–100 interview score.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={savingRubric}
              onClick={handleResetRubric}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
            >
              <RotateCcw size={13} />
              <span>Reset defaults</span>
            </button>
            <button
              type="button"
              disabled={savingRubric}
              onClick={handleSaveRubric}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
            >
              {savingRubric ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />}
              <span>Save rubric</span>
            </button>
          </div>
        </div>

        <div className="space-y-2.5">
          {criteria.map((c, idx) => (
            <div
              key={c.id || idx}
              className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center rounded-xl border border-slate-200 bg-slate-50/60 p-3"
            >
              <div className="sm:col-span-4">
                <input
                  type="text"
                  placeholder="Criterion label (e.g. Communication)"
                  value={c.label}
                  onChange={(e) => {
                    const val = e.target.value;
                    setCriteria((prev) =>
                      prev.map((item, i) => (i === idx ? { ...item, label: val } : item))
                    );
                  }}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-900"
                />
              </div>
              <div className="sm:col-span-7">
                <input
                  type="text"
                  placeholder="Short guidance description (optional)"
                  value={c.description || ''}
                  onChange={(e) => {
                    const val = e.target.value;
                    setCriteria((prev) =>
                      prev.map((item, i) => (i === idx ? { ...item, description: val } : item))
                    );
                  }}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs text-slate-700"
                />
              </div>
              <div className="sm:col-span-1 flex justify-end">
                <button
                  type="button"
                  onClick={() => handleRemoveCriterion(idx)}
                  className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                  title="Remove criterion"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
          ))}
        </div>

        <button
          type="button"
          onClick={handleAddCriterion}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-dashed border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
        >
          <Plus size={14} />
          <span>Add criterion</span>
        </button>
      </section>

      {/* 2. Final Performance Score Default Weights (25 / 35 / 10 / 30 = 100%) */}
      <section className="bg-white border border-gray-100 rounded-3xl p-5 sm:p-6 lg:p-8 shadow-xs space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-gray-100">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
              <Sliders size={18} />
            </div>
            <div>
              <h2 className="text-base font-bold text-gray-900">
                Final Performance Score Weights (Global Default)
              </h2>
              <p className="text-xs text-gray-500 mt-0.5">
                HR-only composite score supporting final selection (default 25 / 35 / 10 / 30 = 100%). Can be overridden per job.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={savingFinalCfg || !weightValidation.valid}
            onClick={handleSaveFinalConfig}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
          >
            {savingFinalCfg ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />}
            <span>Save final score weights</span>
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {(
            [
              ['job_match', 'Job Match (%)'],
              ['assessment', 'Assessment (%)'],
              ['initial_interview', 'Initial Interview (%)'],
              ['final_interview', 'Final Interview (%)'],
            ] as const
          ).map(([key, label]) => (
            <div key={key} className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                {label}
              </label>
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
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-sm font-bold text-slate-900"
              />
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span
            className={`font-bold ${
              weightValidation.valid ? 'text-emerald-700' : 'text-rose-600'
            }`}
          >
            Total: {weightValidation.sum}%{' '}
            {!weightValidation.valid && weightValidation.error
              ? `— ${weightValidation.error}`
              : '(Balanced at 100%)'}
          </span>

          <button
            type="button"
            onClick={() => setFinalWeights({ ...DEFAULT_FINAL_PERFORMANCE_WEIGHTS })}
            className="text-xs font-semibold text-slate-600 hover:text-slate-900 underline cursor-pointer"
          >
            Reset to 25 / 35 / 10 / 30
          </button>
        </div>

        <div className="pt-3 border-t border-slate-100">
          <label className="block text-xs font-bold text-slate-800 mb-1.5">
            Missing / Incomplete Component Behavior
          </label>
          <select
            value={missingPolicy}
            onChange={(e) => setMissingPolicy(e.target.value)}
            className="w-full sm:max-w-xl px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800"
          >
            <option value="renormalize_na_pending_incomplete">
              Re-normalize non-applicable components (e.g. no assessment) &amp; show Pending with partial score until all required stages complete (Recommended)
            </option>
            <option value="renormalize_available">
              Re-normalize across completed components immediately
            </option>
          </select>
        </div>
      </section>
    </div>
  );
};

export default Phase7SystemConfigSection;
