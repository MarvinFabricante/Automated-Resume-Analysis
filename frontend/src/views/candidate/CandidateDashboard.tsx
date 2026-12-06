import { portalPageClassName } from '@/styles/portal';
import React, { useState, useMemo, useEffect } from 'react';
import { Helmet } from 'react-helmet-async';
import { useNavigate } from '@/utils/navigation';
import { useSelector } from 'react-redux';
import {
  Briefcase,
  Zap,
  ChevronRight,
  Calendar,
  Bookmark,
  TrendingUp,
  Search,
  X,
  MessageSquare
} from 'lucide-react';
import chatService, { ApplicationThreadItem } from '../../services/chatService';

import Header from '../../components/layout/Header';
import Sidebar from '../../components/layout/Sidebar';
import WelcomeHeader from '../../components/candidate/dashboard/WelcomeHeader';
import ApplicationList from '../../components/candidate/dashboard/ApplicationList';
import RecommendedJobs from '../../components/candidate/dashboard/RecommendedJobs';
import ProfileStrength from '../../components/candidate/dashboard/ProfileStrength';
import UpcomingInterviews from '../../components/candidate/dashboard/UpcomingInterviews';
import QuickActions from '../../components/candidate/dashboard/QuickActions';
import ChatWidget from '../../components/layout/ChatWidget';
import HelpTooltip from '../../components/common/HelpTooltip';

import {
  useGetCandidateApplicationsQuery,
  useGetCandidateInterviewsQuery
} from '../../redux/api/apiSlice';
import { RootState } from '../../redux/store';
import {
  isActiveApplicationStatus,
  isWithdrawnStatus,
} from '../../utils/applicationTracker';
import { subscribeRealtimeUpdates } from '../../utils/realtimeSync';

const CandidateDashboard: React.FC = () => {
  const navigate = useNavigate();
  const { user: email, userId } = useSelector((state: RootState) => state.auth);
  const candidateIdentifier = userId ? String(userId) : (typeof email === 'string' ? email : (email as any)?.email || '');

  // Live queries (linked by authenticated user_id first)
  const {
    data: applications = [],
    isLoading: isLoadingApps,
    refetch: refetchApplications,
  } = useGetCandidateApplicationsQuery(
    candidateIdentifier,
    {
      skip: !candidateIdentifier,
      pollingInterval: 5000,
      refetchOnFocus: true,
      refetchOnReconnect: true,
      refetchOnMountOrArgChange: true,
    }
  );

  const {
    data: interviews = [],
    refetch: refetchInterviews,
  } = useGetCandidateInterviewsQuery(
    candidateIdentifier,
    {
      skip: !candidateIdentifier,
      pollingInterval: 5000,
      refetchOnFocus: true,
      refetchOnReconnect: true,
      refetchOnMountOrArgChange: true,
    }
  );

  useEffect(() => {
    if (!candidateIdentifier) return;
    return subscribeRealtimeUpdates(() => {
      refetchApplications();
      refetchInterviews();
    });
  }, [candidateIdentifier, refetchApplications, refetchInterviews]);

  // HR-started message threads for applicant's applications
  const [hrThreads, setHrThreads] = useState<ApplicationThreadItem[]>([]);
  const [totalUnreadFromHR, setTotalUnreadFromHR] = useState<number>(0);

  useEffect(() => {
    const token = typeof localStorage !== 'undefined' ? localStorage.getItem('token') : null;
    if (!token) return;
    let active = true;
    chatService
      .getThreads(token)
      .then((res) => {
        if (!active) return;
        const list: ApplicationThreadItem[] = res.data?.threads || [];
        setHrThreads(list);
        setTotalUnreadFromHR(
          Number(res.data?.total_unread ?? list.reduce((sum, t) => sum + (t.unread_count || 0), 0))
        );
      })
      .catch(() => { });
    return () => {
      active = false;
    };
  }, [applications.length]);

  const threadsByAppId = useMemo(() => {
    const map: Record<string, ApplicationThreadItem> = {};
    hrThreads.forEach((t) => {
      map[String(t.application_id)] = t;
    });
    return map;
  }, [hrThreads]);

  const withdrawnAppIdSet = useMemo(() => {
    const ids = new Set<string>();
    applications.forEach((app: any) => {
      if (isWithdrawnStatus(app.rawStatus || app.status)) {
        ids.add(String(app.id));
      }
    });
    return ids;
  }, [applications]);

  // Active Interviews calculation (excludes both CANCELED & CANCELLED, COMPLETED, and withdrawn apps)
  const activeInterviews = useMemo(() => {
    return interviews.filter((i: any) => {
      const st = String(i.status || '').trim().toUpperCase();
      if (st === 'CANCELED' || st === 'CANCELLED' || st === 'COMPLETED' || st === 'NO_SHOW' || st === 'REJECTED') {
        return false;
      }
      if (i.job_application_id && withdrawnAppIdSet.has(String(i.job_application_id))) {
        return false;
      }
      return true;
    });
  }, [interviews, withdrawnAppIdSet]);

  // Active applications calculation (strictly excludes Withdrawn, Passed, and Not Selected!)
  const activeApplicationsCount = useMemo(() => {
    return applications.filter((app: any) =>
      isActiveApplicationStatus(app.rawStatus || app.status)
    ).length;
  }, [applications]);

  const withdrawnApplicationsCount = useMemo(() => {
    return applications.filter((app: any) =>
      isWithdrawnStatus(app.rawStatus || app.status)
    ).length;
  }, [applications]);

  // Bookmarked jobs state & sync
  const [bookmarkTrigger, setBookmarkTrigger] = useState(0);
  const bookmarkedCount = useMemo(() => {
    try {
      const saved = localStorage.getItem('candidate_bookmarked_jobs');
      return saved ? JSON.parse(saved).length : 0;
    } catch {
      return 0;
    }
  }, [bookmarkTrigger]);

  // Draft Application State
  const [hasDraft, setHasDraft] = useState(() => {
    return Boolean(localStorage.getItem('draft_application_job_id'));
  });

  const draftJobTitle = localStorage.getItem('draft_application_job_title') || 'Position Application';
  const draftJobId = localStorage.getItem('draft_application_job_id');
  const draftStep = parseInt(localStorage.getItem('draft_application_step') || '1', 10);

  const getDraftProgress = () => {
    if (draftStep === 1) return { text: 'Step 1: Resume Upload', percent: 33 };
    if (draftStep === 2) return { text: 'Step 2: Profile Verification', percent: 66 };
    if (draftStep === 3) return { text: 'Step 3: Final Review', percent: 90 };
    return { text: 'In Progress', percent: 25 };
  };
  const draftProgress = getDraftProgress();

  const getDraftRoute = () => {
    return `/candidate/apply/${draftJobId}`;
  };

  const handleDismissDraft = () => {
    localStorage.removeItem('draft_application_job_id');
    localStorage.removeItem('draft_application_job_title');
    localStorage.removeItem('draft_application_step');
    setHasDraft(false);
  };

  return (
    <div className="bg-[#F8FAFC] text-slate-900 antialiased min-h-screen font-['Inter',_sans-serif] flex flex-col overflow-x-clip">
      <Helmet>
        <title>Dashboard | Mariwasa Recruitment</title>
      </Helmet>

      <Header />

      <div className="flex flex-1 min-w-0">
        <Sidebar />

        <main className={`${portalPageClassName} min-w-0 overflow-x-clip`}>

          {/* WELCOME BANNER */}
          <WelcomeHeader
            applicationCount={activeApplicationsCount}
            interviewCount={activeInterviews.length}
          />

          {/* EXECUTIVE KPI STATS ROW */}
          <div className="grid grid-cols-1 min-[420px]:grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4 mb-6">

            {/* KPI 1: Active Applications */}
            <div
              onClick={() => navigate('/candidate/applicationtracking')}
              className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 hover:border-slate-300 transition-colors cursor-pointer group min-w-0"
            >
              <div className="flex items-center justify-between gap-2 mb-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="text-xs font-medium text-slate-500 leading-snug">
                    Active Applications
                  </span>
                  <HelpTooltip content="Active applications count toward the 3-application limit. Withdrawn, Passed, and Not selected applications are excluded." />
                </div>
                <div className="w-8 h-8 rounded-lg bg-slate-100 group-hover:bg-rose-50 text-slate-500 group-hover:text-[#D10043] flex items-center justify-center transition-colors shrink-0">
                  <Briefcase size={16} />
                </div>
              </div>
              <div className="flex items-baseline gap-1.5">
                <span className="text-2xl font-semibold text-slate-900 tabular-nums">
                  {activeApplicationsCount}
                </span>
                <span className="text-xs font-medium text-slate-500">/ 3 slots</span>
              </div>
              <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                {activeApplicationsCount > 0
                  ? `${applications.length} total (${withdrawnApplicationsCount} withdrawn)`
                  : withdrawnApplicationsCount > 0
                    ? `${withdrawnApplicationsCount} withdrawn • 0 active`
                    : 'No active applications'}
              </p>
            </div>

            {/* KPI 2: Interview Schedules */}
            <div
              onClick={() => navigate('/candidate/applicationtracking')}
              className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 hover:border-slate-300 transition-colors cursor-pointer group min-w-0"
            >
              <div className="flex items-center justify-between gap-2 mb-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="text-xs font-medium text-slate-500 leading-snug">
                    Interviews
                  </span>
                  <HelpTooltip content="Upcoming phone, video, or in-person interview invitations." />
                </div>
                <div className="w-8 h-8 rounded-lg bg-purple-50 text-purple-600 flex items-center justify-center shrink-0">
                  <Calendar size={16} />
                </div>
              </div>
              <div className="flex items-baseline gap-1.5">
                <span className="text-2xl font-semibold text-slate-900 tabular-nums">
                  {activeInterviews.length}
                </span>
                <span className="text-xs font-medium text-purple-600">Upcoming</span>
              </div>
              <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                {activeInterviews.length > 0 ? 'Upcoming interviews' : 'No interviews scheduled'}
              </p>
            </div>

            {/* KPI 3: Saved Roles */}
            <div
              onClick={() => navigate('/candidate/findjobs')}
              className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 hover:border-slate-300 transition-colors cursor-pointer group min-w-0"
            >
              <div className="flex items-center justify-between gap-2 mb-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="text-xs font-medium text-slate-500 leading-snug">
                    Saved Jobs
                  </span>
                  <HelpTooltip content="Jobs you bookmarked to look at or apply for later." />
                </div>
                <div className="w-8 h-8 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
                  <Bookmark size={16} className={bookmarkedCount > 0 ? 'fill-amber-500' : ''} />
                </div>
              </div>
              <div className="flex items-baseline gap-1.5">
                <span className="text-2xl font-semibold text-slate-900 tabular-nums">
                  {bookmarkedCount}
                </span>
                <span className="text-xs font-medium text-slate-500">Bookmarked</span>
              </div>
              <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                Saved for later
              </p>
            </div>

            {/* KPI 4: Under Evaluation */}
            <div
              onClick={() => navigate('/candidate/applicationtracking')}
              className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 hover:border-slate-300 transition-colors cursor-pointer group min-w-0"
            >
              <div className="flex items-center justify-between gap-2 mb-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="text-xs font-medium text-slate-500 leading-snug">
                    Being Reviewed
                  </span>
                  <HelpTooltip content="Applications currently being reviewed by the hiring team." />
                </div>
                <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                  <TrendingUp size={16} />
                </div>
              </div>
              <div className="flex items-baseline gap-1.5">
                <span className="text-2xl font-semibold text-slate-900 tabular-nums">
                  {activeApplicationsCount}
                </span>
                <span className="text-xs font-medium text-emerald-600">Active</span>
              </div>
              <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                {activeApplicationsCount > 0 ? 'Active in hiring pipeline' : 'No active reviews'}
              </p>
            </div>

          </div>

          {/* MESSAGE FROM HR BANNER (only shown when HR has started at least one thread) */}
          {hrThreads.length > 0 && (
            <div className="bg-white border border-rose-200 rounded-xl p-4 sm:p-5 mb-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3.5 min-w-0">
                <div className="w-9 h-9 rounded-lg bg-rose-50 text-[#D10043] border border-rose-200 flex items-center justify-center shrink-0">
                  <MessageSquare size={17} />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-semibold text-slate-900">Message from HR</span>
                    {totalUnreadFromHR > 0 && (
                      <span className="px-2 py-0.5 rounded-md bg-[#D10043] text-white text-xs font-medium">
                        {totalUnreadFromHR} unread
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-600 mt-0.5 leading-relaxed break-words">
                    {hrThreads[0].job_title}: {hrThreads[0].last_message || 'HR sent you a message.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => navigate(`/candidate/messages?thread=${hrThreads[0].id}`)}
                className="w-full sm:w-auto px-4 py-2 rounded-lg bg-[#D10043] hover:bg-[#b00038] text-white font-medium text-xs sm:text-sm flex items-center justify-center gap-1.5 transition-colors cursor-pointer shrink-0"
              >
                <span>View Message</span>
                <ChevronRight size={14} />
              </button>
            </div>
          )}

          {/* NEXT ACTION PROMINENT CARD */}
          {activeInterviews.length > 0 ? (
            <div className="bg-white border border-purple-200 rounded-xl p-4 sm:p-5 mb-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3.5 min-w-0">
                <div className="w-10 h-10 rounded-lg bg-purple-50 text-purple-700 flex items-center justify-center shrink-0 border border-purple-200">
                  <Calendar size={20} />
                </div>
                <div className="min-w-0">
                  <span className="text-xs font-medium text-purple-700 bg-purple-50 px-2 py-0.5 rounded-md border border-purple-200">
                    Next Action
                  </span>
                  <h3 className="text-base font-semibold text-slate-900 mt-1">
                    Confirm your interview details
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                    You have an upcoming interview scheduled. Check the date, time, and session coordinates.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => navigate('/candidate/applicationtracking')}
                className="w-full sm:w-auto px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-medium text-xs sm:text-sm flex items-center justify-center gap-1.5 transition-colors cursor-pointer shrink-0"
              >
                <span>View Interview</span>
                <ChevronRight size={14} />
              </button>
            </div>
          ) : hasDraft && draftJobId ? (
            <div className="bg-white border border-rose-200 rounded-xl p-4 sm:p-5 mb-6">
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <div className="flex items-start gap-3.5 min-w-0">
                  <div className="w-9 h-9 rounded-lg bg-rose-50 text-[#D10043] flex items-center justify-center shrink-0 border border-rose-200">
                    <Zap size={17} />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-medium text-[#D10043] bg-rose-50 px-2 py-0.5 rounded-md border border-rose-200">
                        Next Action: {draftStep === 3 ? 'Answer your questions' : draftStep === 2 ? 'Review your details' : 'Complete your application'}
                      </span>
                      <span className="text-slate-300">•</span>
                      <span className="text-xs text-slate-500">
                        {draftProgress.text}
                      </span>
                    </div>
                    <h3 className="text-base font-semibold text-slate-900 mt-1 break-words">
                      {draftJobTitle}
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Mariwasa Siam Ceramics • Complete submission to proceed to recruitment review
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 w-full sm:w-auto justify-end pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-200 shrink-0">
                  <button
                    type="button"
                    onClick={handleDismissDraft}
                    title="Dismiss Draft"
                    className="p-2 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
                  >
                    <X size={16} />
                  </button>

                  <button
                    type="button"
                    onClick={() => navigate(getDraftRoute())}
                    className="flex-1 sm:flex-none px-4 py-2 rounded-lg bg-[#D10043] hover:bg-[#b00038] text-white font-medium text-xs sm:text-sm flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <span>{draftStep === 3 ? 'Answer questions' : 'Continue'}</span>
                    <ChevronRight size={14} />
                  </button>
                </div>
              </div>
            </div>
          ) : applications.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 mb-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3.5 min-w-0">
                <div className="w-10 h-10 rounded-lg bg-rose-50 text-[#D10043] flex items-center justify-center shrink-0 border border-rose-200">
                  <Briefcase size={20} />
                </div>
                <div className="min-w-0">
                  <span className="text-xs font-medium text-[#D10043] bg-rose-50 px-2 py-0.5 rounded-md border border-rose-200">
                    Next Action
                  </span>
                  <h3 className="text-base font-semibold text-slate-900 mt-1">
                    Upload your resume to get started
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                    We review your profile against open positions at Mariwasa to suggest roles related to your background.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => navigate('/candidate/apply')}
                className="w-full sm:w-auto px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-medium text-xs sm:text-sm flex items-center justify-center gap-1.5 transition-colors cursor-pointer shrink-0"
              >
                <span>Find Job Suggestions</span>
                <ChevronRight size={14} />
              </button>
            </div>
          ) : null}

          {/* MAIN 2-COLUMN DASHBOARD GRID */}
          <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">

            {/* LEFT 2 COLUMNS: APPLICATIONS & RECOMMENDED JOBS */}
            <div className="xl:col-span-2 min-w-0 space-y-6">

              {/* Application List Component */}
              {isLoadingApps ? (
                <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4 animate-pulse">
                  <div className="h-5 bg-slate-200 rounded w-1/4 mb-4" />
                  <div className="h-24 bg-slate-100 rounded-xl" />
                  <div className="h-24 bg-slate-100 rounded-xl" />
                </div>
              ) : applications.length > 0 ? (
                <ApplicationList applications={applications} threadsByAppId={threadsByAppId} />
              ) : (
                <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 text-center space-y-4">
                  <div className="w-12 h-12 bg-slate-50 rounded-xl flex items-center justify-center mx-auto text-slate-400 border border-slate-200">
                    <Briefcase size={24} />
                  </div>
                  <div className="max-w-md mx-auto space-y-1.5">
                    <h3 className="text-base sm:text-lg font-semibold text-slate-900">No Active Applications</h3>
                    <p className="text-slate-600 text-sm leading-relaxed">
                      You haven't submitted any job applications yet. Browse open positions across Mariwasa to jumpstart your career.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigate('/candidate/findjobs')}
                    className="inline-flex items-center gap-2 px-4 py-2 bg-[#D10043] hover:bg-[#b00038] text-white rounded-lg font-medium text-sm transition-colors cursor-pointer"
                  >
                    <Search size={14} />
                    <span>Explore Open Opportunities</span>
                  </button>
                </div>
              )}

            </div>

            {/* RIGHT COLUMN: INTERVIEWS, PROFILE READINESS, QUICK ACTIONS */}
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-1 gap-6 items-start min-w-0">

              {/* Upcoming Interviews Schedule */}
              <div className="md:col-span-2 xl:col-span-1 min-w-0">
                <UpcomingInterviews />
              </div>

              {/* Profile Strength */}
              <ProfileStrength />

              {/* Quick Actions Hub */}
              <QuickActions />

            </div>

          </div>

          {/* FULL-WIDTH FEATURED OPEN POSITIONS (2 CARDS PER ROW) */}
          <div className="mt-6">
            <RecommendedJobs
              onBookmarkChange={() => setBookmarkTrigger((p) => p + 1)}
            />
          </div>

          <ChatWidget />
        </main>

      </div>
    </div>
  );
};

export default CandidateDashboard;
