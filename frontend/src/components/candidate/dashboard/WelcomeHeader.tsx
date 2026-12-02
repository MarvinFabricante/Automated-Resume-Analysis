import React from 'react';
import { useNavigate } from '@/utils/navigation';
import { Sparkles, Calendar, Search, ArrowRight, FileText, CheckCircle2 } from 'lucide-react';

interface WelcomeHeaderProps {
  applicationCount?: number;
  interviewCount?: number;
}

const WelcomeHeader: React.FC<WelcomeHeaderProps> = ({ applicationCount = 0, interviewCount = 0 }) => {
  const navigate = useNavigate();
  const fullname = typeof localStorage !== 'undefined' ? (localStorage.getItem('fullname') || 'Candidate') : 'Candidate';

  // Dynamic greeting based on current hour
  const getGreeting = () => {
    const hour = new Date().getHours();
    if (hour < 12) return 'Good morning';
    if (hour < 18) return 'Good afternoon';
    return 'Good evening';
  };

  // Formatted date
  const todayFormatted = new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  }).format(new Date());

  // Extract initial for avatar
  const initials = fullname
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((w: string) => w[0].toUpperCase())
    .join('') || 'C';

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 mb-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        
        {/* Left Column: Greeting, Avatar & Summary */}
        <div className="flex items-start sm:items-center gap-4 min-w-0">
          {/* Avatar icon */}
          <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-xl bg-slate-900 text-white font-semibold text-sm sm:text-base flex items-center justify-center shrink-0">
            {initials}
          </div>

          <div className="space-y-1 min-w-0">
            {/* Top metadata badges */}
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-medium bg-slate-100 text-slate-700 border border-slate-200">
                <Sparkles size={11} className="text-[#D10043]" />
                Mariwasa Recruitment
              </span>

              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-medium text-slate-500 bg-slate-50 border border-slate-200">
                <Calendar size={11} className="text-slate-400" />
                {todayFormatted}
              </span>
            </div>

            {/* Greeting Headline */}
            <h1 className="text-xl sm:text-2xl font-semibold text-slate-900 leading-tight truncate">
              {getGreeting()}, {fullname}
            </h1>

            {/* Subtitle */}
            <p className="text-slate-600 text-sm leading-relaxed max-w-xl">
              Track your applications, review interview updates, and explore opportunities at Mariwasa Siam Ceramics.
            </p>

            {/* Status Pills */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 bg-slate-100 border border-slate-200 px-2.5 py-1 rounded-md">
                <span className={`w-2 h-2 rounded-full ${applicationCount > 0 ? 'bg-emerald-500' : 'bg-slate-400'}`} />
                <strong className="text-slate-900 font-semibold">{applicationCount}</strong>{' '}
                Active {applicationCount === 1 ? 'Application' : 'Applications'}
              </span>

              {interviewCount > 0 ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#D10043] bg-rose-50 border border-rose-200 px-2.5 py-1 rounded-md">
                  <span className="w-2 h-2 rounded-full bg-[#D10043]" />
                  <strong className="font-semibold">{interviewCount}</strong> Interview Scheduled
                </span>
              ) : (
                <span className="text-xs text-slate-500 hidden sm:inline-block">
                  • Profile ready for review
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Right Column: Touch-friendly Quick Actions */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0 pt-3 lg:pt-0 border-t lg:border-t-0 border-slate-200">
          <button
            type="button"
            onClick={() => navigate('/candidate/findjobs')}
            className="px-4 py-2 rounded-lg bg-[#D10043] hover:bg-[#b00038] text-white font-medium text-xs sm:text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <Search size={14} />
            <span>Browse Open Roles</span>
            <ArrowRight size={14} />
          </button>

          <button
            type="button"
            onClick={() => navigate('/candidate/applicationtracking')}
            className="px-4 py-2 rounded-lg bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 font-medium text-xs sm:text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <FileText size={14} className="text-slate-500" />
            <span>Track Applications</span>
          </button>
        </div>

      </div>
    </div>
  );
};

export default WelcomeHeader;
