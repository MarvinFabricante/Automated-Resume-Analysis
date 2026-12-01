'use client';

import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  AlertCircle,
  Copy,
  Check,
  Loader2,
  Link2,
  PlugZap,
} from 'lucide-react';
import assessmentService, {
  AssessmentSetupConfig,
  TestGoogleFormConnectionResult,
  buildHrGoogleFormsConnectUrl,
} from '../../../services/assessmentService';
import {
  extractGoogleFormId,
  extractPrefillEntryKey,
  validateGoogleFormResponderLink,
} from '../../../utils/googleFormsAssessmentHelpers';

export interface GoogleFormAssessmentValues {
  assessment_form_url: string;
  assessment_form_id: string;
  assessment_prefill_entry: string;
  assessment_deadline_days: string;
  assessment_instructions: string;
  assessment_auto_send: boolean;
}

interface GoogleFormAssessmentSetupProps {
  values: GoogleFormAssessmentValues;
  onChange: (patch: Partial<GoogleFormAssessmentValues>) => void;
  error?: string | null;
}

const GoogleFormAssessmentSetup: React.FC<GoogleFormAssessmentSetupProps> = ({
  values,
  onChange,
  error,
}) => {
  const [config, setConfig] = useState<AssessmentSetupConfig | null>(null);
  const [copiedEmail, setCopiedEmail] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [testResult, setTestResult] = useState<TestGoogleFormConnectionResult | null>(null);

  useEffect(() => {
    let mounted = true;
    assessmentService
      .getConfig()
      .then((res) => {
        if (mounted) setConfig(res);
      })
      .catch(() => {
        // Non-blocking: HR can still configure the link even if config endpoint is unreachable
      });
    return () => {
      mounted = false;
    };
  }, []);

  const serviceAccountConfigured = Boolean(config?.service_account_configured);
  const oauthConnected = Boolean(config?.oauth_connected);
  const oauthNeedsReconnect = Boolean(config?.oauth_needs_reconnect);
  const serviceAccountEmail = config?.service_account_email || '';

  const handleConnectGoogleForms = () => {
    window.location.href = buildHrGoogleFormsConnectUrl();
  };

  const handleCopyServiceAccount = async () => {
    if (!serviceAccountEmail) return;
    try {
      await navigator.clipboard.writeText(serviceAccountEmail);
      setCopiedEmail(true);
      setTimeout(() => setCopiedEmail(false), 2000);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const handleUrlChange = (raw: string) => {
    setTestResult(null);
    const patch: Partial<GoogleFormAssessmentValues> = { assessment_form_url: raw };
    const detectedEntry = extractPrefillEntryKey(raw);
    if (detectedEntry && !values.assessment_prefill_entry) {
      patch.assessment_prefill_entry = detectedEntry;
    }
    onChange(patch);
  };

  const handleFormIdChange = (raw: string) => {
    setTestResult(null);
    const extracted = extractGoogleFormId(raw);
    onChange({ assessment_form_id: extracted || raw.trim() });
  };

  const handleTestConnection = async () => {
    const check = validateGoogleFormResponderLink(values.assessment_form_url);
    if (!values.assessment_form_url.trim()) {
      setTestResult({
        ok: false,
        link_valid: false,
        api_reachable: false,
        service_account_email: serviceAccountEmail,
        error_category: 'invalid_link',
        message: 'Enter a Google Form responder link first.',
      });
      return;
    }
    if (!check.valid) {
      setTestResult({
        ok: false,
        link_valid: false,
        api_reachable: false,
        service_account_email: serviceAccountEmail,
        error_category: 'invalid_link',
        message: check.error || 'Invalid Google Form link.',
      });
      return;
    }

    setIsTesting(true);
    setTestResult(null);
    try {
      const res = await assessmentService.testConnection(
        check.normalizedUrl || values.assessment_form_url.trim(),
        values.assessment_form_id.trim() || null
      );
      setTestResult(res);
      const patch: Partial<GoogleFormAssessmentValues> = {};
      if (res.normalized_url) patch.assessment_form_url = res.normalized_url;
      if (res.extracted_form_id && !values.assessment_form_id) {
        patch.assessment_form_id = res.extracted_form_id;
      }
      if (res.detected_prefill_entry && !values.assessment_prefill_entry) {
        patch.assessment_prefill_entry = res.detected_prefill_entry;
      }
      if (Object.keys(patch).length > 0) {
        onChange(patch);
      }
    } catch (err: any) {
      setTestResult({
        ok: false,
        link_valid: true,
        api_reachable: false,
        service_account_email: serviceAccountEmail,
        error_category: 'api_error',
        message:
          err?.response?.data?.detail ||
          err?.message ||
          'Could not test Google Form connection right now. Please try again.',
      });
    } finally {
      setIsTesting(false);
    }
  };

  const inputClasses = (hasErr?: boolean) =>
    `w-full px-3.5 py-2.5 bg-white border ${
      hasErr ? 'border-red-300 ring-1 ring-red-50' : 'border-slate-200'
    } rounded-xl text-xs sm:text-sm text-slate-900 focus:outline-none focus:border-[#d81159] focus:ring-2 focus:ring-pink-50 transition-colors`;

  return (
    <div
      data-testid="google-form-assessment-setup"
      className="md:col-span-2 p-4 sm:p-5 rounded-2xl border border-slate-200 bg-slate-50/60 space-y-4"
    >
      <div>
        <span className="text-xs sm:text-sm font-bold text-slate-900 block">
          Google Form Assessment (Optional)
        </span>
        <span className="text-[11px] text-slate-500">
          Attach a Google Form quiz for candidates who pass the initial interview. Leave blank if this position does not use an assessment.
        </span>
      </div>

      {/* HR Setup Instructions & Google Forms API Connection Status */}
      <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5 text-xs text-slate-700">
        {/* Live API Connection Banner */}
        {config && (
          <div
            className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 ${
              config.api_configured
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : 'border-amber-200 bg-amber-50 text-amber-900'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {config.api_configured ? (
                <CheckCircle2 size={15} className="text-emerald-600 shrink-0" />
              ) : (
                <AlertCircle size={15} className="text-amber-600 shrink-0" />
              )}
              <span className="text-[11px] sm:text-xs font-semibold">
                {oauthConnected
                  ? `Google Forms API connected via ${config.oauth_connected_email || 'HR Google account'}`
                  : serviceAccountConfigured
                    ? 'Google Forms API connected via System Service Account'
                    : oauthNeedsReconnect
                      ? 'Reconnect your Google account once to grant read-only Google Forms access'
                      : 'Connect your HR Google account to enable automatic Google Forms API syncing'}
              </span>
            </div>
            {(!oauthConnected || oauthNeedsReconnect) && (
              <button
                type="button"
                onClick={handleConnectGoogleForms}
                data-testid="connect-google-forms-btn"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold transition-colors cursor-pointer shrink-0"
              >
                <PlugZap size={12} />
                <span>{oauthNeedsReconnect ? 'Reconnect Google for Forms' : 'Connect Google Forms'}</span>
              </button>
            )}
          </div>
        )}

        <p className="font-bold text-slate-900">How to prepare your Google Form:</p>
        <ol className="list-decimal list-inside space-y-1 text-[11px] sm:text-xs text-slate-600 leading-relaxed">
          <li>
            In Google Forms, open <strong>Settings</strong> and turn on <strong>Make this a quiz</strong> with answer keys and point values.
          </li>
          <li>
            Require sign-in / collect email addresses if possible so respondent emails are recorded.
          </li>
          <li>
            Add a short-answer question titled <strong>Application code</strong> (you can paste a pre-filled responder link so the system pre-fills each applicant&apos;s code automatically).
          </li>
          <li>
            {serviceAccountConfigured ? (
              <>
                Share the Google Form (<strong>Editor</strong> access) with the system service account email below (or own/share it with your connected HR Google account) so responses sync automatically:
              </>
            ) : oauthConnected ? (
              <>
                Ensure the Google Form is owned by or shared (<strong>Editor</strong> access) with <strong>{config?.oauth_connected_email}</strong> so responses sync automatically.
              </>
            ) : (
              <>
                Click <strong>{oauthNeedsReconnect ? 'Reconnect Google for Forms' : 'Connect Google Forms'}</strong> above so the system can read quiz scores from your Google Forms automatically (CSV upload and manual entry also work).
              </>
            )}
          </li>
        </ol>

        {serviceAccountConfigured && serviceAccountEmail && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
            <div className="min-w-0">
              <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                System Service Account Email
              </span>
              <code
                data-testid="service-account-email"
                className="text-xs font-mono text-slate-900 break-all"
              >
                {serviceAccountEmail}
              </code>
            </div>
            <button
              type="button"
              onClick={handleCopyServiceAccount}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 transition-colors cursor-pointer shrink-0"
            >
              {copiedEmail ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}
              <span>{copiedEmail ? 'Copied' : 'Copy email'}</span>
            </button>
          </div>
        )}
      </div>

      {/* Responder Link + Test Connection */}
      <div className="space-y-2">
        <label className="block text-xs font-semibold text-slate-700">
          Google Form Responder Link
        </label>
        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Link2
              size={14}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
            />
            <input
              type="url"
              placeholder="https://docs.google.com/forms/d/e/.../viewform or https://forms.gle/..."
              className={`${inputClasses(Boolean(error))} pl-9`}
              value={values.assessment_form_url}
              onChange={(e) => handleUrlChange(e.target.value)}
            />
          </div>
          <button
            type="button"
            disabled={isTesting}
            onClick={handleTestConnection}
            data-testid="test-google-form-connection-btn"
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-xs font-bold text-slate-800 transition-colors disabled:opacity-60 cursor-pointer shrink-0"
          >
            {isTesting ? (
              <Loader2 size={14} className="animate-spin text-slate-600" />
            ) : (
              <PlugZap size={14} className="text-slate-700" />
            )}
            <span>{isTesting ? 'Testing...' : 'Test connection'}</span>
          </button>
        </div>
        {error && <p className="text-xs font-medium text-red-600">{error}</p>}

        {testResult && (() => {
          const isFullyConnected = Boolean(testResult.ok && testResult.api_reachable);
          const isWarn =
            !isFullyConnected &&
            Boolean(testResult.link_valid) &&
            ['api_not_configured', 'not_configured', 'missing_form_id', 'forms_scope_missing'].includes(
              testResult.error_category || ''
            );
          const needsOauthConnect = ['api_not_configured', 'forms_scope_missing', 'oauth_expired'].includes(
            testResult.error_category || ''
          );
          return (
            <div
              data-testid="test-google-form-connection-result"
              className={`rounded-xl border p-3 text-xs flex items-start gap-2.5 ${
                isFullyConnected
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : isWarn
                    ? 'bg-amber-50 border-amber-200 text-amber-900'
                    : 'bg-rose-50 border-rose-200 text-rose-900'
              }`}
            >
              {isFullyConnected ? (
                <CheckCircle2 size={15} className="text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle
                  size={15}
                  className={
                    isWarn ? 'text-amber-600 shrink-0 mt-0.5' : 'text-rose-600 shrink-0 mt-0.5'
                  }
                />
              )}
              <div className="space-y-1.5 flex-1">
                <p className="font-semibold leading-relaxed">{testResult.message}</p>
                {testResult.form_title && (
                  <p className="text-[11px] opacity-85">
                    Form: <strong>{testResult.form_title}</strong>
                    {typeof testResult.is_quiz === 'boolean' &&
                      ` • Quiz mode: ${testResult.is_quiz ? 'Yes' : 'Not enabled'}`}
                    {typeof testResult.has_application_code_question === 'boolean' &&
                      ` • "Application code" field: ${
                        testResult.has_application_code_question ? 'Found' : 'Not detected'
                      }`}
                  </p>
                )}
                {needsOauthConnect && (
                  <button
                    type="button"
                    onClick={handleConnectGoogleForms}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold cursor-pointer"
                  >
                    <PlugZap size={12} />
                    <span>Connect / Reconnect Google for Forms</span>
                  </button>
                )}
              </div>
            </div>
          );
        })()}
      </div>

      {/* Form ID (for Google Forms API sync) & Prefill Entry Key */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            Google Form ID or Editor URL (for API sync)
          </label>
          <input
            type="text"
            placeholder="Paste /forms/d/<FORM_ID>/edit or Form ID"
            className={inputClasses()}
            value={values.assessment_form_id}
            onChange={(e) => handleFormIdChange(e.target.value)}
          />
          <p className="mt-1 text-[11px] text-slate-500">
            Used by the background reader to pull quiz scores automatically. CSV upload and manual entry also work as fallbacks.
          </p>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            Deadline (days after assignment)
          </label>
          <input
            type="number"
            min={1}
            max={90}
            placeholder="e.g. 3"
            className={inputClasses()}
            value={values.assessment_deadline_days}
            onChange={(e) => onChange({ assessment_deadline_days: e.target.value })}
          />
          <p className="mt-1 text-[11px] text-slate-500">
            Sends a reminder before due date; HR decides if overdue (no auto-rejection).
          </p>
        </div>
      </div>

      <div>
        <label className="block text-xs font-semibold text-slate-700 mb-1">
          Short Assessment Instructions for Applicants
        </label>
        <textarea
          rows={2}
          placeholder="e.g. Complete all items within 45 minutes and keep your Application code intact."
          className={`${inputClasses()} resize-none`}
          value={values.assessment_instructions}
          onChange={(e) => onChange({ assessment_instructions: e.target.value })}
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            Prefill Entry Parameter (Optional)
          </label>
          <input
            type="text"
            placeholder="e.g. entry.123456789"
            className={inputClasses()}
            value={values.assessment_prefill_entry}
            onChange={(e) => onChange({ assessment_prefill_entry: e.target.value })}
          />
          <p className="mt-1 text-[11px] text-slate-500">
            Auto-detected if you paste a prefilled link above.
          </p>
        </div>

        <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-white p-3 cursor-pointer">
          <input
            type="checkbox"
            checked={values.assessment_auto_send}
            onChange={(e) => onChange({ assessment_auto_send: e.target.checked })}
            className="mt-0.5 h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-500"
          />
          <span className="text-xs text-slate-700 leading-snug">
            <strong className="block text-slate-900">Send automatically after Initial Interview Passed</strong>
            Assigns the assessment and notifies the candidate as soon as HR marks their initial interview Passed.
          </span>
        </label>
      </div>
    </div>
  );
};

export default GoogleFormAssessmentSetup;
