import React, { useState } from 'react';
import {
  Clock,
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
} from 'lucide-react';
import { NotificationItem } from '../../types';
import NotificationDetailModal from '../modals/shared/NotificationDetailModal';
import { isMessageNotification } from '../../utils/notificationUtils';
import { buildCleanTextPreview } from '../../utils/textPreview';

export interface NotificationDropdownProps {
  userRole?: string;
  notifications?: NotificationItem[];
  onMarkAllRead?: () => void;
  onMarkOneRead?: (notif: NotificationItem) => void;
  onNotificationClick?: (notif: NotificationItem) => void;
  onClose?: () => void;
}

const NotificationDropdown: React.FC<NotificationDropdownProps> = ({
  userRole,
  notifications = [],
  onMarkAllRead,
  onMarkOneRead,
  onNotificationClick,
  onClose,
}) => {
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
      case 'Clock':
        return <Clock {...props} />;
      default:
        return <AlertCircle {...props} />;
    }
  };

  const unreadCount = notifications.filter((n) => !n.read).length;
  const displayNotifications = showAll ? notifications : notifications.slice(0, 10);

  const handleItemClick = (notif: NotificationItem) => {
    if (onNotificationClick) {
      onNotificationClick(notif);
      return;
    }
    if (!notif.read && onMarkOneRead) {
      onMarkOneRead(notif);
    }
    setSelectedNotification(notif);
  };

  return (
    <>
      <div className="fixed sm:absolute inset-x-2.5 sm:inset-x-auto sm:right-0 top-16 sm:top-[calc(100%+12px)] w-auto sm:w-[430px] max-w-none sm:max-w-[430px] bg-white border border-slate-200/90 rounded-2xl shadow-xl py-4 z-[70] animate-in fade-in slide-in-from-top-3 duration-200 max-h-[85vh] sm:max-h-[580px] flex flex-col">
        {/* Header */}
        <div className="px-4 sm:px-5 pb-3 border-b border-slate-200/80 flex justify-between items-start gap-3 shrink-0">
          <div>
            <h4 className="text-sm sm:text-[15px] font-semibold text-slate-950 tracking-tight">
              {userRole === 'CANDIDATE'
                ? 'Your Updates'
                : userRole === 'HR'
                  ? 'Recruitment Alerts'
                  : 'System Console'}
            </h4>
            <p className="text-xs font-medium text-slate-500 mt-0.5">
              {unreadCount > 0 ? (
                <span className="text-[#D60041] font-semibold">
                  {unreadCount} unread {unreadCount === 1 ? 'alert' : 'alerts'}
                </span>
              ) : (
                <span>All alerts read ({notifications.length})</span>
              )}
            </p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={onMarkAllRead}
                className="text-xs font-semibold text-[#D60041] hover:text-[#B50037] px-2.5 py-1 rounded-lg hover:bg-rose-50 transition-colors cursor-pointer whitespace-nowrap"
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

        {/* Scrollable Notification List */}
        <div className="flex-1 overflow-y-auto px-3 sm:px-4 py-2.5 custom-scrollbar space-y-2.5">
          {displayNotifications.length === 0 ? (
            <div className="py-12 flex flex-col items-center justify-center text-center px-6">
              <div className="w-12 h-12 bg-emerald-50 text-emerald-600 rounded-xl flex items-center justify-center mb-3 border border-emerald-200/80">
                <CheckCircle2 size={24} />
              </div>
              <h5 className="text-sm font-semibold text-slate-900 mb-1">All caught up</h5>
              <p className="text-xs text-slate-500">No alerts or notifications at the moment.</p>
            </div>
          ) : (
            displayNotifications.map((notif) => {
              const rawBody = notif.desc || notif.message || '';
              const { preview: bodyPreview, isLong } = buildCleanTextPreview(rawBody, 105);
              const isExpanded = !!expandedIds[notif.id];
              const isMsg = isMessageNotification(notif);

              return (
                <div
                  key={notif.id}
                  onClick={() => handleItemClick(notif)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleItemClick(notif);
                    }
                  }}
                  className={`p-3.5 rounded-xl transition-all border relative group cursor-pointer focus:outline-hidden focus:ring-2 focus:ring-[#D60041]/30 ${
                    !notif.read
                      ? 'bg-rose-50/35 border-rose-200/80 hover:bg-rose-50/60 hover:border-rose-200'
                      : 'bg-white border-slate-200/80 hover:bg-slate-50/80 hover:border-slate-300/80'
                  } ${isExpanded ? 'ring-1 ring-[#D60041]/20 bg-rose-50/25' : ''}`}
                >
                  <div className="flex items-start gap-3">
                    {/* Notification Category Icon */}
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border border-black/5 mt-0.5 ${notif.bgColor} ${notif.textColor}`}
                    >
                      {renderIcon(notif.icon)}
                    </div>

                    <div className="min-w-0 flex-1">
                      {/* Title & Tag header (Full title, no ellipsis) */}
                      <div className="flex items-start justify-between gap-2 mb-1">
                        <h5
                          className={`text-xs sm:text-[13px] leading-snug break-words ${
                            !notif.read ? 'font-semibold text-slate-950' : 'font-semibold text-slate-700'
                          }`}
                        >
                          {notif.title}
                        </h5>

                        <div className="flex items-center gap-1 shrink-0">
                          {notif.tag && (
                            <span
                              className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-md ${notif.tagColor}`}
                            >
                              {notif.tag}
                            </span>
                          )}

                          {!notif.read && onMarkOneRead && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onMarkOneRead(notif);
                              }}
                              title="Mark as read"
                              aria-label="Mark as read"
                              className="p-1 rounded-md text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 transition-colors cursor-pointer"
                            >
                              <Check size={12} />
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (!notif.read && onMarkOneRead) onMarkOneRead(notif);
                              setSelectedNotification({ ...notif, read: true });
                            }}
                            title="Open full notification"
                            aria-label="Open full notification"
                            className="p-1 rounded-md text-slate-400 hover:text-[#D60041] hover:bg-rose-50 transition-colors cursor-pointer"
                          >
                            <Maximize2 size={12} />
                          </button>

                          {!notif.read && (
                            <span
                              className="w-2 h-2 rounded-full bg-[#D60041] shrink-0 ml-0.5"
                              title="Unread"
                            />
                          )}
                        </div>
                      </div>

                      {/* Message body with clean inline See more / Show less (Zero "...") */}
                      {rawBody && (
                        <p
                          className={`text-xs leading-relaxed mb-1.5 break-words whitespace-pre-line ${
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
                        <div className="mb-1.5 inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 group-hover:text-blue-700">
                          <MessageSquare size={11} />
                          <span>Click to open message</span>
                          <ChevronRight size={11} />
                        </div>
                      )}

                      {/* Accurate Date & Time Footer (Full readable timestamp) */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-[11px]">
                        <div
                          className="flex items-center gap-1.5 text-slate-600 font-medium"
                          title={`Created: ${notif.fullDateTime || notif.displayDateTime || notif.time}`}
                        >
                          <Clock size={11} className="text-[#D60041] shrink-0" />
                          <span>{notif.displayDateTime || notif.time}</span>
                        </div>

                        <span className="text-[10px] font-semibold text-slate-600 bg-slate-100 px-2 py-0.5 rounded-full shrink-0">
                          {notif.relativeTime || notif.time}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer: Expand / Collapse All */}
        {notifications.length > 10 && (
          <div className="px-4 sm:px-5 pt-2.5 pb-0.5 border-t border-slate-200/80 shrink-0">
            <button
              type="button"
              onClick={() => setShowAll(!showAll)}
              className="w-full py-2 bg-slate-50 hover:bg-slate-900 hover:text-white rounded-xl text-xs font-semibold text-slate-700 transition-colors flex items-center justify-center gap-1.5 cursor-pointer border border-slate-200/80"
            >
              <span>{showAll ? 'Show Fewer' : `View All Notifications (${notifications.length})`}</span>
              <ChevronRight
                size={13}
                className={`transition-transform ${showAll ? '-rotate-90' : 'rotate-90 sm:rotate-0'}`}
              />
            </button>
          </div>
        )}
      </div>

      {/* Detailed Enlarged Notification Modal */}
      <NotificationDetailModal
        isOpen={!!selectedNotification}
        onClose={() => setSelectedNotification(null)}
        notification={selectedNotification}
        userRole={userRole}
        onOpenMessages={(notif) => {
          setSelectedNotification(null);
          if (onNotificationClick) {
            onNotificationClick(notif);
          }
        }}
      />
    </>
  );
};

export default NotificationDropdown;
