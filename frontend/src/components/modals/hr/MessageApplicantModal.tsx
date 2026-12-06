import React, { useRef } from 'react';
import { createPortal } from 'react-dom';
import { MessageSquare, X } from 'lucide-react';
import { useNavigate } from '@/utils/navigation';
import ApplicationThreadPanel from '../../chat/ApplicationThreadPanel';
import { useDrawerScrollLock, useDrawerTransition } from '../../../hooks/useDrawerScrollLock';

interface MessageApplicantModalProps {
  isOpen: boolean;
  onClose: () => void;
  applicationId: number | string | null;
  candidateName?: string;
  jobTitle?: string;
}

const MessageApplicantModal: React.FC<MessageApplicantModalProps> = ({
  isOpen,
  onClose,
  applicationId,
  candidateName,
  jobTitle,
}) => {
  const navigate = useNavigate();
  const backdropRef = useRef<HTMLDivElement>(null);
  const lastPropsRef = useRef<{
    applicationId: number | string | null;
    candidateName?: string;
    jobTitle?: string;
  }>({ applicationId, candidateName, jobTitle });

  if (applicationId) {
    lastPropsRef.current = { applicationId, candidateName, jobTitle };
  }

  const effectiveAppId = applicationId || lastPropsRef.current.applicationId;
  const effectiveName = candidateName || lastPropsRef.current.candidateName;
  const effectiveJob = jobTitle || lastPropsRef.current.jobTitle;

  const isDrawerOpen = Boolean(isOpen && applicationId);
  const { shouldRender, isVisible } = useDrawerTransition(isDrawerOpen, 300);

  useDrawerScrollLock({
    isOpen: isDrawerOpen,
    isRendered: shouldRender,
    backdropRef,
    onEscape: onClose,
  });

  if (!shouldRender || !effectiveAppId) return null;

  const drawerMarkup = (
    <div
      className={`fixed inset-0 z-[70] flex justify-end overflow-hidden overscroll-none ${
        isVisible ? 'pointer-events-auto' : 'pointer-events-none'
      }`}
    >
      {/* Dimmed Backdrop */}
      <div
        ref={backdropRef}
        aria-hidden="true"
        onClick={onClose}
        className={`fixed inset-0 bg-slate-950/35 backdrop-blur-[2px] transition-opacity duration-300 ease-out touch-none overscroll-none ${
          isVisible ? 'opacity-100' : 'opacity-0'
        }`}
      />

      {/* Right-Side Slide-Over Drawer */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Message ${effectiveName || 'applicant'}`}
        className={`relative z-10 w-full max-w-[640px] h-full bg-white shadow-[-16px_0_48px_rgba(15,23,42,0.18)] border-l border-slate-200/90 flex flex-col overflow-hidden overscroll-contain transform transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform ${
          isVisible ? 'translate-x-0' : 'translate-x-full'
        }`}
      >
        <header className="px-5 sm:px-6 py-4 border-b border-slate-200/80 flex items-start justify-between gap-4 bg-white shrink-0">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-rose-50 text-[#D10043] border border-rose-100 flex items-center justify-center shrink-0 mt-0.5">
              <MessageSquare size={17} />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-semibold text-slate-950 tracking-tight leading-snug">
                Message Applicant
              </h3>
              <p className="text-xs text-slate-500 mt-0.5 truncate">
                {effectiveName || 'Applicant'} • {effectiveJob || 'Application'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close message drawer"
            title="Close (Esc)"
            className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
          >
            <X size={18} />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-5 bg-[#F8FAFC]/50">
          <ApplicationThreadPanel
            applicationId={effectiveAppId}
            candidateName={effectiveName}
            jobTitle={effectiveJob}
            viewerRole="HR"
            compact
            onOpenFullInbox={(threadId, appId) => {
              onClose();
              const role = (typeof localStorage !== 'undefined' ? localStorage.getItem('role') : 'HR') || 'HR';
              const base = role.toUpperCase() === 'ADMIN' ? '/admin/messages' : '/hr/messages';
              const query = threadId
                ? `?thread=${threadId}`
                : appId
                ? `?application=${appId}`
                : '';
              navigate(`${base}${query}`);
            }}
          />
        </div>
      </div>
    </div>
  );

  if (typeof document !== 'undefined') {
    return createPortal(drawerMarkup, document.body);
  }
  return drawerMarkup;
};

export default MessageApplicantModal;
