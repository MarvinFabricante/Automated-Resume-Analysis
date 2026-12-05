import React, { ReactNode, useMemo, useState } from 'react';
import { useNavigate, useLocation } from '@/utils/navigation';
import {
  LayoutDashboard, Users, User, Settings, Search, Briefcase,
  BookOpen, MessageSquare, Scale, Sliders, Calendar,
  ChevronsLeft, X, LogOut, FolderArchive, FileText, FileUp,
  Bell, ChevronDown, ChevronUp, Check
} from 'lucide-react';
import { useSelector, useDispatch } from 'react-redux';
import { toggleSidebar, closeSidebar } from '../../redux/slices/uiSlice';
import { logout as logoutAction } from '../../redux/slices/authSlice';
import { markNotificationRead, markAllRead as markAllReadAction } from '../../redux/slices/notificationSlice';
import { RootState } from '../../redux/store';
import { clearAllAuthSessions, performUserLogout } from '../../utils/token';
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
  const { notifications, unreadCount, unreadMessagesCount } = useSelector((state: RootState) => state.notifications);

  const [isMobileNotifsOpen, setIsMobileNotifsOpen] = useState(false);
  const [selectedNotif, setSelectedNotif] = useState<NotificationItem | null>(null);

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
    dispatch(apiSlice.util.resetApiState());
    dispatch(logoutAction());
    performUserLogout();
  };

  // Grouped navigation structure for modern SaaS UX
  const getNavSections = (): NavSection[] => {
    if (isAdminRole) {
      return [
        {
          title: 'ANALYTICS & METRICS',
          items: [
            { label: 'Dashboard', path: '/admin/dashboard', icon: <LayoutDashboard size={18} /> },
          ],
        },
        {
          title: 'MANAGEMENT',
          items: [
            { label: 'User Directory', path: '/admin/users', icon: <Users size={18} /> },
            { label: 'Job Oversight', path: '/admin/jobmanagement', icon: <Briefcase size={18} /> },
            { label: 'System Config', path: '/admin/system-config', icon: <Sliders size={18} /> },
          ],
        },
        {
          title: 'COMMUNICATION',
          items: [
            {
              label: 'Messages',
              path: '/admin/messages',
              icon: <MessageSquare size={18} />,
              badge: unreadMessagesCount > 0 ? String(unreadMessagesCount) : undefined,
              badgeColor: 'bg-[#D60041] text-white',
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
            { label: 'Dashboard', path: '/hr/dashboard', icon: <LayoutDashboard size={18} /> },
            { label: 'Job Postings', path: '/hr/jobs', icon: <Briefcase size={18} /> },
            { label: 'Applicants', path: '/hr/applicants', icon: <Users size={18} /> },
            {
              label: 'Screening',
              path: '/hr/screeningportal',
              icon: <User size={18} />,
            },
            {
              label: 'Import Resumes',
              path: '/hr/physical-resumes',
              icon: <FolderArchive size={18} />,
            },
            { label: 'Interview Scheduling', path: '/hr/scheduling', icon: <Calendar size={18} /> },
            { label: 'Candidate Comparison', path: '/hr/comparecandidates', icon: <Scale size={18} /> },
          ],
        },
        {
          title: 'COMMUNICATION',
          items: [
            {
              label: 'Messages',
              path: '/hr/messages',
              icon: <MessageSquare size={18} />,
              badge: unreadMessagesCount > 0 ? String(unreadMessagesCount) : undefined,
              badgeColor: 'bg-[#D60041] text-white',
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
            { label: 'Dashboard', path: '/candidate/dashboard', icon: <LayoutDashboard size={18} /> },
            {
              label: 'Open Positions',
              path: '/candidate/findjobs',
              icon: <Briefcase size={18} />,
              badge: activeJobCount > 0 ? String(activeJobCount) : undefined,
              badgeColor: 'bg-[#D60041] text-white',
            },
            {
              label: 'Find Job Suggestions',
              path: '/candidate/apply',
              icon: <FileUp size={18} />,
            },
            { label: 'My Applications', path: '/candidate/applicationtracking', icon: <FileText size={18} /> },
            {
              label: 'Messages',
              path: '/candidate/messages',
              icon: <MessageSquare size={18} />,
              badge: unreadMessagesCount > 0 ? String(unreadMessagesCount) : undefined,
              badgeColor: 'bg-[#D60041] text-white',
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
          { label: 'About', path: '/aboutpage', icon: <BookOpen size={18} /> },
          { label: 'Careers', path: '/careerspage', icon: <Briefcase size={18} /> },
        ]
      }
    ];
  };

  const navSections = getNavSections();

  const settingsPath = isHR ? '/hr/settings' : isAdminRole ? '/admin/settings' : '/candidate/settings';

  return (
    <>
      {/* Mobile Drawer Backdrop (Active on mobile < 768px) */}
      <div
        className={`md:hidden fixed inset-0 bg-slate-950/60 backdrop-blur-xs z-[55] transition-opacity duration-300 ${isSidebarOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
          }`}
        onClick={() => dispatch(closeSidebar())}
        aria-hidden="true"
      />

      <aside
        data-sidebar="true"
        data-hr-theme="true"
        data-role-theme={isAdminRole ? 'admin' : isHR ? 'hr' : isCandidateRole ? 'candidate' : 'guest'}
        className={`
          desktop-sidebar flex flex-col ${styles.sidebarRoot}
          transition-[width,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]
          /* Mobile Drawer */
          fixed top-0 bottom-0 left-0 z-[60]
          w-72 max-w-[85vw] h-full ${isSidebarOpen ? 'translate-x-0' : '-translate-x-full'}
          /* Tablet and Desktop Docked Sticky Sidebar */
          md:sticky md:top-[73px] md:bottom-auto md:left-auto md:self-start md:h-[calc(100vh-73px)] md:z-40
          md:translate-x-0 md:shrink-0
          ${isSidebarOpen ? 'md:w-[272px]' : 'md:w-[72px]'}
        `}
      >
        {/* FLOATING ANIMATED DESKTOP COLLAPSE / EXPAND BUTTON */}
        <div className="hidden md:block absolute -right-3.5 top-5 z-50 group">
          <button
            type="button"
            onClick={() => dispatch(toggleSidebar())}
            className={`${styles.collapseToggle} w-7 h-7 rounded-full flex items-center justify-center cursor-pointer`}
            title={isSidebarOpen ? 'Collapse sidebar (Ctrl+B)' : 'Expand sidebar (Ctrl+B)'}
            aria-label={isSidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'}
            aria-expanded={isSidebarOpen}
          >
            <ChevronsLeft
              size={15}
              data-collapsed={isSidebarOpen ? 'false' : 'true'}
              className={styles.collapseIcon}
            />
          </button>

          <div className="absolute left-[calc(100%+10px)] top-1/2 -translate-y-1/2 px-2.5 py-1.5 bg-slate-900 text-white text-[11px] font-semibold rounded-lg shadow-lg whitespace-nowrap opacity-0 translate-x-1 group-hover:opacity-100 group-hover:translate-x-0 transition-all duration-200 pointer-events-none z-50 flex items-center gap-1.5">
            <span>{isSidebarOpen ? 'Collapse' : 'Expand'}</span>
            <kbd className="px-1 py-0.5 text-[9px] font-mono bg-white/15 rounded text-slate-200">Ctrl+B</kbd>
            <div className="absolute right-full top-1/2 -translate-y-1/2 border-4 border-transparent border-r-slate-900" />
          </div>
        </div>

        {/* MOBILE CLOSE HEADER */}
        <div data-slot="workspace-header" className="md:hidden px-3 py-2.5 flex items-center justify-end shrink-0">
          <button
            type="button"
            onClick={() => dispatch(closeSidebar())}
            data-slot="sidebar-control"
            className="w-8 h-8 rounded-xl flex items-center justify-center cursor-pointer"
            title="Close sidebar"
            aria-label="Close sidebar"
          >
            <X size={17} />
          </button>
        </div>

        {/* NAVIGATION ITEMS */}
        <div data-slot="nav-body" className="flex-grow overflow-y-auto overflow-x-hidden custom-scrollbar px-3 py-3 space-y-5">
          {/* Mobile Search inside Sidebar (< md) so mobile Header stays clean */}
          {isSidebarOpen && (isCandidateRole || isHR || isAdminRole) && (
            <div className="md:hidden pb-1">
              <UniversalSearch
                isMobileExpanded
                onCloseMobile={() => dispatch(closeSidebar())}
              />
            </div>
          )}

          {navSections.map((section, sIdx) => (
            <div key={sIdx} className="space-y-1.5">
              {isSidebarOpen ? (
                <div className="px-2.5 pt-1 pb-1">
                  <p data-slot="section-label" className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    {section.title}
                  </p>
                </div>
              ) : (
                <div className="w-full flex justify-center py-1">
                  <div data-slot="section-divider" className="w-6 border-t border-slate-800" />
                </div>
              )}

              <nav className="space-y-1">
                {section.items.map((item, index) => {
                  const pathname = location.pathname || '';
                  const isActive =
                    pathname === item.path ||
                    (item.path === '/hr/screeningportal' && pathname.startsWith('/hr/screening')) ||
                    (item.path === '/hr/applicants' && pathname.startsWith('/hr/applicant')) ||
                    (item.path === '/hr/jobs' && pathname.startsWith('/hr/jobs/')) ||
                    (item.path === '/admin/jobmanagement' && pathname.startsWith('/admin/jobmanagement'));

                  if (isSidebarOpen) {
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
                        className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl transition-all duration-150 group relative cursor-pointer text-left"
                      >
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          <span
                            data-slot="nav-icon"
                            className="shrink-0"
                          >
                            {item.icon}
                          </span>
                          <span data-slot="nav-label" className="text-[13.5px] tracking-tight leading-snug break-words">
                            {item.label}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {item.hasUnreadDot && (
                            <span data-slot="unread-dot" className="w-2 h-2 rounded-full" aria-label="Unread messages" />
                          )}
                          {item.badge && (
                            <span
                              data-slot="nav-badge"
                              className="text-[11px] font-semibold tabular-nums px-2 py-0.5 rounded-full"
                            >
                              {item.badge}
                            </span>
                          )}
                          {isActive && !item.badge && (
                            <span data-slot="active-marker" className="w-1.5 h-1.5 rounded-full shrink-0 mr-1" />
                          )}
                        </div>
                      </button>
                    );
                  }

                  // Collapsed View with Tooltip
                  return (
                    <div key={index} className="relative group flex justify-center w-full py-0.5">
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
                        className="w-10 h-10 flex items-center justify-center rounded-xl transition-all duration-150 relative cursor-pointer"
                        aria-label={item.label}
                        title={item.label}
                      >
                        <span
                          data-slot="nav-icon"
                          className="!w-auto !h-auto !bg-transparent !border-0 !shadow-none"
                        >
                          {item.icon}
                        </span>
                        {item.badge && (
                          <span data-slot="unread-dot" className="absolute top-1.5 right-1.5 w-2 h-2 bg-[#D10043] rounded-full border-2 border-[#0f172a]" />
                        )}
                      </button>

                      {/* Tooltip */}
                      <div className="absolute left-[calc(100%+12px)] top-1/2 -translate-y-1/2 px-3 py-1.5 bg-slate-900 text-white text-xs font-semibold rounded-xl shadow-xl whitespace-nowrap opacity-0 group-hover:opacity-100 transition-opacity duration-150 pointer-events-none z-50 flex items-center gap-2 border border-slate-700/80">
                        <span>{item.label}</span>
                        {item.badge && (
                          <span className="bg-[#D10043] text-white text-[10px] px-1.5 py-0.5 rounded-full font-semibold uppercase tracking-wider">
                            {item.badge}
                          </span>
                        )}
                        <div className="absolute right-full top-1/2 -translate-y-1/2 border-4 border-transparent border-r-slate-900" />
                      </div>
                    </div>
                  );
                })}
              </nav>
            </div>
          ))}

          {/* Mobile Notifications inside Sidebar (< md) so mobile Header stays clean */}
          {isSidebarOpen && (isCandidateRole || isHR || isAdminRole) && (
            <div className="md:hidden space-y-1.5">
              <div className="px-2.5 pt-1 pb-1">
                <p data-slot="section-label" className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                  ALERTS
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsMobileNotifsOpen((prev) => !prev)}
                data-slot="nav-item"
                data-active={isMobileNotifsOpen ? 'true' : undefined}
                className="w-full flex items-center justify-between px-2.5 py-2 rounded-xl transition-all duration-150 cursor-pointer"
              >
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <span data-slot="nav-icon" className="shrink-0">
                    <Bell size={18} />
                  </span>
                  <span data-slot="nav-label" className="text-[13.5px] tracking-tight leading-snug break-words">
                    Notifications
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {unreadCount > 0 && (
                    <>
                      <span data-slot="unread-dot" className="w-2 h-2 rounded-full animate-pulse" aria-label="Unread notifications" />
                      <span data-slot="nav-badge" className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full">
                        {unreadCount > 99 ? '99+' : unreadCount}
                      </span>
                    </>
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
                              {!notif.read && <span className="w-1.5 h-1.5 rounded-full bg-rose-400 shrink-0 mt-1" />}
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

        {/* FOOTER SECTION */}
        <div data-slot="sidebar-footer" className="p-3 border-t border-slate-800/80 shrink-0">
          {isSidebarOpen ? (
            <div data-slot="footer-card" className="rounded-xl p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2 px-0.5">
                <div className="flex items-center gap-2 min-w-0">
                  <div data-slot="footer-dot" className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                  <span data-slot="footer-title" className="text-xs font-semibold leading-snug break-words">
                    {isHR ? 'Recruitment Workspace' : isAdminRole ? 'Admin Control Center' : isCandidateRole ? 'Candidate Portal' : 'Recruitment System'}
                  </span>
                </div>
                <span data-slot="footer-badge" className="text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-md border shrink-0">
                  {isHR ? 'HR' : isAdminRole ? 'ADMIN' : isCandidateRole ? 'CAREERS' : 'ONLINE'}
                </span>
              </div>
              <div data-slot="footer-separator" className="pt-2 border-t space-y-1.5">
                <button
                  type="button"
                  onClick={() => {
                    navigate(settingsPath);
                    if (window.innerWidth < 768) dispatch(closeSidebar());
                  }}
                  data-slot="footer-action"
                  className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer group"
                  title="Account Settings"
                >
                  <span className="flex items-center space-x-2.5">
                    <Settings size={14} className="opacity-80 group-hover:rotate-45 transition-transform duration-300" />
                    <span>Account Settings</span>
                  </span>
                </button>

                <button
                  type="button"
                  onClick={handleLogout}
                  data-slot="sign-out"
                  className="w-full flex items-center justify-center space-x-2 py-2 px-3 rounded-xl text-xs font-semibold cursor-pointer active:scale-98"
                  title="Secure Sign Out"
                >
                  <LogOut size={14} />
                  <span>Sign Out</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center space-y-2 py-1">
              {/* Collapsed Settings Shortcut */}
              <div className="relative group">
                <button
                  type="button"
                  onClick={() => navigate(settingsPath)}
                  data-slot="footer-action"
                  className="w-10 h-10 flex items-center justify-center rounded-xl transition-all cursor-pointer"
                  aria-label="Settings"
                >
                  <Settings size={17} />
                </button>
                <div className="absolute left-[calc(100%+12px)] top-1/2 -translate-y-1/2 px-2.5 py-1.5 bg-slate-900 text-white text-xs font-semibold rounded-lg shadow-xl whitespace-nowrap opacity-0 group-hover:opacity-100 transition-opacity duration-150 pointer-events-none z-50 border border-slate-700/80">
                  Account Settings
                  <div className="absolute right-full top-1/2 -translate-y-1/2 border-4 border-transparent border-r-slate-900" />
                </div>
              </div>

              {/* Collapsed Sign Out Shortcut */}
              <div className="relative group">
                <button
                  type="button"
                  onClick={handleLogout}
                  data-slot="sign-out"
                  className="w-10 h-10 flex items-center justify-center rounded-xl transition-all cursor-pointer"
                  aria-label="Sign Out"
                >
                  <LogOut size={17} />
                </button>
                <div className="absolute left-[calc(100%+12px)] top-1/2 -translate-y-1/2 px-2.5 py-1.5 bg-slate-900 text-white text-xs font-semibold rounded-lg shadow-xl whitespace-nowrap opacity-0 group-hover:opacity-100 transition-opacity duration-150 pointer-events-none z-50 border border-slate-700/80">
                  Sign Out
                  <div className="absolute right-full top-1/2 -translate-y-1/2 border-4 border-transparent border-r-slate-900" />
                </div>
              </div>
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
    </>
  );
};

export default Sidebar;
