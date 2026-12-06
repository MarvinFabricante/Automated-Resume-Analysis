'use client';

import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Loader2, LogOut, X } from 'lucide-react';

interface SignOutConfirmModalProps {
  open: boolean;
  onCancel: () => void;
  onConfirm: () => Promise<void> | void;
  signingOut?: boolean;
  userEmail?: string | null;
  userRole?: string | null;
}

const formatRoleLabel = (role?: string | null): string => {
  const norm = (role || '').trim().toUpperCase();
  if (norm === 'HR') return 'HR Account';
  if (norm === 'ADMIN') return 'Admin Account';
  if (norm === 'CANDIDATE') return 'Candidate Account';
  return '';
};

const SignOutConfirmModal: React.FC<SignOutConfirmModalProps> = ({
  open,
  onCancel,
  onConfirm,
  signingOut = false,
  userEmail,
  userRole,
}) => {
  const dialogRef = useRef<HTMLDivElement>(null);
  const cancelBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open || typeof window === 'undefined') return;
    const prevFocused = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const focusTimer = window.setTimeout(() => {
      cancelBtnRef.current?.focus();
    }, 0);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !signingOut) {
        e.preventDefault();
        onCancel();
        return;
      }
      if (e.key === 'Tab' && dialogRef.current) {
        const focusables = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        ).filter((el) => el.offsetParent !== null);
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = prevOverflow;
      prevFocused?.focus?.();
    };
  }, [open, signingOut, onCancel]);

  if (!open || typeof document === 'undefined') return null;

  const roleLabel = formatRoleLabel(userRole);
  const displayEmail = (userEmail || '').trim();

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/55 backdrop-blur-[2px] p-4 animate-in fade-in duration-150"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !signingOut) {
          onCancel();
        }
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="signout-confirm-title"
        aria-describedby="signout-confirm-desc"
        className="w-full max-w-md rounded-2xl bg-white border border-slate-200/90 shadow-2xl overflow-hidden animate-in zoom-in-95 duration-150"
      >
        <div className="p-5 sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3.5 min-w-0">
              <div className="w-11 h-11 rounded-xl bg-rose-50 border border-rose-200/80 text-[#D60041] flex items-center justify-center shrink-0">
                <LogOut className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h2
                  id="signout-confirm-title"
                  className="text-base sm:text-lg font-semibold text-slate-950 leading-snug"
                >
                  Sign out of your account?
                </h2>
                <p
                  id="signout-confirm-desc"
                  className="text-xs sm:text-sm text-slate-600 mt-1 leading-relaxed"
                >
                  Your current session will end immediately and you will be returned to the main page.
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={signingOut}
              onClick={onCancel}
              aria-label="Close confirmation"
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors disabled:opacity-40 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {(displayEmail || roleLabel) && (
            <div className="mt-4 rounded-xl border border-slate-200/80 bg-slate-50/90 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
              <span className="text-slate-700 font-medium truncate">
                {displayEmail || 'Signed-in session'}
              </span>
              {roleLabel && (
                <span className="px-2 py-0.5 rounded-full bg-white border border-slate-200 text-[11px] font-semibold text-slate-600 shrink-0">
                  {roleLabel}
                </span>
              )}
            </div>
          )}

          <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:flex sm:justify-end">
            <button
              ref={cancelBtnRef}
              type="button"
              disabled={signingOut}
              onClick={onCancel}
              className="w-full sm:w-auto min-h-[42px] px-4 py-2 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors disabled:opacity-50 cursor-pointer touch-manipulation"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={signingOut}
              onClick={() => void onConfirm()}
              className="w-full sm:w-auto min-h-[42px] px-5 py-2 rounded-xl bg-[#D60041] hover:bg-[#b50037] text-white text-sm font-semibold shadow-xs transition-colors inline-flex items-center justify-center gap-2 disabled:opacity-70 cursor-pointer touch-manipulation"
            >
              {signingOut ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  <span>Signing out...</span>
                </>
              ) : (
                <>
                  <LogOut className="w-4 h-4 shrink-0" />
                  <span>Yes, Sign Out</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};

export default SignOutConfirmModal;
