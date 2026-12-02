'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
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
  Download,
} from 'lucide-react';
import {
  DEFAULT_RESUME_TIPS,
  ResumeTipsConfig,
  fetchResumeTipsConfig,
  getAtsTemplateDownloadUrl,
} from '../../utils/resumeTipsConfig';

export type ReminderContext =
  | 'before_upload'
  | 'before_followups'
  | 'before_submit'
  | 'before_assessment';

export interface ReminderPage {
  title: string;
  subtitle: string;
  icon: React.ReactNode;
  points: string[];
  requiresConsent?: boolean;
  showTemplateDownload?: boolean;
}

export interface ReminderModalProps {
  open: boolean;
  context: ReminderContext;
  onClose: () => void;
  onComplete: (options?: {
    skipped?: boolean;
    dontShowAgain?: boolean;
    consentGiven?: boolean;
  }) => void;
  initialConsentGiven?: boolean;
  initialPageIndex?: number;
  allowDontShowAgain?: boolean;
  primaryLabel?: string;
  guestNotice?: string;
}

export function buildReminderPages(
  context: ReminderContext,
  tips: ResumeTipsConfig = DEFAULT_RESUME_TIPS
): ReminderPage[] {
  if (context === 'before_upload') {
    return [
      {
        title: tips.title || 'Before uploading a resume',
        subtitle:
          tips.intro ||
          'Uploading a resume is optional — you can always fill in the form manually.',
        icon: <FileText className="w-5 h-5 text-slate-700" />,
        points:
          tips.bullets && tips.bullets.length > 0
            ? tips.bullets.slice(0, 5)
            : DEFAULT_RESUME_TIPS.bullets,
        showTemplateDownload: true,
      },
      {
        title: 'How auto-fill works',
        subtitle: 'Anything you already typed stays protected, and nothing is invented.',
        icon: <CheckCircle2 className="w-5 h-5 text-slate-700" />,
        points: [
          'Fields populated from your file are marked "Filled from your resume" so you can verify them.',
          'Uncertain or missing details are left blank and highlighted for you to complete.',
          'We never overwrite input you already typed, and your login account email stays unchanged.',
        ],
      },
      {
        title: 'Consent for automated resume reading',
        subtitle: 'Required only if you choose to upload a resume for auto-fill.',
        icon: <ShieldCheck className="w-5 h-5 text-slate-700" />,
        points: [
          'With your permission, the system reads your uploaded resume to extract education, work experience, skills, and trainings into this form.',
          'Your information is used strictly for your recruitment profile and applications at Mariwasa.',
          'Prefer not to use auto-fill? Click Skip to enter your details manually.',
        ],
        requiresConsent: true,
      },
    ];
  }

  if (context === 'before_followups') {
    return [
      {
        title: 'Answer follow-up questions honestly',
        subtitle: 'These short questions check requirements not yet confirmed in your form.',
        icon: <MessageSquareText className="w-5 h-5 text-slate-700" />,
        points: [
          'Please answer every question honestly based on your actual qualifications and experience.',
          'Choosing "No" or "Some experience" is completely fine — only confirm experience you truly have.',
          tips.honesty_reminder || 'Only include what is true and accurate.',
        ],
      },
      {
        title: 'Answers may be used in your interview',
        subtitle: 'Your responses become part of your application record.',
        icon: <ClipboardCheck className="w-5 h-5 text-slate-700" />,
        points: [
          'Your follow-up answers are saved with your application and may be discussed and verified during your interview.',
          'When selecting "Yes" or "Some experience", add a short note on where you gained it.',
          'You can review and adjust your answers before submitting your application.',
        ],
      },
    ];
  }

  if (context === 'before_submit') {
    return [
      {
        title: 'Confirm your details are true',
        subtitle: 'Please verify your information before submitting your application.',
        icon: <ShieldCheck className="w-5 h-5 text-slate-700" />,
        points: [
          'Confirm that all personal details, education, work experience, skills, certifications, documents, and answers you provided are true and complete.',
          'Inaccurate or misleading statements may affect your application at any stage of hiring.',
        ],
      },
      {
        title: 'What happens next',
        subtitle: 'HR reviews submitted applications carefully.',
        icon: <CheckCircle2 className="w-5 h-5 text-slate-700" />,
        points: [
          'Once submitted, your application status will appear under My Applications.',
          'Your structured profile is saved so you can reuse it for future positions without re-typing.',
        ],
      },
    ];
  }

  // before_assessment
  return [
    {
      title: 'Before starting your assessment',
      subtitle: 'Please review the assessment rules carefully before opening the form.',
      icon: <ClipboardCheck className="w-5 h-5 text-slate-700" />,
      points: [
        'Complete the assessment honestly and independently without outside assistance.',
        'Ensure a stable internet connection before submitting the Google Form.',
        'Keep the prefilled Application Code unchanged so your response matches your application.',
      ],
    },
    {
      title: 'One attempt only',
      subtitle: 'Only your first valid submission before the deadline will be counted.',
      icon: <ShieldCheck className="w-5 h-5 text-slate-700" />,
      points: [
        'You have one attempt for this assessment — duplicate submissions are not scored.',
        'Submit before the stated deadline; after submitting the Google Form, click "I have submitted" on the assessment page.',
      ],
    },
  ];
}

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export const ReminderModal: React.FC<ReminderModalProps> = ({
  open,
  context,
  onClose,
  onComplete,
  initialConsentGiven = false,
  initialPageIndex = 0,
  allowDontShowAgain = false,
  primaryLabel,
  guestNotice,
}) => {
  const [tipsConfig, setTipsConfig] = useState<ResumeTipsConfig>(DEFAULT_RESUME_TIPS);
  const pages = useMemo(() => buildReminderPages(context, tipsConfig), [context, tipsConfig]);

  const [pageIndex, setPageIndex] = useState(0);
  const [dontShowAgain, setDontShowAgain] = useState(false);
  const [consentChecked, setConsentChecked] = useState(initialConsentGiven);
  const dialogRef = useRef<HTMLDivElement>(null);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (context !== 'before_upload') return;
    let active = true;
    fetchResumeTipsConfig().then((cfg) => {
      if (active) setTipsConfig(cfg);
    });
    return () => {
      active = false;
    };
  }, [context]);

  useEffect(() => {
    if (open) {
      const clampedStart = Math.max(0, Math.min(pages.length - 1, initialPageIndex));
      setPageIndex(clampedStart);
      setDontShowAgain(false);
      setConsentChecked(initialConsentGiven);
      previouslyFocusedRef.current = document.activeElement as HTMLElement | null;
      requestAnimationFrame(() => {
        const firstFocusable = dialogRef.current?.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
        (firstFocusable || dialogRef.current)?.focus();
      });
    } else if (previouslyFocusedRef.current) {
      previouslyFocusedRef.current.focus?.();
      previouslyFocusedRef.current = null;
    }
  }, [open, context, initialConsentGiven, initialPageIndex, pages.length]);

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
        if (focusables.length === 0) {
          e.preventDefault();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey) {
          if (document.activeElement === first || document.activeElement === dialogRef.current) {
            e.preventDefault();
            last.focus();
          }
        } else if (document.activeElement === last) {
          e.preventDefault();
          first.focus();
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
      skipped: false,
      dontShowAgain: allowDontShowAgain ? dontShowAgain : false,
      consentGiven: context === 'before_upload' ? consentChecked : undefined,
    });
  };

  const handleSkip = () => {
    if (context === 'before_upload') {
      // Skipping before_upload lets the applicant fill out the form manually without resume upload
      onComplete({
        skipped: true,
        dontShowAgain: allowDontShowAgain ? dontShowAgain : false,
        consentGiven: consentChecked,
      });
      return;
    }
    onComplete({
      skipped: true,
      dontShowAgain: allowDontShowAgain ? dontShowAgain : false,
    });
  };

  const defaultPrimaryText =
    context === 'before_submit'
      ? 'Confirm & submit'
      : context === 'before_assessment'
      ? 'Start assessment'
      : context === 'before_upload'
      ? consentChecked
        ? 'Continue'
        : 'Continue manually'
      : 'Continue';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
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
        className="relative w-full max-w-lg rounded-xl bg-white shadow-lg border border-slate-200 overflow-hidden outline-none"
      >
        {/* Plain Header */}
        <div className="flex items-start justify-between gap-4 px-5 pt-5 pb-3.5 border-b border-slate-200">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 border border-slate-200">
              {currentPage.icon}
            </div>
            <div>
              <p className="text-xs font-medium text-slate-500">
                Page {pageIndex + 1} of {pages.length}
              </p>
              <h2 id="reminder-modal-title" className="text-base font-semibold text-slate-900 mt-0.5">
                {currentPage.title}
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close reminder"
            className="rounded-lg p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors focus:outline-none focus:ring-2 focus:ring-slate-400"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="px-5 py-4 space-y-3.5">
          {guestNotice && (
            <div className="rounded-lg border border-rose-200 bg-rose-50/70 px-3 py-2 text-xs font-medium text-slate-900">
              {guestNotice}
            </div>
          )}
          <p id="reminder-modal-desc" className="text-sm text-slate-600">
            {currentPage.subtitle}
          </p>

          <ul className="space-y-2 list-disc pl-5 text-sm text-slate-700 leading-relaxed">
            {currentPage.points.map((pt, idx) => (
              <li key={idx}>{pt}</li>
            ))}
          </ul>

          {currentPage.showTemplateDownload && (
            <div className="pt-1">
              <a
                href={getAtsTemplateDownloadUrl()}
                download="ATS_Friendly_Resume_Guide_Template.docx"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 hover:text-slate-900 underline underline-offset-2"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download sample resume template (.docx)</span>
              </a>
            </div>
          )}

          {currentPage.requiresConsent && (
            <label className="mt-2 flex items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-50 p-3 cursor-pointer">
              <input
                type="checkbox"
                checked={consentChecked}
                onChange={(e) => setConsentChecked(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-500"
              />
              <span className="text-xs sm:text-sm text-slate-700 leading-snug">
                I consent to automated processing of my uploaded resume to pre-fill this application
                form (optional — leave unchecked if you prefer to type your details manually).
              </span>
            </label>
          )}

          {allowDontShowAgain && isLast && (
            <label className="flex items-center gap-2 pt-1 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={dontShowAgain}
                onChange={(e) => setDontShowAgain(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-500"
              />
              <span className="text-xs text-slate-500">
                Don&apos;t show automatically next time (reopen anytime from the tips icon)
              </span>
            </label>
          )}
        </div>

        {/* Footer: Dots + Skip on left, Back + Next on right */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 bg-slate-50 border-t border-slate-200">
          <div className="flex items-center gap-3">
            {pages.length > 1 && (
              <div className="flex items-center gap-1.5" role="tablist" aria-label="Reminder pages">
                {pages.map((p, idx) => (
                  <button
                    key={p.title}
                    type="button"
                    role="tab"
                    aria-selected={idx === pageIndex}
                    aria-label={`Page ${idx + 1}: ${p.title}`}
                    onClick={() => setPageIndex(idx)}
                    className={`h-2 rounded-full transition-all focus:outline-none focus:ring-2 focus:ring-slate-500 ${
                      idx === pageIndex ? 'w-5 bg-slate-800' : 'w-2 bg-slate-300 hover:bg-slate-400'
                    }`}
                  />
                ))}
              </div>
            )}

            <button
              type="button"
              onClick={handleSkip}
              className="text-xs font-medium text-slate-600 hover:text-slate-900 underline-offset-2 hover:underline px-1.5 py-1 rounded focus:outline-none focus:ring-2 focus:ring-slate-400"
            >
              Skip
            </button>
          </div>

          <div className="flex items-center gap-2 ml-auto">
            {!isFirst && (
              <button
                type="button"
                onClick={() => setPageIndex((p) => Math.max(0, p - 1))}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-slate-400"
              >
                <ChevronLeft className="w-4 h-4" />
                Back
              </button>
            )}
            <button
              type="button"
              onClick={handlePrimary}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3.5 py-1.5 text-sm font-medium text-white hover:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-500 transition-colors"
            >
              <span>{isLast ? primaryLabel || defaultPrimaryText : 'Next'}</span>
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
}> = ({ onClick, label = 'Tips' }) => (
  <button
    type="button"
    onClick={onClick}
    title={label}
    aria-label={label}
    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors focus:outline-none focus:ring-2 focus:ring-slate-400"
  >
    <HelpCircle className="w-3.5 h-3.5 text-slate-500" />
    <span>{label}</span>
  </button>
);

export default ReminderModal;
