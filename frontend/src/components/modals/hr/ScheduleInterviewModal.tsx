import InterviewVenueFields, { emptyInterviewVenue, getInterviewVenueError, validInterviewVenue, venuePayload } from './InterviewVenueFields';
import { useGetInterviewDefaultsQuery } from '../../../redux/api/apiSlice';
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useDrawerScrollLock, useDrawerTransition } from '../../../hooks/useDrawerScrollLock';
import {
  Calendar,
  Check,
  Clock,
  ShieldCheck,
  AlertCircle,
  X,
  Users,
  Mail,
  FileText,
  Lock
} from 'lucide-react';
import {
  useGetAvailableSlotsMutation,
  useScheduleInterviewMutation,
  useGetHRInterviewersQuery,
  useGetAllInterviewsQuery,
  useGetCandidateShortlistedForCombinedQuery,
} from '../../../redux/api/apiSlice';
import { getAssetUrl } from '../../../services/api';
import { isInactiveInterviewStatus, isUpcomingInterview, isPastInterviewSlot, filterFutureInterviewSlots } from '../../../utils/interviewUtils';
import { isWithdrawnStatus, isResolvedStatus } from '../../../utils/applicationTracker';
import CustomMessagePreviewSection, { CustomMessageValues } from '../../notifications/CustomMessagePreviewSection';

interface ScheduleInterviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  candidate?: any;
  onScheduled?: (candidate: any) => void;
}

interface FormDataState {
  date: string;
  title: string;
  description: string;
  selectedSlot: any;
}

const ScheduleInterviewModal: React.FC<ScheduleInterviewModalProps> = ({ isOpen, onClose, candidate: incomingCandidate, onScheduled }) => {
  const backdropRef = useRef<HTMLDivElement>(null);
  const lastCandidateRef = useRef<any>(incomingCandidate);
  if (incomingCandidate) {
    lastCandidateRef.current = incomingCandidate;
  }
  const candidate = incomingCandidate || lastCandidateRef.current;
  const isDrawerOpen = Boolean(isOpen && incomingCandidate);
  const { shouldRender, isVisible } = useDrawerTransition(isDrawerOpen, 300);

  useDrawerScrollLock({
    isOpen: isDrawerOpen,
    isRendered: shouldRender,
    backdropRef,
    onEscape: onClose,
  });
  const { data: interviewers = [] } = useGetHRInterviewersQuery();
  const googleInterviewers = useMemo(
    () => (interviewers || []).filter((hr: any) => Boolean(hr?.has_google_calendar)),
    [interviewers]
  );
  const { data: allInterviews = [] } = useGetAllInterviewsQuery();
  const { data: interviewDefaults } = useGetInterviewDefaultsQuery();
  const [venue, setVenue] = useState({ ...emptyInterviewVenue });
  const [getSlots, { isLoading: isFetchingSlots }] = useGetAvailableSlotsMutation();
  const [scheduleInterview, { isLoading: isScheduling }] = useScheduleInterviewMutation();

  const [selectedInterviewerId, setSelectedInterviewerId] = useState<number | null>(null);
  const [useCustomTime, setUseCustomTime] = useState<boolean>(false);
  const [customStartTime, setCustomStartTime] = useState<string>('09:00');
  const [customEndTime, setCustomEndTime] = useState<string>('10:00');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [successMsg, setSuccessMsg] = useState<string>('');

  const toLocalDateString = (d?: Date) => {
    const dateObj = d || new Date();
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, '0');
    const day = String(dateObj.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };

  const isWeekday = (dateStr?: string) => {
    if (!dateStr) return false;
    const parts = dateStr.split('-');
    if (parts.length !== 3) return false;
    const d = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
    const day = d.getDay();
    return day !== 0 && day !== 6;
  };

  const [formData, setFormData] = useState<FormDataState>({
    date: '',
    title: 'Initial Interview',
    description: '',
    selectedSlot: null
  });
  const [interviewStage, setInterviewStage] = useState<'initial' | 'final'>('initial');

  const location = venue.interviewType === 'Onsite' ? venue.location : '';
  const meetingLink = venue.interviewType === 'Online' ? venue.meetingLink : '';
  const [selectedCombinedIds, setSelectedCombinedIds] = useState<number[]>([]);
  const { data: combinedShortlisted } = useGetCandidateShortlistedForCombinedQuery(
    candidate?.id ?? 0,
    { skip: !isOpen || !candidate?.id }
  );

  useEffect(() => {
    if (combinedShortlisted?.shortlisted_applications?.length > 1) {
      setSelectedCombinedIds(
        combinedShortlisted.shortlisted_applications.map((a: any) => Number(a.application_id))
      );
    } else if (candidate?.id) {
      setSelectedCombinedIds([Number(candidate.id)]);
    }
  }, [combinedShortlisted, candidate?.id]);
  const [customMsg, setCustomMsg] = useState<CustomMessageValues>({
    customEmailSubject: '',
    customEmailMessage: '',
    customSmsMessage: '',
    isCustomized: false,
  });
  const [availableSlots, setAvailableSlots] = useState<any[]>([]);
  const [hasAttemptedFetch, setHasAttemptedFetch] = useState<boolean>(false);

  const handleCustomMsgChange = React.useCallback((vals: CustomMessageValues) => {
    setCustomMsg(vals);
  }, []);

  // Set default interviewer strictly from Google-registered HR accounts
  useEffect(() => {
    if (!isOpen) return;
    if (googleInterviewers.length === 0) {
      setSelectedInterviewerId(null);
      return;
    }
    const rawUserId = localStorage.getItem('user_id');
    const loggedInId = rawUserId ? parseInt(rawUserId, 10) : null;
    const match = googleInterviewers.find((i: any) => i.id === loggedInId);
    setSelectedInterviewerId(match ? match.id : googleInterviewers[0].id);
  }, [isOpen, googleInterviewers]);

  useEffect(() => {
    if (isOpen) {
      setErrorMsg('');
      setSuccessMsg('');
      setUseCustomTime(false);
      const now = new Date();
      const baseDate = now.getHours() >= 16
        ? new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
        : now;
      let defaultDate = toLocalDateString(baseDate);
      if (!isWeekday(defaultDate)) {
        const parts = defaultDate.split('-');
        const d = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
        while (d.getDay() === 0 || d.getDay() === 6) {
          d.setDate(d.getDate() + 1);
        }
        defaultDate = toLocalDateString(d);
      }
      setVenue({ ...emptyInterviewVenue });
      setFormData({
        date: defaultDate,
        title: candidate ? `Initial Interview — ${candidate.name || candidate.candidate_name}` : 'Initial Interview',
        description: '',
        selectedSlot: null
      });
      setCustomMsg({
        customEmailSubject: '',
        customEmailMessage: '',
        customSmsMessage: '',
        isCustomized: false,
      });
    }
  }, [isOpen, candidate]);

  const weekendWarning = Boolean(formData.date && !isWeekday(formData.date));
  const todayISO = toLocalDateString(new Date());

  useEffect(() => {
    if (!isOpen) return;
    if (!formData.date || !isWeekday(formData.date)) {
      return;
    }

    const timer = setTimeout(async () => {
      setHasAttemptedFetch(true);
      try {
        const dateStr = formData.date;
        const res = await getSlots({
          start_date: `${dateStr}T09:00:00`,
          end_date:   `${dateStr}T17:00:00`,
          hr_id: selectedInterviewerId || undefined
        }).unwrap();

        const rawSlots = Array.isArray(res) ? (res || []) : (res?.slots || []);
        setAvailableSlots(filterFutureInterviewSlots(rawSlots));
      } catch (error) {
        setAvailableSlots([]);
      }
    }, 400);

    return () => clearTimeout(timer);
  }, [isOpen, formData.date, selectedInterviewerId, getSlots]);

  if (!shouldRender || !candidate) return null;

  const candidateEmail = (candidate?.candidate_email || candidate?.email || '').toLowerCase().trim();
  const candidateAppId = candidate?.id || candidate?.job_application_id || candidate?.application_id;
  const activeInterview = allInterviews.find((iv: any) => {
    if (isInactiveInterviewStatus(iv.status)) return false;
    if (!isUpcomingInterview(iv)) return false;
    const ivAppId = iv.job_application_id || iv.job_application?.id;
    if (candidateAppId && ivAppId && Number(ivAppId) === Number(candidateAppId)) return true;
    const uid = candidate?.user_id || candidate?.applicant_id;
    const otherUid = iv.candidate_user_id || iv.job_application?.user_id;
    if (uid && otherUid && String(uid) === String(otherUid)) return true;
    const ivEmail = (iv.candidate_email || iv.job_application?.candidate_email || '').toLowerCase().trim();
    if (!uid && candidateEmail && ivEmail && candidateEmail === ivEmail) return true;
    return false;
  });

  const activeStart = activeInterview?.start_time || activeInterview?.start || activeInterview?.start_datetime;
  const activeFormattedDate = activeStart ? new Date(activeStart).toLocaleString('en-US', {
    weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true
  }) : 'a scheduled time';
  const activeInterviewerName = activeInterview?.interviewer_name || activeInterview?.interviewer?.fullname || 'another HR';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validInterviewVenue(venue)) {
      setErrorMsg(getInterviewVenueError(venue) || 'Choose an interview type and complete the required location or meeting link.');
      return;
    }

    setErrorMsg('');

    if (isWithdrawnStatus(candidate?.status)) {
      setErrorMsg('This application has been withdrawn and cannot be scheduled for an interview.');
      return;
    }

    if (isResolvedStatus(candidate?.status)) {
      setErrorMsg('This application is already resolved and cannot be scheduled for a new interview.');
      return;
    }

    if (activeInterview) {
      setErrorMsg(`This candidate already has an active interview scheduled with ${activeInterviewerName} on ${activeFormattedDate}. Only one active interview is permitted.`);
      return;
    }

    if (!selectedInterviewerId) {
      setErrorMsg('Please select a Google-connected HR interviewer.');
      return;
    }

    if (!candidateAppId) {
      setErrorMsg('Invalid candidate application ID.');
      return;
    }

    if (formData.date < todayISO) {
      setErrorMsg('This date is unavailable because it is in the past. Please select today or a future date.');
      return;
    }

    let finalStart = '';
    let finalEnd = '';

    if (useCustomTime) {
      if (!customStartTime || !customEndTime) {
        setErrorMsg('Please select start and end time.');
        return;
      }
      const [sH, sM] = customStartTime.split(':').map(Number);
      const [eH, eM] = customEndTime.split(':').map(Number);

      if (sH < 9 || eH > 17 || (eH === 17 && (eM || 0) > 0)) {
        setErrorMsg('Interviews must fall within working hours (9:00 AM – 5:00 PM).');
        return;
      }

      const startMinutes = sH * 60 + (sM || 0);
      const endMinutes = eH * 60 + (eM || 0);
      // Lunch break: 12:00 PM (720 min) to 1:00 PM (780 min)
      if (startMinutes < 780 && endMinutes > 720) {
        setErrorMsg('Interviews cannot be scheduled during lunch break (12:00 PM – 1:00 PM).');
        return;
      }

      finalStart = `${formData.date}T${customStartTime}:00`;
      finalEnd = `${formData.date}T${customEndTime}:00`;
      if (new Date(finalStart) >= new Date(finalEnd)) {
        setErrorMsg('End time must be after start time.');
        return;
      }
    } else {
      if (!formData.selectedSlot) {
        setErrorMsg('Please select a time slot or use custom hours.');
        return;
      }
      finalStart = formData.selectedSlot.start_time;
      finalEnd = formData.selectedSlot.end_time;
    }

    if (isPastInterviewSlot(finalStart)) {
      setErrorMsg('This time slot has already passed. Please select a future time.');
      return;
    }

    try {
      await scheduleInterview({
        job_application_id: Number(candidateAppId),
        interviewer_id: selectedInterviewerId || undefined,
        title: formData.title,
        description: formData.description,
        start_time: finalStart,
        end_time: finalEnd,
        interview_stage: interviewStage,
        ...venuePayload(venue),
        ...(selectedCombinedIds.length > 1 ? { combined_application_ids: selectedCombinedIds } : {}),
        ...(customMsg.isCustomized
          ? {
              custom_email_subject: customMsg.customEmailSubject || undefined,
              custom_email_message: customMsg.customEmailMessage || undefined,
              custom_sms_message: customMsg.customSmsMessage || undefined,
            }
          : {}),
      }).unwrap();
    } catch (error: any) {
      setErrorMsg(error?.data?.detail || 'Failed to schedule interview. Please check slot availability.');
      return;
    }

    setSuccessMsg(`Interview scheduled successfully! Check the interview notification logs for SMS status.`);
    try {
      if (candidate && !Object.isFrozen(candidate)) {
        candidate.status = 'Interview Scheduled';
      }
    } catch {
      // Ignore read-only property assignment on RTK Query frozen state objects
    }
    if (onScheduled) {
      onScheduled(candidate ? { ...candidate, status: 'Interview Scheduled' } : candidate);
    }
    setTimeout(() => {
      onClose();
    }, 1200);
  };

  const formatTime = (isoString: string) => {
    return new Date(isoString).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };

  const drawerMarkup = (
    <div
      className={`fixed inset-0 z-[60] flex justify-end overflow-hidden overscroll-none ${
        isVisible ? 'pointer-events-auto' : 'pointer-events-none'
      }`}
    >
      <div
        ref={backdropRef}
        aria-hidden="true"
        onClick={onClose}
        className={`fixed inset-0 bg-slate-950/35 backdrop-blur-[2px] transition-opacity duration-300 ease-out touch-none overscroll-none ${
          isVisible ? 'opacity-100' : 'opacity-0'
        }`}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Schedule interview for ${candidate?.name || 'candidate'}`}
        className={`relative z-10 w-full max-w-[960px] h-full bg-white shadow-[-16px_0_48px_rgba(15,23,42,0.16)] border-l border-slate-200/90 flex flex-col overflow-hidden overscroll-contain transform transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform ${
          isVisible ? 'translate-x-0' : 'translate-x-full'
        }`}
      >
        <header className="px-5 sm:px-6 py-4 border-b border-slate-200/80 flex justify-between items-start gap-4 bg-white shrink-0">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold text-slate-950 tracking-tight leading-snug">
              Schedule Interview
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Select a conflict-free time slot and send calendar &amp; notification details to {candidate.name || 'the candidate'}.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close schedule interview drawer"
            title="Close (Esc)"
            className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
          >
            <X size={18} />
          </button>
        </header>

        <form onSubmit={handleSubmit} className="flex flex-1 overflow-y-auto md:overflow-hidden flex-col md:flex-row min-h-0 overscroll-contain">
          {/* Sidebar */}
          <div className="w-full md:w-72 bg-slate-50/60 border-b md:border-b-0 md:border-r border-slate-200/80 p-5 sm:p-6 md:overflow-y-auto overscroll-contain shrink-0 flex flex-col">
            <div className="text-center mb-5 sm:mb-8">
              <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-xl overflow-hidden border-4 border-white shadow-sm mx-auto mb-3 sm:mb-4 bg-rose-50 flex items-center justify-center">
                {candidate.profileImage ? (
                  <img src={getAssetUrl(candidate.profileImage)} alt={candidate.name} className="w-full h-full object-cover" />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-[#D10043] text-3xl font-semibold bg-rose-100">
                    {(candidate.name || 'C').charAt(0)}
                  </div>
                )}
              </div>
              <h2 className="text-xl font-semibold text-slate-900">{candidate.name}</h2>
              <p className="text-sm text-slate-500 font-medium">{candidate.preferredJob}</p>
            </div>

            <div className="space-y-4 mb-8">
              <div className="p-4 rounded-xl bg-white border border-slate-100 shadow-sm">
                <p className="text-xs font-semibold text-slate-400 uppercase mb-1">Match Rating</p>
                <p className="text-2xl font-semibold text-emerald-500">
                  {Math.round(Number(candidate.matchScore ?? candidate.match_score ?? 0))}% Match
                </p>
              </div>

              <div className={`p-4 rounded-xl border transition-all ${isFetchingSlots ? 'bg-white border-slate-100' : (hasAttemptedFetch ? (availableSlots.length > 0 ? 'bg-white border-green-500/10' : 'bg-white border-red-500/10') : 'bg-white border-slate-100')}`}>
                {isFetchingSlots ? (
                  <div className="flex items-center gap-3">
                    <div className="w-4 h-4 border-2 border-[#D10043] border-t-transparent rounded-full animate-spin" />
                    <span className="text-xs font-semibold uppercase text-slate-400 tracking-wider">Syncing Calendars...</span>
                  </div>
                ) : (
                  <div className="flex items-start gap-3">
                    <div className={`p-2 rounded-xl ${hasAttemptedFetch ? (availableSlots.length > 0 ? 'bg-green-500/10 text-green-600' : 'bg-red-500/10 text-red-600') : 'bg-slate-100 text-slate-400'}`}>
                      {hasAttemptedFetch ? (availableSlots.length > 0 ? <ShieldCheck size={18} /> : <AlertCircle size={18} />) : <Calendar size={18} />}
                    </div>
                    <div>
                      <p className={`text-xs font-semibold uppercase tracking-wider ${hasAttemptedFetch ? (availableSlots.length > 0 ? 'text-green-600' : 'text-red-600') : 'text-slate-500'}`}>
                        {hasAttemptedFetch ? (availableSlots.length > 0 ? 'Conflict-Free Slots Found' : 'No Slots Available') : 'Select Date'}
                      </p>
                      <p className="text-xs text-slate-400 font-medium leading-relaxed mt-0.5">
                        {hasAttemptedFetch ? (availableSlots.length > 0 ? 'HR schedule verified.' : 'No availability found.') : 'Awaiting input to check availability.'}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="mt-auto">
                <div className="text-xs font-semibold text-slate-400 uppercase tracking-widest pt-4 border-t border-slate-100/50 flex items-center gap-2">
                    <Mail size={14} className="text-[#D10043]" />
                    Email Notification Enabled
                </div>
            </div>
          </div>

          {/* Main content area */}
          <div className="flex-grow p-5 sm:p-6 md:overflow-y-auto overscroll-contain bg-white flex flex-col">
            <div className="space-y-6 sm:space-y-8 flex-1">

              {errorMsg && (
                <div className="bg-rose-50 border border-rose-200 text-rose-700 px-4 py-3 rounded-xl flex items-center gap-3 text-xs font-semibold">
                  <AlertCircle size={18} className="shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {activeInterview && (
                <div className="bg-amber-50 border border-amber-200 text-amber-900 px-4 py-3.5 rounded-xl flex items-start gap-3 text-xs font-semibold shadow-sm">
                  <Lock size={18} className="shrink-0 text-amber-600 mt-0.5" />
                  <div>
                    <p className="font-semibold text-amber-900">Duplicate Scheduling Blocked</p>
                    <p className="mt-0.5 text-amber-800 leading-relaxed">
                      This candidate already has an active interview scheduled with <span className="font-semibold text-amber-950">{activeInterviewerName}</span> on <span className="font-semibold text-amber-950">{activeFormattedDate}</span>. Only one active interview is permitted.
                    </p>
                  </div>
                </div>
              )}

              {successMsg && (
                <div className="bg-emerald-50 border border-emerald-200 text-emerald-700 px-4 py-3 rounded-xl flex items-center gap-3 text-xs font-semibold">
                  <Check size={18} className="shrink-0" />
                  <span>{successMsg}</span>
                </div>
              )}

              {/* HR Interviewer / Panelist (Google-Registered Only) */}
              <div>
                <h3 className="text-sm font-semibold text-slate-900 uppercase tracking-tight mb-3 flex items-center gap-2">
                  <Users size={16} className="text-[#D10043]" /> Assigned HR Interviewer (Google-Registered)
                </h3>
                {googleInterviewers.length === 0 ? (
                  <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl text-xs font-medium text-amber-900">
                    No Google-connected HR accounts found. Connect an HR Google Calendar account first.
                  </div>
                ) : (
                  <select
                    value={selectedInterviewerId || ''}
                    onChange={(e) => setSelectedInterviewerId(e.target.value ? parseInt(e.target.value, 10) : null)}
                    className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#D10043]/20 focus:border-[#D10043] transition-all"
                  >
                    {googleInterviewers.map((hr: any) => (
                      <option key={hr.id} value={hr.id}>
                        {hr.fullname} ({hr.position || 'HR Specialist'}) • {hr.email}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {/* Event Details */}
              <div>
                <h3 className="text-sm font-semibold text-slate-900 uppercase tracking-tight mb-4 flex items-center gap-2">
                  <FileText size={16} className="text-[#D10043]" /> Interview Details
                </h3>
                <div className="grid grid-cols-1 gap-4">
                  <div className="space-y-2">
                    <label className="text-xs font-semibold text-slate-400 normal-case tracking-normal">Interview Stage</label>
                    <div className="grid grid-cols-2 gap-2">
                      {(
                        [
                          ['initial', 'Initial Interview'],
                          ['final', 'Final Interview'],
                        ] as const
                      ).map(([stageKey, stageLabel]) => (
                        <button
                          key={stageKey}
                          type="button"
                          onClick={() => {
                            setInterviewStage(stageKey);
                            setFormData((prev) => ({
                              ...prev,
                              title:
                                prev.title === 'Initial Interview' || prev.title === 'Final Interview'
                                  ? stageLabel
                                  : prev.title,
                            }));
                          }}
                          className={`py-2.5 px-3 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                            interviewStage === stageKey
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          {stageLabel}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="space-y-2">
                    <label className="text-xs font-semibold text-slate-400 normal-case tracking-normal">Event Title</label>
                    <input
                      required
                      type="text"
                      value={formData.title}
                      className="w-full px-4 py-3 bg-slate-50 border border-slate-100 rounded-xl text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#D10043]/20 focus:border-[#D10043] transition-all"
                      onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-xs font-semibold text-slate-400 normal-case tracking-normal">Description / Notes</label>
                    <textarea
                      className="w-full px-4 py-3 bg-slate-50 border border-slate-100 rounded-xl text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#D10043]/20 focus:border-[#D10043] transition-all resize-none min-h-[80px]"
                      placeholder="Interview agenda, technical questions to ask..."
                      value={formData.description}
                      onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                    />
                  </div>
                  <InterviewVenueFields value={venue} onChange={setVenue} companyAddress={interviewDefaults?.company_address} />
                  {combinedShortlisted?.can_combine && (
                    <div className="p-4 rounded-xl bg-indigo-50/70 border border-indigo-200 space-y-2.5">
                      <div>
                        <p className="text-xs font-semibold text-indigo-900">
                          Combined Interview Available ({combinedShortlisted.shortlisted_applications.length} Shortlisted Positions)
                        </p>
                        <p className="text-xs text-indigo-700 mt-0.5">
                          Send one combined invite, calendar event, email, and SMS covering the checked positions. Each position keeps its own pass/fail result.
                        </p>
                      </div>
                      <div className="space-y-1.5">
                        {combinedShortlisted.shortlisted_applications.map((item: any) => {
                          const appIdNum = Number(item.application_id);
                          const isPrimary = Boolean(item.is_primary);
                          const checked = selectedCombinedIds.includes(appIdNum);
                          return (
                            <label
                              key={appIdNum}
                              className="flex items-center gap-2.5 p-2 rounded-xl bg-white border border-indigo-100 text-xs font-semibold text-slate-800 cursor-pointer"
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={isPrimary}
                                onChange={(e) => {
                                  if (isPrimary) return;
                                  setSelectedCombinedIds((prev) =>
                                    e.target.checked
                                      ? Array.from(new Set([...prev, appIdNum]))
                                      : prev.filter((id) => id !== appIdNum)
                                  );
                                }}
                                className="rounded border-indigo-300 text-indigo-600 focus:ring-indigo-500"
                              />
                              <span className="flex-1">{item.job_title}</span>
                              {isPrimary && (
                                <span className="text-xs px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-700 font-semibold">
                                  Primary
                                </span>
                              )}
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Date & Time Availability */}
              <div>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 mb-4">
                  <h3 className="text-sm font-semibold text-slate-900 uppercase tracking-tight flex items-center gap-2">
                    <Clock size={16} className="text-[#D10043]" /> Schedule Date & Time
                  </h3>

                  <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-xl text-xs font-semibold self-start sm:self-auto">
                    <button
                      type="button"
                      onClick={() => setUseCustomTime(false)}
                      className={`px-2.5 py-1 rounded-lg transition-all ${
                        !useCustomTime
                          ? 'bg-white text-[#D10043] shadow-sm font-semibold'
                          : 'text-slate-500 hover:text-slate-900'
                      }`}
                    >
                      Slots ({availableSlots.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setUseCustomTime(true);
                        setFormData({ ...formData, selectedSlot: null });
                      }}
                      className={`px-2.5 py-1 rounded-lg transition-all ${
                        useCustomTime
                          ? 'bg-white text-[#D10043] shadow-sm font-semibold'
                          : 'text-slate-500 hover:text-slate-900'
                      }`}
                    >
                      Custom Hours
                    </button>
                  </div>
                </div>

                <div className="space-y-4">
                  <div className="space-y-2 w-full sm:max-w-[250px]">
                    <label className="text-xs font-semibold text-slate-400 normal-case tracking-normal">Interview Date</label>
                    <input
                      required
                      type="date"
                      min={todayISO}
                      className="w-full px-4 py-3 bg-slate-50 border border-slate-100 rounded-xl text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#D10043]/20 focus:border-[#D10043] transition-all"
                      value={formData.date}
                      onChange={(e) => {
                        setFormData({ ...formData, date: e.target.value, selectedSlot: null });
                        setAvailableSlots([]);
                        setHasAttemptedFetch(false);
                      }}
                    />
                    {formData.date && formData.date < todayISO && (
                      <p className="text-xs text-rose-600 font-semibold mt-1 flex items-center gap-1">
                        <AlertCircle size={12} /> This date is unavailable because it is in the past.
                      </p>
                    )}
                    <p className="text-xs text-slate-400 font-medium flex items-center gap-1 mt-1">
                      <Clock size={10} /> Mon – Fri only &nbsp;•&nbsp; 9:00 AM – 5:00 PM
                    </p>
                  </div>

                  {/* Weekend warning */}
                  {weekendWarning && (
                    <div className="py-3 px-4 bg-amber-50 border border-amber-200 rounded-xl flex items-start gap-2">
                      <AlertCircle size={16} className="text-amber-500 mt-0.5 flex-shrink-0" />
                      <div>
                        <p className="text-xs font-semibold text-amber-700">Weekends Not Available</p>
                        <p className="text-xs text-amber-600 mt-0.5">Interviews can only be scheduled Monday through Friday. Please select a weekday.</p>
                      </div>
                    </div>
                  )}

                  {formData.date && !weekendWarning && (
                    !useCustomTime ? (
                      <div className="pt-2">
                          <label className="text-xs font-semibold text-slate-400 normal-case tracking-normal block mb-2">Available Slots (9:00 AM – 5:00 PM)</label>
                          {isFetchingSlots ? (
                              <div className="py-4 text-sm text-slate-500 animate-pulse">Checking mutual availability with Google Calendar...</div>
                          ) : availableSlots.length > 0 ? (
                              <div className="grid grid-cols-2 sm:grid-cols-3 md:flex md:flex-wrap gap-2.5">
                                  {availableSlots.map((slot, idx) => {
                                      const slotIsPast = isPastInterviewSlot(slot.start_time);
                                      const isSelected = !slotIsPast && formData.selectedSlot === slot;
                                      return (
                                      <button
                                          key={idx}
                                          type="button"
                                          disabled={slotIsPast}
                                          onClick={() => {
                                              if (!slotIsPast) setFormData({ ...formData, selectedSlot: slot });
                                          }}
                                          className={`flex flex-col items-center justify-center py-2 px-4 rounded-xl border transition-all ${
                                              slotIsPast
                                                  ? 'bg-slate-100 text-slate-400 border-slate-200 opacity-60 cursor-not-allowed line-through'
                                                  : isSelected
                                                  ? 'bg-[#D10043] text-white border-[#D10043] shadow-sm shadow-rose-100'
                                                  : 'bg-white text-slate-600 border-slate-200 hover:border-[#D10043]/50 hover:bg-rose-50/30'
                                          }`}
                                      >
                                          <span className="text-sm font-semibold">{formatTime(slot.start_time)}</span>
                                          <span className="text-xs opacity-80">{slotIsPast ? 'Past' : `to ${formatTime(slot.end_time)}`}</span>
                                      </button>
                                      );
                                  })}
                              </div>
                          ) : (
                              <div className="py-4 px-5 bg-red-50 border border-red-100 rounded-xl space-y-2">
                                  <p className="text-xs font-semibold text-red-600">No standard 1-hour slots found for this date.</p>
                                  <button
                                    type="button"
                                    onClick={() => setUseCustomTime(true)}
                                    className="text-xs text-[#D10043] font-semibold underline"
                                  >
                                    Switch to Custom Hours
                                  </button>
                              </div>
                          )}
                      </div>
                    ) : (
                      <div className="pt-2 space-y-3">
                        <label className="text-xs font-semibold text-slate-400 normal-case tracking-normal block">Custom Interview Hours (9:00 AM – 5:00 PM)</label>
                        <div className="grid grid-cols-2 gap-3 max-w-sm">
                          <div>
                            <label className="text-xs text-slate-500 font-semibold block mb-1">Start Time</label>
                            <input
                              type="time"
                              min="09:00"
                              max="16:30"
                              value={customStartTime}
                              onChange={(e) => setCustomStartTime(e.target.value)}
                              className="w-full px-3 py-2 bg-slate-50 border border-slate-100 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#D10043]/20"
                            />
                          </div>
                          <div>
                            <label className="text-xs text-slate-500 font-semibold block mb-1">End Time</label>
                            <input
                              type="time"
                              min="09:30"
                              max="17:00"
                              value={customEndTime}
                              onChange={(e) => setCustomEndTime(e.target.value)}
                              className="w-full px-3 py-2 bg-slate-50 border border-slate-100 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#D10043]/20"
                            />
                          </div>
                        </div>
                      </div>
                    )
                  )}
                </div>
              </div>

            </div>

            <div className="mt-6">
              {(() => {
                const selectedHr = googleInterviewers.find((i: any) => i.id === selectedInterviewerId);
                const previewStart = useCustomTime
                  ? (formData.date && customStartTime ? `${formData.date}T${customStartTime}:00` : undefined)
                  : formData.selectedSlot?.start_time;
                const previewEnd = useCustomTime
                  ? (formData.date && customEndTime ? `${formData.date}T${customEndTime}:00` : undefined)
                  : formData.selectedSlot?.end_time;
                return (
                  <CustomMessagePreviewSection
                    templateKey="interview_scheduled"
                    candidateName={candidate?.name || candidate?.candidate_name}
                    candidateEmail={candidate?.candidate_email || candidate?.email}
                    jobTitle={candidate?.preferredJob || candidate?.job_title}
                    interviewTitle={formData.title}
                    startTime={previewStart}
                    endTime={previewEnd}
                    interviewerName={selectedHr?.fullname}
                    interviewerEmail={selectedHr?.email}
                    location={location}
                    meetingLink={meetingLink}
                    notes={formData.description}
                    onChange={handleCustomMsgChange}
                  />
                );
              })()}
            </div>

            {/* Form Footer */}
            <div className="flex flex-wrap sm:flex-nowrap justify-end gap-2.5 mt-6 pt-4 border-t border-slate-200/80 bg-white shrink-0">
              <button
                type="button"
                onClick={onClose}
                className="w-full sm:w-auto h-9 px-4 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 rounded-xl text-xs font-semibold transition-colors text-center cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!validInterviewVenue(venue) || isScheduling || !selectedInterviewerId || Boolean(activeInterview) || (!useCustomTime && !formData.selectedSlot) || (useCustomTime && (!customStartTime || !customEndTime))}
                className="w-full sm:w-auto h-9 px-5 bg-[#D10043] hover:bg-[#b5003a] text-white rounded-xl text-xs font-semibold shadow-sm shadow-[#D10043]/20 transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 text-center cursor-pointer"
              >
                {isScheduling ? 'Scheduling...' : 'Confirm & Schedule'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );

  if (typeof document !== 'undefined') {
    return createPortal(drawerMarkup, document.body);
  }
  return drawerMarkup;
};

export default ScheduleInterviewModal;
