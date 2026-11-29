'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  ChevronLeft,
  ChevronRight,
  HelpCircle,
  FileText,
  CheckCircle2,
  ShieldCheck,
  MessageSquareText,
  ClipboardCheck,
} from 'lucide-react';

export type ReminderContext = 'before_upload' | 'before_followups' | 'before_submit';

interface ReminderPage {
  title: string;
  subtitle: string;
  icon: React.ReactNode;
  points: string[];
  requiresConsent?: boolean;
}

interface ReminderModalProps {
  open: boolean;
  context: ReminderContext;
  onClose: () => void;
  onComplete: (options?: { dontShowAgain?: boolean; consentGiven?: boolean }) => void;
  initialConsentGiven?: boolean;
  allowDontShowAgain?: boolean;
  primaryLabel?: string;
}

const PAGES_BY_CONTEXT: Record<ReminderContext, ReminderPage[]> = {
  before_upload: [
    {
      title: 'Tips for filling out your application',
      subtitle: 'Uploading a resume is optional — you can always enter your details manually.',
      icon: <FileText className="w-6 h-6 text-[#D60041]" />,
      points: [
        'Use a clear, text-based PDF or DOCX file for the best auto-fill results.',
        'Avoid blurry photos or heavy graphics — if something cannot be read, we will leave it blank for you to complete.',
        'You will review and edit every section before anything is submitted.',
      ],
    },
    {
      title: 'What gets filled automatically',
      subtitle: 'Your account details and anything you type stay protected.',
      icon: <CheckCircle2 className="w-6 h-6 text-[#D60041]" />,
      points: [
        'Fields filled from your file are marked "Filled from your resume" so you can double-check them.',
        'Missing or unclear fields are left blank and highlighted instead of guessed.',
        'Your login account email always stays unchanged, and we never overwrite details you already typed without asking.',
      ],
    },
    {
      title: 'Permission to read your resume',
      subtitle: 'Only needed if you choose to auto-fill from an uploaded file.',
      icon: <ShieldCheck className="w-6 h-6 text-[#D60041]" />,
      points: [
        'When you upload a resume to auto-fill the form, the system reads your document to extract education, work history, skills, and trainings.',
        'Your data is used only for your recruitment profile and applications at Mariwasa.',
        'Prefer not to use auto-fill? You can skip this and type your details directly into the form.',
      ],
      requiresConsent: true,
    },
  ],
  before_followups: [
    {
      title: 'Before you answer follow-up questions',
      subtitle: 'A few quick questions help confirm qualifications not yet shown on your profile.',
      icon: <MessageSquareText className="w-6 h-6 text-[#D60041]" />,
      points: [
        'Please answer every question honestly and accurately.',
        'Selecting "No" or "Some experience" is completely okay — only claim experience you actually have.',
        'Your answers are saved with your application and may be discussed during your interview.',
      ],
    },
    {
      title: 'How your answers are used',
      subtitle: 'Giving brief context helps our hiring team understand your background.',
      icon: <ClipboardCheck className="w-6 h-6 text-[#D60041]" />,
      points: [
        'When you select "Yes" or "Some experience", add a short note on where you gained that experience.',
        'After answering, the system will check whether your profile meets the main requirements for this position.',
        'If you made a genuine mistake, you can review and update your details before finalizing.',
      ],
    },
  ],
  before_submit: [
    {
      title: 'Confirm your application details',
      subtitle: 'One last check before sending your application to our hiring team.',
      icon: <ShieldCheck className="w-6 h-6 text-[#D60041]" />,
      points: [
        'I confirm that all personal details, qualifications, documents, and follow-up answers I provided are true and accurate.',
        'I understand that my answers may be verified during screening and interviews.',
        'Once submitted, you can track every stage of your application under My Applications.',
      ],
    },
  ],
};

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export const ReminderModal: React.FC<ReminderModalProps> = ({
  open,
  context,
  onClose,
  onComplete,
  initialConsentGiven = false,
  allowDontShowAgain = true,
  primaryLabel,
}) => {
  const pages = PAGES_BY_CONTEXT[context];
  const [pageIndex, setPageIndex] = useState(0);
  const [dontShowAgain, setDontShowAgain] = useState(false);
  const [consentChecked, setConsentChecked] = useState(initialConsentGiven);
  const dialogRef = useRef<HTMLDivElement>(null);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (open) {
      setPageIndex(0);
      setDontShowAgain(false);
      setConsentChecked(initialConsentGiven);
      previouslyFocusedRef.current = document.activeElement as HTMLElement | null;
      // Focus dialog container for screen readers and keyboard navigation
      requestAnimationFrame(() => {
        dialogRef.current?.focus();
      });
    } else if (previouslyFocusedRef.current) {
      previouslyFocusedRef.current.focus?.();
      previouslyFocusedRef.current = null;
    }
  }, [open, context, initialConsentGiven]);

  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }

      if (e.key === 'Tab' && dialogRef.current) {
        const focusables = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey) {
          if (document.activeElement === first || document.activeElement === dialogRef.current) {
            e.preventDefault();
            last.focus();
          }
        } else {
          if (document.activeElement === last) {
            e.preventDefault();
            first.focus();
          }
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const currentPage = pages[pageIndex] || pages[0];
  const isFirst = pageIndex === 0;
  const isLast = pageIndex === pages.length - 1;

  const handlePrimary = () => {
    if (!isLast) {
      setPageIndex((p) => Math.min(pages.length - 1, p + 1));
      return;
    }
    onComplete({
      dontShowAgain: allowDontShowAgain && context !== 'before_submit' ? dontShowAgain : false,
      consentGiven: context === 'before_upload' ? consentChecked : undefined,
    });
  };

  const handleSkip = () => {
    onComplete({
      dontShowAgain: allowDontShowAgain && context !== 'before_submit' ? dontShowAgain : false,
      consentGiven: context === 'before_upload' ? consentChecked : undefined,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-[2px] p-4"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="reminder-modal-title"
        aria-describedby="reminder-modal-desc"
        tabIndex={-1}
        className="relative w-full max-w-lg rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden outline-none"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 px-6 pt-6 pb-4 border-b border-slate-100">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-rose-50 border border-rose-100">
              {currentPage.icon}
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-[#D60041]">
                {pages.length > 1 ? `Guide ${pageIndex + 1} of ${pages.length}` : 'Reminder'}
              </p>
              <h2 id="reminder-modal-title" className="text-lg font-bold text-slate-900 mt-0.5">
                {currentPage.title}
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close guide"
            className="rounded-lg p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors focus:outline-none focus:ring-2 focus:ring-[#D60041]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="px-6 py-5 space-y-4">
          <p id="reminder-modal-desc" className="text-sm text-slate-600">
            {currentPage.subtitle}
          </p>

          <ul className="space-y-2.5">
            {currentPage.points.map((pt, idx) => (
              <li
                key={idx}
                className="flex items-start gap-2.5 text-sm text-slate-700 leading-relaxed"
              >
                <span
                  aria-hidden="true"
                  className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[#D60041]"
                />
                <span>{pt}</span>
              </li>
            ))}
          </ul>

          {currentPage.requiresConsent && (
            <label className="mt-3 flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 cursor-pointer hover:border-rose-300 transition-colors">
              <input
                type="checkbox"
                checked={consentChecked}
                onChange={(e) => setConsentChecked(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#D60041] focus:ring-[#D60041]"
              />
              <span className="text-xs sm:text-sm text-slate-700 leading-snug">
                I agree to let the system read my uploaded resume to pre-fill my application form
                (optional — required only if you upload a resume to auto-fill).
              </span>
            </label>
          )}

          {allowDontShowAgain && context !== 'before_submit' && isLast && (
            <label className="flex items-center gap-2.5 pt-1 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={dontShowAgain}
                onChange={(e) => setDontShowAgain(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-[#D60041] focus:ring-[#D60041]"
              />
              <span className="text-xs text-slate-500">
                Don&apos;t show these tips again (you can reopen them anytime from the tips icon)
              </span>
            </label>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 bg-slate-50 border-t border-slate-100">
          <div className="flex items-center gap-3">
            {pages.length > 1 && (
              <div className="flex items-center gap-1.5" role="tablist" aria-label="Guide pages">
                {pages.map((p, idx) => (
                  <button
                    key={p.title}
                    type="button"
                    role="tab"
                    aria-selected={idx === pageIndex}
                    aria-label={`Page ${idx + 1}: ${p.title}`}
                    onClick={() => setPageIndex(idx)}
                    className={`h-2 rounded-full transition-all focus:outline-none focus:ring-2 focus:ring-[#D60041] ${
                      idx === pageIndex ? 'w-6 bg-[#D60041]' : 'w-2 bg-slate-300 hover:bg-slate-400'
                    }`}
                  />
                ))}
              </div>
            )}

            {context !== 'before_submit' && (
              <button
                type="button"
                onClick={handleSkip}
                className="text-xs font-medium text-slate-500 hover:text-slate-800 underline-offset-2 hover:underline px-1 py-1 focus:outline-none focus:ring-2 focus:ring-[#D60041] rounded"
              >
                Skip
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 ml-auto">
            {!isFirst && (
              <button
                type="button"
                onClick={() => setPageIndex((p) => Math.max(0, p - 1))}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-[#D60041]"
              >
                <ChevronLeft className="w-4 h-4" />
                Back
              </button>
            )}
            <button
              type="button"
              onClick={handlePrimary}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#D60041] px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-[#b80037] focus:outline-none focus:ring-2 focus:ring-[#D60041] focus:ring-offset-2 transition-colors"
            >
              {isLast ? primaryLabel || (context === 'before_submit' ? 'Confirm & Submit' : 'Got it, continue') : 'Next'}
              {!isLast && <ChevronRight className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export const ReminderTipsButton: React.FC<{
  onClick: () => void;
  label?: string;
}> = ({ onClick, label = 'Tips & guidelines' }) => (
  <button
    type="button"
    onClick={onClick}
    title={label}
    aria-label={label}
    className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:border-rose-300 hover:text-[#D60041] shadow-xs transition-colors focus:outline-none focus:ring-2 focus:ring-[#D60041]"
  >
    <HelpCircle className="w-4 h-4" />
    <span>{label}</span>
  </button>
);

export default ReminderModal;
