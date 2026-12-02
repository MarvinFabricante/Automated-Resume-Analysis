import { portalPageClassName } from '@/styles/portal';
import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from '@/utils/navigation';
import {
  Download, FileText, AlertCircle, Briefcase, BarChart3, Calendar,
  Users, CheckCircle2, FolderArchive, Plus, ChevronRight, TrendingUp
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
    <div className="bg-[#F8FAFC] text-slate-800 antialiased min-h-screen font-sans flex flex-col selection:bg-rose-100 selection:text-[#D10043]">
      <Helmet>
        <title>Dashboard | Mariwasa Recruitment HR Portal</title>
      </Helmet>

      <Header />

      <div className="flex flex-1">
        <Sidebar />

        <div className="flex-1 min-w-0 flex flex-col">
          {/* Toast Notification */}
          {toastMessage && (
            <div role="status" className="fixed bottom-8 right-8 bg-slate-900 text-white px-5 py-3.5 rounded-xl shadow-lg flex items-center gap-3 text-xs font-semibold z-50 border border-slate-800 animate-in fade-in slide-in-from-bottom-4 duration-300">
              <CheckCircle2 size={16} className="text-emerald-400" />
              <span>{toastMessage}</span>
            </div>
          )}

          <main className={portalPageClassName}>
            <header className="mb-8">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-6 text-xs font-medium text-slate-500">
                <span className="flex items-center gap-2"><Briefcase size={14} /> Recruitment <ChevronRight size={12} /> <span className="text-slate-800">Overview</span></span>
                <span className="flex items-center gap-2"><Calendar size={14} />{formattedToday}</span>
              </div>
              <div className="flex flex-col 2xl:flex-row 2xl:items-end 2xl:justify-between gap-5">
                <div className="min-w-0">
                  <p className="text-sm text-slate-500 mb-1.5">Welcome back, {userName}</p>
                  <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-slate-950">Recruitment overview</h1>
                  <p className="text-sm text-slate-500 mt-2">Your hiring pipeline, priorities, and next conversations in one place.</p>
                </div>
                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                  <button type="button" onClick={() => setIsScheduleModalOpen(true)}
                    className="px-4 py-2.5 min-h-11 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer">
                    <Plus size={16} /><span>Schedule interview</span>
                  </button>
                  <button type="button" onClick={() => navigate('/hr/screeningportal')}
                    className="px-4 py-2.5 min-h-11 rounded-lg bg-[#D10043] hover:bg-[#b5003a] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors shadow-sm cursor-pointer">
                    <Users size={16} /><span>Screen applicants</span><ChevronRight size={15} />
                  </button>
                </div>
              </div>
            </header>

            <KeyMetrics activeJobsCount={activeJobsCount} totalCandidates={totalCandidates}
              totalResumes={totalResumes} appStats={appStats} applications={applications} />

            {pendingCount > 0 && (
              <section className="bg-white border border-slate-200 border-l-[3px] border-l-[#D10043] rounded-xl px-5 py-4 mb-6 shadow-[0_1px_3px_rgba(209,0,67,0.05)] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-[#D10043]/10 text-[#D10043] flex items-center justify-center shrink-0 border border-rose-200/80">
                    <AlertCircle size={19} />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#D10043]">
                        Needs your attention
                      </span>
                      <h2 className="text-sm sm:text-base font-semibold text-slate-900">
                        {pendingCount.toLocaleString()} {pendingCount === 1 ? 'application' : 'applications'} awaiting initial review
                      </h2>
                    </div>
                    <p className="text-xs text-slate-600 mt-0.5">
                      Review incoming candidate qualifications and ATS match breakdowns in the screening queue.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('/hr/screeningportal?status=SUBMITTED')}
                  className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-[#D10043] text-white font-semibold text-xs sm:text-sm flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 self-end sm:self-auto shadow-xs"
                >
                  <span>Review applications</span>
                  <ChevronRight size={14} />
                </button>
              </section>
            )}

            <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_340px] 2xl:grid-cols-[minmax(0,1fr)_360px] gap-6 mb-6 items-start">
              <div className="min-w-0 space-y-6">
                <RecentSubmissions candidates={applications} />
                <section
                  aria-label="Recruitment analytics"
                  className="bg-white border border-slate-200/80 rounded-2xl p-5 sm:p-6 shadow-[0_1px_3px_rgba(15,23,42,0.04)]"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 mb-5 border-b border-slate-100">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-700 border border-slate-200/80 flex items-center justify-center shrink-0">
                        <TrendingUp size={18} />
                      </div>
                      <div>
                        <h2 className="text-base font-semibold text-slate-900 tracking-tight">Recruitment Analytics</h2>
                        <p className="text-xs text-slate-500 mt-0.5">Application velocity, pipeline conversion, and match distribution</p>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2" aria-label="Export reports">
                      <button
                        type="button"
                        data-testid="btn-export-csv"
                        onClick={handleExportFullReport}
                        className="px-3.5 py-2 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200/90 text-slate-700 font-semibold text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <Download size={14} className="text-slate-500" />
                        <span>Export CSV</span>
                      </button>
                      <button
                        type="button"
                        data-testid="btn-export-pdf"
                        onClick={handleExportPdfReport}
                        disabled={isExportingPdf}
                        className="px-3.5 py-2 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200/90 text-slate-700 font-semibold text-xs flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <FileText size={14} className="text-slate-500" />
                        <span>{isExportingPdf ? 'Exporting…' : 'Export PDF'}</span>
                      </button>
                    </div>
                  </div>
                  <ApplicationTrends applications={applications} appStats={appStats} />
                </section>
              </div>
              <div className="min-w-0 space-y-6">
                <UpcomingInterviews onScheduleClick={() => setIsScheduleModalOpen(true)} />
                <ApplicationFlowCard appStats={appStats} applications={applications}
                  totalApps={applications.length || ((appStats.pending || 0) + (appStats.reviewed || 0) + (appStats.accepted || 0) + (appStats.rejected || 0))}
                  onFilterClick={(status) => navigate(`/hr/screeningportal?status=${status}`)} />
                <section className="bg-white border border-slate-200/80 rounded-2xl p-5 sm:p-6 shadow-[0_1px_3px_rgba(15,23,42,0.04)] space-y-4">
                  <div className="pb-3 border-b border-slate-100">
                    <h2 className="text-base font-semibold text-slate-900 tracking-tight">Quick Actions</h2>
                    <p className="text-xs text-slate-500 mt-0.5">Direct shortcuts to core recruitment tools</p>
                  </div>
                  <div className="grid grid-cols-1 divide-y divide-slate-100">
                    {[
                      { icon: Briefcase, title: 'Open Positions', description: 'Manage requisitions', path: '/admin/jobmanagement', color: 'bg-slate-50 text-slate-500 border-slate-200' },
                      { icon: FolderArchive, title: 'Import Resumes', description: 'Add walk-in files', path: '/hr/physical-resumes', color: 'bg-slate-50 text-slate-500 border-slate-200' },
                      { icon: BarChart3, title: 'Compare', description: 'Side-by-side review', path: '/hr/comparecandidates', color: 'bg-slate-50 text-slate-500 border-slate-200' },
                      { icon: Calendar, title: 'Calendar', description: 'Interview schedule', path: '/hr/scheduling', color: 'bg-slate-50 text-slate-500 border-slate-200' },
                    ].map(({ icon: Icon, title, description, path, color }) => (
                      <button
                        key={title}
                        type="button"
                        onClick={() => navigate(path)}
                        className="flex items-center gap-3 py-3 px-2 -mx-2 rounded-lg hover:bg-slate-50 transition-colors group text-left cursor-pointer min-w-0"
                      >
                        <div className="flex items-center shrink-0">
                          <span className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${color}`}>
                            <Icon size={16} />
                          </span>
                        </div>
                        <div>
                          <h3 className="text-xs sm:text-[13px] font-semibold text-slate-900 group-hover:text-[#D10043] transition-colors leading-tight">
                            {title}
                          </h3>
                          <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">{description}</p>
                        </div>
                      </button>
                    ))}
                  </div>
                </section>
              </div>
            </div>


            {/* Floating Chat Widget */}
            <ChatWidget />

            {/* Quick Schedule Interview Modal */}
            {isScheduleModalOpen && (
              <NewScheduleModal
                isOpen={isScheduleModalOpen}
                onClose={() => setIsScheduleModalOpen(false)}
                onScheduled={(data) => {
                  showToast(`Interview scheduled for ${data.candidateName}! Notification sent.`);
                }}
              />
            )}
          </main>
        </div>
      </div>
    </div>
  );
};

export default HRDashboard;
