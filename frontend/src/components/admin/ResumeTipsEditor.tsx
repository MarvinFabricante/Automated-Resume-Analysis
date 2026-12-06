import React, { useState, useEffect } from 'react';
import { Save, RotateCcw, Plus, Trash2, Lightbulb, Loader2 } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../services/api';
import {
  DEFAULT_RESUME_TIPS,
  ResumeTipsConfig,
  clearResumeTipsCache,
} from '../../utils/resumeTipsConfig';

const INPUT_CLS =
  'w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#D10043] focus:ring-4 focus:ring-[#D10043]/10 outline-none transition-all';

const ResumeTipsEditor: React.FC = () => {
  const [tips, setTips] = useState<ResumeTipsConfig>(DEFAULT_RESUME_TIPS);
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [resetting, setResetting] = useState<boolean>(false);
  const [confirmReset, setConfirmReset] = useState<boolean>(false);

  useEffect(() => {
    let active = true;
    api
      .get<ResumeTipsConfig>('/system-config/resume-tips')
      .then((res) => {
        if (active && res.data) {
          setTips({
            ...DEFAULT_RESUME_TIPS,
            ...res.data,
            bullets:
              Array.isArray(res.data.bullets) && res.data.bullets.length > 0
                ? res.data.bullets
                : [...DEFAULT_RESUME_TIPS.bullets],
          });
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleBulletChange = (index: number, value: string) => {
    setTips((prev) => {
      const next = [...prev.bullets];
      next[index] = value;
      return { ...prev, bullets: next };
    });
  };

  const handleAddBullet = () => {
    if (tips.bullets.length >= 10) return;
    setTips((prev) => ({ ...prev, bullets: [...prev.bullets, ''] }));
  };

  const handleRemoveBullet = (index: number) => {
    if (tips.bullets.length <= 1) return;
    setTips((prev) => ({
      ...prev,
      bullets: prev.bullets.filter((_, i) => i !== index),
    }));
  };

  const handleSave = async () => {
    const cleanedBullets = tips.bullets.map((b) => b.trim()).filter(Boolean);
    if (cleanedBullets.length === 0) {
      toast.error('Please keep at least one resume tip.');
      return;
    }
    setSaving(true);
    try {
      const res = await api.put<ResumeTipsConfig>('/system-config/resume-tips', {
        title: tips.title.trim() || DEFAULT_RESUME_TIPS.title,
        tooltip: tips.tooltip.trim() || DEFAULT_RESUME_TIPS.tooltip,
        intro: tips.intro.trim() || DEFAULT_RESUME_TIPS.intro,
        bullets: cleanedBullets,
        honesty_reminder:
          tips.honesty_reminder.trim() || DEFAULT_RESUME_TIPS.honesty_reminder,
        apply_skills_reminder:
          tips.apply_skills_reminder.trim() || DEFAULT_RESUME_TIPS.apply_skills_reminder,
      });
      if (res.data) setTips(res.data);
      clearResumeTipsCache();
      toast.success('Applicant resume tips saved.');
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || 'Could not save resume tips.');
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    setResetting(true);
    try {
      const res = await api.post<ResumeTipsConfig>('/system-config/resume-tips/reset');
      setTips(res.data || DEFAULT_RESUME_TIPS);
      clearResumeTipsCache();
      setConfirmReset(false);
      toast.success('Resume tips restored to defaults.');
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || 'Could not reset resume tips.');
    } finally {
      setResetting(false);
    }
  };

  if (loading) {
    return (
      <div className="py-8 flex items-center gap-2.5 text-sm text-slate-500">
        <Loader2 size={16} className="animate-spin text-[#D10043]" />
        <span>Loading applicant resume tips</span>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <label htmlFor="tips-title" className="block text-xs font-semibold text-slate-700">
            Guide Title
          </label>
          <input
            id="tips-title"
            type="text"
            value={tips.title}
            onChange={(e) => setTips((prev) => ({ ...prev, title: e.target.value }))}
            className={INPUT_CLS}
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="tips-honesty" className="block text-xs font-semibold text-slate-700">
            Short Honesty Reminder
          </label>
          <input
            id="tips-honesty"
            type="text"
            value={tips.honesty_reminder}
            onChange={(e) =>
              setTips((prev) => ({ ...prev, honesty_reminder: e.target.value }))
            }
            className={INPUT_CLS}
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <label htmlFor="tips-tooltip" className="block text-xs font-semibold text-slate-700">
          Help Icon Text
        </label>
        <input
          id="tips-tooltip"
          type="text"
          value={tips.tooltip}
          onChange={(e) => setTips((prev) => ({ ...prev, tooltip: e.target.value }))}
          className={INPUT_CLS}
        />
      </div>

      <div className="space-y-1.5">
        <label htmlFor="tips-intro" className="block text-xs font-semibold text-slate-700">
          Opening Sentence
        </label>
        <input
          id="tips-intro"
          type="text"
          value={tips.intro}
          onChange={(e) => setTips((prev) => ({ ...prev, intro: e.target.value }))}
          className={INPUT_CLS}
        />
      </div>

      {/* Bullet List */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <label className="block text-xs font-semibold text-slate-700">
            Resume Tips List ({tips.bullets.length} of 10)
          </label>
          {tips.bullets.length < 10 && (
            <button
              type="button"
              onClick={handleAddBullet}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-[#D10043] border border-rose-200 text-xs font-semibold transition-colors cursor-pointer"
            >
              <Plus size={13} />
              <span>Add Tip</span>
            </button>
          )}
        </div>

        <div className="space-y-2.5">
          {tips.bullets.map((bullet, idx) => (
            <div key={idx} className="flex items-center gap-2 sm:gap-2.5">
              <span className="w-5 sm:w-6 text-xs font-semibold text-slate-500 text-right shrink-0 tabular-nums">
                {idx + 1}.
              </span>
              <input
                type="text"
                aria-label={`Resume tip ${idx + 1}`}
                value={bullet}
                onChange={(e) => handleBulletChange(idx, e.target.value)}
                placeholder="Write a clear, helpful tip for applicants"
                className={`${INPUT_CLS} min-w-0 flex-1`}
              />
              {tips.bullets.length > 1 && (
                <button
                  type="button"
                  onClick={() => handleRemoveBullet(idx)}
                  title="Remove this tip"
                  aria-label={`Remove tip ${idx + 1}`}
                  className="p-2.5 text-slate-400 hover:text-rose-600 rounded-xl hover:bg-rose-50 border border-transparent hover:border-rose-200 transition-colors cursor-pointer shrink-0"
                >
                  <Trash2 size={15} />
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      <div className="space-y-1.5">
        <label htmlFor="tips-skills-note" className="block text-xs font-semibold text-slate-700">
          Job Application Page Reminder
        </label>
        <textarea
          id="tips-skills-note"
          rows={2}
          value={tips.apply_skills_reminder}
          onChange={(e) =>
            setTips((prev) => ({ ...prev, apply_skills_reminder: e.target.value }))
          }
          className={`${INPUT_CLS} resize-y`}
        />
      </div>

      {/* Inline Reset Confirmation */}
      {confirmReset && (
        <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-xs sm:text-sm text-amber-950 leading-relaxed">
            Reset all resume tips back to the original default wording?
          </p>
          <div className="grid grid-cols-2 sm:flex items-center gap-2 w-full sm:w-auto shrink-0">
            <button
              type="button"
              onClick={() => setConfirmReset(false)}
              className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer text-center"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={resetting}
              onClick={handleReset}
              className="px-3.5 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 text-center whitespace-nowrap"
            >
              {resetting ? 'Resetting' : 'Yes, Reset Tips'}
            </button>
          </div>
        </div>
      )}

      {/* Footer Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-4 border-t border-slate-100">
        <p className="text-xs text-slate-600 flex items-start gap-2 leading-relaxed">
          <Lightbulb size={15} className="text-amber-500 shrink-0 mt-0.5" />
          <span>
            Keep tips simple and helpful for job seekers. Avoid mentioning internal scoring formulas or percentages.
          </span>
        </p>

        <div className="grid grid-cols-1 min-[380px]:grid-cols-2 sm:flex items-center gap-2.5 w-full sm:w-auto shrink-0">
          <button
            type="button"
            disabled={resetting}
            onClick={() => setConfirmReset(true)}
            className="w-full sm:w-auto px-4 py-2.5 rounded-xl border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            <RotateCcw size={14} className="shrink-0" />
            <span>Reset Defaults</span>
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-[#D10043] hover:bg-[#b00038] text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 shadow-2xs cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            <Save size={14} className="shrink-0" />
            <span>{saving ? 'Saving Tips' : 'Save Tips'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};

export default ResumeTipsEditor;
