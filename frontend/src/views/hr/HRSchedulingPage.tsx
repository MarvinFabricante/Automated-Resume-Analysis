import { portalPageClassName } from '@/styles/portal';
import React, { useState, useMemo } from 'react';
import { Helmet } from 'react-helmet-async';
import {
  AlertCircle,
  Briefcase,
  Calendar as CalendarIcon,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Filter,
  Lock,
  Mail,
  MapPin,
  MessageSquare,
  Phone,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  User,
  Users,
  Video,
  X,
} from 'lucide-react';
import { useSelector } from 'react-redux';
import { RootState } from '../../redux/store';
import Header from '../../components/layout/Header';
import Sidebar from '../../components/layout/Sidebar';
import InterviewDetailsModal from '../../components/modals/hr/InterviewDetailsModal';
import NewScheduleModal from '../../components/modals/hr/NewScheduleModal';
import NotificationTemplatesModal from '../../components/modals/shared/NotificationTemplatesModal';
import {
  useGetCalendarFeedQuery,
  useSyncGoogleCalendarMutation,
  useGetGoogleCalendarStatusQuery,
  useGetHRInterviewersQuery,
} from '../../redux/api/apiSlice';
import { API_BASE_URL } from '../../services/api';
import {
  isInactiveInterviewStatus,
  isUpcomingInterview,
} from '../../utils/interviewUtils';
import { subscribeRealtimeUpdates } from '../../utils/realtimeSync';

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const DAYS_OF_WEEK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAYS_OF_WEEK_FULL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const WORKING_HOURS = [
  { hour: 9, label: '09:00 AM', rangeLabel: '9:00 AM – 10:00 AM' },
  { hour: 10, label: '10:00 AM', rangeLabel: '10:00 AM – 11:00 AM' },
  { hour: 11, label: '11:00 AM', rangeLabel: '11:00 AM – 12:00 PM' },
  { hour: 12, label: '12:00 PM', rangeLabel: '12:00 PM – 1:00 PM', isLunch: true },
  { hour: 13, label: '01:00 PM', rangeLabel: '1:00 PM – 2:00 PM' },
  { hour: 14, label: '02:00 PM', rangeLabel: '2:00 PM – 3:00 PM' },
  { hour: 15, label: '03:00 PM', rangeLabel: '3:00 PM – 4:00 PM' },
  { hour: 16, label: '04:00 PM', rangeLabel: '4:00 PM – 5:00 PM' },
];

const STATUS_FILTER_LABELS: Record<string, string> = {
  ALL: 'All Statuses',
  SCHEDULED: 'Scheduled',
  CONFIRMED: 'Confirmed by Candidate',
  RESCHEDULE_REQUESTED: 'Reschedule Requested',
  ESCALATED_TO_HR: 'Needs HR Follow-Up',
  COMPLETED: 'Completed',
  CANCELED: 'Canceled',
  NO_SHOW: 'No-Show',
};

export interface FormattedCalendarEvent {
  id: string;
  rawId: string | number;
  job_application_id?: number;
  isGoogleEvent: boolean;
  isAllDay?: boolean;
  isHoliday?: boolean;
  calendarName?: string;
  title: string;
  candidate_name: string;
  candidate_email: string;
  candidate_phone: string;
  candidate_resume_url?: string;
  job_title: string;
  status: string;
  start: Date;
  end: Date;
  start_time: string;
  end_time: string;
  interview_type?: string;
  interview_stage?: string;
  platform?: string;
  instructions?: string;
  location?: string;
  meeting_link?: string;
  html_link?: string;
  google_event_id?: string;
  description?: string;
  interviewer_id?: number;
  interviewer_name?: string;
  interviewer_email?: string;
  is_combined?: boolean;
  combined_positions?: any[];
  type: string;
  call_status?: string;
  call_attempts?: number;
  candidate_response?: string;
  sms_backup_sent?: boolean;
  call_language?: string;
  verbal_notes?: string;
  last_call_at?: string;
  next_retry_at?: string;
  created_at?: string;
  logs?: any[];
}

function getInitials(name?: string): string {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'CA';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function getInterviewStatusMeta(ev: FormattedCalendarEvent): {
  label: string;
  badgeClass: string;
  dotClass: string;
  isCanceled: boolean;
} {
  if (ev.isHoliday) {
    return {
      label: 'Public Holiday',
      badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200/90',
      dotClass: 'bg-emerald-500',
      isCanceled: false,
    };
  }
  if (ev.isGoogleEvent) {
    return {
      label: ev.calendarName || 'Google Calendar',
      badgeClass: 'bg-blue-50 text-blue-700 border-blue-200/90',
      dotClass: 'bg-blue-500',
      isCanceled: false,
    };
  }

  const st = (ev.status || 'SCHEDULED').toUpperCase();
  const candResp = (ev.candidate_response || '').toUpperCase();

  if (st === 'CANCELED' || st === 'CANCELLED') {
    return {
      label: 'Canceled',
      badgeClass: 'bg-slate-100 text-slate-600 border-slate-200',
      dotClass: 'bg-slate-400',
      isCanceled: true,
    };
  }
  if (st === 'COMPLETED') {
    return {
      label: 'Completed',
      badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200/90',
      dotClass: 'bg-emerald-500',
      isCanceled: false,
    };
  }
  if (st === 'NO_SHOW') {
    return {
      label: 'No-Show',
      badgeClass: 'bg-amber-50 text-amber-800 border-amber-200/90',
      dotClass: 'bg-amber-500',
      isCanceled: false,
    };
  }
  if (st === 'RESCHEDULE_REQUESTED' || candResp === 'RESCHEDULE_REQUESTED') {
    return {
      label: 'Reschedule Requested',
      badgeClass: 'bg-amber-50 text-amber-800 border-amber-200/90',
      dotClass: 'bg-amber-500',
      isCanceled: false,
    };
  }
  if (st === 'ESCALATED_TO_HR' || candResp === 'ESCALATED_TO_HR') {
    return {
      label: 'Needs HR Follow-Up',
      badgeClass: 'bg-orange-50 text-orange-800 border-orange-200/90',
      dotClass: 'bg-orange-500',
      isCanceled: false,
    };
  }
  if (st === 'CONFIRMED' || candResp === 'CONFIRMED') {
    return {
      label: 'Confirmed',
      badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200/90',
      dotClass: 'bg-emerald-500',
      isCanceled: false,
    };
  }
  return {
    label: 'Scheduled',
    badgeClass: 'bg-rose-50 text-[#D10043] border-rose-200/90',
    dotClass: 'bg-[#D10043]',
    isCanceled: false,
  };
}

function getFormatLabel(ev: FormattedCalendarEvent): { isOnline: boolean; text: string } {
  if (ev.interview_type === 'Online' || ev.meeting_link) {
    const label = ev.platform && ev.platform !== 'Other'
      ? `Online (${ev.platform})`
      : ev.location
      ? `Online Meeting (${ev.location})`
      : 'Online Video Interview';
    return {
      isOnline: true,
      text: label,
    };
  }
  if (ev.location) {
    return { isOnline: false, text: `Onsite · ${ev.location}` };
  }
  return { isOnline: false, text: ev.isGoogleEvent ? 'Google Calendar Event' : 'Location to be confirmed' };
}

const HRSchedulingPage: React.FC = () => {
  // Calendar view state
  const [currentDate, setCurrentDate] = useState<Date>(new Date());
  const [viewMode, setViewMode] = useState<'month' | 'week' | 'day' | 'agenda'>('month');
  const [selectedDayForDayView, setSelectedDayForDayView] = useState<Date>(new Date());
  const [agendaFilterTab, setAgendaFilterTab] = useState<'upcoming' | 'month' | 'week' | 'past'>('upcoming');

  // Filter & Search state
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [sourceFilter, setSourceFilter] = useState<string>('ALL');
  const [hrFilter, setHrFilter] = useState<string>('ALL');

  // Side Drawers state
  const [detailsModalOpen, setDetailsModalOpen] = useState<boolean>(false);
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [selectedEventSnapshot, setSelectedEventSnapshot] = useState<FormattedCalendarEvent | null>(null);
  const [newScheduleModalOpen, setNewScheduleModalOpen] = useState<boolean>(false);
  const [templatesModalOpen, setTemplatesModalOpen] = useState<boolean>(false);
  const [newScheduleDate, setNewScheduleDate] = useState<string>('');
  const [newScheduleInitialTime, setNewScheduleInitialTime] = useState<string>('');
  const [newSchedulePreselectedHr, setNewSchedulePreselectedHr] = useState<string | number | null>(null);
  const [syncToast, setSyncToast] = useState<string>('');

  // API queries
  const loggedInUserId = parseInt(localStorage.getItem('user_id') || '0', 10);
  const loggedInEmail = localStorage.getItem('saved_email') || '';
  const userRole = useSelector((state: RootState) => state.auth?.role) || localStorage.getItem('role');
  const { data: interviewers = [] } = useGetHRInterviewersQuery();
  const googleInterviewers = useMemo(
    () => (interviewers || []).filter((hr: any) => Boolean(hr?.has_google_calendar)),
    [interviewers]
  );
  const isAdmin = userRole === 'ADMIN' || userRole === 'SUPERADMIN';
  const currentUserId = useSelector((state: RootState) => state.auth?.user) || loggedInEmail || String(loggedInUserId);

  const { data: calendarFeed, isLoading, refetch } = useGetCalendarFeedQuery(
    hrFilter !== 'ALL' ? { hr_id: hrFilter, _uid: currentUserId } : { _uid: currentUserId },
    {
      pollingInterval: 10000,
      refetchOnFocus: true,
      refetchOnMountOrArgChange: true,
      refetchOnReconnect: true,
    }
  );
  const { data: googleStatus } = useGetGoogleCalendarStatusQuery(currentUserId as any, {
    refetchOnMountOrArgChange: true,
  });
  const [syncGoogleCalendar, { isLoading: isSyncing }] = useSyncGoogleCalendarMutation();

  const interviews: any[] = calendarFeed?.interviews || [];
  const googleEvents: any[] = calendarFeed?.google_events || [];
  const isGoogleConnected: boolean = calendarFeed?.google_connected ?? googleStatus?.connected ?? false;
  const googleAccount: string | undefined = calendarFeed?.google_account || googleStatus?.email;

  React.useEffect(() => {
    return subscribeRealtimeUpdates(() => {
      refetch();
    });
  }, [refetch]);

  React.useEffect(() => {
    if (typeof window !== 'undefined' && window.location.search.includes('google_linked=success')) {
      setSyncToast('Google Calendar connected and synchronized in real time.');
      setTimeout(() => setSyncToast(''), 4500);
      try {
        window.history.replaceState({}, document.title, window.location.pathname);
      } catch {
        // ignore
      }
      refetch();
    }
  }, [refetch]);

  const handleConnectGoogleCalendar = () => {
    const clientOrigin = typeof window !== 'undefined' ? window.location.origin : '';
    const userIdParam = loggedInUserId ? `&user_id=${encodeURIComponent(String(loggedInUserId))}` : '';
    const hintParam = loggedInEmail ? `&login_hint=${encodeURIComponent(loggedInEmail)}` : '';
    window.location.href = `${API_BASE_URL}/auth/google/login?flow=link_account&role=hr${userIdParam}${hintParam}&origin=${encodeURIComponent(clientOrigin)}&return_to=${encodeURIComponent('/hr/scheduling')}`;
  };

  const isEventOwnedByCurrentUser = (ev: FormattedCalendarEvent) => {
    if (ev.isGoogleEvent) return true;
    if (!ev.interviewer_id) return true;
    return ev.interviewer_id === loggedInUserId;
  };

  const isEventReadOnly = (ev: FormattedCalendarEvent) => {
    if (ev.isGoogleEvent) return false;
    return !isAdmin && !isEventOwnedByCurrentUser(ev);
  };

  const toLocalDateString = (d: Date | string) => {
    const dateObj = d instanceof Date ? d : new Date(d || Date.now());
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, '0');
    const day = String(dateObj.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };

  const isSameDay = (d1: Date | string | null, d2: Date | string | null) => {
    if (!d1 || !d2) return false;
    const date1 = d1 instanceof Date ? d1 : new Date(d1);
    const date2 = d2 instanceof Date ? d2 : new Date(d2);
    return (
      date1.getFullYear() === date2.getFullYear() &&
      date1.getMonth() === date2.getMonth() &&
      date1.getDate() === date2.getDate()
    );
  };

  const isToday = (d: Date | string) => isSameDay(d, new Date());

  const isPastDate = (d: Date | string | null) => {
    if (!d) return false;
    const dateObj = d instanceof Date ? d : new Date(d);
    const target = new Date(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate());
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    return target.getTime() < today.getTime();
  };

  // Navigation handlers
  const handlePrev = () => {
    if (viewMode === 'month' || viewMode === 'agenda') {
      setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() - 1, 1));
    } else if (viewMode === 'week') {
      const prevWeek = new Date(currentDate);
      prevWeek.setDate(currentDate.getDate() - 7);
      setCurrentDate(prevWeek);
    } else if (viewMode === 'day') {
      const prevDay = new Date(selectedDayForDayView);
      prevDay.setDate(selectedDayForDayView.getDate() - 1);
      setSelectedDayForDayView(prevDay);
    }
  };

  const handleNext = () => {
    if (viewMode === 'month' || viewMode === 'agenda') {
      setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 1));
    } else if (viewMode === 'week') {
      const nextWeek = new Date(currentDate);
      nextWeek.setDate(currentDate.getDate() + 7);
      setCurrentDate(nextWeek);
    } else if (viewMode === 'day') {
      const nextDay = new Date(selectedDayForDayView);
      nextDay.setDate(selectedDayForDayView.getDate() + 1);
      setSelectedDayForDayView(nextDay);
    }
  };

  const handleToday = () => {
    const today = new Date();
    setCurrentDate(today);
    setSelectedDayForDayView(today);
  };

  const handleManualSync = async () => {
    try {
      await syncGoogleCalendar().unwrap();
      setSyncToast('Calendar synchronized with Google Calendar.');
      setTimeout(() => setSyncToast(''), 4000);
      refetch();
    } catch {
      setSyncToast('Calendar refreshed with latest system schedules.');
      setTimeout(() => setSyncToast(''), 4000);
    }
  };

  // Combine and format all events
  const allEvents: FormattedCalendarEvent[] = useMemo(() => {
    const list: FormattedCalendarEvent[] = [];

    interviews.forEach((iv: any) => {
      const start = new Date(iv.start_time);
      const end = new Date(iv.end_time);
      list.push({
        id: `iv-${iv.id}`,
        rawId: iv.id,
        job_application_id: iv.job_application_id,
        isGoogleEvent: false,
        title: iv.title || 'Interview Session',
        candidate_name: iv.candidate_name,
        candidate_email: iv.candidate_email,
        candidate_phone: iv.candidate_phone,
        candidate_resume_url: iv.candidate_resume_url,
        job_title: iv.job_title,
        status: iv.status || 'SCHEDULED',
        start,
        end,
        start_time: iv.start_time,
        end_time: iv.end_time,
        interview_type: iv.interview_type,
        interview_stage: iv.interview_stage,
        platform: iv.platform,
        instructions: iv.instructions,
        location: iv.location,
        meeting_link: iv.meeting_link,
        google_event_id: iv.google_event_id,
        description: iv.description,
        interviewer_id: iv.interviewer_id,
        interviewer_name: iv.interviewer_name,
        interviewer_email: iv.interviewer_email,
        is_combined: iv.is_combined,
        combined_positions: iv.combined_positions,
        type: 'interview',
        call_status: iv.call_status,
        call_attempts: iv.call_attempts,
        candidate_response: iv.candidate_response,
        sms_backup_sent: iv.sms_backup_sent,
        call_language: iv.call_language,
        verbal_notes: iv.verbal_notes,
        last_call_at: iv.last_call_at,
        next_retry_at: iv.next_retry_at,
        created_at: iv.created_at,
        logs: iv.logs || [],
      });
    });

    googleEvents.forEach((ev: any) => {
      const rawStart = ev.start_datetime ? String(ev.start_datetime) : '';
      const rawEnd = ev.end_datetime ? String(ev.end_datetime) : '';
      const isAllDay = Boolean(ev.is_all_day || (rawStart && !rawStart.includes('T')));
      const isHoliday = Boolean(ev.is_holiday || (ev.calendar_id && String(ev.calendar_id).includes('#holiday@')));

      let start: Date | null = null;
      let end: Date | null = null;

      if (isAllDay && rawStart) {
        const sParts = rawStart.slice(0, 10).split('-').map(Number);
        if (sParts.length === 3) {
          start = new Date(sParts[0], sParts[1] - 1, sParts[2], 0, 0, 0);
        }
        if (rawEnd) {
          const eParts = rawEnd.slice(0, 10).split('-').map(Number);
          if (eParts.length === 3) {
            const exclEnd = new Date(eParts[0], eParts[1] - 1, eParts[2], 0, 0, 0);
            exclEnd.setDate(exclEnd.getDate() - 1);
            exclEnd.setHours(23, 59, 59, 999);
            end = start && exclEnd < start ? new Date(start.getFullYear(), start.getMonth(), start.getDate(), 23, 59, 59, 999) : exclEnd;
          }
        }
        if (start && !end) {
          end = new Date(start.getFullYear(), start.getMonth(), start.getDate(), 23, 59, 59, 999);
        }
      } else {
        start = rawStart ? new Date(rawStart) : null;
        end = rawEnd ? new Date(rawEnd) : null;
      }

      if (start && end && !isNaN(start.getTime()) && !isNaN(end.getTime())) {
        list.push({
          id: `g-${ev.id}-${rawStart}`,
          rawId: ev.id,
          isGoogleEvent: true,
          isAllDay,
          isHoliday,
          calendarName: ev.calendar_name || (isHoliday ? 'Holidays' : 'Google Calendar'),
          title: ev.summary || 'Google Calendar Event',
          candidate_name: isHoliday ? 'Public Holiday' : (ev.calendar_name || 'Google Calendar Event'),
          candidate_email: ev.interviewer_email || '',
          candidate_phone: '',
          job_title: ev.calendar_name || (isHoliday ? 'Holiday Schedule' : 'Synced Google Calendar'),
          status: 'CONFIRMED',
          start,
          end,
          start_time: ev.start_datetime,
          end_time: ev.end_datetime,
          location: ev.location,
          meeting_link: ev.meet_link,
          html_link: ev.html_link,
          google_event_id: ev.id,
          description: ev.description,
          interviewer_id: ev.interviewer_id,
          interviewer_name: ev.interviewer_name,
          interviewer_email: ev.interviewer_email,
          type: 'google',
        });
      }
    });

    return list;
  }, [interviews, googleEvents]);

  // Filter events
  const filteredEvents = useMemo(() => {
    return allEvents.filter((ev) => {
      if (hrFilter !== 'ALL') {
        if (!ev.interviewer_id || String(ev.interviewer_id) !== String(hrFilter)) {
          return false;
        }
      } else if (ev.isGoogleEvent && loggedInUserId && ev.interviewer_id && ev.interviewer_id !== loggedInUserId) {
        return false;
      }

      if (sourceFilter === 'INTERVIEWS' && ev.isGoogleEvent) return false;
      if (sourceFilter === 'GOOGLE' && !ev.isGoogleEvent) return false;

      if (statusFilter !== 'ALL') {
        const evStatus = (ev.status || '').toUpperCase();
        const callStatus = (ev.call_status || '').toUpperCase();
        const candResp = (ev.candidate_response || '').toUpperCase();

        if (statusFilter === 'CONFIRMED') {
          if (evStatus !== 'CONFIRMED' && candResp !== 'CONFIRMED' && callStatus !== 'CONFIRMED') return false;
        } else if (statusFilter === 'RESCHEDULE_REQUESTED') {
          if (evStatus !== 'RESCHEDULE_REQUESTED' && candResp !== 'RESCHEDULE_REQUESTED') return false;
        } else if (statusFilter === 'ESCALATED_TO_HR') {
          if (evStatus !== 'ESCALATED_TO_HR' && candResp !== 'ESCALATED_TO_HR' && callStatus !== 'ESCALATED_TO_HR') return false;
        } else if (ev.isGoogleEvent) {
          if (statusFilter !== 'SCHEDULED') return false;
        } else if (statusFilter === 'CANCELED') {
          if (evStatus !== 'CANCELED' && evStatus !== 'CANCELLED') return false;
        } else if (evStatus !== statusFilter) {
          return false;
        }
      }

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const titleMatch = (ev.title || '').toLowerCase().includes(q);
        const nameMatch = (ev.candidate_name || '').toLowerCase().includes(q);
        const jobMatch = (ev.job_title || '').toLowerCase().includes(q);
        const interviewerMatch = (ev.interviewer_name || '').toLowerCase().includes(q);
        const emailMatch = (ev.candidate_email || '').toLowerCase().includes(q);
        if (!titleMatch && !nameMatch && !jobMatch && !interviewerMatch && !emailMatch) return false;
      }

      return true;
    });
  }, [allEvents, sourceFilter, statusFilter, hrFilter, searchQuery, loggedInUserId]);

  const hasActiveFilters = searchQuery.trim() !== '' || statusFilter !== 'ALL' || sourceFilter !== 'ALL' || hrFilter !== 'ALL';

  const handleResetFilters = () => {
    setSearchQuery('');
    setStatusFilter('ALL');
    setSourceFilter('ALL');
    setHrFilter('ALL');
  };

  // KPI metrics (system interviews only)
  const metrics = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const todayEnd = new Date(today);
    todayEnd.setHours(23, 59, 59, 999);

    const startOfWeek = new Date(today);
    startOfWeek.setDate(today.getDate() - today.getDay());
    startOfWeek.setHours(0, 0, 0, 0);

    const endOfWeek = new Date(startOfWeek);
    endOfWeek.setDate(startOfWeek.getDate() + 6);
    endOfWeek.setHours(23, 59, 59, 999);

    const interviewOnlyEvents = filteredEvents.filter((ev) => !ev.isGoogleEvent);

    const todayCount = interviewOnlyEvents.filter((ev) => {
      const d = ev.start;
      const st = (ev.status || '').toUpperCase();
      return d >= today && d <= todayEnd && st !== 'CANCELED' && st !== 'CANCELLED';
    }).length;

    const weekCount = interviewOnlyEvents.filter((ev) => {
      const d = ev.start;
      const st = (ev.status || '').toUpperCase();
      return d >= startOfWeek && d <= endOfWeek && st !== 'CANCELED' && st !== 'CANCELLED';
    }).length;

    const completedCount = interviewOnlyEvents.filter((ev) => (ev.status || '').toUpperCase() === 'COMPLETED').length;
    const now = new Date();
    const totalScheduled = interviewOnlyEvents.filter((ev) => isUpcomingInterview(ev, now)).length;

    return { todayCount, weekCount, completedCount, totalScheduled, totalCount: interviewOnlyEvents.length };
  }, [filteredEvents]);

  // Month calendar grid (42 cells)
  const monthGridDays = useMemo(() => {
    const year = currentDate.getFullYear();
    const month = currentDate.getMonth();

    const firstDayIndex = new Date(year, month, 1).getDay();
    const daysInCurrentMonth = new Date(year, month + 1, 0).getDate();
    const daysInPrevMonth = new Date(year, month, 0).getDate();

    const days: { date: Date; isCurrentMonth: boolean }[] = [];

    for (let i = firstDayIndex - 1; i >= 0; i--) {
      days.push({ date: new Date(year, month - 1, daysInPrevMonth - i), isCurrentMonth: false });
    }
    for (let i = 1; i <= daysInCurrentMonth; i++) {
      days.push({ date: new Date(year, month, i), isCurrentMonth: true });
    }
    const remainingSlots = 42 - days.length;
    for (let i = 1; i <= remainingSlots; i++) {
      days.push({ date: new Date(year, month + 1, i), isCurrentMonth: false });
    }

    return days;
  }, [currentDate]);

  // Week view days
  const currentWeekDays = useMemo(() => {
    const curr = new Date(currentDate);
    const sunday = new Date(curr);
    sunday.setDate(curr.getDate() - curr.getDay());

    const week: Date[] = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(sunday);
      d.setDate(sunday.getDate() + i);
      week.push(d);
    }
    return week;
  }, [currentDate]);

  const weekTitle = useMemo(() => {
    if (currentWeekDays.length === 0) return '';
    const start = currentWeekDays[0];
    const end = currentWeekDays[6];
    const startM = start.toLocaleString('en-US', { month: 'long' });
    const endM = end.toLocaleString('en-US', { month: 'long' });
    if (startM === endM) {
      return `${startM} ${start.getDate()} – ${end.getDate()}, ${start.getFullYear()}`;
    }
    return `${start.toLocaleString('en-US', { month: 'short' })} ${start.getDate()} – ${end.toLocaleString('en-US', { month: 'short' })} ${end.getDate()}, ${end.getFullYear()}`;
  }, [currentWeekDays]);

  const getEventsForDay = (dayDate: Date) => {
    const dayStart = new Date(dayDate.getFullYear(), dayDate.getMonth(), dayDate.getDate(), 0, 0, 0, 0);
    const dayEnd = new Date(dayDate.getFullYear(), dayDate.getMonth(), dayDate.getDate(), 23, 59, 59, 999);
    return filteredEvents.filter((ev) => {
      if (isSameDay(ev.start, dayDate)) return true;
      return ev.start <= dayEnd && ev.end >= dayStart;
    });
  };

  const getDaySlotAvailability = (dayDate: Date) => {
    const dayOfWeek = dayDate.getDay();
    const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
    const isPast = isPastDate(dayDate);
    const dayEvents = getEventsForDay(dayDate);

    const activeTimedEvents = dayEvents.filter((ev) => {
      if (ev.isAllDay) return false;
      const st = (ev.status || '').toUpperCase();
      if (st === 'CANCELED' || st === 'CANCELLED' || st === 'REJECTED') return false;
      return true;
    });

    const slots = WORKING_HOURS.filter((s) => !s.isLunch).map((slot) => {
      const slotStart = new Date(dayDate.getFullYear(), dayDate.getMonth(), dayDate.getDate(), slot.hour, 0, 0, 0);
      const slotEnd = new Date(dayDate.getFullYear(), dayDate.getMonth(), dayDate.getDate(), slot.hour + 1, 0, 0, 0);
      const blockingEvent = activeTimedEvents.find((ev) => ev.start < slotEnd && ev.end > slotStart);
      return {
        hour: slot.hour,
        timeStr: `${String(slot.hour).padStart(2, '0')}:00`,
        label: slot.label,
        rangeLabel: slot.rangeLabel,
        isFree: !isWeekend && !isPast && !blockingEvent,
        blockingEvent: blockingEvent || null,
      };
    });

    const freeSlots = slots.filter((s) => s.isFree);
    return {
      isWeekend,
      isPast,
      slots,
      freeSlots,
      totalStandardSlots: slots.length,
    };
  };

  const selectedEvent = useMemo(() => {
    if (!selectedEventId) return selectedEventSnapshot;
    return allEvents.find((ev) => ev.id === selectedEventId) || selectedEventSnapshot;
  }, [allEvents, selectedEventId, selectedEventSnapshot]);

  const handleEventClick = (ev: FormattedCalendarEvent) => {
    setNewScheduleModalOpen(false);
    setTemplatesModalOpen(false);
    setSelectedEventId(ev.id);
    setSelectedEventSnapshot(ev);
    setDetailsModalOpen(true);
  };

  const handleOpenNewSchedule = (dayDate?: Date, initialTime = '') => {
    if (dayDate && isPastDate(dayDate)) {
      return;
    }
    setDetailsModalOpen(false);
    setTemplatesModalOpen(false);
    setNewScheduleDate(dayDate ? toLocalDateString(dayDate) : '');
    setNewScheduleInitialTime(initialTime || '');
    setNewSchedulePreselectedHr(hrFilter !== 'ALL' ? hrFilter : null);
    setNewScheduleModalOpen(true);
  };

  const handleScheduled = (info: any) => {
    const name = info?.candidateName || 'Candidate';
    setSyncToast(`Interview scheduled for ${name}. Calendar synchronized.`);
    setTimeout(() => setSyncToast(''), 4500);
    refetch();
  };

  const formatEventTime = (dateObj: Date) => {
    return dateObj.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true });
  };

  // Agenda filtered & sorted events
  const agendaEvents = useMemo(() => {
    const now = new Date();
    const list = [...filteredEvents];

    if (agendaFilterTab === 'upcoming') {
      return list
        .filter((ev) => ev.end >= now && (statusFilter !== 'ALL' || !isInactiveInterviewStatus(ev.status)))
        .sort((a, b) => a.start.getTime() - b.start.getTime());
    }
    if (agendaFilterTab === 'month') {
      const year = currentDate.getFullYear();
      const month = currentDate.getMonth();
      return list
        .filter((ev) => ev.start.getFullYear() === year && ev.start.getMonth() === month)
        .sort((a, b) => a.start.getTime() - b.start.getTime());
    }
    if (agendaFilterTab === 'week') {
      if (currentWeekDays.length === 0) return list;
      const startW = new Date(currentWeekDays[0]);
      startW.setHours(0, 0, 0, 0);
      const endW = new Date(currentWeekDays[6]);
      endW.setHours(23, 59, 59, 999);
      return list
        .filter((ev) => ev.start >= startW && ev.start <= endW)
        .sort((a, b) => a.start.getTime() - b.start.getTime());
    }
    if (agendaFilterTab === 'past') {
      return list.filter((ev) => ev.end < now).sort((a, b) => b.start.getTime() - a.start.getTime());
    }
    return list.sort((a, b) => a.start.getTime() - b.start.getTime());
  }, [filteredEvents, agendaFilterTab, currentDate, currentWeekDays, statusFilter]);

  const groupedAgendaEvents = useMemo(() => {
    const groups: Record<string, { date: Date; events: FormattedCalendarEvent[] }> = {};
    agendaEvents.forEach((ev) => {
      const dateKey = toLocalDateString(ev.start);
      if (!groups[dateKey]) {
        groups[dateKey] = { date: ev.start, events: [] };
      }
      groups[dateKey].events.push(ev);
    });
    return Object.values(groups);
  }, [agendaEvents]);

  const activeDay = selectedDayForDayView || new Date();
  const activeDayAvailability = useMemo(
    () => getDaySlotAvailability(activeDay),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeDay, filteredEvents]
  );
  const activeDayAllDayEvents = useMemo(
    () => getEventsForDay(activeDay).filter((e) => e.isAllDay),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeDay, filteredEvents]
  );

  return (
    <div className="bg-[#F8FAFC] text-slate-800 antialiased min-h-screen font-sans flex flex-col overflow-x-clip selection:bg-rose-100 selection:text-[#D10043]">
      <Helmet>
        <title>Interview Scheduling | Mariwasa Recruitment HR Portal</title>
      </Helmet>
      <Header />

      <div className="flex flex-1 min-w-0">
        <Sidebar />

        <div className="flex-1 min-w-0 flex flex-col">
          <main className={`${portalPageClassName} min-w-0 space-y-6 overflow-x-clip`}>
            {/* ================================================================= */}
            {/* Page Header (Consistent with HR Dashboard Executive Architecture) */}
            {/* ================================================================= */}
            <header className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 text-xs font-medium text-slate-500">
                <span className="inline-flex items-center gap-2">
                  <Briefcase size={14} className="text-slate-400" />
                  <span>Recruitment</span>
                  <ChevronRight size={12} className="text-slate-400" />
                  <span className="text-slate-800 font-semibold">Interview Scheduling</span>
                </span>

                {/* Google Calendar Account Status */}
                <div className="inline-flex flex-wrap items-center gap-2 px-3 py-1.5 rounded-xl bg-white border border-slate-200/90 shadow-2xs text-xs">
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      isGoogleConnected ? 'bg-emerald-500' : 'bg-amber-400'
                    }`}
                  />
                  {isGoogleConnected ? (
                    <>
                      <span className="text-slate-600 font-medium">Google Calendar connected:</span>
                      <span className="font-semibold text-slate-900 break-all">
                        {googleAccount || 'Active account'}
                      </span>
                      <button
                        type="button"
                        onClick={handleConnectGoogleCalendar}
                        className="text-[#D10043] hover:text-[#b00038] font-semibold hover:underline cursor-pointer ml-1"
                        title="Reconnect or switch linked Google Calendar account"
                      >
                        Switch account
                      </button>
                    </>
                  ) : (
                    <>
                      <span className="text-slate-600 font-medium">Google Calendar: Not connected</span>
                      <button
                        type="button"
                        onClick={handleConnectGoogleCalendar}
                        className="text-emerald-700 hover:text-emerald-800 font-semibold hover:underline cursor-pointer ml-1"
                      >
                        Connect now
                      </button>
                    </>
                  )}
                </div>
              </div>

              <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-4">
                <div className="min-w-0">
                  <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-950 leading-tight">
                    Interview Scheduling
                  </h1>
                  <p className="text-sm text-slate-500 mt-1.5 leading-relaxed max-w-2xl">
                    Coordinate candidate interviews, monitor real-time HR panelist availability, and keep bookings synchronized with Google Calendar.
                  </p>
                </div>

                <div className="grid grid-cols-1 min-[420px]:grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 sm:gap-2.5 w-full xl:w-auto shrink-0">
                  <button
                    type="button"
                    onClick={handleManualSync}
                    disabled={isSyncing}
                    className="h-10 px-4 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 hover:border-slate-300 text-slate-700 hover:text-slate-950 text-[13px] font-semibold shadow-2xs transition-colors inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 whitespace-nowrap"
                    title="Synchronize events with Google Calendar"
                  >
                    <RefreshCw size={15} className={isSyncing ? 'animate-spin text-[#D10043]' : 'text-slate-500'} />
                    <span>{isSyncing ? 'Syncing...' : 'Sync Calendar'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setDetailsModalOpen(false);
                      setNewScheduleModalOpen(false);
                      setTemplatesModalOpen(true);
                    }}
                    className="h-10 px-4 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 hover:border-slate-300 text-slate-700 hover:text-slate-950 text-[13px] font-semibold shadow-2xs transition-colors inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
                    title="Edit default Email & SMS notification templates"
                  >
                    <MessageSquare size={15} className="text-[#D10043]" />
                    <span>Message Templates</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (viewMode === 'day' && !isPastDate(selectedDayForDayView)) {
                        handleOpenNewSchedule(selectedDayForDayView);
                      } else {
                        handleOpenNewSchedule();
                      }
                    }}
                    className="min-[420px]:col-span-2 sm:col-span-1 h-10 px-4 rounded-xl bg-[#D10043] hover:bg-[#b5003a] text-white text-[13px] font-semibold shadow-sm transition-colors inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
                  >
                    <Plus size={16} />
                    <span>New Schedule</span>
                  </button>
                </div>
              </div>
            </header>

            {/* Sync Toast Notification */}
            {syncToast && (
              <div
                role="status"
                className="px-4 py-3.5 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center gap-2.5 text-sm text-emerald-900 font-medium shadow-2xs"
              >
                <CheckCircle2 size={18} className="text-emerald-600 shrink-0" />
                <span>{syncToast}</span>
              </div>
            )}

            {/* Google Calendar Connection Prompt Banner */}
            {!isLoading && !isGoogleConnected && (
              <section className="px-5 py-4 bg-amber-50/90 border border-amber-200/90 rounded-2xl flex flex-col md:flex-row items-start md:items-center justify-between gap-4 shadow-2xs">
                <div className="flex items-start gap-3.5 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 border border-amber-200/80 flex items-center justify-center shrink-0 mt-0.5">
                    <CalendarIcon size={18} />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-sm font-semibold text-amber-950 leading-snug">
                      Connect your Google Calendar for automatic two-way sync
                    </h2>
                    <p className="text-[13px] text-amber-800/90 mt-0.5 leading-relaxed">
                      Link your Google account ({loggedInEmail || 'HR session'}) so interview invitations, personal calendar blocks, and public holidays stay updated automatically.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleConnectGoogleCalendar}
                  className="w-full md:w-auto h-10 px-4 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-[13px] font-semibold transition-colors shadow-xs inline-flex items-center justify-center gap-2 shrink-0 cursor-pointer whitespace-nowrap"
                >
                  <CalendarIcon size={15} />
                  <span>Connect Google Calendar</span>
                </button>
              </section>
            )}

            {/* ================================================================= */}
            {/* 4 Executive KPI Summary Cards                                     */}
            {/* ================================================================= */}
            <section aria-label="Scheduling overview metrics" className="grid grid-cols-1 min-[420px]:grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
              <div className="bg-white border border-slate-200/85 rounded-2xl p-4 sm:p-5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] flex flex-col justify-between">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[13px] font-medium text-slate-500">Today's sessions</span>
                  <div className="w-9 h-9 rounded-xl bg-rose-50 text-[#D10043] border border-rose-100 flex items-center justify-center shrink-0">
                    <Clock size={17} />
                  </div>
                </div>
                <div className="mt-3">
                  <p className="text-2xl sm:text-3xl font-bold text-slate-950 tabular-nums tracking-tight leading-none">
                    {metrics.todayCount}
                  </p>
                  <p className="text-xs text-slate-500 font-medium mt-2 leading-snug">
                    {hasActiveFilters ? 'Matching interviews scheduled for today' : 'Active interviews scheduled for today'}
                  </p>
                </div>
              </div>

              <div className="bg-white border border-slate-200/85 rounded-2xl p-4 sm:p-5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] flex flex-col justify-between">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[13px] font-medium text-slate-500">This week</span>
                  <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 border border-amber-100 flex items-center justify-center shrink-0">
                    <CalendarDays size={17} />
                  </div>
                </div>
                <div className="mt-3">
                  <p className="text-2xl sm:text-3xl font-bold text-slate-950 tabular-nums tracking-tight leading-none">
                    {metrics.weekCount}
                  </p>
                  <p className="text-xs text-slate-500 font-medium mt-2 leading-snug">
                    {hasActiveFilters ? 'Matching interviews this week' : 'Scheduled sessions Sunday through Saturday'}
                  </p>
                </div>
              </div>

              <div className="bg-white border border-slate-200/85 rounded-2xl p-4 sm:p-5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] flex flex-col justify-between">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[13px] font-medium text-slate-500">Upcoming interviews</span>
                  <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 border border-blue-100 flex items-center justify-center shrink-0">
                    <User size={17} />
                  </div>
                </div>
                <div className="mt-3">
                  <p className="text-2xl sm:text-3xl font-bold text-slate-950 tabular-nums tracking-tight leading-none">
                    {metrics.totalScheduled}
                  </p>
                  <p className="text-xs text-slate-500 font-medium mt-2 leading-snug">
                    Confirmed and pending future candidate sessions
                  </p>
                </div>
              </div>

              <div className="bg-white border border-slate-200/85 rounded-2xl p-4 sm:p-5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] flex flex-col justify-between">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[13px] font-medium text-slate-500">Completed</span>
                  <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 border border-emerald-100 flex items-center justify-center shrink-0">
                    <CheckCircle2 size={17} />
                  </div>
                </div>
                <div className="mt-3">
                  <p className="text-2xl sm:text-3xl font-bold text-emerald-700 tabular-nums tracking-tight leading-none">
                    {metrics.completedCount}
                  </p>
                  <p className="text-xs text-slate-500 font-medium mt-2 leading-snug">
                    Interview sessions finished and recorded
                  </p>
                </div>
              </div>
            </section>

            {/* ================================================================= */}
            {/* Unified Calendar Navigation & Labeled Filter Workspace Card       */}
            {/* ================================================================= */}
            <section
              aria-label="Calendar controls and filters"
              className="bg-white border border-slate-200/85 rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.04)] overflow-hidden"
            >
              {/* Tier 1: Date Navigation + Active Range Heading + View Mode Switcher */}
              <div className="px-4 sm:px-6 py-4 border-b border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3.5 sm:gap-4">
                <div className="flex flex-wrap items-center gap-3.5">
                  <div className="inline-flex items-center border border-slate-200/90 rounded-xl overflow-hidden bg-white shadow-2xs">
                    <button
                      type="button"
                      onClick={handlePrev}
                      className="h-9 w-9 inline-flex items-center justify-center hover:bg-slate-50 text-slate-600 hover:text-slate-950 transition-colors cursor-pointer"
                      title="Previous period"
                      aria-label="Previous period"
                    >
                      <ChevronLeft size={17} />
                    </button>
                    <button
                      type="button"
                      onClick={handleToday}
                      className="h-9 px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 hover:text-[#D10043] border-x border-slate-200/90 transition-colors cursor-pointer"
                    >
                      Today
                    </button>
                    <button
                      type="button"
                      onClick={handleNext}
                      className="h-9 w-9 inline-flex items-center justify-center hover:bg-slate-50 text-slate-600 hover:text-slate-950 transition-colors cursor-pointer"
                      title="Next period"
                      aria-label="Next period"
                    >
                      <ChevronRight size={17} />
                    </button>
                  </div>

                  <h2 className="text-lg sm:text-xl font-semibold text-slate-950 tracking-tight leading-snug">
                    {viewMode === 'day'
                      ? selectedDayForDayView.toLocaleDateString('en-US', {
                          weekday: 'long',
                          month: 'long',
                          day: 'numeric',
                          year: 'numeric',
                        })
                      : viewMode === 'week'
                        ? weekTitle
                        : viewMode === 'agenda'
                          ? `${MONTH_NAMES[currentDate.getMonth()]} ${currentDate.getFullYear()} — Agenda`
                          : `${MONTH_NAMES[currentDate.getMonth()]} ${currentDate.getFullYear()}`}
                  </h2>
                </div>

                {/* View Mode Segmented Switcher */}
                <div
                  role="tablist"
                  aria-label="Calendar layout view"
                  className="grid grid-cols-4 sm:inline-flex items-center gap-1 p-1 bg-slate-100/90 border border-slate-200/75 rounded-xl self-stretch sm:self-auto"
                >
                  {(
                    [
                      { id: 'month', label: 'Month' },
                      { id: 'week', label: 'Week' },
                      { id: 'day', label: 'Day' },
                      { id: 'agenda', label: 'Agenda' },
                    ] as const
                  ).map((mode) => {
                    const isActive = viewMode === mode.id;
                    return (
                      <button
                        key={mode.id}
                        type="button"
                        role="tab"
                        aria-selected={isActive}
                        onClick={() => setViewMode(mode.id)}
                        className={`px-2 sm:px-3.5 py-1.5 rounded-lg text-xs sm:text-[13px] transition-all cursor-pointer text-center whitespace-nowrap ${
                          isActive
                            ? 'bg-white text-[#D10043] font-semibold shadow-2xs ring-1 ring-slate-200/80'
                            : 'text-slate-600 font-medium hover:text-slate-900 hover:bg-white/50'
                        }`}
                      >
                        {mode.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Tier 2: Clean Labeled Search & Filter Controls */}
              <div className="px-4 sm:px-6 py-4 bg-slate-50/50 space-y-3.5">
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-[minmax(0,1.4fr)_minmax(190px,0.85fr)_minmax(190px,0.85fr)_minmax(190px,0.85fr)] gap-3.5">
                  <div>
                    <label
                      htmlFor="scheduling-search-input"
                      className="block text-xs font-semibold text-slate-600 mb-1.5"
                    >
                      Search interviews
                    </label>
                    <div className="relative">
                      <Search
                        size={15}
                        className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                      />
                      <input
                        id="scheduling-search-input"
                        type="text"
                        placeholder="Candidate name, email, position, or panelist..."
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        className="w-full h-10 pl-10 pr-9 bg-white border border-slate-200/90 rounded-xl text-[13.5px] text-slate-800 placeholder:text-slate-400 shadow-2xs hover:border-slate-300 focus:outline-none focus:border-[#D10043] focus:ring-3 focus:ring-[#D10043]/10 transition-all"
                      />
                      {searchQuery && (
                        <button
                          type="button"
                          onClick={() => setSearchQuery('')}
                          aria-label="Clear search"
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                        >
                          <X size={14} />
                        </button>
                      )}
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="scheduling-status-filter"
                      className="block text-xs font-semibold text-slate-600 mb-1.5"
                    >
                      Interview status
                    </label>
                    <div className="relative">
                      <Filter
                        size={14}
                        className={`absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none ${
                          statusFilter !== 'ALL' ? 'text-[#D10043]' : 'text-slate-400'
                        }`}
                      />
                      <select
                        id="scheduling-status-filter"
                        value={statusFilter}
                        onChange={(e) => setStatusFilter(e.target.value)}
                        className={`w-full h-10 pl-9 pr-9 border rounded-xl text-[13.5px] font-medium shadow-2xs focus:outline-none focus:border-[#D10043] focus:ring-3 focus:ring-[#D10043]/10 cursor-pointer appearance-none transition-all ${
                          statusFilter !== 'ALL'
                            ? 'bg-rose-50/40 border-rose-200 text-[#D10043]'
                            : 'bg-white border-slate-200/90 text-slate-700 hover:border-slate-300'
                        }`}
                      >
                        <option value="ALL">All Statuses</option>
                        <option value="SCHEDULED">Scheduled</option>
                        <option value="CONFIRMED">Confirmed by Candidate</option>
                        <option value="RESCHEDULE_REQUESTED">Reschedule Requested</option>
                        <option value="ESCALATED_TO_HR">Needs HR Follow-Up</option>
                        <option value="COMPLETED">Completed</option>
                        <option value="CANCELED">Canceled</option>
                        <option value="NO_SHOW">No-Show</option>
                      </select>
                      <ChevronDown
                        size={15}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="scheduling-source-filter"
                      className="block text-xs font-semibold text-slate-600 mb-1.5"
                    >
                      Calendar source
                    </label>
                    <div className="relative">
                      <CalendarIcon
                        size={14}
                        className={`absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none ${
                          sourceFilter !== 'ALL' ? 'text-blue-600' : 'text-slate-400'
                        }`}
                      />
                      <select
                        id="scheduling-source-filter"
                        value={sourceFilter}
                        onChange={(e) => setSourceFilter(e.target.value)}
                        className={`w-full h-10 pl-9 pr-9 border rounded-xl text-[13.5px] font-medium shadow-2xs focus:outline-none focus:border-[#D10043] focus:ring-3 focus:ring-[#D10043]/10 cursor-pointer appearance-none transition-all ${
                          sourceFilter !== 'ALL'
                            ? 'bg-blue-50/40 border-blue-200 text-blue-700'
                            : 'bg-white border-slate-200/90 text-slate-700 hover:border-slate-300'
                        }`}
                      >
                        <option value="ALL">All Sources</option>
                        <option value="INTERVIEWS">Mariwasa Interviews Only</option>
                        <option value="GOOGLE">Google Calendar Only</option>
                      </select>
                      <ChevronDown
                        size={15}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="scheduling-hr-filter"
                      className="block text-xs font-semibold text-slate-600 mb-1.5"
                    >
                      Assigned HR panelist
                    </label>
                    <div className="relative">
                      <Users
                        size={14}
                        className={`absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none ${
                          hrFilter !== 'ALL' ? 'text-emerald-600' : 'text-slate-400'
                        }`}
                      />
                      <select
                        id="scheduling-hr-filter"
                        value={hrFilter}
                        onChange={(e) => setHrFilter(e.target.value)}
                        className={`w-full h-10 pl-9 pr-9 border rounded-xl text-[13.5px] font-medium shadow-2xs focus:outline-none focus:border-[#D10043] focus:ring-3 focus:ring-[#D10043]/10 cursor-pointer appearance-none transition-all ${
                          hrFilter !== 'ALL'
                            ? 'bg-emerald-50/40 border-emerald-200 text-emerald-800'
                            : 'bg-white border-slate-200/90 text-slate-700 hover:border-slate-300'
                        }`}
                      >
                        <option value="ALL">All Google HR Panelists</option>
                        {googleInterviewers.map((hr: any) => (
                          <option key={hr.id} value={hr.id}>
                            {hr.fullname}
                          </option>
                        ))}
                      </select>
                      <ChevronDown
                        size={15}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                      />
                    </div>
                  </div>
                </div>

                {/* Active Filters Summary Strip */}
                {hasActiveFilters && (
                  <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2.5 border-t border-slate-200/70">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-slate-500 inline-flex items-center gap-1.5">
                        <Filter size={12} /> Active filters:
                      </span>

                      {searchQuery.trim() && (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-white text-slate-700 border border-slate-200">
                          Search: "{searchQuery}"
                          <button
                            type="button"
                            onClick={() => setSearchQuery('')}
                            className="hover:text-[#D10043] cursor-pointer"
                            aria-label="Remove search filter"
                          >
                            <X size={12} />
                          </button>
                        </span>
                      )}

                      {statusFilter !== 'ALL' && (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-rose-50 text-[#D10043] border border-rose-200">
                          Status: {STATUS_FILTER_LABELS[statusFilter] || statusFilter}
                          <button
                            type="button"
                            onClick={() => setStatusFilter('ALL')}
                            className="hover:text-rose-800 cursor-pointer"
                            aria-label="Remove status filter"
                          >
                            <X size={12} />
                          </button>
                        </span>
                      )}

                      {sourceFilter !== 'ALL' && (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-blue-50 text-blue-700 border border-blue-200">
                          Source: {sourceFilter === 'INTERVIEWS' ? 'Mariwasa Interviews' : 'Google Calendar'}
                          <button
                            type="button"
                            onClick={() => setSourceFilter('ALL')}
                            className="hover:text-blue-900 cursor-pointer"
                            aria-label="Remove source filter"
                          >
                            <X size={12} />
                          </button>
                        </span>
                      )}

                      {hrFilter !== 'ALL' && (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
                          Panelist: {interviewers.find((h: any) => String(h.id) === String(hrFilter))?.fullname || 'Selected HR'}
                          <button
                            type="button"
                            onClick={() => setHrFilter('ALL')}
                            className="hover:text-emerald-900 cursor-pointer"
                            aria-label="Remove panelist filter"
                          >
                            <X size={12} />
                          </button>
                        </span>
                      )}

                      <button
                        type="button"
                        onClick={handleResetFilters}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold text-slate-600 hover:text-[#D10043] bg-white hover:bg-rose-50 border border-slate-200 hover:border-rose-200 transition-colors cursor-pointer"
                      >
                        <RotateCcw size={11} />
                        <span>Reset all</span>
                      </button>
                    </div>

                    <span className="text-xs font-medium text-slate-500 tabular-nums">
                      Showing <strong className="font-semibold text-slate-900">{filteredEvents.length}</strong> of{' '}
                      <strong className="font-semibold text-slate-900">{allEvents.length}</strong> calendar entries
                    </span>
                  </div>
                )}
              </div>
            </section>

            {/* Loading State */}
            {isLoading && (
              <div className="p-10 text-center bg-white rounded-2xl border border-slate-200/85 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
                <div className="w-8 h-8 border-2 border-[#D10043] border-t-transparent rounded-full animate-spin mx-auto mb-3" />
                <p className="text-sm font-medium text-slate-600">Loading interview schedules and syncing calendar...</p>
              </div>
            )}

            {/* ================================================================= */}
            {/* Real-Time Daily Availability & Detailed Slot Inspector (Spacious) */}
            {/* ================================================================= */}
            {!isLoading && (
              <section
                aria-label="Daily interview slot availability"
                className="bg-white border border-slate-200/85 rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.04)] overflow-hidden"
              >
                <div className="px-4 sm:px-6 py-4 border-b border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="flex items-start gap-3.5 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 border border-emerald-100 flex items-center justify-center shrink-0 mt-0.5">
                      <Clock size={18} />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <h3 className="text-base font-semibold text-slate-950 tracking-tight leading-snug">
                          Daily Slot Availability
                        </h3>
                        {!activeDayAvailability.isWeekend && !activeDayAvailability.isPast && (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200/80 tabular-nums">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                            {activeDayAvailability.freeSlots.length} of {activeDayAvailability.totalStandardSlots} slots open
                          </span>
                        )}
                        {activeDayAvailability.isWeekend && (
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200/80">
                            Weekend — Non-Working Day
                          </span>
                        )}
                        {activeDayAvailability.isPast && (
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-600 border border-slate-200">
                            Past Date
                          </span>
                        )}
                      </div>
                      <p className="text-[13px] text-slate-500 mt-0.5 leading-relaxed">
                        <strong className="font-semibold text-slate-800">
                          {activeDay.toLocaleDateString('en-US', {
                            weekday: 'long',
                            month: 'long',
                            day: 'numeric',
                            year: 'numeric',
                          })}
                        </strong>{' '}
                        · Standard interview hours: Mon–Fri, 9:00 AM – 5:00 PM (12:00 PM – 1:00 PM lunch break)
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                    <div className="flex items-center gap-2">
                      <label htmlFor="slot-check-date" className="text-xs font-semibold text-slate-600 whitespace-nowrap">
                        Inspect date:
                      </label>
                      <input
                        id="slot-check-date"
                        type="date"
                        value={toLocalDateString(activeDay)}
                        onChange={(e) => {
                          if (e.target.value) {
                            const parts = e.target.value.split('-').map(Number);
                            if (parts.length === 3) {
                              const nextD = new Date(parts[0], parts[1] - 1, parts[2]);
                              setSelectedDayForDayView(nextD);
                              setCurrentDate(new Date(parts[0], parts[1] - 1, 1));
                            }
                          }
                        }}
                        className="h-9 px-3 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 shadow-2xs focus:outline-none focus:border-[#D10043] focus:ring-3 focus:ring-[#D10043]/10 cursor-pointer"
                      />
                    </div>

                    {!activeDayAvailability.isPast && !activeDayAvailability.isWeekend && (
                      <button
                        type="button"
                        onClick={() => handleOpenNewSchedule(activeDay)}
                        className="h-9 px-3.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-[#D10043] border border-rose-200/90 text-xs font-semibold transition-colors inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                      >
                        <Plus size={14} />
                        <span>Book on this date</span>
                      </button>
                    )}
                  </div>
                </div>

                <div className="p-4 sm:p-6 space-y-4">
                  {/* All-Day / Holiday Notices for Selected Day */}
                  {activeDayAllDayEvents.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 pb-3 border-b border-slate-100">
                      <span className="text-xs font-semibold text-slate-500">All-day &amp; holidays:</span>
                      {activeDayAllDayEvents.map((ev) => (
                        <button
                          key={ev.id}
                          type="button"
                          onClick={() => handleEventClick(ev)}
                          className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                            ev.isHoliday
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                              : 'bg-blue-50 text-blue-800 border-blue-200 hover:bg-blue-100'
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                              ev.isHoliday ? 'bg-emerald-600' : 'bg-blue-600'
                            }`}
                          />
                          <span>{ev.title}</span>
                          {ev.calendarName && (
                            <span className="text-slate-500 font-medium">· {ev.calendarName}</span>
                          )}
                        </button>
                      ))}
                    </div>
                  )}

                  {activeDayAvailability.isPast ? (
                    <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center gap-3 text-[13px] text-slate-600">
                      <AlertCircle size={17} className="text-slate-400 shrink-0" />
                      <span>
                        This date has already passed. Select today or an upcoming weekday above or on the calendar to inspect open booking slots.
                      </span>
                    </div>
                  ) : activeDayAvailability.isWeekend ? (
                    <div className="p-4 rounded-xl bg-amber-50/80 border border-amber-200/80 flex items-center gap-3 text-[13px] text-amber-900">
                      <CalendarIcon size={17} className="text-amber-600 shrink-0" />
                      <span>
                        Weekend (Non-Working Day) — Standard Mariwasa HR interview slots run Monday through Friday, 9:00 AM to 5:00 PM.
                      </span>
                    </div>
                  ) : (
                    /* Spacious 4-column slot grid so EVERY slot shows complete, detailed text with ZERO truncation */
                    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-3.5">
                      {activeDayAvailability.slots.map((slot) => {
                        if (slot.isFree) {
                          return (
                            <button
                              key={slot.hour}
                              type="button"
                              onClick={() => handleOpenNewSchedule(activeDay, slot.timeStr)}
                              className="p-4 rounded-xl bg-emerald-50/45 hover:bg-emerald-50 border border-emerald-200/85 hover:border-emerald-400 text-left transition-all group cursor-pointer flex flex-col justify-between gap-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/30"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <span className="text-[13px] font-semibold text-slate-900 tabular-nums leading-snug">
                                  {slot.rangeLabel}
                                </span>
                                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-100 text-emerald-800 border border-emerald-200/80 group-hover:bg-[#D10043] group-hover:text-white group-hover:border-[#D10043] transition-colors shrink-0">
                                  Available
                                </span>
                              </div>
                              <div className="flex items-center justify-between gap-2 text-xs font-medium text-emerald-700 group-hover:text-[#D10043] transition-colors">
                                <span>Open for interview booking</span>
                                <Plus size={14} className="shrink-0" />
                              </div>
                            </button>
                          );
                        }

                        const blk = slot.blockingEvent;
                        const isGoogleBlk = Boolean(blk?.isGoogleEvent);
                        const statusMeta = blk ? getInterviewStatusMeta(blk) : null;
                        const readOnly = blk ? isEventReadOnly(blk) : false;
                        const isOwner = blk ? isEventOwnedByCurrentUser(blk) : false;

                        return (
                          <button
                            key={slot.hour}
                            type="button"
                            onClick={() => blk && handleEventClick(blk)}
                            className={`p-4 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-between gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D10043]/30 ${
                              isGoogleBlk
                                ? 'bg-blue-50/50 hover:bg-blue-50 border-blue-200/90 hover:border-blue-400'
                                : 'bg-rose-50/40 hover:bg-rose-50/80 border-rose-200/90 hover:border-[#D10043]'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <span className="text-[13px] font-semibold text-slate-900 tabular-nums leading-snug">
                                {slot.rangeLabel}
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border shrink-0 ${
                                  statusMeta
                                    ? statusMeta.badgeClass
                                    : isGoogleBlk
                                      ? 'bg-blue-100 text-blue-800 border-blue-200'
                                      : 'bg-rose-100 text-[#D10043] border-rose-200'
                                }`}
                              >
                                {isGoogleBlk ? 'Google Calendar' : statusMeta?.label || 'Booked'}
                              </span>
                            </div>

                            <div className="space-y-1">
                              <p className="text-[13px] font-semibold text-slate-950 leading-snug break-words">
                                {blk
                                  ? blk.candidate_name && !blk.isGoogleEvent
                                    ? blk.candidate_name
                                    : blk.title
                                  : 'Slot occupied'}
                              </p>
                              {blk && !isGoogleBlk && blk.job_title && (
                                <p className="text-xs text-slate-600 leading-snug break-words">
                                  {blk.job_title}
                                </p>
                              )}
                              {blk && !isGoogleBlk && (
                                <p className="text-[11.5px] font-medium text-slate-500 inline-flex items-center gap-1.5 pt-0.5">
                                  {readOnly ? (
                                    <>
                                      <Lock size={11} className="text-amber-600 shrink-0" />
                                      <span>Panelist: {blk.interviewer_name || 'Other HR'} (Read-only)</span>
                                    </>
                                  ) : (
                                    <>
                                      <Users size={11} className="text-[#D10043] shrink-0" />
                                      <span>Panelist: {isOwner ? 'You' : (blk.interviewer_name || 'Assigned HR')}</span>
                                    </>
                                  )}
                                </p>
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </section>
            )}

            {/* ================================================================= */}
            {/* VIEW 1: MONTH CALENDAR VIEW                                       */}
            {/* ================================================================= */}
            {!isLoading && viewMode === 'month' && (
              <section
                aria-label="Monthly interview calendar"
                className="bg-white border border-slate-200/85 rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.04)] overflow-hidden"
              >
                {/* Compact Responsive Mobile / Tablet / Small-Laptop Month View (< xl) — ZERO horizontal overflow */}
                <div className="xl:hidden">
                  <div className="grid grid-cols-7 border-b border-slate-200/80 bg-slate-50/80 text-center divide-x divide-slate-100">
                    {DAYS_OF_WEEK.map((d, i) => (
                      <div
                        key={d}
                        className={`py-2.5 px-1 text-[11px] sm:text-xs font-semibold ${
                          i === 0 || i === 6 ? 'text-slate-400' : 'text-slate-600'
                        }`}
                      >
                        {d}
                      </div>
                    ))}
                  </div>

                  <div className="grid grid-cols-7 divide-x divide-y divide-slate-100">
                    {monthGridDays.map((dayObj, index) => {
                      const dayEvents = getEventsForDay(dayObj.date).sort(
                        (a, b) => a.start.getTime() - b.start.getTime()
                      );
                      const dayIsToday = isToday(dayObj.date);
                      const isPast = isPastDate(dayObj.date);
                      const dayAvail = getDaySlotAvailability(dayObj.date);
                      const isSelectedDay = isSameDay(dayObj.date, selectedDayForDayView);

                      return (
                        <button
                          key={index}
                          type="button"
                          onClick={() => setSelectedDayForDayView(dayObj.date)}
                          className={`min-h-[60px] sm:min-h-[78px] p-1.5 sm:p-2 flex flex-col items-center justify-between text-left transition-colors cursor-pointer ${
                            isSelectedDay
                              ? 'bg-rose-50/60 ring-2 ring-inset ring-[#D10043]/50'
                              : isPast
                                ? 'bg-slate-50/75 hover:bg-slate-100/60'
                                : dayObj.isCurrentMonth
                                  ? 'bg-white hover:bg-slate-50/70'
                                  : 'bg-slate-50/40 hover:bg-slate-50/80'
                          }`}
                        >
                          <div className="w-full flex items-center justify-center sm:justify-between gap-1">
                            <span
                              className={`w-6 h-6 sm:w-7 sm:h-7 rounded-full text-xs font-semibold inline-flex items-center justify-center ${
                                dayIsToday
                                  ? 'bg-[#D10043] text-white shadow-xs'
                                  : isPast
                                    ? 'text-slate-400'
                                    : dayObj.isCurrentMonth
                                      ? 'text-slate-900'
                                      : 'text-slate-400'
                              }`}
                            >
                              {dayObj.date.getDate()}
                            </span>
                            {!isPast && !dayAvail.isWeekend && (
                              <span
                                className={`hidden sm:inline-flex text-[10px] font-semibold px-1.5 py-0.5 rounded-full border tabular-nums ${
                                  dayAvail.freeSlots.length > 0
                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200/80'
                                    : 'bg-amber-50 text-amber-800 border-amber-200/80'
                                }`}
                              >
                                {dayAvail.freeSlots.length > 0 ? `${dayAvail.freeSlots.length}` : 'Full'}
                              </span>
                            )}
                          </div>

                          <div className="flex items-center justify-center gap-1 flex-wrap mt-1">
                            {dayEvents.slice(0, 3).map((ev) => {
                              const dotColor = ev.isHoliday
                                ? 'bg-emerald-500'
                                : ev.isGoogleEvent
                                  ? 'bg-blue-600'
                                  : ev.status === 'COMPLETED'
                                    ? 'bg-emerald-500'
                                    : isEventReadOnly(ev)
                                      ? 'bg-amber-500'
                                      : 'bg-[#D10043]';
                              return (
                                <span
                                  key={ev.id}
                                  className={`w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full ${dotColor}`}
                                />
                              );
                            })}
                            {dayEvents.length > 3 && (
                              <span className="text-[9px] font-bold text-[#D10043] tabular-nums">
                                +{dayEvents.length - 3}
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Selected Day Event Inspector Panel (below compact month grid on < xl) */}
                  {(() => {
                    const selectedDayEvs = getEventsForDay(activeDay).sort(
                      (a, b) => a.start.getTime() - b.start.getTime()
                    );
                    const isSelPast = isPastDate(activeDay);
                    const isSelWknd = activeDay.getDay() === 0 || activeDay.getDay() === 6;

                    return (
                      <div className="border-t border-slate-200 bg-slate-50/60 p-4 sm:p-5 space-y-3.5">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                          <div className="min-w-0">
                            <h3 className="text-sm sm:text-base font-semibold text-slate-950 leading-snug">
                              {activeDay.toLocaleDateString('en-US', {
                                weekday: 'long',
                                month: 'long',
                                day: 'numeric',
                                year: 'numeric',
                              })}
                            </h3>
                            <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                              {selectedDayEvs.length}{' '}
                              {selectedDayEvs.length === 1 ? 'scheduled entry' : 'scheduled entries'}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => setViewMode('day')}
                              className="h-8 px-3 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-700 hover:text-[#D10043] transition-colors cursor-pointer"
                            >
                              Open Day View
                            </button>
                            {!isSelPast && !isSelWknd && (
                              <button
                                type="button"
                                onClick={() => handleOpenNewSchedule(activeDay)}
                                className="h-8 px-3 rounded-lg bg-[#D10043] hover:bg-[#b5003a] text-white text-xs font-semibold transition-colors inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Plus size={13} />
                                <span>Book</span>
                              </button>
                            )}
                          </div>
                        </div>

                        {selectedDayEvs.length === 0 ? (
                          <div className="p-4 rounded-xl bg-white border border-dashed border-slate-200 text-center text-xs text-slate-500">
                            No interviews or calendar events on this date.
                          </div>
                        ) : (
                          <div className="space-y-2.5">
                            {selectedDayEvs.map((ev) => {
                              const isGoogle = ev.isGoogleEvent;
                              const statusMeta = getInterviewStatusMeta(ev);
                              const formatInfo = getFormatLabel(ev);
                              const readOnly = isEventReadOnly(ev);

                              return (
                                <button
                                  key={ev.id}
                                  type="button"
                                  onClick={() => handleEventClick(ev)}
                                  className="w-full text-left p-3.5 rounded-xl bg-white border border-slate-200/90 hover:border-[#D10043]/50 shadow-2xs transition-all cursor-pointer space-y-2"
                                >
                                  <div className="flex items-start justify-between gap-2 flex-wrap">
                                    <span className="text-xs font-semibold text-slate-700 tabular-nums">
                                      {ev.isAllDay
                                        ? 'All day'
                                        : `${formatEventTime(ev.start)} – ${formatEventTime(ev.end)}`}
                                    </span>
                                    <span
                                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${statusMeta.badgeClass}`}
                                    >
                                      <span className={`w-1.5 h-1.5 rounded-full ${statusMeta.dotClass}`} />
                                      <span>{statusMeta.label}</span>
                                    </span>
                                  </div>
                                  <div>
                                    <p
                                      className={`text-sm font-semibold leading-snug break-words ${
                                        statusMeta.isCanceled ? 'text-slate-500 line-through' : 'text-slate-950'
                                      }`}
                                    >
                                      {!isGoogle && ev.candidate_name ? ev.candidate_name : ev.title}
                                    </p>
                                    {!isGoogle && ev.job_title && (
                                      <p className="text-xs text-slate-600 mt-0.5 break-words">{ev.job_title}</p>
                                    )}
                                  </div>
                                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 pt-1 border-t border-slate-100">
                                    <span className="inline-flex items-center gap-1">
                                      {formatInfo.isOnline ? (
                                        <Video size={12} className="text-blue-600 shrink-0" />
                                      ) : (
                                        <MapPin size={12} className="text-slate-400 shrink-0" />
                                      )}
                                      <span className="break-words">{formatInfo.text}</span>
                                    </span>
                                    {readOnly && (
                                      <span className="inline-flex items-center gap-1 text-amber-700 font-medium">
                                        <Lock size={11} className="shrink-0" />
                                        <span>{ev.interviewer_name || 'Other HR'}</span>
                                      </span>
                                    )}
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>

                {/* Desktop 7-Column Month Grid (xl+) — Preserved Verbatim */}
                <div className="hidden xl:block overflow-x-auto">
                  <div className="min-w-[980px]">
                    {/* Days of Week Header */}
                    <div className="grid grid-cols-7 border-b border-slate-200/80 bg-slate-50/80 text-left divide-x divide-slate-100">
                      {DAYS_OF_WEEK_FULL.map((d, i) => (
                        <div
                          key={d}
                          className={`py-3 px-3.5 text-xs font-semibold ${
                            i === 0 || i === 6 ? 'text-slate-400' : 'text-slate-600'
                          }`}
                        >
                          {d}
                        </div>
                      ))}
                    </div>

                    {/* 7-column Calendar Grid */}
                    <div className="grid grid-cols-7 auto-rows-fr divide-x divide-y divide-slate-100">
                      {monthGridDays.map((dayObj, index) => {
                        const dayEvents = getEventsForDay(dayObj.date).sort(
                          (a, b) => a.start.getTime() - b.start.getTime()
                        );
                        const dayIsToday = isToday(dayObj.date);
                        const isPast = isPastDate(dayObj.date);
                        const dayAvail = getDaySlotAvailability(dayObj.date);
                        const isSelectedDay = isSameDay(dayObj.date, selectedDayForDayView);

                        return (
                          <div
                            key={index}
                            onClick={() => setSelectedDayForDayView(dayObj.date)}
                            className={`min-h-[156px] p-2.5 flex flex-col transition-colors cursor-pointer group ${
                              isSelectedDay
                                ? 'bg-rose-50/35 ring-2 ring-inset ring-[#D10043]/40'
                                : isPast
                                  ? 'bg-slate-50/75 hover:bg-slate-100/60'
                                  : dayObj.isCurrentMonth
                                    ? 'bg-white hover:bg-slate-50/60'
                                    : 'bg-slate-50/40 hover:bg-slate-50/80'
                            }`}
                          >
                            {/* Day Cell Top Bar */}
                            <div className="flex items-center justify-between gap-1.5 mb-2">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedDayForDayView(dayObj.date);
                                  setViewMode('day');
                                }}
                                className={`w-7 h-7 rounded-full text-xs font-semibold inline-flex items-center justify-center transition-colors cursor-pointer ${
                                  dayIsToday
                                    ? 'bg-[#D10043] text-white shadow-xs'
                                    : isPast
                                      ? 'text-slate-400 hover:bg-slate-200/70'
                                      : dayObj.isCurrentMonth
                                        ? 'text-slate-900 hover:bg-rose-50 hover:text-[#D10043]'
                                        : 'text-slate-400 hover:bg-slate-100'
                                }`}
                                title="Open detailed Day View"
                              >
                                {dayObj.date.getDate()}
                              </button>

                              <div className="flex items-center gap-1">
                                {!isPast && !dayAvail.isWeekend && (
                                  <>
                                    <span
                                      className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border tabular-nums ${
                                        dayAvail.freeSlots.length > 0
                                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200/80'
                                          : 'bg-amber-50 text-amber-800 border-amber-200/80'
                                      }`}
                                      title={`${dayAvail.freeSlots.length} of ${dayAvail.totalStandardSlots} standard 1-hour slots available`}
                                    >
                                      {dayAvail.freeSlots.length > 0 ? `${dayAvail.freeSlots.length} open` : 'Full'}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setSelectedDayForDayView(dayObj.date);
                                        handleOpenNewSchedule(dayObj.date);
                                      }}
                                      className="w-6 h-6 rounded-md bg-rose-50 hover:bg-[#D10043] text-[#D10043] hover:text-white opacity-0 group-hover:opacity-100 focus:opacity-100 inline-flex items-center justify-center transition-all cursor-pointer"
                                      title="Schedule interview on this date"
                                      aria-label={`Schedule interview on ${dayObj.date.toDateString()}`}
                                    >
                                      <Plus size={13} />
                                    </button>
                                  </>
                                )}
                                {!isPast && dayAvail.isWeekend && (
                                  <span className="text-[11px] font-medium text-slate-400">Weekend</span>
                                )}
                              </div>
                            </div>

                            {/* Events List in Day Cell — Multi-line readable cards, ZERO "..." truncation */}
                            <div className="space-y-1.5 flex-1">
                              {dayEvents.slice(0, 3).map((ev) => {
                                const isGoogle = ev.isGoogleEvent;
                                const isHoliday = Boolean(ev.isHoliday);
                                const isAllDay = Boolean(ev.isAllDay);
                                const statusMeta = getInterviewStatusMeta(ev);
                                const readOnly = isEventReadOnly(ev);

                                let cardStyle =
                                  'bg-rose-50/75 text-slate-900 border-l-[3px] border-l-[#D10043] border-y border-r border-rose-200/80 hover:bg-rose-50';
                                if (isHoliday) {
                                  cardStyle =
                                    'bg-emerald-50 text-emerald-950 border-l-[3px] border-l-emerald-600 border-y border-r border-emerald-200 hover:bg-emerald-100/70';
                                } else if (isGoogle) {
                                  cardStyle =
                                    'bg-blue-50/80 text-blue-950 border-l-[3px] border-l-blue-600 border-y border-r border-blue-200 hover:bg-blue-100/60';
                                } else if (ev.status === 'COMPLETED') {
                                  cardStyle =
                                    'bg-emerald-50/70 text-emerald-950 border-l-[3px] border-l-emerald-500 border-y border-r border-emerald-200/80 hover:bg-emerald-50';
                                } else if (statusMeta.isCanceled) {
                                  cardStyle =
                                    'bg-slate-100/80 text-slate-500 line-through border-l-[3px] border-l-slate-400 border-y border-r border-slate-200';
                                } else if (readOnly) {
                                  cardStyle =
                                    'bg-slate-50 text-slate-800 border-l-[3px] border-l-amber-500 border-y border-r border-slate-200 hover:bg-slate-100/80';
                                }

                                return (
                                  <button
                                    key={ev.id}
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleEventClick(ev);
                                    }}
                                    className={`w-full text-left px-2 py-1.5 rounded-lg text-[11.5px] transition-colors cursor-pointer ${cardStyle}`}
                                  >
                                    <div className="flex items-center justify-between gap-1 text-[10.5px] font-semibold opacity-80 leading-tight">
                                      <span className="tabular-nums">
                                        {isAllDay ? 'All day' : formatEventTime(ev.start)}
                                      </span>
                                      {readOnly && <Lock size={10} className="text-amber-600 shrink-0" />}
                                    </div>
                                    <p className="font-semibold leading-snug mt-0.5 break-words">
                                      {!isGoogle && ev.candidate_name ? ev.candidate_name : ev.title}
                                    </p>
                                    {!isGoogle && ev.job_title && (
                                      <p className="text-[10.5px] text-slate-600 font-medium leading-tight mt-0.5 break-words">
                                        {ev.job_title}
                                      </p>
                                    )}
                                  </button>
                                );
                              })}

                              {dayEvents.length > 3 && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedDayForDayView(dayObj.date);
                                    setViewMode('day');
                                  }}
                                  className="w-full text-left text-xs font-semibold text-[#D10043] hover:text-[#b00038] hover:underline px-1.5 py-0.5 cursor-pointer"
                                >
                                  View {dayEvents.length - 3} more {dayEvents.length - 3 === 1 ? 'session' : 'sessions'} →
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Calendar Legend Footer */}
                <div className="px-4 sm:px-6 py-3.5 border-t border-slate-100 bg-slate-50/50 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                    <span className="inline-flex items-center gap-1.5 font-medium">
                      <span className="w-2.5 h-2.5 rounded-xs bg-[#D10043]" />
                      Scheduled Interview
                    </span>
                    <span className="inline-flex items-center gap-1.5 font-medium">
                      <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500" />
                      Completed / Holiday
                    </span>
                    <span className="inline-flex items-center gap-1.5 font-medium">
                      <span className="w-2.5 h-2.5 rounded-xs bg-blue-600" />
                      Google Calendar
                    </span>
                    <span className="inline-flex items-center gap-1.5 font-medium">
                      <span className="w-2.5 h-2.5 rounded-xs bg-amber-500" />
                      Other Panelist (Read-Only)
                    </span>
                  </div>
                  <span className="text-slate-500 font-medium">
                    Click any date to inspect open slots, or click a day number to open Day View
                  </span>
                </div>
              </section>
            )}

            {/* ================================================================= */}
            {/* VIEW 2: WEEK VIEW (Spacious Columns, Full Detailed Cards)         */}
            {/* ================================================================= */}
            {!isLoading && viewMode === 'week' && (
              <section
                aria-label="Weekly interview calendar"
                className="bg-white border border-slate-200/85 rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.04)] overflow-hidden"
              >
                {/* Responsive Vertical Stacked 7-Day Week View (< xl) — ZERO horizontal overflow */}
                <div className="xl:hidden divide-y divide-slate-100">
                  {currentWeekDays.map((dayDate, idx) => {
                    const isTod = isToday(dayDate);
                    const isPast = isPastDate(dayDate);
                    const isWknd = dayDate.getDay() === 0 || dayDate.getDay() === 6;
                    const dayEvents = getEventsForDay(dayDate).sort((a, b) => a.start.getTime() - b.start.getTime());

                    return (
                      <div
                        key={idx}
                        className={`p-4 sm:p-5 space-y-3 ${isPast || isWknd ? 'bg-slate-50/50' : 'bg-white'}`}
                      >
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-2.5">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedDayForDayView(dayDate);
                                setViewMode('day');
                              }}
                              className={`w-9 h-9 rounded-xl text-sm font-bold inline-flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                                isTod
                                  ? 'bg-[#D10043] text-white shadow-xs'
                                  : isPast
                                    ? 'bg-slate-100 text-slate-500'
                                    : 'bg-slate-100 text-slate-900 hover:bg-rose-50 hover:text-[#D10043]'
                              }`}
                            >
                              {dayDate.getDate()}
                            </button>
                            <div>
                              <p className="text-sm font-semibold text-slate-950 leading-snug">
                                {DAYS_OF_WEEK_FULL[dayDate.getDay()]}
                                {isTod && (
                                  <span className="ml-2 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-rose-50 text-[#D10043] border border-rose-200">
                                    Today
                                  </span>
                                )}
                              </p>
                              <p className="text-xs text-slate-500 tabular-nums">
                                {dayEvents.length === 0
                                  ? isWknd
                                    ? 'Weekend — non-working day'
                                    : isPast
                                      ? 'No past sessions'
                                      : 'Open schedule'
                                  : `${dayEvents.length} ${dayEvents.length === 1 ? 'session' : 'sessions'}`}
                              </p>
                            </div>
                          </div>

                          {!isPast && !isWknd && (
                            <button
                              type="button"
                              onClick={() => handleOpenNewSchedule(dayDate)}
                              className="h-8 px-3 border border-slate-200 hover:border-[#D10043] bg-white hover:bg-rose-50 text-slate-700 hover:text-[#D10043] rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Plus size={13} />
                              <span>Schedule</span>
                            </button>
                          )}
                        </div>

                        {dayEvents.length > 0 && (
                          <div className="space-y-2.5 pl-0 sm:pl-11">
                            {dayEvents.map((ev) => {
                              const isGoogle = ev.isGoogleEvent;
                              const statusMeta = getInterviewStatusMeta(ev);
                              const formatInfo = getFormatLabel(ev);
                              const readOnly = isEventReadOnly(ev);
                              const isOwner = isEventOwnedByCurrentUser(ev);

                              return (
                                <button
                                  key={ev.id}
                                  type="button"
                                  onClick={() => handleEventClick(ev)}
                                  className={`w-full text-left p-3.5 rounded-xl border transition-all cursor-pointer shadow-2xs space-y-2 ${
                                    isGoogle
                                      ? 'bg-blue-50/60 border-blue-200 hover:border-blue-400'
                                      : statusMeta.isCanceled
                                        ? 'bg-slate-100/80 border-slate-200 opacity-75'
                                        : readOnly
                                          ? 'bg-slate-50 border-slate-200 hover:border-slate-400'
                                          : 'bg-white border-slate-200 hover:border-[#D10043]/60'
                                  }`}
                                >
                                  <div className="flex items-start justify-between gap-2 flex-wrap">
                                    <span className="text-xs font-semibold text-slate-600 tabular-nums">
                                      {ev.isAllDay
                                        ? 'All day'
                                        : `${formatEventTime(ev.start)} – ${formatEventTime(ev.end)}`}
                                    </span>
                                    <span
                                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${statusMeta.badgeClass}`}
                                    >
                                      <span className={`w-1.5 h-1.5 rounded-full ${statusMeta.dotClass}`} />
                                      <span>{statusMeta.label}</span>
                                    </span>
                                  </div>

                                  <div className="space-y-0.5">
                                    <h5
                                      className={`text-sm font-semibold leading-snug break-words ${
                                        statusMeta.isCanceled ? 'text-slate-500 line-through' : 'text-slate-950'
                                      }`}
                                    >
                                      {ev.candidate_name && !isGoogle ? ev.candidate_name : ev.title}
                                    </h5>
                                    <p className="text-xs text-slate-600 font-medium leading-snug break-words">
                                      {ev.job_title || (isGoogle ? 'Google Calendar' : ev.title)}
                                    </p>
                                  </div>

                                  <div className="pt-1.5 border-t border-slate-100 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                                    <span className="inline-flex items-center gap-1.5">
                                      {formatInfo.isOnline ? (
                                        <Video size={12} className="text-blue-600 shrink-0" />
                                      ) : (
                                        <MapPin size={12} className="text-slate-400 shrink-0" />
                                      )}
                                      <span className="break-words">{formatInfo.text}</span>
                                    </span>
                                    {!isGoogle && (
                                      <span className="inline-flex items-center gap-1.5 font-medium">
                                        {readOnly ? (
                                          <>
                                            <Lock size={11} className="text-amber-600 shrink-0" />
                                            <span className="text-amber-800">
                                              Panelist: {ev.interviewer_name || 'Other HR'} (Read-only)
                                            </span>
                                          </>
                                        ) : (
                                          <>
                                            <Users size={11} className="text-[#D10043] shrink-0" />
                                            <span className="text-slate-700">
                                              Panelist: {isOwner ? 'You' : (ev.interviewer_name || 'Assigned HR')}
                                            </span>
                                          </>
                                        )}
                                      </span>
                                    )}
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Desktop 7-Column Week Grid (xl+) — Preserved Verbatim */}
                <div className="hidden xl:block overflow-x-auto">
                  <div className="min-w-[1180px]">
                    {/* 7-column Header (wider Monday–Friday workweek columns) */}
                    <div className="grid grid-cols-[minmax(120px,0.72fr)_repeat(5,minmax(190px,1fr))_minmax(120px,0.72fr)] border-b border-slate-200/80 bg-slate-50/80 text-center divide-x divide-slate-100">
                      {currentWeekDays.map((d, i) => {
                        const isTod = isToday(d);
                        const isPast = isPastDate(d);
                        const isWknd = d.getDay() === 0 || d.getDay() === 6;
                        const dayEvents = getEventsForDay(d);

                        return (
                          <div key={i} className={`py-3.5 px-2.5 ${isPast || isWknd ? 'bg-slate-50/60' : ''}`}>
                            <p className="text-xs font-semibold text-slate-500">
                              {DAYS_OF_WEEK[d.getDay()]}
                            </p>
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedDayForDayView(d);
                                setViewMode('day');
                              }}
                              className={`mt-1 w-8 h-8 rounded-full text-sm font-bold inline-flex items-center justify-center transition-colors cursor-pointer ${
                                isTod
                                  ? 'bg-[#D10043] text-white shadow-xs'
                                  : isPast
                                    ? 'text-slate-400 hover:bg-slate-200/70'
                                    : 'text-slate-950 hover:bg-rose-50 hover:text-[#D10043]'
                              }`}
                              title="Open Day View"
                            >
                              {d.getDate()}
                            </button>
                            <p className="mt-1 text-[11.5px] font-medium text-slate-500 tabular-nums">
                              {dayEvents.length === 0
                                ? isWknd
                                  ? 'Weekend'
                                  : 'No sessions'
                                : `${dayEvents.length} ${dayEvents.length === 1 ? 'session' : 'sessions'}`}
                            </p>
                          </div>
                        );
                      })}
                    </div>

                    {/* 7-column Week Schedule Body */}
                    <div className="grid grid-cols-[minmax(120px,0.72fr)_repeat(5,minmax(190px,1fr))_minmax(120px,0.72fr)] divide-x divide-slate-100 min-h-[520px]">
                      {currentWeekDays.map((dayDate, colIdx) => {
                        const isPast = isPastDate(dayDate);
                        const isWknd = dayDate.getDay() === 0 || dayDate.getDay() === 6;
                        const dayEvents = getEventsForDay(dayDate).sort((a, b) => a.start.getTime() - b.start.getTime());

                        return (
                          <div
                            key={colIdx}
                            className={`p-3 flex flex-col justify-between gap-3 ${
                              isPast || isWknd ? 'bg-slate-50/55' : 'bg-white'
                            }`}
                          >
                            <div className="space-y-2.5 flex-1">
                              {dayEvents.length === 0 ? (
                                <div className="py-10 px-2 text-center flex flex-col items-center justify-center text-slate-400">
                                  <CalendarIcon size={18} className="mb-1.5 opacity-45" />
                                  <span className="text-xs font-medium">
                                    {isWknd ? 'Non-working day' : isPast ? 'No past sessions' : 'Open schedule'}
                                  </span>
                                </div>
                              ) : (
                                dayEvents.map((ev) => {
                                  const isGoogle = ev.isGoogleEvent;
                                  const statusMeta = getInterviewStatusMeta(ev);
                                  const formatInfo = getFormatLabel(ev);
                                  const readOnly = isEventReadOnly(ev);
                                  const isOwner = isEventOwnedByCurrentUser(ev);

                                  return (
                                    <button
                                      key={ev.id}
                                      type="button"
                                      onClick={() => handleEventClick(ev)}
                                      className={`w-full text-left p-3 rounded-xl border transition-all cursor-pointer shadow-2xs hover:shadow-xs space-y-2 ${
                                        isGoogle
                                          ? 'bg-blue-50/60 border-blue-200 hover:border-blue-400'
                                          : statusMeta.isCanceled
                                            ? 'bg-slate-100/80 border-slate-200 opacity-75'
                                            : readOnly
                                              ? 'bg-slate-50 border-slate-200 hover:border-slate-400'
                                              : 'bg-white border-slate-200 hover:border-[#D10043]/60'
                                      }`}
                                    >
                                      <div className="flex items-start justify-between gap-1.5 flex-wrap">
                                        <span className="text-[11.5px] font-semibold text-slate-600 tabular-nums">
                                          {ev.isAllDay
                                            ? 'All day'
                                            : `${formatEventTime(ev.start)} – ${formatEventTime(ev.end)}`}
                                        </span>
                                        <span
                                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold border ${statusMeta.badgeClass}`}
                                        >
                                          <span className={`w-1.5 h-1.5 rounded-full ${statusMeta.dotClass}`} />
                                          <span>{statusMeta.label}</span>
                                        </span>
                                      </div>

                                      <div className="space-y-0.5">
                                        <h5
                                          className={`text-[13px] font-semibold leading-snug break-words ${
                                            statusMeta.isCanceled ? 'text-slate-500 line-through' : 'text-slate-950'
                                          }`}
                                        >
                                          {ev.candidate_name && !isGoogle ? ev.candidate_name : ev.title}
                                        </h5>
                                        <p className="text-xs text-slate-600 font-medium leading-snug break-words">
                                          {ev.job_title || (isGoogle ? 'Google Calendar' : ev.title)}
                                        </p>
                                      </div>

                                      <div className="pt-1.5 border-t border-slate-100 space-y-1 text-[11.5px] text-slate-600">
                                        <p className="flex items-start gap-1.5 leading-snug break-words">
                                          {formatInfo.isOnline ? (
                                            <Video size={12} className="text-blue-600 shrink-0 mt-0.5" />
                                          ) : (
                                            <MapPin size={12} className="text-slate-400 shrink-0 mt-0.5" />
                                          )}
                                          <span>{formatInfo.text}</span>
                                        </p>
                                        {!isGoogle && (
                                          <p className="flex items-start gap-1.5 font-medium leading-snug break-words">
                                            {readOnly ? (
                                              <>
                                                <Lock size={11} className="text-amber-600 shrink-0 mt-0.5" />
                                                <span className="text-amber-800">
                                                  Panelist: {ev.interviewer_name || 'Other HR'} (Read-only)
                                                </span>
                                              </>
                                            ) : (
                                              <>
                                                <Users size={11} className="text-[#D10043] shrink-0 mt-0.5" />
                                                <span className="text-slate-700">
                                                  Panelist: {isOwner ? 'You' : (ev.interviewer_name || 'Assigned HR')}
                                                </span>
                                              </>
                                            )}
                                          </p>
                                        )}
                                      </div>
                                    </button>
                                  );
                                })
                              )}
                            </div>

                            {!isPast && !isWknd && (
                              <button
                                type="button"
                                onClick={() => handleOpenNewSchedule(dayDate)}
                                className="w-full py-2 border border-dashed border-slate-200 hover:border-[#D10043] text-slate-500 hover:text-[#D10043] hover:bg-rose-50/40 rounded-xl text-xs font-semibold transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer"
                              >
                                <Plus size={13} />
                                <span>Schedule</span>
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </section>
            )}

            {/* ================================================================= */}
            {/* VIEW 3: DAY TIMELINE VIEW (Full Details, Zero Truncation)         */}
            {/* ================================================================= */}
            {!isLoading && viewMode === 'day' && (() => {
              const isDayPast = isPastDate(selectedDayForDayView);
              const isDayWeekend = selectedDayForDayView.getDay() === 0 || selectedDayForDayView.getDay() === 6;
              const dayTotalCount = getEventsForDay(selectedDayForDayView).length;

              return (
                <section
                  aria-label="Daily interview timeline"
                  className="bg-white border border-slate-200/85 rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.04)] overflow-hidden"
                >
                  <div className="px-4 sm:px-6 py-4 sm:py-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <h3 className="text-lg sm:text-xl font-semibold text-slate-950 tracking-tight">
                          {selectedDayForDayView.toLocaleDateString('en-US', {
                            weekday: 'long',
                            month: 'long',
                            day: 'numeric',
                            year: 'numeric',
                          })}
                        </h3>
                        {isDayPast && (
                          <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-600 border border-slate-200">
                            Past Date
                          </span>
                        )}
                        {isDayWeekend && !isDayPast && (
                          <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                            Weekend
                          </span>
                        )}
                      </div>
                      <p className="text-[13px] text-slate-500 mt-1">
                        {dayTotalCount} scheduled {dayTotalCount === 1 ? 'session' : 'sessions'} on this date
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5">
                      <input
                        type="date"
                        aria-label="Choose day view date"
                        value={toLocalDateString(selectedDayForDayView)}
                        onChange={(e) => {
                          if (e.target.value) {
                            const parts = e.target.value.split('-');
                            setSelectedDayForDayView(
                              new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10))
                            );
                          }
                        }}
                        className="h-9 px-3 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 shadow-2xs focus:outline-none focus:border-[#D10043] cursor-pointer"
                      />

                      {!isDayPast && !isDayWeekend && (
                        <button
                          type="button"
                          onClick={() => handleOpenNewSchedule(selectedDayForDayView)}
                          className="h-9 px-4 bg-[#D10043] hover:bg-[#b5003a] text-white rounded-xl text-xs font-semibold transition-colors inline-flex items-center gap-1.5 shadow-xs cursor-pointer"
                        >
                          <Plus size={14} />
                          <span>Schedule on this day</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Hourly Timeline Rows */}
                  <div className="divide-y divide-slate-100">
                    {WORKING_HOURS.map((slot) => {
                      const slotStart = new Date(
                        selectedDayForDayView.getFullYear(),
                        selectedDayForDayView.getMonth(),
                        selectedDayForDayView.getDate(),
                        slot.hour,
                        0,
                        0,
                        0
                      );
                      const slotEnd = new Date(
                        selectedDayForDayView.getFullYear(),
                        selectedDayForDayView.getMonth(),
                        selectedDayForDayView.getDate(),
                        slot.hour + 1,
                        0,
                        0,
                        0
                      );
                      const hourEvents = getEventsForDay(selectedDayForDayView).filter((ev) => {
                        if (ev.isAllDay) return false;
                        return ev.start < slotEnd && ev.end > slotStart;
                      });

                      return (
                        <div
                          key={slot.hour}
                          className="px-4 sm:px-6 py-3.5 sm:py-4 flex flex-col md:flex-row md:items-start gap-3 sm:gap-4 hover:bg-slate-50/40 transition-colors"
                        >
                          {/* Time Column */}
                          <div className="md:w-40 shrink-0 pt-0.5">
                            <span className="text-[13px] font-semibold text-slate-900 tabular-nums block">
                              {slot.rangeLabel}
                            </span>
                            {slot.isLunch && (
                              <span className="inline-flex items-center mt-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200/80">
                                Lunch Break
                              </span>
                            )}
                          </div>

                          {/* Slot Content */}
                          <div className="flex-1 min-w-0">
                            {hourEvents.length === 0 ? (
                              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3.5 bg-slate-50/60 border border-dashed border-slate-200 rounded-xl">
                                <span className="text-[13px] text-slate-500 font-medium">
                                  {slot.isLunch
                                    ? 'Protected lunch break window — no interviews booked'
                                    : isDayWeekend
                                      ? 'Weekend — non-working hours'
                                      : isDayPast
                                        ? 'No interview recorded during this hour'
                                        : 'Available time slot — open for scheduling'}
                                </span>
                                {!slot.isLunch && !isDayPast && !isDayWeekend && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleOpenNewSchedule(
                                        selectedDayForDayView,
                                        `${String(slot.hour).padStart(2, '0')}:00`
                                      )
                                    }
                                    className="h-8 px-3 bg-white hover:bg-rose-50 text-slate-700 hover:text-[#D10043] border border-slate-200 hover:border-rose-200 rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                                  >
                                    <Plus size={13} />
                                    <span>Schedule at {slot.label}</span>
                                  </button>
                                )}
                              </div>
                            ) : (
                              <div className="space-y-3">
                                {hourEvents.map((ev) => {
                                  const isGoogle = ev.isGoogleEvent;
                                  const statusMeta = getInterviewStatusMeta(ev);
                                  const formatInfo = getFormatLabel(ev);
                                  const readOnly = isEventReadOnly(ev);
                                  const isOwner = isEventOwnedByCurrentUser(ev);

                                  return (
                                    <div
                                      key={ev.id}
                                      onClick={() => handleEventClick(ev)}
                                      className="p-4 bg-white hover:bg-rose-50/25 border border-slate-200/90 hover:border-[#D10043]/50 rounded-xl cursor-pointer transition-all flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-2xs"
                                    >
                                      <div className="flex items-start gap-3.5 min-w-0 flex-1">
                                        <div
                                          className={`w-10 h-10 rounded-xl border flex items-center justify-center font-semibold text-xs shrink-0 mt-0.5 ${
                                            isGoogle
                                              ? 'bg-blue-50 text-blue-700 border-blue-200'
                                              : 'bg-rose-50 text-[#D10043] border-rose-200/80'
                                          }`}
                                        >
                                          {isGoogle ? 'GC' : getInitials(ev.candidate_name || ev.title)}
                                        </div>

                                        <div className="min-w-0 flex-1 space-y-1.5">
                                          <div className="flex items-center gap-2 flex-wrap">
                                            <h4
                                              className={`text-sm font-semibold leading-snug break-words ${
                                                statusMeta.isCanceled ? 'text-slate-500 line-through' : 'text-slate-950'
                                              }`}
                                            >
                                              {ev.candidate_name && !isGoogle ? ev.candidate_name : ev.title}
                                            </h4>
                                            <span
                                              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold border ${statusMeta.badgeClass}`}
                                            >
                                              <span className={`w-1.5 h-1.5 rounded-full ${statusMeta.dotClass}`} />
                                              <span>{statusMeta.label}</span>
                                            </span>
                                            {readOnly && (
                                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                                                <Lock size={11} />
                                                <span>Read-only ({ev.interviewer_name || 'Other HR'})</span>
                                              </span>
                                            )}
                                          </div>

                                          <p className="text-[13px] text-slate-700 font-medium leading-snug break-words">
                                            {ev.job_title ? `${ev.job_title} — ` : ''}
                                            <span className="text-slate-500">{ev.title}</span>
                                          </p>

                                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600 pt-0.5">
                                            <span className="inline-flex items-center gap-1.5 font-medium tabular-nums">
                                              <Clock size={13} className="text-slate-400 shrink-0" />
                                              {formatEventTime(ev.start)} – {formatEventTime(ev.end)}
                                            </span>

                                            <span className="inline-flex items-center gap-1.5">
                                              {formatInfo.isOnline ? (
                                                <Video size={13} className="text-blue-600 shrink-0" />
                                              ) : (
                                                <MapPin size={13} className="text-slate-400 shrink-0" />
                                              )}
                                              <span className="break-words">{formatInfo.text}</span>
                                            </span>

                                            {!isGoogle && (
                                              <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                                                <Users size={13} className="text-[#D10043] shrink-0" />
                                                <span>
                                                  Panelist: {isOwner ? 'You' : (ev.interviewer_name || 'Assigned HR')}
                                                </span>
                                              </span>
                                            )}

                                            {!isGoogle && ev.candidate_email && !ev.candidate_email.endsWith('.local') && (
                                              <span className="inline-flex items-center gap-1.5 text-slate-500 break-all">
                                                <Mail size={13} className="text-slate-400 shrink-0" />
                                                <span>{ev.candidate_email}</span>
                                              </span>
                                            )}

                                            {!isGoogle && ev.candidate_phone && (
                                              <span className="inline-flex items-center gap-1.5 text-slate-500">
                                                <Phone size={13} className="text-slate-400 shrink-0" />
                                                <span>{ev.candidate_phone}</span>
                                              </span>
                                            )}
                                          </div>
                                        </div>
                                      </div>

                                      <div className="flex items-center justify-end w-full lg:w-auto shrink-0">
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            handleEventClick(ev);
                                          }}
                                          className="w-full lg:w-auto h-9 px-3.5 bg-white hover:bg-slate-50 text-slate-700 hover:text-[#D10043] border border-slate-200 hover:border-rose-200 rounded-xl text-xs font-semibold shadow-2xs transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                                        >
                                          {readOnly ? (
                                            <>
                                              <Lock size={12} className="text-amber-600" />
                                              <span>View Details</span>
                                            </>
                                          ) : (
                                            <>
                                              <span>Manage Interview</span>
                                              <ChevronRight size={14} />
                                            </>
                                          )}
                                        </button>
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              );
            })()}

            {/* ================================================================= */}
            {/* VIEW 4: AGENDA LIST VIEW (Full Details, Zero Truncation)          */}
            {/* ================================================================= */}
            {!isLoading && viewMode === 'agenda' && (
              <section
                aria-label="Interview agenda list"
                className="bg-white border border-slate-200/85 rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.04)] overflow-hidden"
              >
                <div className="px-4 sm:px-6 py-4 sm:py-5 border-b border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div>
                    <h3 className="text-lg font-semibold text-slate-950 tracking-tight">
                      Schedule Agenda
                    </h3>
                    <p className="text-[13px] text-slate-500 mt-1">
                      Complete chronological list of candidate interviews and synchronized calendar events.
                    </p>
                  </div>

                  <div
                    role="tablist"
                    aria-label="Agenda time filter"
                    className="flex items-center gap-1 p-1 bg-slate-100/90 border border-slate-200/75 rounded-xl overflow-x-auto max-w-full sm:inline-flex sm:flex-wrap sm:self-start lg:self-auto"
                  >
                    {(
                      [
                        { id: 'upcoming', label: 'All Upcoming' },
                        { id: 'month', label: 'This Month' },
                        { id: 'week', label: 'This Week' },
                        { id: 'past', label: 'Past Sessions' },
                      ] as const
                    ).map((tab) => {
                      const isActive = agendaFilterTab === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          role="tab"
                          aria-selected={isActive}
                          onClick={() => setAgendaFilterTab(tab.id)}
                          className={`px-3 py-1.5 rounded-lg text-xs transition-all cursor-pointer whitespace-nowrap ${
                            isActive
                              ? 'bg-white text-[#D10043] font-semibold shadow-2xs ring-1 ring-slate-200/80'
                              : 'text-slate-600 font-medium hover:text-slate-900'
                          }`}
                        >
                          {tab.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="p-4 sm:p-6">
                  {groupedAgendaEvents.length === 0 ? (
                    <div className="py-16 text-center flex flex-col items-center justify-center">
                      <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mb-3.5">
                        <CalendarIcon size={22} />
                      </div>
                      <h4 className="text-base font-semibold text-slate-900">
                        No sessions found for this agenda view
                      </h4>
                      <p className="text-sm text-slate-500 mt-1 max-w-md leading-relaxed">
                        Try adjusting your status or panelist filters, or click below to schedule a new candidate interview.
                      </p>
                      <button
                        type="button"
                        onClick={() => handleOpenNewSchedule(new Date())}
                        className="mt-4 h-10 px-4 bg-[#D10043] hover:bg-[#b5003a] text-white rounded-xl text-xs font-semibold transition-colors inline-flex items-center gap-1.5 shadow-xs cursor-pointer"
                      >
                        <Plus size={15} />
                        <span>Schedule Interview</span>
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-6">
                      {groupedAgendaEvents.map((group) => {
                        const isGroupToday = isToday(group.date);
                        const isGroupPast = isPastDate(group.date);

                        return (
                          <div key={toLocalDateString(group.date)} className="space-y-3">
                            {/* Date Group Divider */}
                            <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                              <span
                                className={`px-3 py-1 rounded-lg text-xs font-semibold leading-snug ${
                                  isGroupToday
                                    ? 'bg-[#D10043] text-white shadow-2xs'
                                    : isGroupPast
                                      ? 'bg-slate-100 text-slate-600 border border-slate-200'
                                      : 'bg-slate-100 text-slate-800 border border-slate-200'
                                }`}
                              >
                                {isGroupToday ? 'Today · ' : ''}
                                {group.date.toLocaleDateString('en-US', {
                                  weekday: 'long',
                                  month: 'long',
                                  day: 'numeric',
                                  year: 'numeric',
                                })}
                                {isGroupPast && !isGroupToday ? ' (Past)' : ''}
                              </span>
                              <div className="h-px bg-slate-200/70 flex-1" />
                              <span className="text-xs font-semibold text-slate-500 tabular-nums shrink-0">
                                {group.events.length} {group.events.length === 1 ? 'session' : 'sessions'}
                              </span>
                            </div>

                            {/* Detailed Session Cards */}
                            <div className="space-y-3">
                              {group.events.map((ev) => {
                                const isGoogle = ev.isGoogleEvent;
                                const statusMeta = getInterviewStatusMeta(ev);
                                const formatInfo = getFormatLabel(ev);
                                const readOnly = isEventReadOnly(ev);
                                const isOwner = isEventOwnedByCurrentUser(ev);

                                return (
                                  <div
                                    key={ev.id}
                                    onClick={() => handleEventClick(ev)}
                                    className="p-4 sm:p-5 bg-white hover:bg-rose-50/20 border border-slate-200/90 hover:border-[#D10043]/50 rounded-xl cursor-pointer transition-all flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-2xs"
                                  >
                                    <div className="flex items-start gap-3 sm:gap-4 min-w-0 flex-1">
                                      <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-xl bg-slate-50 border border-slate-200/90 text-center flex flex-col items-center justify-center shrink-0">
                                        <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                                          {ev.start.toLocaleString('en-US', { month: 'short' })}
                                        </span>
                                        <span className="text-lg font-bold text-slate-950 leading-none mt-0.5 tabular-nums">
                                          {ev.start.getDate()}
                                        </span>
                                      </div>

                                      <div className="min-w-0 flex-1 space-y-1.5">
                                        <div className="flex items-center gap-2 flex-wrap">
                                          <h4
                                            className={`text-[15px] font-semibold leading-snug break-words ${
                                              statusMeta.isCanceled ? 'text-slate-500 line-through' : 'text-slate-950'
                                            }`}
                                          >
                                            {ev.candidate_name && !isGoogle ? ev.candidate_name : ev.title}
                                          </h4>
                                          <span
                                            className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold border ${statusMeta.badgeClass}`}
                                          >
                                            <span className={`w-1.5 h-1.5 rounded-full ${statusMeta.dotClass}`} />
                                            <span>{statusMeta.label}</span>
                                          </span>
                                          {readOnly && (
                                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                                              <Lock size={11} />
                                              <span>Read-only ({ev.interviewer_name || 'Other HR'})</span>
                                            </span>
                                          )}
                                        </div>

                                        <p className="text-[13px] text-slate-700 font-medium leading-snug break-words">
                                          {ev.job_title ? `${ev.job_title} — ` : ''}
                                          <span className="text-slate-500">{ev.title}</span>
                                        </p>

                                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600 pt-1">
                                          <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700 tabular-nums">
                                            <Clock size={13} className="text-[#D10043] shrink-0" />
                                            {ev.isAllDay
                                              ? 'All-day event'
                                              : `${formatEventTime(ev.start)} – ${formatEventTime(ev.end)}`}
                                          </span>

                                          <span className="inline-flex items-center gap-1.5">
                                            {formatInfo.isOnline ? (
                                              <Video size={13} className="text-blue-600 shrink-0" />
                                            ) : (
                                              <MapPin size={13} className="text-slate-400 shrink-0" />
                                            )}
                                            <span className="break-words">{formatInfo.text}</span>
                                          </span>

                                          {!isGoogle && (
                                            <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                                              <Users size={13} className="text-[#D10043] shrink-0" />
                                              <span>
                                                Assigned panelist: {isOwner ? 'You' : (ev.interviewer_name || 'Assigned HR')}
                                              </span>
                                            </span>
                                          )}

                                          {!isGoogle && ev.candidate_email && !ev.candidate_email.endsWith('.local') && (
                                            <span className="inline-flex items-center gap-1.5 text-slate-500 break-all">
                                              <Mail size={13} className="text-slate-400 shrink-0" />
                                              <span>{ev.candidate_email}</span>
                                            </span>
                                          )}
                                        </div>
                                      </div>
                                    </div>

                                    <div className="flex items-center justify-end w-full lg:w-auto shrink-0">
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          handleEventClick(ev);
                                        }}
                                        className="w-full lg:w-auto h-9 px-4 bg-white hover:bg-slate-50 text-slate-700 hover:text-[#D10043] border border-slate-200 hover:border-rose-200 rounded-xl text-xs font-semibold shadow-2xs transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                                      >
                                        {readOnly ? (
                                          <>
                                            <Lock size={12} className="text-amber-600" />
                                            <span>View Details</span>
                                          </>
                                        ) : (
                                          <>
                                            <span>Manage Interview</span>
                                            <ChevronRight size={14} />
                                          </>
                                        )}
                                      </button>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </section>
            )}
          </main>
        </div>
      </div>

      {/* Details & Reschedule Modal */}
      <InterviewDetailsModal
        isOpen={detailsModalOpen}
        onClose={() => setDetailsModalOpen(false)}
        interview={selectedEvent}
        onStatusChanged={refetch}
      />

      {/* New Schedule Modal */}
      <NewScheduleModal
        isOpen={newScheduleModalOpen}
        onClose={() => setNewScheduleModalOpen(false)}
        initialDate={newScheduleDate}
        initialTime={newScheduleInitialTime}
        initialInterviewerId={newSchedulePreselectedHr}
        onScheduled={handleScheduled}
      />

      {/* Editable Email & SMS Templates Modal */}
      <NotificationTemplatesModal
        isOpen={templatesModalOpen}
        onClose={() => setTemplatesModalOpen(false)}
      />
    </div>
  );
};

export default HRSchedulingPage;
