import { portalPageClassName } from '@/styles/portal';
import DashboardWelcome from '../../components/common/dashboard/DashboardWelcome';
import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from '@/utils/navigation';
import {
  Download, FileText, AlertCircle, Briefcase, BarChart3, Calendar,
  Sparkles, CheckCircle2, FolderArchive, Plus, ChevronRight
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
            <DashboardWelcome
              name={userName}
              description="Review applications, manage interviews, and find the right people for Mariwasa Siam Ceramics."
              status={<>
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 bg-slate-100 border border-slate-200 px-2.5 py-1 rounded-md">
                  <span className={`w-2 h-2 rounded-full ${activeJobsCount > 0 ? 'bg-emerald-500' : 'bg-slate-400'}`} />
                  <strong className="font-semibold">{activeJobsCount}</strong> Open Positions
                </span>
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#D10043] bg-rose-50 border border-rose-200 px-2.5 py-1 rounded-md">
                  <strong className="font-semibold">{appStats.pending ?? 0}</strong> Awaiting Review
                </span>
              </>}
              actions={<>
                <button type="button" onClick={() => navigate('/hr/screeningportal')}
                  className="px-4 py-2 rounded-lg bg-[#D10043] hover:bg-[#b00038] text-white font-medium text-xs sm:text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer">
                  <Sparkles size={14} /> Screen Applicants
                </button>
                <button type="button" onClick={() => setIsScheduleModalOpen(true)}
                  className="px-4 py-2 rounded-lg bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 font-medium text-xs sm:text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer">
                  <Plus size={14} /> Schedule Interview
                </button>
              </>}
            />

            <KeyMetrics activeJobsCount={activeJobsCount} totalCandidates={totalCandidates}
              totalResumes={totalResumes} appStats={appStats} applications={applications} />

            <section className="bg-white border border-rose-200 rounded-xl p-5 mb-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3.5 min-w-0">
                <div className="w-10 h-10 rounded-lg bg-rose-50 text-[#D10043] flex items-center justify-center shrink-0 border border-rose-200">
                  <AlertCircle size={20} />
                </div>
                <div>
                  <span className="text-xs font-medium text-[#D10043] bg-rose-50 px-2 py-0.5 rounded-md border border-rose-200">Next Action</span>
                  <h2 className="text-base font-semibold text-slate-900 mt-1">Review new applications</h2>
                  <p className="text-xs sm:text-sm text-slate-600 mt-0.5">{(appStats.pending ?? 0).toLocaleString()} applications awaiting review. Open the queue to review candidate qualifications.</p>
                </div>
              </div>
              <button type="button" onClick={() => navigate('/hr/screeningportal?status=SUBMITTED')}
                className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-medium text-xs sm:text-sm flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 self-end sm:self-auto">
                Open Review Queue <ChevronRight size={14} />
              </button>
            </section>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-6 items-start">
              <div className="lg:col-span-2 min-w-0 space-y-6">
                <RecentSubmissions candidates={applications} />
            <section aria-label="Recruitment analytics">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">Recruitment Analytics</h2>
                  <p className="text-xs text-slate-500 mt-0.5">Application trends and hiring performance</p>
                </div>
                <div className="flex flex-wrap gap-2" aria-label="Export reports">
                  <button type="button" data-testid="btn-export-csv" onClick={handleExportFullReport}
                    className="px-4 py-2 rounded-lg bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 font-medium text-xs flex items-center gap-2 cursor-pointer">
                    <Download size={14} /> Export CSV
                  </button>
                  <button type="button" data-testid="btn-export-pdf" onClick={handleExportPdfReport} disabled={isExportingPdf}
                    className="px-4 py-2 rounded-lg bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 font-medium text-xs flex items-center gap-2 cursor-pointer disabled:opacity-50">
                    <FileText size={14} /> {isExportingPdf ? 'Exporting…' : 'Export PDF'}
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
                <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
                  <div className="pb-3 border-b border-slate-200">
                    <h2 className="text-base font-semibold text-slate-900">Quick Actions</h2>
                    <p className="text-xs text-slate-500 mt-0.5">Direct access to recruitment tools</p>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
                    {[
                      { icon: Briefcase, title: 'Open Positions', description: 'Manage job openings', path: '/admin/jobmanagement', color: 'bg-blue-50 text-blue-600 border-blue-100' },
                      { icon: FolderArchive, title: 'Import Resumes', description: 'Add walk-in applicants', path: '/hr/physical-resumes', color: 'bg-rose-50 text-[#D10043] border-rose-100' },
                      { icon: BarChart3, title: 'Compare Candidates', description: 'Review matches side by side', path: '/hr/comparecandidates', color: 'bg-emerald-50 text-emerald-600 border-emerald-100' },
                      { icon: Calendar, title: 'Interview Calendar', description: 'Manage your schedule', path: '/hr/scheduling', color: 'bg-purple-50 text-purple-600 border-purple-100' },
                    ].map(({ icon: Icon, title, description, path, color }) => (
                      <button key={title} type="button" onClick={() => navigate(path)}
                        className="flex flex-col justify-between p-3.5 rounded-xl border border-slate-200 bg-slate-50/50 hover:bg-white hover:border-rose-200 transition-colors group text-left cursor-pointer min-w-0">
                        <div className="flex items-center justify-between w-full mb-2">
                          <span className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${color}`}><Icon size={16} /></span>
                          <ChevronRight size={14} className="text-slate-400" />
                        </div>
                        <div>
                          <h3 className="text-xs sm:text-sm font-semibold text-slate-900 group-hover:text-[#D10043] leading-tight">{title}</h3>
                          <p className="text-xs text-slate-500 mt-0.5">{description}</p>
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
