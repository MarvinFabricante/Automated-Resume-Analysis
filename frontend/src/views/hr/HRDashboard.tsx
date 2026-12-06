import { portalPageClassName } from '@/styles/portal';
import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from '@/utils/navigation';
import {
  AlertCircle, Briefcase, BarChart3, Calendar,
  Users, CheckCircle2, FolderArchive, Plus, ChevronRight, LayoutGrid
} from 'lucide-react';
import { Helmet } from 'react-helmet-async';
import KeyMetrics, { ApplicationFlowCard } from '../../components/hr/dashboard/KeyMetrics';
import ApplicationTrends from '../../components/hr/dashboard/ApplicationTrends';
import RecentSubmissions from '../../components/hr/dashboard/RecentSubmissions';
import UpcomingInterviews from '../../components/hr/dashboard/UpcomingInterviews';
import Header from '../../components/layout/Header';
import Sidebar from '../../components/layout/Sidebar';
import ChatWidget from '../../components/layout/ChatWidget';
import NewScheduleModal from '../../components/modals/hr/NewScheduleModal';

import {
  useGetDashboardStatsQuery,
  useGetDashboardTrendsQuery,
  useGetCandidateCountQuery,
  useGetResumeCountQuery,
  useGetJobsQuery,
  useGetApplicationsSummaryQuery,
  useGetAllInterviewsQuery
} from '../../redux/api/apiSlice';
import {
  exportDashboardAnalyticsToCSV,
  exportDashboardPDFWithFallback,
} from '../../utils/exportUtils';

const HRDashboard: React.FC = () => {
  const navigate = useNavigate();
  const [isScheduleModalOpen, setIsScheduleModalOpen] = useState<boolean>(false);
  const [isExportingPdf, setIsExportingPdf] = useState<boolean>(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // RTK Query hooks with real-time WebSocket invalidation + lightweight stats-driven sync
  const { data: appStatsData } = useGetDashboardStatsQuery(undefined, {
    pollingInterval: 4000,
    refetchOnFocus: true,
    refetchOnMountOrArgChange: true,
    refetchOnReconnect: true,
  });
  const appStats = appStatsData ?? { pending: 0, reviewed: 0, accepted: 0, rejected: 0 };
  const { data: candidateCountData } = useGetCandidateCountQuery(undefined, {
    pollingInterval: 10000,
    refetchOnFocus: true,
    refetchOnMountOrArgChange: true,
    refetchOnReconnect: true,
  });
  const { data: resumeCountData } = useGetResumeCountQuery(undefined, {
    pollingInterval: 10000,
    refetchOnFocus: true,
    refetchOnMountOrArgChange: true,
    refetchOnReconnect: true,
  });
  const { data: jobs = [] } = useGetJobsQuery(undefined, {
    pollingInterval: 15000,
    refetchOnFocus: true,
    refetchOnReconnect: true,
  });
  const {
    data: applications = [],
    refetch: refetchApplications,
  } = useGetApplicationsSummaryQuery(undefined, {
    pollingInterval: 15000,
    refetchOnFocus: true,
    refetchOnMountOrArgChange: true,
    refetchOnReconnect: true,
  });
  useGetAllInterviewsQuery(undefined, {
    pollingInterval: 15000,
    refetchOnFocus: true,
    refetchOnReconnect: true,
  });
  const {
    data: trendsData,
    refetch: refetchTrends,
  } = useGetDashboardTrendsQuery(undefined, {
    pollingInterval: 15000,
    refetchOnFocus: true,
    refetchOnMountOrArgChange: true,
    refetchOnReconnect: true,
  });

  const activeJobsCount = jobs.filter((j: any) => j.is_active).length;
  const totalCandidates = candidateCountData?.count || applications.length || 0;
  const totalResumes = resumeCountData?.count || 0;
  const seenAppIdsRef = useRef<Set<string> | null>(null);
  const prevStatsSigRef = useRef<string | null>(null);

  useEffect(() => {
    if (!appStatsData) return;
    const sig = `${appStatsData.total ?? ''}:${appStatsData.pending ?? 0}:${appStatsData.reviewed ?? 0}:${appStatsData.accepted ?? 0}:${appStatsData.rejected ?? 0}`;
    if (prevStatsSigRef.current === null) {
      prevStatsSigRef.current = sig;
      return;
    }
    if (prevStatsSigRef.current !== sig) {
      prevStatsSigRef.current = sig;
      refetchApplications();
      refetchTrends();
    }
  }, [appStatsData, refetchApplications, refetchTrends]);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  };

  useEffect(() => {
    if (!Array.isArray(applications)) return;
    const currentIds = new Set(applications.map((a: any) => String(a.id)));
    if (seenAppIdsRef.current === null) {
      if (applications.length > 0) {
        seenAppIdsRef.current = currentIds;
      }
      return;
    }
    const newlyArrived = applications.filter((a: any) => !seenAppIdsRef.current!.has(String(a.id)));
    if (newlyArrived.length > 0) {
      const latest = newlyArrived[0];
      showToast(
        newlyArrived.length === 1
          ? `New application received: ${latest.name || 'Candidate'} (${latest.preferredJob || 'Role'})`
          : `${newlyArrived.length} new applications received`
      );
      seenAppIdsRef.current = currentIds;
    } else if (currentIds.size !== seenAppIdsRef.current.size) {
      seenAppIdsRef.current = currentIds;
    }
  }, [applications]);

  const buildExportPayload = () => ({
    applications,
    appStats,
    activeJobsCount,
    totalCandidates,
    totalResumes,
    trendsData,
  });

  const handleExportFullReport = () => {
    const { rowCount } = exportDashboardAnalyticsToCSV(buildExportPayload());
    showToast(`Exported analytics and ${rowCount} candidate records to CSV`);
  };

  const handleExportPdfReport = async () => {
    if (isExportingPdf) return;
    setIsExportingPdf(true);
    try {
      const { rowCount } = await exportDashboardPDFWithFallback(buildExportPayload());
      showToast(`Exported analytics and ${rowCount} candidate records to PDF`);
    } finally {
      setIsExportingPdf(false);
    }
  };

  const userName = localStorage.getItem('fullname') || 'Recruitment Team';
  const pendingCount = appStats.pending ?? 0;
  const formattedToday = new Date().toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });

  return (
    <div className="bg-[#F8FAFC] text-slate-800 antialiased min-h-screen font-sans flex flex-col overflow-x-clip selection:bg-rose-100 selection:text-[#D10043]">
      <Helmet>
        <title>Dashboard | Mariwasa Recruitment HR Portal</title>
      </Helmet>

      <Header />

      <div className="flex flex-1 min-w-0">
        <Sidebar />

        <div className="flex-1 min-w-0 flex flex-col">
          {/* Toast Notification */}
          {toastMessage && (
            <div role="status" className="fixed bottom-4 left-4 right-4 sm:left-auto sm:bottom-8 sm:right-8 max-w-md bg-slate-900 text-white px-4 sm:px-5 py-3.5 rounded-xl shadow-lg flex items-center gap-3 text-xs font-semibold z-50 border border-slate-800 animate-in fade-in slide-in-from-bottom-4 duration-300">
              <CheckCircle2 size={16} className="text-emerald-400 shrink-0" />
              <span className="break-words">{toastMessage}</span>
            </div>
          )}

          <main className={portalPageClassName}>
            <header className="mb-6 sm:mb-8">
              <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3 mb-4 sm:mb-6 text-xs font-medium text-slate-500">
                <span className="flex items-center gap-2"><Briefcase size={14} className="shrink-0" /> Recruitment <ChevronRight size={12} className="shrink-0" /> <span className="text-slate-800">Overview</span></span>
                <span className="flex items-center gap-2"><Calendar size={14} className="shrink-0" />{formattedToday}</span>
              </div>
              <div className="flex flex-col xl:flex-row xl:items-end xl:justify-between gap-4 sm:gap-5">
                <div className="min-w-0">
                  <p className="text-sm text-slate-500 mb-1 sm:mb-1.5">Welcome back, {userName}</p>
                  <h1 className="text-2xl sm:text-3xl lg:text-4xl font-semibold tracking-tight text-slate-950 leading-tight">Recruitment overview</h1>
                  <p className="text-sm text-slate-500 mt-1.5 sm:mt-2 leading-relaxed">Your hiring pipeline, priorities, and next conversations in one place.</p>
                </div>
                <div className="grid grid-cols-1 min-[420px]:grid-cols-2 sm:flex sm:flex-wrap items-center gap-2.5 w-full xl:w-auto shrink-0">
                  <button type="button" onClick={() => setIsScheduleModalOpen(true)}
                    className="w-full sm:w-auto px-4 py-2.5 min-h-11 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap">
                    <Plus size={16} className="shrink-0" /><span>Schedule interview</span>
                  </button>
                  <button type="button" onClick={() => navigate('/hr/screeningportal')}
                    className="w-full sm:w-auto px-4 py-2.5 min-h-11 rounded-lg bg-[#D10043] hover:bg-[#b5003a] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors shadow-sm cursor-pointer whitespace-nowrap">
                    <Users size={16} className="shrink-0" /><span>Screen applicants</span><ChevronRight size={15} className="shrink-0" />
                  </button>
                </div>
              </div>
            </header>

            <KeyMetrics activeJobsCount={activeJobsCount} totalCandidates={totalCandidates}
              totalResumes={totalResumes} appStats={appStats} applications={applications} />

            {pendingCount > 0 && (
              <section className="bg-white border border-slate-200 border-l-[3px] border-l-[#D10043] rounded-xl px-4 sm:px-5 py-3.5 sm:py-4 mb-6 shadow-[0_1px_3px_rgba(209,0,67,0.05)] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3.5 sm:gap-4">
                <div className="flex items-start sm:items-center gap-3 sm:gap-3.5 min-w-0">
                  <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-[#D10043]/10 text-[#D10043] flex items-center justify-center shrink-0 border border-rose-200/80">
                    <AlertCircle size={19} />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-x-2 gap-y-0.5 flex-wrap">
                      <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#D10043]">
                        Needs your attention
                      </span>
                      <h2 className="text-sm sm:text-base font-semibold text-slate-900 leading-snug">
                        {pendingCount.toLocaleString()} {pendingCount === 1 ? 'application' : 'applications'} awaiting initial review
                      </h2>
                    </div>
                    <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                      Review incoming candidate qualifications and ATS match breakdowns in the screening queue.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('/hr/screeningportal?status=SUBMITTED')}
                  className="w-full sm:w-auto px-4 py-2.5 sm:py-2 rounded-xl bg-slate-900 hover:bg-[#D10043] text-white font-semibold text-xs sm:text-sm flex items-center justify-center gap-1.5 transition-colors cursor-pointer shrink-0 shadow-xs whitespace-nowrap"
                >
                  <span>Review applications</span>
                  <ChevronRight size={14} />
                </button>
              </section>
            )}

            {/* Dashboard Rows: Structured Single-Column & Balanced Multi-Card Layout */}
            <div className="space-y-5 sm:space-y-6 mb-6">
              {/* Row 1: Recent Submissions (Solo full-width 1-column row) */}
              <RecentSubmissions candidates={applications} />

              {/* Row 2: Upcoming Interviews, Quick Actions, and Application Pipeline (1 col mobile, 2+1 balanced tablet/small-laptop, 3 cols desktop) */}
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5 sm:gap-6 items-stretch">
                <UpcomingInterviews onScheduleClick={() => setIsScheduleModalOpen(true)} />

                <section
                  aria-label="Quick Actions"
                  className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-5 xl:p-6 shadow-[0_1px_3px_rgba(15,23,42,0.04)] flex flex-col justify-between h-full min-w-0"
                >
                  <div>
                    <div className="flex items-center gap-3 pb-4 mb-4 border-b border-slate-100">
                      <div className="w-9 h-9 rounded-xl bg-rose-50 text-[#D10043] border border-rose-100 flex items-center justify-center shrink-0">
                        <LayoutGrid size={17} />
                      </div>
                      <div className="min-w-0">
                        <h2 className="text-base font-semibold text-slate-900 tracking-tight leading-snug">
                          Quick Actions
                        </h2>
                        <p className="text-xs text-slate-500 mt-0.5 leading-snug">
                          Direct shortcuts to core recruitment tools
                        </p>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 divide-y divide-slate-100">
                      {[
                        { icon: Briefcase, title: 'Open Positions', description: 'Manage job requisitions & openings', path: '/hr/jobs' },
                        { icon: FolderArchive, title: 'Import Resumes', description: 'Upload walk-in & physical files', path: '/hr/physical-resumes' },
                        { icon: BarChart3, title: 'Compare Candidates', description: 'Side-by-side qualification review', path: '/hr/comparecandidates' },
                        { icon: Calendar, title: 'Interview Calendar', description: 'View & manage interview schedule', path: '/hr/scheduling' },
                      ].map(({ icon: Icon, title, description, path }) => (
                        <button
                          key={title}
                          type="button"
                          onClick={() => navigate(path)}
                          className="flex items-center justify-between gap-3 py-3 px-2.5 -mx-2.5 rounded-xl hover:bg-slate-50 transition-colors group text-left cursor-pointer"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <span className="w-9 h-9 rounded-xl border border-slate-200 bg-slate-50 text-slate-600 group-hover:bg-rose-50 group-hover:text-[#D10043] group-hover:border-rose-200 flex items-center justify-center shrink-0 transition-colors">
                              <Icon size={16} />
                            </span>
                            <div className="min-w-0">
                              <h3 className="text-sm font-semibold text-slate-900 group-hover:text-[#D10043] transition-colors leading-snug">
                                {title}
                              </h3>
                              <p className="text-xs text-slate-500 mt-0.5 leading-snug">
                                {description}
                              </p>
                            </div>
                          </div>
                          <ChevronRight size={15} className="text-slate-400 group-hover:text-[#D10043] group-hover:translate-x-0.5 transition-all shrink-0" />
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="pt-4 mt-5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-slate-500 font-medium">HR Workspace Shortcuts</span>
                    <button
                      type="button"
                      onClick={() => navigate('/hr/screeningportal')}
                      className="font-semibold text-[#D10043] hover:text-[#b00038] flex items-center gap-1 cursor-pointer group shrink-0"
                    >
                      <span>Screening Portal</span>
                      <ChevronRight size={14} className="transition-transform group-hover:translate-x-0.5" />
                    </button>
                  </div>
                </section>

                <div className="md:col-span-2 xl:col-span-1 min-w-0">
                  <ApplicationFlowCard
                    appStats={appStats}
                    applications={applications}
                    totalApps={applications.length || ((appStats.pending || 0) + (appStats.reviewed || 0) + (appStats.accepted || 0) + (appStats.rejected || 0))}
                    onFilterClick={(status) => navigate(`/hr/screeningportal?status=${status}`)}
                  />
                </div>
              </div>

              {/* Rows 3-6: Recruitment Analytics (solo), Application Trends (solo), Fast-Track Top Matches (solo), and Position/Skills Breakdowns (1 row) */}
              <ApplicationTrends
                applications={applications}
                appStats={appStats}
                onExportCsv={handleExportFullReport}
                onExportPdf={handleExportPdfReport}
                isExportingPdf={isExportingPdf}
              />
            </div>


            {/* Floating Chat Widget */}
            <ChatWidget />

            {/* Quick Schedule Interview Side Drawer */}
            <NewScheduleModal
              isOpen={isScheduleModalOpen}
              onClose={() => setIsScheduleModalOpen(false)}
              onScheduled={(data) => {
                showToast(`Interview scheduled for ${data.candidateName}! Notification sent.`);
              }}
            />
          </main>
        </div>
      </div>
    </div>
  );
};

export default HRDashboard;
