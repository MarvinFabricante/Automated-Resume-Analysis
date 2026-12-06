import InterviewVenueFields, { emptyInterviewVenue, getInterviewVenueError, validInterviewVenue, venuePayload } from './InterviewVenueFields';
import { resolveMeetingPlatform } from '../../../utils/meetingPlatform';
import { useGetInterviewDefaultsQuery } from '../../../redux/api/apiSlice';
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Calendar,
  Clock,
  User,
  Mail,
  Phone,
  Briefcase,
  AlertCircle,
  CheckCircle2,
  Edit3,
  RefreshCw,
  Lock,
  MessageSquare,
  Check,
  MapPin,
  Video,
  FileText,
  ExternalLink
} from 'lucide-react';
import { openProtectedFileInNewTab } from '../../../utils/authenticatedFile';
import { useSelector } from 'react-redux';
import { RootState } from '../../../redux/store';
import {
  useUpdateInterviewMutation,
  useCancelInterviewMutation,
  useGetAvailableSlotsMutation,
  useGetHRInterviewersQuery,
  useGetApplicationByIdQuery,
} from '../../../redux/api/apiSlice';
import { formatUtcLogTimestamp, extractMessageLogs, isPastInterviewSlot, filterFutureInterviewSlots } from '../../../utils/interviewUtils';
import CustomMessagePreviewSection, { CustomMessageValues } from '../../notifications/CustomMessagePreviewSection';
import MessageApplicantModal from './MessageApplicantModal';
import RequirementEvidence from '../../common/RequirementEvidence';
import { useDrawerScrollLock, useDrawerTransition } from '../../../hooks/useDrawerScrollLock';

interface InterviewDetailsModalProps {
  isOpen: boolean;
  onClose: () => void;
  interview: any;
  onStatusChanged?: () => void;
}

interface FormDataState {
  title: string;
  description: string;
  date: string;
  startTime: string;
  endTime: string;
  status: string;
  interviewerId: number | null;
  location: string;
  meetingLink: string;
}

const inferInterviewType = (iv: any): '' | 'Onsite' | 'Online' => {
  if (!iv) return '';
  if (iv.interview_type === 'Onsite' || iv.interview_type === 'Online') {
    return iv.interview_type;
  }
  if (iv.meeting_link || iv.platform) return 'Online';
  if (iv.location) return 'Onsite';
  return '';
};

const InterviewDetailsModal: React.FC<InterviewDetailsModalProps> = ({
  isOpen,
  onClose,
  interview: incomingInterview,
  onStatusChanged,
}) => {
  const reduxUserRole = useSelector((state: RootState) => state.auth?.role);
  const backdropRef = useRef<HTMLDivElement>(null);
  const lastInterviewRef = useRef<any>(incomingInterview);
  if (incomingInterview) {
    lastInterviewRef.current = incomingInterview;
  }
  const interview = incomingInterview || lastInterviewRef.current;

  const isDrawerOpen = Boolean(isOpen && incomingInterview);
  const { shouldRender, isVisible } = useDrawerTransition(isDrawerOpen, 300);

  const [showMessageModal, setShowMessageModal] = useState<boolean>(false);

  useDrawerScrollLock({
    isOpen: isDrawerOpen,
    isRendered: shouldRender,
    backdropRef,
    onEscape: onClose,
    disableEscape: showMessageModal,
  });

  const { data: interviewDefaults } = useGetInterviewDefaultsQuery();
  const [venue, setVenue] = useState({ ...emptyInterviewVenue });
  const [updateInterview, { isLoading: isUpdating }] = useUpdateInterviewMutation();
  const [cancelInterview, { isLoading: isCanceling }] = useCancelInterviewMutation();
  const [getSlots, { isLoading: isFetchingSlots }] = useGetAvailableSlotsMutation();
  const { data: interviewers = [] } = useGetHRInterviewersQuery();

  const googleInterviewers = useMemo(
    () => (interviewers || []).filter((hr: any) => Boolean(hr?.has_google_calendar)),
    [interviewers]
  );

  const linkedApplicationId = interview?.job_application_id || interview?.application_id;
  const { data: applicationDetails } = useGetApplicationByIdQuery(linkedApplicationId, {
    skip: !isDrawerOpen || !interview || Boolean(interview.isGoogleEvent) || !linkedApplicationId,
  });

  const [isEditing, setIsEditing] = useState<boolean>(false);
  const [isCancelConfirmOpen, setIsCancelConfirmOpen] = useState<boolean>(false);
  const [cancelReason, setCancelReason] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [customMsg, setCustomMsg] = useState<CustomMessageValues>({
    customEmailSubject: '',
    customEmailMessage: '',
    customSmsMessage: '',
    isCustomized: false,
  });

  const handleCustomMsgChange = React.useCallback((vals: CustomMessageValues) => {
    setCustomMsg(vals);
  }, []);

  const [formData, setFormData] = useState<FormDataState>({
    title: '',
    description: '',
    date: '',
    startTime: '',
    endTime: '',
    status: 'SCHEDULED',
    interviewerId: null,
    location: '',
    meetingLink: '',
  });

  const [availableSlots, setAvailableSlots] = useState<any[]>([]);

  const actualInterviewId =
    interview?.rawId ||
    (typeof interview?.id === 'string' && interview.id.startsWith('iv-')
      ? parseInt(interview.id.replace('iv-', ''), 10)
      : interview?.id);

  const toLocalDateString = (d?: Date | null) => {
    if (!d) return '';
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };

  // Track which interview session is currently opened so background polling never wipes in-progress edits
  const activeSessionKeyRef = useRef<string>('');
  const originalScheduleRef = useRef<{ date: string; startTime: string; endTime: string }>({
    date: '',
    startTime: '',
    endTime: '',
  });

  useEffect(() => {
    if (!isDrawerOpen || !interview) {
      activeSessionKeyRef.current = '';
      setShowMessageModal(false);
      return;
    }

    const sessionKey = String(interview.id ?? actualInterviewId ?? '');
    const isNewSessionOpen = activeSessionKeyRef.current !== sessionKey;
    if (isNewSessionOpen) {
      activeSessionKeyRef.current = sessionKey;
      setIsEditing(false);
      setIsCancelConfirmOpen(false);
      setCancelReason('');
      setErrorMsg('');
      setCustomMsg({
        customEmailSubject: '',
        customEmailMessage: '',
        customSmsMessage: '',
        isCustomized: false,
      });
    }

    // Only hydrate form fields when opening a session or while not actively editing
    if (isNewSessionOpen || !isEditing) {
      const rawStart = interview.start_time || interview.start || interview.start_datetime;
      const rawEnd = interview.end_time || interview.end || interview.end_datetime;
      const start = rawStart ? new Date(rawStart) : null;
      const end = rawEnd ? new Date(rawEnd) : null;

      const dateStr = start && !isNaN(start.getTime()) ? toLocalDateString(start) : '';
      const startStr =
        start && !isNaN(start.getTime())
          ? `${String(start.getHours()).padStart(2, '0')}:${String(start.getMinutes()).padStart(2, '0')}`
          : '09:00';
      const endStr =
        end && !isNaN(end.getTime())
          ? `${String(end.getHours()).padStart(2, '0')}:${String(end.getMinutes()).padStart(2, '0')}`
          : '10:00';

      originalScheduleRef.current = { date: dateStr, startTime: startStr, endTime: endStr };

      const inferredType = inferInterviewType(interview);
      setVenue({
        interviewType: inferredType,
        location: interview.location || '',
        meetingLink: interview.meeting_link || '',
        instructions: interview.instructions || '',
        platform:
          interview.platform ||
          resolveMeetingPlatform(interview.meeting_link, interview.platform) ||
          '',
      });
      setFormData({
        title: interview.title || '',
        description: interview.description || '',
        date: dateStr,
        startTime: startStr,
        endTime: endStr,
        status: interview.status || 'SCHEDULED',
        interviewerId: interview.interviewer_id || null,
        location: interview.location || '',
        meetingLink: interview.meeting_link || '',
      });
    }
  }, [interview, isDrawerOpen, actualInterviewId, isEditing]);

  const isWeekday = (dateStr?: string) => {
    if (!dateStr) return false;
    const d = new Date(dateStr + 'T00:00:00');
    const day = d.getDay();
    return day !== 0 && day !== 6;
  };

  useEffect(() => {
    if (isDrawerOpen && isEditing && formData.date && isWeekday(formData.date)) {
      const timer = setTimeout(async () => {
        try {
          const res = await getSlots({
            start_date: `${formData.date}T09:00:00`,
            end_date: `${formData.date}T17:00:00`,
            hr_id: formData.interviewerId || undefined
          }).unwrap();
          const rawSlots = Array.isArray(res) ? (res || []) : (res?.slots || []);
          setAvailableSlots(filterFutureInterviewSlots(rawSlots));
        } catch {
          setAvailableSlots([]);
        }
      }, 400);
      return () => clearTimeout(timer);
    }
  }, [isDrawerOpen, formData.date, formData.interviewerId, isEditing, getSlots]);

  if (!shouldRender || !interview) return null;

  const rawUserId = typeof localStorage !== 'undefined' ? localStorage.getItem('user_id') : null;
  const loggedInUserId = rawUserId ? parseInt(rawUserId, 10) : null;
  const userRole = reduxUserRole || (typeof localStorage !== 'undefined' ? localStorage.getItem('role') : null);
  const isOwner = !interview.interviewer_id || interview.interviewer_id === loggedInUserId;
  const isAdmin = userRole === 'ADMIN' || userRole === 'SUPERADMIN';
  const canModify = !interview.isGoogleEvent && (isOwner || isAdmin);
  const isGoogleOnlyEvent = Boolean(interview.isGoogleEvent);

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validInterviewVenue(venue)) {
      setErrorMsg(getInterviewVenueError(venue) || 'Choose an interview type and complete the required location or meeting link.');
      return;
    }

    if (!canModify) return;
    setErrorMsg('');

    if (!isWeekday(formData.date)) {
      setErrorMsg('Interviews can only be scheduled on weekdays (Monday – Friday).');
      return;
    }

    const startHour = parseInt(formData.startTime.split(':')[0], 10);
    const startMin = parseInt(formData.startTime.split(':')[1], 10) || 0;
    const endHour = parseInt(formData.endTime.split(':')[0], 10);
    const endMin = parseInt(formData.endTime.split(':')[1], 10) || 0;

    const scheduleChanged =
      formData.date !== originalScheduleRef.current.date ||
      formData.startTime !== originalScheduleRef.current.startTime ||
      formData.endTime !== originalScheduleRef.current.endTime;
    const isActiveTargetStatus = ['SCHEDULED', 'CONFIRMED'].includes((formData.status || '').toUpperCase());

    const todayStr = toLocalDateString(new Date());
    if ((scheduleChanged || isActiveTargetStatus) && formData.date < todayStr) {
      setErrorMsg('Cannot reschedule interview to a past date. This date is unavailable.');
      return;
    }

    if (startHour < 9 || endHour > 17 || (endHour === 17 && endMin > 0)) {
      setErrorMsg('Interviews must fall within working hours (9:00 AM – 5:00 PM).');
      return;
    }

    const startMinutes = startHour * 60 + startMin;
    const endMinutes = endHour * 60 + endMin;
    // Lunch break: 12:00 PM (720 min) to 1:00 PM (780 min)
    if (startMinutes < 780 && endMinutes > 720) {
      setErrorMsg('Interviews cannot be scheduled during lunch break (12:00 PM – 1:00 PM).');
      return;
    }

    const startDateTime = `${formData.date}T${formData.startTime}:00`;
    const endDateTime = `${formData.date}T${formData.endTime}:00`;

    if (new Date(startDateTime) >= new Date(endDateTime)) {
      setErrorMsg('End time must be after start time.');
      return;
    }

    if (scheduleChanged && isActiveTargetStatus && isPastInterviewSlot(startDateTime)) {
      setErrorMsg('Cannot reschedule interview to a time that has already passed.');
      return;
    }

    try {
      await updateInterview({
        interviewId: actualInterviewId,
        title: formData.title,
        description: formData.description,
        start_time: startDateTime,
        end_time: endDateTime,
        status: formData.status,
        interviewer_id: formData.interviewerId || undefined,
        ...venuePayload(venue),
        ...(customMsg.isCustomized
          ? {
              custom_email_subject: customMsg.customEmailSubject || undefined,
              custom_email_message: customMsg.customEmailMessage || undefined,
              custom_sms_message: customMsg.customSmsMessage || undefined,
            }
          : {}),
      }).unwrap();

      setIsEditing(false);
      if (onStatusChanged) onStatusChanged();
    } catch (err: any) {
      setErrorMsg(err?.data?.detail || 'Failed to update interview. Please check slot availability.');
    }
  };

  const handleConfirmCancelSession = async () => {
    if (!canModify) return;
    setErrorMsg('');
    try {
      await cancelInterview({
        interviewId: actualInterviewId,
        reason: cancelReason.trim() || undefined,
        ...(customMsg.isCustomized
          ? {
              custom_email_subject: customMsg.customEmailSubject || undefined,
              custom_email_message: customMsg.customEmailMessage || undefined,
              custom_sms_message: customMsg.customSmsMessage || undefined,
            }
          : {}),
      }).unwrap();
      setIsCancelConfirmOpen(false);
      if (onStatusChanged) onStatusChanged();
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.data?.detail || 'Failed to cancel interview session.');
    }
  };

  const handleQuickStatusChange = async (newStatus: string) => {
    if (!canModify) return;
    setErrorMsg('');
    try {
      await updateInterview({
        interviewId: actualInterviewId,
        status: newStatus
      }).unwrap();
      if (onStatusChanged) onStatusChanged();
    } catch (err: any) {
      setErrorMsg(err?.data?.detail || 'Failed to update interview status.');
    }
  };

  const formatDateTime = (dateVal?: string | Date) => {
    if (!dateVal) return 'N/A';
    const d = new Date(dateVal);
    return d.toLocaleString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true
    });
  };

  const getStatusBadge = (status?: string) => {
    switch (status?.toUpperCase()) {
      case 'CONFIRMED':
        return <span className="bg-emerald-50 text-emerald-700 border border-emerald-200 px-3 py-1 rounded-full text-xs font-semibold tracking-wider uppercase">Confirmed</span>;
      case 'RESCHEDULE_REQUESTED':
        return <span className="bg-amber-50 text-amber-700 border border-amber-200 px-3 py-1 rounded-full text-xs font-semibold tracking-wider uppercase">Reschedule Requested</span>;
      case 'ESCALATED_TO_HR':
        return <span className="bg-blue-50 text-blue-700 border border-blue-200 px-3 py-1 rounded-full text-xs font-semibold tracking-wider uppercase">Escalated to HR</span>;
      case 'COMPLETED':
        return <span className="bg-emerald-50 text-emerald-700 border border-emerald-200 px-3 py-1 rounded-full text-xs font-semibold tracking-wider uppercase">Completed</span>;
      case 'CANCELED':
      case 'CANCELLED':
        return <span className="bg-rose-50 text-rose-700 border border-rose-200 px-3 py-1 rounded-full text-xs font-semibold tracking-wider uppercase">Canceled</span>;
      case 'NO_SHOW':
        return <span className="bg-amber-50 text-amber-700 border border-amber-200 px-3 py-1 rounded-full text-xs font-semibold tracking-wider uppercase">No Show</span>;
      default:
        return <span className="bg-rose-50 text-[#D10043] border border-rose-200 px-3 py-1 rounded-full text-xs font-semibold tracking-wider uppercase">Scheduled</span>;
    }
  };

  const inferredDisplayType = inferInterviewType(interview);
  const currentAssignedMissingFromGoogle =
    formData.interviewerId &&
    !googleInterviewers.some((hr: any) => hr.id === formData.interviewerId);

  const drawerMarkup = (
    <>
      <div
        className={`fixed inset-0 z-[60] flex justify-end overflow-hidden overscroll-none ${
          isVisible ? 'pointer-events-auto' : 'pointer-events-none'
        }`}
      >
        {/* Subtle Dimmed Backdrop */}
        <div
          ref={backdropRef}
          aria-hidden="true"
          onClick={onClose}
          className={`fixed inset-0 bg-slate-950/35 backdrop-blur-[2px] transition-opacity duration-300 ease-out touch-none overscroll-none ${
            isVisible ? 'opacity-100' : 'opacity-0'
          }`}
        />

        {/* Right-Side Slide-Over Drawer (Side Div) */}
        <div
          role="dialog"
          aria-modal="true"
          aria-label={isGoogleOnlyEvent ? 'Google Calendar Event' : isEditing ? 'Reschedule or Edit Interview' : 'Interview Session Details'}
          className={`relative z-10 w-full max-w-[820px] h-full bg-white shadow-[-16px_0_48px_rgba(15,23,42,0.16)] border-l border-slate-200/90 flex flex-col overflow-hidden overscroll-contain transform transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform ${
            isVisible ? 'translate-x-0' : 'translate-x-full'
          }`}
        >
          {/* Sticky Executive Drawer Header */}
          <header className="px-5 sm:px-6 py-4 border-b border-slate-200/80 flex items-start justify-between gap-4 bg-white shrink-0">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className={`h-2.5 w-2.5 rounded-full ${isGoogleOnlyEvent ? 'bg-blue-500' : 'bg-[#D10043]'} shrink-0`} />
                <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                  {isGoogleOnlyEvent
                    ? 'Google Calendar Event'
                    : isEditing
                    ? 'Reschedule & Edit Session'
                    : 'Interview Session Details'}
                </span>
              </div>
              <h2 className="text-lg font-semibold text-slate-950 tracking-tight leading-snug mt-1 truncate">
                {interview.title || interview.summary || 'Interview Session'}
              </h2>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close interview details drawer"
              title="Close (Esc)"
              className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
            >
              <X size={18} />
            </button>
          </header>

          {/* Scrollable Drawer Body */}
          <div className="flex-1 overflow-y-auto overscroll-contain p-5 sm:p-6 space-y-5 sm:space-y-6 bg-[#F8FAFC]/40">
            {errorMsg && (
              <div className="bg-rose-50 border border-rose-200 text-rose-700 px-4 py-3 rounded-xl flex items-center gap-3 text-xs font-semibold">
                <AlertCircle size={18} className="shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* Read-Only Notice Banner for Other HR Users */}
            {!canModify && !isGoogleOnlyEvent && (
              <div className="bg-slate-50 border border-slate-200 text-slate-700 px-4 py-3.5 rounded-xl flex items-center gap-3 text-xs font-semibold shadow-2xs">
                <Lock size={17} className="text-slate-500 shrink-0" />
                <span>
                  Assigned to <span className="font-semibold text-slate-900">{interview.interviewer_name || interview.interviewer?.fullname || 'another HR'}</span>. Read-only view: you cannot edit, reschedule, or cancel this interview.
                </span>
              </div>
            )}

            {/* VIEW MODE */}
            {!isEditing || !canModify ? (
              <>
                {/* Event Schedule Banner & Status */}
                <div className="bg-white border border-slate-200/85 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 shadow-2xs">
                  <div className="min-w-0">
                    <h3 className="text-lg sm:text-xl font-semibold text-slate-950 tracking-tight break-words">
                      {interview.title || interview.summary || 'Interview Session'}
                    </h3>
                    <div className="flex items-center gap-2 mt-2 flex-wrap">
                      <Calendar size={14} className="text-[#D10043] shrink-0" />
                      <span className="text-sm font-medium text-slate-700">
                        {formatDateTime(interview.start_time || interview.start || interview.start_datetime)}
                        {(interview.end_time || interview.end || interview.end_datetime) && (
                          <span>
                            {' '}–{' '}
                            {new Date(interview.end_time || interview.end || interview.end_datetime).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true })}
                          </span>
                        )}
                      </span>
                    </div>
                  </div>
                  <div className="shrink-0">
                    {isGoogleOnlyEvent ? (
                      <span className="bg-blue-50 text-blue-700 border border-blue-200 px-3 py-1 rounded-full text-xs font-semibold tracking-wider uppercase">
                        Google Event
                      </span>
                    ) : (
                      getStatusBadge(interview.status)
                    )}
                  </div>
                </div>

                {/* Candidate Card (For System Interviews) */}
                {!isGoogleOnlyEvent && (
                  <div className="bg-white border border-slate-200/85 rounded-2xl p-5 shadow-2xs">
                    <p className="text-[11px] font-semibold uppercase text-slate-400 tracking-wider mb-3">
                      Candidate Profile
                    </p>
                    <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                      <div className="flex items-center gap-3.5 min-w-0 flex-1">
                        <div className="w-12 h-12 rounded-xl bg-rose-50 text-[#D10043] border border-rose-100 flex items-center justify-center font-semibold text-lg shrink-0">
                          {interview.candidate_name ? interview.candidate_name.charAt(0).toUpperCase() : <User size={20} />}
                        </div>
                        <div className="flex-1 min-w-0">
                          <h4 className="text-base font-semibold text-slate-900 truncate">
                            {interview.candidate_name || 'Assigned Candidate'}
                          </h4>
                          <p className="text-xs text-slate-500 font-semibold flex items-center gap-1.5 mt-0.5">
                            <Briefcase size={12} className="text-slate-400 shrink-0" />
                            <span className="truncate">{interview.job_title || 'Application Position'}</span>
                          </p>
                        </div>
                      </div>
                      {linkedApplicationId && (
                        <button
                          type="button"
                          onClick={() => setShowMessageModal(true)}
                          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-[#D10043] text-white text-xs font-semibold transition-colors cursor-pointer shrink-0"
                        >
                          <MessageSquare size={13} />
                          <span>Message Applicant</span>
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-4 pt-4 border-t border-slate-100">
                      <div className="flex items-center gap-2 text-xs text-slate-600 font-medium min-w-0">
                        <Mail size={14} className="text-slate-400 shrink-0" />
                        <span className="truncate">{interview.candidate_email || 'No email provided'}</span>
                      </div>
                      <div className="flex items-center gap-2 text-xs text-slate-600 font-medium">
                        <Phone size={14} className="text-slate-400 shrink-0" />
                        <span>{interview.candidate_phone || 'No phone provided'}</span>
                      </div>
                    </div>
                    {(applicationDetails?.resume_url || interview?.candidate_resume_url) && (
                      <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600">
                          <FileText size={14} className="text-[#D10043]" />
                          Attached Resume / CV
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            const targetUrl = applicationDetails?.resume_url || interview?.candidate_resume_url;
                            if (!targetUrl) return;
                            openProtectedFileInNewTab(
                              targetUrl,
                              `${(interview?.candidate_name || 'Candidate').replace(/\s+/g, '_')}_Resume.pdf`
                            ).catch((err) => {
                              console.error('Failed to open resume:', err);
                              setErrorMsg('Failed to open candidate resume file.');
                            });
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer"
                        >
                          <span>View / Download Resume</span>
                          <ExternalLink size={12} />
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* Applicant Clarification Answers for Interview Reference */}
                {!isGoogleOnlyEvent && applicationDetails && (
                  <RequirementEvidence
                    items={applicationDetails.requirement_evaluations}
                    clarificationResponses={applicationDetails.clarification_responses}
                    confirmedAt={applicationDetails.created_at || applicationDetails.date}
                    title="Applicant Clarification Answers (Interview Reference)"
                    interviewHint="Review these applicant-confirmed answers to ask follow-up questions during the interview."
                  />
                )}

                {/* Assigned HR Interviewer / Panelist Card */}
                {!isGoogleOnlyEvent && (
                  <div className="bg-white border border-rose-100 rounded-2xl p-5 shadow-2xs">
                    <p className="text-[11px] font-semibold uppercase text-[#D10043] tracking-wider mb-3">
                      Assigned HR Interviewer / Panelist
                    </p>
                    <div className="flex items-center gap-3.5">
                      <div className="w-11 h-11 rounded-xl bg-rose-50 text-[#D10043] border border-rose-100 flex items-center justify-center font-semibold text-base shrink-0">
                        {(interview.interviewer_name || interview.interviewer?.fullname || 'H').charAt(0).toUpperCase()}
                      </div>
                      <div className="flex-1 min-w-0">
                        <h4 className="text-sm font-semibold text-slate-900 truncate">
                          {interview.interviewer_name || interview.interviewer?.fullname || 'Mariwasa Siam Ceramics HR'}
                        </h4>
                        <p className="text-xs text-slate-500 font-medium truncate mt-0.5">
                          {interview.interviewer_email || interview.interviewer?.email || 'HR Department'}
                        </p>
                      </div>
                      <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold bg-rose-50 text-[#D10043] border border-rose-100 uppercase tracking-wider shrink-0">
                        HR Panelist
                      </span>
                    </div>
                  </div>
                )}

                {/* Venue, Format, Platform, Meeting Link & Notes */}
                {(() => {
                  const resolvedPlatform = resolveMeetingPlatform(interview.meeting_link, interview.platform);
                  return (
                    <div className="bg-white border border-slate-200/85 rounded-2xl p-5 shadow-2xs space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                        <p className="text-[11px] font-semibold uppercase text-slate-400 tracking-wider">
                          Interview Format &amp; Session Logistics
                        </p>
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                          {inferredDisplayType === 'Online' ? <Video size={12} className="text-blue-600" /> : <MapPin size={12} className="text-[#D10043]" />}
                          <span>{inferredDisplayType || 'Not specified'}</span>
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {interview.location && (
                          <div className="bg-slate-50/80 border border-slate-200/70 rounded-xl p-3.5">
                            <p className="text-[11px] font-semibold uppercase text-slate-400 tracking-wider mb-1 flex items-center gap-1">
                              <MapPin size={11} className="text-[#D10043]" /> Venue / Location
                            </p>
                            <p className="text-xs font-semibold text-slate-800 break-words">{interview.location}</p>
                          </div>
                        )}
                        {interview.meeting_link && (
                          <div className="bg-slate-50/80 border border-slate-200/70 rounded-xl p-3.5">
                            <p className="text-[11px] font-semibold uppercase text-slate-400 tracking-wider mb-1 flex items-center gap-1">
                              <Video size={11} className="text-[#D10043]" />{' '}
                              {resolvedPlatform && resolvedPlatform !== 'Other'
                                ? `${resolvedPlatform} Link`
                                : 'Meeting Link'}
                            </p>
                            <a
                              href={interview.meeting_link}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-xs font-semibold text-[#D10043] hover:underline break-all"
                            >
                              {interview.meeting_link}
                            </a>
                          </div>
                        )}
                      </div>

                      {interview.instructions && (
                        <div className="text-xs text-slate-700 bg-slate-50/70 border border-slate-200/70 rounded-xl p-3.5">
                          <span className="font-semibold text-slate-900 block mb-0.5">Candidate Instructions</span>
                          <p className="leading-relaxed">{interview.instructions}</p>
                        </div>
                      )}

                      {(interview.description || interview.notes) && (
                        <div>
                          <p className="text-[11px] font-semibold uppercase text-slate-400 tracking-wider mb-1.5">
                            Agenda &amp; Notes
                          </p>
                          <p className="text-xs text-slate-700 font-medium bg-slate-50/70 p-3.5 rounded-xl border border-slate-200/70 leading-relaxed whitespace-pre-wrap">
                            {interview.description || interview.notes}
                          </p>
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* Candidate Email Notification Box */}
                <div className="bg-rose-50/60 border border-rose-200/80 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-[#D10043] text-white flex items-center justify-center shadow-2xs shrink-0">
                      <Mail size={18} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold uppercase text-[#D10043] tracking-wider">
                        Candidate Email Notification
                      </p>
                      <p className="text-xs font-semibold text-slate-800 break-words mt-0.5">
                        {interview.candidate_email
                          ? `Interview schedule details sent to ${interview.candidate_email}`
                          : "Scheduled interview notification sent to candidate's registered email"}
                      </p>
                    </div>
                  </div>
                  <span className="px-3 py-1 bg-white border border-rose-200 text-[#D10043] rounded-xl text-xs font-semibold shadow-2xs shrink-0">
                    Emailed via SMTP
                  </span>
                </div>

                {/* SMS & Email Message Logs */}
                {!isGoogleOnlyEvent && (
                  <div className="bg-white border border-slate-200/85 rounded-2xl p-5 shadow-2xs space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-xl bg-rose-50 text-[#D10043] border border-rose-100 flex items-center justify-center shrink-0">
                          <MessageSquare size={18} />
                        </div>
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <h4 className="text-sm font-semibold text-slate-900 tracking-tight">
                              SMS &amp; Email Notification Logs
                            </h4>
                            <span className="px-2 py-0.5 bg-rose-50 text-[#D10043] border border-rose-100 rounded-full text-[10px] font-semibold uppercase tracking-wider">
                              IPROG SMS + Email
                            </span>
                          </div>
                          <p className="text-xs text-slate-500">
                            Automated interview SMS &amp; email delivery tracking
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="bg-slate-50/80 p-3 rounded-xl border border-slate-200/70">
                      <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider block">
                        Candidate Phone (SMS Recipient)
                      </span>
                      <span className="text-xs font-semibold text-slate-900 flex items-center gap-1.5 mt-0.5">
                        <Phone size={13} className="text-[#D10043]" />
                        {interview.candidate_phone || 'No phone provided'}
                      </span>
                    </div>

                    {(() => {
                      const interviewMsgLogs = extractMessageLogs(
                        [interview],
                        [],
                        interview?.candidate_phone,
                        interview?.candidate_email
                      );
                      const queuedSmsCount = interviewMsgLogs.filter(
                        (m) => m.channel === 'SMS' && m.status !== 'FAILED'
                      ).length;
                      const failedSmsCount = interviewMsgLogs.filter(
                        (m) => m.channel === 'SMS' && m.status === 'FAILED'
                      ).length;
                      return (
                        <div className="pt-2 border-t border-slate-100">
                          <div className="flex items-center justify-between gap-2 flex-wrap text-xs font-semibold text-slate-600 py-1">
                            <span className="flex items-center gap-1.5">
                              <MessageSquare size={14} className="text-emerald-600" />
                              Message Logs ({interviewMsgLogs.length})
                            </span>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              {queuedSmsCount > 0 && (
                                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold uppercase bg-emerald-50 text-emerald-800 border border-emerald-200 inline-flex items-center gap-1">
                                  <Check size={10} />
                                  <span>SMS Queued{queuedSmsCount > 1 ? ` (${queuedSmsCount})` : ''}</span>
                                </span>
                              )}
                              {failedSmsCount > 0 && (
                                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold uppercase bg-rose-50 text-rose-800 border border-rose-200 inline-flex items-center gap-1">
                                  <AlertCircle size={10} />
                                  <span>SMS Failed{failedSmsCount > 1 ? ` (${failedSmsCount})` : ''}</span>
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="mt-2 space-y-2 max-h-52 overflow-y-auto pr-1">
                            {interviewMsgLogs.length > 0 ? (
                              interviewMsgLogs.map((msg, idx) => {
                                const isFailed = msg.status === 'FAILED';
                                return (
                                  <div
                                    key={msg.id || idx}
                                    className={`p-3 rounded-xl border flex flex-col sm:flex-row sm:items-start justify-between gap-2 text-xs ${
                                      isFailed
                                        ? 'bg-rose-50/60 border-rose-200'
                                        : 'bg-slate-50/70 border-slate-200/70'
                                    }`}
                                  >
                                    <div className="space-y-0.5 min-w-0">
                                      <div className="flex items-center gap-2 flex-wrap">
                                        <span className="font-semibold text-slate-900">{msg.label}</span>
                                        <span
                                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase border ${
                                            msg.channel === 'SMS'
                                              ? 'bg-indigo-50 text-indigo-800 border-indigo-200'
                                              : 'bg-sky-50 text-sky-800 border-sky-200'
                                          }`}
                                        >
                                          {msg.channel}
                                        </span>
                                        <span
                                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase border inline-flex items-center gap-1 ${
                                            isFailed
                                              ? 'bg-rose-100 text-rose-800 border-rose-200'
                                              : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                          }`}
                                        >
                                          {isFailed ? <AlertCircle size={9} /> : <Check size={9} />}
                                          <span>{msg.status || (msg.channel === 'SMS' ? 'QUEUED' : 'DELIVERED')}</span>
                                        </span>
                                      </div>
                                      <p className="text-xs text-slate-500 font-medium break-all">To {msg.recipient}</p>
                                      {msg.details && (
                                        <p className={`text-xs leading-relaxed ${isFailed ? 'text-rose-700 font-medium' : 'text-slate-600'}`}>
                                          {msg.details}
                                        </p>
                                      )}
                                    </div>
                                    <span className="text-[11px] text-slate-400 font-mono shrink-0">
                                      {formatUtcLogTimestamp(msg.created_at)}
                                    </span>
                                  </div>
                                );
                              })
                            ) : (
                              <p className="text-xs text-slate-400 font-medium py-2 text-center">
                                No SMS or message logs recorded yet.
                              </p>
                            )}
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                )}

                {/* Google Sync Status Indicator */}
                <div className="p-4 rounded-xl bg-white border border-slate-200/85 flex items-center justify-between text-xs shadow-2xs">
                  <div className="flex items-center gap-2.5">
                    <div className={`w-2.5 h-2.5 rounded-full ${interview.google_event_id ? 'bg-emerald-500' : 'bg-slate-400'}`} />
                    <span className="font-semibold text-slate-700">
                      {interview.google_event_id ? 'Synchronized with Google Calendar' : 'Local System Schedule'}
                    </span>
                  </div>
                  {interview.google_event_id && (
                    <span className="text-xs font-mono text-slate-400 truncate max-w-[160px]">
                      ID: {interview.google_event_id}
                    </span>
                  )}
                </div>

                {/* Cancel Confirmation Workspace (Inline inside Side Drawer) */}
                {!isGoogleOnlyEvent && canModify && isCancelConfirmOpen && (
                  <div className="p-5 bg-rose-50/70 border border-rose-200 rounded-2xl space-y-4 shadow-2xs">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <h4 className="text-sm font-semibold text-rose-950">
                          Cancel Interview &amp; Notify Candidate
                        </h4>
                        <p className="text-xs text-rose-800/90 mt-0.5">
                          Canceling removes the event from Google Calendar and updates the candidate&apos;s dashboard in real time.
                        </p>
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-rose-900 mb-1.5">
                        Cancellation Reason (Included in Email &amp; SMS)
                      </label>
                      <input
                        type="text"
                        value={cancelReason}
                        onChange={(e) => setCancelReason(e.target.value)}
                        placeholder="e.g., Panelist unavailable; HR will reach out with new dates"
                        className="w-full px-3.5 py-2.5 bg-white border border-rose-200 rounded-xl text-[13px] font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-400"
                      />
                    </div>
                    <CustomMessagePreviewSection
                      templateKey="interview_canceled"
                      candidateName={interview.candidate_name}
                      candidateEmail={interview.candidate_email}
                      jobTitle={interview.job_title}
                      interviewTitle={interview.title}
                      startTime={interview.start_time || interview.start}
                      endTime={interview.end_time || interview.end}
                      interviewerName={interview.interviewer_name}
                      interviewerEmail={interview.interviewer_email}
                      location={interview.location}
                      reason={cancelReason}
                      onChange={handleCustomMsgChange}
                    />
                    <div className="flex flex-wrap justify-end gap-2.5 pt-2">
                      <button
                        type="button"
                        onClick={() => setIsCancelConfirmOpen(false)}
                        className="px-4 py-2 bg-white border border-slate-200 text-slate-700 rounded-xl text-xs font-semibold hover:bg-slate-50 cursor-pointer"
                      >
                        Keep Schedule
                      </button>
                      <button
                        type="button"
                        disabled={isCanceling}
                        onClick={handleConfirmCancelSession}
                        className="px-5 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-semibold disabled:opacity-50 inline-flex items-center gap-2 cursor-pointer"
                      >
                        {isCanceling && <RefreshCw size={13} className="animate-spin" />}
                        <span>{isCanceling ? 'Canceling & Notifying...' : 'Confirm Cancellation'}</span>
                      </button>
                    </div>
                  </div>
                )}
              </>
            ) : (
              /* RESCHEDULE / EDIT FORM */
              <form id="interview-details-edit-form" onSubmit={handleSaveEdit} className="space-y-5">
                <div className="bg-white border border-slate-200/85 rounded-2xl p-5 shadow-2xs space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Interview Title
                    </label>
                    <input
                      type="text"
                      value={formData.title}
                      onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                      className="w-full px-3.5 py-2.5 bg-slate-50 focus:bg-white border border-slate-200 rounded-xl text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#D10043]/20 focus:border-[#D10043]"
                      required
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Assigned HR Interviewer / Panelist (Google-Registered Only)
                    </label>
                    <select
                      value={formData.interviewerId || ''}
                      onChange={(e) => setFormData({ ...formData, interviewerId: e.target.value ? parseInt(e.target.value, 10) : null })}
                      className="w-full px-3.5 py-2.5 bg-slate-50 focus:bg-white border border-slate-200 rounded-xl text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#D10043]/20 focus:border-[#D10043]"
                    >
                      {currentAssignedMissingFromGoogle && (
                        <option value={formData.interviewerId || ''} disabled>
                          {interview.interviewer_name || `HR #${formData.interviewerId}`} (Previous Assignment — Select Google HR)
                        </option>
                      )}
                      {googleInterviewers.map((hr: any) => (
                        <option key={hr.id} value={hr.id}>
                          {hr.fullname} ({hr.position || 'HR Specialist'}) • {hr.email}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Date (Mon – Fri)
                      </label>
                      <input
                        type="date"
                        min={toLocalDateString(new Date())}
                        value={formData.date}
                        onChange={(e) => setFormData({ ...formData, date: e.target.value })}
                        className="w-full px-3.5 py-2.5 bg-slate-50 focus:bg-white border border-slate-200 rounded-xl text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#D10043]/20 focus:border-[#D10043]"
                        required
                      />
                      {formData.date && formData.date < toLocalDateString(new Date()) && (
                        <p className="text-xs text-rose-600 font-semibold mt-1 flex items-center gap-1">
                          <AlertCircle size={12} /> Past date selected.
                        </p>
                      )}
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Start Time
                      </label>
                      <input
                        type="time"
                        min="09:00"
                        max="16:30"
                        value={formData.startTime}
                        onChange={(e) => setFormData({ ...formData, startTime: e.target.value })}
                        className="w-full px-3.5 py-2.5 bg-slate-50 focus:bg-white border border-slate-200 rounded-xl text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#D10043]/20 focus:border-[#D10043]"
                        required
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        End Time
                      </label>
                      <input
                        type="time"
                        min="09:30"
                        max="17:00"
                        value={formData.endTime}
                        onChange={(e) => setFormData({ ...formData, endTime: e.target.value })}
                        className="w-full px-3.5 py-2.5 bg-slate-50 focus:bg-white border border-slate-200 rounded-xl text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#D10043]/20 focus:border-[#D10043]"
                        required
                      />
                    </div>
                  </div>

                  {/* Available Slots Helper */}
                  {formData.date && isWeekday(formData.date) && (
                    <div className="p-4 bg-slate-50/80 rounded-xl border border-slate-200">
                      <p className="text-xs font-semibold uppercase text-slate-500 tracking-wider mb-2 flex items-center gap-1.5">
                        <Clock size={12} className="text-[#D10043]" />
                        Available Conflict-Free Slots for {formData.date}:
                      </p>
                      {isFetchingSlots ? (
                        <div className="flex items-center gap-2 text-xs text-slate-500 py-1">
                          <RefreshCw size={12} className="animate-spin text-[#D10043]" />
                          Checking schedule availability...
                        </div>
                      ) : availableSlots.length > 0 ? (
                        <div className="flex flex-wrap gap-2 pt-1">
                          {availableSlots.slice(0, 8).map((slot, i) => {
                            const formatTimeToHHMM = (dtStr: string | Date) => {
                              const d = new Date(dtStr);
                              return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
                            };
                            const sTime = formatTimeToHHMM(slot.start_time);
                            const eTime = formatTimeToHHMM(slot.end_time);
                            const slotIsPast = isPastInterviewSlot(slot.start_time);
                            return (
                              <button
                                type="button"
                                key={i}
                                disabled={slotIsPast}
                                onClick={() => {
                                  if (!slotIsPast) setFormData({ ...formData, startTime: sTime, endTime: eTime });
                                }}
                                className={`px-2.5 py-1.5 border rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                                  slotIsPast
                                    ? 'bg-slate-100 border-slate-200 text-slate-400 opacity-60 cursor-not-allowed line-through'
                                    : formData.startTime === sTime && formData.endTime === eTime
                                    ? 'bg-[#D10043] border-[#D10043] text-white'
                                    : 'bg-white hover:bg-rose-50 hover:border-[#D10043] hover:text-[#D10043] border-slate-200 text-slate-700'
                                }`}
                              >
                                {sTime} - {eTime}{slotIsPast ? ' (Past)' : ''}
                              </button>
                            );
                          })}
                        </div>
                      ) : (
                        <p className="text-xs text-amber-600 font-medium">No system recommendations found for this date. Ensure hours are between 9:00 AM – 5:00 PM.</p>
                      )}
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Session Status
                    </label>
                    <select
                      value={formData.status}
                      onChange={(e) => setFormData({ ...formData, status: e.target.value })}
                      className="w-full px-3.5 py-2.5 bg-slate-50 focus:bg-white border border-slate-200 rounded-xl text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#D10043]/20 focus:border-[#D10043]"
                    >
                      <option value="SCHEDULED">SCHEDULED</option>
                      <option value="COMPLETED">COMPLETED</option>
                      <option value="CANCELED">CANCELED</option>
                      <option value="NO_SHOW">NO SHOW</option>
                    </select>
                  </div>

                  <InterviewVenueFields value={venue} onChange={setVenue} companyAddress={interviewDefaults?.company_address} />

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Description / Notes
                    </label>
                    <textarea
                      rows={3}
                      value={formData.description}
                      onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                      placeholder="Add interview agenda or notes for HR panel..."
                      className="w-full px-3.5 py-2.5 bg-slate-50 focus:bg-white border border-slate-200 rounded-xl text-sm font-normal text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#D10043]/20 focus:border-[#D10043] resize-y"
                    />
                  </div>
                </div>

                {(() => {
                  const selectedHr = googleInterviewers.find((i: any) => i.id === formData.interviewerId);
                  return (
                    <CustomMessagePreviewSection
                      templateKey={formData.status === 'CANCELED' ? 'interview_canceled' : 'interview_rescheduled'}
                      candidateName={interview.candidate_name}
                      candidateEmail={interview.candidate_email}
                      jobTitle={interview.job_title}
                      interviewTitle={formData.title}
                      startTime={formData.date && formData.startTime ? `${formData.date}T${formData.startTime}:00` : undefined}
                      endTime={formData.date && formData.endTime ? `${formData.date}T${formData.endTime}:00` : undefined}
                      interviewerName={selectedHr?.fullname || interview.interviewer_name}
                      interviewerEmail={selectedHr?.email || interview.interviewer_email}
                      location={venue.interviewType === 'Onsite' ? venue.location : ''}
                      meetingLink={venue.interviewType === 'Online' ? venue.meetingLink : ''}
                      notes={formData.description}
                      reason={formData.status === 'CANCELED' ? formData.description : undefined}
                      onChange={handleCustomMsgChange}
                    />
                  );
                })()}
              </form>
            )}
          </div>

          {/* Sticky Drawer Footer */}
          <footer className="px-5 sm:px-6 py-3.5 border-t border-slate-200/85 bg-white flex flex-wrap items-center justify-between gap-2.5 shrink-0">
            {isEditing && canModify ? (
              <>
                <span className="text-xs text-slate-500 font-medium hidden sm:inline">
                  Changes sync automatically with Google Calendar and Candidate Dashboard.
                </span>
                <div className="flex items-center gap-2.5 ml-auto w-full sm:w-auto justify-end">
                  <button
                    type="button"
                    onClick={() => setIsEditing(false)}
                    className="h-9 px-4 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
                  >
                    Cancel Edit
                  </button>
                  <button
                    type="submit"
                    form="interview-details-edit-form"
                    disabled={isUpdating || !validInterviewVenue(venue)}
                    className="h-9 px-5 bg-[#D10043] hover:bg-[#b5003a] text-white rounded-xl text-xs font-semibold transition-colors shadow-sm shadow-[#D10043]/20 disabled:opacity-50 inline-flex items-center gap-2 cursor-pointer"
                  >
                    {isUpdating && <RefreshCw size={13} className="animate-spin" />}
                    <span>{isUpdating ? 'Saving & Syncing...' : 'Save Changes'}</span>
                  </button>
                </div>
              </>
            ) : !isGoogleOnlyEvent && canModify ? (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setIsCancelConfirmOpen(false);
                      setErrorMsg('');
                      setIsEditing(true);
                    }}
                    className="h-9 px-4 bg-slate-900 hover:bg-[#D10043] text-white rounded-xl text-xs font-semibold transition-colors inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Edit3 size={14} />
                    <span>Reschedule / Edit</span>
                  </button>

                  {String(interview.status || '').toUpperCase() !== 'COMPLETED' &&
                    String(interview.status || '').toUpperCase() !== 'CANCELED' &&
                    String(interview.status || '').toUpperCase() !== 'CANCELLED' && (
                      <button
                        type="button"
                        disabled={isUpdating}
                        onClick={() => handleQuickStatusChange('COMPLETED')}
                        className="h-9 px-3.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-xl text-xs font-semibold transition-colors inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <CheckCircle2 size={14} />
                        <span>Mark Completed</span>
                      </button>
                    )}

                  {String(interview.status || '').toUpperCase() !== 'CANCELED' &&
                    String(interview.status || '').toUpperCase() !== 'CANCELLED' &&
                    !isCancelConfirmOpen && (
                      <button
                        type="button"
                        onClick={() => {
                          setErrorMsg('');
                          setCustomMsg({
                            customEmailSubject: '',
                            customEmailMessage: '',
                            customSmsMessage: '',
                            isCustomized: false,
                          });
                          setIsCancelConfirmOpen(true);
                        }}
                        className="h-9 px-3.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-xs font-semibold transition-colors inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <span>Cancel Session</span>
                      </button>
                    )}
                </div>

                <button
                  type="button"
                  onClick={onClose}
                  className="h-9 px-4 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 rounded-xl text-xs font-semibold transition-colors cursor-pointer ml-auto"
                >
                  Close
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="h-9 px-4 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 rounded-xl text-xs font-semibold transition-colors cursor-pointer ml-auto"
              >
                Close
              </button>
            )}
          </footer>
        </div>
      </div>

      <MessageApplicantModal
        isOpen={showMessageModal}
        onClose={() => setShowMessageModal(false)}
        applicationId={linkedApplicationId || null}
        candidateName={interview.candidate_name}
        jobTitle={interview.job_title}
      />
    </>
  );

  if (typeof document !== 'undefined') {
    return createPortal(drawerMarkup, document.body);
  }
  return drawerMarkup;
};

export default InterviewDetailsModal;
