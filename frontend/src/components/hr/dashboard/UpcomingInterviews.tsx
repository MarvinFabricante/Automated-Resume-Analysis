import React from 'react';
import { useNavigate } from '@/utils/navigation';
import {
  Calendar, Clock, Video, User, ChevronRight,
  Plus, ArrowUpRight
} from 'lucide-react';
import { useGetAllInterviewsQuery } from '../../../redux/api/apiSlice';
import { Interview } from '../../../types';
import {
  filterAndSortUpcomingInterviews,
} from '../../../utils/interviewUtils';
import { getJoinButtonLabel } from '../../../utils/meetingPlatform';

interface UpcomingInterviewsProps {
  onScheduleClick?: () => void;
}

const UpcomingInterviews: React.FC<UpcomingInterviewsProps> = ({ onScheduleClick }) => {
  const navigate = useNavigate();
  const { data: interviews = [], isLoading } = useGetAllInterviewsQuery(undefined, {
    pollingInterval: 5000,
    refetchOnFocus: true,
    refetchOnMountOrArgChange: true,
    refetchOnReconnect: true,
  });

  // Filter and sort for truly upcoming active interviews
  const upcomingInterviews = filterAndSortUpcomingInterviews(interviews as Interview[]).slice(0, 4);

  const formatInterviewTime = (startStr?: string) => {
    if (!startStr) return { dateStr: 'TBD', timeStr: 'TBD', isToday: false };
    const dateObj = new Date(startStr);
    const today = new Date();
    const isToday =
      dateObj.getDate() === today.getDate() &&
      dateObj.getMonth() === today.getMonth() &&
      dateObj.getFullYear() === today.getFullYear();

    const dateStr = isToday
      ? 'Today'
      : dateObj.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

    const timeStr = dateObj.toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true
    });

    return { dateStr, timeStr, isToday };
  };

  return (
    <div
      data-testid="upcoming-interviews-card"
      className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-5 xl:p-6 shadow-[0_1px_3px_rgba(15,23,42,0.04)] flex flex-col justify-between h-full min-w-0"
    >
      {/* Header */}
      <div>
        <div className="flex flex-wrap items-start justify-between pb-4 mb-4 border-b border-slate-100 gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-rose-50 text-[#D10043] border border-rose-100 flex items-center justify-center shrink-0">
              <Calendar size={17} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-base font-semibold text-slate-900 tracking-tight leading-snug">
                  Upcoming Interviews
                </h3>
                {upcomingInterviews.length > 0 && (
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-rose-50 text-[#D10043] border border-rose-100 tabular-nums shrink-0">
                    {upcomingInterviews.length}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-0.5 leading-snug">
                Scheduled panel sessions
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onScheduleClick ? onScheduleClick() : navigate('/hr/scheduling')}
            className="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-[#D10043] border border-rose-200/80 rounded-xl text-xs font-semibold transition-all flex items-center gap-1 shrink-0 active:scale-95 cursor-pointer"
          >
            <Plus size={14} />
            <span>Schedule</span>
          </button>
        </div>

        {/* Content */}
        {isLoading ? (
          <div className="grid grid-cols-1 gap-3 py-2 animate-pulse">
            {[1, 2, 3, 4].map(i => (
              <div key={i} className="h-20 bg-slate-50 rounded-xl"></div>
            ))}
          </div>
        ) : upcomingInterviews.length === 0 ? (
          <div className="py-9 px-4 text-center flex flex-col items-center justify-center bg-slate-50/60 rounded-xl border border-slate-100">
            <div className="w-11 h-11 rounded-xl bg-white border border-slate-200/80 flex items-center justify-center text-slate-400 mb-3">
              <Clock size={20} />
            </div>
            <h4 className="text-sm font-semibold text-slate-800">No upcoming interviews</h4>
            <p className="text-xs text-slate-500 mt-1 max-w-xs">
              Your interview queue is clear. Schedule a new session anytime.
            </p>
            <button
              type="button"
              onClick={() => onScheduleClick ? onScheduleClick() : navigate('/hr/scheduling')}
              className="mt-4 px-4 py-2 bg-slate-900 hover:bg-[#D10043] text-white text-xs font-semibold rounded-xl transition-all flex items-center gap-1.5 shadow-xs active:scale-95 cursor-pointer"
            >
              <Plus size={14} />
              <span>Schedule Session</span>
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3">
            {upcomingInterviews.map((item) => {
              const { dateStr, timeStr, isToday } = formatInterviewTime(item.start_time);
              return (
                <div
                  key={item.id}
                  data-testid="upcoming-interview-item"
                  onClick={() => navigate('/hr/scheduling')}
                  className="p-3 rounded-xl border border-slate-200/80 hover:border-slate-300 bg-white hover:shadow-[0_4px_12px_-4px_rgba(15,23,42,0.07)] transition-all duration-200 group flex flex-col min-[420px]:flex-row min-[420px]:items-center justify-between gap-2.5 sm:gap-3 cursor-pointer"
                >
                  <div className="flex items-start min-[420px]:items-center gap-3 min-w-0 flex-1">
                    {/* Time Badge */}
                    <div className={`w-14 shrink-0 text-center py-2 px-1.5 rounded-xl flex flex-col justify-center ${
                      isToday
                        ? 'bg-[#D10043] text-white shadow-xs'
                        : 'bg-slate-50 border border-slate-200/80 text-slate-700'
                    }`}>
                      <span className={`text-[10px] font-semibold uppercase tracking-wider ${isToday ? 'text-rose-100' : 'text-slate-500'}`}>
                        {dateStr}
                      </span>
                      <span className="text-xs sm:text-sm font-bold leading-tight mt-0.5 tabular-nums">
                        {timeStr.split(' ')[0]}
                      </span>
                      <span className={`text-[10px] font-semibold ${isToday ? 'text-rose-100' : 'text-slate-400'}`}>
                        {timeStr.split(' ')[1] || ''}
                      </span>
                    </div>

                    {/* Candidate & Role Info */}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <h4 className="text-sm font-semibold text-slate-900 group-hover:text-[#D10043] transition-colors leading-snug break-words">
                          {item.candidate_name || item.title || 'Applicant'}
                        </h4>
                        {isToday && (
                          <span className="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded-md bg-rose-50 text-[#D10043] border border-rose-200/80 shrink-0">
                            Today
                          </span>
                        )}
                      </div>
                      <p className="text-xs font-medium text-slate-600 leading-snug break-words mt-0.5">
                        {item.job_title || 'Position Interview'}
                      </p>
                      {item.interviewer_name && (
                        <p className="text-[11px] text-slate-500 flex items-start gap-1 mt-1 leading-snug">
                          <User size={11} className="text-slate-400 shrink-0 mt-0.5" />
                          <span className="break-words">Panel: {item.interviewer_name}</span>
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="flex items-center justify-end gap-2 shrink-0 pl-[68px] min-[420px]:pl-0">
                    {item.meeting_link ? (
                      <a
                        href={item.meeting_link}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="px-2.5 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200/80 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors"
                        title={getJoinButtonLabel(item.meeting_link, item.platform)}
                      >
                        <Video size={13} />
                        <span>{getJoinButtonLabel(item.meeting_link, item.platform, { compact: true })}</span>
                      </a>
                    ) : (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          navigate('/hr/scheduling');
                        }}
                        className="p-2 text-slate-400 hover:text-[#D10043] bg-slate-50 hover:bg-rose-50 border border-slate-200/80 hover:border-rose-200 rounded-xl transition-colors cursor-pointer"
                        title="View Interview in Calendar"
                      >
                        <ArrowUpRight size={15} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Footer link */}
      <div className="pt-4 mt-5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="text-slate-500 font-medium">Syncs with Google Calendar</span>
        <button
          type="button"
          onClick={() => navigate('/hr/scheduling')}
          className="font-semibold text-[#D10043] hover:text-[#b00038] flex items-center gap-1 cursor-pointer group shrink-0"
        >
          <span>Open Calendar</span>
          <ChevronRight size={14} className="transition-transform group-hover:translate-x-0.5" />
        </button>
      </div>
    </div>
  );
};

export default UpcomingInterviews;
