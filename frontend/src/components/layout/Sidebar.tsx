import React, { ReactNode, useEffect, useMemo, useState } from 'react';
import { useNavigate, useLocation } from '@/utils/navigation';
import {
  LayoutDashboard,
  Users,
  User,
  Settings,
  Briefcase,
  BookOpen,
  MessageSquare,
  Scale,
  Sliders,
  Calendar,
  PanelLeftClose,
  PanelLeftOpen,
  X,
  LogOut,
  FolderArchive,
  FileText,
  FileUp,
  Bell,
  ChevronDown,
  ChevronUp,
  Check,
} from 'lucide-react';
import { useSelector, useDispatch } from 'react-redux';
import { toggleSidebar, closeSidebar } from '../../redux/slices/uiSlice';
import { logout as logoutAction } from '../../redux/slices/authSlice';
import {
  markNotificationRead,
  markAllRead as markAllReadAction,
} from '../../redux/slices/notificationSlice';
import { RootState } from '../../redux/store';
import { performUserLogout } from '../../utils/token';
import { apiSlice, useGetJobsQuery } from '../../redux/api/apiSlice';
import notificationService from '../../services/notificationService';
import {
  isMessageNotification,
  getMessagesPathForRole,
  extractMessageSenderHint,
  stripSenderPrefix,
} from '../../utils/notificationUtils';
import { NotificationItem } from '../../types';
import UniversalSearch from '../common/UniversalSearch';
import SignOutConfirmModal from '../common/SignOutConfirmModal';
import NotificationDetailModal from '../modals/shared/NotificationDetailModal';
import { buildCleanTextPreview } from '../../utils/textPreview';
import styles from './Sidebar.module.css';

export interface NavItem {
  label: string;
  path: string;
  icon: ReactNode;
  badge?: string;
  badgeColor?: string;
  hasUnreadDot?: boolean;
}

export interface NavSection {
  title: string;
  items: NavItem[];
}

const Sidebar: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const dispatch = useDispatch();
  const { user: userEmail, role: userRole } = useSelector((state: RootState) => state.auth);
  const { isSidebarOpen } = useSelector((state: RootState) => state.ui);
  const { notifications, unreadCount, unreadMessagesCount } = useSelector(
    (state: RootState) => state.notifications
  );

  const [isMobileNotifsOpen, setIsMobileNotifsOpen] = useState(false);
  const [isSignOutConfirmOpen, setIsSignOutConfirmOpen] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [selectedNotif, setSelectedNotif] = useState<NotificationItem | null>(null);
  const [isMobileViewport, setIsMobileViewport] = useState(false);

  useEffect(() => {
    const syncViewport = () => {
      setIsMobileViewport(window.innerWidth < 768);
    };
    syncViewport();
    window.addEventListener('resize', syncViewport);
    return () => window.removeEventListener('resize', syncViewport);
  }, []);

  // Lock background page scroll on mobile while the slide-over sidebar drawer is open
  useEffect(() => {
    if (!isMobileViewport || !isSidebarOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isMobileViewport, isSidebarOpen]);

  // Keep mobile drawer content expanded during slide-out transition so labels never flash to icons
  const showExpanded = isSidebarOpen || isMobileViewport;

  const normRole = (userRole || '').toUpperCase();
  const isAdminRole = normRole === 'ADMIN';
  const isHRRole = normRole === 'HR';
  const isCandidateRole = normRole === 'CANDIDATE';
  const isHRPage = location.pathname.startsWith('/hr');
  const isHR = isHRRole || isHRPage;

  const handleMarkAllRead = async () => {
    if (userEmail) {
      try {
        await notificationService.markAllRead(userRole, userEmail);
      } catch (err) {
        console.error('Failed to mark all notifications as read:', err);
      }
    }
    dispatch(markAllReadAction());
  };

  const handleMarkOneRead = async (notif: NotificationItem) => {
    if (!notif || notif.read) return;
    dispatch(markNotificationRead(notif.id));
    if (notif.id !== undefined && notif.id !== null) {
      try {
        await notificationService.markAsRead(notif.id);
      } catch (err) {
        console.error('Failed to mark notification as read:', err);
      }
    }
  };

  const handleNotificationClick = async (notif: NotificationItem) => {
    if (!notif) return;
    if (!notif.read) {
      await handleMarkOneRead(notif);
    }

    if (isMessageNotification(notif)) {
      const basePath = getMessagesPathForRole(userRole, location.pathname);
      const senderHint = extractMessageSenderHint(notif);
      const targetUrl = senderHint ? `${basePath}?sender=${encodeURIComponent(senderHint)}` : basePath;
      navigate(targetUrl);
      if (window.innerWidth < 768) dispatch(closeSidebar());
      return;
    }

    setSelectedNotif({ ...notif, read: true });
  };

  // Active jobs count for candidate sidebar badge
  const { data: rawJobs = [] } = useGetJobsQuery(undefined, { skip: !isCandidateRole });
  const activeJobCount = useMemo(
    () => (Array.isArray(rawJobs) ? rawJobs.filter((j: any) => j.is_active !== false).length : 0),
    [rawJobs]
  );

  const handleLogout = () => {
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      dispatch(closeSidebar());
    }
    setIsSignOutConfirmOpen(true);
  };

  const handleConfirmLogout = async () => {
    setIsSigningOut(true);
    dispatch(apiSlice.util.resetApiState());
    dispatch(logoutAction());
    await performUserLogout();
  };

  const workspaceTitle = isHR
    ? 'HR Workspace'
    : isAdminRole
      ? 'Admin Portal'
      : isCandidateRole
        ? 'Candidate Portal'
        : 'Navigation';

  const getNavSections = (): NavSection[] => {
    if (isAdminRole) {
      return [
        {
          title: 'ANALYTICS',
          items: [
            { label: 'Dashboard', path: '/admin/dashboard', icon: <LayoutDashboard size={17} strokeWidth={1.85} /> },
          ],
        },
        {
          title: 'MANAGEMENT',
          items: [
            { label: 'User Directory', path: '/admin/users', icon: <Users size={17} strokeWidth={1.85} /> },
            { label: 'Job Oversight', path: '/admin/jobmanagement', icon: <Briefcase size={17} strokeWidth={1.85} /> },
            { label: 'System Config', path: '/admin/system-config', icon: <Sliders size={17} strokeWidth={1.85} /> },
          ],
        },
        {
          title: 'COMMUNICATION',
          items: [
            {
              label: 'Messages',
              path: '/admin/messages',
              icon: <MessageSquare size={17} strokeWidth={1.85} />,
              badge: unreadMessagesCount > 0 ? String(unreadMessagesCount) : undefined,
              hasUnreadDot: unreadMessagesCount > 0,
            },
          ],
        },
      ];
    }

    if (isHR) {
      return [
        {
          title: 'TALENT PIPELINE',
          items: [
            { label: 'Dashboard', path: '/hr/dashboard', icon: <LayoutDashboard size={17} strokeWidth={1.85} /> },
            { label: 'Job Postings', path: '/hr/jobs', icon: <Briefcase size={17} strokeWidth={1.85} /> },
            { label: 'Applicants', path: '/hr/applicants', icon: <Users size={17} strokeWidth={1.85} /> },
            { label: 'Screening', path: '/hr/screeningportal', icon: <User size={17} strokeWidth={1.85} /> },
            { label: 'Import Resumes', path: '/hr/physical-resumes', icon: <FolderArchive size={17} strokeWidth={1.85} /> },
            { label: 'Interview Scheduling', path: '/hr/scheduling', icon: <Calendar size={17} strokeWidth={1.85} /> },
            { label: 'Candidate Comparison', path: '/hr/comparecandidates', icon: <Scale size={17} strokeWidth={1.85} /> },
          ],
        },
        {
          title: 'COMMUNICATION',
          items: [
            {
              label: 'Messages',
              path: '/hr/messages',
              icon: <MessageSquare size={17} strokeWidth={1.85} />,
              badge: unreadMessagesCount > 0 ? String(unreadMessagesCount) : undefined,
              hasUnreadDot: unreadMessagesCount > 0,
            },
          ],
        },
      ];
    }

    if (isCandidateRole) {
      return [
        {
          title: 'CAREER',
          items: [
            { label: 'Dashboard', path: '/candidate/dashboard', icon: <LayoutDashboard size={17} strokeWidth={1.85} /> },
            {
              label: 'Open Positions',
              path: '/candidate/findjobs',
              icon: <Briefcase size={17} strokeWidth={1.85} />,
              badge: activeJobCount > 0 ? String(activeJobCount) : undefined,
            },
            { label: 'Apply Now', path: '/candidate/apply', icon: <FileUp size={17} strokeWidth={1.85} /> },
            { label: 'Application Tracking', path: '/candidate/applicationtracking', icon: <FileText size={17} strokeWidth={1.85} /> },
          ],
        },
        {
          title: 'COMMUNICATION',
          items: [
            {
              label: 'Messages',
              path: '/candidate/messages',
              icon: <MessageSquare size={17} strokeWidth={1.85} />,
              badge: unreadMessagesCount > 0 ? String(unreadMessagesCount) : undefined,
              hasUnreadDot: unreadMessagesCount > 0,
            },
          ],
        },
      ];
    }

    return [
      {
        title: 'EXPLORE',
        items: [
          { label: 'About', path: '/aboutpage', icon: <BookOpen size={17} strokeWidth={1.85} /> },
          { label: 'Careers', path: '/careerspage', icon: <Briefcase size={17} strokeWidth={1.85} /> },
        ],
      },
    ];
  };

  const navSections = getNavSections();
  const settingsPath = isHR ? '/hr/settings' : isAdminRole ? '/admin/settings' : '/candidate/settings';

  return (
    <>
      {/* Mobile Drawer Backdrop (< 768px) */}
      <div
        className={`md:hidden fixed inset-0 bg-slate-950/60 backdrop-blur-xs z-[55] touch-none transition-opacity duration-300 ${
          isSidebarOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
        onClick={() => dispatch(closeSidebar())}
        aria-hidden="true"
      />

      <aside
        data-sidebar="true"
        data-hr-theme="true"
        data-role-theme={isAdminRole ? 'admin' : isHR ? 'hr' : isCandidateRole ? 'candidate' : 'guest'}
        aria-hidden={isMobileViewport && !isSidebarOpen ? true : undefined}
        className={`
          desktop-sidebar flex flex-col ${styles.sidebarRoot}
          transition-[width,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]
          fixed top-0 bottom-0 left-0 z-[60]
          w-72 max-w-[85vw] h-full supports-[height:100dvh]:h-[100dvh] ${isSidebarOpen ? 'translate-x-0' : '-translate-x-full'}
          md:sticky md:top-[73px] md:bottom-auto md:left-auto md:self-start md:h-[calc(100vh-73px)] md:z-40
          md:translate-x-0 md:shrink-0
          ${isSidebarOpen ? 'md:w-[256px]' : 'md:w-[68px]'}
        `}
      >
        {/* TOP SIDEBAR HEADER: Inner Minimalist Open / Close Control */}
        <div
          data-slot="workspace-header"
          className={`h-14 md:h-12 px-4 md:px-3 flex items-center shrink-0 ${
            showExpanded ? 'justify-between gap-2' : 'justify-center'
          }`}
        >
          {showExpanded && (
            <div className="flex items-center gap-2 min-w-0 pl-1">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
              <span className="text-xs font-semibold text-slate-200 md:text-slate-300 tracking-tight leading-none whitespace-nowrap">
                {workspaceTitle}
              </span>
            </div>
          )}

          {/* Desktop Inner Minimalist Collapse / Expand Button */}
          <button
            type="button"
            onClick={() => dispatch(toggleSidebar())}
            className={`hidden md:inline-flex items-center justify-center rounded-lg cursor-pointer shrink-0 ${styles.collapseToggle} ${
              isSidebarOpen ? 'w-8 h-8' : 'w-9 h-9'
            }`}
            title={isSidebarOpen ? 'Collapse sidebar (Ctrl+B)' : 'Expand sidebar (Ctrl+B)'}
            aria-label={isSidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'}
            aria-expanded={isSidebarOpen}
          >
            {isSidebarOpen ? (
              <PanelLeftClose size={17} strokeWidth={1.8} />
            ) : (
              <PanelLeftOpen size={17} strokeWidth={1.8} />
            )}
          </button>

          {/* Mobile Close Button */}
          <button
            type="button"
            onClick={() => dispatch(closeSidebar())}
            data-slot="sidebar-control"
            className="md:hidden w-9 h-9 rounded-lg inline-flex items-center justify-center cursor-pointer shrink-0 touch-manipulation"
            title="Close navigation"
            aria-label="Close navigation"
          >
            <X size={18} strokeWidth={1.8} />
          </button>
        </div>

        {/* NAVIGATION BODY: Vertically Centered Inside Available Space (Safe Scroll on Short Screens) */}
        <div
          data-slot="nav-body"
          className="flex-1 overflow-y-auto overflow-x-hidden overscroll-contain custom-scrollbar px-3 py-4 flex flex-col"
        >
          {/* Mobile Search inside Sidebar (< md) */}
          {showExpanded && (isCandidateRole || isHR || isAdminRole) && (
            <div className="md:hidden pb-4">
              <UniversalSearch
                isMobileExpanded
                onCloseMobile={() => dispatch(closeSidebar())}
              />
            </div>
          )}

          {/* Vertically Centered Navigation Sections Wrapper */}
          <div className="my-auto w-full space-y-6 py-1">
            {navSections.map((section, sIdx) => (
              <div key={sIdx} className="space-y-1.5">
                {showExpanded ? (
                  <div className="px-3 pb-1">
                    <p data-slot="section-label" className="uppercase">
                      {section.title}
                    </p>
                  </div>
                ) : (
                  sIdx > 0 && (
                    <div className="w-full flex justify-center py-1">
                      <div data-slot="section-divider" className="w-6 border-t" />
                    </div>
                  )
                )}

                <nav className="space-y-1" aria-label={section.title}>
                  {section.items.map((item, index) => {
                    const pathname = location.pathname || '';
                    const isActive =
                      pathname === item.path ||
                      (item.path === '/hr/screeningportal' && pathname.startsWith('/hr/screening')) ||
                      (item.path === '/hr/applicants' && pathname.startsWith('/hr/applicant')) ||
                      (item.path === '/hr/jobs' && pathname.startsWith('/hr/jobs/')) ||
                      (item.path === '/admin/jobmanagement' && pathname.startsWith('/admin/jobmanagement'));

                    if (showExpanded) {
                      return (
                        <button
                          key={index}
                          type="button"
                          onClick={() => {
                            navigate(item.path);
                            if (window.innerWidth < 768) dispatch(closeSidebar());
                          }}
                          data-slot="nav-item"
                          data-active={isActive ? 'true' : undefined}
                          aria-current={isActive ? 'page' : undefined}
                          className="w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-lg relative cursor-pointer text-left"
                        >
                          {isActive && (
                            <span
                              data-slot="active-bar"
                              aria-hidden="true"
                              className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full"
                            />
                          )}

                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            <span data-slot="nav-icon" className="shrink-0">
                              {item.icon}
                            </span>
                            <span data-slot="nav-label" className="break-words">
                              {item.label}
                            </span>
                          </div>

                          {(item.hasUnreadDot || item.badge) && (
                            <div className="flex items-center gap-1.5 shrink-0">
                              {item.hasUnreadDot && !item.badge && (
                                <span
                                  data-slot="unread-dot"
                                  className="w-2 h-2 rounded-full"
                                  aria-label="Unread messages"
                                />
                              )}
                              {item.badge && (
                                <span
                                  data-slot="nav-badge"
                                  className="inline-flex items-center justify-center tabular-nums leading-none"
                                >
                                  {item.badge}
                                </span>
                              )}
                            </div>
                          )}
                        </button>
                      );
                    }

                    // Collapsed Icon-Only View (Clean Centered Button)
                    return (
                      <div key={index} className="flex justify-center w-full">
                        <button
                          type="button"
                          onClick={() => {
                            navigate(item.path);
                            if (window.innerWidth < 768) dispatch(closeSidebar());
                          }}
                          data-slot="nav-item"
                          data-collapsed-item="true"
                          data-active={isActive ? 'true' : undefined}
                          aria-current={isActive ? 'page' : undefined}
                          className="w-10 h-10 flex items-center justify-center rounded-lg relative cursor-pointer"
                          aria-label={item.label}
                          title={item.badge ? `${item.label} (${item.badge})` : item.label}
                        >
                          <span data-slot="nav-icon">{item.icon}</span>
                          {(item.badge || item.hasUnreadDot) && (
                            <span
                              data-slot="unread-dot"
                              className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full ring-2 ring-[#0f172a]"
                            />
                          )}
                        </button>
                      </div>
                    );
                  })}
                </nav>
              </div>
            ))}

            {/* Mobile Notifications inside Sidebar (< md) */}
            {showExpanded && (isCandidateRole || isHR || isAdminRole) && (
              <div className="md:hidden space-y-1.5 pt-2">
                <div className="px-3 pb-1">
                  <p data-slot="section-label" className="uppercase">
                    ALERTS
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsMobileNotifsOpen((prev) => !prev)}
                  data-slot="nav-item"
                  data-active={isMobileNotifsOpen ? 'true' : undefined}
                  className="w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-lg cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <span data-slot="nav-icon" className="shrink-0">
                      <Bell size={17} strokeWidth={1.85} />
                    </span>
                    <span data-slot="nav-label" className="break-words">
                      Notifications
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {unreadCount > 0 && (
                      <span
                        data-slot="nav-badge"
                        className="inline-flex items-center justify-center tabular-nums leading-none"
                      >
                        {unreadCount > 99 ? '99+' : unreadCount}
                      </span>
                    )}
                    {isMobileNotifsOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                  </div>
                </button>

                {isMobileNotifsOpen && (
                  <div className="mt-1 rounded-xl bg-slate-900/90 border border-slate-800 p-2 space-y-1.5">
                    {unreadCount > 0 && (
                      <div className="flex justify-end px-1 pb-1 border-b border-slate-800">
                        <button
                          type="button"
                          onClick={handleMarkAllRead}
                          className="text-[11px] font-semibold text-rose-400 hover:text-rose-300 flex items-center gap-1 cursor-pointer"
                        >
                          <Check size={12} />
                          <span>Mark all read</span>
                        </button>
                      </div>
                    )}
                    {notifications.length === 0 ? (
                      <p className="text-xs text-slate-400 text-center py-3">No notifications yet.</p>
                    ) : (
                      <div className="max-h-60 overflow-y-auto space-y-1.5 pr-0.5">
                        {notifications.slice(0, 10).map((notif: NotificationItem) => {
                          const cleanText = stripSenderPrefix(notif.desc || notif.message);
                          const { preview: sidebarNotifPreview } = buildCleanTextPreview(cleanText, 95);
                          return (
                            <button
                              key={notif.id}
                              type="button"
                              onClick={() => handleNotificationClick(notif)}
                              className={`w-full text-left p-2.5 rounded-lg transition-colors cursor-pointer border ${
                                notif.read
                                  ? 'bg-slate-800/40 border-slate-800/80 text-slate-300 hover:bg-slate-800/80'
                                  : 'bg-rose-500/15 border-rose-500/30 text-white hover:bg-rose-500/20'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2 mb-1">
                                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-white/10 text-slate-200">
                                  {notif.tag || 'Update'}
                                </span>
                                <span className="text-[10px] text-slate-400 shrink-0">
                                  {notif.relativeTime || notif.time}
                                </span>
                              </div>
                              <div className="flex items-start justify-between gap-2">
                                <span className="text-xs font-semibold leading-snug break-words">
                                  {notif.title || 'Notification'}
                                </span>
                                {!notif.read && (
                                  <span className="w-1.5 h-1.5 rounded-full bg-rose-400 shrink-0 mt-1" />
                                )}
                              </div>
                              {sidebarNotifPreview && (
                                <p className="text-[11px] text-slate-400 leading-relaxed break-words mt-0.5">
                                  {sidebarNotifPreview}
                                </p>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* MINIMALIST FOOTER SECTION */}
        <div data-slot="sidebar-footer" className="p-3 shrink-0">
          {showExpanded ? (
            <div className="space-y-1">
              <button
                type="button"
                onClick={() => {
                  navigate(settingsPath);
                  if (window.innerWidth < 768) dispatch(closeSidebar());
                }}
                data-slot="footer-action"
                className="w-full flex items-center gap-3 px-3 py-2 rounded-lg font-medium cursor-pointer text-left"
                title="Account Settings"
              >
                <Settings size={16} strokeWidth={1.85} className="shrink-0 opacity-80" />
                <span>Account Settings</span>
              </button>

              <button
                type="button"
                onClick={handleLogout}
                data-slot="sign-out"
                className="w-full flex items-center gap-3 px-3 py-2 rounded-lg font-medium cursor-pointer text-left"
                title="Sign Out"
              >
                <LogOut size={16} strokeWidth={1.85} className="shrink-0" />
                <span>Sign Out</span>
              </button>
            </div>
          ) : (
            <div className="flex flex-col items-center space-y-1.5">
              <button
                type="button"
                onClick={() => navigate(settingsPath)}
                data-slot="footer-action"
                className="w-10 h-10 flex items-center justify-center rounded-lg cursor-pointer"
                aria-label="Account Settings"
                title="Account Settings"
              >
                <Settings size={17} strokeWidth={1.85} />
              </button>

              <button
                type="button"
                onClick={handleLogout}
                data-slot="sign-out"
                className="w-10 h-10 flex items-center justify-center rounded-lg cursor-pointer"
                aria-label="Sign Out"
                title="Sign Out"
              >
                <LogOut size={17} strokeWidth={1.85} />
              </button>
            </div>
          )}
        </div>
      </aside>

      <NotificationDetailModal
        isOpen={!!selectedNotif}
        onClose={() => setSelectedNotif(null)}
        notification={selectedNotif}
        userRole={userRole}
        notifications={notifications}
        onSelectNotification={(nextNotif) => {
          if (!nextNotif.read) {
            handleMarkOneRead(nextNotif);
          }
          setSelectedNotif({ ...nextNotif, read: true });
        }}
        onReturnToList={() => {
          setSelectedNotif(null);
          setIsMobileNotifsOpen(true);
        }}
        onMarkOneRead={handleMarkOneRead}
        onOpenMessages={(notif) => {
          setSelectedNotif(null);
          handleNotificationClick(notif);
        }}
        onNavigate={(path) => {
          setSelectedNotif(null);
          navigate(path);
          if (window.innerWidth < 768) dispatch(closeSidebar());
        }}
      />
      <SignOutConfirmModal
        open={isSignOutConfirmOpen}
        onCancel={() => setIsSignOutConfirmOpen(false)}
        onConfirm={handleConfirmLogout}
        signingOut={isSigningOut}
        userEmail={userEmail}
        userRole={userRole}
      />
    </>
  );
};

export default Sidebar;
