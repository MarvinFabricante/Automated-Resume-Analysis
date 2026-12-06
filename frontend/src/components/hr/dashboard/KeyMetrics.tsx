import React, { useMemo } from 'react';
import {
  FileText, Briefcase, Zap, Sparkles, ArrowUpRight, ChevronRight, LucideIcon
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
  accentBar?: string;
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
  accentBar = 'bg-slate-200',
  onClick,
  className = ''
}) => (
  <button
    type="button"
    onClick={onClick}
    className={`relative overflow-hidden min-w-0 text-left flex flex-col justify-between p-4 sm:p-5 xl:p-6 bg-white border border-slate-200/80 rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.04)] hover:border-slate-300 hover:shadow-[0_8px_20px_-6px_rgba(15,23,42,0.08)] transition-all duration-200 group cursor-pointer ${className}`}
  >
    <div className={`absolute inset-x-0 top-0 h-[2px] opacity-0 group-hover:opacity-100 transition-opacity duration-200 ${accentBar}`} />
    <div className="flex justify-between items-start gap-2 mb-3">
      <span className="text-sm font-medium text-slate-500 leading-snug">{label}</span>
      <span className={`w-9 h-9 rounded-xl ${iconBg} border flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-105`}>
        <Icon className={`h-4 w-4 ${iconColor}`} />
      </span>
    </div>
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <span className="block text-2xl sm:text-3xl xl:text-[36px] font-semibold tracking-tight text-slate-900 tabular-nums leading-none">
          {typeof value === 'number' ? value.toLocaleString() : value}
        </span>
        <ArrowUpRight className="w-4 h-4 text-slate-300 group-hover:text-[#D10043] group-hover:translate-x-0.5 transition-all shrink-0" />
      </div>
      <div className="flex flex-wrap items-center gap-2 mt-2.5 text-xs text-slate-500">
        {badge && <span className={`px-2 py-0.5 rounded-md border font-medium ${badgeColor}`}>{badge}</span>}
        {subtext && <span className="leading-snug">{subtext}</span>}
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
    <div className="relative flex flex-col justify-between p-4 sm:p-5 xl:p-6 bg-white border border-slate-200/80 rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.04)] transition-all duration-200 group h-full min-w-0">
      <div>
        <div className="flex justify-between items-center pb-4 mb-4 border-b border-slate-100">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-rose-50 text-[#D10043] border border-rose-100 flex items-center justify-center shrink-0">
              <Zap className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h4 className="text-base font-semibold text-slate-900 tracking-tight leading-snug">Application Pipeline</h4>
              <p className="text-xs text-slate-500 font-medium mt-0.5 leading-snug">{validTotal.toLocaleString()} total candidates</p>
            </div>
          </div>
        </div>

        {/* Proportional Multi-Segment Progress Bar */}
        <div className="mb-4">
          <div className="h-2.5 w-full bg-slate-100 rounded-full overflow-hidden flex gap-0.5 p-[1px]">
            {pendingWidth > 0 && (
              <div
                style={{ width: `${pendingWidth}%` }}
                className="bg-amber-400 h-full rounded-full transition-all duration-700 hover:brightness-105"
                title={`Submitted: ${pending} (${pendingPct}%)`}
              />
            )}
            {reviewedWidth > 0 && (
              <div
                style={{ width: `${reviewedWidth}%` }}
                className="bg-blue-500 h-full rounded-full transition-all duration-700 hover:brightness-105"
                title={`In Review: ${reviewed} (${reviewedPct}%)`}
              />
            )}
            {acceptedWidth > 0 && (
              <div
                style={{ width: `${acceptedWidth}%` }}
                className="bg-emerald-500 h-full rounded-full transition-all duration-700 hover:brightness-105"
                title={`Passed & Selected: ${accepted} (${acceptedPct}%)`}
              />
            )}
            {rejectedWidth > 0 && (
              <div
                style={{ width: `${rejectedWidth}%` }}
                className="bg-slate-400 h-full rounded-full transition-all duration-700 hover:brightness-105"
                title={`Closed: ${rejected} (${rejectedPct}%)`}
              />
            )}
          </div>
        </div>

        {/* Breakdown Tiles with interactive filter — clean full labels with zero truncation */}
        <div className="grid grid-cols-1 min-[360px]:grid-cols-2 md:grid-cols-4 xl:grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => onFilterClick && onFilterClick('PENDING')}
            className="text-left p-3.5 rounded-xl bg-slate-50/80 hover:bg-amber-50/70 border border-slate-200/70 hover:border-amber-200 transition-all group/btn flex flex-col justify-between cursor-pointer"
          >
            <div className="flex items-start gap-1.5 mb-2">
              <span className="w-2 h-2 rounded-full bg-amber-400 shrink-0 mt-1" />
              <span className="text-xs font-semibold text-slate-700 leading-snug">Submitted</span>
            </div>
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-xl font-bold text-slate-900 group-hover/btn:text-amber-700 tabular-nums leading-none">
                {pending.toLocaleString()}
              </span>
              <span className="text-[11px] font-semibold text-slate-500 tabular-nums shrink-0">{pendingPct}%</span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onFilterClick && onFilterClick('REVIEWED')}
            className="text-left p-3.5 rounded-xl bg-slate-50/80 hover:bg-blue-50/70 border border-slate-200/70 hover:border-blue-200 transition-all group/btn flex flex-col justify-between cursor-pointer"
          >
            <div className="flex items-start gap-1.5 mb-2">
              <span className="w-2 h-2 rounded-full bg-blue-500 shrink-0 mt-1" />
              <span className="text-xs font-semibold text-slate-700 leading-snug">In Review</span>
            </div>
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-xl font-bold text-slate-900 group-hover/btn:text-blue-700 tabular-nums leading-none">
                {reviewed.toLocaleString()}
              </span>
              <span className="text-[11px] font-semibold text-slate-500 tabular-nums shrink-0">{reviewedPct}%</span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onFilterClick && onFilterClick('ACCEPTED')}
            className="text-left p-3.5 rounded-xl bg-slate-50/80 hover:bg-emerald-50/70 border border-slate-200/70 hover:border-emerald-200 transition-all group/btn flex flex-col justify-between cursor-pointer"
          >
            <div className="flex items-start gap-1.5 mb-2">
              <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0 mt-1" />
              <span className="text-xs font-semibold text-slate-700 leading-snug">Passed &amp; Selected</span>
            </div>
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-xl font-bold text-slate-900 group-hover/btn:text-emerald-700 tabular-nums leading-none">
                {accepted.toLocaleString()}
              </span>
              <span className="text-[11px] font-semibold text-slate-500 tabular-nums shrink-0">{acceptedPct}%</span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onFilterClick && onFilterClick('REJECTED')}
            className="text-left p-3.5 rounded-xl bg-slate-50/80 hover:bg-slate-100 border border-slate-200/70 hover:border-slate-300 transition-all group/btn flex flex-col justify-between cursor-pointer"
          >
            <div className="flex items-start gap-1.5 mb-2">
              <span className="w-2 h-2 rounded-full bg-slate-400 shrink-0 mt-1" />
              <span className="text-xs font-semibold text-slate-700 leading-snug">Closed</span>
            </div>
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-xl font-bold text-slate-900 group-hover/btn:text-slate-700 tabular-nums leading-none">
                {rejected.toLocaleString()}
              </span>
              <span className="text-[11px] font-semibold text-slate-500 tabular-nums shrink-0">{rejectedPct}%</span>
            </div>
          </button>
        </div>
      </div>

      {/* Footer link matching sibling cards */}
      <div className="pt-4 mt-5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="text-slate-500 font-medium">Tap a stage to filter</span>
        <button
          type="button"
          onClick={() => onFilterClick && onFilterClick('ALL')}
          className="font-semibold text-[#D10043] hover:text-[#b00038] flex items-center gap-1 cursor-pointer group shrink-0"
        >
          <span>View All Stages</span>
          <ChevronRight size={14} className="transition-transform group-hover:translate-x-0.5" />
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
    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5 sm:gap-4 mb-6">
      <StatCard
        icon={FileText}
        label="Total Applications"
        value={totalApps || totalCandidates || totalResumes}
        subtext={`${totalResumes.toLocaleString()} resumes in ATS`}
        iconBg="bg-slate-50 border-slate-100"
        iconColor="text-slate-500"
        accentBar="bg-[#D10043]"
        onClick={() => navigate('/hr/screeningportal')}
      />
      <StatCard
        icon={Briefcase}
        label="Active Positions"
        value={activeJobsCount}
        subtext="Open requisitions"
        iconBg="bg-slate-50 border-slate-100"
        iconColor="text-slate-500"
        accentBar="bg-blue-500"
        onClick={() => navigate('/hr/jobs')}
      />
      <StatCard
        icon={Sparkles}
        label="Strong Matches"
        value={highMatchCount}
        subtext="Score of 80% or higher"
        iconBg="bg-slate-50 border-slate-100"
        iconColor="text-slate-500"
        accentBar="bg-emerald-500"
        onClick={() => navigate('/hr/screeningportal')}
      />
      <StatCard
        icon={Zap}
        label="Average Match"
        value={`${avgMatch}%`}
        subtext="Across candidate pool"
        iconBg="bg-slate-50 border-slate-100"
        iconColor="text-slate-500"
        accentBar="bg-purple-500"
        onClick={() => navigate('/hr/screeningportal')}
      />
    </div>
  );
};

export default KeyMetrics;
