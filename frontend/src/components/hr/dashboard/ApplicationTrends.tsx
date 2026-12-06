import React, { useState, useRef, useEffect, useMemo } from 'react';
import { useNavigate } from '@/utils/navigation';
import {
  Activity,
  BarChart3,
  Briefcase,
  Calendar,
  Check,
  ChevronRight,
  Download,
  FileText,
  Info,
  Layers,
  MoreHorizontal,
  PieChart as PieIcon,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Sparkles,
  TrendingUp,
  X,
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

interface TrendPoint {
  day: string;
  date: string;
  fullDate: string;
  iso?: string;
  applications: number;
  growth: string;
  growthTone: 'positive' | 'negative' | 'neutral';
  isPeak: boolean;
  percentageOfTotal: number;
  breakdown: {
    pending: number;
    reviewed: number;
    accepted: number;
    rejected: number;
  };
}

interface DonutSegment {
  key: string;
  label: string;
  value: number;
  percentage: string;
  color: string;
  share: number;
  statusKey?: string;
  isOther?: boolean;
}

/**
 * Compute a mathematically clean 4-interval Y-axis scale so gridline ticks are
 * strictly unique integers and bars/points map proportionally to the exact axis.
 */
function computeNiceYAxis(maxValue: number): { yMax: number; ticks: number[] } {
  if (maxValue <= 0) {
    return { yMax: 4, ticks: [4, 3, 2, 1, 0] };
  }
  if (maxValue <= 4) {
    return { yMax: 4, ticks: [4, 3, 2, 1, 0] };
  }

  const rawStep = maxValue / 4;
  const magnitude = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const normalized = rawStep / magnitude;
  let niceNormalized: number;
  if (normalized <= 1) niceNormalized = 1;
  else if (normalized <= 1.5) niceNormalized = 1.5;
  else if (normalized <= 2) niceNormalized = 2;
  else if (normalized <= 2.5) niceNormalized = 2.5;
  else if (normalized <= 3) niceNormalized = 3;
  else if (normalized <= 4) niceNormalized = 4;
  else if (normalized <= 5) niceNormalized = 5;
  else if (normalized <= 6) niceNormalized = 6;
  else if (normalized <= 8) niceNormalized = 8;
  else niceNormalized = 10;

  const step = Math.max(1, Math.ceil(niceNormalized * magnitude));
  const yMax = step * 4;
  return {
    yMax,
    ticks: [yMax, step * 3, step * 2, step, 0],
  };
}

/**
 * Generate a monotone cubic spline (Fritsch-Carlson) SVG path that stays strictly
 * bounded within the data range (never overshoots below 0 or above peak spikes).
 */
function buildMonotoneSplinePath(points: { x: number; y: number }[], maxY: number): string {
  const n = points.length;
  if (n === 0) return '';
  if (n === 1) return `M ${points[0].x} ${points[0].y}`;

  const dx: number[] = [];
  const dy: number[] = [];
  const slopes: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const dxi = points[i + 1].x - points[i].x || 1;
    const dyi = points[i + 1].y - points[i].y;
    dx.push(dxi);
    dy.push(dyi);
    slopes.push(dyi / dxi);
  }

  const tangents: number[] = new Array(n).fill(0);
  tangents[0] = slopes[0];
  tangents[n - 1] = slopes[n - 2];

  for (let i = 1; i < n - 1; i++) {
    if (slopes[i - 1] * slopes[i] <= 0) {
      tangents[i] = 0;
    } else {
      tangents[i] = (slopes[i - 1] + slopes[i]) / 2;
    }
  }

  // Clamp tangents to preserve monotonicity
  for (let i = 0; i < n - 1; i++) {
    if (slopes[i] === 0) {
      tangents[i] = 0;
      tangents[i + 1] = 0;
    } else {
      const alpha = tangents[i] / slopes[i];
      const beta = tangents[i + 1] / slopes[i];
      const mag = alpha * alpha + beta * beta;
      if (mag > 9) {
        const tau = 3 / Math.sqrt(mag);
        tangents[i] = tau * alpha * slopes[i];
        tangents[i + 1] = tau * beta * slopes[i];
      }
    }
  }

  const clampY = (y: number) => Math.max(0, Math.min(maxY, y));
  let path = `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i];
    const cp1x = points[i].x + h / 3;
    const cp1y = clampY(points[i].y + (tangents[i] * h) / 3);
    const cp2x = points[i + 1].x - h / 3;
    const cp2y = clampY(points[i + 1].y - (tangents[i + 1] * h) / 3);
    path += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${points[i + 1].x.toFixed(2)} ${points[i + 1].y.toFixed(2)}`;
  }
  return path;
}

interface BreakdownKpiItem {
  label: string;
  value: string | number;
  sublabel: string;
  valueClassName?: string;
  title?: string;
}

interface MetricBreakdownCardProps {
  testId: string;
  icon: React.ReactNode;
  iconContainerClassName: string;
  title: string;
  subtitle: React.ReactNode;
  badgeText: string;
  badgeClassName: string;
  emptyText: string;
  searchPlaceholder: string;
  itemNounSingular: string;
  itemNounPlural: string;
  columnLeftLabel: string;
  columnMidLabel: string;
  columnRightLabel: string;
  sortOptions: { id: string; label: string }[];
  sortItems: (items: any[], sortId: string) => any[];
  kpis: BreakdownKpiItem[];
  items: any[];
  initialLimit?: number;
  accentRankClassName: string;
  renderMidBadge: (item: any) => React.ReactNode;
  renderRightValue: (item: any) => React.ReactNode;
  onItemClick?: (item: any) => void;
  onViewAllClick?: () => void;
}

const MetricBreakdownCard: React.FC<MetricBreakdownCardProps> = ({
  testId,
  icon,
  iconContainerClassName,
  title,
  subtitle,
  badgeText,
  badgeClassName,
  emptyText,
  searchPlaceholder,
  itemNounSingular,
  itemNounPlural,
  columnLeftLabel,
  columnMidLabel,
  columnRightLabel,
  sortOptions,
  sortItems,
  kpis,
  items,
  initialLimit = 8,
  accentRankClassName,
  renderMidBadge,
  renderRightValue,
  onItemClick,
  onViewAllClick,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState<string>(sortOptions[0]?.id || 'default');

  const processedItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = q
      ? items.filter((item) => String(item.label || '').toLowerCase().includes(q))
      : items;
    return sortItems(filtered, sortBy);
  }, [items, query, sortBy, sortItems]);

  const visibleItems =
    expanded || Boolean(query.trim()) || processedItems.length <= initialLimit
      ? processedItems
      : processedItems.slice(0, initialLimit);

  return (
    <section
      data-testid={testId}
      className="bg-white border border-slate-200/85 rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.04)] flex flex-col h-full overflow-hidden"
    >
      {/* Executive Card Header */}
      <div className="px-4 sm:px-6 py-4 sm:py-5 border-b border-slate-100 flex items-start justify-between gap-3.5">
        <div className="flex items-start gap-3 sm:gap-3.5 min-w-0">
          <div
            className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 mt-0.5 ${iconContainerClassName}`}
          >
            {icon}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h3 className="text-base sm:text-lg font-semibold text-slate-950 tracking-tight leading-snug">
                {title}
              </h3>
              <span
                className={`text-xs font-semibold px-2.5 py-0.5 rounded-full border shrink-0 whitespace-nowrap tabular-nums ${badgeClassName}`}
              >
                {badgeText}
              </span>
            </div>
            <p className="text-[13px] text-slate-500 mt-1 leading-relaxed">{subtitle}</p>
          </div>
        </div>
      </div>

      {/* 3-Column Executive KPI Summary Strip (stacks cleanly on mobile < sm) */}
      <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-100 bg-slate-50/60 border-b border-slate-100">
        {kpis.map((kpi) => (
          <div key={kpi.label} className="px-4 sm:px-5 py-3 sm:py-3.5 min-w-0">
            <p className="text-xs font-medium text-slate-500 sm:truncate">{kpi.label}</p>
            <p
              title={kpi.title ?? String(kpi.value)}
              className={`text-sm sm:text-base font-bold tracking-tight leading-snug mt-1 sm:truncate break-words tabular-nums ${
                kpi.valueClassName || 'text-slate-950'
              }`}
            >
              {kpi.value}
            </p>
            <p className="text-[11.5px] font-medium text-slate-500 mt-0.5 sm:truncate tabular-nums">
              {kpi.sublabel}
            </p>
          </div>
        ))}
      </div>

      {/* Inline Search & Sort Toolbar */}
      <div className="px-4 sm:px-6 py-3.5 border-b border-slate-100 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="relative flex-1 min-w-0">
          <Search
            size={14}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
          />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
            className="w-full h-9 pl-9 pr-8 rounded-xl bg-slate-50/75 hover:bg-slate-50 focus:bg-white border border-slate-200/90 text-xs sm:text-[13px] text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[#D10043] focus:ring-3 focus:ring-[#D10043]/10 transition-all"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label={`Clear ${title} search`}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <X size={13} />
            </button>
          )}
        </div>

        <div
          role="tablist"
          aria-label={`Sort ${title}`}
          className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100/90 border border-slate-200/75 rounded-lg shrink-0 self-start sm:self-auto"
        >
          {sortOptions.map((opt) => {
            const isActive = sortBy === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setSortBy(opt.id)}
                className={`px-2.5 py-1 rounded-md text-xs transition-all cursor-pointer whitespace-nowrap ${
                  isActive
                    ? 'bg-white text-slate-950 font-semibold shadow-2xs ring-1 ring-slate-200/80'
                    : 'text-slate-600 font-medium hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Structured Ranked Breakdown List */}
      <div className="px-4 sm:px-6 pt-3.5 pb-4 flex-1 flex flex-col">
        {items.length === 0 ? (
          <div className="py-12 text-center flex flex-col items-center justify-center flex-1">
            <p className="text-sm text-slate-500 font-medium">{emptyText}</p>
          </div>
        ) : processedItems.length === 0 ? (
          <div className="py-12 text-center flex flex-col items-center justify-center flex-1">
            <p className="text-sm text-slate-700 font-semibold">No matching {itemNounPlural}</p>
            <p className="text-xs text-slate-500 mt-1">No results match "{query}".</p>
            <button
              type="button"
              onClick={() => setQuery('')}
              className="mt-3 text-xs font-semibold text-[#D10043] hover:underline cursor-pointer"
            >
              Clear search
            </button>
          </div>
        ) : (
          <>
            {/* Column Header Row (sm+ table alignment) */}
            <div className="hidden sm:flex items-center justify-between gap-3 px-2.5 pb-2.5 mb-1.5 border-b border-slate-100 text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-400 select-none">
              <span className="min-w-0">{columnLeftLabel}</span>
              <div className="flex items-center gap-3 shrink-0">
                <span className="w-[82px] text-right">{columnMidLabel}</span>
                <span className="w-[74px] text-right">{columnRightLabel}</span>
                <span className="w-3.5" aria-hidden="true" />
              </div>
            </div>

            {/* Rows */}
            <div className="space-y-1.5 max-h-[360px] overflow-y-auto pr-1 flex-1">
              {visibleItems.map((item: any, idx: number) => {
                const rank = idx + 1;
                const pctNumeric = Math.max(0, Math.min(100, parseFloat(String(item.percentage || '0')) || 0));

                return (
                  <button
                    key={`${item.label}-${idx}`}
                    type="button"
                    onClick={onItemClick ? () => onItemClick(item) : undefined}
                    className={`w-full text-left rounded-xl px-2.5 py-2.5 border border-transparent transition-all group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D10043]/30 ${
                      onItemClick
                        ? 'hover:bg-slate-50/90 hover:border-slate-200/80 cursor-pointer'
                        : ''
                    }`}
                    title={onItemClick ? `Filter Screening Portal by ${item.label}` : item.label}
                  >
                    <div className="flex items-start sm:items-center justify-between gap-2.5 sm:gap-3">
                      <div className="flex items-start sm:items-center gap-2.5 min-w-0 flex-1">
                        <span
                          className={`w-6 h-6 rounded-lg text-[11px] font-bold tabular-nums flex items-center justify-center shrink-0 border ${
                            rank <= 3
                              ? accentRankClassName
                              : 'bg-slate-50 text-slate-500 border-slate-200/80'
                          }`}
                        >
                          {rank}
                        </span>
                        <span
                          title={item.label}
                          className={`text-[13.5px] font-semibold text-slate-900 leading-snug break-words sm:truncate ${
                            onItemClick ? 'group-hover:text-[#D10043] transition-colors' : ''
                          }`}
                        >
                          {item.label}
                        </span>
                      </div>

                      {/* Desktop aligned right columns (sm+) */}
                      <div className="hidden sm:flex items-center gap-3 shrink-0">
                        <div className="w-[82px] flex justify-end">{renderMidBadge(item)}</div>
                        <div className="w-[74px] text-right tabular-nums whitespace-nowrap">
                          {renderRightValue(item)}
                        </div>
                        <ChevronRight
                          size={14}
                          className={`text-slate-300 transition-all shrink-0 ${
                            onItemClick
                              ? 'group-hover:text-[#D10043] group-hover:translate-x-0.5'
                              : 'opacity-0'
                          }`}
                        />
                      </div>

                      {/* Mobile chevron */}
                      <ChevronRight
                        size={14}
                        className={`sm:hidden text-slate-300 mt-1 shrink-0 ${
                          onItemClick ? 'group-hover:text-[#D10043]' : 'opacity-0'
                        }`}
                      />
                    </div>

                    {/* Mobile metrics row (clean, zero overlap) */}
                    <div className="flex sm:hidden items-center justify-between gap-2 pl-[34px] mt-1.5">
                      <div>{renderMidBadge(item)}</div>
                      <div className="tabular-nums whitespace-nowrap">{renderRightValue(item)}</div>
                    </div>

                    {/* Indented Proportional Progress Track aligned under label */}
                    <div className="pl-[34px] pr-1 sm:pr-6 mt-2">
                      <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all duration-700 ease-out"
                          style={{ width: `${pctNumeric}%`, backgroundColor: item.color }}
                        />
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Grounded Footer */}
      <div className="px-4 sm:px-6 py-3.5 border-t border-slate-100 bg-slate-50/50 flex flex-wrap items-center justify-between gap-2.5 text-xs text-slate-500">
        <div className="flex items-center gap-2.5 flex-wrap">
          <span className="font-medium tabular-nums">
            Showing <strong className="font-semibold text-slate-900">{visibleItems.length}</strong> of{' '}
            <strong className="font-semibold text-slate-900">{processedItems.length}</strong>{' '}
            {processedItems.length === 1 ? itemNounSingular : itemNounPlural}
          </span>
          {!query.trim() && processedItems.length > initialLimit && (
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              className="text-xs font-semibold text-slate-700 hover:text-[#D10043] px-2 py-0.5 rounded-md bg-white border border-slate-200 hover:border-rose-200 transition-colors cursor-pointer"
            >
              {expanded ? `Show top ${initialLimit}` : `Show all ${processedItems.length}`}
            </button>
          )}
        </div>

        {onViewAllClick && (
          <button
            type="button"
            onClick={onViewAllClick}
            className="text-[#D10043] font-semibold hover:text-[#b00038] inline-flex items-center gap-1 shrink-0 cursor-pointer group"
          >
            <span>Open Screening</span>
            <ChevronRight size={14} className="transition-transform group-hover:translate-x-0.5" />
          </button>
        )}
      </div>
    </section>
  );
};

const POSITION_SORT_OPTIONS = [
  { id: 'volume', label: 'Volume' },
  { id: 'score', label: 'Avg Match' },
];

const SKILL_SORT_OPTIONS = [
  { id: 'frequency', label: 'Most Common' },
  { id: 'alpha', label: 'A–Z' },
];

function sortPositionItems(items: any[], sortId: string): any[] {
  const copy = [...items];
  if (sortId === 'score') {
    return copy.sort(
      (a, b) =>
        (Number(b.avg_score ?? 0) - Number(a.avg_score ?? 0)) ||
        (Number(b.value ?? 0) - Number(a.value ?? 0)) ||
        String(a.label || '').localeCompare(String(b.label || ''))
    );
  }
  return copy.sort(
    (a, b) =>
      (Number(b.value ?? 0) - Number(a.value ?? 0)) ||
      String(a.label || '').localeCompare(String(b.label || ''))
  );
}

function sortSkillItems(items: any[], sortId: string): any[] {
  const copy = [...items];
  if (sortId === 'alpha') {
    return copy.sort((a, b) => String(a.label || '').localeCompare(String(b.label || '')));
  }
  return copy.sort(
    (a, b) =>
      (Number(b.value ?? 0) - Number(a.value ?? 0)) ||
      String(a.label || '').localeCompare(String(b.label || ''))
  );
}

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

  // Interactive states
  const [timeRange, setTimeRange] = useState<'7D' | '14D' | '30D'>('7D');
  const [chartView, setChartView] = useState<'bar' | 'area'>('bar');
  const [showGrid, setShowGrid] = useState(true);
  const [showAverageLine, setShowAverageLine] = useState(true);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [selectedDay, setSelectedDay] = useState<TrendPoint | null>(null);
  const [hoveredDay, setHoveredDay] = useState<TrendPoint | null>(null);
  const [distributionTab, setDistributionTab] = useState<'position' | 'department' | 'skills' | 'status'>('position');
  const [hoveredDistKey, setHoveredDistKey] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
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
    const dates: { iso: string; day: string; label: string; fullDate: string }[] = [];

    for (let i = numDays - 1; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      const iso = d.toISOString().split('T')[0];
      const day = d.toLocaleDateString('en-US', { weekday: 'short' });
      const label = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      const fullDate = d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
      dates.push({ iso, day, label, fullDate });
    }

    const hasApps = Array.isArray(applications) && applications.length > 0;
    const dateCounts: Record<string, number> = {};
    const dateBreakdown: Record<string, { pending: number; reviewed: number; accepted: number; rejected: number }> = {};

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

    const totalFound = dates.reduce((sum, d) => sum + (dateCounts[d.iso] || 0), 0);

    let prevCount: number | null = null;
    let rawList: any[] = [];

    if (totalFound > 0 || hasApps) {
      rawList = dates.map((d) => {
        const count = dateCounts[d.iso] || 0;
        let growth = 'Baseline';
        let growthTone: 'positive' | 'negative' | 'neutral' = 'neutral';

        if (prevCount !== null) {
          if (prevCount > 0) {
            const diff = count - prevCount;
            const pct = Math.round((diff / prevCount) * 100);
            if (pct > 0) {
              growth = `+${pct}%`;
              growthTone = 'positive';
            } else if (pct < 0) {
              growth = `${pct}%`;
              growthTone = 'negative';
            } else {
              growth = '0%';
              growthTone = 'neutral';
            }
          } else if (count > 0) {
            growth = `+${count} new`;
            growthTone = 'positive';
          } else {
            growth = '0%';
            growthTone = 'neutral';
          }
        } else {
          growth = 'Start';
          growthTone = 'neutral';
        }
        prevCount = count;

        return {
          day: d.day,
          date: d.label,
          fullDate: d.fullDate,
          iso: d.iso,
          applications: count,
          growth,
          growthTone,
          breakdown: dateBreakdown[d.iso] || { pending: 0, reviewed: 0, accepted: 0, rejected: 0 },
        };
      });
    } else {
      const rawWeekly = data?.weekly_trends || [];
      if (rawWeekly.length > 0 && numDays === 7) {
        rawList = rawWeekly.map((w: any) => {
          const g = String(w.growth || '0%');
          return {
            ...w,
            fullDate: `${w.date}, ${new Date().getFullYear()}`,
            growth: g,
            growthTone: g.startsWith('+') && g !== '+0%' ? 'positive' : g.startsWith('-') ? 'negative' : 'neutral',
            breakdown: {
              pending: Math.ceil((w.applications || 0) * 0.6),
              reviewed: Math.floor((w.applications || 0) * 0.3),
              accepted: Math.floor((w.applications || 0) * 0.1),
              rejected: 0,
            },
          };
        });
      } else {
        rawList = dates.map((d, idx) => {
          const sample = rawWeekly[idx % (rawWeekly.length || 7)] || { applications: 0, growth: '0%' };
          const g = String(sample.growth || '0%');
          return {
            day: d.day,
            date: d.label,
            fullDate: d.fullDate,
            iso: d.iso,
            applications: sample.applications || 0,
            growth: g,
            growthTone: g.startsWith('+') && g !== '+0%' ? 'positive' : g.startsWith('-') ? 'negative' : 'neutral',
            breakdown: { pending: 0, reviewed: 0, accepted: 0, rejected: 0 },
          };
        });
      }
    }

    return {
      trendsList: rawList,
      startDateLabel: dates[0]?.label || '',
      endDateLabel: dates[dates.length - 1]?.label || '',
    };
  }, [applications, data?.weekly_trends, numDays]);

  // Derived trend statistics
  const totalAppsInPeriod = useMemo(
    () => trendsList.reduce((sum, item) => sum + item.applications, 0),
    [trendsList]
  );

  const maxApps = useMemo(
    () => Math.max(...trendsList.map((d) => d.applications), 0),
    [trendsList]
  );

  const peakDay = useMemo(
    () => trendsList.find((d) => d.applications === maxApps && maxApps > 0) || null,
    [trendsList, maxApps]
  );

  const dailyAverageNum = useMemo(
    () => (trendsList.length ? totalAppsInPeriod / trendsList.length : 0),
    [totalAppsInPeriod, trendsList]
  );
  const dailyAverage = dailyAverageNum.toFixed(1);

  const activeDaysCount = useMemo(
    () => trendsList.filter((d) => d.applications > 0).length,
    [trendsList]
  );

  const { yMax, ticks: yTicks } = useMemo(() => computeNiceYAxis(maxApps), [maxApps]);

  const chartData: TrendPoint[] = useMemo(() => {
    return trendsList.map((d) => ({
      ...d,
      isPeak: Boolean(peakDay && d.date === peakDay.date),
      percentageOfTotal: totalAppsInPeriod > 0 ? Math.round((d.applications / totalAppsInPeriod) * 100) : 0,
    }));
  }, [trendsList, peakDay, totalAppsInPeriod]);

  // Monotone SVG geometry for Area/Line mode (percentage coordinates for HTML dots)
  const areaGeometry = useMemo(() => {
    if (chartData.length === 0) return { path: '', area: '', points: [] as any[] };
    const width = 1000;
    const height = 240;
    const count = chartData.length;

    const points = chartData.map((d, i) => {
      const xPct = count === 1 ? 50 : ((i + 0.5) / count) * 100;
      const yRatio = yMax > 0 ? Math.min(1, d.applications / yMax) : 0;
      const yPct = (1 - yRatio) * 100;
      return {
        x: (xPct / 100) * width,
        y: (yPct / 100) * height,
        xPct,
        yPct,
        data: d,
      };
    });

    const path = buildMonotoneSplinePath(points, height);
    const area =
      points.length >= 2
        ? `${path} L ${points[points.length - 1].x.toFixed(2)} ${height} L ${points[0].x.toFixed(2)} ${height} Z`
        : '';

    return { path, area, points };
  }, [chartData, yMax]);

  const hoveredAreaPt = useMemo(() => {
    if (!hoveredDay || chartView !== 'area') return null;
    return areaGeometry.points.find((pt) => pt.data.date === hoveredDay.date) || null;
  }, [hoveredDay, chartView, areaGeometry.points]);

  // Distribution & summary metrics
  const backendDeptData = data?.department_distribution || [];
  const statusCounts = useMemo(
    () => computeStatusCounts(applications, appStats),
    [applications, appStats]
  );
  const totalBackendApps = applications.length > 0 ? applications.length : (data?.total_applications || statusCounts.total || 0);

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
    const total = statusCounts.total || 1;
    return [
      { label: 'In Review', value: statusCounts.reviewed, color: '#3B82F6', percentage: `${Math.round((statusCounts.reviewed / total) * 100)}%`, statusKey: 'ACTIVE_REVIEW' },
      { label: 'Submitted', value: statusCounts.pending, color: '#F59E0B', percentage: `${Math.round((statusCounts.pending / total) * 100)}%`, statusKey: 'PENDING' },
      { label: 'Passed & Selected', value: statusCounts.accepted, color: '#10B981', percentage: `${Math.round((statusCounts.accepted / total) * 100)}%`, statusKey: 'ACCEPTED' },
      { label: 'Not Selected / Archived', value: statusCounts.rejected, color: '#94A3B8', percentage: `${Math.round((statusCounts.rejected / total) * 100)}%`, statusKey: 'REJECTED' },
      ...(statusCounts.withdrawn > 0
        ? [{ label: 'Withdrawn', value: statusCounts.withdrawn, color: '#64748B', percentage: `${Math.round((statusCounts.withdrawn / total) * 100)}%`, statusKey: 'WITHDRAWN' }]
        : []),
    ];
  }, [statusCounts]);

  const activeDistribution =
    distributionTab === 'position'
      ? positionData
      : distributionTab === 'skills'
        ? skillsData
        : distributionTab === 'status'
          ? statusDistributionData
          : departmentData;

  // Build clean SVG Donut segments (top 7 + grouped "Other" when >8 non-zero items)
  const donutSegments: DonutSegment[] = useMemo(() => {
    const nonZero = activeDistribution.filter((item: any) => (Number(item.value) || 0) > 0);
    if (nonZero.length === 0) return [];

    let grouped: any[] = nonZero;
    if (nonZero.length > 8) {
      const top = nonZero.slice(0, 7);
      const rest = nonZero.slice(7);
      const restVal = rest.reduce((acc: number, item: any) => acc + (Number(item.value) || 0), 0);
      const sumAll = nonZero.reduce((acc: number, item: any) => acc + (Number(item.value) || 0), 0) || 1;
      grouped = [
        ...top,
        {
          label: `Other (${rest.length})`,
          value: restVal,
          percentage: `${Math.round((restVal / sumAll) * 100)}%`,
          color: '#CBD5E1',
          isOther: true,
        },
      ];
    }

    const totalVal = grouped.reduce((acc: number, item: any) => acc + (Number(item.value) || 0), 0) || 1;
    return grouped.map((item: any, idx: number) => ({
      key: `${item.label}-${idx}`,
      label: item.label,
      value: Number(item.value) || 0,
      percentage: item.percentage || `${Math.round(((Number(item.value) || 0) / totalVal) * 100)}%`,
      color: item.color || '#D10043',
      share: (Number(item.value) || 0) / totalVal,
      statusKey: item.statusKey,
      isOther: Boolean(item.isOther),
    }));
  }, [activeDistribution]);

  const hoveredDistItem = useMemo(() => {
    if (!hoveredDistKey) return null;
    const fromDonut = donutSegments.find((s) => s.label === hoveredDistKey);
    if (fromDonut) return fromDonut;
    const fromList = activeDistribution.find((item: any) => item.label === hoveredDistKey);
    if (!fromList) return null;
    return {
      key: fromList.label,
      label: fromList.label,
      value: Number(fromList.value) || 0,
      percentage: fromList.percentage || '0%',
      color: fromList.color || '#D10043',
      share: 0,
      statusKey: fromList.statusKey,
    };
  }, [hoveredDistKey, donutSegments, activeDistribution]);

  // Recruitment KPI stats
  const pendingCount = statusCounts.pending;
  const activePipelineCount = statusCounts.reviewed + statusCounts.accepted;
  const conversionRate =
    totalBackendApps > 0 ? Math.round((statusCounts.accepted / totalBackendApps) * 100) : 0;

  const highMatchCandidates = useMemo(() => {
    return applications.filter((a: any) => Number(a.match_score ?? a.matchScore ?? 0) >= 80);
  }, [applications]);

  const highMatchPct =
    totalBackendApps > 0 ? Math.round((highMatchCandidates.length / totalBackendApps) * 100) : 0;

  const topMatchScore = useMemo(() => {
    if (!applications.length) return 0;
    return Math.round(
      Math.max(...applications.map((a: any) => Number(a.match_score ?? a.matchScore ?? 0)), 0)
    );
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
          badge: 'Priority queue',
          title: 'Fast-Track Top Matches',
          description: (
            <>
              You have <strong className="text-slate-900 font-semibold">{pendingCount} candidate{pendingCount === 1 ? '' : 's'}</strong> awaiting initial review, including{' '}
              <strong className="text-slate-900 font-semibold">
                {highMatchCandidates.length} strong-match applicant{highMatchCandidates.length === 1 ? '' : 's'} (≥80%)
              </strong>
              . Prioritize screening candidates in <strong className="text-slate-900 font-semibold">{topDepartment}</strong> to move top talent forward early.
            </>
          ),
          buttonLabel: `Review ${pendingCount} Pending Applicant${pendingCount === 1 ? '' : 's'}`,
          targetUrl: '/hr/screeningportal?status=PENDING',
        };
      }
      return {
        badge: 'Screening queue',
        title: 'Review Incoming Pipeline',
        description: (
          <>
            <strong className="text-slate-900 font-semibold">{pendingCount} new candidate{pendingCount === 1 ? '' : 's'}</strong> awaiting initial evaluation. Focus on{' '}
            <strong className="text-slate-900 font-semibold">{topDepartment}</strong> ({topDeptPercentage} of volume) to keep screening turnaround short.
          </>
        ),
        buttonLabel: `Screen ${pendingCount} Applicant${pendingCount === 1 ? '' : 's'}`,
        targetUrl: '/hr/screeningportal?status=PENDING',
      };
    }

    if (applications.length > 0) {
      return {
        badge: 'Healthy pipeline',
        title: 'Pipeline Up to Date',
        description: (
          <>
            All incoming submissions have been triaged. Applicant volume is strongest in{' '}
            <strong className="text-slate-900 font-semibold">{topDepartment}</strong>. Coordinate with interview panelists to advance shortlisted candidates.
          </>
        ),
        buttonLabel: 'Manage Active Pipeline',
        targetUrl: '/hr/screeningportal',
      };
    }

    return {
      badge: 'Ready for intake',
      title: 'Talent Inflow Steady',
      description: (
        <>
          No pending submissions in the current window. Keep open positions active in{' '}
          <strong className="text-slate-900 font-semibold">{topDepartment}</strong> to attract qualified applicants.
        </>
      ),
      buttonLabel: 'Explore Screening Portal',
      targetUrl: '/hr/screeningportal',
    };
  }, [pendingCount, highMatchCandidates.length, applications.length, topDepartment, topDeptPercentage]);

  // Handlers
  const handleRefresh = async () => {
    setIsRefreshing(true);
    setIsMenuOpen(false);
    try {
      if (refetch) await refetch();
      showToast('Application trends refreshed successfully');
    } catch {
      showToast('Trends synchronized with latest records');
    } finally {
      setTimeout(() => setIsRefreshing(false), 500);
    }
  };

  const handleExport = () => {
    setIsMenuOpen(false);
    if (!chartData.length) {
      showToast('No trend data available to export');
      return;
    }
    const exportRows = chartData.map((item) => ({
      Date: item.fullDate || item.date,
      DayOfWeek: item.day,
      Submissions: item.applications,
      DayOverDayDelta: item.growth,
      ShareOfPeriod: `${item.percentageOfTotal}%`,
      PendingReview: item.breakdown?.pending || 0,
      InReview: item.breakdown?.reviewed || 0,
      PassedAndSelected: item.breakdown?.accepted || 0,
      Closed: item.breakdown?.rejected || 0,
    }));
    exportToCSV(exportRows, `Application_Trends_${timeRange}_${new Date().toISOString().split('T')[0]}`);
    showToast(`Exported ${chartData.length} days of trend data to CSV`);
  };

  const handleDayClick = (item: TrendPoint) => {
    setSelectedDay((prev) => (prev?.date === item.date ? null : item));
  };

  const navigateForDistributionItem = (item: { label?: string; statusKey?: string; isOther?: boolean }) => {
    if (item.isOther) {
      navigate('/hr/screeningportal');
      return;
    }
    if (item.statusKey) {
      navigate(`/hr/screeningportal?status=${item.statusKey}`);
    } else if (distributionTab === 'position' && item.label && item.label !== 'No Data') {
      navigate(`/hr/screeningportal?job=${encodeURIComponent(item.label)}`);
    } else if (item.label && item.label !== 'No Data') {
      navigate(`/hr/screeningportal?search=${encodeURIComponent(item.label)}`);
    } else {
      navigate('/hr/screeningportal');
    }
  };

  if (isLoading && !data && applications.length === 0) {
    return (
      <div className="space-y-6">
        <div className="bg-white border border-slate-200/80 rounded-2xl p-6 shadow-[0_1px_3px_rgba(15,23,42,0.04)] h-[380px] flex flex-col justify-between animate-pulse">
          <div className="space-y-2.5">
            <div className="h-5 bg-slate-100 rounded-lg w-48" />
            <div className="h-3.5 bg-slate-50 rounded-lg w-72" />
          </div>
          <div className="h-48 bg-slate-50 rounded-xl w-full" />
          <div className="h-6 bg-slate-100 rounded-lg w-1/3" />
        </div>
      </div>
    );
  }

  if (error && applications.length === 0) {
    return (
      <div className="bg-rose-50/80 border border-rose-200/80 text-rose-800 p-6 rounded-2xl text-center text-sm font-medium flex flex-wrap items-center justify-center gap-3">
        <Info size={18} className="text-[#D10043] shrink-0" />
        <span>Failed to load application trends data.</span>
        <button
          type="button"
          onClick={handleRefresh}
          className="px-4 py-1.5 bg-[#D10043] text-white rounded-lg text-xs font-semibold hover:bg-[#b00038] transition-colors cursor-pointer"
        >
          Retry
        </button>
      </div>
    );
  }

  // SVG Donut constants
  const donutSize = 216;
  const donutCenter = donutSize / 2;
  const donutRadius = 78;
  const donutCircumference = 2 * Math.PI * donutRadius;
  let cumulativeShare = 0;

  const avgLineBottomPct = yMax > 0 ? Math.min(100, Math.max(0, (dailyAverageNum / yMax) * 100)) : 0;

  // Derived Executive KPIs for Position & Skills Breakdown Cards
  const topPosition = positionData[0] || null;
  const avgApplicantsPerRole =
    positionData.length > 0 ? (totalBackendApps / positionData.length).toFixed(1) : '0.0';
  const positionKpis: BreakdownKpiItem[] = [
    {
      label: 'Top position',
      value: topPosition ? topPosition.label : '—',
      title: topPosition ? topPosition.label : undefined,
      sublabel: topPosition
        ? `${topPosition.value} ${topPosition.value === 1 ? 'applicant' : 'applicants'} (${topPosition.percentage})`
        : 'No data yet',
    },
    {
      label: 'Average match',
      value: totalBackendApps > 0 ? `${averageScore}%` : '—',
      valueClassName:
        averageScore >= 80
          ? 'text-emerald-700'
          : averageScore >= 60
            ? 'text-amber-700'
            : 'text-slate-950',
      sublabel: 'Across all roles',
    },
    {
      label: 'Avg per role',
      value: avgApplicantsPerRole,
      sublabel: 'Applicants / role',
    },
  ];

  const topSkill = skillsData[0] || null;
  const totalSkillMentions = skillsData.reduce((acc, s) => acc + (Number(s.value) || 0), 0);
  const avgSkillsPerApplicant =
    totalBackendApps > 0 ? (totalSkillMentions / totalBackendApps).toFixed(1) : '0.0';
  const skillKpis: BreakdownKpiItem[] = [
    {
      label: 'Most common',
      value: topSkill ? topSkill.label : '—',
      title: topSkill ? topSkill.label : undefined,
      sublabel: topSkill
        ? `${topSkill.value} ${topSkill.value === 1 ? 'candidate' : 'candidates'} (${topSkill.percentage})`
        : 'No data yet',
    },
    {
      label: 'Unique skills',
      value: skillsData.length,
      sublabel: 'Extracted total',
    },
    {
      label: 'Avg per resume',
      value: avgSkillsPerApplicant,
      sublabel: 'Skills / applicant',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Toast Notification */}
      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-4 left-4 right-4 sm:left-auto sm:bottom-8 sm:right-8 max-w-md bg-slate-900 text-white px-4 sm:px-5 py-3.5 rounded-xl shadow-lg flex items-center gap-3 text-xs font-semibold z-50 border border-slate-800"
        >
          <Check size={16} className="text-emerald-400 shrink-0" />
          <span className="break-words">{toastMessage}</span>
        </div>
      )}

      {/* ===================================================================== */}
      {/* Row 3: Recruitment Analytics & Interactive Distribution               */}
      {/* ===================================================================== */}
      <section
        aria-label="Recruitment analytics"
        className="bg-white border border-slate-200/85 rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.04)] overflow-hidden"
      >
        {/* Header */}
        <div className="px-4 sm:px-6 py-4 sm:py-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 sm:gap-4">
          <div className="flex items-start gap-3 sm:gap-3.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-rose-50 text-[#D10043] border border-rose-100/90 flex items-center justify-center shrink-0 mt-0.5">
              <TrendingUp size={18} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2.5 flex-wrap">
                <h2 className="text-base sm:text-lg font-semibold text-slate-950 tracking-tight leading-snug">
                  Recruitment Analytics
                </h2>
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200/80 text-xs font-semibold tabular-nums">
                  {totalBackendApps} total
                </span>
              </div>
              <p className="text-[13px] text-slate-500 mt-1 leading-relaxed">
                Pipeline distribution, match quality, and hiring breakdown across positions and departments.
              </p>
            </div>
          </div>

          {(onExportCsv || onExportPdf) && (
            <div className="flex flex-wrap items-center gap-2 shrink-0 w-full sm:w-auto" aria-label="Export reports">
              {onExportCsv && (
                <button
                  type="button"
                  data-testid="btn-export-csv"
                  onClick={onExportCsv}
                  className="flex-1 sm:flex-initial justify-center h-9 px-3.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 hover:border-slate-300 text-slate-700 hover:text-slate-950 font-semibold text-xs inline-flex items-center gap-1.5 shadow-2xs transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D10043]/30"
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
                  className="flex-1 sm:flex-initial justify-center h-9 px-3.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 hover:border-slate-300 text-slate-700 hover:text-slate-950 font-semibold text-xs inline-flex items-center gap-1.5 shadow-2xs transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D10043]/30"
                >
                  <FileText size={14} className="text-slate-500" />
                  <span>{isExportingPdf ? 'Exporting' : 'Export PDF'}</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Executive KPI Summary Strip */}
        <div className="grid grid-cols-1 min-[420px]:grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 min-[420px]:divide-x divide-slate-100 bg-slate-50/60 border-b border-slate-100">
          <div className="px-4 sm:px-6 py-3.5 sm:py-4 min-w-0">
            <p className="text-xs font-medium text-slate-500">Total applications</p>
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 mt-1">
              <span className="text-xl font-bold text-slate-950 tabular-nums tracking-tight">
                {totalBackendApps}
              </span>
              <span className="text-xs text-slate-500 font-medium tabular-nums">
                across {positionData.length} {positionData.length === 1 ? 'role' : 'roles'}
              </span>
            </div>
          </div>

          <div className="px-4 sm:px-6 py-3.5 sm:py-4 min-w-0">
            <p className="text-xs font-medium text-slate-500">Average match score</p>
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 mt-1">
              <span
                className={`text-xl font-bold tabular-nums tracking-tight ${
                  averageScore >= 80
                    ? 'text-emerald-700'
                    : averageScore >= 60
                      ? 'text-amber-700'
                      : 'text-slate-950'
                }`}
              >
                {totalBackendApps > 0 ? `${averageScore}%` : '—'}
              </span>
              <span className="text-xs text-slate-500 font-medium">
                {totalBackendApps === 0
                  ? 'No scores yet'
                  : averageScore >= 80
                    ? 'Strong fit'
                    : averageScore >= 60
                      ? 'Moderate fit'
                      : 'Developing pool'}
              </span>
            </div>
          </div>

          <div className="px-4 sm:px-6 py-3.5 sm:py-4 min-w-0">
            <p className="text-xs font-medium text-slate-500">Strong matches (≥80%)</p>
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 mt-1">
              <span className="text-xl font-bold text-slate-950 tabular-nums tracking-tight">
                {highMatchCandidates.length}
              </span>
              <span className="text-xs font-medium text-emerald-700 tabular-nums">
                {highMatchPct}% of pool
              </span>
            </div>
          </div>

          <div className="px-4 sm:px-6 py-3.5 sm:py-4 min-w-0">
            <p className="text-xs font-medium text-slate-500">Active &amp; passed</p>
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 mt-1">
              <span className="text-xl font-bold text-slate-950 tabular-nums tracking-tight">
                {activePipelineCount}
              </span>
              <span className="text-xs text-slate-500 font-medium tabular-nums">
                {conversionRate}% passed
              </span>
            </div>
          </div>
        </div>

        {/* Distribution Workspace */}
        <div className="p-4 sm:p-6">
          {/* Distribution Sub-header & Segmented Dimension Switcher */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3.5 mb-5 sm:mb-6">
            <div className="min-w-0">
              <h3 className="text-[15px] font-semibold tracking-tight text-slate-900 flex items-center gap-2 leading-snug">
                <PieIcon size={16} className="text-[#D10043] shrink-0" />
                <span>Application Distribution</span>
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                {distributionTab === 'position'
                  ? 'Breakdown of submitted candidates by job role'
                  : distributionTab === 'skills'
                    ? 'Most common extracted skills across applicant profiles'
                    : distributionTab === 'status'
                      ? 'Current applicant counts across hiring pipeline stages'
                      : 'Candidate volume grouped by hiring department'}
              </p>
            </div>

            <div
              role="tablist"
              aria-label="Distribution category"
              className="flex items-center gap-1 p-1 bg-slate-100/90 border border-slate-200/75 rounded-xl overflow-x-auto max-w-full md:inline-flex md:overflow-visible self-start md:self-auto"
            >
              {(
                [
                  { id: 'position', label: 'Position' },
                  { id: 'department', label: 'Department' },
                  { id: 'skills', label: 'Skills' },
                  { id: 'status', label: 'Stage' },
                ] as const
              ).map((tab) => {
                const isActive = distributionTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => {
                      setDistributionTab(tab.id);
                      setHoveredDistKey(null);
                    }}
                    className={`px-3.5 py-1.5 rounded-lg text-[12.5px] transition-all cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D10043]/30 ${
                      isActive
                        ? 'bg-white text-slate-950 font-semibold shadow-2xs ring-1 ring-slate-200/80'
                        : 'text-slate-600 font-medium hover:text-slate-900 hover:bg-white/50'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Interactive SVG Donut + Click-to-Filter Breakdown Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-[232px_minmax(0,1fr)] gap-6 lg:gap-8 items-center">
            {/* True Interactive SVG Donut Chart */}
            <div className="flex flex-col items-center justify-center mx-auto lg:mx-0">
              <div className="relative w-[192px] h-[192px] sm:w-[216px] sm:h-[216px] shrink-0">
                <svg
                  viewBox={`0 0 ${donutSize} ${donutSize}`}
                  className="w-full h-full -rotate-90"
                  role="img"
                  aria-label={`Application distribution by ${distributionTab}`}
                >
                  {/* Base track */}
                  <circle
                    cx={donutCenter}
                    cy={donutCenter}
                    r={donutRadius}
                    fill="none"
                    stroke="#F1F5F9"
                    strokeWidth="22"
                  />

                  {/* Interactive slices */}
                  {donutSegments.map((seg) => {
                    const segLength = seg.share * donutCircumference;
                    const gap = donutSegments.length > 1 ? Math.min(2.4, segLength * 0.15) : 0;
                    const dashLength = Math.max(0, segLength - gap);
                    const dashOffset = -(cumulativeShare * donutCircumference);
                    cumulativeShare += seg.share;

                    const isHovered = hoveredDistKey === seg.label;
                    const isDimmed = hoveredDistKey !== null && !isHovered;

                    return (
                      <circle
                        key={seg.key}
                        cx={donutCenter}
                        cy={donutCenter}
                        r={donutRadius}
                        fill="none"
                        stroke={seg.color}
                        strokeWidth={isHovered ? 26 : 22}
                        strokeDasharray={`${dashLength} ${donutCircumference}`}
                        strokeDashoffset={dashOffset}
                        strokeLinecap="butt"
                        opacity={isDimmed ? 0.35 : 1}
                        className="transition-all duration-200 cursor-pointer"
                        onMouseEnter={() => setHoveredDistKey(seg.label)}
                        onMouseLeave={() => setHoveredDistKey(null)}
                        onClick={() => navigateForDistributionItem(seg)}
                      />
                    );
                  })}
                </svg>

                {/* Center Metric Readout */}
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-6 pointer-events-none">
                  {hoveredDistItem ? (
                    <>
                      <span className="text-2xl font-bold text-slate-950 leading-none tabular-nums">
                        {hoveredDistItem.percentage}
                      </span>
                      <span className="text-xs font-semibold text-slate-700 mt-1.5 line-clamp-2 leading-snug max-w-[120px]">
                        {hoveredDistItem.label}
                      </span>
                      <span className="text-[11px] font-medium text-slate-500 mt-0.5 tabular-nums">
                        {hoveredDistItem.value} {hoveredDistItem.value === 1 ? 'applicant' : 'applicants'}
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="text-3xl font-bold text-slate-950 leading-none tabular-nums tracking-tight">
                        {totalBackendApps}
                      </span>
                      <span className="text-xs font-medium text-slate-500 mt-1.5">
                        Total applicants
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Clean 2-Column Distribution Breakdown List */}
            {activeDistribution.length === 0 ? (
              <div className="py-12 px-6 text-center rounded-xl border border-dashed border-slate-200 bg-slate-50/40">
                <p className="text-sm font-medium text-slate-600">No distribution data available yet.</p>
                <p className="text-xs text-slate-400 mt-1">
                  Metrics will populate automatically as applicants submit resumes.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-[300px] overflow-y-auto pr-1">
                {activeDistribution.slice(0, 24).map((item: any, idx: number) => {
                  const isHovered = hoveredDistKey === item.label;
                  const isDimmed = hoveredDistKey !== null && !isHovered;

                  return (
                    <button
                      key={`${item.label}-${idx}`}
                      type="button"
                      onMouseEnter={() => setHoveredDistKey(item.label)}
                      onMouseLeave={() => setHoveredDistKey(null)}
                      onClick={() => navigateForDistributionItem(item)}
                      className={`w-full text-left p-3.5 rounded-xl border transition-all cursor-pointer group/row focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D10043]/30 ${
                        isHovered
                          ? 'bg-white border-rose-200 shadow-xs'
                          : 'bg-slate-50/60 hover:bg-white border-slate-200/70 hover:border-slate-300/90'
                      } ${isDimmed ? 'opacity-65' : 'opacity-100'}`}
                      title={`Filter Screening Portal by ${item.label}`}
                    >
                      <div className="flex items-center justify-between gap-3 mb-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: item.color }}
                          />
                          <span
                            title={item.label}
                            className="text-[13px] font-semibold text-slate-800 group-hover/row:text-[#D10043] transition-colors leading-snug truncate"
                          >
                            {item.label}
                          </span>
                        </div>
                        <div className="flex items-baseline gap-1.5 shrink-0 whitespace-nowrap tabular-nums">
                          <span className="text-[13px] font-bold text-slate-900">{item.value}</span>
                          <span className="text-xs font-medium text-slate-500">({item.percentage})</span>
                        </div>
                      </div>
                      <div className="w-full h-1.5 bg-slate-200/75 rounded-full overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all duration-700 ease-out"
                          style={{ width: item.percentage, backgroundColor: item.color }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-6 py-3.5 border-t border-slate-100 bg-slate-50/50 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
          <span className="font-medium">
            Select any category or donut segment to filter matching applicants in the Screening Portal.
          </span>
          <button
            type="button"
            onClick={() => navigate('/hr/screeningportal')}
            className="text-[#D10043] font-semibold hover:text-[#b00038] inline-flex items-center gap-1 shrink-0 cursor-pointer group"
          >
            <span>View all applicants</span>
            <ChevronRight size={14} className="transition-transform group-hover:translate-x-0.5" />
          </button>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* Row 4: Application Trends Chart Card                                  */}
      {/* ===================================================================== */}
      <section
        aria-label="Application Trends"
        className="bg-white border border-slate-200/85 rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.04)] relative"
      >
        {/* Header & Non-Redundant Controls */}
        <div className="px-4 sm:px-6 py-4 sm:py-5 border-b border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3.5 sm:gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-rose-50 text-[#D10043] border border-rose-100/90 flex items-center justify-center shrink-0 mt-0.5">
              <BarChart3 size={18} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2.5 flex-wrap">
                <h3 className="text-base sm:text-lg font-semibold tracking-tight text-slate-950 leading-snug">
                  Application Trends
                </h3>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-50/90 text-emerald-700 border border-emerald-200/80 text-xs font-medium whitespace-nowrap">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                  Live
                </span>
              </div>
              <p className="text-[13px] text-slate-500 mt-1 leading-relaxed">
                Daily submission volume from{' '}
                <span className="font-semibold text-slate-700">
                  {startDateLabel} – {endDateLabel}
                </span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap justify-start lg:justify-end">
            {/* Time Range Segmented Control */}
            <div
              role="tablist"
              aria-label="Application trends date range"
              className="inline-flex items-center gap-0.5 p-1 bg-slate-100/90 border border-slate-200/75 rounded-xl"
            >
              {(
                [
                  { id: '7D', short: '7D', full: '7 Days' },
                  { id: '14D', short: '14D', full: '14 Days' },
                  { id: '30D', short: '30D', full: '30 Days' },
                ] as const
              ).map((tab) => {
                const isActive = timeRange === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => {
                      setTimeRange(tab.id);
                      setSelectedDay(null);
                      setHoveredDay(null);
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs transition-all cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D10043]/30 ${
                      isActive
                        ? 'bg-white text-slate-950 font-semibold shadow-2xs ring-1 ring-slate-200/80'
                        : 'text-slate-600 font-medium hover:text-slate-900 hover:bg-white/50'
                    }`}
                  >
                    <span className="sm:hidden">{tab.short}</span>
                    <span className="hidden sm:inline">{tab.full}</span>
                  </button>
                );
              })}
            </div>

            {/* Chart Mode Toggle (Bars vs Trend Line) */}
            <div
              role="group"
              aria-label="Chart visualization mode"
              className="inline-flex items-center gap-0.5 p-1 bg-slate-100/90 border border-slate-200/75 rounded-xl"
            >
              <button
                type="button"
                onClick={() => {
                  setChartView('bar');
                  setHoveredDay(null);
                }}
                aria-pressed={chartView === 'bar'}
                title="Column bar chart"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D10043]/30 ${
                  chartView === 'bar'
                    ? 'bg-white text-[#D10043] font-semibold shadow-2xs ring-1 ring-slate-200/80'
                    : 'text-slate-600 font-medium hover:text-slate-900'
                }`}
              >
                <BarChart3 size={14} />
                <span className="hidden sm:inline">Bars</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setChartView('area');
                  setHoveredDay(null);
                }}
                aria-pressed={chartView === 'area'}
                title="Smooth trend curve"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D10043]/30 ${
                  chartView === 'area'
                    ? 'bg-white text-[#D10043] font-semibold shadow-2xs ring-1 ring-slate-200/80'
                    : 'text-slate-600 font-medium hover:text-slate-900'
                }`}
              >
                <Activity size={14} />
                <span className="hidden sm:inline">Trend</span>
              </button>
            </div>

            {/* Direct Sync Button */}
            <button
              type="button"
              onClick={handleRefresh}
              disabled={isRefreshing}
              title="Refresh trend data"
              aria-label="Refresh trend data"
              className="h-9 w-9 inline-flex items-center justify-center rounded-xl bg-white hover:bg-slate-50 text-slate-600 hover:text-slate-950 border border-slate-200 hover:border-slate-300 shadow-2xs transition-colors cursor-pointer disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D10043]/30"
            >
              <RefreshCw size={15} className={isRefreshing ? 'animate-spin text-[#D10043]' : ''} />
            </button>

            {/* Compact Options Menu */}
            <div className="relative" ref={menuRef}>
              <button
                type="button"
                onClick={() => setIsMenuOpen((prev) => !prev)}
                aria-expanded={isMenuOpen}
                aria-label="Chart display options"
                title="Chart options"
                className={`h-9 w-9 inline-flex items-center justify-center rounded-xl border shadow-2xs transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D10043]/30 ${
                  isMenuOpen
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50 hover:text-slate-950 hover:border-slate-300'
                }`}
              >
                <MoreHorizontal size={16} />
              </button>

              {isMenuOpen && (
                <div className="absolute right-0 top-full mt-2 w-56 max-w-[calc(100vw-2rem)] bg-white border border-slate-200/90 rounded-xl shadow-lg p-1.5 z-40">
                  <button
                    type="button"
                    onClick={handleExport}
                    className="w-full text-left px-3 py-2 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-950 flex items-center gap-2.5 transition-colors cursor-pointer"
                  >
                    <Download size={14} className="text-slate-400" />
                    <span>Export trend CSV</span>
                  </button>

                  <div className="h-px bg-slate-100 my-1" />

                  <button
                    type="button"
                    onClick={() => {
                      setShowGrid((prev) => !prev);
                      setIsMenuOpen(false);
                    }}
                    className="w-full text-left px-3 py-2 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-950 flex items-center justify-between transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5">
                      <Layers size={14} className="text-slate-400" />
                      Gridlines
                    </span>
                    <span
                      className={`text-[11px] font-semibold px-1.5 py-0.5 rounded ${
                        showGrid ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      {showGrid ? 'On' : 'Off'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setShowAverageLine((prev) => !prev);
                      setIsMenuOpen(false);
                    }}
                    className="w-full text-left px-3 py-2 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-950 flex items-center justify-between transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5">
                      <SlidersHorizontal size={14} className="text-slate-400" />
                      Average line
                    </span>
                    <span
                      className={`text-[11px] font-semibold px-1.5 py-0.5 rounded ${
                        showAverageLine ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      {showAverageLine ? 'On' : 'Off'}
                    </span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Clean 4-Card Period KPI Summary Strip */}
        <div className="px-4 sm:px-6 pt-4 sm:pt-5">
          <div className="grid grid-cols-1 min-[420px]:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-3.5">
            <div className="rounded-xl bg-slate-50/75 border border-slate-200/75 px-4 py-3.5 min-w-0">
              <p className="text-xs font-medium text-slate-500">Window total</p>
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 mt-1">
                <span className="text-xl font-bold text-slate-950 tabular-nums tracking-tight">
                  {totalAppsInPeriod}
                </span>
                <span className="text-xs text-slate-500 font-medium">
                  in {numDays} days
                </span>
              </div>
            </div>

            <div className="rounded-xl bg-slate-50/75 border border-slate-200/75 px-4 py-3.5 min-w-0">
              <p className="text-xs font-medium text-slate-500">Daily average</p>
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 mt-1">
                <span className="text-xl font-bold text-slate-950 tabular-nums tracking-tight">
                  {dailyAverage}
                </span>
                <span className="text-xs text-slate-500 font-medium">
                  {activeDaysCount} active {activeDaysCount === 1 ? 'day' : 'days'}
                </span>
              </div>
            </div>

            <div className="rounded-xl bg-slate-50/75 border border-slate-200/75 px-4 py-3.5 min-w-0">
              <p className="text-xs font-medium text-slate-500">Peak volume</p>
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 mt-1">
                <span className="text-xl font-bold text-[#D10043] tabular-nums tracking-tight">
                  {maxApps}
                </span>
                <span className="text-xs text-slate-500 font-medium">
                  {maxApps === 1 ? 'application' : 'applications'}
                </span>
              </div>
            </div>

            <div className="rounded-xl bg-slate-50/75 border border-slate-200/75 px-4 py-3.5 min-w-0">
              <p className="text-xs font-medium text-slate-500">Peak date</p>
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 mt-1 min-w-0">
                <span className="text-xl font-bold text-slate-950 tracking-tight truncate">
                  {peakDay ? peakDay.date : '—'}
                </span>
                {peakDay && (
                  <span className="text-xs text-slate-500 font-medium shrink-0">
                    {peakDay.day}
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Selected Day Inspector Banner */}
        {selectedDay && (
          <div className="px-4 sm:px-6 pt-4">
            <div className="p-4 rounded-xl bg-slate-900 text-white flex flex-col md:flex-row md:items-center justify-between gap-4 border border-slate-800">
              <div className="flex items-start sm:items-center gap-3.5 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-white/10 flex items-center justify-center text-rose-400 shrink-0">
                  <Calendar size={18} />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-semibold text-white">
                      {selectedDay.fullDate || selectedDay.date}
                    </span>
                    <span className="text-xs font-medium px-2 py-0.5 rounded-md bg-white/10 text-slate-300">
                      {selectedDay.day}
                    </span>
                    {selectedDay.isPeak && (
                      <span className="text-xs font-semibold px-2 py-0.5 rounded-md bg-[#D10043] text-white">
                        Peak day
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-300 mt-1">
                    <span>
                      <strong className="text-white font-semibold tabular-nums">{selectedDay.applications}</strong>{' '}
                      submission{selectedDay.applications === 1 ? '' : 's'} ({selectedDay.percentageOfTotal}% of window)
                    </span>
                    {selectedDay.applications > 0 && (
                      <>
                        <span className="text-slate-600" aria-hidden="true">•</span>
                        <span className="text-amber-300 tabular-nums">
                          {selectedDay.breakdown.pending} submitted
                        </span>
                        <span className="text-blue-300 tabular-nums">
                          {selectedDay.breakdown.reviewed} in review
                        </span>
                        <span className="text-emerald-300 tabular-nums">
                          {selectedDay.breakdown.accepted} passed
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 w-full md:w-auto shrink-0">
                <button
                  type="button"
                  onClick={() => navigate('/hr/screeningportal')}
                  className="h-9 px-3.5 bg-[#D10043] hover:bg-[#b00038] text-white text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <span>Open in Screening</span>
                  <ChevronRight size={14} />
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedDay(null)}
                  className="h-9 w-9 inline-flex items-center justify-center bg-white/10 hover:bg-white/20 text-slate-300 hover:text-white rounded-lg transition-colors cursor-pointer"
                  title="Dismiss day details"
                  aria-label="Dismiss day details"
                >
                  <X size={15} />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Interactive Chart Canvas */}
        <div className="px-4 sm:px-6 pt-5 sm:pt-6 pb-4 sm:pb-5">
          <div className="sm:hidden flex items-center justify-between text-xs text-slate-500 font-medium mb-2">
            <span>Daily volume ({timeRange})</span>
            <span>Scroll horizontally →</span>
          </div>

          <div className="overflow-x-auto pt-5 pb-1">
            <div
              className={`${
                timeRange === '7D'
                  ? 'w-full min-w-[340px] sm:min-w-0'
                  : timeRange === '14D'
                    ? 'min-w-[560px]'
                    : 'min-w-[780px]'
              } flex`}
            >
              {/* Y-Axis Scale Column */}
              <div className="w-8 sm:w-10 pr-2 sm:pr-3 shrink-0 flex flex-col justify-between text-right text-[11px] font-semibold text-slate-400 tabular-nums h-[220px] sm:h-[260px] select-none">
                {yTicks.map((tick) => (
                  <span key={tick} className="leading-none -translate-y-1 first:translate-y-0 last:translate-y-0">
                    {tick}
                  </span>
                ))}
              </div>

              {/* Plot Frame + X-Axis */}
              <div className="flex-1 min-w-0 flex flex-col">
                {/* Main Plot Surface (matches Y-axis height) */}
                <div className="relative h-[220px] sm:h-[260px] w-full border-b border-slate-200/90">
                  {/* Horizontal Gridlines */}
                  {showGrid && (
                    <div className="absolute inset-0 flex flex-col justify-between pointer-events-none">
                      {yTicks.map((tick, idx) => (
                        <div
                          key={tick}
                          className={`w-full ${
                            idx === yTicks.length - 1
                              ? 'border-t border-transparent'
                              : 'border-t border-dashed border-slate-200/75'
                          }`}
                        />
                      ))}
                    </div>
                  )}

                  {/* Daily Average Reference Line */}
                  {showAverageLine && dailyAverageNum > 0 && (
                    <div
                      className="absolute inset-x-0 border-t border-dashed border-slate-400/70 pointer-events-none z-10 flex justify-end"
                      style={{ bottom: `${avgLineBottomPct}%` }}
                    >
                      <span className="-translate-y-1/2 mr-1 px-2 py-0.5 rounded-md bg-white/95 border border-slate-200/90 text-[10.5px] font-semibold text-slate-600 tabular-nums shadow-2xs">
                        Avg {dailyAverage}/day
                      </span>
                    </div>
                  )}

                  {/* Mode A: Crisp Proportional Bar Chart */}
                  {chartView === 'bar' && (
                    <div
                      className="absolute inset-0 grid items-end px-1 sm:px-2 z-20"
                      style={{
                        gridTemplateColumns: `repeat(${chartData.length}, minmax(0, 1fr))`,
                        gap: timeRange === '30D' ? '4px' : timeRange === '14D' ? '8px' : '12px',
                      }}
                    >
                      {chartData.map((item, idx) => {
                        const isSelected = selectedDay?.date === item.date;
                        const isHovered = hoveredDay?.date === item.date;
                        const heightPct = yMax > 0 ? Math.min(100, (item.applications / yMax) * 100) : 0;
                        const showValueLabel =
                          item.applications > 0 &&
                          (timeRange === '7D' ||
                            timeRange === '14D' ||
                            item.isPeak ||
                            isHovered ||
                            isSelected);

                        const edgeAlign =
                          idx === 0
                            ? 'left-0 translate-x-0'
                            : idx === chartData.length - 1
                              ? 'right-0 translate-x-0'
                              : 'left-1/2 -translate-x-1/2';

                        const tooltipBelow = heightPct > 68;

                        return (
                          <div
                            key={item.date}
                            role="button"
                            tabIndex={0}
                            aria-label={`${item.fullDate}: ${item.applications} applications`}
                            onMouseEnter={() => setHoveredDay(item)}
                            onMouseLeave={() => setHoveredDay(null)}
                            onFocus={() => setHoveredDay(item)}
                            onBlur={() => setHoveredDay(null)}
                            onClick={() => handleDayClick(item)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                handleDayClick(item);
                              }
                            }}
                            className={`relative h-full flex flex-col justify-end items-center rounded-t-lg transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D10043]/30 ${
                              isHovered ? 'bg-slate-100/55' : ''
                            }`}
                          >
                            {/* Clamped Hover Tooltip (never clips outside chart frame) */}
                            {isHovered && (
                              <div
                                className={`absolute ${edgeAlign} z-30 pointer-events-none w-max min-w-[164px] bg-slate-900 text-white px-3.5 py-2.5 rounded-xl shadow-lg border border-slate-800`}
                                style={
                                  tooltipBelow
                                    ? { top: '10px' }
                                    : { bottom: `calc(${Math.max(heightPct, 8)}% + 26px)` }
                                }
                              >
                                <div className="flex items-center justify-between gap-3 mb-1">
                                  <span className="text-[11px] font-semibold text-slate-300">
                                    {item.day}, {item.date}
                                  </span>
                                  <span
                                    className={`text-[11px] font-semibold px-1.5 py-0.5 rounded tabular-nums ${
                                      item.growthTone === 'positive'
                                        ? 'text-emerald-300 bg-emerald-500/20'
                                        : item.growthTone === 'negative'
                                          ? 'text-rose-300 bg-rose-500/20'
                                          : 'text-slate-300 bg-white/10'
                                    }`}
                                  >
                                    {item.growth}
                                  </span>
                                </div>
                                <div className="text-sm font-bold text-white tabular-nums">
                                  {item.applications}{' '}
                                  <span className="font-medium text-slate-300 text-xs">
                                    {item.applications === 1 ? 'application' : 'applications'}
                                  </span>
                                </div>
                                <div className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
                                  {item.percentageOfTotal}% of {numDays}-day volume
                                </div>
                              </div>
                            )}

                            {/* Value Readout Label Above Non-Zero Bar (absolutely positioned so bar height stays 100% proportional) */}
                            {showValueLabel && (
                              <span
                                style={{ bottom: `calc(${Math.max(heightPct, 2)}% + 6px)` }}
                                className={`absolute left-1/2 -translate-x-1/2 pointer-events-none text-[11px] font-semibold tabular-nums leading-none select-none transition-colors ${
                                  isSelected
                                    ? 'text-slate-950'
                                    : item.isPeak || isHovered
                                      ? 'text-[#D10043]'
                                      : 'text-slate-600'
                                }`}
                              >
                                {item.applications}
                              </span>
                            )}

                            {/* Proportional Column Bar */}
                            {item.applications > 0 ? (
                              <div
                                className={`w-full rounded-t-md transition-all duration-300 ${
                                  timeRange === '7D'
                                    ? 'max-w-[40px]'
                                    : timeRange === '14D'
                                      ? 'max-w-[26px]'
                                      : 'max-w-[14px]'
                                } ${
                                  isSelected
                                    ? 'bg-slate-900 ring-2 ring-slate-900/20'
                                    : item.isPeak
                                      ? 'bg-[#D10043]'
                                      : isHovered
                                        ? 'bg-[#D10043]'
                                        : 'bg-rose-300/90'
                                }`}
                                style={{ height: `${Math.max(heightPct, 2)}%` }}
                              />
                            ) : (
                              <div
                                className={`w-full h-[3px] rounded-full transition-colors ${
                                  timeRange === '7D'
                                    ? 'max-w-[40px]'
                                    : timeRange === '14D'
                                      ? 'max-w-[26px]'
                                      : 'max-w-[14px]'
                                } ${isSelected ? 'bg-slate-900' : isHovered ? 'bg-slate-400' : 'bg-slate-200/90'}`}
                              />
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Mode B: Monotone Area / Line Chart with Non-Distorted Circular Markers */}
                  {chartView === 'area' && (
                    <div className="absolute inset-0 z-20">
                      <svg
                        viewBox="0 0 1000 240"
                        preserveAspectRatio="none"
                        className="w-full h-full overflow-visible pointer-events-none"
                      >
                        <defs>
                          <linearGradient id="mariwasaTrendAreaFill" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="#D10043" stopOpacity="0.20" />
                            <stop offset="100%" stopColor="#D10043" stopOpacity="0.01" />
                          </linearGradient>
                        </defs>

                        {areaGeometry.area && (
                          <path d={areaGeometry.area} fill="url(#mariwasaTrendAreaFill)" />
                        )}

                        {areaGeometry.path && (
                          <path
                            d={areaGeometry.path}
                            fill="none"
                            stroke="#D10043"
                            strokeWidth="2.5"
                            vectorEffect="non-scaling-stroke"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        )}
                      </svg>

                      {/* Vertical Hover Crosshair */}
                      {hoveredAreaPt && (
                        <div
                          className="absolute top-0 bottom-0 border-l border-dashed border-[#D10043]/50 pointer-events-none"
                          style={{ left: `${hoveredAreaPt.xPct}%` }}
                        />
                      )}

                      {/* Perfectly Circular HTML Data Point Markers (zero SVG aspect distortion) */}
                      {areaGeometry.points.map((pt) => {
                        const isSelected = selectedDay?.date === pt.data.date;
                        const isHovered = hoveredDay?.date === pt.data.date;
                        const isPeak = pt.data.isPeak;
                        const showDot =
                          timeRange === '7D' ||
                          timeRange === '14D' ||
                          isPeak ||
                          isHovered ||
                          isSelected ||
                          pt.data.applications > 0;

                        if (!showDot) return null;

                        return (
                          <div
                            key={`dot-${pt.data.date}`}
                            className="absolute pointer-events-none -translate-x-1/2 -translate-y-1/2 transition-transform duration-150"
                            style={{ left: `${pt.xPct}%`, top: `${pt.yPct}%` }}
                          >
                            {(isHovered || isSelected) && (
                              <span className="absolute inset-0 -m-1.5 rounded-full bg-[#D10043]/20" />
                            )}
                            <span
                              className={`block rounded-full border-2 transition-all ${
                                isSelected
                                  ? 'w-3.5 h-3.5 bg-slate-900 border-white shadow-sm'
                                  : isHovered
                                    ? 'w-3 h-3 bg-[#D10043] border-white shadow-sm'
                                    : isPeak
                                      ? 'w-2.5 h-2.5 bg-[#D10043] border-white shadow-2xs'
                                      : 'w-2 h-2 bg-white border-[#D10043]'
                              }`}
                            />
                          </div>
                        );
                      })}

                      {/* Full-Height Interactive Vertical Hit Lanes */}
                      <div
                        className="absolute inset-0 grid"
                        style={{ gridTemplateColumns: `repeat(${chartData.length}, minmax(0, 1fr))` }}
                      >
                        {chartData.map((item) => (
                          <button
                            key={`hit-${item.date}`}
                            type="button"
                            aria-label={`${item.fullDate}: ${item.applications} applications`}
                            onMouseEnter={() => setHoveredDay(item)}
                            onMouseLeave={() => setHoveredDay(null)}
                            onFocus={() => setHoveredDay(item)}
                            onBlur={() => setHoveredDay(null)}
                            onClick={() => handleDayClick(item)}
                            className="h-full w-full bg-transparent cursor-pointer focus-visible:outline-none"
                          />
                        ))}
                      </div>

                      {/* Smart Clamped Tooltip in Area Mode */}
                      {hoveredAreaPt && (
                        <div
                          className="absolute pointer-events-none z-30 transition-all duration-150 ease-out"
                          style={{
                            left: `${hoveredAreaPt.xPct}%`,
                            top: `${hoveredAreaPt.yPct}%`,
                            transform: `translate(${
                              hoveredAreaPt.xPct < 14
                                ? '0%'
                                : hoveredAreaPt.xPct > 86
                                  ? '-100%'
                                  : '-50%'
                            }, ${hoveredAreaPt.yPct < 36 ? '16px' : 'calc(-100% - 14px)'})`,
                          }}
                        >
                          <div className="bg-slate-900 text-white px-3.5 py-2.5 rounded-xl shadow-lg border border-slate-800 min-w-[164px]">
                            <div className="flex items-center justify-between gap-3 mb-1">
                              <span className="text-[11px] font-semibold text-slate-300 whitespace-nowrap">
                                {hoveredAreaPt.data.day}, {hoveredAreaPt.data.date}
                              </span>
                              <span
                                className={`text-[11px] font-semibold px-1.5 py-0.5 rounded tabular-nums ${
                                  hoveredAreaPt.data.growthTone === 'positive'
                                    ? 'text-emerald-300 bg-emerald-500/20'
                                    : hoveredAreaPt.data.growthTone === 'negative'
                                      ? 'text-rose-300 bg-rose-500/20'
                                      : 'text-slate-300 bg-white/10'
                                }`}
                              >
                                {hoveredAreaPt.data.growth}
                              </span>
                            </div>
                            <div className="text-sm font-bold text-white tabular-nums">
                              {hoveredAreaPt.data.applications}{' '}
                              <span className="font-medium text-slate-300 text-xs">
                                {hoveredAreaPt.data.applications === 1 ? 'application' : 'applications'}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
                              {hoveredAreaPt.data.percentageOfTotal}% of {numDays}-day volume
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Aligned X-Axis Date Labels */}
                <div
                  className={`grid pt-3 ${chartView === 'bar' ? 'px-1 sm:px-2' : ''}`}
                  style={{
                    gridTemplateColumns: `repeat(${chartData.length}, minmax(0, 1fr))`,
                    gap: chartView === 'bar' ? (timeRange === '30D' ? '4px' : timeRange === '14D' ? '8px' : '12px') : '0px',
                  }}
                >
                  {chartData.map((item, idx) => {
                    const isSelected = selectedDay?.date === item.date;
                    const isHovered = hoveredDay?.date === item.date;
                    const showLabel =
                      timeRange === '7D' ||
                      (timeRange === '14D' && (idx % 2 === 0 || idx === chartData.length - 1)) ||
                      (timeRange === '30D' && (idx % 5 === 0 || idx === chartData.length - 1));

                    return (
                      <button
                        key={`x-${item.date}`}
                        type="button"
                        onClick={() => handleDayClick(item)}
                        onMouseEnter={() => setHoveredDay(item)}
                        onMouseLeave={() => setHoveredDay(null)}
                        className={`flex flex-col items-center justify-center text-center cursor-pointer transition-colors ${
                          showLabel || isSelected || isHovered ? 'visible' : 'invisible'
                        }`}
                      >
                        <span
                          className={`text-[11.5px] leading-tight whitespace-nowrap ${
                            isSelected || isHovered
                              ? 'text-[#D10043] font-semibold'
                              : 'text-slate-700 font-medium'
                          }`}
                        >
                          {timeRange === '7D' ? item.day : item.date}
                        </span>
                        {timeRange === '7D' && (
                          <span className="text-[11px] text-slate-400 font-medium leading-tight mt-0.5 whitespace-nowrap tabular-nums">
                            {item.date}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Clean Chart Legend Footer */}
        <div className="px-4 sm:px-6 py-3.5 border-t border-slate-100 bg-slate-50/50 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500 rounded-b-2xl">
          <div className="flex items-center gap-4 flex-wrap">
            <span className="inline-flex items-center gap-1.5 font-medium text-slate-600">
              <span className="w-2.5 h-2.5 rounded-xs bg-rose-300/90" />
              Daily volume
            </span>
            <span className="inline-flex items-center gap-1.5 font-medium text-slate-600">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#D10043]" />
              Peak day
            </span>
            <span className="inline-flex items-center gap-1.5 font-medium text-slate-600">
              <span className="w-2.5 h-2.5 rounded-xs bg-slate-900" />
              Selected
            </span>
          </div>

          <span className="text-slate-500 font-medium">
            Click any {chartView === 'bar' ? 'bar' : 'date'} to inspect daily stage breakdown
          </span>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* Row 5: Actionable Hiring Intelligence / Priority Queue                */}
      {/* ===================================================================== */}
      <section
        aria-label={recommendation.title}
        className="bg-white border border-slate-200/85 rounded-2xl p-4 sm:p-6 text-slate-900 shadow-[0_1px_3px_rgba(15,23,42,0.04)]"
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5 sm:gap-6">
          {/* Left: Context & Narrative */}
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-3 mb-3 flex-wrap">
              <div className="w-10 h-10 rounded-xl bg-rose-50 border border-rose-100/90 flex items-center justify-center shrink-0">
                <Sparkles size={18} className="text-[#D10043]" />
              </div>
              <span className="text-xs font-semibold px-3 py-1 rounded-full bg-rose-50 text-[#D10043] border border-rose-200/70 whitespace-nowrap">
                {recommendation.badge}
              </span>
            </div>

            <h3 className="text-base sm:text-lg font-semibold tracking-tight text-slate-950 mb-1.5 leading-snug">
              {recommendation.title}
            </h3>

            <p className="text-slate-600 text-[13.5px] leading-relaxed max-w-3xl">
              {recommendation.description}
            </p>
          </div>

          {/* Right: Balanced KPI Cards + Primary CTA */}
          <div className="flex flex-col gap-3.5 w-full lg:w-[420px] shrink-0">
            <div className="grid grid-cols-3 gap-2 sm:gap-3">
              <div className="bg-slate-50/80 border border-slate-200/80 rounded-xl px-2 sm:px-3 py-2.5 sm:py-3 text-center min-w-0">
                <span className="text-[11px] sm:text-xs font-medium text-slate-500 block mb-1 leading-tight">
                  Pending
                </span>
                <span className="text-base sm:text-lg font-bold text-slate-950 tabular-nums">
                  {pendingCount}
                </span>
              </div>
              <div className="bg-slate-50/80 border border-slate-200/80 rounded-xl px-2 sm:px-3 py-2.5 sm:py-3 text-center min-w-0">
                <span className="text-[11px] sm:text-xs font-medium text-slate-500 block mb-1 leading-tight">
                  Avg score
                </span>
                <span className="text-base sm:text-lg font-bold text-slate-950 tabular-nums">
                  {totalBackendApps > 0 ? `${averageScore}%` : '—'}
                </span>
              </div>
              <div className="bg-slate-50/80 border border-slate-200/80 rounded-xl px-2 sm:px-3 py-2.5 sm:py-3 text-center min-w-0">
                <span className="text-[11px] sm:text-xs font-medium text-slate-500 block mb-1 leading-tight">
                  Top match
                </span>
                <span className="text-base sm:text-lg font-bold text-slate-950 tabular-nums">
                  {topMatchScore > 0 ? `${topMatchScore}%` : '—'}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => navigate(recommendation.targetUrl)}
              className="w-full h-10 bg-[#D10043] hover:bg-[#b00038] text-white px-5 rounded-xl font-semibold text-[13px] inline-flex items-center justify-center gap-2 transition-colors group cursor-pointer shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D10043]/40"
            >
              <span>{recommendation.buttonLabel}</span>
              <ChevronRight size={15} className="group-hover:translate-x-0.5 transition-transform shrink-0" />
            </button>
          </div>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* Row 6: Position & Skills Breakdowns Side-by-Side (1 col < xl, 2 cols xl+) */}
      {/* ===================================================================== */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 sm:gap-6 items-stretch">
        <MetricBreakdownCard
          testId="applicants-per-position-card"
          icon={<Briefcase size={18} className="text-[#D10043]" />}
          iconContainerClassName="bg-rose-50 border-rose-100/90"
          title="Applicants per Position"
          subtitle="Candidate intake volume and average match quality per active role."
          badgeText={`${positionData.length} ${positionData.length === 1 ? 'role' : 'roles'}`}
          badgeClassName="bg-rose-50 text-[#D10043] border-rose-100"
          emptyText="No position application data yet."
          searchPlaceholder="Filter positions"
          itemNounSingular="role"
          itemNounPlural="roles"
          columnLeftLabel="Rank & Position"
          columnMidLabel="Avg Match"
          columnRightLabel="Applicants"
          sortOptions={POSITION_SORT_OPTIONS}
          sortItems={sortPositionItems}
          kpis={positionKpis}
          items={positionData}
          initialLimit={8}
          accentRankClassName="bg-rose-50 text-[#D10043] border-rose-200/80"
          onItemClick={(pos) =>
            navigate(`/hr/screeningportal?job=${encodeURIComponent(pos.label)}`)
          }
          onViewAllClick={() => navigate('/hr/screeningportal')}
          renderMidBadge={(pos) => {
            if (pos.avg_score === undefined || pos.avg_score === null) {
              return <span className="text-xs text-slate-400 font-medium">—</span>;
            }
            const avg = Math.round(Number(pos.avg_score));
            const pillClass =
              avg >= 80
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200/80'
                : avg >= 60
                  ? 'bg-amber-50 text-amber-700 border-amber-200/80'
                  : 'bg-slate-100 text-slate-600 border-slate-200/80';
            return (
              <span
                className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11.5px] font-semibold tabular-nums whitespace-nowrap ${pillClass}`}
              >
                {avg}% avg
              </span>
            );
          }}
          renderRightValue={(pos) => (
            <span className="inline-flex items-baseline gap-1">
              <span className="text-[13.5px] font-bold text-slate-950">{pos.value}</span>
              <span className="text-xs font-medium text-slate-500">({pos.percentage})</span>
            </span>
          )}
        />

        <MetricBreakdownCard
          testId="skills-distribution-card"
          icon={<Layers size={18} className="text-blue-600" />}
          iconContainerClassName="bg-blue-50 border-blue-100/90"
          title="Skills Distribution"
          subtitle={`Top extracted competencies across ${totalBackendApps} candidate submissions.`}
          badgeText={`${skillsData.length} ${skillsData.length === 1 ? 'skill' : 'skills'}`}
          badgeClassName="bg-blue-50 text-blue-700 border-blue-100"
          emptyText="No extracted skill records yet."
          searchPlaceholder="Filter skills"
          itemNounSingular="skill"
          itemNounPlural="skills"
          columnLeftLabel="Rank & Competency"
          columnMidLabel="Pool Share"
          columnRightLabel="Candidates"
          sortOptions={SKILL_SORT_OPTIONS}
          sortItems={sortSkillItems}
          kpis={skillKpis}
          items={skillsData}
          initialLimit={8}
          accentRankClassName="bg-blue-50 text-blue-700 border-blue-200/80"
          onItemClick={(skill) =>
            navigate(`/hr/screeningportal?search=${encodeURIComponent(skill.label)}`)
          }
          onViewAllClick={() => navigate('/hr/screeningportal')}
          renderMidBadge={(skill) => (
            <span className="inline-flex items-center px-2 py-0.5 rounded-md border bg-blue-50/80 text-blue-700 border-blue-200/75 text-[11.5px] font-semibold tabular-nums whitespace-nowrap">
              {skill.percentage}
            </span>
          )}
          renderRightValue={(skill) => (
            <span className="inline-flex items-baseline gap-1">
              <span className="text-[13.5px] font-bold text-slate-950">{skill.value}</span>
              <span className="text-xs font-medium text-slate-500">
                {skill.value === 1 ? 'app' : 'apps'}
              </span>
            </span>
          )}
        />
      </div>
    </div>
  );
};

export default ApplicationTrends;
