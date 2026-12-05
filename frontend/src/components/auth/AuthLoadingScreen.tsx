'use client';

import React from 'react';
import { Check, Loader2, Lock, ShieldCheck } from 'lucide-react';
import logo from '../../assets/logo.png';

export type AuthLoadingStage =
  | 'authenticating'
  | 'google_redirect'
  | 'google_callback'
  | 'workspace_link'
  | 'opening_portal'
  | 'verifying_session'
  | 'loading_reset';

export interface AuthLoadingScreenProps {
  stage?: AuthLoadingStage;
  role?: string | null;
  userName?: string | null;
  userEmail?: string | null;
  title?: string;
  subtitle?: string;
}

type StepStatus = 'done' | 'active' | 'pending';

interface ProgressStep {
  label: string;
  status: StepStatus;
}

const getPortalLabels = (role?: string | null) => {
  const norm = String(role || '').trim().toUpperCase();
  if (norm === 'ADMIN') {
    return {
      portalName: 'Admin Portal',
      roleBadge: 'Administrator',
    };
  }
  if (norm === 'HR') {
    return {
      portalName: 'HR Workspace',
      roleBadge: 'HR Staff',
    };
  }
  if (norm === 'CANDIDATE') {
    return {
      portalName: 'Candidate Portal',
      roleBadge: 'Candidate',
    };
  }
  return {
    portalName: 'your workspace',
    roleBadge: 'Mariwasa Portal',
  };
};

const getFirstName = (name?: string | null): string => {
  const cleaned = String(name || '').trim();
  if (!cleaned) return '';
  return cleaned.split(/\s+/)[0] || '';
};

const AuthLoadingScreen: React.FC<AuthLoadingScreenProps> = ({
  stage = 'authenticating',
  role,
  userName,
  userEmail,
  title,
  subtitle,
}) => {
  const { portalName, roleBadge } = getPortalLabels(role);
  const firstName = getFirstName(userName);

  const stageConfig = (() => {
    switch (stage) {
      case 'google_redirect':
        return {
          heading: 'Connecting to Google',
          description: 'Taking you to Google Sign-In so you can verify your account safely.',
          steps: [
            { label: 'Prepare secure sign-in request', status: 'done' as StepStatus },
            { label: 'Connect to Google authentication', status: 'active' as StepStatus },
            { label: `Open ${portalName}`, status: 'pending' as StepStatus },
          ],
        };
      case 'google_callback':
        return {
          heading: 'Completing Google Sign-In',
          description: firstName
            ? `Welcome back, ${firstName}. Verifying your session and opening ${portalName}.`
            : `Verifying your Google account and preparing ${portalName}.`,
          steps: [
            { label: 'Google identity verified', status: 'done' as StepStatus },
            { label: 'Load account permissions', status: 'active' as StepStatus },
            { label: `Open ${portalName}`, status: 'pending' as StepStatus },
          ],
        };
      case 'workspace_link':
        return {
          heading: 'Connecting Google Workspace',
          description: 'Redirecting to connect Google Calendar and Forms for your HR account.',
          steps: [
            { label: 'Account credentials verified', status: 'done' as StepStatus },
            { label: 'Connect Calendar and Forms access', status: 'active' as StepStatus },
            { label: 'Open HR Workspace', status: 'pending' as StepStatus },
          ],
        };
      case 'opening_portal':
        return {
          heading: `Opening ${portalName}`,
          description: firstName
            ? `Welcome back, ${firstName}. Taking you to your dashboard now.`
            : `Sign-in complete. Loading ${portalName} now.`,
          steps: [
            { label: 'Account verified', status: 'done' as StepStatus },
            { label: 'Permissions confirmed', status: 'done' as StepStatus },
            { label: `Open ${portalName}`, status: 'active' as StepStatus },
          ],
        };
      case 'verifying_session':
        return {
          heading: role ? `Opening ${portalName}` : 'Verifying your session',
          description: `Checking your access and preparing ${portalName}.`,
          steps: [
            { label: 'Check active session', status: 'done' as StepStatus },
            { label: 'Verify portal permissions', status: 'active' as StepStatus },
            { label: `Load ${portalName}`, status: 'pending' as StepStatus },
          ],
        };
      case 'loading_reset':
        return {
          heading: 'Preparing Password Reset',
          description: 'Verifying your reset link and loading the password update page.',
          steps: [
            { label: 'Check reset link', status: 'active' as StepStatus },
            { label: 'Load security form', status: 'pending' as StepStatus },
          ],
        };
      case 'authenticating':
      default:
        return {
          heading: 'Signing you in',
          description: 'Checking your credentials and setting up your secure session.',
          steps: [
            { label: 'Verify email and password', status: 'active' as StepStatus },
            { label: 'Confirm portal permissions', status: 'pending' as StepStatus },
            { label: `Open ${portalName}`, status: 'pending' as StepStatus },
          ],
        };
    }
  })();

  const finalTitle = title || stageConfig.heading;
  const finalSubtitle = subtitle || stageConfig.description;
  const steps: ProgressStep[] = stageConfig.steps;

  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="relative min-h-screen supports-[min-height:100dvh]:min-h-[100dvh] w-full overflow-hidden bg-[#F8FAFC] text-slate-900 flex flex-col items-center justify-center px-4 py-10 antialiased"
    >
      {/* Subtle Architectural Grid Backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundImage:
            'linear-gradient(to right, rgba(148, 163, 184, 0.14) 1px, transparent 1px), linear-gradient(to bottom, rgba(148, 163, 184, 0.14) 1px, transparent 1px)',
          backgroundSize: '40px 40px',
          maskImage: 'radial-gradient(ellipse 70% 65% at 50% 45%, #000 35%, transparent 100%)',
          WebkitMaskImage: 'radial-gradient(ellipse 70% 65% at 50% 45%, #000 35%, transparent 100%)',
        }}
      />

      {/* Soft Ambient Brand Accents */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-28 right-[-8%] w-[420px] h-[420px] rounded-full bg-rose-200/35 blur-[110px]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-28 left-[-8%] w-[380px] h-[380px] rounded-full bg-slate-200/60 blur-[110px]"
      />

      {/* Executive Centered Authentication Card */}
      <div className="relative z-10 w-full max-w-[448px] bg-white rounded-2xl border border-slate-200/90 shadow-2xl shadow-slate-900/[0.06] overflow-hidden animate-in fade-in zoom-in-[0.98] duration-200">
        {/* Smooth Top Indeterminate Progress Track */}
        <div className="h-1 w-full bg-slate-100 relative overflow-hidden">
          <div className="absolute inset-y-0 left-0 w-2/5 rounded-full bg-gradient-to-r from-rose-300 via-[#D60041] to-rose-400 animate-auth-progress" />
        </div>

        <div className="p-6 sm:p-8">
          {/* Header Brand Row */}
          <div className="flex items-center justify-between gap-3 mb-7">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-slate-50 border border-slate-200/90 flex items-center justify-center shrink-0 p-1.5">
                <img
                  src={(logo as any)?.src || logo}
                  alt="Mariwasa Logo"
                  className="w-full h-full object-contain"
                />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-900 tracking-tight leading-none">
                  Mariwasa Portal
                </p>
                <p className="text-[11px] font-medium text-slate-500 mt-1 leading-none">
                  Recruitment System
                </p>
              </div>
            </div>

            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200/80 text-[11px] font-semibold text-emerald-700 shrink-0">
              <ShieldCheck size={12} />
              <span>Secure Sign-In</span>
            </span>
          </div>

          {/* Focal Emblem + Title + Subtitle */}
          <div className="flex items-start gap-4 mb-6">
            <div className="relative shrink-0 mt-0.5">
              <div className="w-12 h-12 rounded-2xl bg-rose-50/90 border border-rose-200/80 flex items-center justify-center text-[#D60041] shadow-2xs">
                <Loader2 size={22} className="animate-spin" />
              </div>
            </div>

            <div className="min-w-0 flex-1">
              <h1 className="text-lg sm:text-xl font-bold text-slate-950 tracking-tight leading-snug break-words">
                {finalTitle}
              </h1>
              <p className="text-xs sm:text-sm text-slate-600 mt-1 leading-relaxed break-words">
                {finalSubtitle}
              </p>
            </div>
          </div>

          {/* 3-Step Live Authentication Progress List */}
          <div className="rounded-xl bg-slate-50/90 border border-slate-200/80 p-4 space-y-3">
            {steps.map((step) => {
              const isDone = step.status === 'done';
              const isActive = step.status === 'active';
              return (
                <div
                  key={step.label}
                  className="flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {isDone ? (
                      <span className="w-5 h-5 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                        <Check size={12} strokeWidth={2.5} />
                      </span>
                    ) : isActive ? (
                      <span className="w-5 h-5 rounded-full bg-rose-50 border border-rose-200 text-[#D60041] flex items-center justify-center shrink-0">
                        <Loader2 size={11} className="animate-spin" />
                      </span>
                    ) : (
                      <span className="w-5 h-5 rounded-full bg-white border border-slate-200 flex items-center justify-center shrink-0">
                        <span className="w-1.5 h-1.5 rounded-full bg-slate-300" />
                      </span>
                    )}

                    <span
                      className={`text-xs sm:text-[13px] leading-snug break-words ${
                        isActive
                          ? 'font-semibold text-slate-950'
                          : isDone
                            ? 'font-medium text-slate-700'
                            : 'font-medium text-slate-400'
                      }`}
                    >
                      {step.label}
                    </span>
                  </div>

                  {isDone && (
                    <span className="text-[11px] font-semibold text-emerald-700 shrink-0">
                      Done
                    </span>
                  )}
                  {isActive && (
                    <span className="text-[11px] font-semibold text-[#D60041] bg-rose-50 border border-rose-200/70 px-2 py-0.5 rounded-full shrink-0">
                      In progress
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Clean Trust Footer */}
        <div className="px-6 sm:px-8 py-3.5 bg-slate-50/80 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
          <div className="inline-flex items-center gap-1.5 font-medium">
            <Lock size={12} className="text-emerald-600 shrink-0" />
            <span>Encrypted connection</span>
          </div>

          <span className="font-semibold text-slate-700 break-all">
            {userEmail || roleBadge}
          </span>
        </div>
      </div>

      <p className="relative z-10 mt-6 text-xs font-medium text-slate-400 text-center">
        Mariwasa Siam Ceramics Inc. · Recruitment &amp; Talent Portal
      </p>
    </div>
  );
};

export default AuthLoadingScreen;
