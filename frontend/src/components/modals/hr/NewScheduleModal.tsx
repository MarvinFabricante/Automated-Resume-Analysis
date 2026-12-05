import InterviewVenueFields, { emptyInterviewVenue, getInterviewVenueError, validInterviewVenue, venuePayload } from './InterviewVenueFields';
import { useGetInterviewDefaultsQuery } from '../../../redux/api/apiSlice';
import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useDrawerScrollLock, useDrawerTransition } from '../../../hooks/useDrawerScrollLock';
import {
  X,
  Search,
  Clock,
  AlertCircle,
  Check,
  RefreshCw,
  Sparkles,
  Lock
} from 'lucide-react';
import {
  useGetApplicationsQuery,
  useGetAllInterviewsQuery,
  useGetAvailableSlotsMutation,
  useGetHRInterviewersQuery,
  useScheduleInterviewMutation
} from '../../../redux/api/apiSlice';
import { getAssetUrl } from '../../../services/api';
import { isInactiveInterviewStatus, isUpcomingInterview, isPastInterviewSlot, filterFutureInterviewSlots } from '../../../utils/interviewUtils';
import { isWithdrawnStatus, isResolvedStatus } from '../../../utils/applicationTracker';
import CustomMessagePreviewSection, { CustomMessageValues } from '../../notifications/CustomMessagePreviewSection';

interface NewScheduleModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialCandidate?: any;
  initialDate?: string;
  initialTime?: string;
  initialInterviewerId?: string | number;
  onScheduled?: (data: { candidateId?: string | number; candidateName: string; title: string; date: string; startTime: string }) => void;
}

const NewScheduleModal: React.FC<NewScheduleModalProps> = ({
  isOpen,
  onClose,
  initialCandidate,
  initialDate,
  initialTime,
  initialInterviewerId,
  onScheduled
}) => {
  const { data: candidates = [], isLoading: isCandidatesLoading } = useGetApplicationsQuery();
  const { data: allInterviews = [] } = useGetAllInterviewsQuery();
  const { data: interviewers = [] } = useGetHRInterviewersQuery();
  const { data: interviewDefaults } = useGetInterviewDefaultsQuery();
  const [venue, setVenue] = useState({ ...emptyInterviewVenue });
  const [getSlots, { isLoading: isFetchingSlots }] = useGetAvailableSlotsMutation();
  const [scheduleInterview, { isLoading: isScheduling }] = useScheduleInterviewMutation();

  const [selectedCandidate, setSelectedCandidate] = useState<any>(null);
  const [selectedInterviewerId, setSelectedInterviewerId] = useState<number | null>(null);
  const [searchCandidate, setSearchCandidate] = useState<string>('');
  const [date, setDate] = useState<string>('');
  const [interviewStage, setInterviewStage] = useState<'initial' | 'final'>('initial');
  const [title, setTitle] = useState<string>('Initial Interview');
  const [description, setDescription] = useState<string>('');
  const [selectedSlot, setSelectedSlot] = useState<any>(null);
  const [availableSlots, setAvailableSlots] = useState<any[]>([]);
  const [alternativeMessage, setAlternativeMessage] = useState<string>('');
  const [alternativeDates, setAlternativeDates] = useState<string[]>([]);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [useCustomTime, setUseCustomTime] = useState<boolean>(false);
  const [callLanguage, setCallLanguage] = useState<string>('fil');
  const [customStartTime, setCustomStartTime] = useState<string>('09:00');
  const [customEndTime, setCustomEndTime] = useState<string>('10:00');
  const location = venue.interviewType === 'Onsite' ? venue.location : '';
  const meetingLink = venue.interviewType === 'Online' ? venue.meetingLink : '';
  const [customMsg, setCustomMsg] = useState<CustomMessageValues>({
    customEmailSubject: '',
    customEmailMessage: '',
    customSmsMessage: '',
    isCustomized: false,
  });

  const backdropRef = useRef<HTMLDivElement>(null);
  const { shouldRender, isVisible } = useDrawerTransition(isOpen, 300);

  useDrawerScrollLock({
    isOpen,
    isRendered: shouldRender,
    backdropRef,
    onEscape: onClose,
  });

  const handleCustomMsgChange = React.useCallback((vals: CustomMessageValues) => {
    setCustomMsg(vals);
  }, []);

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

  // Set default interviewer to passed initialInterviewerId, currently logged-in HR, or first HR
  useEffect(() => {
    if (isOpen && interviewers.length > 0) {
      if (initialInterviewerId && interviewers.some((i: any) => i.id === Number(initialInterviewerId))) {
        setSelectedInterviewerId(Number(initialInterviewerId));
      } else {
        const rawUserId = localStorage.getItem('user_id');
        const loggedInId = rawUserId ? parseInt(rawUserId, 10) : null;
        const match = interviewers.find((i: any) => i.id === loggedInId);
        setSelectedInterviewerId(match ? match.id : interviewers[0].id);
      }
    }
  }, [isOpen, interviewers, initialInterviewerId]);

  useEffect(() => {
    if (isOpen) {
      setErrorMsg('');
      setSelectedSlot(null);
      setAvailableSlots([]);

      if (initialCandidate) {
        setSelectedCandidate(initialCandidate);
        setTitle(`Interview with ${initialCandidate.candidate_name || initialCandidate.name || 'Candidate'}`);
      } else {
        setSelectedCandidate(null);
        setTitle('Technical Interview');
      }
      setVenue({ ...emptyInterviewVenue });
      setCustomMsg({
        customEmailSubject: '',
        customEmailMessage: '',
        customSmsMessage: '',
        isCustomized: false,
      });

      if (initialTime) {
        setUseCustomTime(true);
        setCustomStartTime(initialTime);
        const [h, m] = initialTime.split(':').map(Number);
        const endH = Math.min((h || 9) + 1, 17);
        const endM = m !== undefined ? m : 0;
        setCustomEndTime(`${String(endH).padStart(2, '0')}:${String(endM).padStart(2, '0')}`);
      } else {
        setUseCustomTime(false);
      }

      const todayStr = toLocalDateString(new Date());
      let defaultDate = initialDate || todayStr;
      if (defaultDate < todayStr) {
        defaultDate = todayStr;
      }
      // Advance to next Monday if today or initialDate falls on weekend
      if (!isWeekday(defaultDate)) {
        const parts = defaultDate.split('-');
        const d = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
        while (d.getDay() === 0 || d.getDay() === 6) {
          d.setDate(d.getDate() + 1);
        }
        defaultDate = toLocalDateString(d);
      }
      setDate(defaultDate);
    }
  }, [isOpen, initialCandidate, initialDate, initialTime]);

  useEffect(() => {
    if (selectedCandidate) {
      setTitle(`Interview with ${selectedCandidate.candidate_name || selectedCandidate.name}`);
    }
  }, [selectedCandidate]);

  // Fetch available slots for the selected date AND selected HR interviewer
  useEffect(() => {
    if (!isOpen) return;
    const todayStr = toLocalDateString(new Date());
    if (!date || !isWeekday(date) || date < todayStr) {
      setAvailableSlots([]);
      setAlternativeMessage('');
      setAlternativeDates([]);
      return;
    }

    const timer = setTimeout(async () => {
      try {
        const res = await getSlots({
          start_date: `${date}T09:00:00`,
          end_date: `${date}T17:00:00`,
          hr_id: selectedInterviewerId || undefined
        }).unwrap();
        if (Array.isArray(res)) {
          setAvailableSlots(filterFutureInterviewSlots(res || []));
          setAlternativeMessage('');
          setAlternativeDates([]);
        } else {
          setAvailableSlots(filterFutureInterviewSlots(res?.slots || []));
          setAlternativeMessage(res?.message || '');
          setAlternativeDates(res?.alternative_dates || []);
        }
      } catch {
        setAvailableSlots([]);
        setAlternativeMessage('');
        setAlternativeDates([]);
      }
    }, 350);

    return () => clearTimeout(timer);
  }, [isOpen, date, selectedInterviewerId, getSlots]);

  if (!shouldRender) return null;

  const selectedInterviewer = interviewers.find((i: any) => i.id === selectedInterviewerId);

  const getCandidateActiveInterview = (c: any) => {
    if (!allInterviews || allInterviews.length === 0 || !c) return null;
    const cEmail = (c.candidate_email || c.email || '').toLowerCase().trim();
    const candidateAppId = c.id || c.job_application_id || c.application_id;
    return allInterviews.find((iv: any) => {
      if (isInactiveInterviewStatus(iv.status)) return false;
      if (!isUpcomingInterview(iv)) return false;
      const ivAppId = iv.job_application_id || iv.job_application?.id;
      if (candidateAppId && ivAppId && Number(ivAppId) === Number(candidateAppId)) return true;
    const uid = c?.user_id || c?.applicant_id;
    const otherUid = iv.candidate_user_id || iv.job_application?.user_id;
    if (uid && otherUid && String(uid) === String(otherUid)) return true;
      return false;
    });
  };

  const filteredCandidates = candidates.filter((c: any) => {
    if (isWithdrawnStatus(c.status) || isResolvedStatus(c.status)) return false;
    const name = c.candidate_name || c.name || '';
    const job = c.job_title || c.preferredJob || '';
    const email = c.candidate_email || c.email || '';
    const query = searchCandidate.toLowerCase();
    return name.toLowerCase().includes(query) || job.toLowerCase().includes(query) || email.toLowerCase().includes(query);
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validInterviewVenue(venue)) {
      setErrorMsg(getInterviewVenueError(venue) || 'Choose an interview type and complete the required location or meeting link.');
      return;
    }

    setErrorMsg('');

    if (!selectedCandidate) {
      setErrorMsg('Please select a candidate application.');
      return;
    }

    if (isWithdrawnStatus(selectedCandidate.status)) {
      setErrorMsg('This application has been withdrawn and cannot be scheduled for an interview.');
      return;
    }

    if (isResolvedStatus(selectedCandidate.status)) {
      setErrorMsg('This application is already resolved and cannot be scheduled for a new interview.');
      return;
    }

    const existingActive = getCandidateActiveInterview(selectedCandidate);
    if (existingActive) {
      const interviewerName = existingActive.interviewer_name || existingActive.interviewer?.fullname || 'another HR';
      setErrorMsg(`Candidate '${selectedCandidate.candidate_name || selectedCandidate.name}' is already scheduled for an interview with ${interviewerName}. Another HR cannot schedule an interview for this candidate.`);
      return;
    }

    const todayStr = toLocalDateString(new Date());
    if (date < todayStr) {
      setErrorMsg('This date is unavailable because it is in the past. Please select today or a future date.');
      return;
    }

    let finalStart = '';
    let finalEnd = '';

    if (useCustomTime) {
      if (!customStartTime || !customEndTime) {
        setErrorMsg('Please enter both start time and end time.');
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

      finalStart = `${date}T${customStartTime}:00`;
      finalEnd = `${date}T${customEndTime}:00`;
      if (new Date(finalStart) >= new Date(finalEnd)) {
        setErrorMsg('End time must be after start time.');
        return;
      }
    } else {
      if (!selectedSlot) {
        setErrorMsg('Please select an available time slot or switch to Custom Hours.');
        return;
      }
      finalStart = selectedSlot.start_time;
      finalEnd = selectedSlot.end_time;
    }

    if (isPastInterviewSlot(finalStart)) {
      setErrorMsg('This time slot has already passed. Please select a future time.');
      return;
    }

    const candidateAppId = selectedCandidate.id || selectedCandidate.job_application_id || selectedCandidate.application_id;
    if (!candidateAppId) {
      setErrorMsg('Invalid candidate application ID.');
      return;
    }

    try {
      await scheduleInterview({
        job_application_id: Number(candidateAppId),
        interviewer_id: selectedInterviewerId || undefined,
        title: title.trim() || (interviewStage === 'final' ? 'Final Interview' : 'Initial Interview'),
        description: description.trim() || undefined,
        start_time: finalStart,
        end_time: finalEnd,
        interview_stage: interviewStage,
        call_language: callLanguage,
        ...venuePayload(venue),
        ...(customMsg.isCustomized
          ? {
              custom_email_subject: customMsg.customEmailSubject || undefined,
              custom_email_message: customMsg.customEmailMessage || undefined,
              custom_sms_message: customMsg.customSmsMessage || undefined,
            }
          : {}),
      }).unwrap();
    } catch (err: any) {
      setErrorMsg(err?.data?.detail || 'Failed to schedule interview. Please check slot availability.');
      return;
    }

    try {
      if (selectedCandidate && !Object.isFrozen(selectedCandidate)) {
        selectedCandidate.status = 'Interview Scheduled';
      }
    } catch {
      // Ignore read-only property assignment on RTK Query frozen state objects
    }

    if (onScheduled) {
      onScheduled({
        candidateId: selectedCandidate.id,
        candidateName: selectedCandidate.candidate_name || selectedCandidate.name || 'Candidate',
        title: title.trim() || 'Technical Interview',
        date: date,
        startTime: finalStart
      });
    }
    onClose();
  };

  const formatTimeSlot = (isoString: string) => {
    return new Date(isoString).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true });
  };

  const drawerMarkup = (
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

      {/* Right-Side Schedule Interview Drawer */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Schedule Interview"
        className={`relative z-10 w-full max-w-[780px] h-full bg-white shadow-[-16px_0_48px_rgba(15,23,42,0.16)] border-l border-slate-200/90 flex flex-col overflow-hidden overscroll-contain transform transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform ${
          isVisible ? 'translate-x-0' : 'translate-x-full'
        }`}
      >
        {/* Executive Drawer Header */}
        <header className="px-5 sm:px-6 py-4 border-b border-slate-200/80 flex items-start justify-between gap-4 bg-white shrink-0">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold text-slate-950 tracking-tight leading-snug">
              Schedule Interview
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Assign an HR interviewer, choose a conflict-free time window, and notify the candidate automatically.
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

        {/* Scrollable Drawer Form */}
        <form
          id="new-schedule-drawer-form"
          onSubmit={handleSubmit}
          className="flex-1 overflow-y-auto overscroll-contain p-5 sm:p-6 space-y-6 bg-[#F8FAFC]/40"
        >
          {errorMsg && (
            <div className="bg-rose-50 border border-rose-200 text-rose-700 px-4 py-3 rounded-xl flex items-center gap-3 text-xs font-semibold">
              <AlertCircle size={18} className="shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Candidate Selection Section */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 normal-case tracking-normal mb-2">
              1. Select Candidate Application
            </label>

            {!selectedCandidate ? (
              <div className="border border-slate-200 rounded-xl p-4 bg-slate-50/50 space-y-3">
                <div className="relative">
                  <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    placeholder="Search candidate by name, job role, or email..."
                    value={searchCandidate}
                    onChange={(e) => setSearchCandidate(e.target.value)}
                    className="w-full pl-10 pr-4 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#D10043]/20 focus:border-[#D10043]"
                  />
                </div>

                <div className="max-h-48 overflow-y-auto space-y-2 pr-1">
                  {isCandidatesLoading ? (
                    <p className="text-xs text-slate-400 p-2 text-center">Loading candidate applications...</p>
                  ) : filteredCandidates.length === 0 ? (
                    <p className="text-xs text-slate-400 p-4 text-center">No matching candidates found.</p>
                  ) : (
                    filteredCandidates.map((c: any) => {
                      const activeIv = getCandidateActiveInterview(c);
                      const isScheduled = Boolean(activeIv);
                      const interviewerName = activeIv?.interviewer_name || activeIv?.interviewer?.fullname || 'HR Panelist';

                      if (isScheduled) {
                        return (
                          <div
                            key={c.id}
                            title={`Candidate already has an active interview scheduled with ${interviewerName}. Duplicate scheduling is locked.`}
                            className="p-3 bg-slate-50/80 border border-slate-200/90 rounded-xl cursor-not-allowed transition-all flex items-center justify-between shadow-sm opacity-80"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="w-9 h-9 rounded-lg bg-slate-100 text-slate-400 flex items-center justify-center font-semibold text-sm shrink-0">
                                {(c.candidate_name || c.name || 'C').charAt(0)}
                              </div>
                              <div className="truncate">
                                <div className="flex items-center gap-2">
                                  <h5 className="text-xs font-semibold text-slate-600 truncate">
                                    {c.candidate_name || c.name}
                                  </h5>
                                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-md shrink-0">
                                    <Lock size={10} /> Scheduled with {interviewerName}
                                  </span>
                                </div>
                                <p className="text-xs text-slate-400 font-medium truncate mt-0.5">
                                  {c.job_title || c.preferredJob || 'Applicant'} • {c.candidate_email || c.email}
                                </p>
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <span className="text-xs text-slate-400 font-semibold px-2 py-0.5 bg-slate-100 rounded-md">Locked</span>
                            </div>
                          </div>
                        );
                      }

                      return (
                        <div
                          key={c.id}
                          onClick={() => setSelectedCandidate(c)}
                          className="p-3 bg-white hover:bg-rose-50/60 border border-slate-200/80 hover:border-[#D10043]/40 rounded-xl cursor-pointer transition-all flex items-center justify-between group shadow-sm"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="w-9 h-9 rounded-lg bg-rose-100 text-[#D10043] flex items-center justify-center font-semibold text-sm shrink-0">
                              {(c.candidate_name || c.name || 'C').charAt(0)}
                            </div>
                            <div className="truncate">
                              <h5 className="text-xs font-semibold text-slate-900 group-hover:text-[#D10043] transition-colors truncate">
                                {c.candidate_name || c.name}
                              </h5>
                              <p className="text-xs text-slate-500 font-medium truncate">
                                {c.job_title || c.preferredJob || 'Applicant'} • {c.candidate_email || c.email}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            {c.match_score && (
                              <span className="text-xs font-semibold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-md">
                                {Math.round(c.match_score)}% Match
                              </span>
                            )}
                            <span className="text-xs text-[#D10043] font-semibold group-hover:underline">Select</span>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            ) : (
              <div className="p-4 bg-rose-50/50 border border-rose-200 rounded-xl flex items-center justify-between shadow-sm">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-xl bg-rose-100 text-[#D10043] border border-rose-200/80 flex items-center justify-center font-semibold text-lg shadow-sm overflow-hidden shrink-0">
                    {(selectedCandidate.profileImage || selectedCandidate.profile_image_url) ? (
                      <img
                        src={getAssetUrl(selectedCandidate.profileImage || selectedCandidate.profile_image_url)}
                        alt={selectedCandidate.candidate_name || selectedCandidate.name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      (selectedCandidate.candidate_name || selectedCandidate.name || 'C').charAt(0)
                    )}
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h4 className="text-sm font-semibold text-slate-900">
                        {selectedCandidate.candidate_name || selectedCandidate.name}
                      </h4>
                      <span className="text-xs font-semibold text-[#D10043] bg-white border border-rose-200 px-2 py-0.5 rounded-full uppercase">
                        Selected
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 font-medium mt-0.5">
                      {selectedCandidate.job_title || selectedCandidate.preferredJob} • {selectedCandidate.candidate_email || selectedCandidate.email}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setSelectedCandidate(null)}
                  className="text-xs font-semibold text-slate-500 hover:text-rose-600 px-3 py-1.5 bg-white hover:bg-rose-50 border border-slate-200 rounded-xl transition-colors"
                >
                  Change
                </button>
              </div>
            )}
          </div>

          {/* HR Interviewer / Panelist Selection */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 normal-case tracking-normal mb-2 flex items-center justify-between">
              <span>2. Select HR Interviewer / Panelist</span>
              <span className="text-xs text-slate-500 font-medium normal-case">
                Syncs with selected HR's Google Calendar
              </span>
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {interviewers.map((hr: any) => {
                const isSelected = selectedInterviewerId === hr.id;
                return (
                  <button
                    key={hr.id}
                    type="button"
                    onClick={() => setSelectedInterviewerId(hr.id)}
                    className={`p-3 rounded-xl border text-left transition-all flex items-start gap-3 relative ${
                      isSelected
                        ? 'bg-rose-50/70 border-[#D10043] ring-1 ring-[#D10043] shadow-sm'
                        : 'bg-slate-50/50 hover:bg-white border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className="relative shrink-0">
                      {hr.profile_image_url ? (
                        <img
                          src={hr.profile_image_url}
                          alt={hr.fullname}
                          className="w-10 h-10 rounded-xl object-cover border border-slate-200 shadow-sm"
                        />
                      ) : (
                        <div
                          className={`w-10 h-10 rounded-xl flex items-center justify-center font-semibold text-sm shadow-sm ${
                            isSelected
                              ? 'bg-[#D10043] text-white'
                              : 'bg-white text-slate-700 border border-slate-200'
                          }`}
                        >
                          {(hr.fullname || hr.email || 'H').charAt(0).toUpperCase()}
                        </div>
                      )}
                      {hr.has_google_calendar && (
                        <span
                          title="Google Calendar Synced"
                          className="absolute -bottom-1 -right-1 w-3.5 h-3.5 bg-emerald-500 border-2 border-white rounded-full flex items-center justify-center"
                        >
                          <Check size={8} className="text-white" strokeWidth={3} />
                        </span>
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <p className={`text-xs font-semibold truncate ${isSelected ? 'text-[#D10043]' : 'text-slate-900'}`}>
                          {hr.fullname}
                        </p>
                      </div>
                      <p className="text-xs text-slate-500 font-medium truncate">
                        {hr.position || 'HR Specialist'}
                      </p>
                      <div className="flex items-center gap-1.5 mt-1">
                        <span
                          className={`inline-flex items-center px-1.5 py-0.5 rounded text-xs font-semibold ${
                            hr.has_google_calendar
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {hr.has_google_calendar ? 'G-Calendar Linked' : 'System Calendar'}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Date & Title */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 normal-case tracking-normal mb-2">
                3. Interview Date (Mon – Fri)
              </label>
              <input
                type="date"
                min={toLocalDateString(new Date())}
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#D10043]/20 focus:border-[#D10043]"
                required
              />
              {date && date < toLocalDateString(new Date()) && (
                <p className="text-xs text-rose-600 font-semibold mt-1 flex items-center gap-1">
                  <AlertCircle size={12} /> This date is unavailable because it is in the past.
                </p>
              )}
              {date && date >= toLocalDateString(new Date()) && !isWeekday(date) && (
                <p className="text-xs text-amber-600 font-medium mt-1">
                  Selected date falls on a weekend. Please choose a weekday.
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 normal-case tracking-normal mb-2">
                Session Title
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Initial Screening Interview"
                className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#D10043]/20 focus:border-[#D10043]"
                required
              />
            </div>
          </div>

          {/* Available Slots & Time Picker */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="block text-xs font-semibold text-slate-700 normal-case tracking-normal">
                4. Select Interview Time Window (9:00 AM – 5:00 PM)
              </label>

              <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-xl text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => setUseCustomTime(false)}
                  className={`px-2.5 py-1 rounded-lg transition-all ${
                    !useCustomTime
                      ? 'bg-white text-[#D10043] shadow-sm font-semibold'
                      : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  Recommended ({availableSlots.length})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setUseCustomTime(true);
                    setSelectedSlot(null);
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

            {!useCustomTime ? (
              <div className="p-4 bg-slate-50/60 border border-slate-200 rounded-xl min-h-[100px] flex items-center">
                {isFetchingSlots ? (
                  <div className="w-full text-center py-4">
                    <div className="w-6 h-6 border-2 border-[#D10043] border-t-transparent rounded-full animate-spin mx-auto mb-2" />
                    <p className="text-xs text-slate-500 font-semibold">Scanning conflict-free hours for {selectedInterviewer?.fullname || 'HR'}...</p>
                  </div>
                ) : availableSlots.length === 0 ? (
                  <div className="w-full text-center py-3 text-slate-400 space-y-2">
                    <Clock size={24} className="mx-auto text-slate-300" />
                    <p className="text-xs font-semibold">
                      {date && isWeekday(date)
                        ? 'No 1-hour standard slots free on this date.'
                        : 'Select a valid weekday to view available slots.'}
                    </p>

                    {alternativeMessage && (
                      <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-amber-900 text-xs text-left space-y-2 max-w-lg mx-auto">
                        <div className="flex items-center gap-1.5 font-semibold text-amber-800">
                          <AlertCircle size={14} className="text-amber-600 shrink-0" />
                          <span>Fully Booked Schedule</span>
                        </div>
                        <p className="text-xs leading-relaxed text-amber-700">{alternativeMessage}</p>
                        {alternativeDates.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5 pt-1">
                            <span className="text-xs font-semibold uppercase tracking-wider text-amber-800 mr-1">
                              Switch Date:
                            </span>
                            {alternativeDates.map((altD) => (
                              <button
                                key={altD}
                                type="button"
                                onClick={() => setDate(altD)}
                                className="px-2.5 py-1 bg-white hover:bg-amber-100 text-amber-900 font-semibold border border-amber-300 rounded-lg text-xs transition-colors shadow-sm"
                              >
                                {new Date(altD + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    <div>
                      <button
                        type="button"
                        onClick={() => setUseCustomTime(true)}
                        className="text-xs text-[#D10043] font-semibold underline hover:text-rose-700"
                      >
                        Set custom start & end hours
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 w-full">
                    {availableSlots.map((slot, idx) => {
                      const slotIsPast = isPastInterviewSlot(slot.start_time);
                      const isSelected = !slotIsPast && selectedSlot && selectedSlot.start_time === slot.start_time;
                      return (
                        <button
                          type="button"
                          key={idx}
                          disabled={slotIsPast}
                          onClick={() => {
                            if (slotIsPast) return;
                            setErrorMsg('');
                            setSelectedSlot(slot);
                            setCustomStartTime(new Date(slot.start_time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }));
                            setCustomEndTime(new Date(slot.end_time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }));
                          }}
                          className={`p-3 rounded-xl border text-xs font-semibold transition-all text-center flex flex-col items-center justify-center gap-1 ${
                            slotIsPast
                              ? 'bg-slate-100 text-slate-400 border-slate-200 opacity-60 cursor-not-allowed line-through'
                              : isSelected
                              ? 'bg-[#D10043] text-white border-[#D10043] shadow-sm shadow-[#D10043]/20 scale-102'
                              : 'bg-white hover:bg-rose-50/60 border-slate-200 text-slate-800 hover:border-[#D10043]/50'
                          }`}
                        >
                          <Clock size={14} className={slotIsPast ? 'text-slate-400' : isSelected ? 'text-white' : 'text-[#D10043]'} />
                          <span>{formatTimeSlot(slot.start_time)}</span>
                          <span className={`text-xs ${slotIsPast ? 'text-slate-400' : isSelected ? 'text-rose-100' : 'text-slate-400'}`}>{slotIsPast ? 'Past' : '1 Hour'}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : (
              <div className="p-4 bg-white border border-slate-200 rounded-xl space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Start Time (From 9:00 AM)</label>
                    <input
                      type="time"
                      min="09:00"
                      max="16:30"
                      value={customStartTime}
                      onChange={(e) => setCustomStartTime(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#D10043]/20 focus:border-[#D10043]"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">End Time (Until 5:00 PM)</label>
                    <input
                      type="time"
                      min="09:30"
                      max="17:00"
                      value={customEndTime}
                      onChange={(e) => setCustomEndTime(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#D10043]/20 focus:border-[#D10043]"
                      required
                    />
                  </div>
                </div>

                {/* Quick Presets */}
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <span className="text-xs text-slate-400 font-semibold uppercase mr-1">Presets:</span>
                  {[
                    ['09:00', '10:00'],
                    ['10:00', '11:00'],
                    ['11:00', '12:00'],
                    ['13:00', '14:00'],
                    ['14:00', '15:00'],
                    ['15:00', '16:00'],
                    ['16:00', '17:00'],
                  ].map(([st, et]) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => {
                        setCustomStartTime(st);
                        setCustomEndTime(et);
                      }}
                      className={`px-2 py-1 rounded-lg border text-xs font-semibold transition-colors ${
                        customStartTime === st && customEndTime === et
                          ? 'bg-[#D10043] text-white border-[#D10043]'
                          : 'bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-700'
                      }`}
                    >
                      {st} - {et}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Interview Stage Selector + Agenda & Notes */}
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 normal-case tracking-normal mb-2">
                Interview Stage
              </label>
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
                      setTitle(stageLabel);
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
            <div>
              <label className="block text-xs font-semibold text-slate-700 normal-case tracking-normal mb-2">
                Agenda & Notes (Optional)
              </label>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Add key evaluation criteria or panel discussion topics..."
                className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#D10043]/20 focus:border-[#D10043] resize-none"
              />
            </div>
          </div>

          <InterviewVenueFields value={venue} onChange={setVenue} companyAddress={interviewDefaults?.company_address} />

          {/* Editable Email & SMS Message Preview */}
          {(() => {
            const previewStart = useCustomTime
              ? (date && customStartTime ? `${date}T${customStartTime}:00` : undefined)
              : selectedSlot?.start_time;
            const previewEnd = useCustomTime
              ? (date && customEndTime ? `${date}T${customEndTime}:00` : undefined)
              : selectedSlot?.end_time;
            return (
              <CustomMessagePreviewSection
                templateKey="interview_scheduled"
                candidateName={selectedCandidate?.candidate_name || selectedCandidate?.name}
                candidateEmail={selectedCandidate?.candidate_email || selectedCandidate?.email}
                jobTitle={selectedCandidate?.job_title || selectedCandidate?.preferredJob}
                interviewTitle={title}
                startTime={previewStart}
                endTime={previewEnd}
                interviewerName={selectedInterviewer?.fullname}
                interviewerEmail={selectedInterviewer?.email}
                location={location}
                meetingLink={meetingLink}
                notes={description}
                onChange={handleCustomMsgChange}
              />
            );
          })()}

          {/* Auto Sync Banner */}
          <div className="p-4 bg-gradient-to-r from-rose-50/70 to-red-50/70 border border-rose-200 rounded-xl flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white border border-rose-200 text-[#D10043] flex items-center justify-center shrink-0 shadow-sm">
              <Sparkles size={18} />
            </div>
            <div className="text-xs text-slate-700">
              <p className="font-semibold text-slate-900">Seamless Automatic Synchronization</p>
              <p className="text-xs text-slate-500 font-medium mt-0.5">
                Creating this schedule records the interview in the recruitment system, adds the event to your Google Calendar, and sends an email notice to the candidate's Gmail account.
              </p>
            </div>
          </div>

        </form>

        {/* Sticky Drawer Footer */}
        <footer className="px-5 sm:px-6 py-3.5 border-t border-slate-200/85 bg-white flex items-center justify-end gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-4 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="new-schedule-drawer-form"
            disabled={!validInterviewVenue(venue) || isScheduling || !selectedCandidate || (!useCustomTime && !selectedSlot) || (useCustomTime && (!customStartTime || !customEndTime))}
            className="h-9 px-5 bg-[#D10043] hover:bg-[#b5003a] text-white rounded-xl text-xs font-semibold transition-colors shadow-sm shadow-[#D10043]/20 disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center gap-2 cursor-pointer"
          >
            {isScheduling ? (
              <>
                <RefreshCw size={14} className="animate-spin" />
                <span>Scheduling &amp; Syncing...</span>
              </>
            ) : (
              <span>Confirm &amp; Schedule Interview</span>
            )}
          </button>
        </footer>
      </div>
    </div>
  );

  if (typeof document !== 'undefined') {
    return createPortal(drawerMarkup, document.body);
  }
  return drawerMarkup;
};

export default NewScheduleModal;
