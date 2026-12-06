import InterviewVenueFields, { emptyInterviewVenue, getInterviewVenueError, validInterviewVenue, venuePayload } from './InterviewVenueFields';
import { useGetInterviewDefaultsQuery } from '../../../redux/api/apiSlice';
import React, { useState, useEffect, useMemo, useRef } from 'react';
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
  Lock,
  Briefcase,
  Building2,
  Mail,
  Phone,
  Calendar,
  FolderArchive,
  Globe,
  ShieldCheck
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

  const googleInterviewers = useMemo(
    () => (interviewers || []).filter((hr: any) => Boolean(hr?.has_google_calendar)),
    [interviewers]
  );

  // Set default interviewer strictly from Google-registered HR accounts
  useEffect(() => {
    if (!isOpen) return;
    if (googleInterviewers.length === 0) {
      setSelectedInterviewerId(null);
      return;
    }
    if (initialInterviewerId && googleInterviewers.some((i: any) => i.id === Number(initialInterviewerId))) {
      setSelectedInterviewerId(Number(initialInterviewerId));
    } else {
      const rawUserId = localStorage.getItem('user_id');
      const loggedInId = rawUserId ? parseInt(rawUserId, 10) : null;
      const match = googleInterviewers.find((i: any) => i.id === loggedInId);
      setSelectedInterviewerId(match ? match.id : googleInterviewers[0].id);
    }
  }, [isOpen, googleInterviewers, initialInterviewerId]);

  useEffect(() => {
    if (isOpen) {
      setErrorMsg('');
      setSelectedSlot(null);
      setAvailableSlots([]);
      setInterviewStage('initial');
      setSearchCandidate('');

      if (initialCandidate) {
        setSelectedCandidate(initialCandidate);
        setTitle(`Initial Interview — ${initialCandidate.candidate_name || initialCandidate.name || 'Candidate'}`);
      } else {
        setSelectedCandidate(null);
        setTitle('Initial Interview');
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

      const now = new Date();
      const todayStr = toLocalDateString(now);
      let defaultDate = initialDate || todayStr;
      if (defaultDate < todayStr) {
        defaultDate = todayStr;
      }
      // If opening fresh past 4:00 PM locally and no explicit date/time was clicked, advance to next weekday
      if (!initialDate && !initialTime && defaultDate === todayStr && now.getHours() >= 16) {
        const nextDay = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
        defaultDate = toLocalDateString(nextDay);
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
      const stagePrefix = interviewStage === 'final' ? 'Final Interview' : 'Initial Interview';
      setTitle(`${stagePrefix} — ${selectedCandidate.candidate_name || selectedCandidate.name}`);
    }
  }, [selectedCandidate, interviewStage]);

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

  const selectedInterviewer = googleInterviewers.find((i: any) => i.id === selectedInterviewerId);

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
      const ivEmail = (iv.candidate_email || iv.job_application?.candidate_email || '').toLowerCase().trim();
      if (!uid && cEmail && ivEmail && cEmail === ivEmail) return true;
      return false;
    });
  };

  const eligibleCandidates = candidates.filter((c: any) => !isWithdrawnStatus(c.status) && !isResolvedStatus(c.status));

  const filteredCandidates = eligibleCandidates.filter((c: any) => {
    const query = searchCandidate.trim().toLowerCase();
    if (!query) return true;
    const name = c.candidate_name || c.name || '';
    const job = c.job_title || c.preferredJob || '';
    const dept = c.jobDepartment || c.job?.department || '';
    const email = c.candidate_email || c.email || '';
    const phone = c.phone || '';
    return (
      name.toLowerCase().includes(query) ||
      job.toLowerCase().includes(query) ||
      dept.toLowerCase().includes(query) ||
      email.toLowerCase().includes(query) ||
      phone.toLowerCase().includes(query)
    );
  });

  const getCandidateStatusBadge = (status?: string) => {
    const norm = String(status || 'Submitted').trim().toLowerCase();
    if (norm.includes('shortlist')) {
      return { label: status || 'Shortlisted', className: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
    }
    if (norm.includes('interview')) {
      return { label: status || 'Interview', className: 'bg-violet-50 text-violet-700 border-violet-200' };
    }
    if (norm.includes('review') || norm.includes('screen')) {
      return { label: status || 'Under Review', className: 'bg-sky-50 text-sky-700 border-sky-200' };
    }
    return { label: status || 'Submitted', className: 'bg-slate-100 text-slate-700 border-slate-200' };
  };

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

    if (!selectedInterviewerId || !selectedInterviewer) {
      setErrorMsg('Please select a Google-connected HR Interviewer / Panelist.');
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
        className={`relative z-10 w-full max-w-[980px] h-full bg-white shadow-[-16px_0_48px_rgba(15,23,42,0.16)] border-l border-slate-200/90 flex flex-col overflow-hidden overscroll-contain transform transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform ${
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

          {/* Candidate Selection Section — Spacious, Wide & Detailed (No Match Percentage) */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="block text-xs font-semibold text-slate-800 tracking-tight">
                1. Select Candidate Application
              </label>
              <span className="text-xs font-medium text-slate-500">
                Showing {filteredCandidates.length} of {eligibleCandidates.length} eligible applicant{eligibleCandidates.length === 1 ? '' : 's'}
              </span>
            </div>

            {!selectedCandidate ? (
              <div className="border border-slate-200/90 rounded-2xl p-4 sm:p-5 bg-white shadow-2xs space-y-3.5">
                <div className="relative">
                  <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                  <input
                    type="text"
                    placeholder="Search by candidate name, target job position, department, email, or phone..."
                    value={searchCandidate}
                    onChange={(e) => setSearchCandidate(e.target.value)}
                    className="w-full pl-10 pr-9 py-2.5 bg-slate-50/70 focus:bg-white border border-slate-200 rounded-xl text-[13px] font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#D10043]/20 focus:border-[#D10043] transition-colors"
                  />
                  {searchCandidate && (
                    <button
                      type="button"
                      onClick={() => setSearchCandidate('')}
                      aria-label="Clear candidate search"
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>

                <div className="max-h-[360px] overflow-y-auto space-y-2.5 pr-1">
                  {isCandidatesLoading ? (
                    <div className="py-8 text-center space-y-2">
                      <div className="w-6 h-6 border-2 border-[#D10043] border-t-transparent rounded-full animate-spin mx-auto" />
                      <p className="text-xs font-medium text-slate-500">Loading candidate applications...</p>
                    </div>
                  ) : filteredCandidates.length === 0 ? (
                    <div className="py-8 text-center space-y-1">
                      <p className="text-sm font-semibold text-slate-700">No matching candidates found</p>
                      <p className="text-xs text-slate-500">Try searching by full name, position title, or email address.</p>
                    </div>
                  ) : (
                    filteredCandidates.map((c: any) => {
                      const activeIv = getCandidateActiveInterview(c);
                      const isScheduled = Boolean(activeIv);
                      const interviewerName = activeIv?.interviewer_name || activeIv?.interviewer?.fullname || 'HR Panelist';
                      const fullName = c.candidate_name || c.name || 'Unnamed Applicant';
                      const jobTitle = c.job_title || c.preferredJob || 'Applicant';
                      const department = c.jobDepartment && c.jobDepartment !== 'N/A' ? c.jobDepartment : (c.job?.department || '');
                      const email = c.candidate_email || c.email || 'No email on file';
                      const phone = c.phone && c.phone !== 'N/A' ? c.phone : '';
                      const isImported = String(c.source || '').toLowerCase() === 'physical' || Boolean(c.import_origin);
                      const statusMeta = getCandidateStatusBadge(c.status);
                      const appliedDate = c.created_at || c.date;
                      const formattedAppliedDate = appliedDate
                        ? new Date(appliedDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
                        : '';
                      const avatarUrl = c.profileImage || c.profile_image_url;

                      if (isScheduled) {
                        return (
                          <div
                            key={c.id}
                            title={`Candidate already has an active interview scheduled with ${interviewerName}. Duplicate scheduling is locked.`}
                            className="p-4 bg-slate-50/90 border border-slate-200/90 rounded-xl cursor-not-allowed transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3 opacity-85"
                          >
                            <div className="flex items-start gap-3.5 min-w-0 flex-1">
                              <div className="w-11 h-11 rounded-xl bg-slate-200/80 text-slate-500 flex items-center justify-center font-semibold text-sm shrink-0 overflow-hidden">
                                {avatarUrl ? (
                                  <img src={getAssetUrl(avatarUrl)} alt={fullName} className="w-full h-full object-cover opacity-70" />
                                ) : (
                                  fullName.charAt(0).toUpperCase()
                                )}
                              </div>
                              <div className="min-w-0 flex-1 space-y-1.5">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <h5 className="text-sm font-semibold text-slate-600 break-words">
                                    {fullName}
                                  </h5>
                                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full">
                                    <Lock size={10} /> Scheduled with {interviewerName}
                                  </span>
                                </div>
                                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                                  <span className="inline-flex items-center gap-1.5 font-medium text-slate-600">
                                    <Briefcase size={12} className="text-slate-400 shrink-0" />
                                    <span>{jobTitle}</span>
                                  </span>
                                  {department && (
                                    <span className="inline-flex items-center gap-1 text-slate-500">
                                      <Building2 size={12} className="text-slate-400 shrink-0" />
                                      <span>{department}</span>
                                    </span>
                                  )}
                                </div>
                                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400">
                                  <span className="inline-flex items-center gap-1.5 break-all">
                                    <Mail size={12} className="shrink-0" />
                                    <span>{email}</span>
                                  </span>
                                  {phone && (
                                    <span className="inline-flex items-center gap-1.5">
                                      <Phone size={12} className="shrink-0" />
                                      <span>{phone}</span>
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center justify-end shrink-0">
                              <span className="inline-flex items-center gap-1 text-xs text-slate-500 font-semibold px-3 py-1.5 bg-slate-200/70 rounded-lg">
                                <Lock size={12} /> Locked
                              </span>
                            </div>
                          </div>
                        );
                      }

                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => setSelectedCandidate(c)}
                          className="w-full text-left p-4 bg-white hover:bg-rose-50/40 border border-slate-200/90 hover:border-[#D10043]/50 rounded-xl cursor-pointer transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 group shadow-2xs"
                        >
                          <div className="flex items-start gap-3.5 min-w-0 flex-1">
                            <div className="w-11 h-11 rounded-xl bg-rose-50 text-[#D10043] border border-rose-100 flex items-center justify-center font-semibold text-sm shrink-0 overflow-hidden">
                              {avatarUrl ? (
                                <img src={getAssetUrl(avatarUrl)} alt={fullName} className="w-full h-full object-cover" />
                              ) : (
                                fullName.charAt(0).toUpperCase()
                              )}
                            </div>

                            <div className="min-w-0 flex-1 space-y-1.5">
                              <div className="flex items-center gap-2 flex-wrap">
                                <h5 className="text-sm font-semibold text-slate-900 group-hover:text-[#D10043] transition-colors break-words">
                                  {fullName}
                                </h5>
                                <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${statusMeta.className}`}>
                                  {statusMeta.label}
                                </span>
                                <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border ${
                                  isImported
                                    ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                                    : 'bg-slate-50 text-slate-600 border-slate-200'
                                }`}>
                                  {isImported ? <FolderArchive size={10} /> : <Globe size={10} />}
                                  <span>{isImported ? 'Imported Resume' : 'Online Application'}</span>
                                </span>
                              </div>

                              <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-xs text-slate-600">
                                <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                                  <Briefcase size={12} className="text-[#D10043] shrink-0" />
                                  <span>{jobTitle}</span>
                                </span>
                                {department && (
                                  <span className="inline-flex items-center gap-1.5 text-slate-500">
                                    <Building2 size={12} className="text-slate-400 shrink-0" />
                                    <span>{department}</span>
                                  </span>
                                )}
                              </div>

                              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                                <span className="inline-flex items-center gap-1.5 break-all">
                                  <Mail size={12} className="text-slate-400 shrink-0" />
                                  <span>{email}</span>
                                </span>
                                {phone && (
                                  <span className="inline-flex items-center gap-1.5">
                                    <Phone size={12} className="text-slate-400 shrink-0" />
                                    <span>{phone}</span>
                                  </span>
                                )}
                                {formattedAppliedDate && (
                                  <span className="inline-flex items-center gap-1.5 text-slate-400">
                                    <Calendar size={12} className="shrink-0" />
                                    <span>Applied {formattedAppliedDate}</span>
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center justify-end shrink-0">
                            <span className="inline-flex items-center justify-center px-3.5 py-1.5 rounded-lg bg-rose-50 text-[#D10043] border border-rose-200/80 group-hover:bg-[#D10043] group-hover:text-white group-hover:border-[#D10043] text-xs font-semibold transition-colors">
                              Select Candidate
                            </span>
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            ) : (
              <div className="p-4 sm:p-5 bg-rose-50/40 border border-rose-200 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-2xs">
                <div className="flex items-start gap-3.5 min-w-0 flex-1">
                  <div className="w-12 h-12 rounded-xl bg-rose-100 text-[#D10043] border border-rose-200/80 flex items-center justify-center font-semibold text-lg shadow-2xs overflow-hidden shrink-0">
                    {(selectedCandidate.profileImage || selectedCandidate.profile_image_url) ? (
                      <img
                        src={getAssetUrl(selectedCandidate.profileImage || selectedCandidate.profile_image_url)}
                        alt={selectedCandidate.candidate_name || selectedCandidate.name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      (selectedCandidate.candidate_name || selectedCandidate.name || 'C').charAt(0).toUpperCase()
                    )}
                  </div>
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h4 className="text-[15px] font-semibold text-slate-950">
                        {selectedCandidate.candidate_name || selectedCandidate.name}
                      </h4>
                      <span className="text-[11px] font-semibold text-[#D10043] bg-white border border-rose-200 px-2.5 py-0.5 rounded-full">
                        Selected
                      </span>
                      {selectedCandidate.status && (
                        <span className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${getCandidateStatusBadge(selectedCandidate.status).className}`}>
                          {selectedCandidate.status}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-xs text-slate-700 font-medium">
                      <span className="inline-flex items-center gap-1.5">
                        <Briefcase size={12} className="text-[#D10043] shrink-0" />
                        <span>{selectedCandidate.job_title || selectedCandidate.preferredJob || 'Applicant'}</span>
                      </span>
                      {selectedCandidate.jobDepartment && selectedCandidate.jobDepartment !== 'N/A' && (
                        <span className="inline-flex items-center gap-1.5 text-slate-500">
                          <Building2 size={12} className="text-slate-400 shrink-0" />
                          <span>{selectedCandidate.jobDepartment}</span>
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                      <span className="inline-flex items-center gap-1.5 break-all">
                        <Mail size={12} className="text-slate-400 shrink-0" />
                        <span>{selectedCandidate.candidate_email || selectedCandidate.email || 'No email on file'}</span>
                      </span>
                      {selectedCandidate.phone && selectedCandidate.phone !== 'N/A' && (
                        <span className="inline-flex items-center gap-1.5">
                          <Phone size={12} className="text-slate-400 shrink-0" />
                          <span>{selectedCandidate.phone}</span>
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setSelectedCandidate(null)}
                  className="text-xs font-semibold text-slate-700 hover:text-[#D10043] px-3.5 py-2 bg-white hover:bg-rose-50 border border-slate-200 hover:border-rose-200 rounded-xl transition-colors cursor-pointer shrink-0 self-start sm:self-center"
                >
                  Change Candidate
                </button>
              </div>
            )}
          </div>

          {/* HR Interviewer / Panelist Selection — STRICTLY Google-Registered HR Accounts */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="block text-xs font-semibold text-slate-800 tracking-tight">
                2. Select HR Interviewer / Panelist
              </label>
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full">
                <ShieldCheck size={12} />
                <span>Google-Registered HR Accounts Only ({googleInterviewers.length})</span>
              </span>
            </div>

            {googleInterviewers.length === 0 ? (
              <div className="p-4 bg-amber-50 border border-amber-200 rounded-2xl flex items-start gap-3 text-xs text-amber-900">
                <AlertCircle size={16} className="text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">No Google-connected HR panelists available</p>
                  <p className="text-amber-800 mt-0.5 leading-relaxed">
                    Only HR accounts registered and connected with Google Calendar can be selected as interviewers. Please link an HR Google account first.
                  </p>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {googleInterviewers.map((hr: any) => {
                  const isSelected = selectedInterviewerId === hr.id;
                  return (
                    <button
                      key={hr.id}
                      type="button"
                      onClick={() => setSelectedInterviewerId(hr.id)}
                      className={`p-3.5 rounded-xl border text-left transition-all flex items-start gap-3 relative cursor-pointer ${
                        isSelected
                          ? 'bg-rose-50/70 border-[#D10043] ring-1 ring-[#D10043] shadow-2xs'
                          : 'bg-white hover:bg-slate-50/80 border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <div className="relative shrink-0">
                        {hr.profile_image_url ? (
                          <img
                            src={hr.profile_image_url}
                            alt={hr.fullname}
                            className="w-11 h-11 rounded-xl object-cover border border-slate-200 shadow-2xs"
                          />
                        ) : (
                          <div
                            className={`w-11 h-11 rounded-xl flex items-center justify-center font-semibold text-sm shadow-2xs ${
                              isSelected
                                ? 'bg-[#D10043] text-white'
                                : 'bg-slate-100 text-slate-700 border border-slate-200'
                            }`}
                          >
                            {(hr.fullname || hr.email || 'H').charAt(0).toUpperCase()}
                          </div>
                        )}
                        <span
                          title="Google Calendar Verified"
                          className="absolute -bottom-1 -right-1 w-4 h-4 bg-emerald-500 border-2 border-white rounded-full flex items-center justify-center"
                        >
                          <Check size={9} className="text-white" strokeWidth={3} />
                        </span>
                      </div>

                      <div className="min-w-0 flex-1 space-y-0.5">
                        <p className={`text-[13px] font-semibold truncate ${isSelected ? 'text-[#D10043]' : 'text-slate-900'}`}>
                          {hr.fullname}
                        </p>
                        <p className="text-xs text-slate-600 font-medium truncate">
                          {hr.position || 'HR Specialist'}
                        </p>
                        {hr.email && (
                          <p className="text-[11px] text-slate-500 truncate">
                            {hr.email}
                          </p>
                        )}
                        <div className="pt-1">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                            <Check size={10} /> Google Calendar Linked
                          </span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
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
                      const candidateDisplayName = selectedCandidate?.candidate_name || selectedCandidate?.name;
                      setTitle(candidateDisplayName ? `${stageLabel} — ${candidateDisplayName}` : stageLabel);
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
            disabled={!validInterviewVenue(venue) || isScheduling || !selectedCandidate || !selectedInterviewerId || (!useCustomTime && !selectedSlot) || (useCustomTime && (!customStartTime || !customEndTime))}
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
