import React, { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Clock,
  Calendar,
  Copy,
  Check,
  Briefcase,
  ShieldCheck,
  AlertCircle,
  CheckCircle2,
  MessageSquare,
  UserPlus,
  FileText,
  Zap,
  Edit3,
  Radio,
  TrendingUp,
  User,
  Users,
  Tag,
  Hash,
  ArrowUpRight,
  ExternalLink,
  Bell,
} from 'lucide-react';
import { NotificationItem } from '../../../types';
import {
  getNotificationDetailMeta,
  isMessageNotification,
} from '../../../utils/notificationUtils';
import { useDrawerScrollLock, useDrawerTransition } from '../../../hooks/useDrawerScrollLock';
import { useLocation, useNavigate } from '@/utils/navigation';

export interface NotificationDetailModalProps {
  isOpen: boolean;
  onClose: () => void;
  notification: NotificationItem | null;
  userRole?: string;
  notifications?: NotificationItem[];
  onSelectNotification?: (notification: NotificationItem) => void;
  onReturnToList?: () => void;
  onMarkOneRead?: (notification: NotificationItem) => void;
  onOpenMessages?: (notification: NotificationItem) => void;
  onNavigate?: (path: string, notification: NotificationItem) => void;
}

const NotificationDetailModal: React.FC<NotificationDetailModalProps> = ({
  isOpen,
  onClose,
  notification,
  userRole,
  notifications = [],
  onSelectNotification,
  onReturnToList,
  onMarkOneRead,
  onOpenMessages,
  onNavigate,
}) => {
  const navigate = useNavigate();
  const location = useLocation();
  const [copied, setCopied] = useState(false);
  const backdropRef = useRef<HTMLDivElement>(null);
  const lastNotifRef = useRef<NotificationItem | null>(notification);

  if (notification) {
    lastNotifRef.current = notification;
  }

  const activeNotif = notification || lastNotifRef.current;
  const isActuallyOpen = Boolean(isOpen && notification);
  const { shouldRender, isVisible } = useDrawerTransition(isActuallyOpen, 300);

  useDrawerScrollLock({
    isOpen: isActuallyOpen,
    isRendered: shouldRender,
    backdropRef,
    onEscape: onClose,
  });

  // Reset copy state whenever the active notification changes
  useEffect(() => {
    setCopied(false);
  }, [activeNotif?.id]);

  // Index & stepping calculations when a notification list is supplied
  const currentIndex = useMemo(() => {
    if (!activeNotif || !notifications.length) return -1;
    return notifications.findIndex((item) => String(item.id) === String(activeNotif.id));
  }, [activeNotif, notifications]);

  const canGoPrev = Boolean(onSelectNotification && currentIndex > 0);
  const canGoNext = Boolean(
    onSelectNotification && currentIndex >= 0 && currentIndex < notifications.length - 1
  );

  const nextUnreadNotif = useMemo(() => {
    if (!notifications.length || !activeNotif) return null;
    const otherUnread = notifications.filter(
      (item) => !item.read && String(item.id) !== String(activeNotif.id)
    );
    return otherUnread.length > 0 ? otherUnread[0] : null;
  }, [notifications, activeNotif]);

  const remainingUnreadCount = useMemo(() => {
    if (!notifications.length || !activeNotif) return 0;
    return notifications.filter(
      (item) => !item.read && String(item.id) !== String(activeNotif.id)
    ).length;
  }, [notifications, activeNotif]);

  // Keyboard navigation (Left / Right arrows step between notifications)
  useEffect(() => {
    if (!isActuallyOpen || !onSelectNotification || notifications.length <= 1) return;
    const handleArrowNav = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === 'ArrowLeft' && currentIndex > 0) {
        e.preventDefault();
        onSelectNotification(notifications[currentIndex - 1]);
      } else if (e.key === 'ArrowRight' && currentIndex >= 0 && currentIndex < notifications.length - 1) {
        e.preventDefault();
        onSelectNotification(notifications[currentIndex + 1]);
      }
    };
    window.addEventListener('keydown', handleArrowNav);
    return () => window.removeEventListener('keydown', handleArrowNav);
  }, [isActuallyOpen, onSelectNotification, notifications, currentIndex]);

  if (!shouldRender || !activeNotif || typeof document === 'undefined') return null;

  const meta = getNotificationDetailMeta(activeNotif, userRole, location.pathname);
  const fullText = meta.cleanBody || 'No additional details were included with this notification.';
  const isMsg = isMessageNotification(activeNotif);

  const handleCopyMessage = async () => {
    const textToCopy = `${activeNotif.title || 'Notification'}\n\n${fullText}`;
    try {
      await navigator.clipboard.writeText(textToCopy);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error('Failed to copy notification text:', err);
    }
  };

  const handlePrimaryAction = () => {
    if (!activeNotif.read && onMarkOneRead) {
      onMarkOneRead(activeNotif);
    }
    if (isMsg && onOpenMessages) {
      onOpenMessages(activeNotif);
      return;
    }
    if (meta.actionPath) {
      if (onNavigate) {
        onNavigate(meta.actionPath, activeNotif);
      } else {
        onClose();
        navigate(meta.actionPath);
      }
    }
  };

  const renderIcon = (iconName?: string) => {
    const props = { size: 20 };
    switch (iconName) {
      case 'UserPlus':
        return <UserPlus {...props} />;
      case 'Briefcase':
        return <Briefcase {...props} />;
      case 'FileText':
        return <FileText {...props} />;
      case 'ShieldCheck':
        return <ShieldCheck {...props} />;
      case 'Zap':
        return <Zap {...props} />;
      case 'Edit3':
        return <Edit3 {...props} />;
      case 'Radio':
        return <Radio {...props} />;
      case 'MessageSquare':
        return <MessageSquare {...props} />;
      case 'TrendingUp':
        return <TrendingUp {...props} />;
      case 'Calendar':
        return <Calendar {...props} />;
      case 'CheckCircle2':
        return <CheckCircle2 {...props} />;
      case 'Clock':
        return <Clock {...props} />;
      default:
        return <AlertCircle {...props} />;
    }
  };

  const drawerContent = (
    <div
      data-notification-drawer="true"
      className="fixed inset-0 z-[85] flex justify-end overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-labelledby="notification-drawer-title"
    >
      {/* Smooth Dimmed Backdrop */}
      <div
        ref={backdropRef}
        onClick={onClose}
        aria-hidden="true"
        className={`fixed inset-0 bg-slate-950/45 backdrop-blur-[2px] transition-opacity duration-300 ease-out ${
          isVisible ? 'opacity-100' : 'opacity-0'
        }`}
      />

      {/* Right-Side Slide-Over Drawer */}
      <aside
        onClick={(e) => e.stopPropagation()}
        className={`relative z-10 w-full max-w-[600px] h-full bg-white shadow-2xl border-l border-slate-200/80 flex flex-col transform transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          isVisible ? 'translate-x-0' : 'translate-x-full'
        }`}
      >
        {/* Top Navigation Bar: Return to Notifications + Prev/Next Stepper + Close */}
        <div className="px-5 sm:px-6 py-3.5 bg-slate-50/90 border-b border-slate-200/80 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            {onReturnToList ? (
              <button
                type="button"
                onClick={onReturnToList}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-100 hover:text-slate-950 hover:border-slate-300 transition-colors cursor-pointer shadow-2xs"
              >
                <ArrowLeft size={14} />
                <span>Return to Notifications</span>
              </button>
            ) : (
              <div className="inline-flex items-center gap-2 text-xs font-semibold text-slate-600">
                <Bell size={14} className="text-[#D60041]" />
                <span>Notification Details</span>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {onSelectNotification && notifications.length > 1 && currentIndex >= 0 && (
              <div className="inline-flex items-center bg-white border border-slate-200 rounded-lg p-0.5 shadow-2xs">
                <button
                  type="button"
                  disabled={!canGoPrev}
                  onClick={() => canGoPrev && onSelectNotification(notifications[currentIndex - 1])}
                  title="Previous notification"
                  aria-label="Previous notification"
                  className={`p-1.5 rounded-md transition-colors ${
                    canGoPrev
                      ? 'text-slate-700 hover:bg-slate-100 cursor-pointer'
                      : 'text-slate-300 cursor-not-allowed'
                  }`}
                >
                  <ChevronLeft size={14} />
                </button>
                <span className="px-2 text-[11px] font-semibold text-slate-600 tabular-nums select-none">
                  {currentIndex + 1} of {notifications.length}
                </span>
                <button
                  type="button"
                  disabled={!canGoNext}
                  onClick={() => canGoNext && onSelectNotification(notifications[currentIndex + 1])}
                  title="Next notification"
                  aria-label="Next notification"
                  className={`p-1.5 rounded-md transition-colors ${
                    canGoNext
                      ? 'text-slate-700 hover:bg-slate-100 cursor-pointer'
                      : 'text-slate-300 cursor-not-allowed'
                  }`}
                >
                  <ChevronRight size={14} />
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="Close notification details"
              title="Close (Esc)"
              className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 rounded-lg transition-colors cursor-pointer"
            >
              <X size={17} />
            </button>
          </div>
        </div>

        {/* Executive Notification Title Header */}
        <div className="px-5 sm:px-6 py-5 bg-white border-b border-slate-200/80 shrink-0">
          <div className="flex items-start gap-4">
            <div
              className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 border border-black/5 shadow-2xs ${
                activeNotif.bgColor || 'bg-slate-100'
              } ${activeNotif.textColor || 'text-slate-700'}`}
            >
              {renderIcon(activeNotif.icon)}
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2 mb-1.5">
                <span className="text-xs font-medium text-slate-500">
                  {meta.portalLabel}
                </span>

                {activeNotif.tag && (
                  <span
                    className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full ${
                      activeNotif.tagColor || 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    {activeNotif.tag}
                  </span>
                )}

                {activeNotif.read ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 bg-slate-100 px-2.5 py-0.5 rounded-full">
                    <Check size={11} className="text-emerald-600" />
                    <span>Read</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#D60041] bg-rose-50 border border-rose-200/80 px-2.5 py-0.5 rounded-full">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#D60041]" />
                    <span>Unread</span>
                  </span>
                )}
              </div>

              <h2
                id="notification-drawer-title"
                className="text-lg sm:text-[19px] font-semibold text-slate-950 tracking-tight leading-snug break-words"
              >
                {activeNotif.title || 'Notification Details'}
              </h2>

              <p className="text-xs text-slate-500 mt-1.5 leading-relaxed">
                {meta.summaryHint}
              </p>
            </div>
          </div>
        </div>

        {/* Scrollable Detailed Body */}
        <div className="flex-1 overflow-y-auto bg-[#F8FAFC] px-5 sm:px-6 py-5 space-y-4 custom-scrollbar">
          {/* Structured Metadata Card */}
          <section className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-5 shadow-2xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <h3 className="text-xs font-semibold text-slate-900">
                  Notification Summary
                </h3>
                {activeNotif.id !== undefined && activeNotif.id !== null && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 bg-slate-100 px-2 py-0.5 rounded-md tabular-nums">
                    <Hash size={11} />
                    <span>ID {activeNotif.id}</span>
                  </span>
                )}
              </div>

              {!activeNotif.read && onMarkOneRead && (
                <button
                  type="button"
                  onClick={() => onMarkOneRead(activeNotif)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200/80 px-2.5 py-1 rounded-lg transition-colors cursor-pointer"
                >
                  <Check size={12} />
                  <span>Mark as Read</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Date & Time */}
              <div className="p-3 rounded-xl bg-slate-50/80 border border-slate-200/70">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500 mb-1">
                  <Calendar size={12} className="text-[#D60041] shrink-0" />
                  <span>Date and Time</span>
                </div>
                <p className="text-xs font-semibold text-slate-900 leading-snug break-words">
                  {activeNotif.fullDateTime || activeNotif.displayDateTime || activeNotif.time || 'Just now'}
                </p>
                {activeNotif.relativeTime && (
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {activeNotif.relativeTime}
                  </p>
                )}
              </div>

              {/* Category */}
              <div className="p-3 rounded-xl bg-slate-50/80 border border-slate-200/70">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500 mb-1">
                  <Tag size={12} className="text-slate-500 shrink-0" />
                  <span>Category</span>
                </div>
                <p className="text-xs font-semibold text-slate-900 leading-snug break-words">
                  {meta.categoryLabel}
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {activeNotif.tag || 'General'}
                </p>
              </div>

              {/* Sent By */}
              <div className="p-3 rounded-xl bg-slate-50/80 border border-slate-200/70">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500 mb-1">
                  <User size={12} className="text-slate-500 shrink-0" />
                  <span>Sent By</span>
                </div>
                <p className="text-xs font-semibold text-slate-900 leading-snug break-words">
                  {meta.senderLabel}
                </p>
              </div>

              {/* Sent To */}
              <div className="p-3 rounded-xl bg-slate-50/80 border border-slate-200/70">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500 mb-1">
                  <Users size={12} className="text-slate-500 shrink-0" />
                  <span>Sent To</span>
                </div>
                <p className="text-xs font-semibold text-slate-900 leading-snug break-words">
                  {meta.recipientLabel}
                </p>
              </div>
            </div>
          </section>

          {/* Full Message Content Card */}
          <section className="bg-white rounded-2xl border border-slate-200/90 overflow-hidden shadow-2xs">
            <div className="px-4 sm:px-5 py-3 bg-slate-50/70 border-b border-slate-200/80 flex items-center justify-between gap-3">
              <h3 className="text-xs font-semibold text-slate-900">
                Full Message
              </h3>

              <button
                type="button"
                onClick={handleCopyMessage}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-950 bg-white hover:bg-slate-100 border border-slate-200 px-2.5 py-1 rounded-lg transition-colors cursor-pointer"
              >
                {copied ? (
                  <>
                    <Check size={13} className="text-emerald-600" />
                    <span className="text-emerald-700">Copied</span>
                  </>
                ) : (
                  <>
                    <Copy size={13} className="text-slate-500" />
                    <span>Copy Message</span>
                  </>
                )}
              </button>
            </div>

            <div className="p-4 sm:p-5 space-y-4">
              <p className="text-sm text-slate-800 leading-relaxed whitespace-pre-wrap break-words select-text">
                {fullText}
              </p>

              {/* Clickable Extracted Links (e.g., meeting links or assessment forms) */}
              {meta.extractedLinks.length > 0 && (
                <div className="pt-3 border-t border-slate-100 space-y-2">
                  <p className="text-[11px] font-semibold text-slate-500">
                    Links Found in This Message
                  </p>
                  <div className="space-y-1.5">
                    {meta.extractedLinks.map((url) => (
                      <a
                        key={url}
                        href={url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 hover:bg-rose-50/60 border border-slate-200 hover:border-rose-200 text-xs font-medium text-slate-700 hover:text-[#D60041] transition-colors break-all"
                      >
                        <span>{url}</span>
                        <ExternalLink size={13} className="shrink-0" />
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* Role-Aware Next Step / Related Page Card */}
          {meta.actionLabel && meta.actionPath && (
            <section className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-5 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-slate-500">
                  Related Section
                </p>
                <h3 className="text-sm font-semibold text-slate-950 mt-0.5">
                  {meta.actionLabel}
                </h3>
                {meta.actionDescription && (
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                    {meta.actionDescription}
                  </p>
                )}
              </div>

              <button
                type="button"
                onClick={handlePrimaryAction}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors cursor-pointer shrink-0 shadow-xs"
              >
                <span>{meta.actionLabel}</span>
                <ArrowUpRight size={14} />
              </button>
            </section>
          )}

          {/* Quick Jump to Next Unread Notification */}
          {onSelectNotification && nextUnreadNotif && remainingUnreadCount > 0 && (
            <div className="rounded-2xl bg-rose-50/70 border border-rose-200/80 px-4 py-3 flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-2 text-xs text-slate-700">
                <span className="w-2 h-2 rounded-full bg-[#D60041] shrink-0" />
                <span>
                  You have{' '}
                  <strong className="font-semibold text-slate-950">
                    {remainingUnreadCount} more unread{' '}
                    {remainingUnreadCount === 1 ? 'notification' : 'notifications'}
                  </strong>
                  .
                </span>
              </div>
              <button
                type="button"
                onClick={() => onSelectNotification(nextUnreadNotif)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#D60041] hover:text-[#B50037] bg-white hover:bg-rose-50 border border-rose-200 px-3 py-1.5 rounded-lg transition-colors cursor-pointer"
              >
                <span>Open Next Unread</span>
                <ChevronRight size={13} />
              </button>
            </div>
          )}
        </div>

        {/* Sticky Bottom Footer */}
        <div className="px-5 sm:px-6 py-4 bg-white border-t border-slate-200/80 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2">
            {onReturnToList && (
              <button
                type="button"
                onClick={onReturnToList}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200/80 text-slate-800 text-xs font-semibold transition-colors cursor-pointer"
              >
                <ArrowLeft size={14} />
                <span>Return</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors cursor-pointer"
            >
              Close
            </button>
          </div>

          <div className="flex items-center gap-2">
            {meta.actionLabel && meta.actionPath ? (
              <button
                type="button"
                onClick={handlePrimaryAction}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#D60041] hover:bg-[#B50037] text-white text-xs font-semibold transition-colors shadow-sm cursor-pointer"
              >
                {isMsg && <MessageSquare size={14} />}
                <span>{meta.actionLabel}</span>
                {!isMsg && <ArrowUpRight size={14} />}
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl bg-[#D60041] hover:bg-[#B50037] text-white text-xs font-semibold transition-colors shadow-sm cursor-pointer"
              >
                Done
              </button>
            )}
          </div>
        </div>
      </aside>
    </div>
  );

  return createPortal(drawerContent, document.body);
};

export default NotificationDetailModal;
