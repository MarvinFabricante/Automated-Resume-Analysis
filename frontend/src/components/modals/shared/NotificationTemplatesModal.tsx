import React, { useRef } from 'react';
import { createPortal } from 'react-dom';
import { MessageSquare, X } from 'lucide-react';
import { useDrawerScrollLock, useDrawerTransition } from '../../../hooks/useDrawerScrollLock';
import NotificationTemplatesEditor from '../../notifications/NotificationTemplatesEditor';

interface NotificationTemplatesModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const NotificationTemplatesModal: React.FC<NotificationTemplatesModalProps> = ({ isOpen, onClose }) => {
  const backdropRef = useRef<HTMLDivElement>(null);
  const { shouldRender, isVisible } = useDrawerTransition(isOpen, 300);

  useDrawerScrollLock({
    isOpen,
    isRendered: shouldRender,
    backdropRef,
    onEscape: onClose,
  });

  if (!shouldRender || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className={`fixed inset-0 z-[70] flex justify-end overflow-hidden ${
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
        aria-label="Email and SMS Message Templates"
        className={`relative z-10 w-full max-w-[1040px] h-full bg-white shadow-[-16px_0_48px_rgba(15,23,42,0.16)] border-l border-slate-200/90 flex flex-col overflow-hidden overscroll-contain transform transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform ${
          isVisible ? 'translate-x-0' : 'translate-x-full'
        }`}
      >
        {/* Executive Sticky Drawer Header */}
        <header className="px-5 sm:px-6 py-4.5 border-b border-slate-200/80 flex items-start justify-between gap-4 bg-white shrink-0">
          <div className="flex items-start gap-3.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-rose-50 text-[#D10043] border border-rose-100/90 flex items-center justify-center shrink-0 mt-0.5">
              <MessageSquare size={18} />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-semibold text-slate-950 tracking-tight leading-snug">
                Email &amp; SMS Message Templates
              </h2>
              <p className="text-[13px] text-slate-500 mt-0.5 leading-relaxed">
                Customize default candidate notifications and preview how dynamic interview and application details appear before sending.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close message templates drawer"
            title="Close (Esc)"
            className="h-9 w-9 inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
          >
            <X size={18} />
          </button>
        </header>

        {/* Full-Height Master-Detail Template Workspace */}
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
          <NotificationTemplatesEditor layout="drawer" onClose={onClose} />
        </div>
      </div>
    </div>,
    document.body
  );
};

export default NotificationTemplatesModal;
