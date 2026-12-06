import React, { useEffect, useState } from 'react';
import {
  Calendar,
  Clock,
  Mail,
  MapPin,
  User,
  Video,
  CheckCircle2,
  Copy,
  Check,
  ExternalLink,
  AlertCircle,
  RotateCcw
} from 'lucide-react';
import { useSelector } from 'react-redux';
import {
  useGetCandidateApplicationsQuery,
  useGetCandidateInterviewsQuery,
} from '../../../redux/api/apiSlice';
import { RootState } from '../../../redux/store';
import CandidateRescheduleModal, { isInterviewMissed } from '../../modals/candidate/CandidateRescheduleModal';
import { isWithdrawnStatus } from '../../../utils/applicationTracker';
import { subscribeRealtimeUpdates } from '../../../utils/realtimeSync';
import { resolveMeetingPlatform } from '../../../utils/meetingPlatform';

const UpcomingInterviews: React.FC = () => {
  const { user: email, userId } = useSelector((state: RootState) => state.auth);
  const candidateIdentifier = userId ? String(userId) : (typeof email === 'string' ? email : (email as any)?.email || '');
  const [copiedId, setCopiedId] = useState<string | number | null>(null);
  const [rescheduleTarget, setRescheduleTarget] = useState<any | null>(null);

  const { data: applications = [], refetch: refetchApps } = useGetCandidateApplicationsQuery(candidateIdentifier, {
    skip: !candidateIdentifier,
    pollingInterval: 5000,
    refetchOnFocus: true,
    refetchOnReconnect: true,
    refetchOnMountOrArgChange: true,
  });

  const { data: interviews = [], isLoading, refetch } = useGetCandidateInterviewsQuery(candidateIdentifier, {
    skip: !candidateIdentifier,
    pollingInterval: 5000,
    refetchOnFocus: true,
    refetchOnReconnect: true,
    refetchOnMountOrArgChange: true,
  });

  useEffect(() => {
    if (!candidateIdentifier) return;
    return subscribeRealtimeUpdates(() => {
      refetch();
      refetchApps();
    });
  }, [candidateIdentifier, refetch, refetchApps]);

  const withdrawnAppIds = new Set(
    (applications || [])
      .filter((a: any) => isWithdrawnStatus(a.rawStatus || a.status))
      .map((a: any) => String(a.id))
  );

  const activeInterviews = (interviews || [])
    .filter((i: any) => {
      const st = String(i.status || '').toUpperCase();
      if (st === 'CANCELED' || st === 'CANCELLED' || st === 'COMPLETED' || st === 'NO_SHOW' || st === 'REJECTED') {
        return false;
      }
      if (i.job_application_id && withdrawnAppIds.has(String(i.job_application_id))) {
        return false;
      }
      return true;
    })
    .sort((a: any, b: any) => new Date(a.start_time).getTime() - new Date(b.start_time).getTime());

  const upcomingCount = activeInterviews.filter((i: any) => !isInterviewMissed(i)).length;
  const missedCount = activeInterviews.filter((i: any) => isInterviewMissed(i)).length;

  const handleCopyDetails = (iv: any) => {
    const isOnline = iv.interview_type === 'Online' || Boolean(iv.meeting_link);
    const venueLine = isOnline
      ? `Format: Online${iv.meeting_link ? ` (${iv.meeting_link})` : ''}`
      : iv.location
        ? `Location: Onsite — ${iv.location}`
        : 'Format: To be confirmed';
    const text = `Interview: ${iv.title}\nRole: ${iv.job_title || 'Mariwasa Position'}\nDate: ${new Date(iv.start_time).toLocaleString()}\nInterviewer: ${iv.interviewer_name || 'HR Panel'}\n${venueLine}`;
    navigator.clipboard.writeText(text);
    setCopiedId(iv.id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-5">
      
      {/* HEADER */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 pb-4 border-b border-slate-200">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 bg-purple-50 text-purple-700 rounded-lg flex items-center justify-center shrink-0 border border-purple-200">
            <Calendar size={17} />
          </div>
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Interview Schedule
            </h3>
            <p className="text-xs text-slate-500">Upcoming interview sessions</p>
          </div>
        </div>

        {activeInterviews.length > 0 && (
          <div className="flex items-center gap-1.5 flex-wrap">
            {upcomingCount > 0 && (
              <span className="text-xs font-medium text-purple-700 bg-purple-50 border border-purple-200 px-2 py-0.5 rounded-md">
                {upcomingCount} Scheduled
              </span>
            )}
            {missedCount > 0 && (
              <span className="text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-md">
                {missedCount} Missed
              </span>
            )}
          </div>
        )}
      </div>

      {/* SKELETON / EMPTY / SESSIONS */}
      {isLoading ? (
        <div className="bg-slate-50 rounded-xl p-5 border border-slate-200 text-center animate-pulse space-y-2">
          <div className="h-4 bg-slate-200 rounded w-1/3 mx-auto" />
          <div className="h-8 bg-slate-200/70 rounded w-1/2 mx-auto" />
        </div>
      ) : activeInterviews.length === 0 ? (
        <div className="bg-slate-50 rounded-xl p-5 border border-slate-200 text-center space-y-3">
          <div className="w-10 h-10 bg-white rounded-lg flex items-center justify-center mx-auto text-slate-400 border border-slate-200">
            <Calendar size={18} />
          </div>
          <div>
            <h4 className="text-sm font-semibold text-slate-800">No Pending Interviews</h4>
            <p className="text-xs text-slate-500 leading-relaxed max-w-xs mx-auto mt-0.5">
              When an interview is scheduled, the meeting details will appear here.
            </p>
          </div>

          {/* Quick Interview Readiness Checklist */}
          <div className="pt-2 border-t border-slate-200 text-left space-y-1.5 text-xs text-slate-600">
            <span className="font-semibold text-slate-700 block text-xs">
              Recruitment Quick Tips
            </span>
            <div className="flex items-center gap-1.5">
              <CheckCircle2 size={13} className="text-emerald-500 shrink-0" />
              <span>Keep your resume and contact info up to date</span>
            </div>
            <div className="flex items-center gap-1.5">
              <CheckCircle2 size={13} className="text-emerald-500 shrink-0" />
              <span>Check registered email for calendar invites</span>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-3.5">
          {activeInterviews.map((iv: any) => {
            const startDate = new Date(iv.start_time);
            const endDate = new Date(iv.end_time);
            const isCopied = copiedId === iv.id;
            const missed = isInterviewMissed(iv);

            return (
              <div
                key={iv.id}
                className={`rounded-xl p-4 border transition-colors space-y-3.5 group ${
                  missed
                    ? 'bg-amber-50/70 border-amber-200'
                    : 'bg-slate-50/60 hover:bg-white border-slate-200 hover:border-slate-300'
                }`}
              >
                {/* Status Badges */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {missed ? (
                    <span className="bg-amber-100 text-amber-800 text-xs font-medium px-2 py-0.5 rounded-md inline-flex items-center gap-1">
                      <AlertCircle size={11} /> Missed
                    </span>
                  ) : (
                    <span className="bg-purple-50 text-purple-800 border border-purple-200 text-xs font-medium px-2 py-0.5 rounded-md">
                      {iv.status || 'Scheduled'}
                    </span>
                  )}
                  <span className="bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-medium px-2 py-0.5 rounded-md flex items-center gap-1">
                    <Mail size={10} /> {missed ? 'Past Schedule' : 'Email Confirmed'}
                  </span>
                </div>

                {/* Title & Role */}
                <div>
                  <h4 className="font-semibold text-sm sm:text-base text-slate-900 leading-snug">
                    {iv.title}
                  </h4>
                  {iv.job_title && (
                    <p className="text-xs text-slate-500 mt-0.5">
                      Target Role: <strong className="text-slate-800 font-medium">{iv.job_title}</strong>
                    </p>
                  )}
                  {iv.interviewer_name && (
                    <p className="text-xs text-slate-600 flex items-center gap-1 mt-1">
                      <User size={12} className="text-purple-600" />
                      <span>Panelist: <strong className="text-slate-800 font-medium">{iv.interviewer_name}</strong></span>
                    </p>
                  )}
                </div>

                {/* Date & Time Pill */}
                <div className="bg-white p-3 rounded-lg border border-slate-200 flex items-center justify-between gap-2 text-xs font-medium text-slate-800">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Clock size={14} className="text-purple-600 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-semibold break-words">
                        {startDate.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}
                      </div>
                      <div className="text-xs text-slate-500 break-words">
                        {startDate.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true })} – {endDate.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true })}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleCopyDetails(iv)}
                    title="Copy interview schedule details"
                    className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors shrink-0 cursor-pointer"
                  >
                    {isCopied ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
                  </button>
                </div>

                {/* Coordinates Notice or Missed Reschedule Action */}
                {missed ? (
                  <button
                    type="button"
                    onClick={() => setRescheduleTarget(iv)}
                    className="w-full py-2 px-3 bg-[#D10043] hover:bg-[#b00038] text-white rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <RotateCcw size={13} />
                    <span>Reschedule with Availability</span>
                  </button>
                ) : (() => {
                  const isOnline = iv.interview_type === 'Online' || Boolean(iv.meeting_link);
                  const platformName = resolveMeetingPlatform(iv.meeting_link, iv.platform);
                  if (isOnline) {
                    return (
                      <div className="p-2.5 bg-purple-50 border border-purple-200 rounded-lg text-xs text-purple-900 space-y-1.5">
                        <div className="flex items-start gap-2">
                          <Video size={13} className="text-purple-600 shrink-0 mt-0.5" />
                          <span className="leading-snug break-words font-medium">
                            {platformName && platformName !== 'Other'
                              ? `Online via ${platformName}`
                              : 'Online Video Interview'}
                          </span>
                        </div>
                        {iv.meeting_link ? (
                          <a
                            href={iv.meeting_link}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[#D10043] hover:underline font-semibold break-all pl-5"
                          >
                            <span>Join meeting link</span>
                            <ExternalLink size={11} className="shrink-0" />
                          </a>
                        ) : (
                          <p className="text-purple-800/90 pl-5 leading-snug">
                            Meeting link sent to your registered email
                          </p>
                        )}
                      </div>
                    );
                  }
                  if (iv.location) {
                    return (
                      <div className="p-2.5 bg-slate-100/80 border border-slate-200 rounded-lg text-xs text-slate-800 flex items-start gap-2">
                        <MapPin size={13} className="text-[#D10043] shrink-0 mt-0.5" />
                        <div className="min-w-0 leading-snug break-words">
                          <span className="font-semibold text-slate-900">Onsite: </span>
                          <span>{iv.location}</span>
                        </div>
                      </div>
                    );
                  }
                  return (
                    <div className="p-2.5 bg-purple-50 border border-purple-200 rounded-lg text-xs text-purple-900 flex items-start gap-2">
                      <Mail size={13} className="text-purple-600 shrink-0 mt-0.5" />
                      <span className="leading-snug break-words">Interview details sent to your registered email</span>
                    </div>
                  );
                })()}

              </div>
            );
          })}
        </div>
      )}

      {/* Helpful Guidance Footer */}
      <div className="pt-2 border-t border-slate-200 text-xs text-slate-500">
        <span>HR will message you here if any schedule update is needed.</span>
      </div>

      <CandidateRescheduleModal
        isOpen={Boolean(rescheduleTarget)}
        onClose={() => setRescheduleTarget(null)}
        interview={rescheduleTarget}
        onSuccess={() => refetch()}
      />

    </div>
  );
};

export default UpcomingInterviews;
