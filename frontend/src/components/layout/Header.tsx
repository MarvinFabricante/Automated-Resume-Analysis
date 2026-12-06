import React, { useState, useRef, useEffect } from 'react';
import { useNavigate, useLocation } from '@/utils/navigation';
import {
  ChevronDown, LayoutDashboard, Users, Database, ShieldCheck, LogOut,
  Settings, Menu, X, FileText, Search, User, Building2, Info, Briefcase, LogIn, UserPlus,
  Bell, Clock, CheckCircle2, AlertCircle, MessageSquare, ChevronRight,
  TrendingUp, Zap, Radio, Edit3, Calendar, Home, Scale,
  PanelLeft, PanelLeftClose, Maximize2, ChevronUp, FolderArchive, Sliders, FileUp
} from 'lucide-react';
import NotificationDropdown from './NotificationDropdown';
import NotificationDetailModal from '../modals/shared/NotificationDetailModal';
import { NotificationItem } from '../../types';
import notificationService from '../../services/notificationService';
import chatService from '../../services/chatService';
import profileService from '../../services/profileService';
import { useSelector, useDispatch } from 'react-redux';
import toast from 'react-hot-toast';
import { logout as logoutAction, updateProfileImage } from '../../redux/slices/authSlice';
import {
  setNotifications,
  addNotification,
  markNotificationRead,
  markAllRead as markAllReadAction,
  setUnreadMessagesCount,
  incrementUnreadMessagesCount,
} from '../../redux/slices/notificationSlice';
import { closeSidebar, toggleSidebar } from '../../redux/slices/uiSlice';
import { WS_BASE_URL } from '../../services/api';
import {
  formatRawNotification,
  isMessageNotification,
  getMessagesPathForRole,
  extractMessageSenderHint,
  stripSenderPrefix,
} from '../../utils/notificationUtils';
import logo from '../../assets/logo.png';
import { RootState } from '../../redux/store';
import { apiSlice } from '../../redux/api/apiSlice';
import { emitRealtimeUpdate, getTagsForRealtimeEvent, subscribeAtsUpdates } from '../../utils/realtimeSync';
import { clearAllAuthSessions, performUserLogout } from '../../utils/token';
import UniversalSearch from '../common/UniversalSearch';
import SignOutConfirmModal from '../common/SignOutConfirmModal';
import { buildCleanTextPreview } from '../../utils/textPreview';

const BRAND_RED = "#D60041";

const seenNotificationIds = new Set<string>();
let initializedNotificationSession: string | null = null;

const Header: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [isAccessPortalOpen, setIsAccessPortalOpen] = useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isMobileNotifsOpen, setIsMobileNotifsOpen] = useState(false);
  const [isMobileSearchOpen, setIsMobileSearchOpen] = useState(false);
  const [isSignOutConfirmOpen, setIsSignOutConfirmOpen] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [selectedMobileNotif, setSelectedMobileNotif] = useState<NotificationItem | null>(null);
  const [notifReturnTarget, setNotifReturnTarget] = useState<'dropdown' | 'mobile' | null>(null);
  const [mobileExpandedIds, setMobileExpandedIds] = useState<Record<string | number, boolean>>({});

  const toggleMobileExpand = (id: string | number) => {
    setMobileExpandedIds(prev => ({ ...prev, [id]: !prev[id] }));
  };

  const [pulse, setPulse] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const accessPortalBtnRef = useRef<HTMLButtonElement>(null);
  const accessPortalMenuRef = useRef<HTMLDivElement>(null);
  const notificationsRef = useRef<HTMLDivElement>(null);
  const mobileMenuRef = useRef<HTMLDivElement>(null);
  const hamburgerBtnRef = useRef<HTMLButtonElement>(null);
  const prevViewportWidthRef = useRef<number>(
    typeof window !== 'undefined' ? window.innerWidth : 1280
  );

  const closeAllHeaderPopovers = React.useCallback(() => {
    setIsProfileOpen(false);
    setIsAccessPortalOpen(false);
    setIsNotificationsOpen(false);
    setIsMobileMenuOpen(false);
    setIsMobileNotifsOpen(false);
    setIsMobileSearchOpen(false);
  }, []);

  const dispatch = useDispatch();
  const { user: userEmail, role: userRole, profileImageUrl } = useSelector((state: RootState) => state.auth);
  const { notifications, unreadCount, unreadMessagesCount } = useSelector((state: RootState) => state.notifications);
  const { isSidebarOpen } = useSelector((state: RootState) => state.ui);

  const normRole = (userRole || '').toUpperCase();
  const isCandidateRole = normRole === 'CANDIDATE';
  const isHRRole = normRole === 'HR';
  const isAdminRole = normRole === 'ADMIN';
  const isGuest = normRole === 'GUEST' || !userRole || userRole === 'Guest';

  const syncUnreadMessagesCount = React.useCallback(async () => {
    if (isGuest || !(isAdminRole || isHRRole || isCandidateRole)) return;
    const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    if (!token) return;
    try {
      const res = await chatService.getContacts(token, '');
      const list = res?.data?.users || [];
      const total = list.reduce((acc: number, c: any) => acc + (c?.unread_count || 0), 0);
      dispatch(setUnreadMessagesCount(total));
    } catch {
      // Ignore background unread count errors
    }
  }, [dispatch, isGuest, isAdminRole, isHRRole, isCandidateRole]);

  const handleMarkOneRead = React.useCallback(async (notif: NotificationItem) => {
    if (!notif || notif.read) return;
    dispatch(markNotificationRead(notif.id));
    if (!isGuest && notif.id !== undefined && notif.id !== null) {
      try {
        await notificationService.markAsRead(notif.id);
      } catch (err) {
        console.error("Failed to mark notification as read:", err);
      }
    }
  }, [dispatch, isGuest]);

  const handleOpenNotificationDetail = React.useCallback(
    (notif: NotificationItem, source: 'dropdown' | 'mobile' | null = 'dropdown') => {
      if (!notif) return;
      if (!notif.read) {
        handleMarkOneRead(notif);
      }
      setNotifReturnTarget(source);
      setIsNotificationsOpen(false);
      setIsMobileNotifsOpen(false);
      setIsMobileMenuOpen(false);
      setSelectedMobileNotif({ ...notif, read: true });
    },
    [handleMarkOneRead]
  );

  const handleReturnToNotifications = React.useCallback(() => {
    setSelectedMobileNotif(null);
    if (notifReturnTarget === 'mobile') {
      setIsMobileMenuOpen(true);
      setIsMobileNotifsOpen(true);
    } else {
      setIsNotificationsOpen(true);
    }
  }, [notifReturnTarget]);

  const handleNotificationClick = React.useCallback(
    (notif: NotificationItem, source: 'dropdown' | 'mobile' | null = 'dropdown') => {
      if (!notif) return;
      if (!notif.read) {
        handleMarkOneRead(notif);
      }
      setIsNotificationsOpen(false);
      setIsMobileNotifsOpen(false);
      setIsMobileMenuOpen(false);

      if (isMessageNotification(notif)) {
        const basePath = getMessagesPathForRole(userRole, location.pathname);
        const senderHint = extractMessageSenderHint(notif);
        const targetUrl = senderHint
          ? `${basePath}?sender=${encodeURIComponent(senderHint)}`
          : basePath;
        navigate(targetUrl);
        return;
      }

      setNotifReturnTarget(source);
      setSelectedMobileNotif({ ...notif, read: true });
    },
    [handleMarkOneRead, userRole, location.pathname, navigate]
  );

  const showNotificationPopup = React.useCallback((notif: NotificationItem) => {
    const idKey = String(notif.id);
    if (seenNotificationIds.has(idKey)) return;
    seenNotificationIds.add(idKey);

    const isMsg = isMessageNotification(notif);
    const toastBodyRaw = stripSenderPrefix(notif.desc || notif.message || '');
    const { preview: toastBodyPreview } = buildCleanTextPreview(toastBodyRaw, 100);
    toast.custom(
      (t) => (
        <div
          onClick={() => {
            toast.dismiss(t.id);
            handleNotificationClick(notif);
          }}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              toast.dismiss(t.id);
              handleNotificationClick(notif);
            }
          }}
          className={`${t.visible ? 'animate-in fade-in slide-in-from-top-3 duration-200' : 'opacity-0'} pointer-events-auto w-full max-w-sm bg-white border border-rose-200/90 shadow-xl rounded-2xl p-3.5 cursor-pointer hover:border-[#D60041]/50 transition-all flex items-start gap-3`}
        >
          <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border border-black/5 ${notif.bgColor || 'bg-rose-50'} ${notif.textColor || 'text-[#D60041]'}`}>
            {isMsg ? <MessageSquare size={17} /> : <Bell size={17} />}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-[#D60041]">
                {notif.tag || (isMsg ? 'New Message' : 'New Notification')}
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  toast.dismiss(t.id);
                }}
                aria-label="Dismiss notification"
                className="p-0.5 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X size={14} />
              </button>
            </div>
            <p className="text-xs font-semibold text-slate-900 leading-snug break-words mt-0.5">{notif.title || 'Notification'}</p>
            {toastBodyPreview && (
              <p className="text-[11px] text-slate-600 mt-0.5 leading-relaxed break-words">{toastBodyPreview}</p>
            )}
            <p className="text-[11px] font-semibold text-[#D60041] mt-1.5 flex items-center gap-1">
              <span>{isMsg ? 'Click to open message' : 'See full details'}</span>
              <ChevronRight size={11} />
            </p>
          </div>
        </div>
      ),
      {
        id: `notif-popup-${idKey}`,
        duration: 6000,
        position: 'top-right',
      }
    );
  }, [handleNotificationClick]);

  useEffect(() => {
    // Only auto-close on mobile screens (< 768px). Tablet and desktop stay expanded.
    if (window.innerWidth < 768) {
      dispatch(closeSidebar());
    }
  }, [dispatch]);

  useEffect(() => {
    syncUnreadMessagesCount();
  }, [syncUnreadMessagesCount, location.pathname]);

  useEffect(() => {
    if (isGuest) {
      seenNotificationIds.clear();
      initializedNotificationSession = null;
      dispatch(setUnreadMessagesCount(0));
      return;
    }

    let ws: WebSocket | null = null;
    const sessionKey = `${normRole}:${(userEmail || '').toLowerCase()}`;

    const fetchNotifications = async () => {
      if (!(isAdminRole || isHRRole || isCandidateRole)) return;
      try {
        const res = await notificationService.getNotifications(userRole, userEmail || '');
        const formatted = (res.data || []).map((n: any) => formatRawNotification(n, userRole));

        if (initializedNotificationSession === sessionKey) {
          for (const item of formatted) {
            if (!item.read && !seenNotificationIds.has(String(item.id))) {
              showNotificationPopup(item);
            } else {
              seenNotificationIds.add(String(item.id));
            }
          }
        } else {
          formatted.forEach((item: NotificationItem) => seenNotificationIds.add(String(item.id)));
          initializedNotificationSession = sessionKey;
        }

        dispatch(setNotifications(formatted));
      } catch (err) {
        console.error("Failed to fetch notifications:", err);
      }
    };

    fetchNotifications();

    let isMounted = true;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let pingTimer: ReturnType<typeof setInterval> | null = null;
    const clearPingTimer = () => {
      if (pingTimer) {
        clearInterval(pingTimer);
        pingTimer = null;
      }
    };
    const unsubscribeAts = subscribeAtsUpdates((eventType) => {
      dispatch(apiSlice.util.invalidateTags(getTagsForRealtimeEvent(eventType) as any));
    });

    const connectNotificationsWs = () => {
      if (!isMounted || !(isAdminRole || isHRRole || isCandidateRole)) return;
      const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
      const wsUrl = token
        ? `${WS_BASE_URL}/notifications/ws?token=${encodeURIComponent(token)}`
        : `${WS_BASE_URL}/notifications/ws?role=${userRole}&email=${userEmail}`;
      ws = new WebSocket(wsUrl);
      ws.onopen = () => {
        clearPingTimer();
        pingTimer = setInterval(() => {
          if (ws && ws.readyState === WebSocket.OPEN) {
            try {
              ws.send('ping');
            } catch {
              // ignore transient send error
            }
          }
        }, 25000);
      };
      ws.onmessage = (event) => {
        try {
          if (event.data === 'pong') return;
          const n = JSON.parse(event.data);
          if (n?.type === 'pong') return;
          const formattedNewNotif = formatRawNotification(n, userRole);

          dispatch(addNotification(formattedNewNotif));
          dispatch(apiSlice.util.invalidateTags(getTagsForRealtimeEvent(n.type) as any));
          emitRealtimeUpdate(n);
          if (isMessageNotification(formattedNewNotif)) {
            dispatch(incrementUnreadMessagesCount());
            syncUnreadMessagesCount();
          }
          showNotificationPopup(formattedNewNotif);
          setPulse(true);
          setTimeout(() => setPulse(false), 2000);
        } catch (err) { console.error("Error processing websocket message:", err); }
      };
      ws.onclose = () => {
        clearPingTimer();
        if (isMounted) {
          reconnectTimer = setTimeout(connectNotificationsWs, 3000);
        }
      };
    };

    connectNotificationsWs();

    return () => {
      isMounted = false;
      unsubscribeAts();
      clearPingTimer();
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (ws) {
        ws.onclose = null;
        if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
          ws.close();
        }
      }
    };
  }, [userRole, normRole, userEmail, dispatch, isGuest, isAdminRole, isHRRole, isCandidateRole, showNotificationPopup, syncUnreadMessagesCount]);

  // Sync profile image from database on mount
  useEffect(() => {
    const syncProfileImage = async () => {
      const userId = localStorage.getItem('user_id');
      if (!userId || isGuest) return;

      try {
        const response = await profileService.getProfile(userRole, userId);
        const data = response.data;
        if (data.profile_image_url && data.profile_image_url !== profileImageUrl) {
          dispatch(updateProfileImage(data.profile_image_url));
        }
      } catch (err) {
        console.error("Failed to sync profile image from database:", err);
      }
    };

    syncProfileImage();
  }, [isAdminRole, isHRRole, isGuest, userRole, profileImageUrl, dispatch]);

  const handleMarkAllRead = async () => {
    if (!isGuest && userEmail) {
      try { await notificationService.markAllRead(userRole, userEmail); }
      catch (err) { console.error("Failed to mark all read:", err); }
    }
    dispatch(markAllReadAction());
  };

  const isCandidateRoute = location.pathname.startsWith('/candidate');

  const isApplicationPage =
    !isCandidateRoute && (
      location.pathname.includes('/job-details/') ||
      location.pathname.includes('/apply/') ||
      location.pathname.includes('/smart-upload') ||
      location.pathname.includes('/preview-and-verify/') ||
      location.pathname.includes('/applicationform/') ||
      location.pathname.includes('/submissionsuccess/')
    );

  const isPublicSitePage =
    location.pathname === '/' ||
    location.pathname === '/aboutpage' ||
    location.pathname === '/aboutpage/' ||
    location.pathname === '/careerspage' ||
    location.pathname === '/careerspage/';

  const isHRPage = location.pathname.startsWith('/hr');
  const hasSidebar = !isGuest && !isPublicSitePage && !isApplicationPage;

  const handleLogout = () => {
    setIsProfileOpen(false);
    setIsMobileMenuOpen(false);
    setIsSignOutConfirmOpen(true);
  };

  const handleConfirmLogout = async () => {
    setIsSigningOut(true);
    dispatch(apiSlice.util.resetApiState());
    dispatch(logoutAction());
    await performUserLogout();
  };

  // Close menus on route navigation
  useEffect(() => {
    setIsMobileMenuOpen(false);
    setIsProfileOpen(false);
    setIsAccessPortalOpen(false);
    setIsNotificationsOpen(false);
    setIsMobileNotifsOpen(false);
    setIsMobileSearchOpen(false);
  }, [location.pathname]);

  // Handle escape key, shortcut Ctrl+B, and window resize
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Toggle sidebar shortcut Ctrl+B / Cmd+B
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
        if (hasSidebar) {
          e.preventDefault();
          dispatch(toggleSidebar());
        }
      }

      if (e.key === 'Escape') {
        const wasAccessPortalOpen = Boolean(accessPortalMenuRef.current);
        setIsMobileMenuOpen(false);
        setIsProfileOpen(false);
        setIsAccessPortalOpen(false);
        setIsNotificationsOpen(false);
        setIsMobileNotifsOpen(false);
        setIsMobileSearchOpen(false);
        if (wasAccessPortalOpen) {
          accessPortalBtnRef.current?.focus();
        }
        if (window.innerWidth < 768) {
          dispatch(closeSidebar());
        }
      }
    };
    const handleResize = () => {
      const nextWidth = window.innerWidth;
      const prevWidth = prevViewportWidthRef.current;
      prevViewportWidthRef.current = nextWidth;

      if (nextWidth >= 1024) {
        setIsMobileMenuOpen(false);
        setIsMobileSearchOpen(false);
      }
      // Auto-close sidebar drawer when resizing down across the mobile breakpoint
      // so an open desktop sidebar never abruptly covers a mobile viewport.
      if (prevWidth >= 768 && nextWidth < 768) {
        dispatch(closeSidebar());
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleResize);
    };
  }, [hasSidebar, dispatch]);

  // Handle click/tap outside to close dropdowns and mobile menu
  useEffect(() => {
    const handleClickOutside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (target instanceof Element && target.closest('[data-notification-drawer="true"]')) {
        return;
      }
      if (dropdownRef.current && !dropdownRef.current.contains(target)) {
        setIsProfileOpen(false);
        setIsAccessPortalOpen(false);
      }
      if (notificationsRef.current && !notificationsRef.current.contains(target)) setIsNotificationsOpen(false);
      if (
        isMobileMenuOpen &&
        mobileMenuRef.current &&
        !mobileMenuRef.current.contains(target) &&
        hamburgerBtnRef.current &&
        !hamburgerBtnRef.current.contains(target)
      ) {
        setIsMobileMenuOpen(false);
      }
    };
    document.addEventListener("pointerdown", handleClickOutside);
    return () => document.removeEventListener("pointerdown", handleClickOutside);
  }, [isMobileMenuOpen]);

  const getNavItems = () => {
    if (isGuest) return [
      { label: 'Home', path: '/', icon: <Home size={18} /> },
      { label: 'About', path: '/aboutpage', icon: <Info size={18} /> },
      { label: 'Careers', path: '/careerspage', icon: <Briefcase size={18} /> },
    ];
    if (isAdminRole) return [
      { label: 'Dashboard', path: '/admin/dashboard', icon: <LayoutDashboard size={18} /> },
      { label: 'User Directory', path: '/admin/users', icon: <Users size={18} /> },
      { label: 'Job Oversight', path: '/admin/jobmanagement', icon: <Briefcase size={18} /> },
      { label: 'System Config', path: '/admin/system-config', icon: <Sliders size={18} /> },
      { label: 'Messages', path: '/admin/messages', icon: <MessageSquare size={18} />, isMessages: true },
    ];
    if (isHRRole || isHRPage) return [
      { label: 'Dashboard', path: '/hr/dashboard', icon: <LayoutDashboard size={18} /> },
      { label: 'Job Postings', path: '/hr/jobs', icon: <Briefcase size={18} /> },
      { label: 'Applicants', path: '/hr/applicants', icon: <Users size={18} /> },
      { label: 'Screening', path: '/hr/screeningportal', icon: <User size={18} /> },
      { label: 'Import Resumes', path: '/hr/physical-resumes', icon: <FolderArchive size={18} /> },
      { label: 'Interview Scheduling', path: '/hr/scheduling', icon: <Calendar size={18} /> },
      { label: 'Candidate Comparison', path: '/hr/comparecandidates', icon: <Scale size={18} /> },
      { label: 'Messages', path: '/hr/messages', icon: <MessageSquare size={18} />, isMessages: true },
    ];
    if (isCandidateRole) return [
      { label: 'Dashboard', path: '/candidate/dashboard', icon: <LayoutDashboard size={18} /> },
      { label: 'Open Positions', path: '/candidate/findjobs', icon: <Briefcase size={18} /> },
      { label: 'Apply Now', path: '/candidate/apply', icon: <FileUp size={18} /> },
      { label: 'Application Tracking', path: '/candidate/applicationtracking', icon: <FileText size={18} /> },
      { label: 'Messages', path: '/candidate/messages', icon: <MessageSquare size={18} />, isMessages: true },
    ];
    return [
      { label: 'Home', path: '/', icon: <Home size={18} /> },
      { label: 'About', path: '/aboutpage', icon: <Info size={18} /> },
      { label: 'Careers', path: '/careerspage', icon: <Briefcase size={18} /> },
    ];
  };

  const navItems = getNavItems();
  const compactRoleLabel = isAdminRole
    ? 'Administrator'
    : isHRRole || isHRPage
      ? 'HR Staff'
      : isCandidateRole
        ? 'Candidate'
        : userRole || 'Account';

  return (
    <>
      <header className="main-header w-full bg-white/95 backdrop-blur-md border-b border-slate-200/90 px-3 sm:px-5 lg:px-6 xl:px-8 h-[64px] md:h-[73px] flex items-center sticky top-0 z-50 font-sans shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-colors duration-200">
        <div className={`w-full ${hasSidebar ? 'max-w-none' : 'max-w-[1400px] mx-auto'} flex items-center justify-between gap-2 sm:gap-3 lg:gap-4 min-w-0`}>

          {/* LEFT: Navigation Trigger + Responsive Brand Identity */}
          <div className="flex items-center gap-2 sm:gap-2.5 lg:gap-3 min-w-0 flex-1 lg:flex-initial">
            {/* Mobile Drawer Trigger (< 768px when Sidebar is present) or Mobile Menu Trigger (< 1024px when no Sidebar) */}
            {hasSidebar ? (
              <button
                type="button"
                onClick={() => {
                  closeAllHeaderPopovers();
                  dispatch(toggleSidebar());
                }}
                className={`md:hidden w-10 h-10 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl transition-all duration-200 active:scale-95 border cursor-pointer touch-manipulation shrink-0 ${isSidebarOpen
                  ? 'bg-rose-50 text-[#D60041] border-rose-200'
                  : 'bg-white text-slate-700 border-slate-200/90 hover:bg-slate-50 hover:border-slate-300'
                  }`}
                title={isSidebarOpen ? 'Close navigation menu' : 'Open navigation menu'}
                aria-label={isSidebarOpen ? 'Close navigation menu' : 'Open navigation menu'}
                aria-expanded={isSidebarOpen}
              >
                {isSidebarOpen ? (
                  <X size={19} className="transition-transform duration-200" />
                ) : (
                  <Menu size={19} className="transition-transform duration-200" />
                )}
              </button>
            ) : (
              <button
                ref={hamburgerBtnRef}
                type="button"
                className={`lg:hidden relative w-10 h-10 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl border transition-all active:scale-95 cursor-pointer touch-manipulation shrink-0 ${isMobileMenuOpen
                  ? 'bg-rose-50 text-[#D60041] border-rose-200'
                  : 'bg-white text-slate-700 border-slate-200/90 hover:bg-slate-50 hover:border-slate-300'
                  }`}
                onClick={() => {
                  const next = !isMobileMenuOpen;
                  closeAllHeaderPopovers();
                  setIsMobileMenuOpen(next);
                }}
                aria-label={isMobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
                aria-expanded={isMobileMenuOpen}
              >
                {isMobileMenuOpen ? (
                  <X size={19} className="transition-transform duration-200" />
                ) : (
                  <Menu size={19} className="transition-transform duration-200" />
                )}
              </button>
            )}

            <button
              type="button"
              className="flex items-center gap-2 sm:gap-2.5 min-h-[40px] min-w-0 py-1 text-left bg-transparent border-0 cursor-pointer group touch-manipulation"
              onClick={() => {
                closeAllHeaderPopovers();
                navigate(
                  isGuest
                    ? '/'
                    : isAdminRole
                      ? '/admin/dashboard'
                      : isHRRole || isHRPage
                        ? '/hr/dashboard'
                        : '/candidate/dashboard'
                );
              }}
            >
              <div className={`w-8 h-8 sm:w-9 sm:h-9 rounded-xl flex items-center justify-center overflow-hidden transition-all duration-300 shrink-0 ${!isGuest && 'group-hover:shadow-[0_0_15px_rgba(209,0,67,0.28)]'}`}>
                <img src={(logo as any)?.src || logo} alt="Mariwasa Logo" className="w-full h-full object-contain" />
              </div>

              <div className="min-w-0">
                {isPublicSitePage ? (
                  <>
                    <h1 className="text-sm sm:text-[15px] font-bold tracking-tight text-slate-950 leading-tight whitespace-nowrap">
                      Mariwasa
                    </h1>
                    <p className="text-[10px] font-semibold tracking-wide mt-0.5 text-slate-500 leading-tight whitespace-nowrap">
                      Siam Ceramics Inc.
                    </p>
                  </>
                ) : isAdminRole ? (
                  <>
                    <h1 className="text-sm sm:text-[15px] font-bold tracking-tight text-slate-950 leading-tight whitespace-nowrap">
                      <span className="sm:hidden">Mariwasa</span>
                      <span className="hidden sm:inline xl:hidden">Mariwasa Recruitment</span>
                      <span className="hidden xl:inline">Mariwasa Recruitment Admin Portal</span>
                    </h1>
                    <p className="xl:hidden text-[10px] font-semibold tracking-wide mt-0.5 text-[#D60041] leading-tight whitespace-nowrap">
                      Admin Portal
                    </p>
                  </>
                ) : isHRRole ? (
                  <>
                    <h1 className="text-sm sm:text-[15px] font-bold tracking-tight text-slate-950 leading-tight whitespace-nowrap">
                      <span className="sm:hidden">Mariwasa</span>
                      <span className="hidden sm:inline xl:hidden">Mariwasa Recruitment</span>
                      <span className="hidden xl:inline">Mariwasa Recruitment HR Portal</span>
                    </h1>
                    <p className="xl:hidden text-[10px] font-semibold tracking-wide mt-0.5 text-[#D60041] leading-tight whitespace-nowrap">
                      HR Portal
                    </p>
                  </>
                ) : (
                  <>
                    <h1 className="text-sm sm:text-[15px] font-bold tracking-tight text-slate-950 leading-tight whitespace-nowrap">
                      <span className="sm:hidden">Mariwasa</span>
                      <span className="hidden sm:inline">Mariwasa Recruitment</span>
                    </h1>
                    <p className={`text-[10px] font-semibold tracking-wide mt-0.5 leading-tight whitespace-nowrap ${isGuest ? 'text-slate-500' : 'text-[#D60041]'}`}>
                      {isGuest ? 'Siam Ceramics Inc.' : 'Careers Portal'}
                    </p>
                  </>
                )}
              </div>
            </button>
          </div>

          <div className={`hidden lg:flex flex-1 min-w-0 items-center ${(isGuest || isPublicSitePage) || isApplicationPage ? 'justify-end pr-6' : 'justify-center'}`}>
            {(isCandidateRole || isCandidateRoute || isApplicationPage || isHRRole || isAdminRole || location.pathname.startsWith('/hr')) && (
              <UniversalSearch className="w-full max-w-[440px] xl:max-w-[500px] mx-3 xl:mx-6" />
            )}

            {!isApplicationPage && (isGuest || isPublicSitePage) && (
              <nav className="desktop-nav flex items-center space-x-1 bg-slate-50/90 p-1 rounded-xl border border-slate-200/90">
                {navItems.map((item, index) => {
                  const isActive = location.pathname === item.path;
                  return (
                    <button
                      key={index}
                      type="button"
                      onClick={() => navigate(item.path)}
                      className={`desktop-nav-item min-h-[40px] px-4 py-2 rounded-lg flex items-center space-x-2 transition-all duration-200 group cursor-pointer touch-manipulation ${isActive
                        ? 'active-nav-item bg-white text-[#D60041] shadow-2xs font-semibold ring-1 ring-slate-200/80'
                        : 'text-slate-600 hover:bg-white/70 hover:text-slate-900 font-medium'
                        }`}
                    >
                      <span className={`transition-colors duration-200 ${isActive ? 'text-[#D60041]' : 'text-slate-400 group-hover:text-slate-600'}`}>
                        {item.icon}
                      </span>
                      <span className="text-sm tracking-tight whitespace-nowrap">{item.label}</span>
                    </button>
                  );
                })}
              </nav>
            )}
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 lg:gap-2.5 relative shrink-0" ref={dropdownRef}>

            {isGuest ? (
              <>
                {/* Mobile Guest Direct Sign In Action (< 640px) */}
                <button
                  type="button"
                  onClick={() => {
                    closeAllHeaderPopovers();
                    navigate('/login');
                  }}
                  className="sm:hidden inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-xl bg-[#D60041] hover:bg-[#b50037] text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer touch-manipulation whitespace-nowrap"
                >
                  <LogIn size={14} className="shrink-0" />
                  <span>Sign In</span>
                </button>

                {/* Tablet / Desktop Guest Access Portal Menu (>= 640px) */}
                <div className="hidden sm:block relative">
                  <button
                    ref={accessPortalBtnRef}
                    type="button"
                    onClick={() => {
                      const next = !isAccessPortalOpen;
                      closeAllHeaderPopovers();
                      setIsAccessPortalOpen(next);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'ArrowDown') {
                        e.preventDefault();
                        closeAllHeaderPopovers();
                        setIsAccessPortalOpen(true);
                        requestAnimationFrame(() => {
                          const firstItem = accessPortalMenuRef.current?.querySelector<HTMLElement>('[role="menuitem"]');
                          firstItem?.focus();
                        });
                      }
                    }}
                    aria-haspopup="menu"
                    aria-expanded={isAccessPortalOpen}
                    aria-controls="access-portal-menu"
                    className="flex items-center space-x-2 bg-[#D60041] text-white px-4 sm:px-5 lg:px-6 min-h-[42px] py-2 sm:py-2.5 rounded-full text-xs sm:text-sm font-bold hover:bg-[#b50037] transition-all shadow-md shadow-pink-200 cursor-pointer touch-manipulation select-none whitespace-nowrap"
                  >
                    <span>Access Portal</span>
                    <ChevronDown size={16} className={`transition-transform duration-300 ${isAccessPortalOpen ? 'rotate-180' : ''}`} />
                  </button>
                  {isAccessPortalOpen && (
                    <div
                      ref={accessPortalMenuRef}
                      id="access-portal-menu"
                      role="menu"
                      onKeyDown={(e) => {
                        const items = Array.from(
                          accessPortalMenuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') || []
                        );
                        if (items.length === 0) return;
                        const idx = items.indexOf(document.activeElement as HTMLElement);
                        if (e.key === 'ArrowDown') {
                          e.preventDefault();
                          items[(idx + 1) % items.length]?.focus();
                        } else if (e.key === 'ArrowUp') {
                          e.preventDefault();
                          items[(idx - 1 + items.length) % items.length]?.focus();
                        } else if (e.key === 'Home') {
                          e.preventDefault();
                          items[0]?.focus();
                        } else if (e.key === 'End') {
                          e.preventDefault();
                          items[items.length - 1]?.focus();
                        }
                      }}
                      className="desktop-dropdown pointer-events-auto absolute right-0 top-[calc(100%+10px)] w-64 max-w-[calc(100vw-2rem)] bg-white border border-slate-200/90 rounded-2xl shadow-xl py-2.5 z-[60] animate-in fade-in slide-in-from-top-2 duration-150"
                    >
                      <div className="px-4 py-2 mb-1 border-b border-slate-100">
                        <p className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">Select Portal</p>
                      </div>
                      <div className="px-1.5 space-y-0.5">
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setIsAccessPortalOpen(false);
                            navigate('/login');
                          }}
                          className="w-full min-h-[42px] flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold text-slate-700 hover:bg-rose-50 hover:text-[#D60041] transition-colors cursor-pointer touch-manipulation"
                        >
                          <LogIn size={17} className="text-slate-400 shrink-0" />
                          <span>Login to Account</span>
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setIsAccessPortalOpen(false);
                            navigate('/register');
                          }}
                          className="w-full min-h-[42px] flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold text-slate-700 hover:bg-rose-50 hover:text-[#D60041] transition-colors cursor-pointer touch-manipulation"
                        >
                          <UserPlus size={17} className="text-slate-400 shrink-0" />
                          <span>Register Candidate</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <>
                {/* Mobile / Tablet Universal Search Toggle (< lg) */}
                {(isCandidateRole || isCandidateRoute || isApplicationPage || isHRRole || isAdminRole || location.pathname.startsWith('/hr')) && (
                  <button
                    type="button"
                    onClick={() => {
                      const next = !isMobileSearchOpen;
                      closeAllHeaderPopovers();
                      if (window.innerWidth < 768) dispatch(closeSidebar());
                      setIsMobileSearchOpen(next);
                    }}
                    className={`flex lg:hidden w-9 h-9 sm:w-10 sm:h-10 min-w-[36px] min-h-[36px] sm:min-w-[40px] sm:min-h-[40px] rounded-xl items-center justify-center transition-all duration-200 border cursor-pointer touch-manipulation shrink-0 ${isMobileSearchOpen
                      ? 'bg-slate-900 border-slate-900 text-white shadow-sm'
                      : 'bg-white border-slate-200/90 text-slate-600 hover:bg-slate-50 hover:border-slate-300 hover:text-slate-900'
                      }`}
                    title="Search"
                    aria-label="Toggle search"
                    aria-expanded={isMobileSearchOpen}
                  >
                    {isMobileSearchOpen ? <X size={16} /> : <Search size={16} />}
                  </button>
                )}

                {/* Nav Bar Messages Button with Unread Count Badge (hidden on < sm when Sidebar shows Messages with badge) */}
                {(isCandidateRole || isHRRole || isAdminRole || isHRPage) && (
                  <button
                    type="button"
                    onClick={() => {
                      closeAllHeaderPopovers();
                      navigate(getMessagesPathForRole(userRole, location.pathname));
                    }}
                    className={`relative desktop-icon-btn w-9 h-9 sm:w-10 sm:h-10 min-w-[36px] min-h-[36px] sm:min-w-[40px] sm:min-h-[40px] rounded-xl ${hasSidebar ? 'hidden sm:flex' : 'flex'} items-center justify-center transition-all duration-200 border cursor-pointer touch-manipulation shrink-0 ${location.pathname.endsWith('/messages')
                      ? 'bg-slate-900 border-slate-900 text-white shadow-sm'
                      : 'bg-white border-slate-200/90 text-slate-600 hover:bg-slate-50 hover:border-slate-300 hover:text-slate-900 active:scale-95'
                      }`}
                    title={unreadMessagesCount > 0 ? `Messages (${unreadMessagesCount} unread)` : 'Messages'}
                    aria-label="Messages"
                  >
                    <MessageSquare size={17} />
                    {unreadMessagesCount > 0 && (
                      <span
                        className="absolute -top-1.5 -right-1.5 min-w-[19px] h-[19px] px-1 bg-[#D60041] text-white text-[10px] font-bold tabular-nums rounded-full border-2 border-white flex items-center justify-center shadow-xs"
                        aria-label={`${unreadMessagesCount} unread messages`}
                      >
                        {unreadMessagesCount > 99 ? '99+' : unreadMessagesCount}
                      </span>
                    )}
                  </button>
                )}

                {/* Notifications Bell (Accessible across all screen sizes) */}
                <div className="relative shrink-0" ref={notificationsRef}>
                  <button
                    type="button"
                    onClick={() => {
                      const next = !isNotificationsOpen;
                      closeAllHeaderPopovers();
                      if (window.innerWidth < 768) dispatch(closeSidebar());
                      setIsNotificationsOpen(next);
                    }}
                    className={`desktop-icon-btn w-9 h-9 sm:w-10 sm:h-10 min-w-[36px] min-h-[36px] sm:min-w-[40px] sm:min-h-[40px] rounded-xl flex items-center justify-center transition-all duration-200 border cursor-pointer touch-manipulation ${pulse ? 'ring-4 ring-rose-100 scale-105' : ''} ${isNotificationsOpen
                      ? 'bg-slate-900 border-slate-900 shadow-sm'
                      : 'bg-white border-slate-200/90 hover:bg-slate-50 hover:border-slate-300 active:scale-95'
                      }`}
                    title={unreadCount > 0 ? `Notifications (${unreadCount} unread)` : 'Notifications'}
                    aria-label="Notifications"
                    aria-expanded={isNotificationsOpen}
                  >
                    <Bell size={17} className={`${pulse ? 'animate-bounce text-[#D60041]' : ''} ${isNotificationsOpen ? 'text-white' : 'text-slate-600'}`} />
                    {unreadCount > 0 && (
                      <span className="absolute -top-1.5 -right-1.5 min-w-[19px] h-[19px] px-1 bg-[#D60041] text-white text-[10px] font-bold tabular-nums rounded-full border-2 border-white flex items-center justify-center shadow-xs animate-in zoom-in duration-200">
                        {unreadCount > 99 ? '99+' : unreadCount}
                      </span>
                    )}
                  </button>
                  {isNotificationsOpen && (
                    <NotificationDropdown
                      userRole={userRole}
                      notifications={notifications}
                      onMarkAllRead={handleMarkAllRead}
                      onMarkOneRead={handleMarkOneRead}
                      onNotificationClick={(notif) => handleNotificationClick(notif, 'dropdown')}
                      onEnlargeNotification={(notif) => handleOpenNotificationDetail(notif, 'dropdown')}
                      onClose={() => setIsNotificationsOpen(false)}
                    />
                  )}
                </div>

                {/* Unified Responsive Profile Menu Trigger (Avatar on Mobile, Role Pill on Tablet/Small Laptop, Full Email Pill on xl+ Desktop) */}
                <button
                  type="button"
                  onClick={() => {
                    const next = !isProfileOpen;
                    closeAllHeaderPopovers();
                    if (window.innerWidth < 768) dispatch(closeSidebar());
                    setIsProfileOpen(next);
                  }}
                  aria-haspopup="menu"
                  aria-expanded={isProfileOpen}
                  className={`desktop-profile-pill h-9 w-9 sm:h-10 sm:w-10 md:w-auto md:min-h-[42px] md:min-w-[42px] flex items-center justify-center md:justify-start gap-2.5 border p-0.5 md:pl-1.5 md:pr-3.5 md:py-1.5 rounded-full cursor-pointer touch-manipulation transition-all duration-200 group shrink-0 ${isProfileOpen ? 'bg-slate-50 border-slate-300 shadow-2xs' : 'bg-white border-slate-200/90 hover:border-slate-300 hover:bg-slate-50/80'}`}
                  title="Account menu"
                  aria-label="Account menu"
                >
                  <div className={`w-8 h-8 rounded-full flex items-center justify-center border transition-all duration-200 overflow-hidden shrink-0 ${isProfileOpen ? 'bg-[#D60041] border-[#D60041]' : 'bg-slate-50 border-slate-200 group-hover:border-rose-200'}`}>
                    {profileImageUrl ? (
                      <img
                        src={profileImageUrl}
                        alt="Profile"
                        className="w-full h-full object-cover"
                        onError={(e) => {
                          const img = e.currentTarget;
                          img.style.display = 'none';
                          if (img.nextElementSibling) {
                            (img.nextElementSibling as HTMLElement).style.display = 'flex';
                          }
                        }}
                      />
                    ) : null}
                    <div className={`items-center justify-center w-full h-full ${profileImageUrl ? 'hidden' : 'flex'}`}>
                      {isAdminRole ? <ShieldCheck className={`h-4 w-4 ${isProfileOpen ? 'text-white' : 'text-slate-600 group-hover:text-[#D60041]'}`} /> : <User className={`h-4 w-4 ${isProfileOpen ? 'text-white' : 'text-slate-600 group-hover:text-[#D60041]'}`} />}
                    </div>
                  </div>
                  {/* Tablet & Small Laptop (md to < xl): Crisp Role Label without Email Overflow */}
                  <div className="hidden md:flex xl:hidden flex-col items-start">
                    <span className="text-[10px] text-[#D60041] font-semibold uppercase tracking-wider leading-none mb-0.5">Account</span>
                    <span className="text-xs font-semibold text-slate-900 leading-tight whitespace-nowrap">{compactRoleLabel}</span>
                  </div>
                  {/* Desktop (xl+): Full Role + Email Pill preserved verbatim */}
                  <div className="hidden xl:flex flex-col items-start">
                    <span className="text-[10px] text-[#D60041] font-semibold uppercase tracking-wider leading-none mb-0.5">{userRole}</span>
                    <span className="text-xs font-semibold text-slate-900 leading-tight whitespace-nowrap">{userEmail}</span>
                  </div>
                  <ChevronDown size={14} className={`hidden md:block text-slate-400 transition-transform duration-200 shrink-0 ${isProfileOpen ? 'rotate-180 text-[#D60041]' : 'group-hover:text-slate-600'}`} />
                </button>
              </>
            )}

            {isProfileOpen && !isGuest && (
              <div className="desktop-dropdown pointer-events-auto fixed sm:absolute inset-x-3 sm:inset-x-auto sm:right-0 top-[70px] sm:top-[calc(100%+10px)] w-auto sm:min-w-[280px] sm:max-w-[340px] bg-white border border-slate-200/90 rounded-2xl shadow-xl py-2 z-[70] animate-in fade-in slide-in-from-top-3 duration-150">
                <div className="px-4 py-3.5 border-b border-slate-100 mb-1 flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl overflow-hidden border border-slate-200/80 shrink-0 bg-slate-50 flex items-center justify-center">
                    {profileImageUrl ? (
                      <img src={profileImageUrl} alt="Profile" className="w-full h-full object-cover" />
                    ) : (
                      isAdminRole ? <ShieldCheck size={18} className="text-[#D60041]" /> : <User size={18} className="text-slate-500" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] text-slate-500 font-semibold leading-none mb-1">{isAdminRole ? "Admin Session" : "Active Account"}</p>
                    <p className="text-xs sm:text-[13px] font-semibold text-slate-900 break-all leading-snug">{userEmail}</p>
                  </div>
                </div>
                <div className="px-1.5 space-y-0.5">
                  <button type="button" onClick={() => { navigate(isAdminRole ? '/admin/profile' : isHRRole ? '/hr/profile' : '/candidate/profile'); setIsProfileOpen(false); }} className="w-full min-h-[42px] text-left px-3 py-2.5 rounded-xl text-sm font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-950 flex items-center gap-3 transition-colors group cursor-pointer touch-manipulation">
                    <User size={16} className="text-slate-400 group-hover:text-slate-700 shrink-0" /> <span>View Profile</span>
                  </button>
                  <button type="button" onClick={() => { navigate(isAdminRole ? '/admin/settings' : isHRRole ? '/hr/settings' : '/candidate/settings'); setIsProfileOpen(false); }} className="w-full min-h-[42px] text-left px-3 py-2.5 rounded-xl text-sm font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-950 flex items-center gap-3 transition-colors group cursor-pointer touch-manipulation">
                    <Settings size={16} className="text-slate-400 group-hover:text-slate-700 shrink-0" /> <span>Account Settings</span>
                  </button>
                </div>
                <div className="mt-1.5 pt-1.5 border-t border-slate-100 px-1.5">
                  <button type="button" onClick={handleLogout} className="w-full min-h-[42px] text-left px-3 py-2.5 rounded-xl text-sm font-semibold text-rose-600 hover:bg-rose-50 flex items-center gap-3 transition-colors cursor-pointer touch-manipulation">
                    <LogOut size={16} className="shrink-0" /> <span>Secure Sign Out</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Mobile Navigation Dropdown Menu (Inside header for sticky attachment) */}
        {isMobileMenuOpen && (
          <div
            ref={mobileMenuRef}
            className="lg:hidden absolute top-full left-0 w-full bg-white border-b border-slate-200/90 shadow-2xl z-50 animate-in fade-in slide-in-from-top-2 duration-200 max-h-[calc(100vh-64px)] md:max-h-[calc(100vh-73px)] supports-[height:100dvh]:max-h-[calc(100dvh-64px)] md:supports-[height:100dvh]:max-h-[calc(100dvh-73px)] overflow-y-auto overscroll-contain"
          >
            <div className="flex flex-col py-3 divide-y divide-slate-100">
              {/* 1. Primary Navigation Links */}
              <div className="px-4 py-2">
                <p className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider mb-2 px-2">
                  {isAdminRole
                    ? 'Admin Portal Navigation'
                    : isHRRole || isHRPage
                      ? 'HR Workspace Navigation'
                      : isCandidateRole
                        ? 'Candidate Portal Navigation'
                        : 'Navigation'}
                </p>
                <nav className="space-y-1">
                  {navItems.map((item, index) => {
                    const isActive = location.pathname === item.path;
                    return (
                      <button
                        key={index}
                        type="button"
                        onClick={() => {
                          navigate(item.path);
                          setIsMobileMenuOpen(false);
                        }}
                        className={`w-full min-h-[44px] flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl transition-all duration-200 text-left cursor-pointer touch-manipulation ${isActive
                          ? 'bg-rose-50 text-[#D60041] font-semibold shadow-2xs border border-rose-200/80'
                          : 'text-slate-700 hover:bg-slate-50 hover:text-slate-950 font-medium border border-transparent'
                          }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className={`shrink-0 ${isActive ? 'text-[#D60041]' : 'text-slate-400'}`}>
                            {item.icon}
                          </span>
                          <span className="text-sm tracking-tight break-words">{item.label}</span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {(item as any).isMessages && unreadMessagesCount > 0 && (
                            <span className="text-[11px] font-semibold tabular-nums px-2 py-0.5 rounded-full bg-[#D60041] text-white">
                              {unreadMessagesCount > 99 ? '99+' : unreadMessagesCount}
                            </span>
                          )}
                          {isActive && (
                            <span className="w-2 h-2 rounded-full bg-[#D60041]" />
                          )}
                        </div>
                      </button>
                    );
                  })}
                </nav>
              </div>

              {/* 2. Notifications Section (Mobile) */}
              {!isGuest && (
                <div className="px-4 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setIsMobileNotifsOpen(!isMobileNotifsOpen)}
                      aria-expanded={isMobileNotifsOpen}
                      className="flex-1 min-h-[44px] flex items-center justify-between text-left cursor-pointer touch-manipulation py-1 group select-none"
                    >
                      <div className="flex items-center space-x-2.5">
                        <div className="relative">
                          <div className="w-8 h-8 rounded-xl bg-gray-100 flex items-center justify-center text-gray-600 group-hover:text-[#D60041] transition-colors">
                            <Bell size={16} />
                          </div>
                          {unreadCount > 0 && (
                            <span className="absolute -top-1 -right-1 w-4 h-4 bg-[#D60041] text-white text-[8px] font-black rounded-full flex items-center justify-center shadow-xs">
                              {unreadCount}
                            </span>
                          )}
                        </div>
                        <div>
                          <p className="text-xs font-bold text-gray-900 flex items-center gap-2 flex-wrap">
                            <span>{userRole === 'HR' ? 'Recruitment Alerts' : 'Notifications'}</span>
                            {unreadCount > 0 ? (
                              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-red-100 text-[#D60041]">
                                {unreadCount} new
                              </span>
                            ) : (
                              <span className="text-[10px] font-medium text-gray-400">
                                Up to date
                              </span>
                            )}
                          </p>
                          <p className="text-[10px] text-gray-400 font-medium">
                            {notifications.length} {notifications.length === 1 ? 'alert' : 'alerts'}
                          </p>
                        </div>
                      </div>

                      <ChevronDown
                        size={16}
                        className={`text-gray-400 transition-transform duration-200 shrink-0 ${isMobileNotifsOpen ? 'rotate-180 text-[#D60041]' : ''}`}
                      />
                    </button>

                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={handleMarkAllRead}
                        className="min-h-[44px] text-[10px] font-bold text-[#D60041] hover:underline px-2 py-1 cursor-pointer touch-manipulation shrink-0"
                      >
                        Mark all read
                      </button>
                    )}
                  </div>

                  {isMobileNotifsOpen && (
                    <div className="mt-3 pt-3 border-t border-gray-100 space-y-2 max-h-56 overflow-y-auto pr-1">
                      {notifications.length === 0 ? (
                        <div className="py-6 text-center">
                          <CheckCircle2 size={24} className="mx-auto text-emerald-500 mb-1.5 opacity-80" />
                          <p className="text-xs font-bold text-gray-700">All caught up!</p>
                          <p className="text-[11px] text-gray-400">No new notifications</p>
                        </div>
                      ) : (
                        notifications.slice(0, 8).map((n) => {
                          const rawMobileDesc = stripSenderPrefix(n.desc || n.message || '');
                          const { preview: mobilePreview, isLong } = buildCleanTextPreview(rawMobileDesc, 95);
                          const isExpanded = !!mobileExpandedIds[n.id];

                          return (
                            <div
                              key={n.id}
                              onClick={() => handleNotificationClick(n, 'mobile')}
                              role="button"
                              tabIndex={0}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  handleNotificationClick(n, 'mobile');
                                }
                              }}
                              className={`p-3 rounded-xl border transition-all cursor-pointer focus:outline-hidden ${!n.read
                                ? 'bg-rose-50/40 border-rose-200/80 shadow-2xs hover:bg-rose-50/70'
                                : 'bg-white border-slate-200/80 hover:bg-slate-50/80'
                                } ${isExpanded ? 'ring-1 ring-[#D60041]/20 bg-rose-50/20' : ''}`}
                            >
                              <div className="flex items-start justify-between gap-1.5 mb-1">
                                <p className={`text-xs leading-snug break-words ${!n.read ? 'font-semibold text-slate-950' : 'font-semibold text-slate-700'}`}>
                                  {n.title}
                                </p>
                                <div className="flex items-center gap-1 shrink-0 ml-1">
                                  {n.tag && (
                                    <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full ${n.tagColor}`}>
                                      {n.tag}
                                    </span>
                                  )}
                                  {!n.read && (
                                    <span className="w-1.5 h-1.5 rounded-full bg-[#D60041] shrink-0" />
                                  )}
                                </div>
                              </div>
                              {rawMobileDesc && (
                                <p className={`text-[11px] leading-relaxed mb-2 break-words whitespace-pre-line ${isExpanded ? 'text-slate-900' : 'text-slate-600'}`}>
                                  {isExpanded || !isLong ? rawMobileDesc : mobilePreview}
                                  {isLong && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        toggleMobileExpand(n.id);
                                      }}
                                      className="inline-flex items-center gap-0.5 ml-1.5 text-[11px] font-semibold text-[#D60041] hover:underline cursor-pointer align-baseline"
                                    >
                                      <span>{isExpanded ? 'Show less' : 'See more'}</span>
                                      {isExpanded ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
                                    </button>
                                  )}
                                </p>
                              )}
                              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-[10px]">
                                <div className="flex items-center gap-1 text-slate-500 font-medium" title={n.fullDateTime || n.displayDateTime}>
                                  <Clock size={10} className="text-slate-400 shrink-0" />
                                  <span>{n.displayDateTime || n.time}</span>
                                </div>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleOpenNotificationDetail(n, 'mobile');
                                  }}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold text-slate-700 hover:text-[#D60041] bg-slate-50 hover:bg-rose-50 border border-slate-200/80 transition-colors cursor-pointer"
                                >
                                  <Maximize2 size={10} />
                                  <span>View Details</span>
                                </button>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* 3. Access Portal (Login Account, Register User) */}
              {isGuest ? (
                <div className="px-4 py-3.5 bg-slate-50/70">
                  <div className="flex items-center gap-2 mb-3 px-2">
                    <ShieldCheck size={15} className="text-[#D60041]" />
                    <p className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                      Access Portal
                    </p>
                  </div>
                  <div className="space-y-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        navigate('/login');
                        setIsMobileMenuOpen(false);
                      }}
                      className="w-full min-h-[44px] flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-[#D60041] hover:bg-[#b50037] text-white text-sm font-semibold transition-all shadow-sm active:scale-[0.99] group cursor-pointer touch-manipulation"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-8 h-8 rounded-lg bg-white/20 flex items-center justify-center shrink-0">
                          <LogIn size={17} className="text-white" />
                        </div>
                        <div className="text-left min-w-0">
                          <p className="leading-tight">Login to Account</p>
                          <p className="text-[11px] text-rose-100 font-normal mt-0.5">Candidate, HR &amp; Admin Sign In</p>
                        </div>
                      </div>
                      <ChevronRight size={17} className="text-white/80 group-hover:translate-x-0.5 transition-transform shrink-0" />
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        navigate('/register');
                        setIsMobileMenuOpen(false);
                      }}
                      className="w-full min-h-[44px] flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-white text-slate-800 border border-slate-200/90 text-sm font-semibold transition-all hover:bg-slate-50 shadow-2xs active:scale-[0.99] group cursor-pointer touch-manipulation"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-8 h-8 rounded-lg bg-slate-100 flex items-center justify-center text-slate-600 shrink-0">
                          <UserPlus size={17} />
                        </div>
                        <div className="text-left min-w-0">
                          <p className="leading-tight">Register Candidate</p>
                          <p className="text-[11px] text-slate-500 font-normal mt-0.5">Create a new applicant account</p>
                        </div>
                      </div>
                      <ChevronRight size={17} className="text-slate-400 group-hover:translate-x-0.5 transition-transform shrink-0" />
                    </button>
                  </div>
                </div>
              ) : (
                <div className="px-4 py-3.5 bg-slate-50/70">
                  <div className="flex items-center gap-2 mb-3 px-2">
                    <ShieldCheck size={15} className="text-[#D60041]" />
                    <p className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                      Active Portal Session
                    </p>
                  </div>

                  <div className="bg-white p-3 rounded-xl border border-slate-200/90 mb-3 flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl overflow-hidden bg-slate-100 flex items-center justify-center text-[#D60041] shrink-0 border border-slate-200">
                      {profileImageUrl ? (
                        <img src={profileImageUrl} alt="Profile" className="w-full h-full object-cover" />
                      ) : (
                        <User size={18} />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-[#D60041] block">{compactRoleLabel}</span>
                      <p className="text-xs font-semibold text-slate-900 break-all leading-snug mt-0.5">{userEmail}</p>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <button
                      type="button"
                      onClick={() => {
                        navigate(isAdminRole ? '/admin/dashboard' : (isHRRole || isHRPage) ? '/hr/dashboard' : '/candidate/dashboard');
                        setIsMobileMenuOpen(false);
                      }}
                      className="w-full min-h-[44px] flex items-center gap-3 px-4 py-2.5 rounded-xl bg-[#D60041] hover:bg-[#b50037] text-white text-sm font-semibold shadow-sm transition-all cursor-pointer touch-manipulation"
                    >
                      <LayoutDashboard size={17} className="shrink-0" /> <span>Open Portal Dashboard</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        navigate(isAdminRole ? '/admin/profile' : (isHRRole || isHRPage) ? '/hr/profile' : '/candidate/profile');
                        setIsMobileMenuOpen(false);
                      }}
                      className="w-full min-h-[44px] flex items-center gap-3 px-4 py-2.5 rounded-xl bg-white text-slate-700 border border-slate-200/90 text-sm font-semibold hover:bg-slate-50 transition-all cursor-pointer touch-manipulation"
                    >
                      <User size={17} className="text-slate-400 shrink-0" /> <span>My Profile</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        navigate(isAdminRole ? '/admin/settings' : (isHRRole || isHRPage) ? '/hr/settings' : '/candidate/settings');
                        setIsMobileMenuOpen(false);
                      }}
                      className="w-full min-h-[44px] flex items-center gap-3 px-4 py-2.5 rounded-xl bg-white text-slate-700 border border-slate-200/90 text-sm font-semibold hover:bg-slate-50 transition-all cursor-pointer touch-manipulation"
                    >
                      <Settings size={17} className="text-slate-400 shrink-0" /> <span>Account Settings</span>
                    </button>
                    {(isHRRole || isHRPage) && (
                      <button
                        type="button"
                        onClick={() => {
                          navigate('/careerspage');
                          setIsMobileMenuOpen(false);
                        }}
                        className="w-full min-h-[44px] flex items-center gap-3 px-4 py-2.5 rounded-xl bg-white text-slate-700 border border-slate-200/90 text-sm font-semibold hover:bg-slate-50 transition-all cursor-pointer touch-manipulation"
                      >
                        <Briefcase size={17} className="text-slate-400 shrink-0" /> <span>View Careers Portal</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        handleLogout();
                        setIsMobileMenuOpen(false);
                      }}
                      className="w-full min-h-[44px] flex items-center gap-3 px-4 py-2.5 rounded-xl bg-rose-50 text-rose-700 text-sm font-semibold border border-rose-200/80 hover:bg-rose-100 transition-all cursor-pointer touch-manipulation"
                    >
                      <LogOut size={17} className="shrink-0" /> <span>Sign Out</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </header>

      {/* Mobile / Tablet Universal Search Overlay */}
      {isMobileSearchOpen && (
        <div className="lg:hidden w-full bg-white border-b border-slate-200 px-3 sm:px-5 py-3 shadow-md sticky top-[64px] md:top-[73px] z-40 animate-in slide-in-from-top-2 duration-150">
          <UniversalSearch
            isMobileExpanded
            onCloseMobile={() => setIsMobileSearchOpen(false)}
          />
        </div>
      )}

      {isMobileMenuOpen && (
        <div
          className="fixed inset-0 bg-slate-950/40 backdrop-blur-xs z-40 lg:hidden animate-in fade-in duration-200"
          onClick={() => setIsMobileMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Enlarged Notification Side Drawer */}
      <NotificationDetailModal
        isOpen={!!selectedMobileNotif}
        onClose={() => setSelectedMobileNotif(null)}
        notification={selectedMobileNotif}
        userRole={userRole}
        notifications={notifications}
        onSelectNotification={(nextNotif) => {
          if (!nextNotif.read) handleMarkOneRead(nextNotif);
          setSelectedMobileNotif({ ...nextNotif, read: true });
        }}
        onReturnToList={handleReturnToNotifications}
        onMarkOneRead={handleMarkOneRead}
        onOpenMessages={(notif) => {
          setSelectedMobileNotif(null);
          handleNotificationClick(notif, notifReturnTarget);
        }}
        onNavigate={(path) => {
          setSelectedMobileNotif(null);
          navigate(path);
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

export default Header;
