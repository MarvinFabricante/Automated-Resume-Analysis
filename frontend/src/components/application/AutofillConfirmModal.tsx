'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FileCheck2, ListChecks, X } from 'lucide-react';
import {
  ApplicantProfileData,
  ExtractedResumeData,
} from '../../services/recruitmentFlowService';
import {
  AutofillSectionKey,
  analyzeExtractedResume,
} from '../../utils/autofillHelpers';

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export interface AutofillConfirmModalProps {
  open: boolean;
  profile: ApplicantProfileData | Partial<ApplicantProfileData>;
  extractedData: ExtractedResumeData | null;
  allowContactEmail?: boolean;
  onConfirmFill: (selectedSections: AutofillSectionKey[]) => void;
  onDecline: () => void;
}

export const AutofillConfirmModal: React.FC<AutofillConfirmModalProps> = ({
  open,
  profile,
  extractedData,
  allowContactEmail = false,
  onConfirmFill,
  onDecline,
}) => {
  const analysis = useMemo(
    () => analyzeExtractedResume(profile, extractedData, { allowContactEmail }),
    [profile, extractedData, allowContactEmail]
  );

  const [showPicker, setShowPicker] = useState(false);
  const [selectedKeys, setSelectedKeys] = useState<AutofillSectionKey[]>([]);
  const dialogRef = useRef<HTMLDivElement>(null);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);
  const lastExtractedRef = useRef<ExtractedResumeData | null>(null);

  useEffect(() => {
    if (open && (!wasOpenRef.current || lastExtractedRef.current !== extractedData)) {
      const openingFresh = !wasOpenRef.current;
      wasOpenRef.current = true;
      lastExtractedRef.current = extractedData;
      setShowPicker(false);
      setSelectedKeys(analysis.sections.map((s) => s.key));
      if (openingFresh) {
        previouslyFocusedRef.current = document.activeElement as HTMLElement | null;
        requestAnimationFrame(() => {
          const firstFocusable = dialogRef.current?.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
          (firstFocusable || dialogRef.current)?.focus();
        });
      }
    } else if (!open && wasOpenRef.current) {
      wasOpenRef.current = false;
      lastExtractedRef.current = null;
      if (previouslyFocusedRef.current) {
        previouslyFocusedRef.current.focus?.();
        previouslyFocusedRef.current = null;
      }
    }
  }, [open, extractedData, analysis.sections]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onDecline();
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
  }, [open, onDecline]);

  if (!open || !extractedData || analysis.totalFound === 0) return null;

  const toggleSection = (key: AutofillSectionKey) => {
    setSelectedKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const selectedFillCount = selectedKeys.length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[1px] p-4"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onDecline();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="autofill-modal-title"
        tabIndex={-1}
        className="w-full max-w-lg rounded-xl bg-white shadow-xl border border-slate-200 overflow-hidden focus:outline-none"
      >
        {/* Header (matches ReminderModal style) */}
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-200 bg-slate-50">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg bg-white border border-slate-200 flex items-center justify-center shrink-0">
              <FileCheck2 className="w-5 h-5 text-slate-700" />
            </div>
            <div>
              <h2
                id="autofill-modal-title"
                className="text-base font-semibold text-slate-900 leading-snug"
              >
                We found information in your resume that we can use to fill in parts of this form.
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 mt-1">
                Only empty fields and sections will be filled. Anything you fill stays completely editable.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onDecline}
            aria-label="Don't fill in and close"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200/70 hover:text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-500 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="px-5 py-4 space-y-4">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 space-y-1.5">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Found in your resume
            </p>
            <p className="text-sm text-slate-800 font-medium">
              {analysis.summaryText}
            </p>
          </div>

          {analysis.preservedNoticeText && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs sm:text-sm text-amber-900">
              {analysis.preservedNoticeText}
            </div>
          )}

          {showPicker && (
            <div className="space-y-2 border-t border-slate-200 pt-3">
              <p className="text-xs font-semibold text-slate-700">
                Select which sections to fill into empty fields:
              </p>
              <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                {analysis.sections.map((sec) => {
                  const checked = selectedKeys.includes(sec.key);
                  return (
                    <label
                      key={sec.key}
                      className="flex items-start justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2 hover:bg-slate-50 cursor-pointer"
                    >
                      <span className="flex items-start gap-2.5">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSection(sec.key)}
                          className="mt-0.5 h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-500"
                        />
                        <span className="text-xs sm:text-sm font-medium text-slate-800">
                          {sec.label}
                          <span className="block text-xs font-normal text-slate-500">
                            {sec.detailText}
                            {sec.alreadyFilledCount > 0 && sec.willFillCount === 0
                              ? ' · already filled, will stay as is'
                              : sec.alreadyFilledCount > 0
                                ? ` · ${sec.alreadyFilledCount} already filled will stay as is`
                                : ''}
                          </span>
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 bg-slate-50 border-t border-slate-200">
          <button
            type="button"
            onClick={onDecline}
            className="text-xs sm:text-sm font-medium text-slate-600 hover:text-slate-900 px-3 py-1.5 rounded-lg hover:bg-slate-200/60 cursor-pointer"
          >
            Don&apos;t fill in
          </button>

          <div className="flex flex-wrap items-center gap-2">
            {!showPicker && (
              <button
                type="button"
                onClick={() => setShowPicker(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs sm:text-sm font-medium rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <ListChecks className="w-4 h-4" />
                Choose what to fill
              </button>
            )}

            <button
              type="button"
              disabled={showPicker && selectedFillCount === 0}
              onClick={() =>
                onConfirmFill(
                  showPicker ? selectedKeys : analysis.sections.map((s) => s.key)
                )
              }
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-medium rounded-lg bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
            >
              Fill in my form
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default AutofillConfirmModal;
