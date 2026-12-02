import React, { useMemo } from 'react';
import {
  FileText, Briefcase, Zap, Sparkles, LucideIcon
} from 'lucide-react';
import { useNavigate } from '@/utils/navigation';
import { categorizeApplicationStatus, computeAverageMatchScore } from '../../../utils/hrAnalytics';

interface StatCardProps {
  icon: LucideIcon;
  label: string;
  value: number | string;
  subtext?: string;
  badge?: string;
  badgeColor?: string;
  iconBg?: string;
  iconColor?: string;
  onClick?: () => void;
  className?: string;
}

const StatCard: React.FC<StatCardProps> = ({
  icon: Icon,
  label,
  value,
  subtext,
  badge,
  badgeColor,
  iconBg,
  iconColor,
  onClick,
  className = ''
}) => (
  <button
    type="button"
    onClick={onClick}
    className={`relative min-w-0 text-left flex flex-col justify-between p-4 sm:p-5 bg-white border border-slate-200 rounded-xl hover:border-slate-300 transition-colors group ${className}`}
  >
    <div className="flex justify-between items-center gap-2 mb-2">
      <span className="text-xs font-medium text-slate-500">{label}</span>
      <span className={`w-8 h-8 rounded-lg ${iconBg} flex items-center justify-center shrink-0`}>
        <Icon className={`h-4 w-4 ${iconColor}`} />
      </span>
    </div>
    <div>
      <span className="block text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">{typeof value === 'number' ? value.toLocaleString() : value}</span>
      <div className="flex flex-wrap items-center gap-2 mt-2 text-xs text-slate-500">
        {badge && <span className={`px-2 py-1 rounded-md border ${badgeColor}`}>{badge}</span>}
        {subtext && <span>{subtext}</span>}
      </div>
    </div>
  </button>
);

interface ApplicationFlowCardProps {
  appStats?: Record<string, any>;
  totalApps: number;
  applications?: any[];
  onFilterClick?: (status: string) => void;
}

export const ApplicationFlowCard: React.FC<ApplicationFlowCardProps> = ({
  appStats,
  totalApps,
  applications = [],
  onFilterClick
}) => {
  // Derive counts from actual applications list when available for 100% accuracy
  const { pending, reviewed, accepted, rejected, validTotal } = useMemo(() => {
    if (applications && applications.length > 0) {
      let p = 0;
      let r = 0;
      let a = 0;
      let rej = 0;

      applications.forEach((app: any) => {
        const bucket = categorizeApplicationStatus(app.status);
        if (bucket === 'accepted') {
          a += 1;
        } else if (bucket === 'reviewed') {
          r += 1;
        } else if (bucket === 'rejected' || bucket === 'withdrawn') {
          rej += 1;
        } else {
          p += 1;
        }
      });

      return {
        pending: p,
        reviewed: r,
        accepted: a,
        rejected: rej,
        validTotal: applications.length
      };
    }

    const p = appStats?.pending || 0;
    const r = appStats?.reviewed || 0;
    const a = appStats?.accepted || 0;
    const rej = (appStats?.rejected || 0) + (appStats?.archived || 0) + (appStats?.withdrawn || 0);
    const sum = p + r + a + rej;
    const tot = totalApps > 0 ? Math.max(totalApps, sum) : sum;

    return {
      pending: p,
      reviewed: r,
      accepted: a,
      rejected: rej,
      validTotal: tot
    };
  }, [applications, appStats, totalApps]);

  const pendingPct = validTotal > 0 ? Math.round((pending / validTotal) * 100) : 0;
  const reviewedPct = validTotal > 0 ? Math.round((reviewed / validTotal) * 100) : 0;
  const acceptedPct = validTotal > 0 ? Math.round((accepted / validTotal) * 100) : 0;
  const rejectedPct = validTotal > 0 ? Math.round((rejected / validTotal) * 100) : 0;

  // Accurate proportional segment widths matching numbers
  const pendingWidth = validTotal > 0 ? (pending / validTotal) * 100 : 0;
  const reviewedWidth = validTotal > 0 ? (reviewed / validTotal) * 100 : 0;
  const acceptedWidth = validTotal > 0 ? (accepted / validTotal) * 100 : 0;
  const rejectedWidth = validTotal > 0 ? (rejected / validTotal) * 100 : 0;

  return (
    <div className="relative flex flex-col justify-between p-3.5 sm:p-4 sm:p-5 bg-white border border-slate-200/80 rounded-xl hover:border-rose-200 hover:shadow-sm transition-all duration-300 group col-span-1 sm:col-span-2 xl:col-span-3">
      <div className="flex justify-between items-center mb-2.5 sm:mb-4">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <div className="w-9 h-9 rounded-lg bg-rose-50 text-[#D10043] flex items-center justify-center  transition-transform duration-300 shadow-none shrink-0">
            <Zap className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <h4 className="text-base font-semibold text-slate-900">Application Pipeline</h4>
            <p className="text-xs text-slate-500 font-medium">{validTotal} candidates</p>
          </div>
        </div>


      </div>

      {/* Proportional Multi-Segment Progress Bar */}
      <div className="mb-2.5 sm:mb-3.5">
        <div className="h-2 sm:h-2.5 w-full bg-slate-100 rounded-full overflow-hidden flex shadow-none">
          <div
            style={{ width: `${pendingWidth}%` }}
            className="bg-amber-400 h-full transition-all duration-700 hover:brightness-110"
            title={`Pending: ${pending} (${pendingPct}%)`}
          />
          <div
            style={{ width: `${reviewedWidth}%` }}
            className="bg-blue-500 h-full transition-all duration-700 hover:brightness-110"
            title={`Screened: ${reviewed} (${reviewedPct}%)`}
          />
          <div
            style={{ width: `${acceptedWidth}%` }}
            className="bg-emerald-500 h-full transition-all duration-700 hover:brightness-110"
            title={`Accepted: ${accepted} (${acceptedPct}%)`}
          />
          <div
            style={{ width: `${rejectedWidth}%` }}
            className="bg-slate-400 h-full transition-all duration-700 hover:brightness-110"
            title={`Archived: ${rejected} (${rejectedPct}%)`}
          />
        </div>
      </div>

      {/* Breakdown Pills with interactive filter (2x2 on mobile, 4x1 on tablet/desktop) */}
      <div className="grid grid-cols-2 gap-1.5 sm:gap-2 pt-2 sm:pt-2.5 border-t border-slate-100">
        <button
          onClick={() => onFilterClick && onFilterClick('PENDING')}
          className="text-left p-1.5 sm:p-1.5 rounded-xl bg-amber-50/40 sm:bg-transparent hover:bg-amber-50/70 border border-amber-100/60 sm:border-transparent transition-colors group/btn min-w-0 cursor-pointer"
        >
          <div className="flex items-center gap-1 sm:gap-1.5 mb-0.5 min-w-0">
            <span className="w-1.5 sm:w-2 h-1.5 sm:h-2 rounded-full bg-amber-400 shrink-0"></span>
            <span className="text-xs sm:text-xs font-semibold text-slate-500 uppercase tracking-tight truncate">Pending</span>
          </div>
          <div className="flex items-baseline gap-1">
            <span className="text-sm sm:text-base lg:text-lg font-semibold text-slate-900 group-hover/btn:text-amber-600">
              {pending}
            </span>
            <span className="text-xs sm:text-xs font-semibold text-slate-500">({pendingPct}%)</span>
          </div>
        </button>

        <button
          onClick={() => onFilterClick && onFilterClick('REVIEWED')}
          className="text-left p-1.5 sm:p-1.5 rounded-xl bg-blue-50/40 sm:bg-transparent hover:bg-blue-50/70 border border-blue-100/60 sm:border-transparent transition-colors group/btn min-w-0 cursor-pointer"
        >
          <div className="flex items-center gap-1 sm:gap-1.5 mb-0.5 min-w-0">
            <span className="w-1.5 sm:w-2 h-1.5 sm:h-2 rounded-full bg-blue-500 shrink-0"></span>
            <span className="text-xs sm:text-xs font-semibold text-slate-500 uppercase tracking-tight truncate">Screened</span>
          </div>
          <div className="flex items-baseline gap-1">
            <span className="text-sm sm:text-base lg:text-lg font-semibold text-slate-900 group-hover/btn:text-blue-600">
              {reviewed}
            </span>
            <span className="text-xs sm:text-xs font-semibold text-slate-500">({reviewedPct}%)</span>
          </div>
        </button>

        <button
          onClick={() => onFilterClick && onFilterClick('ACCEPTED')}
          className="text-left p-1.5 sm:p-1.5 rounded-xl bg-emerald-50/40 sm:bg-transparent hover:bg-emerald-50/70 border border-emerald-100/60 sm:border-transparent transition-colors group/btn min-w-0 cursor-pointer"
        >
          <div className="flex items-center gap-1 sm:gap-1.5 mb-0.5 min-w-0">
            <span className="w-1.5 sm:w-2 h-1.5 sm:h-2 rounded-full bg-emerald-500 shrink-0"></span>
            <span className="text-xs sm:text-xs font-semibold text-slate-500 uppercase tracking-tight truncate">Accepted</span>
          </div>
          <div className="flex items-baseline gap-1">
            <span className="text-sm sm:text-base lg:text-lg font-semibold text-slate-900 group-hover/btn:text-emerald-600">
              {accepted}
            </span>
            <span className="text-xs sm:text-xs font-semibold text-slate-500">({acceptedPct}%)</span>
          </div>
        </button>

        <button
          onClick={() => onFilterClick && onFilterClick('REJECTED')}
          className="text-left p-1.5 sm:p-1.5 rounded-xl bg-slate-50 sm:bg-transparent hover:bg-slate-100 border border-slate-200/60 sm:border-transparent transition-colors group/btn min-w-0 cursor-pointer"
        >
          <div className="flex items-center gap-1 sm:gap-1.5 mb-0.5 min-w-0">
            <span className="w-1.5 sm:w-2 h-1.5 sm:h-2 rounded-full bg-slate-400 shrink-0"></span>
            <span className="text-xs sm:text-xs font-semibold text-slate-500 uppercase tracking-tight truncate">Archived</span>
          </div>
          <div className="flex items-baseline gap-1">
            <span className="text-sm sm:text-base lg:text-lg font-semibold text-slate-900 group-hover/btn:text-slate-600">
              {rejected}
            </span>
            <span className="text-xs sm:text-xs font-semibold text-slate-500">({rejectedPct}%)</span>
          </div>
        </button>
      </div>
    </div>
  );
};

interface KeyMetricsProps {
  activeJobsCount?: number;
  totalCandidates?: number;
  totalResumes?: number;
  appStats?: Record<string, any>;
  applications?: any[];
}

const KeyMetrics: React.FC<KeyMetricsProps> = ({
  activeJobsCount = 0,
  totalCandidates = 0,
  totalResumes = 0,
  appStats = {},
  applications = []
}) => {
  const navigate = useNavigate();

  const totalApps = applications.length || (
    (appStats.pending || 0) +
    (appStats.reviewed || 0) +
    (appStats.accepted || 0) +
    (appStats.rejected || 0)
  );

  const highMatchCount = applications.filter((a: any) => Number(a.matchScore ?? 0) >= 80).length;
  const avgMatch = computeAverageMatchScore(applications, appStats?.average_score);

  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-6">
      <StatCard icon={FileText} label="Total applications" value={totalApps || totalCandidates || totalResumes}
        subtext={`${totalResumes} resumes in ATS`} iconBg="bg-slate-100" iconColor="text-slate-500"
        onClick={() => navigate('/hr/screeningportal')} />
      <StatCard icon={Briefcase} label="Active positions" value={activeJobsCount}
        subtext="Open requisitions" iconBg="bg-blue-50" iconColor="text-blue-600"
        onClick={() => navigate('/admin/jobmanagement')} />
      <StatCard icon={Sparkles} label="Strong matches" value={highMatchCount}
        subtext="Match score of 80% or higher" iconBg="bg-emerald-50" iconColor="text-emerald-600"
        onClick={() => navigate('/hr/screeningportal')} />
      <StatCard icon={Zap} label="Average match" value={`${avgMatch}%`}
        subtext="Across candidate applications" iconBg="bg-purple-50" iconColor="text-purple-600"
        onClick={() => navigate('/hr/screeningportal')} />
    </div>
  );
};

export default KeyMetrics;
