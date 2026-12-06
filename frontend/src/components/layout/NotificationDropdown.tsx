import React, { useMemo, useState } from 'react';
import {
  Clock,
  Calendar,
  ShieldCheck,
  Briefcase,
  AlertCircle,
  CheckCircle2,
  MessageSquare,
  ChevronRight,
  UserPlus,
  FileText,
  Zap,
  Edit3,
  Radio,
  TrendingUp,
  X,
  Maximize2,
  ChevronDown,
  ChevronUp,
  Check,
  Bell,
} from 'lucide-react';
import { NotificationItem } from '../../types';
import NotificationDetailModal from '../modals/shared/NotificationDetailModal';
import {
  getNotificationDetailMeta,
  isMessageNotification,
} from '../../utils/notificationUtils';
import { buildCleanTextPreview } from '../../utils/textPreview';

export interface NotificationDropdownProps {
  userRole?: string;
  notifications?: NotificationItem[];
  onMarkAllRead?: () => void;
  onMarkOneRead?: (notif: NotificationItem) => void;
  onNotificationClick?: (notif: NotificationItem) => void;
  onEnlargeNotification?: (notif: NotificationItem) => void;
  onClose?: () => void;
}

const NotificationDropdown: React.FC<NotificationDropdownProps> = ({
  userRole,
  notifications = [],
  onMarkAllRead,
  onMarkOneRead,
  onNotificationClick,
  onEnlargeNotification,
  onClose,
}) => {
  const [filterMode, setFilterMode] = useState<'all' | 'unread'>('all');
  const [showAll, setShowAll] = useState(false);
  const [expandedIds, setExpandedIds] = useState<Record<string | number, boolean>>({});
  const [selectedNotification, setSelectedNotification] = useState<NotificationItem | null>(null);

  const toggleExpand = (id: string | number) => {
    setExpandedIds((prev) => ({
      ...prev,
      [id]: !prev[id],
    }));
  };

  const renderIcon = (iconName?: string) => {
    const props = { size: 16 };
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

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const filteredNotifications = useMemo(
    () => (filterMode === 'unread' ? notifications.filter((n) => !n.read) : notifications),
    [notifications, filterMode]
  );

  const displayNotifications = showAll
    ? filteredNotifications
    : filteredNotifications.slice(0, 10);

  const normRole = String(userRole || '').trim().toUpperCase();
  const portalSubtitle =
    normRole === 'CANDIDATE'
      ? 'Application, interview, and job alerts'
      : normRole === 'HR'
        ? 'Applicant, screening, and schedule alerts'
        : 'User, job, and system activity alerts';

  const openDetails = (notif: NotificationItem) => {
    if (!notif.read && onMarkOneRead) {
      onMarkOneRead(notif);
    }
    const readCopy = { ...notif, read: true };
    if (onEnlargeNotification) {
      onEnlargeNotification(readCopy);
      return;
    }
    setSelectedNotification(readCopy);
  };

  const handleCardClick = (notif: NotificationItem) => {
    if (isMessageNotification(notif) && onNotificationClick) {
      onNotificationClick(notif);
      return;
    }
    if (onEnlargeNotification) {
      openDetails(notif);
      return;
    }
    if (onNotificationClick) {
      onNotificationClick(notif);
      return;
    }
    openDetails(notif);
  };

  return (
    <>
      <div className="fixed sm:absolute inset-x-2.5 sm:inset-x-auto sm:right-0 top-[70px] sm:top-[calc(100%+12px)] w-auto sm:w-[440px] md:w-[460px] max-w-none sm:max-w-[calc(100vw-2rem)] bg-white border border-slate-200/90 rounded-2xl shadow-2xl z-[70] animate-in fade-in slide-in-from-top-3 duration-200 max-h-[calc(100vh-84px)] supports-[height:100dvh]:max-h-[calc(100dvh-84px)] sm:max-h-[620px] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-3.5 sm:px-5 pt-3.5 sm:pt-4 pb-3 bg-white border-b border-slate-200/80 space-y-3 shrink-0">
          <div className="flex flex-wrap items-start justify-between gap-2 sm:gap-3">
            <div className="flex items-start gap-2.5 min-w-0 flex-1">
              <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-rose-50 text-[#D60041] border border-rose-100 flex items-center justify-center shrink-0 mt-0.5">
                <Bell size={16} />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h4 className="text-sm sm:text-[15px] font-semibold text-slate-950 tracking-tight">
                    Notifications
                  </h4>
                  {unreadCount > 0 && (
                    <span className="text-[11px] font-semibold text-[#D60041] bg-rose-50 border border-rose-200/80 px-2 py-0.5 rounded-full tabular-nums">
                      {unreadCount} unread
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 mt-0.5 leading-snug">
                  {portalSubtitle}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {unreadCount > 0 && onMarkAllRead && (
                <button
                  type="button"
                  onClick={onMarkAllRead}
                  className="text-xs font-semibold text-[#D60041] hover:text-[#B50037] px-2 sm:px-2.5 py-1.5 rounded-lg hover:bg-rose-50 transition-colors cursor-pointer whitespace-nowrap"
                >
                  Mark all read
                </button>
              )}
              {onClose && (
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close notifications"
                  className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                >
                  <X size={16} />
                </button>
              )}
            </div>
          </div>

          {/* Segmented Filter Tabs: All / Unread */}
          <div className="flex items-center gap-1 bg-slate-100/90 p-1 rounded-xl">
            <button
              type="button"
              onClick={() => {
                setFilterMode('all');
                setShowAll(false);
              }}
              className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                filterMode === 'all'
                  ? 'bg-white text-slate-950 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              All ({notifications.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setFilterMode('unread');
                setShowAll(false);
              }}
              className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                filterMode === 'unread'
                  ? 'bg-white text-slate-950 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Unread ({unreadCount})
            </button>
          </div>
        </div>

        {/* Scrollable Notification List */}
        <div className="flex-1 overflow-y-auto overscroll-contain px-3 sm:px-4 py-3 bg-[#F8FAFC] custom-scrollbar space-y-2.5">
          {displayNotifications.length === 0 ? (
            <div className="py-12 flex flex-col items-center justify-center text-center px-6 bg-white rounded-2xl border border-slate-200/80">
              <div className="w-12 h-12 bg-emerald-50 text-emerald-600 rounded-xl flex items-center justify-center mb-3 border border-emerald-200/80">
                <CheckCircle2 size={22} />
              </div>
              <h5 className="text-sm font-semibold text-slate-900 mb-1">
                {filterMode === 'unread' ? 'No unread notifications' : 'All caught up'}
              </h5>
              <p className="text-xs text-slate-500 leading-relaxed max-w-xs">
                {filterMode === 'unread'
                  ? 'You have read all of your current alerts. Switch to All to review past updates.'
                  : 'New alerts and activity updates will appear here as soon as they arrive.'}
              </p>
              {filterMode === 'unread' && notifications.length > 0 && (
                <button
                  type="button"
                  onClick={() => setFilterMode('all')}
                  className="mt-3 px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors cursor-pointer"
                >
                  Show All Notifications
                </button>
              )}
            </div>
          ) : (
            displayNotifications.map((notif) => {
              const meta = getNotificationDetailMeta(notif, userRole);
              const rawBody = meta.cleanBody;
              const { preview: bodyPreview, isLong } = buildCleanTextPreview(rawBody, 115);
              const isExpanded = !!expandedIds[notif.id];
              const isMsg = isMessageNotification(notif);

              return (
                <div
                  key={notif.id}
                  onClick={() => handleCardClick(notif)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleCardClick(notif);
                    }
                  }}
                  className={`p-3.5 rounded-xl transition-all border relative group cursor-pointer focus:outline-hidden focus:ring-2 focus:ring-[#D60041]/30 ${
                    !notif.read
                      ? 'bg-white border-rose-200/90 shadow-xs hover:border-rose-300'
                      : 'bg-white border-slate-200/85 hover:border-slate-300 shadow-2xs'
                  }`}
                >
                  {/* Unread Left Accent Strip */}
                  {!notif.read && (
                    <span
                      aria-hidden="true"
                      className="absolute left-0 top-3 bottom-3 w-1 rounded-r-full bg-[#D60041]"
                    />
                  )}

                  <div className="flex items-start gap-3">
                    {/* Notification Category Icon */}
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border border-black/5 mt-0.5 ${
                        notif.bgColor || 'bg-slate-100'
                      } ${notif.textColor || 'text-slate-600'}`}
                    >
                      {renderIcon(notif.icon)}
                    </div>

                    <div className="min-w-0 flex-1">
                      {/* Category Tag + Sender Metadata Row */}
                      <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                              notif.tagColor || 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {notif.tag || meta.categoryLabel}
                          </span>
                          {meta.senderLabel && meta.senderLabel !== 'System' && (
                            <span className="text-[11px] font-medium text-slate-500">
                              From {meta.senderLabel}
                            </span>
                          )}
                        </div>

                        {!notif.read && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#D60041] shrink-0">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#D60041]" />
                            <span>New</span>
                          </span>
                        )}
                      </div>

                      {/* Full Title (Zero truncation) */}
                      <h5
                        className={`text-[13px] leading-snug break-words mb-1 ${
                          !notif.read ? 'font-semibold text-slate-950' : 'font-semibold text-slate-800'
                        }`}
                      >
                        {notif.title || 'Notification Update'}
                      </h5>

                      {/* Clean Message Body with inline See more / Show less */}
                      {rawBody && (
                        <p
                          className={`text-xs leading-relaxed break-words whitespace-pre-line ${
                            isExpanded ? 'text-slate-800' : 'text-slate-600'
                          }`}
                        >
                          {isExpanded || !isLong ? rawBody : bodyPreview}
                          {isLong && (
                            <button
                              type="button"
                              aria-expanded={isExpanded}
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleExpand(notif.id);
                              }}
                              className="inline-flex items-center gap-0.5 ml-1.5 text-xs font-semibold text-[#D60041] hover:text-[#B50037] underline decoration-[#D60041]/35 underline-offset-2 hover:decoration-[#D60041] cursor-pointer transition-colors align-baseline"
                            >
                              <span>{isExpanded ? 'Show less' : 'See more'}</span>
                              {isExpanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                            </button>
                          )}
                        </p>
                      )}

                      {isMsg && (
                        <div className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 group-hover:text-blue-700">
                          <MessageSquare size={11} />
                          <span>Click to open conversation</span>
                          <ChevronRight size={11} />
                        </div>
                      )}

                      {/* Footer: Timestamp + Clear Actions */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 mt-2.5 border-t border-slate-100">
                        <div
                          className="flex items-center gap-1.5 text-[11px] text-slate-500 font-medium"
                          title={notif.fullDateTime || notif.displayDateTime || notif.time}
                        >
                          <Clock size={11} className="text-slate-400 shrink-0" />
                          <span>{notif.displayDateTime || notif.time}</span>
                          {notif.relativeTime && (
                            <span className="text-[10px] font-semibold text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded-md">
                              {notif.relativeTime}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {!notif.read && onMarkOneRead && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onMarkOneRead(notif);
                              }}
                              title="Mark as read"
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold text-slate-600 hover:text-emerald-700 hover:bg-emerald-50 border border-slate-200/80 hover:border-emerald-200 transition-colors cursor-pointer"
                            >
                              <Check size={11} />
                              <span>Read</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openDetails(notif);
                            }}
                            title="View full notification details"
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold text-slate-700 hover:text-[#D60041] bg-slate-50 hover:bg-rose-50 border border-slate-200/80 hover:border-rose-200 transition-colors cursor-pointer"
                          >
                            <Maximize2 size={11} />
                            <span>View Details</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer: Show More / Show Fewer */}
        {filteredNotifications.length > 10 && (
          <div className="px-4 sm:px-5 py-3 bg-white border-t border-slate-200/80 shrink-0">
            <button
              type="button"
              onClick={() => setShowAll(!showAll)}
              className="w-full py-2 bg-slate-50 hover:bg-slate-900 hover:text-white rounded-xl text-xs font-semibold text-slate-700 transition-colors flex items-center justify-center gap-1.5 cursor-pointer border border-slate-200/80"
            >
              <span>
                {showAll
                  ? 'Show Fewer Notifications'
                  : `View All Notifications (${filteredNotifications.length})`}
              </span>
              <ChevronRight
                size={13}
                className={`transition-transform ${showAll ? '-rotate-90' : 'rotate-90'}`}
              />
            </button>
          </div>
        )}
      </div>

      {/* Fallback Enlarged Side Drawer when parent does not manage it */}
      {!onEnlargeNotification && (
        <NotificationDetailModal
          isOpen={!!selectedNotification}
          onClose={() => setSelectedNotification(null)}
          notification={selectedNotification}
          userRole={userRole}
          notifications={notifications}
          onSelectNotification={(nextNotif) => {
            if (!nextNotif.read && onMarkOneRead) onMarkOneRead(nextNotif);
            setSelectedNotification({ ...nextNotif, read: true });
          }}
          onReturnToList={() => setSelectedNotification(null)}
          onMarkOneRead={onMarkOneRead}
          onOpenMessages={(notif) => {
            setSelectedNotification(null);
            if (onNotificationClick) {
              onNotificationClick(notif);
            }
          }}
        />
      )}
    </>
  );
};

export default NotificationDropdown;
