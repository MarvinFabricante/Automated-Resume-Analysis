import { portalPageClassName } from '@/styles/portal';
import React, { useState, useMemo } from 'react';
import { Helmet } from 'react-helmet-async';
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Plus,
  RefreshCw,
  Search,
  Filter,
  Clock,
  User,
  CheckCircle2,
  AlertCircle,
  CalendarDays,
  Users,
  X,
  RotateCcw,
  Lock,
  MessageSquare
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
  useGetHRInterviewersQuery
} from '../../redux/api/apiSlice';
import { API_BASE_URL } from '../../services/api';
import {
  isInactiveInterviewStatus,
  isUpcomingInterview,
} from '../../utils/interviewUtils';

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

const DAYS_OF_WEEK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const WORKING_HOURS = [
  { hour: 9, label: '09:00 AM' },
  { hour: 10, label: '10:00 AM' },
  { hour: 11, label: '11:00 AM' },
  { hour: 12, label: '12:00 PM', isLunch: true },
  { hour: 13, label: '01:00 PM' },
  { hour: 14, label: '02:00 PM' },
  { hour: 15, label: '03:00 PM' },
  { hour: 16, label: '04:00 PM' },
];

export interface FormattedCalendarEvent {
  id: string;
  rawId: string | number;
  isGoogleEvent: boolean;
  isAllDay?: boolean;
  isHoliday?: boolean;
  calendarName?: string;
  title: string;
  candidate_name: string;
  candidate_email: string;
  candidate_phone: string;
  job_title: string;
  status: string;
  start: Date;
  end: Date;
  start_time: string;
  end_time: string;
  location?: string;
  meeting_link?: string;
  html_link?: string;
  google_event_id?: string;
  description?: string;
  interviewer_id?: number;
  interviewer_name?: string;
  interviewer_email?: string;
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

  // Modals state
  const [detailsModalOpen, setDetailsModalOpen] = useState<boolean>(false);
  const [selectedEvent, setSelectedEvent] = useState<FormattedCalendarEvent | null>(null);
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
  const isAdmin = userRole === 'ADMIN' || userRole === 'SUPERADMIN';
  const currentUserId = useSelector((state: RootState) => state.auth?.user) || loggedInEmail || String(loggedInUserId);

  // Scope calendar feed and Google status queries by currentUserId so switching accounts never shows a cached calendar from a previous user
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
    if (typeof window !== 'undefined' && window.location.search.includes('google_linked=success')) {
      setSyncToast('Google Calendar connected and synchronized in real time!');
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

  // Trigger manual sync
  const handleManualSync = async () => {
    try {
      await syncGoogleCalendar().unwrap();
      setSyncToast('Calendar synchronized with Google Calendar!');
      setTimeout(() => setSyncToast(''), 4000);
      refetch();
    } catch {
      setSyncToast('Sync completed with local system.');
      setTimeout(() => setSyncToast(''), 4000);
    }
  };

  // Combine and format all events
  const allEvents: FormattedCalendarEvent[] = useMemo(() => {
    const list: FormattedCalendarEvent[] = [];

    // System interviews
    interviews.forEach((iv: any) => {
      const start = new Date(iv.start_time);
      const end = new Date(iv.end_time);
      list.push({
        id: `iv-${iv.id}`,
        rawId: iv.id,
        isGoogleEvent: false,
        title: iv.title || 'Interview Session',
        candidate_name: iv.candidate_name,
        candidate_email: iv.candidate_email,
        candidate_phone: iv.candidate_phone,
        job_title: iv.job_title,
        status: iv.status || 'SCHEDULED',
        start,
        end,
        start_time: iv.start_time,
        end_time: iv.end_time,
        location: iv.location,
        meeting_link: iv.meeting_link,
        google_event_id: iv.google_event_id,
        description: iv.description,
        interviewer_id: iv.interviewer_id,
        interviewer_name: iv.interviewer_name,
        interviewer_email: iv.interviewer_email,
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
        logs: iv.logs || []
      });
    });

    // Google Calendar external events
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
            // Google all-day end date is exclusive (next day); subtract 1 day for inclusive end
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
          type: 'google'
        });
      }
    });

    return list;
  }, [interviews, googleEvents]);

  // Filter events based on search and filters
  const filteredEvents = useMemo(() => {
    return allEvents.filter((ev) => {
      // HR Panelist Filter & Per-User Google Calendar Event Ownership
      if (hrFilter !== 'ALL') {
        if (!ev.interviewer_id || String(ev.interviewer_id) !== String(hrFilter)) {
          return false;
        }
      } else if (ev.isGoogleEvent && loggedInUserId && ev.interviewer_id && ev.interviewer_id !== loggedInUserId) {
        // Strictly display only the logged-in HR user's own Google Calendar events
        return false;
      }

      // Source filter
      if (sourceFilter === 'INTERVIEWS' && ev.isGoogleEvent) return false;
      if (sourceFilter === 'GOOGLE' && !ev.isGoogleEvent) return false;

      // Status filter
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
        } else {
          if (statusFilter === 'CANCELED') {
            if (evStatus !== 'CANCELED' && evStatus !== 'CANCELLED') return false;
          } else if (evStatus !== statusFilter) {
            return false;
          }
        }
      }

      // Search query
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
  }, [allEvents, sourceFilter, statusFilter, hrFilter, searchQuery]);

  const hasActiveFilters = searchQuery.trim() !== '' || statusFilter !== 'ALL' || sourceFilter !== 'ALL' || hrFilter !== 'ALL';

  const handleResetFilters = () => {
    setSearchQuery('');
    setStatusFilter('ALL');
    setSourceFilter('ALL');
    setHrFilter('ALL');
  };

  // Metrics computation dynamically from filtered interview dataset (strictly system interviews, excluding external Google events)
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

  // Month View calendar grid calculation
  const monthGridDays = useMemo(() => {
    const year = currentDate.getFullYear();
    const month = currentDate.getMonth();

    const firstDayIndex = new Date(year, month, 1).getDay();
    const daysInCurrentMonth = new Date(year, month + 1, 0).getDate();
    const daysInPrevMonth = new Date(year, month, 0).getDate();

    const days: { date: Date; isCurrentMonth: boolean }[] = [];

    // Prev month overflow days
    for (let i = firstDayIndex - 1; i >= 0; i--) {
      const d = new Date(year, month - 1, daysInPrevMonth - i);
      days.push({ date: d, isCurrentMonth: false });
    }

    // Current month days
    for (let i = 1; i <= daysInCurrentMonth; i++) {
      const d = new Date(year, month, i);
      days.push({ date: d, isCurrentMonth: true });
    }

    // Next month overflow days
    const remainingSlots = 42 - days.length;
    for (let i = 1; i <= remainingSlots; i++) {
      const d = new Date(year, month + 1, i);
      days.push({ date: d, isCurrentMonth: false });
    }

    return days;
  }, [currentDate]);

  // Week View calculation
  const currentWeekDays = useMemo(() => {
    const curr = new Date(currentDate);
    const day = curr.getDay(); // 0 is Sunday
    const sunday = new Date(curr);
    sunday.setDate(curr.getDate() - day);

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
    const startM = start.toLocaleString('en-US', { month: 'short' });
    const endM = end.toLocaleString('en-US', { month: 'short' });
    if (startM === endM) {
      return `${startM} ${start.getDate()} – ${end.getDate()}, ${start.getFullYear()}`;
    }
    return `${startM} ${start.getDate()} – ${endM} ${end.getDate()}, ${end.getFullYear()}`;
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
      const endLabel = `${slot.hour + 1 > 12 ? String(slot.hour + 1 - 12).padStart(2, '0') : String(slot.hour + 1).padStart(2, '0')}:00 ${slot.hour + 1 >= 12 ? 'PM' : 'AM'}`;
      const blockingEvent = activeTimedEvents.find((ev) => ev.start < slotEnd && ev.end > slotStart);
      return {
        hour: slot.hour,
        timeStr: `${String(slot.hour).padStart(2, '0')}:00`,
        label: slot.label,
        rangeLabel: `${slot.label} – ${endLabel}`,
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

  const handleEventClick = (ev: FormattedCalendarEvent) => {
    setSelectedEvent(ev);
    setDetailsModalOpen(true);
  };

  const handleOpenNewSchedule = (dayDate?: Date, initialTime = '') => {
    if (dayDate && isPastDate(dayDate)) {
      return;
    }
    setNewScheduleDate(toLocalDateString(dayDate || new Date()));
    setNewScheduleInitialTime(initialTime || '');
    setNewSchedulePreselectedHr(hrFilter !== 'ALL' ? hrFilter : null);
    setNewScheduleModalOpen(true);
  };

  const handleScheduled = (info: any) => {
    const name = info?.candidateName || 'Candidate';
    setSyncToast(`Interview scheduled for ${name}! Synchronizing calendar...`);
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
    } else if (agendaFilterTab === 'month') {
      const year = currentDate.getFullYear();
      const month = currentDate.getMonth();
      return list
        .filter((ev) => ev.start.getFullYear() === year && ev.start.getMonth() === month)
        .sort((a, b) => a.start.getTime() - b.start.getTime());
    } else if (agendaFilterTab === 'week') {
      if (currentWeekDays.length === 0) return list;
      const startW = new Date(currentWeekDays[0]);
      startW.setHours(0, 0, 0, 0);
      const endW = new Date(currentWeekDays[6]);
      endW.setHours(23, 59, 59, 999);
      return list
        .filter((ev) => ev.start >= startW && ev.start <= endW)
        .sort((a, b) => a.start.getTime() - b.start.getTime());
    } else if (agendaFilterTab === 'past') {
      return list.filter((ev) => ev.end < now).sort((a, b) => b.start.getTime() - a.start.getTime());
    }
    return list.sort((a, b) => a.start.getTime() - b.start.getTime());
  }, [filteredEvents, agendaFilterTab, currentDate, currentWeekDays]);

  // Group agenda events by date
  const groupedAgendaEvents = useMemo(() => {
    const groups: Record<string, { date: Date; events: FormattedCalendarEvent[] }> = {};
    agendaEvents.forEach((ev) => {
      const dateKey = toLocalDateString(ev.start);
      if (!groups[dateKey]) {
        groups[dateKey] = {
          date: ev.start,
          events: []
        };
      }
      groups[dateKey].events.push(ev);
    });
    return Object.values(groups);
  }, [agendaEvents]);

  return (
    <div className="bg-[#F8FAFC] text-slate-800 antialiased min-h-screen font-['Inter'] flex flex-col">
      <Helmet>
        <title>Interview Scheduling | Mariwasa Recruitment HR Portal</title>
      </Helmet>
      <Header />

      <div className="flex flex-1">
        <Sidebar />

        <div className="flex-1 min-w-0">
          <main className={`${portalPageClassName} space-y-6`}>
            {/* Top Bar Header */}
            <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4 pb-2">
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <div className="w-2.5 h-2.5 rounded-full bg-[#D10043] animate-pulse" />
                  <span className="text-xs font-semibold uppercase text-slate-400 tracking-widest">
                    HR Scheduling Module
                  </span>
                </div>
                <h2 className="text-2xl md:text-2xl font-semibold tracking-tight text-slate-900 leading-tight">
                  Interview Scheduling Calendar
                </h2>
                <p className="text-sm text-slate-500 font-medium mt-0.5">
                  Schedule interviews, prevent double-bookings, and synchronize directly with Google Calendar
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 sm:gap-3 w-full lg:w-auto">
                {/* Google Calendar Connection Status Badge */}
                <div className="flex items-center gap-2 px-3 py-1.5 sm:px-3.5 sm:py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold shadow-sm">
                  <div className={`w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-full ${isGoogleConnected ? 'bg-emerald-500 animate-pulse' : 'bg-amber-400'}`} />
                  <span className="text-slate-700">
                    {isGoogleConnected ? (
                      <span className="flex items-center gap-1.5">
                        Google: <strong className="text-emerald-600 font-semibold truncate max-w-[130px] sm:max-w-[180px]">{googleAccount || 'Connected'}</strong>
                        <button
                          type="button"
                          onClick={handleConnectGoogleCalendar}
                          className="ml-1 text-xs font-semibold text-slate-400 hover:text-[#D10043] underline cursor-pointer"
                          title="Reconnect or switch linked Google Calendar account"
                        >
                          Switch
                        </button>
                      </span>
                    ) : (
                      <span className="text-slate-500">Google: Offline</span>
                    )}
                  </span>
                </div>

                {/* Connect Google Calendar Button if offline */}
                {!isGoogleConnected && (
                  <button
                    onClick={handleConnectGoogleCalendar}
                    className="px-3 py-1.5 sm:px-3.5 sm:py-2 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-700 rounded-lg text-xs font-semibold transition-all shadow-sm flex items-center gap-1.5 sm:gap-2 cursor-pointer"
                    title="Connect Google Calendar for real-time interview synchronization"
                  >
                    <CalendarIcon size={14} className="text-emerald-600" />
                    <span>Connect Calendar</span>
                  </button>
                )}

                {/* Manual Sync Button */}
                <button
                  onClick={handleManualSync}
                  disabled={isSyncing}
                  className="px-3 py-1.5 sm:px-3.5 sm:py-2 bg-white hover:bg-rose-50 border border-slate-200 hover:border-rose-200 text-slate-700 hover:text-[#D10043] rounded-lg text-xs font-semibold transition-all shadow-sm flex items-center gap-1.5 sm:gap-2"
                  title="Synchronize events with Google Calendar"
                >
                  <RefreshCw size={14} className={isSyncing ? 'animate-spin text-[#D10043]' : 'text-slate-400'} />
                  <span>{isSyncing ? 'Syncing...' : 'Sync Calendar'}</span>
                </button>

                {/* Notification Templates Button */}
                <button
                  type="button"
                  onClick={() => setTemplatesModalOpen(true)}
                  className="px-3 py-1.5 sm:px-3.5 sm:py-2 bg-white hover:bg-rose-50 border border-slate-200 hover:border-rose-200 text-slate-700 hover:text-[#D10043] rounded-xl text-xs font-semibold transition-all shadow-sm flex items-center gap-1.5 sm:gap-2 cursor-pointer"
                  title="Edit default Email & SMS notification templates"
                >
                  <MessageSquare size={14} className="text-[#D10043]" />
                  <span>Message Templates</span>
                </button>

                {/* New Schedule Button */}
                <button
                  onClick={() => {
                    const target = viewMode === 'day' ? selectedDayForDayView : new Date();
                    handleOpenNewSchedule(isPastDate(target) ? new Date() : target);
                  }}
                  className="px-3.5 py-1.5 sm:px-4 sm:py-2 bg-[#D10043] hover:bg-rose-700 text-white rounded-xl text-xs font-semibold transition-all shadow-sm shadow-[#D10043]/20 flex items-center gap-1.5 sm:gap-2 ml-auto lg:ml-0"
                >
                  <Plus size={16} />
                  <span>New Schedule</span>
                </button>
              </div>
            </div>

            {/* Sync Toast Notification */}
            {syncToast && (
              <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center gap-2.5 text-xs text-emerald-800 font-semibold animate-in fade-in slide-in-from-top-2 duration-300 shadow-sm">
                <CheckCircle2 size={18} className="text-emerald-600 shrink-0" />
                <span>{syncToast}</span>
              </div>
            )}

            {/* Google Calendar Connection Prompt Banner when current HR account is not yet linked */}
            {!isLoading && !isGoogleConnected && (
              <div className="p-4 bg-amber-50/90 border border-amber-200 rounded-xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-sm">
                <div className="flex items-start sm:items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                    <CalendarIcon size={18} />
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-amber-950">
                      Connect Your HR Google Calendar for Real-Time Synchronization
                    </p>
                    <p className="text-xs font-medium text-amber-800 mt-0.5">
                      Link your Google account ({loggedInEmail || 'HR session'}) so your personal Google Calendar events, holidays, and interview bookings sync automatically in real time.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleConnectGoogleCalendar}
                  className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-semibold transition-all shadow-sm flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <CalendarIcon size={14} />
                  <span>Connect Google Calendar Now</span>
                </button>
              </div>
            )}

            {/* KPI Summary Cards */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
              <div className="bg-white border border-slate-100 rounded-xl sm:rounded-xl p-3.5 sm:p-5 shadow-sm">
                <div className="flex items-center justify-between">
                  <span className="text-xs sm:text-xs font-semibold uppercase text-slate-400 tracking-wider">Today's Sessions</span>
                  <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-rose-50 text-[#D10043] flex items-center justify-center shrink-0">
                    <Clock size={14} className="sm:w-4 sm:h-4" />
                  </div>
                </div>
                <p className="text-xl sm:text-2xl font-semibold text-slate-900 mt-1.5 sm:mt-2">{metrics.todayCount}</p>
                <p className="text-xs sm:text-xs text-slate-400 font-semibold mt-0.5 truncate">
                  {hasActiveFilters ? 'Filtered sessions today' : 'Interviews scheduled today'}
                </p>
              </div>

              <div className="bg-white border border-slate-100 rounded-xl sm:rounded-xl p-3.5 sm:p-5 shadow-sm">
                <div className="flex items-center justify-between">
                  <span className="text-xs sm:text-xs font-semibold uppercase text-slate-400 tracking-wider">This Week</span>
                  <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-orange-50 text-orange-600 flex items-center justify-center shrink-0">
                    <CalendarDays size={14} className="sm:w-4 sm:h-4" />
                  </div>
                </div>
                <p className="text-xl sm:text-2xl font-semibold text-slate-900 mt-1.5 sm:mt-2">{metrics.weekCount}</p>
                <p className="text-xs sm:text-xs text-slate-400 font-semibold mt-0.5 truncate">
                  {hasActiveFilters ? 'Filtered sessions this week' : 'Total sessions this week'}
                </p>
              </div>

              <div className="bg-white border border-slate-100 rounded-xl sm:rounded-xl p-3.5 sm:p-5 shadow-sm">
                <div className="flex items-center justify-between">
                  <span className="text-xs sm:text-xs font-semibold uppercase text-slate-400 tracking-wider">Active Scheduled</span>
                  <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                    <User size={14} className="sm:w-4 sm:h-4" />
                  </div>
                </div>
                <p className="text-xl sm:text-2xl font-semibold text-slate-900 mt-1.5 sm:mt-2">{metrics.totalScheduled}</p>
                <p className="text-xs sm:text-xs text-slate-400 font-semibold mt-0.5 truncate">Upcoming interviews</p>
              </div>

              <div className="bg-white border border-slate-100 rounded-xl sm:rounded-xl p-3.5 sm:p-5 shadow-sm">
                <div className="flex items-center justify-between">
                  <span className="text-xs sm:text-xs font-semibold uppercase text-slate-400 tracking-wider">Completed</span>
                  <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                    <CheckCircle2 size={14} className="sm:w-4 sm:h-4" />
                  </div>
                </div>
                <p className="text-xl sm:text-2xl font-semibold text-emerald-600 mt-1.5 sm:mt-2">{metrics.completedCount}</p>
                <p className="text-xs sm:text-xs text-slate-400 font-semibold mt-0.5 truncate">Completed sessions</p>
              </div>
            </div>

            {/* Calendar Control Toolbar */}
            <div className="bg-white border border-slate-100 rounded-xl sm:rounded-xl p-3.5 sm:p-5 shadow-sm flex flex-col md:flex-row justify-between items-stretch md:items-center gap-3 sm:gap-4">
              {/* Date Navigation */}
              <div className="flex flex-wrap sm:flex-nowrap items-center justify-between sm:justify-start gap-2 sm:gap-3">
                <div className="flex items-center border border-slate-200 rounded-xl overflow-hidden bg-slate-50/50">
                  <button
                    onClick={handlePrev}
                    className="p-1.5 sm:p-2 hover:bg-white text-slate-600 hover:text-slate-900 transition-colors"
                    title="Previous"
                  >
                    <ChevronLeft size={18} />
                  </button>
                  <button
                    onClick={handleToday}
                    className="px-2.5 sm:px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-white border-x border-slate-200 transition-colors"
                  >
                    Today
                  </button>
                  <button
                    onClick={handleNext}
                    className="p-1.5 sm:p-2 hover:bg-white text-slate-600 hover:text-slate-900 transition-colors"
                    title="Next"
                  >
                    <ChevronRight size={18} />
                  </button>
                </div>

                <h3 className="text-base sm:text-lg md:text-xl font-semibold text-slate-900 tracking-tight">
                  {viewMode === 'day'
                    ? selectedDayForDayView.toLocaleDateString('en-US', { weekday: 'short', month: 'long', day: 'numeric', year: 'numeric' })
                    : viewMode === 'week'
                      ? weekTitle
                      : viewMode === 'agenda'
                        ? `${MONTH_NAMES[currentDate.getMonth()]} ${currentDate.getFullYear()} Agenda`
                        : `${MONTH_NAMES[currentDate.getMonth()]} ${currentDate.getFullYear()}`}
                </h3>
              </div>

              {/* View Mode Switcher */}
              <div className="flex items-center gap-1 sm:gap-2 w-full md:w-auto">
                <div className="grid grid-cols-4 sm:flex bg-slate-100 p-1 rounded-xl border border-slate-200/60 text-xs font-semibold text-slate-600 w-full md:w-auto">
                  <button
                    onClick={() => setViewMode('month')}
                    className={`px-2 sm:px-3 py-1.5 rounded-lg transition-all text-xs sm:text-xs text-center ${viewMode === 'month' ? 'bg-white text-[#D10043] shadow-sm font-semibold' : 'hover:text-slate-900'
                      }`}
                  >
                    Month
                  </button>
                  <button
                    onClick={() => setViewMode('week')}
                    className={`px-2 sm:px-3 py-1.5 rounded-lg transition-all text-xs sm:text-xs text-center ${viewMode === 'week' ? 'bg-white text-[#D10043] shadow-sm font-semibold' : 'hover:text-slate-900'
                      }`}
                  >
                    Week
                  </button>
                  <button
                    onClick={() => setViewMode('day')}
                    className={`px-2 sm:px-3 py-1.5 rounded-lg transition-all text-xs sm:text-xs text-center ${viewMode === 'day' ? 'bg-white text-[#D10043] shadow-sm font-semibold' : 'hover:text-slate-900'
                      }`}
                  >
                    Day
                  </button>
                  <button
                    onClick={() => setViewMode('agenda')}
                    className={`px-2 sm:px-3 py-1.5 rounded-lg transition-all text-xs sm:text-xs text-center ${viewMode === 'agenda' ? 'bg-white text-[#D10043] shadow-sm font-semibold' : 'hover:text-slate-900'
                      }`}
                  >
                    Agenda
                  </button>
                </div>
              </div>
            </div>

            {/* Filter & Search Strip */}
            <div className="space-y-2">
              <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
                <div className="relative flex-1 max-w-md">
                  <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    placeholder="Search candidate, title, role, or interviewer..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full pl-10 pr-9 py-2 bg-white border border-slate-200 rounded-xl text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#D10043]/20 focus:border-[#D10043] shadow-sm"
                  />
                  {searchQuery && (
                    <button
                      onClick={() => setSearchQuery('')}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5"
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2 overflow-x-auto pb-1 md:pb-0 scrollbar-hide">
                  {/* Status Filter */}
                  <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    className={`px-3 py-2 bg-white border rounded-xl text-xs font-semibold transition-colors shadow-sm focus:outline-none focus:ring-2 focus:ring-[#D10043]/20 cursor-pointer ${statusFilter !== 'ALL' ? 'border-[#D10043] text-[#D10043] bg-rose-50/20' : 'border-slate-200 text-slate-700'
                      }`}
                  >
                    <option value="ALL">All Status</option>
                    <option value="SCHEDULED">Scheduled</option>
                    <option value="CONFIRMED">Confirmed (AI Voice)</option>
                    <option value="RESCHEDULE_REQUESTED">Reschedule Requested</option>
                    <option value="ESCALATED_TO_HR">Escalated to HR</option>
                    <option value="COMPLETED">Completed</option>
                    <option value="CANCELED">Canceled</option>
                    <option value="NO_SHOW">No Show</option>
                  </select>

                  {/* Sources Filter */}
                  <select
                    value={sourceFilter}
                    onChange={(e) => setSourceFilter(e.target.value)}
                    className={`px-3 py-2 bg-white border rounded-xl text-xs font-semibold transition-colors shadow-sm focus:outline-none focus:ring-2 focus:ring-[#D10043]/20 cursor-pointer ${sourceFilter !== 'ALL' ? 'border-blue-500 text-blue-700 bg-blue-50/20' : 'border-slate-200 text-slate-700'
                      }`}
                  >
                    <option value="ALL">All Sources</option>
                    <option value="INTERVIEWS">Mariwasa Interviews Only</option>
                    <option value="GOOGLE">Google Calendar Only</option>
                  </select>

                  {/* HR Panelist Filter */}
                  <div className={`flex items-center gap-1.5 bg-white border rounded-xl px-3 py-2 shadow-sm transition-colors ${hrFilter !== 'ALL' ? 'border-emerald-500 bg-emerald-50/20' : 'border-slate-200'
                    }`}>
                    <Users size={14} className={hrFilter !== 'ALL' ? 'text-emerald-600 shrink-0' : 'text-[#D10043] shrink-0'} />
                    <select
                      value={hrFilter}
                      onChange={(e) => setHrFilter(e.target.value)}
                      className={`bg-transparent text-xs font-semibold focus:outline-none cursor-pointer ${hrFilter !== 'ALL' ? 'text-emerald-700' : 'text-slate-700'
                        }`}
                    >
                      <option value="ALL">All HR Panelists</option>
                      {interviewers.map((hr: any) => (
                        <option key={hr.id} value={hr.id}>
                          {hr.fullname}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {/* Active Filters Pill Strip */}
              {hasActiveFilters && (
                <div className="flex flex-wrap items-center gap-2 pt-1 pb-1">
                  <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1">
                    <Filter size={12} /> Active Filters:
                  </span>

                  {searchQuery.trim() && (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                      Search: "{searchQuery}"
                      <button onClick={() => setSearchQuery('')} className="hover:text-rose-600">
                        <X size={12} />
                      </button>
                    </span>
                  )}

                  {statusFilter !== 'ALL' && (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-rose-50 text-[#D10043] border border-rose-200">
                      Status: {statusFilter.replace('_', ' ')}
                      <button onClick={() => setStatusFilter('ALL')} className="hover:text-rose-700">
                        <X size={12} />
                      </button>
                    </span>
                  )}

                  {sourceFilter !== 'ALL' && (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-blue-50 text-blue-700 border border-blue-200">
                      Source: {sourceFilter === 'INTERVIEWS' ? 'Mariwasa Interviews' : 'Google Calendar'}
                      <button onClick={() => setSourceFilter('ALL')} className="hover:text-blue-900">
                        <X size={12} />
                      </button>
                    </span>
                  )}

                  {hrFilter !== 'ALL' && (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                      Panelist: {interviewers.find((h: any) => String(h.id) === String(hrFilter))?.fullname || 'Selected HR'}
                      <button onClick={() => setHrFilter('ALL')} className="hover:text-emerald-900">
                        <X size={12} />
                      </button>
                    </span>
                  )}

                  <button
                    onClick={handleResetFilters}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold text-slate-500 hover:text-rose-600 hover:bg-rose-50 border border-dashed border-slate-300 transition-colors"
                  >
                    <RotateCcw size={11} /> Reset All
                  </button>

                  <span className="text-xs font-semibold text-slate-400 ml-auto">
                    Showing {filteredEvents.length} of {allEvents.length} sessions
                  </span>
                </div>
              )}
            </div>

            {/* Loading Overlay */}
            {isLoading && (
              <div className="p-8 text-center bg-white rounded-xl border border-slate-100 shadow-sm">
                <div className="w-8 h-8 border-3 border-[#D10043] border-t-transparent rounded-full animate-spin mx-auto mb-3" />
                <p className="text-xs font-semibold text-slate-500">Loading schedules and syncing Google Calendar...</p>
              </div>
            )}

            {/* REAL-TIME AVAILABLE SCHEDULE STRIP */}
            {!isLoading && (() => {
              const activeDay = selectedDayForDayView || new Date();
              const availInfo = getDaySlotAvailability(activeDay);
              const dayAllDayEvents = getEventsForDay(activeDay).filter((e) => e.isAllDay);
              return (
                <div className="bg-white border border-slate-100 rounded-xl sm:rounded-xl p-4 sm:p-5 shadow-sm space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold uppercase tracking-wider bg-emerald-50 text-emerald-700 border border-emerald-200">
                        <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                        Real-Time Available Schedule
                      </span>
                      <span className="text-xs sm:text-sm font-semibold text-slate-900">
                        {activeDay.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric' })}
                      </span>
                      {!availInfo.isWeekend && !availInfo.isPast && (
                        <span className="text-xs font-semibold text-emerald-600">
                          • {availInfo.freeSlots.length} of {availInfo.totalStandardSlots} standard slots available
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      <label className="text-xs font-semibold text-slate-500">Check Date:</label>
                      <input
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
                        className="px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#D10043]/20 cursor-pointer"
                      />
                    </div>
                  </div>

                  {dayAllDayEvents.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                        Google Calendar All-Day / Holidays:
                      </span>
                      {dayAllDayEvents.map((ev) => (
                        <button
                          key={ev.id}
                          type="button"
                          onClick={() => handleEventClick(ev)}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${
                            ev.isHoliday
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:border-emerald-400'
                              : 'bg-blue-50 text-blue-700 border-blue-200 hover:border-blue-400'
                          }`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${ev.isHoliday ? 'bg-emerald-600' : 'bg-blue-600'}`} />
                          <span>{ev.title}</span>
                          {ev.calendarName && (
                            <span className="text-xs opacity-75">({ev.calendarName})</span>
                          )}
                        </button>
                      ))}
                    </div>
                  )}

                  {availInfo.isPast ? (
                    <p className="text-xs font-semibold text-slate-400">
                      This date has already passed. Select today or an upcoming weekday to view real-time available interview slots.
                    </p>
                  ) : availInfo.isWeekend ? (
                    <p className="text-xs font-semibold text-amber-700 bg-amber-50 border border-amber-200/80 px-3 py-2 rounded-xl">
                      Weekend (Non-Working Day) — Standard HR interview hours are Monday to Friday, 9:00 AM – 5:00 PM.
                    </p>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
                      {availInfo.slots.map((slot) => {
                        if (slot.isFree) {
                          return (
                            <button
                              key={slot.hour}
                              type="button"
                              onClick={() => handleOpenNewSchedule(activeDay, slot.timeStr)}
                              className="p-2.5 rounded-xl bg-emerald-50/70 hover:bg-emerald-100/80 border border-emerald-200 hover:border-emerald-400 text-left transition-all group cursor-pointer"
                              title={`Click to schedule an interview at ${slot.rangeLabel}`}
                            >
                              <div className="flex items-center justify-between">
                                <span className="text-xs font-semibold text-emerald-900">{slot.label}</span>
                                <span className="text-xs font-semibold uppercase px-1.5 py-0.5 rounded bg-emerald-200/70 text-emerald-800 group-hover:bg-[#D10043] group-hover:text-white transition-colors">
                                  Available
                                </span>
                              </div>
                              <p className="text-xs font-semibold text-emerald-700 mt-1 truncate">
                                Click to book slot
                              </p>
                            </button>
                          );
                        }
                        const blk = slot.blockingEvent;
                        const isGoogleBlk = blk?.isGoogleEvent;
                        return (
                          <button
                            key={slot.hour}
                            type="button"
                            onClick={() => blk && handleEventClick(blk)}
                            className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                              isGoogleBlk
                                ? 'bg-blue-50/70 border-blue-200 text-blue-900 hover:border-blue-400'
                                : 'bg-rose-50/70 border-rose-200 text-rose-900 hover:border-[#D10043]'
                            }`}
                            title={blk ? `Busy: ${blk.title}` : 'Busy'}
                          >
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-semibold">{slot.label}</span>
                              <span className={`text-xs font-semibold uppercase px-1.5 py-0.5 rounded ${
                                isGoogleBlk ? 'bg-blue-200/70 text-blue-800' : 'bg-rose-200/70 text-[#D10043]'
                              }`}>
                                {isGoogleBlk ? 'G-Cal' : 'Booked'}
                              </span>
                            </div>
                            <p className="text-xs font-semibold mt-1 truncate">
                              {blk ? (blk.candidate_name && !blk.isGoogleEvent ? blk.candidate_name : blk.title) : 'Occupied'}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })()}

            {/* VIEW 1: MONTH VIEW */}
            {!isLoading && viewMode === 'month' && (
              <div className="bg-white border border-slate-100 rounded-xl sm:rounded-xl shadow-sm overflow-hidden">
                <div className="md:hidden text-center py-1.5 text-xs text-slate-400 font-semibold bg-slate-50 border-b border-slate-100 uppercase tracking-wider">
                  ↔ Swipe horizontally to explore full week
                </div>
                <div className="overflow-x-auto scrollbar-hide">
                  <div className="min-w-[700px] md:min-w-0">
                    {/* Days of Week Header */}
                    <div className="grid grid-cols-7 border-b border-slate-100 bg-slate-50/70 text-center">
                      {DAYS_OF_WEEK.map((d, i) => (
                        <div key={i} className="py-3 text-xs font-semibold uppercase tracking-wider text-slate-500">
                          {d}
                        </div>
                      ))}
                    </div>

                    {/* 7-column Calendar Grid */}
                    <div className="grid grid-cols-7 auto-rows-fr divide-x divide-y divide-slate-100">
                      {monthGridDays.map((dayObj, index) => {
                        const dayEvents = getEventsForDay(dayObj.date);
                        const dayIsToday = isToday(dayObj.date);
                        const isPast = isPastDate(dayObj.date);
                        const dayAvail = getDaySlotAvailability(dayObj.date);
                        const isSelectedDay = isSameDay(dayObj.date, selectedDayForDayView);

                        return (
                          <div
                            key={index}
                            onClick={() => {
                              setSelectedDayForDayView(dayObj.date);
                              if (!isPast && !dayAvail.isWeekend) {
                                handleOpenNewSchedule(dayObj.date);
                              }
                            }}
                            className={`min-h-[135px] p-2 flex flex-col justify-between transition-colors ${isPast
                              ? 'bg-slate-100/50 text-slate-400 cursor-pointer select-none'
                              : isSelectedDay
                                ? 'bg-rose-50/20 ring-1 ring-inset ring-[#D10043]/30 cursor-pointer group'
                                : dayObj.isCurrentMonth
                                  ? 'bg-white hover:bg-slate-50/50 cursor-pointer group'
                                  : 'bg-slate-50/30 text-slate-300 cursor-pointer group'
                              }`}
                            title={isPast ? 'Past date — click to inspect schedule' : dayAvail.isWeekend ? 'Weekend' : `Click to schedule (${dayAvail.freeSlots.length} slots open)`}
                          >
                            {/* Day Number Header */}
                            <div className="flex items-center justify-between mb-1.5">
                              {isPast ? (
                                <span
                                  className="text-xs font-semibold w-6 h-6 rounded-full flex items-center justify-center text-slate-400 select-none"
                                  title="Date has passed"
                                >
                                  {dayObj.date.getDate()}
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedDayForDayView(dayObj.date);
                                    setViewMode('day');
                                  }}
                                  className={`text-xs font-semibold w-6 h-6 rounded-full flex items-center justify-center transition-all hover:scale-110 ${dayIsToday
                                    ? 'bg-[#D10043] text-white shadow-sm shadow-[#D10043]/30'
                                    : dayObj.isCurrentMonth
                                      ? 'text-slate-800 hover:bg-rose-50 hover:text-[#D10043]'
                                      : 'text-slate-300'
                                    }`}
                                  title="Open Day View"
                                >
                                  {dayObj.date.getDate()}
                                </button>
                              )}

                              {isPast ? (
                                <span
                                  className="text-xs font-semibold tracking-tight text-slate-400 bg-slate-100 border border-slate-200/80 px-1.5 py-0.5 rounded select-none"
                                  title="This date is unavailable because it is in the past"
                                >
                                  Unavailable
                                </span>
                              ) : dayAvail.isWeekend ? (
                                <span className="text-xs font-semibold tracking-tight text-slate-400 bg-slate-50 border border-slate-200/60 px-1.5 py-0.5 rounded select-none">
                                  Weekend
                                </span>
                              ) : (
                                <div className="flex items-center gap-1">
                                  <span
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setSelectedDayForDayView(dayObj.date);
                                    }}
                                    className={`text-xs font-semibold px-1.5 py-0.5 rounded border ${
                                      dayAvail.freeSlots.length > 0
                                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200/80'
                                        : 'bg-amber-50 text-amber-700 border-amber-200/80'
                                    }`}
                                    title={`${dayAvail.freeSlots.length} of ${dayAvail.totalStandardSlots} standard 1-hour slots available`}
                                  >
                                    {dayAvail.freeSlots.length > 0 ? `${dayAvail.freeSlots.length} open` : 'Full'}
                                  </span>
                                  <span className="hidden group-hover:inline text-[#D10043] text-xs font-semibold transition-opacity">
                                    + Add
                                  </span>
                                </div>
                              )}
                            </div>

                            {/* Events List in Day Cell */}
                            <div className="space-y-1 flex-1 overflow-y-auto max-h-[90px] scrollbar-hide">
                              {dayEvents.slice(0, 3).map((ev) => {
                                const isGoogle = ev.isGoogleEvent;
                                const isHoliday = Boolean(ev.isHoliday);
                                const isAllDay = Boolean(ev.isAllDay);
                                const isCompleted = ev.status === 'COMPLETED';
                                const isCanceled = ev.status === 'CANCELED' || ev.status === 'CANCELLED';
                                const isNoShow = ev.status === 'NO_SHOW';
                                const readOnly = isEventReadOnly(ev);

                                let badgeStyle = 'bg-rose-50 text-[#D10043] border border-rose-200/80 hover:border-[#D10043]';
                                if (isHoliday) {
                                  badgeStyle = 'bg-emerald-600 text-white border border-emerald-700 hover:bg-emerald-700';
                                } else if (isGoogle) {
                                  badgeStyle = isAllDay
                                    ? 'bg-sky-500 text-white border border-sky-600 hover:bg-sky-600'
                                    : 'bg-blue-50 text-blue-700 border border-blue-200/80 hover:border-blue-400';
                                } else if (isCompleted) {
                                  badgeStyle = 'bg-emerald-50 text-emerald-700 border border-emerald-200/80';
                                } else if (isCanceled) {
                                  badgeStyle = 'bg-slate-100 text-slate-400 line-through border border-slate-200';
                                } else if (isNoShow) {
                                  badgeStyle = 'bg-amber-50 text-amber-700 border border-amber-200';
                                } else if (readOnly) {
                                  badgeStyle = 'bg-slate-50 text-slate-700 border border-slate-200 hover:border-slate-400';
                                }

                                return (
                                  <div
                                    key={ev.id}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleEventClick(ev);
                                    }}
                                    className={`px-2 py-1 rounded-lg text-xs font-semibold truncate flex items-center gap-1 transition-transform hover:scale-101 cursor-pointer ${badgeStyle}`}
                                    title={`${ev.title} (${isAllDay ? 'All Day' : formatEventTime(ev.start)})${readOnly && ev.interviewer_name ? ` • Assigned to ${ev.interviewer_name} (Read-Only)` : ''}`}
                                  >
                                    {isGoogle ? (
                                      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${isHoliday || isAllDay ? 'bg-white' : 'bg-blue-500'}`} />
                                    ) : readOnly ? (
                                      <Lock size={10} className="shrink-0 text-amber-600" />
                                    ) : (
                                      <CalendarIcon size={10} className="shrink-0" />
                                    )}
                                    {!isAllDay && (
                                      <span className="shrink-0 font-medium opacity-80">{formatEventTime(ev.start)}</span>
                                    )}
                                    <span className="truncate">{!isGoogle && ev.candidate_name ? ev.candidate_name : ev.title}</span>
                                  </div>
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
                                  className="text-xs font-semibold text-slate-500 hover:text-[#D10043] px-1 block hover:underline"
                                >
                                  +{dayEvents.length - 3} more
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* VIEW 2: WEEK VIEW */}
            {!isLoading && viewMode === 'week' && (
              <div className="bg-white border border-slate-100 rounded-xl sm:rounded-xl shadow-sm overflow-hidden">
                <div className="md:hidden text-center py-1.5 text-xs text-slate-400 font-semibold bg-slate-50 border-b border-slate-100 uppercase tracking-wider">
                  ↔ Swipe horizontally to explore full week
                </div>
                <div className="overflow-x-auto scrollbar-hide">
                  <div className="min-w-[700px] md:min-w-0">
                    {/* 7-column header */}
                    <div className="grid grid-cols-7 border-b border-slate-100 bg-slate-50/70 text-center divide-x divide-slate-100">
                      {currentWeekDays.map((d, i) => {
                        const isTod = isToday(d);
                        const isPast = isPastDate(d);
                        const dayEvents = getEventsForDay(d);
                        return (
                          <div key={i} className={`py-3 px-2 ${isPast ? 'bg-slate-100/30' : ''}`}>
                            <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                              {DAYS_OF_WEEK[d.getDay()]}
                            </p>
                            {isPast ? (
                              <span
                                className="text-base font-semibold mt-0.5 inline-block px-2.5 py-0.5 text-slate-400 select-none cursor-not-allowed"
                                title="Unavailable: Date has passed"
                              >
                                {d.getDate()}
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedDayForDayView(d);
                                  setViewMode('day');
                                }}
                                className={`text-base font-semibold mt-0.5 inline-block px-2.5 py-0.5 rounded-full transition-all hover:scale-105 ${isTod ? 'bg-[#D10043] text-white shadow-sm' : 'text-slate-900 hover:text-[#D10043]'
                                  }`}
                                title="View Day Schedule"
                              >
                                {d.getDate()}
                              </button>
                            )}
                            <div className="mt-1 flex items-center justify-center gap-1">
                              {isPast ? (
                                <span
                                  className="text-xs font-semibold text-slate-400 bg-slate-100 border border-slate-200/60 px-1.5 py-0.5 rounded select-none"
                                  title="Date is unavailable because it has passed"
                                >
                                  Unavailable
                                </span>
                              ) : (
                                <span className={`text-xs font-semibold px-1.5 py-0.2 rounded-md ${dayEvents.length > 0 ? 'bg-rose-100 text-[#D10043]' : 'text-slate-400'
                                  }`}>
                                  {dayEvents.length} {dayEvents.length === 1 ? 'session' : 'sessions'}
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* 7-column Week Schedule Canvas */}
                    <div className="grid grid-cols-7 divide-x divide-slate-100 min-h-[550px]">
                      {currentWeekDays.map((dayDate, colIdx) => {
                        const isPast = isPastDate(dayDate);
                        const dayEvents = getEventsForDay(dayDate).sort((a, b) => a.start.getTime() - b.start.getTime());
                        return (
                          <div
                            key={colIdx}
                            className={`p-2.5 flex flex-col justify-between transition-colors ${isPast ? 'bg-slate-50/50' : 'hover:bg-slate-50/30'
                              }`}
                          >
                            <div className="space-y-2 flex-1">
                              {dayEvents.length === 0 ? (
                                <div className="h-36 flex flex-col items-center justify-center text-center p-2 text-slate-300">
                                  <CalendarIcon size={20} className="mb-1 opacity-50" />
                                  <span className="text-xs font-medium">No sessions</span>
                                  {isPast ? (
                                    <span
                                      className="mt-2 text-xs font-semibold text-slate-400 bg-slate-100 border border-slate-200/80 px-2 py-0.5 rounded select-none cursor-not-allowed"
                                      title="This date is unavailable because it is in the past"
                                    >
                                      Unavailable (Past)
                                    </span>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => handleOpenNewSchedule(dayDate)}
                                      className="mt-2 text-xs font-semibold text-[#D10043] hover:underline"
                                    >
                                      + Schedule
                                    </button>
                                  )}
                                </div>
                              ) : (
                                dayEvents.map((ev) => {
                                  const isGoogle = ev.isGoogleEvent;
                                  const isCompleted = ev.status === 'COMPLETED';
                                  const isCanceled = ev.status === 'CANCELED' || ev.status === 'CANCELLED';
                                  const readOnly = isEventReadOnly(ev);
                                  const isOwner = isEventOwnedByCurrentUser(ev);

                                  return (
                                    <div
                                      key={ev.id}
                                      onClick={() => handleEventClick(ev)}
                                      className={`p-2.5 rounded-xl border text-xs cursor-pointer shadow-sm hover:shadow-sm transition-all group ${isGoogle
                                        ? 'bg-blue-50/60 border-blue-200 text-blue-900'
                                        : isCompleted
                                          ? 'bg-emerald-50/60 border-emerald-200 text-emerald-900'
                                          : isCanceled
                                            ? 'bg-slate-100 border-slate-200 text-slate-400 line-through'
                                            : readOnly
                                              ? 'bg-slate-50/70 border-slate-200 text-slate-800 hover:border-slate-300'
                                              : 'bg-white border-rose-200/90 text-slate-900 hover:border-[#D10043]'
                                        }`}
                                    >
                                      <div className="flex items-center justify-between text-xs font-semibold text-slate-500 mb-1">
                                        <span>{ev.isAllDay ? 'All Day' : `${formatEventTime(ev.start)} – ${formatEventTime(ev.end)}`}</span>
                                        <div className="flex items-center gap-1 flex-wrap justify-end">
                                          {readOnly && (
                                            <span className="inline-flex items-center gap-0.5 text-xs font-semibold text-amber-700 bg-amber-50 px-1 py-0.5 rounded border border-amber-200" title="Read-Only">
                                              <Lock size={8} /> Read-Only
                                            </span>
                                          )}
                                        </div>
                                      </div>
                                      <h5 className="font-semibold text-xs truncate group-hover:text-[#D10043] transition-colors">
                                        {ev.candidate_name && !isGoogle ? ev.candidate_name : ev.title}
                                      </h5>
                                      <p className="text-xs text-slate-500 font-medium truncate mt-0.5">
                                        {ev.job_title || (isGoogle ? 'External Google Event' : ev.title)}
                                      </p>
                                      {!isGoogle && (
                                        <p className={`text-xs font-semibold truncate mt-1 flex items-center gap-1 ${readOnly ? 'text-slate-600' : 'text-[#D10043]'
                                          }`}>
                                          {readOnly ? (
                                            <>
                                              <Lock size={10} className="text-amber-600 shrink-0" />
                                              <span>Panelist: {ev.interviewer_name || 'HR'} • Read-Only</span>
                                            </>
                                          ) : (
                                            <>
                                              <Users size={10} className="shrink-0" />
                                              <span>Panelist: {isOwner ? 'You' : (ev.interviewer_name || 'Assigned')}</span>
                                            </>
                                          )}
                                        </p>
                                      )}
                                    </div>
                                  );
                                })
                              )}
                            </div>

                            {/* Quick Add footer button for this day */}
                            {isPast ? (
                              <div
                                className="mt-3 w-full py-1.5 border border-dashed border-slate-200 bg-slate-100/50 text-slate-400 rounded-xl text-xs font-medium flex items-center justify-center gap-1 cursor-not-allowed select-none"
                                title="This date is unavailable because it is in the past"
                              >
                                <Clock size={11} className="text-slate-400" /> Unavailable (Past)
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleOpenNewSchedule(dayDate)}
                                className="mt-3 w-full py-1.5 border border-dashed border-slate-200 hover:border-[#D10043] text-slate-400 hover:text-[#D10043] hover:bg-rose-50/30 rounded-xl text-xs font-semibold transition-all flex items-center justify-center gap-1"
                              >
                                <Plus size={12} /> Add
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* VIEW 3: DAY VIEW */}
            {!isLoading && viewMode === 'day' && (() => {
              const isDayPast = isPastDate(selectedDayForDayView);
              return (
                <div className="bg-white border border-slate-100 rounded-xl sm:rounded-xl shadow-sm p-4 sm:p-6 space-y-6">
                  {/* Day Header with Quick Date Selector */}
                  <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-4 border-b border-slate-100">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h4 className="text-lg sm:text-xl font-semibold text-slate-900">
                          {selectedDayForDayView.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}
                        </h4>
                        {isDayPast && (
                          <span className="px-2 py-0.5 rounded-full text-xs font-semibold uppercase tracking-wider bg-slate-100 text-slate-500 border border-slate-200 select-none">
                            Unavailable (Past Date)
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 font-medium mt-0.5">
                        {getEventsForDay(selectedDayForDayView).length} scheduled session(s) on this date
                      </p>
                    </div>

                    <div className="flex items-center gap-3 w-full sm:w-auto">
                      {/* Inline Date Input Picker */}
                      <input
                        type="date"
                        value={toLocalDateString(selectedDayForDayView)}
                        onChange={(e) => {
                          if (e.target.value) {
                            const parts = e.target.value.split('-');
                            const newD = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
                            setSelectedDayForDayView(newD);
                          }
                        }}
                        className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#D10043]/20 cursor-pointer shadow-sm"
                      />

                      {isDayPast ? (
                        <button
                          disabled
                          className="px-4 py-2 bg-slate-100 border border-slate-200 text-slate-400 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-not-allowed select-none"
                          title="Cannot schedule interviews on past dates"
                        >
                          <AlertCircle size={14} className="text-slate-400" />
                          <span>Unavailable (Past Date)</span>
                        </button>
                      ) : (
                        <button
                          onClick={() => handleOpenNewSchedule(selectedDayForDayView)}
                          className="px-4 py-2 bg-[#D10043] hover:bg-rose-700 text-white rounded-xl text-xs font-semibold transition-colors flex items-center gap-1.5 shadow-sm shadow-[#D10043]/20"
                        >
                          <Plus size={14} /> Schedule for this day
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Day Hourly Schedule Timeline (9:00 AM - 5:00 PM) */}
                  <div className="space-y-3">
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
                          className="flex items-start gap-4 p-3.5 rounded-xl border border-slate-100 hover:border-slate-200 transition-colors bg-slate-50/20"
                        >
                          {/* Hour marker */}
                          <div className="w-20 shrink-0 text-center py-1">
                            <span className="text-xs font-semibold text-slate-700 block">{slot.label}</span>
                            {slot.isLunch && (
                              <span className="text-xs font-semibold text-amber-600 bg-amber-50 px-1.5 py-0.5 rounded-md mt-0.5 inline-block">
                                Lunch Break
                              </span>
                            )}
                          </div>

                          {/* Hourly Content */}
                          <div className="flex-1 min-w-0">
                            {hourEvents.length === 0 ? (
                              <div className="flex items-center justify-between p-3 bg-white border border-dashed border-slate-200 rounded-xl hover:border-rose-300 transition-colors group">
                                <span className="text-xs text-slate-400 font-medium">
                                  {slot.isLunch ? 'Lunch break window (12:00 PM – 1:00 PM)' : 'No interviews scheduled — Slot available'}
                                </span>
                                {slot.isLunch ? (
                                  <span className="px-3 py-1 bg-amber-50 text-amber-700 border border-amber-200 rounded-lg text-xs font-semibold select-none flex items-center gap-1.5">
                                    <Clock size={12} className="text-amber-500" /> Lunch Break (Protected)
                                  </span>
                                ) : isDayPast ? (
                                  <span className="px-3 py-1 bg-slate-100 text-slate-400 border border-slate-200 rounded-lg text-xs font-semibold cursor-not-allowed select-none">
                                    Unavailable (Past)
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => handleOpenNewSchedule(selectedDayForDayView, `${String(slot.hour).padStart(2, '0')}:00`)}
                                    className="px-3 py-1 bg-slate-50 hover:bg-rose-50 text-slate-600 hover:text-[#D10043] border border-slate-200 hover:border-rose-200 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1 group-hover:border-[#D10043]/40"
                                  >
                                    <Plus size={12} /> Schedule at {slot.label}
                                  </button>
                                )}
                              </div>
                            ) : (
                              <div className="space-y-2">
                                {hourEvents.map((ev) => {
                                  const isGoogle = ev.isGoogleEvent;
                                  const readOnly = isEventReadOnly(ev);
                                  const isOwner = isEventOwnedByCurrentUser(ev);
                                  return (
                                    <div
                                      key={ev.id}
                                      onClick={() => handleEventClick(ev)}
                                      className="p-3.5 bg-white hover:bg-rose-50/30 border border-slate-200 hover:border-[#D10043]/40 rounded-xl cursor-pointer transition-all flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-sm"
                                    >
                                      <div className="flex items-center gap-3 min-w-0">
                                        <div className="w-10 h-10 rounded-xl bg-rose-50 text-[#D10043] border border-rose-200 flex items-center justify-center font-semibold text-sm shrink-0">
                                          {isGoogle ? 'G' : (ev.candidate_name || 'C').charAt(0)}
                                        </div>
                                        <div className="truncate">
                                          <div className="flex items-center gap-2 flex-wrap">
                                            <h5 className="text-sm font-semibold text-slate-900 truncate">
                                              {ev.candidate_name && !isGoogle ? ev.candidate_name : ev.title}
                                            </h5>
                                            {isGoogle ? (
                                              <span className="bg-blue-100 text-blue-700 text-xs font-semibold px-2 py-0.5 rounded-full uppercase">Google</span>
                                            ) : (
                                              <>
                                                <span className={`text-xs font-semibold px-2 py-0.5 rounded-full uppercase ${ev.status === 'COMPLETED'
                                                  ? 'bg-emerald-100 text-emerald-700'
                                                  : ev.status === 'CANCELED' || ev.status === 'CANCELLED'
                                                    ? 'bg-rose-100 text-rose-700 line-through'
                                                    : 'bg-rose-100 text-[#D10043]'
                                                  }`}>
                                                  {ev.status}
                                                </span>
                                                {readOnly && (
                                                  <span className="bg-amber-100 text-amber-800 text-xs font-semibold px-2 py-0.5 rounded-full uppercase inline-flex items-center gap-1">
                                                    <Lock size={9} /> Read-Only ({ev.interviewer_name ? `Assigned to ${ev.interviewer_name}` : 'Other HR'})
                                                  </span>
                                                )}
                                              </>
                                            )}
                                          </div>
                                          <p className="text-xs text-slate-500 font-medium truncate mt-0.5">
                                            {ev.job_title ? `${ev.job_title} • ` : ''}{ev.title} ({formatEventTime(ev.start)} – {formatEventTime(ev.end)})
                                          </p>
                                          {!isGoogle && (
                                            <p className="text-xs text-[#D10043] font-semibold mt-0.5 flex items-center gap-1.5">
                                              <Users size={12} /> Panelist: {isOwner ? 'You' : (ev.interviewer_name || 'Assigned HR')}
                                            </p>
                                          )}
                                        </div>
                                      </div>

                                      <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
                                        <button
                                          type="button"
                                          onClick={() => handleEventClick(ev)}
                                          className="px-3 py-1.5 bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-xl text-xs font-semibold transition-colors flex items-center gap-1.5"
                                        >
                                          {readOnly ? (
                                            <>
                                              <Lock size={12} className="text-amber-600" />
                                              <span>View (Read-Only)</span>
                                            </>
                                          ) : (
                                            <span>Manage</span>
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
                </div>
              );
            })()}

            {/* VIEW 4: AGENDA / LIST VIEW */}
            {!isLoading && viewMode === 'agenda' && (
              <div className="bg-white border border-slate-100 rounded-xl sm:rounded-xl shadow-sm p-4 sm:p-6 space-y-6">
                {/* Agenda Header & Sub-filter tabs */}
                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-4 border-b border-slate-100">
                  <div>
                    <h4 className="text-lg sm:text-xl font-semibold text-slate-900">Upcoming Schedule Agenda</h4>
                    <p className="text-xs text-slate-500 font-medium mt-0.5">
                      All scheduled candidate interviews and synchronized Google Calendar commitments
                    </p>
                  </div>

                  {/* Filter Tabs within Agenda */}
                  <div className="flex bg-slate-100 p-1 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600">
                    <button
                      onClick={() => setAgendaFilterTab('upcoming')}
                      className={`px-3 py-1.5 rounded-lg transition-all ${agendaFilterTab === 'upcoming' ? 'bg-white text-[#D10043] shadow-sm font-semibold' : 'hover:text-slate-900'
                        }`}
                    >
                      All Upcoming
                    </button>
                    <button
                      onClick={() => setAgendaFilterTab('month')}
                      className={`px-3 py-1.5 rounded-lg transition-all ${agendaFilterTab === 'month' ? 'bg-white text-[#D10043] shadow-sm font-semibold' : 'hover:text-slate-900'
                        }`}
                    >
                      This Month
                    </button>
                    <button
                      onClick={() => setAgendaFilterTab('week')}
                      className={`px-3 py-1.5 rounded-lg transition-all ${agendaFilterTab === 'week' ? 'bg-white text-[#D10043] shadow-sm font-semibold' : 'hover:text-slate-900'
                        }`}
                    >
                      This Week
                    </button>
                    <button
                      onClick={() => setAgendaFilterTab('past')}
                      className={`px-3 py-1.5 rounded-lg transition-all ${agendaFilterTab === 'past' ? 'bg-white text-[#D10043] shadow-sm font-semibold' : 'hover:text-slate-900'
                        }`}
                    >
                      Past Sessions
                    </button>
                  </div>
                </div>

                {groupedAgendaEvents.length === 0 ? (
                  <div className="py-16 text-center text-slate-400 space-y-3">
                    <CalendarIcon size={36} className="mx-auto text-slate-300" />
                    <p className="text-sm font-semibold text-slate-700">No scheduled sessions found for this agenda view</p>
                    <p className="text-xs text-slate-400 max-w-sm mx-auto">
                      Adjust your filter settings or click "New Schedule" to create a new candidate interview session.
                    </p>
                    <button
                      onClick={() => handleOpenNewSchedule(new Date())}
                      className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#D10043] hover:bg-rose-700 text-white rounded-xl text-xs font-semibold transition-all shadow-sm"
                    >
                      <Plus size={14} /> Schedule Interview
                    </button>
                  </div>
                ) : (
                  <div className="space-y-6">
                    {groupedAgendaEvents.map((group) => {
                      const isGroupToday = isToday(group.date);
                      const isGroupPast = isPastDate(group.date);
                      return (
                        <div key={toLocalDateString(group.date)} className="space-y-3">
                          {/* Date Section Header */}
                          <div className="flex items-center gap-3">
                            <div className={`px-3 py-1 rounded-xl text-xs font-semibold uppercase tracking-wider ${isGroupToday
                              ? 'bg-[#D10043] text-white shadow-sm'
                              : isGroupPast
                                ? 'bg-slate-100 text-slate-500 border border-slate-200'
                                : 'bg-slate-100 text-slate-700 border border-slate-200'
                              }`}>
                              {isGroupToday ? 'Today — ' : ''}
                              {group.date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}
                              {isGroupPast && !isGroupToday && (
                                <span className="ml-2 text-xs text-slate-400 font-semibold lowercase tracking-normal">
                                  (past)
                                </span>
                              )}
                            </div>
                            <div className="h-px bg-slate-100 flex-1" />
                            <span className="text-xs font-semibold text-slate-400">
                              {group.events.length} session{group.events.length > 1 ? 's' : ''}
                            </span>
                          </div>

                          {/* Sessions in this Date */}
                          <div className="space-y-2.5">
                            {group.events.map((ev) => {
                              const isGoogle = ev.isGoogleEvent;
                              const readOnly = isEventReadOnly(ev);
                              const isOwner = isEventOwnedByCurrentUser(ev);
                              return (
                                <div
                                  key={ev.id}
                                  onClick={() => handleEventClick(ev)}
                                  className="p-4 bg-white hover:bg-rose-50/20 border border-slate-200 hover:border-[#D10043]/40 rounded-xl cursor-pointer transition-all flex flex-col md:flex-row items-start md:items-center justify-between gap-4 shadow-sm"
                                >
                                  <div className="flex items-center gap-4 min-w-0">
                                    <div className="w-14 h-14 rounded-xl bg-slate-50 border border-slate-200 text-center flex flex-col items-center justify-center shrink-0">
                                      <span className="text-xs font-semibold uppercase text-slate-400">
                                        {ev.start.toLocaleString('en-US', { month: 'short' })}
                                      </span>
                                      <span className="text-lg font-semibold text-slate-900 leading-none">
                                        {ev.start.getDate()}
                                      </span>
                                    </div>

                                    <div className="truncate">
                                      <div className="flex items-center gap-2 flex-wrap">
                                        <h5 className="text-sm font-semibold text-slate-900 truncate">
                                          {ev.candidate_name && !isGoogle ? ev.candidate_name : ev.title}
                                        </h5>
                                        {isGoogle ? (
                                          <span className="bg-blue-100 text-blue-700 text-xs font-semibold px-2 py-0.5 rounded-full uppercase">Google Calendar</span>
                                        ) : (
                                          <>
                                            <span className={`text-xs font-semibold px-2 py-0.5 rounded-full uppercase ${ev.status === 'COMPLETED'
                                              ? 'bg-emerald-100 text-emerald-700'
                                              : ev.status === 'CANCELED' || ev.status === 'CANCELLED'
                                                ? 'bg-rose-100 text-rose-700'
                                                : 'bg-rose-100 text-[#D10043]'
                                              }`}>
                                              {ev.status}
                                            </span>
                                            {readOnly && (
                                              <span className="bg-amber-100 text-amber-800 text-xs font-semibold px-2 py-0.5 rounded-full uppercase inline-flex items-center gap-1">
                                                <Lock size={9} /> Read-Only ({ev.interviewer_name ? `Assigned to ${ev.interviewer_name}` : 'Other HR'})
                                              </span>
                                            )}
                                          </>
                                        )}
                                      </div>
                                      <p className="text-xs text-slate-500 font-medium truncate mt-0.5">
                                        {ev.job_title ? `${ev.job_title} • ` : ''}{ev.title}
                                      </p>
                                      <p className="text-xs text-slate-400 font-semibold mt-1 flex items-center gap-1.5">
                                        <Clock size={12} className="text-[#D10043]" />
                                        {ev.isAllDay ? 'All Day Event' : `${formatEventTime(ev.start)} – ${formatEventTime(ev.end)}`}
                                      </p>
                                      {!isGoogle && (
                                        <p className="text-xs text-[#D10043] font-semibold mt-1 flex items-center gap-1.5">
                                          <Users size={12} /> Assigned Panelist: {isOwner ? 'You' : (ev.interviewer_name || 'Assigned HR')}
                                        </p>
                                      )}
                                    </div>
                                  </div>

                                  <div className="flex items-center gap-2 w-full md:w-auto justify-end">
                                    <button
                                      type="button"
                                      onClick={() => handleEventClick(ev)}
                                      className="px-3.5 py-2 bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-xl text-xs font-semibold transition-colors flex items-center gap-1.5"
                                    >
                                      {readOnly ? (
                                        <>
                                          <Lock size={12} className="text-amber-600" />
                                          <span>View (Read-Only)</span>
                                        </>
                                      ) : (
                                        <span>Manage</span>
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
