'use client';

import React from 'react';
import {
  DEFAULT_FINAL_PERFORMANCE_WEIGHTS,
  FinalPerformanceWeights,
  validateFinalPerformanceWeights,
} from '../../../utils/phase7Helpers';

interface JobFinalScoreWeightsEditorProps {
  useCustomWeights: boolean;
  weights: FinalPerformanceWeights;
  onToggleCustom: (enabled: boolean) => void;
  onChange: (next: FinalPerformanceWeights) => void;
  error?: string | null;
}

const JobFinalScoreWeightsEditor: React.FC<JobFinalScoreWeightsEditorProps> = ({
  useCustomWeights,
  weights,
  onToggleCustom,
  onChange,
  error,
}) => {
  const check = validateFinalPerformanceWeights(weights);

  return (
    <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-xs sm:text-sm font-bold text-slate-900">
            Final Performance Score Weights (HR Evaluation)
          </h4>
          <p className="text-[11px] text-slate-500">
            Combines Job Match, Assessment, Initial Interview, and Final Interview (default 25 / 35 / 10 / 30 = 100%).
          </p>
        </div>

        <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
          <input
            type="checkbox"
            checked={useCustomWeights}
            onChange={(e) => {
              const next = e.target.checked;
              onToggleCustom(next);
              if (next && !check.valid) {
                onChange({ ...DEFAULT_FINAL_PERFORMANCE_WEIGHTS });
              }
            }}
            className="h-4 w-4 rounded border-slate-300 text-slate-900"
          />
          <span>Customize for this job</span>
        </label>
      </div>

      {useCustomWeights && (
        <div className="space-y-2.5 pt-1">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {(
              [
                ['job_match', 'Job Match %'],
                ['assessment', 'Assessment %'],
                ['initial_interview', 'Initial Interview %'],
                ['final_interview', 'Final Interview %'],
              ] as const
            ).map(([key, label]) => (
              <div key={key} className="rounded-xl border border-slate-200 bg-white p-2.5">
                <label className="block text-[10px] font-semibold text-slate-600 mb-1">
                  {label}
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step="1"
                  value={weights[key]}
                  onChange={(e) =>
                    onChange({
                      ...weights,
                      [key]: Number(e.target.value || 0),
                    })
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-bold text-slate-900"
                />
              </div>
            ))}
          </div>

          <p className={`text-xs font-semibold ${check.valid ? 'text-emerald-700' : 'text-rose-600'}`}>
            {error || (check.valid ? 'Total: 100%' : check.error)}
          </p>
        </div>
      )}
    </div>
  );
};

export default JobFinalScoreWeightsEditor;
