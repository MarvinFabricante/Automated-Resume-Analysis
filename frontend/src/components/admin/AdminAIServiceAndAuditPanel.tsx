'use client';

import React, { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import {
  Activity,
  CheckCircle2,
  XCircle,
  Loader2,
  ShieldAlert,
  Save,
  RefreshCw,
} from 'lucide-react';
import api from '../../services/api';
import recruitmentFlowService from '../../services/recruitmentFlowService';

interface HealthCheckResult {
  ok: boolean;
  key_present: boolean;
  key_count: number;
  model_name: string;
  model_valid: boolean;
  error_category?: string | null;
  message: string;
  latency_ms?: number | null;
  checked_at?: string;
}

const AdminAIServiceAndAuditPanel: React.FC = () => {
  const [checkingHealth, setCheckingHealth] = useState(false);
  const [health, setHealth] = useState<HealthCheckResult | null>(null);

  const [eligThreshold, setEligThreshold] = useState<number>(80);
  const [maxRechecks, setMaxRechecks] = useState<number>(2);
  const [savingGate, setSavingGate] = useState(false);

  const [loadingAttempts, setLoadingAttempts] = useState(false);
  const [attempts, setAttempts] = useState<any[]>([]);

  const loadGateAndAudit = useCallback(async () => {
    setLoadingAttempts(true);
    try {
      const [cfgRes, audRes] = await Promise.allSettled([
        api.get('/system-config/recruitment'),
        recruitmentFlowService.getAdminNotEligibleAttempts(100),
      ]);
      if (cfgRes.status === 'fulfilled' && cfgRes.value.data) {
        if (cfgRes.value.data.eligibility_threshold !== undefined) {
          setEligThreshold(Number(cfgRes.value.data.eligibility_threshold));
        }
        if (cfgRes.value.data.eligibility_max_rechecks !== undefined) {
          setMaxRechecks(Number(cfgRes.value.data.eligibility_max_rechecks));
        }
      }
      if (audRes.status === 'fulfilled' && Array.isArray(audRes.value.data?.attempts)) {
        setAttempts(audRes.value.data.attempts);
      }
    } finally {
      setLoadingAttempts(false);
    }
  }, []);

  useEffect(() => {
    loadGateAndAudit();
  }, [loadGateAndAudit]);

  const handleRunHealthCheck = async () => {
    setCheckingHealth(true);
    try {
      const res = await recruitmentFlowService.runGeminiHealthCheck();
      setHealth(res.data);
      if (res.data?.ok) {
        toast.success('AI service check passed.');
      } else {
        toast.error(res.data?.message || 'AI service check reported an issue.');
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || 'Could not run AI service check.');
    } finally {
      setCheckingHealth(false);
    }
  };

  const handleSaveEligibilityGate = async () => {
    setSavingGate(true);
    try {
      await api.put('/system-config/recruitment', {
        eligibility_threshold: eligThreshold,
        eligibility_max_rechecks: maxRechecks,
      });
      toast.success('Eligibility gate settings saved.');
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || 'Could not save eligibility settings.');
    } finally {
      setSavingGate(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* 1. ADMIN AI SERVICE CHECK (ZERO SECRETS) */}
      <div className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-rose-50 border border-rose-100 flex items-center justify-center text-[#D60041]">
              <Activity className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-black text-slate-900">AI Service Check (Gemini)</h3>
              <p className="text-xs text-slate-500">
                Runs one small test call to verify API key presence, active model validity, and
                connectivity (never displays keys or secrets).
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={checkingHealth}
            onClick={handleRunHealthCheck}
            className="inline-flex items-center gap-2 rounded-xl bg-[#D60041] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#b80037] disabled:opacity-60 cursor-pointer"
          >
            {checkingHealth ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" /> Checking...
              </>
            ) : (
              <>
                <Activity className="w-4 h-4" /> Run AI Service Check
              </>
            )}
          </button>
        </div>

        {health && (
          <div
            className={`rounded-2xl border p-4 space-y-2 ${
              health.ok ? 'border-emerald-200 bg-emerald-50/60' : 'border-rose-200 bg-rose-50/60'
            }`}
          >
            <div className="flex items-center gap-2 text-sm font-bold">
              {health.ok ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              ) : (
                <XCircle className="w-4 h-4 text-rose-600" />
              )}
              <span className={health.ok ? 'text-emerald-900' : 'text-rose-900'}>
                {health.message}
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs pt-1">
              <div className="rounded-lg bg-white/80 p-2 border border-slate-200/70">
                <span className="text-slate-500 block">API Key Present</span>
                <span className="font-bold text-slate-900">
                  {health.key_present ? `Yes (${health.key_count} configured)` : 'No'}
                </span>
              </div>
              <div className="rounded-lg bg-white/80 p-2 border border-slate-200/70">
                <span className="text-slate-500 block">Model</span>
                <span className="font-bold text-slate-900">{health.model_name}</span>
              </div>
              <div className="rounded-lg bg-white/80 p-2 border border-slate-200/70">
                <span className="text-slate-500 block">Model Valid</span>
                <span className="font-bold text-slate-900">{health.model_valid ? 'Yes' : 'No'}</span>
              </div>
              <div className="rounded-lg bg-white/80 p-2 border border-slate-200/70">
                <span className="text-slate-500 block">
                  {health.ok ? 'Latency' : 'Error Category'}
                </span>
                <span className="font-bold text-slate-900">
                  {health.ok
                    ? `${Math.round(health.latency_ms || 0)} ms`
                    : health.error_category || 'unknown'}
                </span>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 2. ELIGIBILITY GATE DEFAULTS */}
      <div className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-black text-slate-900">
              Application Eligibility Gate Defaults
            </h3>
            <p className="text-xs text-slate-500">
              Applicants must meet the threshold (default 80%) on the deterministic score before
              submitting. Applicants never see percentages or weights.
            </p>
          </div>
          <button
            type="button"
            disabled={savingGate}
            onClick={handleSaveEligibilityGate}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
          >
            {savingGate ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            Save Gate Defaults
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Default Eligibility Threshold (%) — &quot;at least X&quot; passes
            </label>
            <input
              type="number"
              min={0}
              max={100}
              value={eligThreshold}
              onChange={(e) => setEligThreshold(Number(e.target.value))}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Max Re-checks per Job (default 2 = 3 total attempts)
            </label>
            <input
              type="number"
              min={0}
              max={10}
              value={maxRechecks}
              onChange={(e) => setMaxRechecks(Number(e.target.value))}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold"
            />
          </div>
        </div>
      </div>

      {/* 3. NOT-ELIGIBLE ATTEMPTS AUDIT LIST */}
      <div className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-700">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-black text-slate-900">
                Not-Eligible Application Attempts (Audit Log)
              </h3>
              <p className="text-xs text-slate-500">
                Recorded for audit only — these do not count toward the 3-active limit and do not
                create HR candidate cards.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={loadingAttempts}
            onClick={loadGateAndAudit}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingAttempts ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        {loadingAttempts ? (
          <p className="text-xs text-slate-500 py-4 text-center">Loading audit records...</p>
        ) : attempts.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
            No not-eligible attempts recorded yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
                  <th className="py-2 pr-3">Date</th>
                  <th className="py-2 pr-3">Applicant</th>
                  <th className="py-2 pr-3">Position</th>
                  <th className="py-2 pr-3">Attempt</th>
                  <th className="py-2 pr-3">Internal Score</th>
                  <th className="py-2">Reasons / Areas Needing Attention</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {attempts.map((a) => (
                  <tr key={a.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 pr-3 whitespace-nowrap text-slate-500">
                      {a.created_at ? new Date(a.created_at).toLocaleString() : '—'}
                    </td>
                    <td className="py-2.5 pr-3 font-medium text-slate-800">
                      {a.user_email || `User #${a.user_id}`}
                    </td>
                    <td className="py-2.5 pr-3 font-semibold text-slate-900">
                      {a.job_title || `Job #${a.job_id}`}
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-slate-600">#{a.attempt_number}</td>
                    <td className="py-2.5 pr-3 font-mono font-bold text-rose-700">
                      {a.internal_score !== null && a.internal_score !== undefined
                        ? `${Math.round(a.internal_score)}% / ${Math.round(a.threshold_used)}%`
                        : '—'}
                    </td>
                    <td className="py-2.5 text-slate-600 max-w-md">
                      {(a.areas_needing_attention || []).join('; ') || 'Below threshold'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

export default AdminAIServiceAndAuditPanel;
