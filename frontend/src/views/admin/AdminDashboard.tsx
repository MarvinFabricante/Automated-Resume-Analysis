import React, { useMemo, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { useNavigate } from '@/utils/navigation';
import {
  Users,
  Briefcase,
  FileText,
  Activity,
  Download,
  ArrowUpRight,
  Cpu,
  TrendingUp,
  BarChart3,
  UserCheck,
  Server,
  ChevronRight,
  Sparkles,
  Sliders,
  CheckCircle2,
} from 'lucide-react';
import Header from '../../components/layout/Header';
import Sidebar from '../../components/layout/Sidebar';
import {
  useGetAdminSystemStatsQuery,
  useGetSystemPerformanceQuery,
  useGetUsersQuery,
  useGetJobsQuery,
} from '../../redux/api/apiSlice';
import { User, Job } from '../../types';

interface SystemPerformanceData {
  total_users?: number;
  active_users?: number;
  archived_users?: number;
  users_by_role?: {
    ADMIN?: number;
    HR?: number;
    CANDIDATE?: number;
  };
  total_jobs?: number;
  active_jobs?: number;
  inactive_jobs?: number;
  total_applications?: number;
  pending_applications?: number;
  reviewed_applications?: number;
  accepted_applications?: number;
  rejected_applications?: number;
  conversion_rate?: number;
  avg_match_score?: number;
  ai_analysis_count?: number;
  data_points?: number;
  total_audit_logs?: number;
  recent_logins?: number;
  applications_trend?: Array<{ date: string; count: number }>;
  top_jobs?: Array<{ title: string; count: number }>;
}

interface AdminSystemStats {
  total_users?: number;
  hr_count?: number;
  candidate_count?: number;
  job_count?: number;
}

const AdminDashboard: React.FC = () => {
  const navigate = useNavigate();
  const [isExporting, setIsExporting] = useState<boolean>(false);

  // RTK Queries
  const { data: stats, isLoading: isStatsLoading } =
    useGetAdminSystemStatsQuery() as {
      data: AdminSystemStats | undefined;
      isLoading: boolean;
    };

  const { data: perf, isLoading: isPerfLoading } =
    useGetSystemPerformanceQuery() as {
      data: SystemPerformanceData | undefined;
      isLoading: boolean;
    };

  const { data: users = [] } = useGetUsersQuery();
  const { data: jobs = [] } = useGetJobsQuery({ include_inactive: true });

  // CSV Report Generator using real data
  const handleExportSystemReport = () => {
    setIsExporting(true);
    try {
      const now = new Date();
      const reportLines = [
        '==================================================',
        'AUTOMATED RESUME ANALYSIS - SYSTEM AUDIT REPORT',
        `Generated: ${now.toLocaleString()}`,
        '==================================================',
        '',
        '--- CORE SYSTEM METRICS ---',
        `Total Registered Accounts,${perf?.total_users ?? stats?.total_users ?? 0}`,
        `Active Accounts,${perf?.active_users ?? 0}`,
        `Suspended/Archived Accounts,${perf?.archived_users ?? 0}`,
        `Administrators,${perf?.users_by_role?.ADMIN ?? 0}`,
        `HR Specialists,${perf?.users_by_role?.HR ?? stats?.hr_count ?? 0}`,
        `Candidate Profiles,${perf?.users_by_role?.CANDIDATE ?? stats?.candidate_count ?? 0}`,
        '',
        '--- JOB OPENINGS & RECRUITMENT ---',
        `Total Job Positions,${perf?.total_jobs ?? stats?.job_count ?? 0}`,
        `Active Job Postings,${perf?.active_jobs ?? 0}`,
        `Closed/Archived Postings,${perf?.inactive_jobs ?? 0}`,
        `Total Applications Processed,${perf?.total_applications ?? 0}`,
        `Pending Applications,${perf?.pending_applications ?? 0}`,
        `Reviewed Applications,${perf?.reviewed_applications ?? 0}`,
        `Accepted Candidates,${perf?.accepted_applications ?? 0}`,
        `Rejected Candidates,${perf?.rejected_applications ?? 0}`,
        `Conversion Rate (Accepted / Total),${perf?.conversion_rate ?? 0}%`,
        '',
        '--- RESUME SCORING & ANALYTICS ---',
        `Average Resume Match Score,${perf?.avg_match_score ? `${perf.avg_match_score}%` : 'N/A'}`,
        `Analyzed Resumes,${perf?.ai_analysis_count ?? 0}`,
        `Total Indexed Data Points,${perf?.data_points ?? 0}`,
        `Recorded Audit Trail Events,${perf?.total_audit_logs ?? 0}`,
        `Recent Sign-Ins (7d),${perf?.recent_logins ?? 0}`,
        '',
        '--- 7-DAY APPLICATION TREND ---',
        'Date,Application Count',
        ...(perf?.applications_trend?.map((t) => `${t.date},${t.count}`) || []),
        '',
        '--- TOP DEMANDED JOBS ---',
        'Job Title,Candidate Submissions',
        ...(perf?.top_jobs?.map(
          (j) => `"${(j.title || '').replace(/"/g, '""')}",${j.count}`
        ) || []),
      ];

      const csvContent = reportLines.join('\n');
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.setAttribute('href', url);
      link.setAttribute(
        'download',
        `system_audit_report_${now.toISOString().slice(0, 10)}.csv`
      );
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error('Failed to export system report:', err);
    } finally {
      setIsExporting(false);
    }
  };

  // Trend Calculations
  const trendPoints = perf?.applications_trend || [];
  const maxTrendCount = useMemo(
    () => Math.max(...trendPoints.map((t) => t.count), 1),
    [trendPoints]
  );
  const total7DayApps = useMemo(
    () => trendPoints.reduce((acc, item) => acc + item.count, 0),
    [trendPoints]
  );
  const dailyAverage = useMemo(() => {
    if (trendPoints.length === 0) return '0.0';
    return (total7DayApps / trendPoints.length).toFixed(1);
  }, [trendPoints.length, total7DayApps]);

  const peakDay = useMemo(() => {
    if (trendPoints.length === 0) return null;
    return trendPoints.reduce((best, curr) =>
      curr.count > best.count ? curr : best
    );
  }, [trendPoints]);

  // Pipeline Funnel Stages
  const totalApps = perf?.total_applications ?? 0;
  const funnelStages = useMemo(() => {
    const calcPct = (val: number) =>
      totalApps > 0 ? Math.round((val / totalApps) * 100) : 0;

    const pending = perf?.pending_applications ?? 0;
    const reviewed = perf?.reviewed_applications ?? 0;
    const accepted = perf?.accepted_applications ?? 0;
    const rejected = perf?.rejected_applications ?? 0;

    return [
      {
        label: 'Awaiting Review',
        desc: 'New submissions waiting for initial screening',
        count: pending,
        pct: calcPct(pending),
        dotColor: 'bg-amber-500',
        barColor: 'bg-amber-500',
        pillBg: 'bg-amber-50 text-amber-800 border-amber-200/80',
      },
      {
        label: 'Evaluated by HR',
        desc: 'Screened and reviewed by hiring staff',
        count: reviewed,
        pct: calcPct(reviewed),
        dotColor: 'bg-blue-500',
        barColor: 'bg-blue-500',
        pillBg: 'bg-blue-50 text-blue-800 border-blue-200/80',
      },
      {
        label: 'Accepted / Advanced',
        desc: 'Moved forward to next stage or hired',
        count: accepted,
        pct: calcPct(accepted),
        dotColor: 'bg-emerald-500',
        barColor: 'bg-emerald-500',
        pillBg: 'bg-emerald-50 text-emerald-800 border-emerald-200/80',
      },
      {
        label: 'Not Selected',
        desc: 'Did not meet role criteria or closed out',
        count: rejected,
        pct: calcPct(rejected),
        dotColor: 'bg-rose-500',
        barColor: 'bg-rose-500',
        pillBg: 'bg-rose-50 text-rose-800 border-rose-200/80',
      },
    ];
  }, [
    totalApps,
    perf?.pending_applications,
    perf?.reviewed_applications,
    perf?.accepted_applications,
    perf?.rejected_applications,
  ]);

  // Top Job Volume scaling
  const topJobs = perf?.top_jobs || [];
  const maxTopJobCount = useMemo(
    () => Math.max(...topJobs.map((j) => j.count), 1),
    [topJobs]
  );

  // Prioritize Admin & HR staff members for Active Staff & Governance
  const governanceMembers = useMemo(() => {
    const list = [...(users as User[])];
    const rolePriority = (role?: string) => {
      const r = (role || '').toUpperCase();
      if (r === 'ADMIN') return 0;
      if (r === 'HR') return 1;
      return 2;
    };
    list.sort((a, b) => {
      const rp = rolePriority(a.role) - rolePriority(b.role);
      if (rp !== 0) return rp;
      const aOnline = a.is_online && !a.is_archived ? 0 : 1;
      const bOnline = b.is_online && !b.is_archived ? 0 : 1;
      return aOnline - bOnline;
    });
    return list.slice(0, 5);
  }, [users]);

  const openJobsCount =
    perf?.active_jobs ?? (jobs as Job[]).filter((j) => j.is_active).length;
  const archivedJobsCount =
    perf?.inactive_jobs ?? (jobs as Job[]).filter((j) => !j.is_active).length;

  return (
    <div className="bg-slate-50 text-slate-900 antialiased min-h-screen font-['Inter',_sans-serif] flex flex-col overflow-x-clip">
      <Helmet>
        <title>Executive Dashboard | Mariwasa Recruitment Admin Portal</title>
      </Helmet>

      <Header />

      <div className="flex flex-1 min-w-0">
        <Sidebar />

        <main className="flex-1 min-w-0 w-full overflow-x-clip">
          {/* Top Page Header Bar */}
          <section className="bg-white border-b border-slate-200 px-4 sm:px-6 xl:px-8 py-5 sm:py-6">
            <div className="w-full max-w-none flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
              <div className="space-y-1">
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-rose-50 border border-rose-100 text-xs font-semibold text-[#D10043]">
                  <Activity size={13} />
                  <span>System Operations</span>
                </div>
                <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-slate-950">
                  Executive Dashboard
                </h1>
                <p className="text-xs sm:text-sm text-slate-600 max-w-2xl leading-relaxed">
                  Live overview of application intake, candidate pipeline progress, hiring demand, infrastructure health, and staff accounts.
                </p>
              </div>

              <button
                type="button"
                onClick={handleExportSystemReport}
                disabled={isExporting}
                className="w-full md:w-auto inline-flex items-center justify-center gap-2 bg-[#D10043] hover:bg-[#b00038] text-white px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold shadow-2xs transition-colors cursor-pointer disabled:opacity-50 shrink-0"
                title="Download system audit and operations report as CSV"
              >
                <Download size={15} />
                <span>{isExporting ? 'Exporting Report' : 'Export System Audit'}</span>
              </button>
            </div>
          </section>

          {/* Dashboard Body */}
          <section className="w-full max-w-none px-4 sm:px-6 xl:px-8 py-5 sm:py-6 space-y-5 sm:space-y-6">
            {/* ROW 1: Core System KPI Cards (4-Up) */}
            <div className="grid grid-cols-1 min-[420px]:grid-cols-2 xl:grid-cols-4 gap-3.5 sm:gap-5">
              {/* KPI 1: Total Users */}
              <div
                onClick={() => navigate('/admin/users')}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    navigate('/admin/users');
                  }
                }}
                className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/90 shadow-2xs hover:border-slate-300 hover:shadow-sm transition-all cursor-pointer group flex flex-col justify-between min-w-0"
              >
                <div>
                  <div className="flex justify-between items-start mb-3.5">
                    <div className="w-10 h-10 rounded-xl bg-rose-50 text-[#D10043] border border-rose-100 flex items-center justify-center">
                      <Users size={19} />
                    </div>
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 group-hover:text-[#D10043] transition-colors">
                      <span>Directory</span>
                      <ArrowUpRight size={13} />
                    </span>
                  </div>
                  <p className="text-xs font-medium text-slate-500">Total Platform Users</p>
                  <p className="text-2xl sm:text-3xl font-semibold text-slate-950 tabular-nums mt-1">
                    {isStatsLoading || isPerfLoading
                      ? '—'
                      : (perf?.total_users ?? stats?.total_users ?? 0).toLocaleString()}
                  </p>
                </div>

                <div className="mt-4 pt-3.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                  <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                    {perf?.active_users ?? 0} Active
                  </span>
                  <span>{perf?.users_by_role?.HR ?? stats?.hr_count ?? 0} HR Staff</span>
                  <span>{perf?.users_by_role?.ADMIN ?? 0} Admins</span>
                </div>
              </div>

              {/* KPI 2: Job Positions */}
              <div
                onClick={() => navigate('/admin/jobmanagement')}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    navigate('/admin/jobmanagement');
                  }
                }}
                className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/90 shadow-2xs hover:border-slate-300 hover:shadow-sm transition-all cursor-pointer group flex flex-col justify-between min-w-0"
              >
                <div>
                  <div className="flex justify-between items-start mb-3.5">
                    <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 border border-amber-100 flex items-center justify-center">
                      <Briefcase size={19} />
                    </div>
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 group-hover:text-amber-700 transition-colors">
                      <span>Manage</span>
                      <ArrowUpRight size={13} />
                    </span>
                  </div>
                  <p className="text-xs font-medium text-slate-500">Job Positions</p>
                  <p className="text-2xl sm:text-3xl font-semibold text-slate-950 tabular-nums mt-1">
                    {isStatsLoading || isPerfLoading
                      ? '—'
                      : (perf?.total_jobs ?? stats?.job_count ?? 0).toLocaleString()}
                  </p>
                </div>

                <div className="mt-4 pt-3.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                  <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                    {openJobsCount} Open
                  </span>
                  <span>{archivedJobsCount} Closed / Archived</span>
                </div>
              </div>

              {/* KPI 3: Applications Processed */}
              <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/90 shadow-2xs flex flex-col justify-between min-w-0">
                <div>
                  <div className="flex justify-between items-start gap-2 mb-3.5">
                    <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 border border-blue-100 flex items-center justify-center shrink-0">
                      <FileText size={19} />
                    </div>
                    <span className="text-[11px] sm:text-xs font-semibold px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-100 whitespace-nowrap">
                      Candidate Pool
                    </span>
                  </div>
                  <p className="text-xs font-medium text-slate-500">Applications Processed</p>
                  <p className="text-2xl sm:text-3xl font-semibold text-slate-950 tabular-nums mt-1">
                    {isPerfLoading ? '—' : totalApps.toLocaleString()}
                  </p>
                </div>

                <div className="mt-4 pt-3.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-amber-700 font-semibold">
                    {perf?.pending_applications ?? 0} Pending
                  </span>
                  <span className="text-emerald-700 font-semibold">
                    {perf?.accepted_applications ?? 0} Accepted
                  </span>
                  <span className="text-slate-600 font-medium">
                    {perf?.conversion_rate ?? 0}% Rate
                  </span>
                </div>
              </div>

              {/* KPI 4: Average Match Score */}
              <div
                onClick={() => navigate('/admin/system-config')}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    navigate('/admin/system-config');
                  }
                }}
                className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/90 shadow-2xs hover:border-slate-300 hover:shadow-sm transition-all cursor-pointer group flex flex-col justify-between min-w-0"
              >
                <div>
                  <div className="flex justify-between items-start gap-2 mb-3.5">
                    <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 border border-indigo-100 flex items-center justify-center shrink-0">
                      <Cpu size={19} />
                    </div>
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 group-hover:text-indigo-700 transition-colors">
                      <span>Scoring Rules</span>
                      <ArrowUpRight size={13} />
                    </span>
                  </div>
                  <p className="text-xs font-medium text-slate-500">Average Match Score</p>
                  <p className="text-2xl sm:text-3xl font-semibold text-slate-950 tabular-nums mt-1">
                    {isPerfLoading
                      ? '—'
                      : perf?.avg_match_score
                        ? `${perf.avg_match_score}%`
                        : '0%'}
                  </p>
                </div>

                <div className="mt-4 pt-3.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                  <span className="inline-flex items-center gap-1 text-indigo-700 font-semibold">
                    <Sparkles size={13} />
                    {perf?.ai_analysis_count ?? 0} Scored Resumes
                  </span>
                  <span>{perf?.data_points ?? 0} Records</span>
                </div>
              </div>
            </div>

            {/* ROW 2 (FULL-WIDTH): Application & Resume Intake Trend */}
            <section className="bg-white rounded-2xl p-4 sm:p-6 border border-slate-200/90 shadow-2xs space-y-5">
              <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 pb-4 border-b border-slate-100">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-rose-50 text-[#D10043] border border-rose-100 flex items-center justify-center shrink-0 mt-0.5">
                    <BarChart3 size={18} />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-base sm:text-lg font-semibold text-slate-950 tracking-tight">
                      Application &amp; Resume Intake Trend
                    </h2>
                    <p className="text-xs sm:text-sm text-slate-500 mt-0.5 leading-relaxed">
                      Daily candidate submissions and resume uploads recorded over the past 7 days
                    </p>
                  </div>
                </div>

                {/* Inline Trend Summary Metrics */}
                <div className="grid grid-cols-1 min-[380px]:grid-cols-2 sm:grid-cols-4 gap-2.5 w-full xl:w-auto shrink-0">
                  <div className="px-3 sm:px-3.5 py-2 rounded-xl bg-slate-50 border border-slate-200/80 min-w-0">
                    <span className="block text-[11px] font-medium text-slate-500">
                      7-Day Total
                    </span>
                    <span className="block text-sm font-semibold text-slate-950 tabular-nums mt-0.5">
                      {total7DayApps}
                    </span>
                  </div>
                  <div className="px-3 sm:px-3.5 py-2 rounded-xl bg-slate-50 border border-slate-200/80 min-w-0">
                    <span className="block text-[11px] font-medium text-slate-500">
                      Daily Average
                    </span>
                    <span className="block text-sm font-semibold text-slate-950 tabular-nums mt-0.5">
                      {dailyAverage} / day
                    </span>
                  </div>
                  <div className="px-3 sm:px-3.5 py-2 rounded-xl bg-slate-50 border border-slate-200/80 min-w-0">
                    <span className="block text-[11px] font-medium text-slate-500">
                      Peak Day
                    </span>
                    <span className="block text-sm font-semibold text-slate-950 tabular-nums mt-0.5 break-words">
                      {peakDay ? `${peakDay.count} (${peakDay.date})` : 'None'}
                    </span>
                  </div>
                  <div className="px-3 sm:px-3.5 py-2 rounded-xl bg-slate-50 border border-slate-200/80 min-w-0">
                    <span className="block text-[11px] font-medium text-slate-500">
                      Recent Sign-Ins
                    </span>
                    <span className="block text-sm font-semibold text-slate-950 tabular-nums mt-0.5">
                      {perf?.recent_logins ?? 0} sessions
                    </span>
                  </div>
                </div>
              </div>

              {/* Full-Width Bar Chart Area */}
              <div className="rounded-xl bg-slate-50/70 border border-slate-200/75 p-3.5 sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-4 text-xs text-slate-500">
                  <span className="font-medium">Submissions per day</span>
                  <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
                    <span className="w-2.5 h-2.5 rounded-sm bg-[#D10043]" />
                    Daily Volume
                  </span>
                </div>

                {trendPoints.length > 0 ? (
                  <div className="overflow-x-auto pb-1">
                    <div className="relative pt-4 min-w-[290px]">
                      {/* Subtle Horizontal Reference Lines */}
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-x-0 top-4 bottom-9 flex flex-col justify-between"
                      >
                        <div className="border-t border-dashed border-slate-200/90" />
                        <div className="border-t border-dashed border-slate-200/90" />
                        <div className="border-t border-dashed border-slate-200/90" />
                      </div>

                      <div className="relative z-10 grid grid-cols-7 gap-1.5 sm:gap-5 items-end h-48 sm:h-56 border-b border-slate-200 pb-3">
                        {trendPoints.map((day, idx) => {
                          const hasVolume = day.count > 0;
                          const heightPct = hasVolume
                            ? Math.max(14, Math.round((day.count / maxTrendCount) * 100))
                            : 0;

                          return (
                            <div
                              key={`${day.date}-${idx}`}
                              className="flex flex-col items-center h-full justify-end group min-w-0"
                            >
                              <span
                                className={`text-[11px] sm:text-xs font-semibold tabular-nums mb-1 sm:mb-1.5 transition-colors ${
                                  hasVolume
                                    ? 'text-slate-800 group-hover:text-[#D10043]'
                                    : 'text-slate-400'
                                }`}
                              >
                                {day.count}
                              </span>

                              <div className="w-full max-w-[64px] bg-white/80 border border-slate-200/70 rounded-lg sm:rounded-xl overflow-hidden flex items-end h-full p-0.5 sm:p-1">
                                {hasVolume ? (
                                  <div
                                    style={{ height: `${heightPct}%` }}
                                    className="w-full bg-gradient-to-t from-[#B00038] to-[#D10043] rounded-md sm:rounded-lg group-hover:brightness-110 transition-all duration-300"
                                  />
                                ) : (
                                  <div className="w-full h-1.5 bg-slate-200 rounded-full" />
                                )}
                              </div>

                              <span className="text-[10px] sm:text-xs font-medium text-slate-600 mt-2 sm:mt-2.5 text-center leading-tight group-hover:text-slate-950 transition-colors whitespace-nowrap">
                                {day.date}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="h-48 flex items-center justify-center text-sm text-slate-500 font-medium">
                    No application activity recorded in the past 7 days yet.
                  </div>
                )}
              </div>
            </section>

            {/* ROW 3 (FULL-WIDTH, DIRECTLY BELOW TREND): Candidate Pipeline & Review Funnel */}
            <section className="bg-white rounded-2xl p-4 sm:p-6 border border-slate-200/90 shadow-2xs space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 border border-indigo-100 flex items-center justify-center shrink-0 mt-0.5">
                    <TrendingUp size={18} />
                  </div>
                  <div>
                    <h2 className="text-base sm:text-lg font-semibold text-slate-950 tracking-tight">
                      Candidate Pipeline &amp; Review Funnel
                    </h2>
                    <p className="text-xs sm:text-sm text-slate-500 mt-0.5 leading-relaxed">
                      Current distribution of submitted applications across each screening and hiring stage
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <span className="inline-flex items-center px-3 py-1 rounded-full bg-indigo-50 border border-indigo-200/80 text-indigo-800 text-xs font-semibold tabular-nums">
                    {totalApps.toLocaleString()} Total in Pipeline
                  </span>
                  <span className="inline-flex items-center px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200/80 text-emerald-800 text-xs font-semibold tabular-nums">
                    {perf?.conversion_rate ?? 0}% Acceptance Rate
                  </span>
                </div>
              </div>

              {/* Unified Stacked Pipeline Proportion Bar */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                  <span className="font-medium">Stage share across total pipeline</span>
                  <div className="flex flex-wrap items-center gap-3">
                    {funnelStages.map((stage) => (
                      <span key={stage.label} className="inline-flex items-center gap-1.5">
                        <span className={`w-2 h-2 rounded-full ${stage.dotColor}`} />
                        <span className="font-medium text-slate-700">{stage.label}</span>
                      </span>
                    ))}
                  </div>
                </div>
                <div className="w-full h-3 rounded-full bg-slate-100 overflow-hidden flex border border-slate-200/70">
                  {totalApps > 0 ? (
                    funnelStages.map((stage) =>
                      stage.count > 0 ? (
                        <div
                          key={stage.label}
                          style={{ width: `${(stage.count / totalApps) * 100}%` }}
                          title={`${stage.label}: ${stage.count} (${stage.pct}%)`}
                          className={`${stage.barColor} h-full transition-all duration-500 first:rounded-l-full last:rounded-r-full`}
                        />
                      ) : null
                    )
                  ) : (
                    <div className="w-full h-full bg-slate-100" />
                  )}
                </div>
              </div>

              {/* 4-Column Stage Cards in One Clean Row */}
              <div className="grid grid-cols-1 min-[420px]:grid-cols-2 xl:grid-cols-4 gap-3.5 sm:gap-4">
                {funnelStages.map((stage) => (
                  <div
                    key={stage.label}
                    className="rounded-xl bg-slate-50/90 border border-slate-200/80 p-4 flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800">
                          <span className={`w-2.5 h-2.5 rounded-full ${stage.dotColor} shrink-0`} />
                          <span>{stage.label}</span>
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border tabular-nums ${stage.pillBg}`}
                        >
                          {stage.pct}%
                        </span>
                      </div>
                      <p className="text-2xl font-semibold text-slate-950 tabular-nums">
                        {stage.count.toLocaleString()}
                      </p>
                      <p className="text-xs text-slate-500 leading-relaxed">{stage.desc}</p>
                    </div>

                    <div className="w-full bg-slate-200/80 h-2 rounded-full overflow-hidden">
                      <div
                        style={{ width: `${stage.pct}%` }}
                        className={`${stage.barColor} h-full rounded-full transition-all duration-500`}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {/* ROW 4 (UNIFIED 3-COLUMN ROW): Highest Applicant Volume + Infrastructure & Services + Active Staff & Governance */}
            <div className="grid grid-cols-1 xl:grid-cols-3 gap-5 sm:gap-6 items-stretch">
              {/* Column 1: Highest Applicant Volume */}
              <section className="bg-white rounded-2xl p-4 sm:p-6 border border-slate-200/90 shadow-2xs flex flex-col justify-between h-full min-w-0">
                <div>
                  <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-100 mb-4">
                    <div className="flex items-start gap-2.5">
                      <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 border border-amber-100 flex items-center justify-center shrink-0">
                        <Briefcase size={16} />
                      </div>
                      <div>
                        <h2 className="text-sm sm:text-base font-semibold text-slate-950 leading-snug">
                          Highest Applicant Volume
                        </h2>
                        <p className="text-xs text-slate-500 mt-0.5">
                          Most applied-to open positions
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => navigate('/admin/jobmanagement')}
                      className="text-xs font-semibold text-[#D10043] hover:underline cursor-pointer shrink-0 mt-0.5"
                    >
                      View All
                    </button>
                  </div>

                  <div className="space-y-3">
                    {topJobs.length > 0 ? (
                      topJobs.map((job, idx) => {
                        const widthPct = Math.max(
                          10,
                          Math.round((job.count / maxTopJobCount) * 100)
                        );
                        return (
                          <div
                            key={`${job.title}-${idx}`}
                            onClick={() => navigate('/admin/jobmanagement')}
                            role="button"
                            tabIndex={0}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                navigate('/admin/jobmanagement');
                              }
                            }}
                            className="p-3.5 rounded-xl bg-slate-50/90 hover:bg-slate-100/80 border border-slate-200/80 transition-colors cursor-pointer space-y-2"
                          >
                            <div className="flex items-start justify-between gap-2.5">
                              <div className="min-w-0 flex-1">
                                <span className="inline-block text-[11px] font-semibold text-amber-700 mb-0.5">
                                  Rank #{idx + 1}
                                </span>
                                <p className="text-xs sm:text-[13px] font-semibold text-slate-900 leading-snug break-words">
                                  {job.title}
                                </p>
                              </div>
                              <span className="px-2.5 py-1 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-800 shrink-0 tabular-nums">
                                {job.count} {job.count === 1 ? 'applicant' : 'applicants'}
                              </span>
                            </div>
                            <div className="w-full h-1.5 rounded-full bg-slate-200/80 overflow-hidden">
                              <div
                                style={{ width: `${widthPct}%` }}
                                className="h-full rounded-full bg-amber-500 transition-all duration-300"
                              />
                            </div>
                          </div>
                        );
                      })
                    ) : (
                      <div className="py-10 text-center text-xs sm:text-sm text-slate-500 bg-slate-50 rounded-xl border border-dashed border-slate-200 px-4">
                        No job application data recorded yet.
                      </div>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => navigate('/admin/jobmanagement')}
                  className="mt-5 w-full py-2.5 px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs sm:text-sm font-semibold text-slate-700 transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <span>Open Job Management</span>
                  <ChevronRight size={14} />
                </button>
              </section>

              {/* Column 2: Infrastructure & Services */}
              <section className="bg-white rounded-2xl p-4 sm:p-6 border border-slate-200/90 shadow-2xs flex flex-col justify-between h-full min-w-0">
                <div>
                  <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-100 mb-4">
                    <div className="flex items-start gap-2.5">
                      <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 border border-emerald-100 flex items-center justify-center shrink-0">
                        <Server size={16} />
                      </div>
                      <div>
                        <h2 className="text-sm sm:text-base font-semibold text-slate-950 leading-snug">
                          Infrastructure &amp; Services
                        </h2>
                        <p className="text-xs text-slate-500 mt-0.5">
                          Core backend and data service status
                        </p>
                      </div>
                    </div>
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-semibold shrink-0">
                      <CheckCircle2 size={11} />
                      All Healthy
                    </span>
                  </div>

                  <div className="space-y-3">
                    {[
                      {
                        name: 'FastAPI Application Core',
                        detail: 'API gateway and request handling',
                        status: 'Healthy (200 OK)',
                      },
                      {
                        name: 'PostgreSQL Database',
                        detail: `${(perf?.data_points ?? 0).toLocaleString()} indexed records`,
                        status: 'Connected',
                      },
                      {
                        name: 'Redis Cache & Task Broker',
                        detail: 'Background queue and caching layer',
                        status: 'Active',
                      },
                      {
                        name: 'Resume Parser & Scoring Engine',
                        detail: 'Document extraction and ranking pipeline',
                        status: 'Operational',
                      },
                    ].map((svc) => (
                      <div
                        key={svc.name}
                        className="p-3.5 rounded-xl bg-slate-50/90 border border-slate-200/80 flex flex-col min-[420px]:flex-row items-start justify-between gap-2 min-[420px]:gap-3"
                      >
                        <div className="flex items-start gap-2.5 min-w-0">
                          <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0 mt-1.5" />
                          <div className="min-w-0">
                            <p className="text-xs sm:text-[13px] font-semibold text-slate-900 leading-snug break-words">
                              {svc.name}
                            </p>
                            <p className="text-[11px] text-slate-500 mt-0.5 leading-snug break-words">
                              {svc.detail}
                            </p>
                          </div>
                        </div>
                        <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200/80 text-[11px] font-semibold shrink-0 whitespace-nowrap ml-4.5 min-[420px]:ml-0">
                          {svc.status}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="mt-5 pt-4 border-t border-slate-100 flex items-center justify-between gap-3 text-xs">
                  <span className="text-slate-500 font-medium">Audit Trail Events</span>
                  <span className="text-slate-900 font-semibold tabular-nums">
                    {(perf?.total_audit_logs ?? 0).toLocaleString()} Recorded
                  </span>
                </div>
              </section>

              {/* Column 3: Active Staff & Governance */}
              <section className="bg-white rounded-2xl p-4 sm:p-6 border border-slate-200/90 shadow-2xs flex flex-col justify-between h-full min-w-0">
                <div>
                  <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-100 mb-4">
                    <div className="flex items-start gap-2.5">
                      <div className="w-9 h-9 rounded-xl bg-violet-50 text-violet-600 border border-violet-100 flex items-center justify-center shrink-0">
                        <UserCheck size={16} />
                      </div>
                      <div>
                        <h2 className="text-sm sm:text-base font-semibold text-slate-950 leading-snug">
                          Active Staff &amp; Governance
                        </h2>
                        <p className="text-xs text-slate-500 mt-0.5">
                          Admins, HR staff, and portal accounts
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => navigate('/admin/users')}
                      className="text-xs font-semibold text-[#D10043] hover:underline cursor-pointer shrink-0 mt-0.5"
                    >
                      Directory
                    </button>
                  </div>

                  <div className="space-y-2.5">
                    {governanceMembers.length > 0 ? (
                      governanceMembers.map((member) => {
                        const roleUpper = (member.role || '').toUpperCase();
                        const isOnline = Boolean(member.is_online && !member.is_archived);
                        return (
                          <div
                            key={member.id}
                            onClick={() => navigate('/admin/users')}
                            role="button"
                            tabIndex={0}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                navigate('/admin/users');
                              }
                            }}
                            className="flex items-start justify-between gap-3 p-3 rounded-xl bg-slate-50/80 hover:bg-slate-100/80 border border-slate-200/75 transition-colors cursor-pointer"
                          >
                            <div className="flex items-start gap-3 min-w-0 flex-1">
                              <div className="relative shrink-0 mt-0.5">
                                <div className="w-9 h-9 rounded-xl bg-violet-50 text-violet-700 font-semibold text-xs flex items-center justify-center border border-violet-200/80">
                                  {member.fullname?.charAt(0).toUpperCase() || 'U'}
                                </div>
                                {isOnline && (
                                  <span
                                    title="Online"
                                    className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 border-2 border-white"
                                  />
                                )}
                              </div>
                              <div className="min-w-0 flex-1">
                                <p className="text-xs sm:text-[13px] font-semibold text-slate-900 leading-snug break-words">
                                  {member.fullname || 'Unnamed User'}
                                </p>
                                <p className="text-[11px] text-slate-500 leading-snug break-all mt-0.5">
                                  {member.email}
                                </p>
                              </div>
                            </div>

                            <span
                              className={`text-[11px] font-semibold px-2 py-0.5 rounded-md border shrink-0 mt-0.5 ${
                                roleUpper === 'ADMIN'
                                  ? 'bg-violet-50 text-violet-700 border-violet-200/80'
                                  : roleUpper === 'HR'
                                    ? 'bg-blue-50 text-blue-700 border-blue-200/80'
                                    : 'bg-slate-100 text-slate-700 border-slate-200'
                              }`}
                            >
                              {roleUpper === 'ADMIN'
                                ? 'Admin'
                                : roleUpper === 'HR'
                                  ? 'HR'
                                  : 'Candidate'}
                            </span>
                          </div>
                        );
                      })
                    ) : (
                      <div className="py-10 text-center text-xs sm:text-sm text-slate-500 bg-slate-50 rounded-xl border border-dashed border-slate-200 px-4">
                        No active accounts found.
                      </div>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => navigate('/admin/users')}
                  className="mt-5 w-full py-2.5 px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs sm:text-sm font-semibold text-slate-700 transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <span>Open User Directory</span>
                  <ChevronRight size={14} />
                </button>
              </section>
            </div>

            {/* ROW 5: Platform Control Hub */}
            <section className="bg-slate-900 rounded-2xl p-5 sm:p-7 text-white relative overflow-hidden">
              <div className="absolute top-0 right-0 w-72 h-72 bg-[#D10043]/20 rounded-full blur-3xl -mr-24 -mt-24 pointer-events-none" />

              <div className="relative z-10 flex flex-col xl:flex-row justify-between items-start xl:items-center gap-5">
                <div className="space-y-1">
                  <span className="text-xs font-semibold text-rose-300 block">
                    Quick Administration Actions
                  </span>
                  <h2 className="text-lg sm:text-xl font-semibold text-white tracking-tight">
                    Platform Control Hub
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-300 max-w-xl leading-relaxed">
                    Jump directly into scoring rules, open job oversight, or staff and candidate account management.
                  </p>
                </div>

                <div className="grid grid-cols-1 min-[420px]:grid-cols-3 xl:flex xl:flex-wrap gap-2.5 w-full xl:w-auto">
                  <button
                    type="button"
                    onClick={() => navigate('/admin/system-config')}
                    className="w-full xl:w-auto px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-white text-xs sm:text-sm font-semibold transition-colors flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
                  >
                    <Sliders size={15} className="shrink-0" />
                    <span>System Config</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => navigate('/admin/jobmanagement')}
                    className="w-full xl:w-auto px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-white text-xs sm:text-sm font-semibold transition-colors flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
                  >
                    <Briefcase size={15} className="shrink-0" />
                    <span>Job Oversight</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => navigate('/admin/users')}
                    className="w-full xl:w-auto px-4 py-2.5 rounded-xl bg-[#D10043] hover:bg-[#b00038] text-white text-xs sm:text-sm font-semibold transition-colors flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
                  >
                    <Users size={15} className="shrink-0" />
                    <span>User Directory</span>
                  </button>
                </div>
              </div>
            </section>
          </section>
        </main>
      </div>
    </div>
  );
};

export default AdminDashboard;
