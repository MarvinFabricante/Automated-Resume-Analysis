import React, { useState, useMemo } from 'react';
import {
  Briefcase,
  ArrowUpRight,
  ChevronRight,
  Calendar,
  Building2,
  Layers,
  Clock,
  CheckCircle2,
  AlertCircle,
  MessageSquare,
  Ban,
  Award,
} from 'lucide-react';
import { useNavigate } from '@/utils/navigation';
import HelpTooltip from '@/components/common/HelpTooltip';
import { ApplicationThreadItem } from '@/services/chatService';
import {
  isWithdrawnStatus,
  isNotSelectedStatus,
  isOfferTerminalStatus,
  normalizeAppStatus,
  extractWithdrawalInfo,
} from '@/utils/applicationTracker';

const STAGE_LABELS = [
  'Submitted',
  'Under Review',
  'Shortlisted',
  'Initial Interview',
  'Assessment',
  'Final Interview',
  'Decision',
  'Offer',
];

interface ApplicationListProps {
  applications?: any[];
  threadsByAppId?: Record<string, ApplicationThreadItem>;
}

const ApplicationList: React.FC<ApplicationListProps> = ({ applications = [], threadsByAppId = {} }) => {
  const navigate = useNavigate();
  const [filterTab, setFilterTab] = useState<'ACTIVE' | 'COMPLETED' | 'WITHDRAWN' | 'ALL'>('ACTIVE');

  const getGroup = (app: any): 'active' | 'completed' | 'withdrawn' => {
    const raw = app.rawStatus || app.status || '';
    if (isWithdrawnStatus(raw)) return 'withdrawn';
    if (isNotSelectedStatus(raw) || isOfferTerminalStatus(raw)) return 'completed';
    return 'active';
  };

  // Tab counts: Active, Completed, Withdrawn
  const counts = useMemo(() => {
    let active = 0;
    let completed = 0;
    let withdrawn = 0;

    applications.forEach((app) => {
      const grp = getGroup(app);
      if (grp === 'withdrawn') withdrawn++;
      else if (grp === 'completed') completed++;
      else active++;
    });

    return {
      all: applications.length,
      active,
      completed,
      withdrawn,
    };
  }, [applications]);

  // Filter application tabs
  const filteredApps = useMemo(() => {
    return applications.filter((app) => {
      if (filterTab === 'ALL') return true;
      return getGroup(app).toUpperCase() === filterTab;
    });
  }, [applications, filterTab]);

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-5">
      
      {/* SECTION HEADER */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 pb-4 border-b border-slate-200">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 bg-slate-100 rounded-lg border border-slate-200 flex items-center justify-center text-slate-700 shrink-0">
            <Briefcase size={18} className="text-[#D10043]" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-base font-semibold text-slate-900">My Applications</h3>
              <HelpTooltip text="Active applications count toward the 3-active-application limit. Passed, Not selected, and Withdrawn applications free your slot immediately." />
              <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-medium">
                {counts.active} / 3 active slots
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">Real-time status updates from Mariwasa Talent Acquisition</p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => navigate('/candidate/applicationtracking')}
          className="text-xs font-medium text-[#D10043] hover:text-slate-900 transition-colors flex items-center gap-1 self-start sm:self-auto cursor-pointer shrink-0"
        >
          <span>Track All Pipeline</span>
          <ArrowUpRight size={14} />
        </button>
      </div>

      {/* FILTER TABS: Active, Completed, Withdrawn, All */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
        {([
          { key: 'ACTIVE', label: 'Active', count: counts.active },
          { key: 'COMPLETED', label: 'Completed', count: counts.completed },
          { key: 'WITHDRAWN', label: 'Withdrawn', count: counts.withdrawn },
          { key: 'ALL', label: 'All', count: counts.all },
        ] as const).map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setFilterTab(tab.key)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors shrink-0 flex items-center gap-1.5 cursor-pointer ${
              filterTab === tab.key
                ? 'bg-slate-900 text-white'
                : 'bg-slate-50 hover:bg-slate-100 text-slate-600 border border-slate-200'
            }`}
          >
            <span>{tab.label}</span>
            <span
              className={`px-1.5 py-0.2 rounded-full text-[11px] font-medium ${
                filterTab === tab.key
                  ? 'bg-slate-700 text-slate-100'
                  : 'bg-slate-200/70 text-slate-600'
              }`}
            >
              {tab.count}
            </span>
          </button>
        ))}
      </div>

      {/* APPLICATIONS LIST */}
      <div className="space-y-3.5">
        {filteredApps.length === 0 ? (
          <div className="py-10 text-center bg-slate-50 rounded-xl border border-dashed border-slate-200 p-6 space-y-2.5">
            <Layers size={24} className="mx-auto text-slate-400" />
            <p className="text-sm font-semibold text-slate-700">
              {filterTab === 'ACTIVE'
                ? 'You have no active applications right now'
                : filterTab === 'COMPLETED'
                ? 'No completed applications yet'
                : filterTab === 'WITHDRAWN'
                ? 'No withdrawn applications'
                : 'You have not applied to any positions yet'}
            </p>
            <p className="text-xs text-slate-500 max-w-sm mx-auto">
              {filterTab === 'ACTIVE'
                ? 'Your account stays active and ready—explore open roles at Mariwasa whenever you are ready to apply.'
                : filterTab === 'COMPLETED'
                ? 'Passed and Not Selected outcomes along with your feedback reports will appear here.'
                : filterTab === 'WITHDRAWN'
                ? 'Any application you withdraw appears here for your records.'
                : 'Browse open roles and submit your resume to start tracking your progress.'}
            </p>
            {filterTab === 'ACTIVE' && (
              <button
                type="button"
                onClick={() => navigate('/candidate/findjobs')}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#D10043] hover:bg-[#b00038] text-white text-xs font-medium transition-colors cursor-pointer"
              >
                <span>Browse Open Positions</span>
                <ArrowUpRight size={13} />
              </button>
            )}
          </div>
        ) : (
          filteredApps.map((app) => {
            const rawStatus = app.rawStatus || app.status || '';
            const normStatus = normalizeAppStatus(rawStatus);
            const isWithdrawn = isWithdrawnStatus(rawStatus);
            const isOfferAccepted = normStatus === 'Offer Accepted';
            const isOfferDeclined = normStatus === 'Offer Declined';
            const isOfferExpired = normStatus === 'Offer Expired';
            const isOfferTerminal = isOfferAccepted || isOfferDeclined || isOfferExpired;
            const isNotSelected = !isWithdrawn && isNotSelectedStatus(rawStatus);
            const totalSteps = STAGE_LABELS.length;
            const currentStep = Math.min(Math.max(app.step || 1, 1), totalSteps);
            const withdrawalInfo = isWithdrawn
              ? extractWithdrawalInfo({
                  status: rawStatus,
                  resolvedAt: app.originalData?.resolved_at || app.resolvedAt,
                  updatedAt: app.originalData?.updated_at,
                })
              : null;

            return (
              <div
                key={app.id}
                onClick={() => navigate(`/candidate/applicationtracking/${app.id}`, { state: { application: app } })}
                className={`group relative border rounded-xl p-4 sm:p-5 transition-colors cursor-pointer space-y-4 ${
                  isWithdrawn
                    ? 'border-slate-200 bg-slate-50/70 hover:bg-slate-50 hover:border-slate-300'
                    : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/40'
                }`}
              >
                {/* Header Information: Mobile-friendly stack */}
                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2.5">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={`text-xs font-medium font-mono px-2 py-0.5 rounded-md border ${
                        isWithdrawn
                          ? 'text-slate-600 bg-slate-100 border-slate-200'
                          : 'text-[#D10043] bg-rose-50 border-rose-200'
                      }`}>
                        #ARA-88{app.id}
                      </span>
                      <span className="text-slate-300">•</span>
                      <span className="text-xs text-slate-500 flex items-center gap-1">
                        <Calendar size={12} className="text-slate-400" />
                        Applied {app.appliedDate}
                      </span>
                    </div>

                    <h4 className={`text-base font-semibold transition-colors leading-snug ${
                      isWithdrawn ? 'text-slate-700' : 'text-slate-900 group-hover:text-[#D10043]'
                    }`}>
                      {app.role}
                    </h4>
                    
                    <p className="text-xs text-slate-500 flex items-center gap-1.5">
                      <Building2 size={13} className="text-slate-400 shrink-0" />
                      <span>{app.company}</span>
                    </p>
                  </div>

                  {/* Status & Message from HR Badges */}
                  <div className="flex items-center gap-2 flex-wrap self-start sm:self-auto shrink-0">
                    {!isWithdrawn && threadsByAppId[String(app.id)] && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          navigate(`/candidate/messages?thread=${threadsByAppId[String(app.id)].id}`);
                        }}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-rose-50 text-[#D10043] border border-rose-200 hover:bg-[#D10043] hover:text-white transition-colors cursor-pointer"
                      >
                        <MessageSquare size={12} />
                        <span>Message from HR</span>
                        {(threadsByAppId[String(app.id)].unread_count || 0) > 0 && (
                          <span className="px-1.5 py-0.2 rounded-full bg-[#D10043] text-white text-[10px] font-semibold">
                            {threadsByAppId[String(app.id)].unread_count}
                          </span>
                        )}
                      </button>
                    )}
                    <div className={`px-2.5 py-1 rounded-md text-xs font-medium border flex items-center gap-1.5 ${
                      isWithdrawn
                        ? 'text-slate-600 bg-slate-100 border-slate-200'
                        : app.statusColor || 'text-slate-600 bg-slate-50 border-slate-200'
                    }`}>
                      {isWithdrawn ? (
                        <Ban size={11} className="text-slate-500" />
                      ) : (
                        <span className="w-1.5 h-1.5 rounded-full bg-current" />
                      )}
                      <span>{isWithdrawn ? 'Withdrawn' : app.status}</span>
                    </div>
                  </div>
                </div>

                {/* Withdrawn Banner (replaces stage tracker) OR 5-Stage Progress Tracker */}
                {isWithdrawn ? (
                  <div className="pt-2 border-t border-slate-200">
                    <div className="p-3 rounded-lg bg-white border border-slate-200 flex items-start gap-2.5 text-xs text-slate-600">
                      <Ban size={15} className="text-slate-500 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-semibold text-slate-800">
                          {withdrawalInfo?.withdrawnDateLabel
                            ? `This application was withdrawn on ${withdrawalInfo.withdrawnDateLabel}`
                            : 'This application was withdrawn'}
                        </p>
                        <p className="text-xs text-slate-500 mt-0.5">
                          Reason: {withdrawalInfo?.reasonCategory || 'Withdrawn by applicant'} • Does not count toward your 3-application limit.
                        </p>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="pt-2 border-t border-slate-100 space-y-2">
                    <div className="flex items-center justify-between text-xs gap-2 flex-wrap">
                      <span className="text-slate-500 font-medium">Recruitment Progress</span>
                      <span className="text-slate-900 font-semibold flex items-center gap-1">
                        {isNotSelected ? (
                          <span className="text-rose-600 font-medium">Decision: Not selected</span>
                        ) : isOfferAccepted ? (
                          <span className="text-emerald-700 font-medium">Offer Accepted</span>
                        ) : isOfferDeclined ? (
                          <span className="text-slate-600 font-medium">Offer Declined</span>
                        ) : isOfferExpired ? (
                          <span className="text-amber-700 font-medium">Offer Expired</span>
                        ) : (
                          <>
                            <span>Stage {currentStep} of {totalSteps}:</span>
                            <span className="text-[#D10043] font-medium">
                              {STAGE_LABELS[currentStep - 1] || 'In Review'}
                            </span>
                          </>
                        )}
                      </span>
                    </div>

                    {/* Visual 8-Stage Stepper Nodes (Submitted -> Offer) */}
                    <div className="grid grid-cols-8 gap-1">
                      {STAGE_LABELS.map((stageName, idx) => {
                        const stepNumber = idx + 1;
                        const isCompleted = isOfferAccepted
                          ? true
                          : !isNotSelected && !isOfferTerminal && stepNumber < currentStep;
                        const isCurrent =
                          !isOfferAccepted &&
                          !isNotSelected &&
                          !isOfferTerminal &&
                          stepNumber === currentStep;

                        return (
                          <div key={stageName} className="flex flex-col gap-1">
                            <div
                              className={`h-2 rounded-full transition-all duration-300 ${
                                isNotSelected
                                  ? idx === 6 ? 'bg-rose-400' : idx < 6 ? 'bg-slate-200' : 'bg-slate-100'
                                  : isOfferDeclined || isOfferExpired
                                    ? idx === 7 ? 'bg-amber-400' : 'bg-emerald-500'
                                    : isCompleted
                                      ? 'bg-emerald-500'
                                      : isCurrent
                                        ? 'bg-[#D10043]'
                                        : 'bg-slate-100'
                              }`}
                            />
                            <span
                              className={`hidden xl:block text-[9px] font-medium truncate text-center ${
                                isNotSelected
                                  ? idx === 6 ? 'text-rose-600' : 'text-slate-400'
                                  : isCurrent
                                    ? 'text-[#D10043]'
                                    : isCompleted
                                      ? 'text-slate-700'
                                      : 'text-slate-400'
                              }`}
                            >
                              {stageName}
                            </span>
                          </div>
                        );
                      })}
                    </div>

                    {isOfferAccepted && (
                      <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 font-medium flex items-center gap-2">
                        <Award size={14} className="text-emerald-600 shrink-0" />
                        <span>Offer accepted — HR will coordinate onboarding and next steps with you.</span>
                      </div>
                    )}

                    {isNotSelected && (
                      <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600 font-medium flex items-center gap-2">
                        <AlertCircle size={14} className="text-slate-400 shrink-0" />
                        <span>Not selected — your feedback report remains viewable in your application details.</span>
                      </div>
                    )}

                    {/* Mobile / Tablet Active Stage Pill (< xl) */}
                    {!isNotSelected && !isOfferTerminal && (
                      <div className="xl:hidden flex items-center gap-2 pt-1">
                        <span className="text-xs font-medium text-slate-600 bg-slate-50 border border-slate-200 px-2 py-0.5 rounded-md flex items-center gap-1">
                          <Clock size={11} className="text-[#D10043]" />
                          <span>Current: <strong>{STAGE_LABELS[currentStep - 1] || 'In Review'}</strong></span>
                        </span>
                      </div>
                    )}
                  </div>
                )}

                {/* Bottom Action Row */}
                <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs">
                  <span className="text-slate-500 hidden sm:inline">
                    {isWithdrawn
                      ? 'Click to view read-only withdrawal record & history'
                      : 'Click to view application details & updates'}
                  </span>
                  <div className={`flex items-center gap-1 font-medium text-xs ml-auto ${
                    isWithdrawn ? 'text-slate-600' : 'text-[#D10043]'
                  }`}>
                    <span>{isWithdrawn ? 'View History' : 'View Tracking Details'}</span>
                    <ChevronRight size={14} />
                  </div>
                </div>

              </div>
            );
          })
        )}
      </div>

    </div>
  );
};

export default ApplicationList;
