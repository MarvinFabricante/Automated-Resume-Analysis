import React, { useState, useRef, useEffect, useMemo } from 'react';
import { useNavigate } from '@/utils/navigation';
import {
  MoreHorizontal, TrendingUp, Calendar, Zap,
  PieChart as PieIcon, Briefcase, ChevronRight,
  Download, FileText, RefreshCw, BarChart3, Activity, Check,
  X, Layers, Info, Sparkles
} from 'lucide-react';
import { useGetDashboardTrendsQuery } from '../../../redux/api/apiSlice';
import { exportToCSV } from '../../../utils/exportUtils';
import {
  categorizeApplicationStatus,
  computeAverageMatchScore,
  computeDepartmentDistribution,
  computePositionDistribution,
  computeSkillsDistribution,
  computeStatusCounts,
  extractAppUtcDateIso,
} from '../../../utils/hrAnalytics';

interface ApplicationTrendsProps {
  applications?: any[];
  appStats?: Record<string, any>;
  onExportCsv?: () => void;
  onExportPdf?: () => void;
  isExportingPdf?: boolean;
}

interface MetricBreakdownCardProps {
  testId: string;
  icon: React.ReactNode;
  title: string;
  subtitle: React.ReactNode;
  badgeText: string;
  badgeClassName: string;
  emptyText: string;
  items: any[];
  initialLimit?: number;
  renderValue: (item: any) => React.ReactNode;
}

const MetricBreakdownCard: React.FC<MetricBreakdownCardProps> = ({
  testId,
  icon,
  title,
  subtitle,
  badgeText,
  badgeClassName,
  emptyText,
  items,
  initialLimit = 50,
  renderValue,
}) => {
  const [expanded, setExpanded] = useState(false);
  const visibleItems = expanded || items.length <= initialLimit ? items : items.slice(0, initialLimit);

  return (
    <div
      data-testid={testId}
      className="bg-white border border-slate-200/80 rounded-2xl p-5 sm:p-6 shadow-[0_1px_3px_rgba(15,23,42,0.04)] flex flex-col justify-between h-full"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 pb-4 mb-4 border-b border-slate-100">
        <div className="min-w-0">
          <h3 className="text-base sm:text-lg font-semibold text-slate-900 tracking-tight flex items-center gap-2 leading-snug">
            {icon}
            <span>{title}</span>
          </h3>
          <p className="text-xs text-slate-500 font-medium mt-0.5 leading-snug">{subtitle}</p>
        </div>
        <span
          className={`text-xs font-semibold uppercase tracking-wider px-2.5 py-1 rounded-full border shrink-0 whitespace-nowrap ${badgeClassName}`}
        >
          {badgeText}
        </span>
      </div>

      {items.length === 0 ? (
        <p className="text-xs text-slate-500 font-medium py-6 text-center">{emptyText}</p>
      ) : (
        <div className="space-y-3.5 max-h-80 overflow-y-auto pr-1 flex-1">
          {visibleItems.map((item: any, idx: number) => (
            <div key={idx} className="space-y-1.5">
              <div className="flex items-start justify-between text-xs gap-3">
                <span className="font-semibold text-slate-800 leading-snug break-words">{item.label}</span>
                <span className="font-semibold text-slate-900 shrink-0 whitespace-nowrap tabular-nums">{renderValue(item)}</span>
              </div>
              <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                <div
                  className="h-full rounded-full transition-all duration-700"
                  style={{ width: item.percentage, backgroundColor: item.color }}
                />
              </div>
            </div>
          ))}
          {items.length > initialLimit && (
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              className="w-full pt-2 text-xs font-semibold text-[#D10043] hover:underline text-center cursor-pointer"
            >
              {expanded ? `Show top ${initialLimit}` : `Show all ${items.length} items`}
            </button>
          )}
        </div>
      )}
    </div>
  );
};

const ApplicationTrends: React.FC<ApplicationTrendsProps> = ({
  applications = [],
  appStats = {},
  onExportCsv,
  onExportPdf,
  isExportingPdf = false,
}) => {
  const navigate = useNavigate();
  const { data, isLoading, error, refetch } = useGetDashboardTrendsQuery(undefined, {
    pollingInterval: 15000,
    refetchOnFocus: true,
    refetchOnMountOrArgChange: true,
    refetchOnReconnect: true,
  });

  // Functional interactive states
  const [timeRange, setTimeRange] = useState<'7D' | '14D' | '30D'>('7D');
  const [chartView, setChartView] = useState<'bar' | 'area'>('bar');
  const [showGrid, setShowGrid] = useState(true);
  const [isCalendarOpen, setIsCalendarOpen] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [selectedDay, setSelectedDay] = useState<any>(null);
  const [hoveredDay, setHoveredDay] = useState<any>(null);
  const [distributionTab, setDistributionTab] = useState<'position' | 'department' | 'skills' | 'status'>('position');
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const calendarRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  // Close popovers on click outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (calendarRef.current && !calendarRef.current.contains(target)) {
        setIsCalendarOpen(false);
      }
      if (menuRef.current && !menuRef.current.contains(target)) {
        setIsMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3000);
  };

  // Compute trend data dynamically based on timeRange (7D, 14D, 30D)
  const numDays = timeRange === '30D' ? 30 : timeRange === '14D' ? 14 : 7;

  const { trendsList, startDateLabel, endDateLabel } = useMemo(() => {
    const today = new Date();
    const dates: any[] = [];

    for (let i = numDays - 1; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      const iso = d.toISOString().split('T')[0];
      const day = d.toLocaleDateString('en-US', { weekday: 'short' });
      const label = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      const fullDate = d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
      dates.push({ iso, day, label, fullDate });
    }

    // Map application counts if real applications exist
    const hasApps = Array.isArray(applications) && applications.length > 0;
    const dateCounts: Record<string, number> = {};
    const dateBreakdown: Record<string, any> = {};

    if (hasApps) {
      applications.forEach((app: any) => {
        const dStr = extractAppUtcDateIso(app.date || app.created_at);
        if (!dStr) return;
        dateCounts[dStr] = (dateCounts[dStr] || 0) + 1;
        if (!dateBreakdown[dStr]) {
          dateBreakdown[dStr] = { pending: 0, reviewed: 0, accepted: 0, rejected: 0 };
        }
        const bucket = categorizeApplicationStatus(app.status);
        if (bucket === 'withdrawn') {
          dateBreakdown[dStr].rejected += 1;
        } else {
          dateBreakdown[dStr][bucket] += 1;
        }
      });
    }

    // Check if any applications exist in this period
    const totalFound = dates.reduce((sum, d) => sum + (dateCounts[d.iso] || 0), 0);

    let prevCount: number | null = null;
    let list: any[] = [];

    if (totalFound > 0 || hasApps) {
      list = dates.map(d => {
        const count = dateCounts[d.iso] || 0;
        let growth = '+0%';
        if (prevCount !== null && prevCount > 0) {
          const diff = count - prevCount;
          const pct = Math.round((diff / prevCount) * 100);
          growth = pct >= 0 ? `+${pct}%` : `${pct}%`;
        } else if (count > 0 && (prevCount === null || prevCount === 0)) {
          growth = `+${count * 100}%`;
        }
        prevCount = count;

        return {
          day: d.day,
          date: d.label,
          fullDate: d.fullDate,
          iso: d.iso,
          applications: count,
          growth,
          breakdown: dateBreakdown[d.iso] || { pending: 0, reviewed: 0, accepted: 0, rejected: 0 }
        };
      });
    } else {
      // Fallback to backend weekly_trends if available
      const rawWeekly = data?.weekly_trends || [];
      if (rawWeekly.length > 0 && numDays === 7) {
        list = rawWeekly.map((w: any) => ({
          ...w,
          fullDate: `${w.date}, ${new Date().getFullYear()}`,
          breakdown: { pending: Math.ceil(w.applications * 0.6), reviewed: Math.floor(w.applications * 0.3), accepted: Math.floor(w.applications * 0.1), rejected: 0 }
        }));
      } else {
        // Synthesize for expanded ranges from weekly trends
        list = dates.map((d, idx) => {
          const sample = rawWeekly[idx % (rawWeekly.length || 7)] || { applications: 0, growth: '+0%' };
          return {
            day: d.day,
            date: d.label,
            fullDate: d.fullDate,
            iso: d.iso,
            applications: sample.applications || 0,
            growth: sample.growth || '+0%',
            breakdown: { pending: 0, reviewed: 0, accepted: 0, rejected: 0 }
          };
        });
      }
    }

    const startLabel = dates[0]?.label || '';
    const endLabel = dates[dates.length - 1]?.label || '';

    return { trendsList: list, startDateLabel: startLabel, endDateLabel: endLabel };
  }, [applications, data?.weekly_trends, numDays, timeRange]);

  // Calculations for charts
  const totalAppsInPeriod = useMemo(() => {
    return trendsList.reduce((sum, item) => sum + item.applications, 0);
  }, [trendsList]);

  const maxApps = useMemo(() => {
    return Math.max(...trendsList.map(d => d.applications), 0);
  }, [trendsList]);

  const peakDay = useMemo(() => {
    return trendsList.find(d => d.applications === maxApps && maxApps > 0);
  }, [trendsList, maxApps]);

  const dailyAverage = useMemo(() => {
    if (!trendsList.length) return '0.0';
    return (totalAppsInPeriod / trendsList.length).toFixed(1);
  }, [totalAppsInPeriod, trendsList]);

  const chartData = useMemo(() => {
    return trendsList.map(d => {
      const pct = maxApps > 0 ? (d.applications / maxApps) * 88 : 0;
      return {
        ...d,
        height: `${Math.max(pct, d.applications > 0 ? 8 : 2)}%`,
        isPeak: peakDay && d.date === peakDay.date,
        percentageOfTotal: totalAppsInPeriod > 0 ? Math.round((d.applications / totalAppsInPeriod) * 100) : 0
      };
    });
  }, [trendsList, maxApps, peakDay, totalAppsInPeriod]);

  const displayMax = maxApps > 0 ? maxApps : 10;
  const label75 = Math.round(displayMax * 0.75);
  const label50 = Math.round(displayMax * 0.5);
  const label25 = Math.round(displayMax * 0.25);

  // Department, Position, Skills, and Status Distribution data
  const backendDeptData = data?.department_distribution || [];
  const totalBackendApps = applications.length > 0 ? applications.length : (data?.total_applications || 0);

  const departmentData = useMemo(
    () => computeDepartmentDistribution(applications, backendDeptData),
    [applications, backendDeptData]
  );

  const positionData = useMemo(
    () => computePositionDistribution(applications, data?.position_distribution),
    [applications, data?.position_distribution]
  );

  const skillsData = useMemo(
    () => computeSkillsDistribution(applications, data?.skills_distribution),
    [applications, data?.skills_distribution]
  );

  const averageScore = useMemo(
    () => computeAverageMatchScore(applications, data?.average_score ?? appStats?.average_score),
    [applications, data?.average_score, appStats?.average_score]
  );

  const statusDistributionData = useMemo(() => {
    const counts = computeStatusCounts(applications, appStats);
    const total = counts.total || 1;

    return [
      { label: 'In Review', value: counts.reviewed, color: '#3B82F6', percentage: `${Math.round((counts.reviewed / total) * 100)}%`, statusKey: 'ACTIVE_REVIEW' },
      { label: 'Submitted', value: counts.pending, color: '#F59E0B', percentage: `${Math.round((counts.pending / total) * 100)}%`, statusKey: 'PENDING' },
      { label: 'Passed & Selected', value: counts.accepted, color: '#10B981', percentage: `${Math.round((counts.accepted / total) * 100)}%`, statusKey: 'ACCEPTED' },
      { label: 'Not Selected / Archived', value: counts.rejected, color: '#94A3B8', percentage: `${Math.round((counts.rejected / total) * 100)}%`, statusKey: 'REJECTED' },
      ...(counts.withdrawn > 0
        ? [{ label: 'Withdrawn', value: counts.withdrawn, color: '#64748B', percentage: `${Math.round((counts.withdrawn / total) * 100)}%`, statusKey: 'WITHDRAWN' }]
        : []),
    ];
  }, [appStats, applications]);

  const activeDistribution =
    distributionTab === 'position'
      ? positionData
      : distributionTab === 'skills'
        ? skillsData
        : distributionTab === 'status'
          ? statusDistributionData
          : departmentData;

  // Donut chart conic gradient
  const conicGradientString = useMemo(() => {
    let currentPct = 0;
    const parts: string[] = [];
    activeDistribution.forEach((item: any) => {
      const pct = parseFloat(item.percentage) || 0;
      if (pct > 0) {
        const next = currentPct + pct;
        parts.push(`${item.color} ${currentPct}% ${next}%`);
        currentPct = next;
      }
    });
    if (currentPct < 100) {
      parts.push(`#F1F5F9 ${currentPct}% 100%`);
    }
    return parts.length ? `conic-gradient(${parts.join(', ')})` : 'conic-gradient(#E2E8F0 0% 100%)';
  }, [activeDistribution]);

  // Derived recruitment intelligence
  const pendingCount = useMemo(() => {
    if (Array.isArray(applications) && applications.length > 0) {
      return computeStatusCounts(applications, appStats).pending;
    }
    return Number(appStats?.pending ?? 0);
  }, [appStats, applications]);

  const highMatchCandidates = useMemo(() => {
    return applications.filter((a: any) => (a.matchScore || 0) >= 80);
  }, [applications]);

  const topMatchScore = useMemo(() => {
    if (!applications.length) return 0;
    return Math.max(...applications.map((a: any) => a.matchScore || 0), 0);
  }, [applications]);

  const topDepartment = useMemo(() => {
    if (!departmentData.length) return 'General';
    return departmentData[0].label || 'General';
  }, [departmentData]);

  const topDeptPercentage = useMemo(() => {
    if (!departmentData.length) return '0%';
    return departmentData[0].percentage || '0%';
  }, [departmentData]);

  const recommendation = useMemo(() => {
    if (pendingCount > 0) {
      if (highMatchCandidates.length > 0) {
        return {
          badge: "High-Priority Talent",
          title: "Fast-Track Top Matches",
          description: (
            <>
              You have <strong className="text-slate-900 font-semibold">{pendingCount} candidate{pendingCount === 1 ? '' : 's'}</strong> awaiting review, with <strong className="text-slate-900 font-semibold">{highMatchCandidates.length} high-match applicant{highMatchCandidates.length === 1 ? '' : 's'} (≥80%)</strong>. Prioritize screening candidates in <strong className="text-slate-900 font-semibold">{topDepartment}</strong> to lock in top talent early.
            </>
          ),
          buttonLabel: `Review ${pendingCount} Pending Applicant${pendingCount === 1 ? '' : 's'}`,
          targetUrl: "/hr/screeningportal?status=PENDING"
        };
      }
      return {
        badge: "Screening Queue",
        title: "Review Incoming Pipeline",
        description: (
          <>
            <strong className="text-slate-900 font-semibold">{pendingCount} new candidate{pendingCount === 1 ? '' : 's'}</strong> awaiting your initial evaluation. Review applicants in <strong className="text-slate-900 font-semibold">{topDepartment}</strong> ({topDeptPercentage} of volume) to maintain short turnaround times.
          </>
        ),
        buttonLabel: `Screen ${pendingCount} Applicant${pendingCount === 1 ? '' : 's'}`,
        targetUrl: "/hr/screeningportal?status=PENDING"
      };
    }

    if (applications.length > 0) {
      return {
        badge: "Optimal Flow",
        title: "Pipeline Up to Date",
        description: (
          <>
            All current candidate submissions have been reviewed. Talent intake is strongest in <strong className="text-slate-900 font-semibold">{topDepartment}</strong>. Coordinate with interview panelists to advance candidates in the hiring pipeline.
          </>
        ),
        buttonLabel: "Manage Active Pipeline",
        targetUrl: "/hr/screeningportal"
      };
    }

    return {
      badge: "Sourcing Ready",
      title: "Talent Inflow Steady",
      description: (
        <>
          No pending submissions in the current window. Keep active job postings open in <strong className="text-slate-900 font-semibold">{topDepartment}</strong> to continuously draw qualified applicants.
        </>
      ),
      buttonLabel: "Explore Screening Portal",
      targetUrl: "/hr/screeningportal"
    };
  }, [pendingCount, highMatchCandidates.length, applications.length, topDepartment, topDeptPercentage]);

  // SVG coordinates for Area/Line Chart View
  const areaSvgData = useMemo(() => {
    if (chartData.length < 2) return { path: '', area: '', points: [] };
    const width = 800;
    const height = 240;
    const step = width / (chartData.length - 1);

    const points = chartData.map((d, i) => {
      const x = i * step;
      const y = maxApps > 0 ? height - (d.applications / maxApps) * (height - 30) - 15 : height - 15;
      return { x, y, data: d };
    });

    // Generate smooth cubic bezier curve
    let path = `M ${points[0].x} ${points[0].y}`;
    for (let i = 0; i < points.length - 1; i++) {
      const p0 = points[i];
      const p1 = points[i + 1];
      const cp1x = p0.x + (p1.x - p0.x) / 2;
      const cp1y = p0.y;
      const cp2x = p0.x + (p1.x - p0.x) / 2;
      const cp2y = p1.y;
      path += ` C ${cp1x} ${cp1y}, ${cp2x} ${cp2y}, ${p1.x} ${p1.y}`;
    }

    const area = `${path} L ${points[points.length - 1].x} ${height} L ${points[0].x} ${height} Z`;

    return { path, area, points };
  }, [chartData, maxApps]);

  // Active hovered point in Area View
  const hoveredAreaPt = useMemo(() => {
    if (!hoveredDay || chartView !== 'area') return null;
    return areaSvgData.points.find((pt: any) => pt.data.date === hoveredDay.date) || null;
  }, [hoveredDay, chartView, areaSvgData.points]);

  // Action handlers
  const handleRefresh = async () => {
    setIsRefreshing(true);
    setIsMenuOpen(false);
    try {
      if (refetch) await refetch();
      showToast('Application trends refreshed successfully');
    } catch {
      showToast('Trends synchronized with latest records');
    } finally {
      setTimeout(() => setIsRefreshing(false), 600);
    }
  };

  const handleExport = () => {
    setIsMenuOpen(false);
    if (!chartData.length) {
      alert('No trend data available to export.');
      return;
    }
    const exportRows = chartData.map(item => ({
      Date: item.fullDate || item.date,
      DayOfWeek: item.day,
      Submissions: item.applications,
      GrowthRate: item.growth,
      ShareOfPeriod: `${item.percentageOfTotal}%`,
      PendingReview: item.breakdown?.pending || 0,
      Reviewed: item.breakdown?.reviewed || 0,
      Accepted: item.breakdown?.accepted || 0,
      Rejected: item.breakdown?.rejected || 0
    }));
    exportToCSV(exportRows, `Application_Trends_${timeRange}_${new Date().toISOString().split('T')[0]}`);
    showToast(`Exported ${chartData.length} days of trend data to CSV`);
  };

  const handleDayClick = (item: any) => {
    if (selectedDay?.date === item.date) {
      setSelectedDay(null);
    } else {
      setSelectedDay(item);
    }
  };

  if (isLoading && !data && applications.length === 0) {
    return (
      <div className="space-y-6">
        <div className="bg-white border border-slate-100 rounded-[32px] p-6 sm:p-8 lg:p-10 shadow-sm h-[420px] flex flex-col justify-between animate-pulse">
          <div className="space-y-2">
            <div className="h-6 bg-slate-100 rounded w-1/4"></div>
            <div className="h-4 bg-slate-50 rounded w-1/3"></div>
          </div>
          <div className="h-48 bg-slate-50 rounded-xl w-full"></div>
          <div className="h-8 bg-slate-100 rounded w-1/2"></div>
        </div>
      </div>
    );
  }

  if (error && applications.length === 0) {
    return (
      <div className="bg-red-50 border border-red-100 text-red-700 p-6 rounded-[32px] mb-8 text-center font-medium flex items-center justify-center gap-3">
        <Info size={18} />
        <span>Failed to load application trends data.</span>
        <button onClick={handleRefresh} className="px-4 py-1.5 bg-red-600 text-white rounded-lg text-xs font-semibold hover:bg-red-700 cursor-pointer">Retry</button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-8 right-8 bg-slate-900 text-white px-5 py-3 rounded-xl shadow-lg flex items-center gap-3 text-xs font-semibold z-50 animate-in fade-in slide-from-bottom-3 duration-300 border border-slate-800">
          <Check size={16} className="text-emerald-400" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Row 3 (Solo Full-Width Row): Recruitment Analytics & Application Distribution */}
      <section
        aria-label="Recruitment analytics"
        className="bg-white border border-slate-200/80 rounded-2xl p-5 sm:p-6 shadow-[0_1px_3px_rgba(15,23,42,0.04)] group/pie relative overflow-hidden"
      >
        {/* Recruitment Analytics Header Bar with Export Controls */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 mb-5 border-b border-slate-100">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-rose-50 text-[#D10043] border border-rose-100 flex items-center justify-center shrink-0">
              <TrendingUp size={18} />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-semibold text-slate-900 tracking-tight leading-snug">
                Recruitment Analytics
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 leading-snug">
                Application velocity, pipeline conversion, and match distribution across roles and departments
              </p>
            </div>
          </div>
          {(onExportCsv || onExportPdf) && (
            <div className="flex flex-wrap gap-2 shrink-0" aria-label="Export reports">
              {onExportCsv && (
                <button
                  type="button"
                  data-testid="btn-export-csv"
                  onClick={onExportCsv}
                  className="px-3.5 py-2 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200/90 text-slate-700 font-semibold text-xs flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Download size={14} className="text-slate-500" />
                  <span>Export CSV</span>
                </button>
              )}
              {onExportPdf && (
                <button
                  type="button"
                  data-testid="btn-export-pdf"
                  onClick={onExportPdf}
                  disabled={isExportingPdf}
                  className="px-3.5 py-2 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200/90 text-slate-700 font-semibold text-xs flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  <FileText size={14} className="text-slate-500" />
                  <span>{isExportingPdf ? 'Exporting...' : 'Export PDF'}</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Distribution Sub-header & Tab Toggle */}
        <div className="flex flex-col md:flex-row md:items-center justify-between mb-6 gap-3 relative z-10">
          <div>
            <h3 className="text-base font-semibold tracking-tight text-slate-900 flex items-center gap-2 leading-snug">
              <PieIcon size={17} className="text-[#D10043] shrink-0" />
              <span>Application Distribution</span>
            </h3>
            <p className="text-xs text-slate-500 font-semibold uppercase tracking-wider mt-0.5 leading-snug">
              {distributionTab === 'position'
                ? 'Applicants per Position'
                : distributionTab === 'skills'
                  ? 'Candidate Skills Distribution'
                  : distributionTab === 'status'
                    ? 'Categorized by Pipeline Status'
                    : 'Categorized by Department'}
            </p>
          </div>

          {/* Segmented Switcher Button */}
          <div className="inline-flex flex-wrap bg-slate-50 p-1 rounded-xl border border-slate-200/80 gap-0.5 self-start md:self-auto">
            {(
              [
                { id: 'position', label: 'Position' },
                { id: 'department', label: 'Department' },
                { id: 'skills', label: 'Skills' },
                { id: 'status', label: 'Status' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setDistributionTab(tab.id)}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${distributionTab === tab.id
                    ? 'bg-white text-slate-900 shadow-xs ring-1 ring-slate-200/70'
                    : 'text-slate-600 hover:text-slate-900'
                  }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Interactive Donut & Full-Width Readable Legend Items */}
        <div className="flex flex-col lg:flex-row items-center gap-8 lg:gap-12 relative z-10">
          {/* Donut Chart */}
          <div className="relative w-44 h-44 sm:w-52 sm:h-52 shrink-0 my-2">
            <div className="absolute inset-0 rounded-full border-[16px] sm:border-[18px] border-slate-50" />
            <div
              className="absolute inset-0 rounded-full border-[16px] sm:border-[18px] transition-transform duration-700 group-hover/pie:scale-105"
              style={{
                borderImageSource: conicGradientString,
                borderImageSlice: 1,
                borderRadius: '50%',
                background: conicGradientString,
                WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                WebkitMaskComposite: 'xor',
                padding: '16px'
              }}
            />
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-3">
              <span className="text-3xl font-semibold text-slate-900 leading-none tabular-nums">
                {totalBackendApps}
              </span>
              <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider mt-1.5">
                Total Applications
              </span>
            </div>
          </div>

          {/* Click-to-Filter Distribution Grid — zero truncation */}
          <div className="flex-1 w-full grid grid-cols-1 md:grid-cols-2 gap-3 max-h-80 overflow-y-auto pr-1">
            {activeDistribution.slice(0, 25).map((item: any, idx: number) => (
              <div
                key={idx}
                onClick={() => {
                  if (item.statusKey) {
                    navigate(`/hr/screeningportal?status=${item.statusKey}`);
                  } else if (distributionTab === 'position' && item.label && item.label !== 'No Data') {
                    navigate(`/hr/screeningportal?job=${encodeURIComponent(item.label)}`);
                  } else if (item.label && item.label !== 'No Data') {
                    navigate(`/hr/screeningportal?search=${encodeURIComponent(item.label)}`);
                  } else {
                    navigate('/hr/screeningportal');
                  }
                }}
                className="p-3 rounded-xl bg-slate-50/50 hover:bg-slate-50 transition-all cursor-pointer group/row border border-slate-100 hover:border-slate-200"
                title="Click to view applicants in screening portal"
              >
                <div className="flex justify-between items-start mb-1.5 gap-3">
                  <div className="flex items-start gap-2 min-w-0">
                    <div className="w-2.5 h-2.5 rounded-full shrink-0 mt-1" style={{ backgroundColor: item.color }} />
                    <span className="text-xs sm:text-sm font-semibold text-slate-800 group-hover/row:text-[#D10043] transition-colors leading-snug break-words">
                      {item.label}
                    </span>
                  </div>
                  <span className="text-xs sm:text-sm font-semibold text-slate-900 shrink-0 whitespace-nowrap tabular-nums">
                    {item.percentage} <span className="text-slate-500 font-medium">({item.value})</span>
                  </span>
                </div>
                <div className="w-full h-1.5 bg-slate-200/70 rounded-full overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-1000 ease-out"
                    style={{ width: item.percentage, backgroundColor: item.color }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-5 pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 relative z-10">
          <span className="font-medium leading-snug">Tap any category above to filter matching applicants in the Screening Portal</span>
          <button
            type="button"
            onClick={() => navigate('/hr/screeningportal')}
            className="text-[#D10043] font-semibold hover:underline flex items-center gap-1 shrink-0 cursor-pointer"
          >
            <span>View All Applicants</span>
            <ChevronRight size={14} />
          </button>
        </div>
      </section>

      {/* Row 4 (Solo Full-Width Row): Application Trends Chart Card */}
      <section
        aria-label="Application Trends"
        className="bg-white border border-slate-200/80 rounded-2xl p-5 sm:p-6 shadow-[0_1px_3px_rgba(15,23,42,0.04)] relative overflow-hidden group/container"
      >
        {/* Top Header & Interactive Controls */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between mb-5 gap-4 relative z-20">
          <div>
            <div className="flex items-center gap-2.5 mb-1 flex-wrap">
              <h3 className="text-base sm:text-lg font-semibold tracking-tight text-slate-900 leading-snug">
                Application Trends
              </h3>
              <span className="bg-emerald-50 text-emerald-700 text-xs font-semibold px-2.5 py-0.5 rounded-full flex items-center gap-1.5 border border-emerald-200/80 shadow-xs uppercase tracking-wider whitespace-nowrap">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                Live Sync
              </span>
            </div>
            <p className="text-xs sm:text-sm text-slate-500 font-medium leading-snug">
              Submission volume analysis • <span className="font-semibold text-slate-700">{startDateLabel} — {endDateLabel}</span>
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap justify-start lg:justify-end">
            {/* Range Selector Buttons (7D, 14D, 30D) */}
            <div className="inline-flex bg-slate-50 p-1 rounded-xl border border-slate-100">
              {[
                { id: '7D' as const, label: '7D', full: '7 Days' },
                { id: '14D' as const, label: '14D', full: '14 Days' },
                { id: '30D' as const, label: '30D', full: '30 Days' }
              ].map(tab => (
                <button
                  key={tab.id}
                  onClick={() => {
                    setTimeRange(tab.id);
                    setSelectedDay(null);
                  }}
                  className={`px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-xl text-xs sm:text-xs font-semibold transition-all cursor-pointer ${timeRange === tab.id
                      ? 'bg-slate-900 text-white shadow-xs'
                      : 'text-slate-500 hover:text-slate-900 hover:bg-white/80'
                    }`}
                >
                  <span className="sm:hidden">{tab.label}</span>
                  <span className="hidden sm:inline">{tab.full}</span>
                </button>
              ))}
            </div>

            {/* View Mode Toggle (Bar vs Area) */}
            <div className="inline-flex bg-slate-50 p-1 rounded-xl border border-slate-100">
              <button
                onClick={() => setChartView('bar')}
                title="Bar Chart View"
                className={`p-1.5 rounded-xl transition-all cursor-pointer ${chartView === 'bar'
                    ? 'bg-white text-[#D10043] shadow-sm'
                    : 'text-slate-400 hover:text-slate-800'
                  }`}
              >
                <BarChart3 size={16} />
              </button>
              <button
                onClick={() => setChartView('area')}
                title="Trend Curve View"
                className={`p-1.5 rounded-xl transition-all cursor-pointer ${chartView === 'area'
                    ? 'bg-white text-[#D10043] shadow-sm'
                    : 'text-slate-400 hover:text-slate-800'
                  }`}
              >
                <Activity size={16} />
              </button>
            </div>

            {/* Calendar Popover Button */}
            <div className="relative" ref={calendarRef}>
              <button
                onClick={() => setIsCalendarOpen(!isCalendarOpen)}
                className={`p-2.5 rounded-xl transition-all border shadow-xs flex items-center gap-2 cursor-pointer ${isCalendarOpen
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-600 border-slate-200/90 hover:bg-slate-50 hover:border-rose-200'
                  }`}
                title="Select Date Window"
              >
                <Calendar size={16} className={isCalendarOpen ? 'text-white' : 'text-slate-500'} />
              </button>

              {isCalendarOpen && (
                <div className="absolute right-0 top-full mt-2 w-64 bg-white border border-slate-100 rounded-xl shadow-lg p-4 z-40 animate-in fade-in zoom-in-95 duration-200">
                  <div className="flex items-center justify-between pb-3 border-b border-slate-50 mb-3">
                    <span className="text-xs font-semibold text-slate-900 uppercase tracking-wider">Date Window</span>
                    <span className="text-xs font-semibold text-slate-400">{timeRange}</span>
                  </div>
                  <div className="space-y-1">
                    {[
                      { id: '7D' as const, label: 'Past 7 Days', desc: 'Detailed daily pulse' },
                      { id: '14D' as const, label: 'Past 14 Days', desc: 'Bi-weekly trajectory' },
                      { id: '30D' as const, label: 'Past 30 Days', desc: 'Monthly hiring cycle' }
                    ].map(opt => (
                      <button
                        key={opt.id}
                        onClick={() => {
                          setTimeRange(opt.id);
                          setIsCalendarOpen(false);
                          setSelectedDay(null);
                        }}
                        className={`w-full text-left px-3 py-2.5 rounded-xl text-xs flex items-center justify-between transition-colors cursor-pointer ${timeRange === opt.id
                            ? 'bg-red-50 text-[#D10043] font-semibold'
                            : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                          }`}
                      >
                        <div>
                          <div className="font-semibold">{opt.label}</div>
                          <div className="text-xs text-slate-400">{opt.desc}</div>
                        </div>
                        {timeRange === opt.id && <Check size={14} className="text-[#D10043]" />}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* More Options Dropdown Button */}
            <div className="relative" ref={menuRef}>
              <button
                onClick={() => setIsMenuOpen(!isMenuOpen)}
                className={`p-2.5 rounded-xl transition-all border shadow-xs cursor-pointer ${isMenuOpen
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-600 border-slate-200/90 hover:bg-slate-50 hover:border-rose-200'
                  }`}
                title="Chart Options"
              >
                <MoreHorizontal size={16} />
              </button>

              {isMenuOpen && (
                <div className="absolute right-0 top-full mt-2 w-56 bg-white border border-slate-100 rounded-xl shadow-lg p-2 z-40 animate-in fade-in zoom-in-95 duration-200">
                  <button
                    onClick={handleRefresh}
                    disabled={isRefreshing}
                    className="w-full text-left px-3 py-2.5 rounded-lg text-xs font-semibold text-slate-700 hover:bg-slate-50 hover:text-slate-900 flex items-center gap-2.5 transition-colors cursor-pointer"
                  >
                    <RefreshCw size={14} className={`text-slate-400 ${isRefreshing ? 'animate-spin text-[#D10043]' : ''}`} />
                    <span>Sync Live Data</span>
                  </button>

                  <button
                    onClick={handleExport}
                    className="w-full text-left px-3 py-2.5 rounded-lg text-xs font-semibold text-slate-700 hover:bg-slate-50 hover:text-slate-900 flex items-center gap-2.5 transition-colors cursor-pointer"
                  >
                    <Download size={14} className="text-slate-400" />
                    <span>Export CSV Dataset</span>
                  </button>

                  <div className="h-px bg-slate-100 my-1" />

                  <button
                    onClick={() => {
                      setShowGrid(!showGrid);
                      setIsMenuOpen(false);
                    }}
                    className="w-full text-left px-3 py-2.5 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-50 hover:text-slate-900 flex items-center justify-between transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5">
                      <Layers size={14} className="text-slate-400" />
                      Gridlines
                    </span>
                    <span className="text-xs font-semibold text-slate-400 uppercase">{showGrid ? 'On' : 'Off'}</span>
                  </button>

                  <button
                    onClick={() => {
                      setChartView(chartView === 'bar' ? 'area' : 'bar');
                      setIsMenuOpen(false);
                    }}
                    className="w-full text-left px-3 py-2.5 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-50 hover:text-slate-900 flex items-center gap-2.5 transition-colors cursor-pointer"
                  >
                    {chartView === 'bar' ? <Activity size={14} className="text-slate-400" /> : <BarChart3 size={14} className="text-slate-400" />}
                    <span>Switch to {chartView === 'bar' ? 'Area Curve' : 'Bar Columns'}</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Detailed Metrics Overview Ribbon — 4 columns on desktop, zero truncation */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 p-4 sm:p-5 bg-slate-50 rounded-xl border border-slate-200/70 mb-6 sm:mb-8 relative z-10">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-rose-100/70 text-[#D10043] flex items-center justify-center shrink-0">
              <Zap size={17} />
            </div>
            <div>
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider leading-snug">Period Peak</p>
              <p className="text-sm sm:text-base font-semibold text-slate-900 leading-snug mt-0.5 tabular-nums">
                {maxApps} <span className="text-xs text-slate-500 font-semibold">{maxApps === 1 ? 'Application' : 'Applications'}</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-100/70 text-blue-600 flex items-center justify-center shrink-0">
              <TrendingUp size={17} />
            </div>
            <div>
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider leading-snug">Daily Average</p>
              <p className="text-sm sm:text-base font-semibold text-slate-900 leading-snug mt-0.5 tabular-nums">
                {dailyAverage} <span className="text-xs text-slate-500 font-semibold">per day</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-purple-100/70 text-purple-600 flex items-center justify-center shrink-0">
              <Briefcase size={17} />
            </div>
            <div>
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider leading-snug">Window Total</p>
              <p className="text-sm sm:text-base font-semibold text-slate-900 leading-snug mt-0.5 tabular-nums">
                {totalAppsInPeriod} <span className="text-xs text-slate-500 font-semibold">Total</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-100/70 text-emerald-600 flex items-center justify-center shrink-0">
              <Activity size={17} />
            </div>
            <div>
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider leading-snug">Best Day</p>
              <p className="text-sm sm:text-base font-semibold text-slate-900 leading-snug mt-0.5">
                {peakDay ? peakDay.date : 'No data yet'}
              </p>
            </div>
          </div>
        </div>

        {/* Selected Day Inspector Ribbon (if user clicks a bar/point) */}
        {selectedDay && (
          <div className="mb-6 p-4 rounded-xl bg-slate-900 text-white flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 animate-in fade-in slide-in-from-top-2 duration-200 relative z-20">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-white/10 flex items-center justify-center text-[#ff4d7d]">
                <Calendar size={18} />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-white">{selectedDay.fullDate || selectedDay.date}</span>
                  <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-white/10 text-slate-300">
                    {selectedDay.day}
                  </span>
                  {selectedDay.isPeak && (
                    <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-[#D10043] text-white uppercase tracking-wider">
                      Peak Day
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-300 mt-0.5">
                  <strong className="text-white font-semibold">{selectedDay.applications}</strong> application{selectedDay.applications === 1 ? '' : 's'} recorded ({selectedDay.percentageOfTotal}% of window)
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 self-end sm:self-center">
              <button
                onClick={() => navigate('/hr/screeningportal')}
                className="px-4 py-2 bg-[#D10043] hover:bg-[#b00038] text-white text-xs font-semibold rounded-xl transition-all flex items-center gap-1.5 shadow-sm shadow-rose-900/30 cursor-pointer"
              >
                <span>Filter Candidates</span>
                <ChevronRight size={14} />
              </button>
              <button
                onClick={() => setSelectedDay(null)}
                className="p-2 bg-white/10 hover:bg-white/20 text-slate-300 hover:text-white rounded-xl transition-colors cursor-pointer"
                title="Dismiss"
              >
                <X size={14} />
              </button>
            </div>
          </div>
        )}

        {/* 2. Interactive Chart Canvas */}
        <div className="overflow-x-auto scrollbar-hide pb-2 -mx-2 px-2 relative z-10">
          {timeRange !== '7D' && (
            <div className="sm:hidden flex items-center justify-between text-xs text-slate-500 font-semibold mb-1 px-1">
              <span>Volume Trend ({timeRange})</span>
              <span>Scroll chart →</span>
            </div>
          )}

          <div className={`${timeRange === '7D'
              ? 'w-full min-w-0'
              : timeRange === '14D'
                ? 'min-w-[480px] sm:min-w-[600px]'
                : 'min-w-[660px] sm:min-w-[820px]'
            } h-[260px] sm:h-[300px] relative mt-2 sm:mt-4 flex`}>

            {/* Sticky Y-Axis Labels (Always pinned on left even when scrolling) */}
            <div className="w-8 sm:w-10 h-full flex flex-col justify-between text-xs sm:text-xs text-slate-500 font-semibold tracking-widest py-1 pr-2 shrink-0 sticky left-0 bg-white/95 backdrop-blur-xs z-20 pb-9 border-r border-slate-100">
              <span>{displayMax}</span>
              <span>{label75}</span>
              <span>{label50}</span>
              <span>{label25}</span>
              <span className="text-slate-300">0</span>
            </div>

            {/* Main Visual Chart Area */}
            <div className="flex-1 h-full min-w-0 relative flex flex-col pl-2 sm:pl-3">
              {/* Optional Gridlines */}
              {showGrid && (
                <div className="absolute inset-0 pb-9 flex flex-col justify-between w-full pointer-events-none">
                  {[1, 2, 3, 4, 5].map((i) => (
                    <div key={i} className="border-t border-slate-100 w-full h-px relative" />
                  ))}
                </div>
              )}

              {/* A. Bar Chart Visualization Mode */}
              {chartView === 'bar' && (
                <div className="w-full h-full flex flex-col justify-between relative">
                  {/* Bars Container */}
                  <div className="w-full flex-1 flex items-end justify-between relative px-1 pb-1 border-b border-slate-100">
                    {chartData.map((item, index) => {
                      const isSelected = selectedDay?.date === item.date;
                      const isHovered = hoveredDay?.date === item.date;

                      return (
                        <div
                          key={index}
                          className="flex flex-col items-center group h-full justify-end relative"
                          style={{ width: `${Math.max(100 / chartData.length - (timeRange === '7D' ? 3 : 1.5), 2)}%` }}
                          onMouseEnter={() => setHoveredDay(item)}
                          onMouseLeave={() => setHoveredDay(null)}
                          onClick={() => handleDayClick(item)}
                        >
                          {/* Detailed Tooltip on Hover */}
                          <div
                            className={`absolute -top-24 left-1/2 -translate-x-1/2 bg-slate-900 text-white p-3 rounded-xl transition-all duration-200 pointer-events-none shadow-lg z-30 min-w-[140px] ${isHovered ? 'opacity-100 -translate-y-2 scale-100' : 'opacity-0 scale-95 pointer-events-none'
                              }`}
                          >
                            <div className="flex justify-between items-center mb-1">
                              <span className="text-xs text-slate-400 font-semibold uppercase">{item.day}, {item.date}</span>
                              <span className={`text-xs font-semibold px-1.5 py-0.5 rounded ${item.growth.startsWith('+') ? 'text-emerald-400 bg-emerald-500/20' : 'text-red-400 bg-red-500/20'
                                }`}>
                                {item.growth}
                              </span>
                            </div>
                            <div className="text-sm font-semibold text-white">{item.applications} Applications</div>
                            <div className="text-xs text-slate-400 mt-0.5 font-medium">
                              {item.percentageOfTotal}% of window
                            </div>
                            <div className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 w-3 h-3 bg-slate-900 rotate-45" />
                          </div>

                          {/* Clickable Column Bar */}
                          <div className="w-full flex flex-col items-center h-full justify-end cursor-pointer">
                            {item.isPeak && (
                              <div className="absolute top-0 flex flex-col items-center">
                                <span className="text-xs font-semibold text-[#D10043] uppercase tracking-tighter bg-rose-50 px-1.5 py-0.5 rounded-full mb-1 border border-rose-100 shadow-2xs">
                                  Peak
                                </span>
                                <div className="w-px h-full bg-gradient-to-b from-[#D10043] to-transparent border-dashed border-l border-rose-300 opacity-60" />
                              </div>
                            )}

                            <div
                              className={`w-full max-w-[28px] sm:max-w-[40px] rounded-t-[10px] sm:rounded-t-[14px] transition-all duration-500 ease-out relative ${isSelected
                                  ? 'bg-gradient-to-t from-slate-900 to-slate-700 ring-4 ring-slate-300 shadow-sm'
                                  : item.isPeak
                                    ? 'bg-gradient-to-t from-[#D10043] to-[#ff4d7d] shadow-[0_4px_20px_rgba(214,0,65,0.25)]'
                                    : 'bg-gradient-to-t from-slate-100 to-slate-200 group-hover:from-rose-100 group-hover:to-[#D10043] group-hover:shadow-[0_4px_20px_rgba(214,0,65,0.2)]'
                                }`}
                              style={{ height: item.height }}
                            >
                              {/* Glossy top cap */}
                              <div className="absolute inset-x-0 top-0 h-1/3 bg-white/20 rounded-t-[10px] sm:rounded-t-[14px]" />
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Dedicated X-Axis Date / Day Labels in Document Flow */}
                  <div className="h-9 w-full flex items-center justify-between px-1 pt-1 shrink-0">
                    {chartData.map((item, index) => {
                      const isSelected = selectedDay?.date === item.date;
                      const showLabel =
                        timeRange === '7D' ||
                        (timeRange === '14D' && (index % 2 === 0 || index === chartData.length - 1)) ||
                        (timeRange === '30D' && (index % 5 === 0 || index === chartData.length - 1));

                      return (
                        <div
                          key={index}
                          onClick={() => handleDayClick(item)}
                          className={`flex flex-col items-center justify-center text-center cursor-pointer transition-colors ${showLabel ? 'visible' : 'invisible'
                            }`}
                          style={{ width: `${Math.max(100 / chartData.length - (timeRange === '7D' ? 3 : 1.5), 2)}%` }}
                        >
                          <span className={`text-xs sm:text-xs font-semibold tracking-tight leading-none ${isSelected ? 'text-[#D10043]' : 'text-slate-900 group-hover:text-[#D10043]'
                            }`}>
                            {item.day}
                          </span>
                          <span className="text-xs sm:text-xs text-slate-500 font-semibold leading-none mt-0.5 whitespace-nowrap">
                            {item.date.split(' ')[1] || item.date}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* B. Area / Line Curve Visualization Mode */}
              {chartView === 'area' && (
                <div className="w-full h-full flex flex-col justify-between relative">
                  {/* Curve Drawing Area */}
                  <div className="w-full flex-1 relative border-b border-slate-100 pb-1">
                    <svg viewBox="0 0 800 240" preserveAspectRatio="none" className="w-full h-full overflow-visible">
                      <defs>
                        <linearGradient id="trendGradient" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#D10043" stopOpacity="0.35" />
                          <stop offset="100%" stopColor="#D10043" stopOpacity="0.0" />
                        </linearGradient>
                      </defs>

                      {/* Gradient Area Fill */}
                      <path d={areaSvgData.area} fill="url(#trendGradient)" />

                      {/* Main Stroke Curve */}
                      <path
                        d={areaSvgData.path}
                        fill="none"
                        stroke="#D10043"
                        strokeWidth="3.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />

                      {/* Vertical Guideline on Hover */}
                      {hoveredAreaPt && (
                        <line
                          x1={hoveredAreaPt.x}
                          y1={0}
                          x2={hoveredAreaPt.x}
                          y2={240}
                          stroke="#D10043"
                          strokeWidth="1.5"
                          strokeDasharray="4 4"
                          strokeOpacity="0.45"
                          className="pointer-events-none"
                        />
                      )}

                      {/* Nodes on each day */}
                      {areaSvgData.points.map((pt: any, idx: number) => {
                        const isSelected = selectedDay?.date === pt.data.date;
                        const isHovered = hoveredDay?.date === pt.data.date;
                        const isPeak = pt.data.isPeak;

                        return (
                          <g
                            key={idx}
                            className="cursor-pointer"
                            onMouseEnter={() => setHoveredDay(pt.data)}
                            onMouseLeave={() => setHoveredDay(null)}
                            onClick={() => handleDayClick(pt.data)}
                          >
                            {/* 1. Invisible wide hit area (radius 22) - static anchor prevents flicker & mouse jitter */}
                            <circle
                              cx={pt.x}
                              cy={pt.y}
                              r={22}
                              fill="transparent"
                              className="cursor-pointer"
                            />

                            {/* 2. Soft halo ring for hovered / selected state */}
                            {(isHovered || isSelected) && (
                              <circle
                                cx={pt.x}
                                cy={pt.y}
                                r={isSelected ? 14 : 11}
                                fill="#D10043"
                                fillOpacity={isSelected ? 0.35 : 0.2}
                                className="pointer-events-none transition-all duration-200"
                              />
                            )}

                            {/* 3. Visual Node Dot - controlled via SVG radius, no CSS scale jitter */}
                            <circle
                              cx={pt.x}
                              cy={pt.y}
                              r={isSelected ? 7.5 : isHovered ? 6.5 : isPeak ? 6 : 4.5}
                              fill={isHovered || isPeak ? '#D10043' : '#ffffff'}
                              stroke={isHovered || isPeak ? '#ffffff' : '#D10043'}
                              strokeWidth={isHovered || isSelected ? 3 : 2}
                              className="pointer-events-none transition-all duration-150"
                            />
                          </g>
                        );
                      })}
                    </svg>

                    {/* Floating Detailed Tooltip on Hover in Area Mode */}
                    {hoveredAreaPt && (
                      <div
                        className="absolute pointer-events-none z-30 transition-all duration-150 ease-out"
                        style={{
                          left: `${(hoveredAreaPt.x / 800) * 100}%`,
                          top: `${(hoveredAreaPt.y / 240) * 100}%`,
                          transform: `translate(${(hoveredAreaPt.x / 800) < 0.12 ? '0%' : (hoveredAreaPt.x / 800) > 0.88 ? '-100%' : '-50%'
                            }, ${hoveredAreaPt.y < 70 ? '16px' : 'calc(-100% - 14px)'})`
                        }}
                      >
                        <div className="bg-slate-900 text-white p-3 rounded-xl shadow-lg min-w-[140px] relative">
                          <div className="flex justify-between items-center gap-2 mb-1">
                            <span className="text-xs text-slate-400 font-semibold uppercase whitespace-nowrap">
                              {hoveredAreaPt.data.day}, {hoveredAreaPt.data.date}
                            </span>
                            <span className={`text-xs font-semibold px-1.5 py-0.5 rounded ${hoveredAreaPt.data.growth.startsWith('+') ? 'text-emerald-400 bg-emerald-500/20' : 'text-red-400 bg-red-500/20'
                              }`}>
                              {hoveredAreaPt.data.growth}
                            </span>
                          </div>
                          <div className="text-sm font-semibold text-white">{hoveredAreaPt.data.applications} Applications</div>
                          <div className="text-xs text-slate-400 mt-0.5 font-medium">
                            {hoveredAreaPt.data.percentageOfTotal}% of window
                          </div>
                          {/* Tooltip triangle arrow */}
                          <div
                            className={`absolute w-3 h-3 bg-slate-900 ${hoveredAreaPt.y < 70 ? '-top-1.5' : '-bottom-1.5'
                              }`}
                            style={{
                              left: (hoveredAreaPt.x / 800) < 0.12 ? '20px' : (hoveredAreaPt.x / 800) > 0.88 ? 'calc(100% - 20px)' : '50%',
                              transform: 'translateX(-50%) rotate(45deg)'
                            }}
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Dedicated X-Axis Labels beneath area curve */}
                  <div className="h-9 w-full flex items-center justify-between px-1 pt-1 shrink-0">
                    {chartData.map((item, idx) => {
                      const isSelected = selectedDay?.date === item.date;
                      const isHovered = hoveredDay?.date === item.date;
                      const showLabel =
                        timeRange === '7D' ||
                        (timeRange === '14D' && (idx % 2 === 0 || idx === chartData.length - 1)) ||
                        (timeRange === '30D' && (idx % 5 === 0 || idx === chartData.length - 1));

                      return (
                        <div
                          key={idx}
                          onClick={() => handleDayClick(item)}
                          onMouseEnter={() => setHoveredDay(item)}
                          onMouseLeave={() => setHoveredDay(null)}
                          className={`flex flex-col items-center justify-center text-center cursor-pointer transition-colors ${showLabel ? 'visible' : 'invisible'
                            }`}
                        >
                          <span className={`text-xs sm:text-xs font-semibold leading-none ${isSelected || isHovered ? 'text-[#D10043]' : 'text-slate-900 hover:text-[#D10043]'
                            }`}>
                            {item.day}
                          </span>
                          <span className="text-xs sm:text-xs text-slate-500 font-semibold leading-none mt-0.5 whitespace-nowrap">
                            {item.date.split(' ')[1] || item.date}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Footer Meta Details */}
        <div className="mt-6 sm:mt-8 flex flex-wrap items-center justify-between gap-3 pt-4 sm:pt-6 border-t border-slate-100 relative z-10 text-xs">
          <div className="flex items-center gap-3 sm:gap-4 flex-wrap">
            <div className="flex items-center gap-1.5 sm:gap-2">
              <div className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full bg-gradient-to-br from-rose-400 to-[#D10043]" />
              <span className="text-slate-600 font-semibold text-xs">Submissions</span>
            </div>
            <div className="flex items-center gap-1.5 sm:gap-2">
              <div className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full bg-slate-900" />
              <span className="text-slate-500 font-semibold text-xs">Selected Day</span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 text-slate-500 font-semibold text-xs">
            <Calendar size={13} className="text-slate-500" />
            <span>Updated: Live sync</span>
          </div>
        </div>
      </section>

      {/* Row 5 (Solo Full-Width Row): Fast-Track Top Matches / Dynamic Hiring Intelligence */}
      <section
        aria-label={recommendation.title}
        className="bg-white border border-slate-200/80 rounded-2xl p-5 sm:p-6 text-slate-900 shadow-[0_1px_3px_rgba(15,23,42,0.04)] relative overflow-hidden"
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          {/* Left: Badge, Title, and Readable Insight Narrative */}
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-3 mb-3 flex-wrap">
              <div className="bg-rose-50 border border-rose-100 w-10 h-10 rounded-xl flex items-center justify-center shrink-0">
                <Sparkles size={18} className="text-[#D10043]" />
              </div>
              <span className="text-xs font-semibold uppercase tracking-wider px-3 py-1 rounded-full bg-rose-50 text-[#D10043] border border-rose-100 whitespace-nowrap">
                {recommendation.badge}
              </span>
            </div>

            <h3 className="text-lg sm:text-xl font-semibold tracking-tight text-slate-900 mb-2 leading-snug">
              {recommendation.title}
            </h3>

            <p className="text-slate-600 text-xs sm:text-sm font-medium leading-relaxed max-w-3xl">
              {recommendation.description}
            </p>
          </div>

          {/* Right: Readable KPI Chips + Full-Label Action CTA */}
          <div className="flex flex-col gap-3.5 lg:w-[440px] shrink-0">
            <div className="grid grid-cols-3 gap-2.5">
              <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-3 text-center">
                <span className="text-xs uppercase font-semibold tracking-wider text-slate-500 block mb-1 leading-snug">
                  Queue
                </span>
                <span className="text-base sm:text-lg font-bold text-slate-900 tabular-nums">
                  {pendingCount}
                </span>
              </div>
              <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-3 text-center">
                <span className="text-xs uppercase font-semibold tracking-wider text-slate-500 block mb-1 leading-snug">
                  Avg Score
                </span>
                <span className="text-base sm:text-lg font-bold text-slate-900 tabular-nums">
                  {totalBackendApps > 0 ? `${averageScore}%` : 'N/A'}
                </span>
              </div>
              <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-3 text-center">
                <span className="text-xs uppercase font-semibold tracking-wider text-slate-500 block mb-1 leading-snug">
                  Top Match
                </span>
                <span className="text-base sm:text-lg font-bold text-slate-900 tabular-nums">
                  {topMatchScore > 0 ? `${topMatchScore}%` : 'N/A'}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => navigate(recommendation.targetUrl)}
              className="w-full bg-[#D10043] hover:bg-[#b00038] text-white py-3 px-5 rounded-xl font-semibold text-xs sm:text-sm tracking-wide flex items-center justify-center gap-2 transition-all active:scale-95 group text-center leading-snug cursor-pointer shadow-xs"
            >
              <span>{recommendation.buttonLabel}</span>
              <ChevronRight size={16} className="group-hover:translate-x-1 transition-transform shrink-0" />
            </button>
          </div>
        </div>
      </section>

      {/* Row 6 (Single Shared Row): Applicants per Position & Skills Distribution side-by-side */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
        <MetricBreakdownCard
          testId="applicants-per-position-card"
          icon={<Briefcase size={17} className="text-[#D10043] shrink-0" />}
          title="Applicants per Position"
          subtitle={
            <>
              {totalBackendApps} total applications • Overall Average Score:{' '}
              <strong className="text-slate-900">{averageScore}%</strong>
            </>
          }
          badgeText={`${positionData.length} Roles`}
          badgeClassName="bg-rose-50 text-[#D10043] border-rose-100"
          emptyText="No position application data yet."
          items={positionData}
          renderValue={(pos) => (
            <>
              {pos.value} applicant{pos.value === 1 ? '' : 's'}{' '}
              <span className="text-slate-500 font-semibold">
                ({pos.percentage}
                {pos.avg_score !== undefined ? ` • Avg ${pos.avg_score}%` : ''})
              </span>
            </>
          )}
        />

        <MetricBreakdownCard
          testId="skills-distribution-card"
          icon={<Layers size={17} className="text-blue-600 shrink-0" />}
          title="Skills Distribution"
          subtitle={`Applicant count per extracted competency across ${totalBackendApps} submissions`}
          badgeText={`${skillsData.length} Skills`}
          badgeClassName="bg-blue-50 text-blue-700 border-blue-100"
          emptyText="No extracted skill records yet."
          items={skillsData}
          initialLimit={25}
          renderValue={(skill) => (
            <>
              {skill.value} <span className="text-slate-500 font-semibold">({skill.percentage})</span>
            </>
          )}
        />
      </div>
    </div>
  );
};

export default ApplicationTrends;
