import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Award,
  Briefcase,
  Check,
  CheckCircle2,
  ClipboardList,
  Download,
  FileText,
  GraduationCap,
  LayoutGrid,
  Mail,
  MapPin,
  MessageSquareText,
  Phone,
  Printer,
  RefreshCw,
  Save,
  Sparkles,
  Table,
  Trophy,
  Users,
  XCircle,
  Zap,
} from 'lucide-react';
import { Job } from '../../../types';
import HelpTooltip from '../../common/HelpTooltip';
import RequirementEvidence from '../../common/RequirementEvidence';
import {
  getCriterionStatusBadgeStyle,
  isNoValueRequirement,
  resolveCriterionStatus,
} from '../../../utils/criterionStatus';
import { EvaluationFilters } from '../../../utils/compareSorting';
import CompareAvatar from './CompareAvatar';
import {
  CandidateComparisonData,
  CategoryWinnersMap,
  MAX_COMPARE_CANDIDATES,
  ServerComparisonResponse,
  cleanDisplayText,
  resolveCandidateAvatarSrc,
} from './types';

interface CompareResultsViewProps {
  selectedCandidatesData: CandidateComparisonData[];
  winner: CandidateComparisonData | null;
  isAllZero: boolean;
  hasTiedWinner: boolean;
  categoryWinners: CategoryWinnersMap;
  serverComparison?: ServerComparisonResponse | null;
  serverCompareError?: unknown;
  jobs: Job[];
  selectedRefJobId: string;
  evaluationFilters: EvaluationFilters;
  compareViewMode: 'cards' | 'table';
  onCompareViewModeChange: (mode: 'cards' | 'table') => void;
  onChangeReferenceJob: (nextJobId: string) => void;
  onRetryComparison: () => void;
  onBackToSelection: () => void;
  onExportCSV: () => void;
  onExportPDF: () => void;
  candidateNotes: Record<number, string>;
  savingNotes: Record<number, boolean>;
  savedSuccess: Record<number, boolean>;
  onNoteChange: (candidateId: number, value: string) => void;
  onSaveNote: (candidateId: number) => void;
  styles: Record<string, string>;
}

const getVerdictBadgeStyle = (verdict?: string): string => {
  const normalized = String(verdict || '').toLowerCase();
  if (normalized.includes('strong')) {
    return 'bg-emerald-50 text-emerald-800 border-emerald-200';
  }
  if (normalized.includes('good')) {
    return 'bg-sky-50 text-sky-800 border-sky-200';
  }
  if (normalized.includes('moderate') || normalized.includes('partial')) {
    return 'bg-amber-50 text-amber-800 border-amber-200';
  }
  if (normalized.includes('weak') || normalized.includes('not') || normalized.includes('low')) {
    return 'bg-rose-50 text-rose-800 border-rose-200';
  }
  return 'bg-slate-100 text-slate-700 border-slate-200';
};

const getRankLabel = (index: number, isTiedTop: boolean): string => {
  if (index === 0) return isTiedTop ? 'Tied #1 Match' : '#1 Best Match';
  if (index === 1) return isTiedTop ? 'Tied #1 Match' : '#2 Runner-Up';
  return `#${index + 1} Candidate`;
};

const getScoreBarColor = (score: number, accent: 'blue' | 'purple' | 'emerald' | 'amber'): string => {
  if (score <= 0) return 'bg-slate-300';
  if (accent === 'blue') return 'bg-blue-600';
  if (accent === 'purple') return 'bg-violet-600';
  if (accent === 'emerald') return 'bg-emerald-600';
  return 'bg-amber-500';
};

const CompareResultsView: React.FC<CompareResultsViewProps> = ({
  selectedCandidatesData,
  winner,
  isAllZero,
  hasTiedWinner,
  categoryWinners,
  serverComparison,
  serverCompareError,
  jobs,
  selectedRefJobId,
  evaluationFilters,
  compareViewMode,
  onCompareViewModeChange,
  onChangeReferenceJob,
  onRetryComparison,
  onBackToSelection,
  onExportCSV,
  onExportPDF,
  candidateNotes,
  savingNotes,
  savedSuccess,
  onNoteChange,
  onSaveNote,
  styles,
}) => {
  const [scorecardFilter, setScorecardFilter] = useState<'all' | number>('all');
  const [expandedSkillsMap, setExpandedSkillsMap] = useState<Record<number, boolean>>({});

  if (selectedCandidatesData.length === 0 || !winner) {
    return (
      <div className={styles.emptyState} role="status">
        <Users size={32} />
        <h1>Choose candidates to compare</h1>
        <p>Select two or three candidates from the directory to start a side-by-side comparison.</p>
        <button type="button" onClick={onBackToSelection}>
          Back to Candidate Selection
        </button>
      </div>
    );
  }

  const aiComparison = serverComparison?.ai_comparison || null;
  const referenceJob = serverComparison?.reference_job || null;
  const targetJobTitle =
    aiComparison?.evaluated_for_job ||
    referenceJob?.job_title ||
    jobs.find((j) => String(j.id) === String(selectedRefJobId))?.title ||
    jobs.find((j) => String(j.id) === String(selectedRefJobId))?.job_title ||
    winner.applied_job_title ||
    winner.preferredJob ||
    'Target Position';

  const isEnhancedAnalysis = Boolean(aiComparison?.ai_powered);

  const recommendedCandidate =
    (aiComparison?.recommended_application_id
      ? selectedCandidatesData.find((c) => c.id === aiComparison.recommended_application_id)
      : undefined) ||
    (aiComparison?.recommended_candidate
      ? selectedCandidatesData.find(
          (c) => c.name.trim().toLowerCase() === aiComparison.recommended_candidate?.trim().toLowerCase()
        )
      : undefined) ||
    winner;

  const displayedCandidatesInCards =
    scorecardFilter === 'all'
      ? selectedCandidatesData
      : selectedCandidatesData.filter((c) => c.id === scorecardFilter);

  const cardGridColsClass =
    displayedCandidatesInCards.length === 1
      ? 'grid-cols-1 max-w-3xl'
      : displayedCandidatesInCards.length === 2
        ? 'grid-cols-1 xl:grid-cols-2'
        : 'grid-cols-1 xl:grid-cols-3';

  const categoryBreakdownItems = [
    {
      key: 'skills_fit',
      label: 'Skills Match',
      leader: evaluationFilters.skills ? categoryWinners.skills : null,
      leaderScore: categoryWinners.skills?.skillsScore ?? 0,
      text: aiComparison?.criterion_comparison?.skills_fit,
      icon: Zap,
      iconBg: 'bg-blue-50 text-blue-600 border-blue-200/70',
      badgeClass: 'bg-blue-50 text-blue-700 border-blue-200',
    },
    {
      key: 'experience_fit',
      label: 'Work Experience',
      leader: evaluationFilters.experience ? categoryWinners.experience : null,
      leaderScore: categoryWinners.experience?.experienceScore ?? 0,
      text: aiComparison?.criterion_comparison?.experience_fit,
      icon: Briefcase,
      iconBg: 'bg-violet-50 text-violet-600 border-violet-200/70',
      badgeClass: 'bg-violet-50 text-violet-700 border-violet-200',
    },
    {
      key: 'education_fit',
      label: 'Education',
      leader: categoryWinners.education || null,
      leaderScore: categoryWinners.education?.education_score ?? categoryWinners.education?.educationScore ?? 0,
      text: aiComparison?.criterion_comparison?.education_fit,
      icon: GraduationCap,
      iconBg: 'bg-emerald-50 text-emerald-600 border-emerald-200/70',
      badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    },
    {
      key: 'certifications_fit',
      label: 'Certifications',
      leader: evaluationFilters.certifications ? categoryWinners.certifications : null,
      leaderScore: categoryWinners.certifications?.certificationsScore ?? 0,
      text: aiComparison?.criterion_comparison?.certifications_fit,
      icon: Award,
      iconBg: 'bg-amber-50 text-amber-600 border-amber-200/70',
      badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
    },
  ];

  const comparativeInsights = Array.isArray(aiComparison?.comparative_insights)
    ? aiComparison.comparative_insights.filter(Boolean)
    : [];
  const hiringNextSteps = Array.isArray(aiComparison?.hiring_next_steps)
    ? aiComparison.hiring_next_steps.filter(Boolean)
    : [];

  return (
    <div className="w-full space-y-6 pb-20 animate-in fade-in duration-300">
      {/* Top Navigation & Header Row */}
      <div className="space-y-4">
        <button
          type="button"
          onClick={onBackToSelection}
          className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold text-slate-600 hover:text-[#D10043] transition-colors cursor-pointer print:hidden"
        >
          <span className="p-1.5 rounded-lg bg-white border border-slate-200 shadow-2xs">
            <ArrowLeft className="w-4 h-4" />
          </span>
          <span>Back to Candidate Selection</span>
        </button>

        <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs font-bold tracking-wider uppercase text-[#D10043] mb-1.5">
              Mariwasa Talent Acquisition
            </p>
            <h1 className="text-2xl sm:text-3xl font-semibold text-slate-900 tracking-tight leading-tight">
              Candidate Comparison Report
            </h1>
            <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
              Comparing {selectedCandidatesData.length} candidates side by side for{' '}
              <span className="font-semibold text-slate-900">{targetJobTitle}</span>.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5 w-full lg:w-auto print:hidden">
            <div className="grid grid-cols-2 sm:flex items-center gap-2.5">
              <button
                type="button"
                onClick={onExportCSV}
                className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl bg-white border border-slate-200 text-slate-700 hover:text-[#D10043] hover:border-rose-200 text-xs sm:text-sm font-semibold shadow-2xs transition-colors cursor-pointer whitespace-nowrap"
              >
                <Download className="w-4 h-4 text-[#D10043] shrink-0" />
                <span>Export CSV</span>
              </button>
              <button
                type="button"
                onClick={onExportPDF}
                className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl bg-white border border-slate-200 text-slate-700 hover:text-slate-900 hover:border-slate-300 text-xs sm:text-sm font-semibold shadow-2xs transition-colors cursor-pointer whitespace-nowrap"
              >
                <Printer className="w-4 h-4 text-slate-500 shrink-0" />
                <span>Print Report</span>
              </button>
            </div>
            <div className="grid grid-cols-2 sm:inline-flex items-center p-1 rounded-xl bg-slate-100 border border-slate-200">
              <button
                type="button"
                aria-pressed={compareViewMode === 'cards'}
                onClick={() => onCompareViewModeChange('cards')}
                className={`inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  compareViewMode === 'cards'
                    ? 'bg-white text-[#D10043] shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5 shrink-0" />
                <span>Side-by-Side Cards</span>
              </button>
              <button
                type="button"
                aria-pressed={compareViewMode === 'table'}
                onClick={() => onCompareViewModeChange('table')}
                className={`inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  compareViewMode === 'table'
                    ? 'bg-white text-[#D10043] shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Table className="w-3.5 h-3.5 shrink-0" />
                <span>Comparison Table</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Unified Target Job Offer & Role Requirements Card */}
      <section
        aria-label="Target job offer requirements"
        className="bg-white border border-slate-200 rounded-2xl shadow-2xs overflow-hidden"
      >
        <div className="p-4 sm:p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 border-b border-slate-100">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-rose-50 border border-rose-100 text-[#D10043] flex items-center justify-center shrink-0">
              <Briefcase className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <label
                htmlFor="compare-for-select"
                className="text-sm font-semibold text-slate-900 flex items-center gap-1.5"
              >
                <span>Target Job Offer</span>
                <HelpTooltip text="All selected candidates are scored and compared strictly against the requirements of this job offer." />
              </label>
              <p className="text-xs sm:text-sm text-slate-500 mt-0.5 leading-relaxed">
                Select another job offer to re-evaluate the selected candidates against that role.
              </p>
            </div>
          </div>

          <div className="w-full lg:w-[340px] shrink-0">
            <select
              id="compare-for-select"
              value={selectedRefJobId || referenceJob?.id || ''}
              onChange={(e) => onChangeReferenceJob(e.target.value)}
              className="w-full px-3.5 py-2.5 bg-slate-50 hover:bg-white border border-slate-300 rounded-xl text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-[#D10043] cursor-pointer"
            >
              {jobs.map((job) => (
                <option key={job.id} value={job.id}>
                  {job.title || job.job_title}
                </option>
              ))}
            </select>
          </div>
        </div>

        {referenceJob && (
          <div className="p-4 sm:p-6 bg-slate-50/60">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-2.5 py-0.5 rounded-full bg-white border border-slate-200 text-xs font-semibold text-slate-700">
                  Role Benchmark
                </span>
                <h2 className="text-sm sm:text-base font-semibold text-slate-900 break-words">
                  {referenceJob.job_title}
                </h2>
              </div>
              <span className="text-xs font-medium text-slate-600">
                {cleanDisplayText(referenceJob.department, 'General Department')} ·{' '}
                {cleanDisplayText(referenceJob.location, 'Location not specified')}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
              <div className="bg-white border border-slate-200/80 rounded-xl p-3.5">
                <span className="text-xs font-semibold text-slate-500 block mb-1">
                  Required Skills
                </span>
                <p className="text-xs sm:text-sm text-slate-800 font-medium leading-relaxed break-words">
                  {cleanDisplayText(referenceJob.skills_requirements, 'No specific skills listed')}
                </p>
              </div>
              <div className="bg-white border border-slate-200/80 rounded-xl p-3.5">
                <span className="text-xs font-semibold text-slate-500 block mb-1">
                  Work Experience
                </span>
                <p className="text-xs sm:text-sm text-slate-800 font-medium leading-relaxed break-words">
                  {cleanDisplayText(referenceJob.experience_requirements, 'No minimum experience listed')}
                </p>
              </div>
              <div className="bg-white border border-slate-200/80 rounded-xl p-3.5">
                <span className="text-xs font-semibold text-slate-500 block mb-1">
                  Education
                </span>
                <p className="text-xs sm:text-sm text-slate-800 font-medium leading-relaxed break-words">
                  {cleanDisplayText(referenceJob.education_requirements, 'No specific degree listed')}
                </p>
              </div>
              <div className="bg-white border border-slate-200/80 rounded-xl p-3.5">
                <span className="text-xs font-semibold text-slate-500 block mb-1">
                  Certifications
                </span>
                <p className="text-xs sm:text-sm text-slate-800 font-medium leading-relaxed break-words">
                  {cleanDisplayText(referenceJob.certifications_requirements, 'No certifications required')}
                </p>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Cross-Position Notice */}
      {(serverComparison?.is_cross_job || serverComparison?.note) && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-start gap-3">
          <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
            <Zap className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-amber-950">Cross-Role Comparison Notice</p>
            <p className="text-xs sm:text-sm text-amber-900 mt-0.5 leading-relaxed break-words">
              {serverComparison?.note ||
                `These candidates originally applied for different jobs. Every score below is recalculated fairly against ${targetJobTitle}.`}
            </p>
          </div>
        </div>
      )}

      {/* Server Error Alert */}
      {Boolean(serverCompareError) && (
        <div className="bg-rose-50 border border-rose-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <AlertTriangle className="w-5 h-5 text-[#D10043] shrink-0 mt-0.5" />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-rose-950">Could not refresh comparison</p>
              <p className="text-xs sm:text-sm text-rose-800 mt-0.5">
                {(serverCompareError as any)?.data?.detail ||
                  'Showing baseline scores. Try running the comparison again.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onRetryComparison}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#D10043] hover:bg-[#B90038] text-white text-xs font-semibold cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Retry Comparison</span>
          </button>
        </div>
      )}

      {/* Unified Executive Hiring Verdict Card */}
      <section
        aria-label="Hiring comparison verdict"
        className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden"
      >
        <div className="h-1 bg-gradient-to-r from-[#D10043] via-rose-500 to-indigo-600" />

        {/* Verdict Header */}
        <div className="px-4 sm:px-7 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#D10043] to-indigo-600 text-white flex items-center justify-center shrink-0 shadow-2xs">
              <Sparkles className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-semibold text-slate-900">
                  Hiring Recommendation Summary
                </h2>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
                    isEnhancedAnalysis
                      ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                      : 'bg-slate-100 text-slate-700 border-slate-200'
                  }`}
                >
                  {isEnhancedAnalysis ? 'Role Fit Analysis' : 'Structured Review'}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Clear hiring summary based on candidate resumes and job requirements
              </p>
            </div>
          </div>

          <span className="px-3 py-1 rounded-full bg-slate-100 text-slate-700 text-xs font-semibold">
            Evaluated for: {targetJobTitle}
          </span>
        </div>

        {/* Recommended Candidate Spotlight + Summary KPIs */}
        <div className="p-4 sm:p-7 space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_240px] gap-6 items-start">
            <div className="space-y-4 min-w-0">
              <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                <CompareAvatar
                  src={resolveCandidateAvatarSrc(recommendedCandidate)}
                  name={recommendedCandidate.name}
                  size="xl"
                  className="ring-2 ring-rose-100"
                />
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-600 text-white text-xs font-semibold shadow-2xs">
                      <Trophy className="w-3.5 h-3.5" />
                      <span>
                        {isAllZero
                          ? 'Manual Review Recommended'
                          : hasTiedWinner
                            ? 'Tied Leading Candidate'
                            : 'Top Recommended Candidate'}
                      </span>
                    </span>
                    {recommendedCandidate.fit_verdict && (
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border ${getVerdictBadgeStyle(
                          recommendedCandidate.fit_verdict
                        )}`}
                      >
                        {recommendedCandidate.fit_verdict}
                      </span>
                    )}
                  </div>
                  <h3 className="text-xl sm:text-2xl font-semibold text-slate-900 leading-snug break-words">
                    {recommendedCandidate.name}
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-600 font-medium break-words">
                    Applied for:{' '}
                    <span className="text-slate-900 font-semibold">
                      {cleanDisplayText(
                        recommendedCandidate.applied_job_title || recommendedCandidate.preferredJob,
                        targetJobTitle
                      )}
                    </span>
                  </p>
                </div>
              </div>

              <div className="space-y-3">
                <p className="text-sm sm:text-[15px] text-slate-800 leading-relaxed break-words">
                  {aiComparison?.overall_summary ||
                    (isAllZero
                      ? 'All selected candidates currently show a 0% match score against this job offer. Review their individual skills, work experience, and credentials below before making a decision.'
                      : hasTiedWinner
                        ? `Your top candidates are currently tied at ${winner.matchScore}%. Review their category scores, strengths, and interview questions below to decide who fits your team best.`
                        : `${recommendedCandidate.name} leads this comparison with an overall match score of ${recommendedCandidate.matchScore || 0}% for ${targetJobTitle}. Review the detailed breakdown below before deciding your next step.`)}
                </p>

                {aiComparison?.decision_rationale && (
                  <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-4">
                    <span className="text-xs font-semibold text-slate-500 block mb-1">
                      Why This Candidate Leads
                    </span>
                    <p className="text-sm text-slate-700 leading-relaxed break-words">
                      {aiComparison.decision_rationale}
                    </p>
                  </div>
                )}
              </div>
            </div>

            {/* Right KPI Summary Stack */}
            <div className="grid grid-cols-1 min-[380px]:grid-cols-2 lg:grid-cols-1 gap-3 lg:border-l lg:border-slate-200 lg:pl-6">
              <div className="rounded-xl bg-rose-50/70 border border-rose-200/70 p-4">
                <span className="text-xs font-semibold text-[#B90038] block">
                  Highest Overall Match
                </span>
                <p className="text-3xl font-semibold text-slate-900 tabular-nums mt-1 leading-none">
                  {recommendedCandidate.matchScore || 0}
                  <span className="text-base font-semibold text-[#D10043] ml-0.5">%</span>
                </p>
                <p className="text-xs text-slate-600 mt-1.5 break-words">
                  {recommendedCandidate.name}
                </p>
              </div>
              <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-4">
                <span className="text-xs font-semibold text-slate-500 block">
                  Candidates Compared
                </span>
                <p className="text-3xl font-semibold text-slate-900 tabular-nums mt-1 leading-none">
                  {selectedCandidatesData.length}
                  <span className="text-base font-medium text-slate-400 ml-1">
                    / {MAX_COMPARE_CANDIDATES}
                  </span>
                </p>
                <p className="text-xs text-slate-600 mt-1.5">
                  Scored side by side
                </p>
              </div>
            </div>
          </div>

          {/* 4-Category Leaders + Head-to-Head Analysis (Merged cleanly into 2x2 Grid) */}
          <div className="pt-2 border-t border-slate-100">
            <h3 className="text-sm font-semibold text-slate-900 mb-3.5">
              Category Leaders and Head-to-Head Breakdown
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {categoryBreakdownItems.map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.key}
                    className="rounded-xl border border-slate-200/90 bg-slate-50/40 p-4 flex flex-col gap-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2.5">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${item.iconBg}`}
                        >
                          <Icon className="w-4 h-4" />
                        </span>
                        <span className="text-sm font-semibold text-slate-900">
                          {item.label}
                        </span>
                      </div>

                      {item.leader && (
                        <div
                          className={`inline-flex items-center gap-2 px-2.5 py-1 rounded-full border text-xs font-semibold max-w-full ${item.badgeClass}`}
                        >
                          <CompareAvatar
                            src={resolveCandidateAvatarSrc(item.leader)}
                            name={item.leader.name}
                            size="xs"
                            shape="circle"
                          />
                          <span className="break-words">{item.leader.name}</span>
                          <span className="tabular-nums font-bold">{item.leaderScore}%</span>
                        </div>
                      )}
                    </div>

                    <p className="text-xs sm:text-sm text-slate-700 leading-relaxed break-words">
                      {item.text ||
                        (item.leader
                          ? `${item.leader.name} has the highest ${item.label.toLowerCase()} score at ${item.leaderScore}%.`
                          : `Review each candidate's ${item.label.toLowerCase()} details in the profiles below.`)}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Key Takeaways + Recommended Hiring Next Steps */}
          {(comparativeInsights.length > 0 || hiringNextSteps.length > 0) && (
            <div className="pt-2 border-t border-slate-100 grid grid-cols-1 lg:grid-cols-2 gap-5">
              {comparativeInsights.length > 0 && (
                <div className="rounded-xl border border-slate-200/80 bg-white p-4 sm:p-5">
                  <div className="flex items-center gap-2 mb-3">
                    <ClipboardList className="w-4 h-4 text-indigo-600 shrink-0" />
                    <h3 className="text-sm font-semibold text-slate-900">
                      Key Differences to Know
                    </h3>
                  </div>
                  <ul className="space-y-2.5">
                    {comparativeInsights.map((insight, idx) => (
                      <li
                        key={idx}
                        className="flex items-start gap-2.5 text-xs sm:text-sm text-slate-700 leading-relaxed"
                      >
                        <CheckCircle2 className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
                        <span className="break-words">{insight}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {hiringNextSteps.length > 0 && (
                <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/35 p-4 sm:p-5">
                  <div className="flex items-center gap-2 mb-3">
                    <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                    <h3 className="text-sm font-semibold text-slate-900">
                      Recommended Next Steps for HR
                    </h3>
                  </div>
                  <ol className="space-y-2.5">
                    {hiringNextSteps.map((step, idx) => (
                      <li
                        key={idx}
                        className="flex items-start gap-2.5 text-xs sm:text-sm text-slate-800 leading-relaxed"
                      >
                        <span className="w-5 h-5 rounded-full bg-emerald-600 text-white text-xs font-bold inline-flex items-center justify-center shrink-0 mt-0.5">
                          {idx + 1}
                        </span>
                        <span className="break-words">{step}</span>
                      </li>
                    ))}
                  </ol>
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Detailed Candidate Profiles Section Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 className="text-lg sm:text-xl font-semibold text-slate-900 tracking-tight">
            {compareViewMode === 'cards' ? 'Side-by-Side Candidate Profiles' : 'Candidate Comparison Table'}
          </h2>
          <span className="px-2.5 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-600">
            {selectedCandidatesData.length} candidates ranked
          </span>
        </div>

        {/* Single-candidate quick filter (handy on tablets/phones in Cards mode) */}
        {compareViewMode === 'cards' && selectedCandidatesData.length > 1 && (
          <div className="flex items-center gap-1.5 overflow-x-auto max-w-full pb-1 sm:flex-wrap sm:overflow-visible sm:pb-0 xl:hidden print:hidden">
            <button
              type="button"
              onClick={() => setScorecardFilter('all')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                scorecardFilter === 'all'
                  ? 'bg-[#D10043] text-white border-[#D10043]'
                  : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
              }`}
            >
              Show All ({selectedCandidatesData.length})
            </button>
            {selectedCandidatesData.map((cand, idx) => (
              <button
                key={cand.id}
                type="button"
                onClick={() => setScorecardFilter(cand.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  scorecardFilter === cand.id
                    ? 'bg-[#D10043] text-white border-[#D10043]'
                    : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                }`}
              >
                #{idx + 1} {cand.name}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* VIEW 1: CLEAN SIDE-BY-SIDE CANDIDATE CARDS (DEFAULT) */}
      {compareViewMode === 'cards' && (
        <div className={`grid ${cardGridColsClass} gap-6 items-start`}>
          {displayedCandidatesInCards.map((candidate) => {
            const globalRankIdx = selectedCandidatesData.findIndex((c) => c.id === candidate.id);
            const isTop = globalRankIdx === 0 && !isAllZero;
            const eduScore = candidate.education_score ?? candidate.educationScore ?? 0;
            const eduStatus = resolveCriterionStatus({
              explicitStatus: candidate.education_status,
              reason: candidate.education_reason,
              score: eduScore,
            });
            const matchedSkills = candidate.matched_skills || [];
            const missingSkills = candidate.missing_skills || [];
            const transferableSkills = candidate.transferable_skills || [];
            const isSkillsExpanded = Boolean(expandedSkillsMap[candidate.id]);
            const visibleMatchedSkills = isSkillsExpanded ? matchedSkills : matchedSkills.slice(0, 8);
            const strengths = Array.isArray(candidate.strengths) ? candidate.strengths.filter(Boolean) : [];
            const weaknesses = Array.isArray(candidate.weaknesses) ? candidate.weaknesses.filter(Boolean) : [];
            const interviewQuestions = Array.isArray(candidate.interview_questions)
              ? candidate.interview_questions.filter(Boolean)
              : [];
            const noteValue = candidateNotes[candidate.id] ?? candidate.hr_shortlist_notes ?? '';
            const showDistinctScoreExplanation = Boolean(
              candidate.score_breakdown_explanation &&
                candidate.score_breakdown_explanation.trim() !== (candidate.ai_reasoning || '').trim()
            );

            const scoreRows: Array<{
              label: string;
              value: number;
              accent: 'blue' | 'purple' | 'emerald' | 'amber';
              badge?: string;
            }> = [
              { label: 'Skills', value: candidate.skillsScore || 0, accent: 'blue' },
              { label: 'Work Experience', value: candidate.experienceScore || 0, accent: 'purple' },
              {
                label: 'Education',
                value: eduScore,
                accent: 'emerald',
                badge: candidate.education_needs_manual_review ? 'Needs manual review' : undefined,
              },
              { label: 'Certifications', value: candidate.certificationsScore || 0, accent: 'amber' },
            ];

            return (
              <article
                key={candidate.id}
                className={`bg-white rounded-2xl border shadow-xs overflow-hidden flex flex-col ${
                  isTop ? 'border-rose-300 ring-1 ring-rose-200/70' : 'border-slate-200'
                }`}
              >
                {/* Card Top Accent Bar */}
                <div
                  className={`h-1.5 w-full ${
                    isTop ? 'bg-gradient-to-r from-[#D10043] to-rose-500' : 'bg-slate-200'
                  }`}
                />

                {/* 1. Candidate Identity Header */}
                <div
                  className={`p-4 sm:p-6 border-b border-slate-100 ${
                    isTop ? 'bg-rose-50/35' : 'bg-slate-50/40'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                    <span
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold ${
                        isTop
                          ? 'bg-[#D10043] text-white'
                          : 'bg-slate-200/80 text-slate-800'
                      }`}
                    >
                      {isTop && <Trophy className="w-3.5 h-3.5" />}
                      <span>{getRankLabel(globalRankIdx, hasTiedWinner && globalRankIdx <= 1)}</span>
                    </span>

                    {candidate.fit_verdict && (
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border ${getVerdictBadgeStyle(
                          candidate.fit_verdict
                        )}`}
                      >
                        {candidate.fit_verdict}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-col min-[420px]:flex-row min-[420px]:items-start justify-between gap-3.5 sm:gap-4">
                    <div className="flex items-start gap-3.5 min-w-0 flex-1">
                      <CompareAvatar
                        src={resolveCandidateAvatarSrc(candidate)}
                        name={candidate.name}
                        size="lg"
                      />
                      <div className="min-w-0 flex-1">
                        <h3 className="text-lg font-semibold text-slate-900 leading-snug break-words">
                          {candidate.name}
                        </h3>
                        <p className="text-xs sm:text-sm text-slate-600 font-medium mt-0.5 break-words">
                          {cleanDisplayText(
                            candidate.applied_job_title || candidate.preferredJob,
                            'Position not specified'
                          )}
                        </p>
                      </div>
                    </div>

                    <div className="flex min-[420px]:block items-center justify-between gap-2 shrink-0 min-[420px]:text-right bg-white border border-slate-200 rounded-xl px-3.5 py-2 shadow-2xs">
                      <p className="min-[420px]:hidden text-xs font-semibold text-slate-500">
                        Overall Match
                      </p>
                      <p
                        className={`text-xl min-[420px]:text-2xl font-semibold tabular-nums leading-none ${
                          isTop ? 'text-[#D10043]' : 'text-slate-900'
                        }`}
                      >
                        {candidate.matchScore || 0}%
                      </p>
                      <p className="hidden min-[420px]:block text-[11px] font-semibold text-slate-500 mt-1">
                        Overall Match
                      </p>
                    </div>
                  </div>
                </div>

                {/* Card Content Body */}
                <div className="p-4 sm:p-6 space-y-6 flex-1">
                  {/* 2. Score Breakdown Bars */}
                  <div className="space-y-3">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                      Category Scores
                    </h4>
                    <div className="space-y-3">
                      {scoreRows.map((row) => (
                        <div key={row.label} className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2 text-xs sm:text-sm">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="font-semibold text-slate-800">{row.label}</span>
                              {row.badge && (
                                <span className="px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-[11px] font-semibold text-amber-800">
                                  {row.badge}
                                </span>
                              )}
                            </div>
                            <span className="font-semibold text-slate-900 tabular-nums shrink-0">
                              {row.value}%
                            </span>
                          </div>
                          <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all duration-500 ${getScoreBarColor(
                                row.value,
                                row.accent
                              )}`}
                              style={{ width: `${Math.min(100, Math.max(0, row.value))}%` }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* 3. Candidate Evaluation Review */}
                  {(candidate.key_differentiator ||
                    candidate.ai_reasoning ||
                    candidate.onboarding_note ||
                    candidate.ai_summary) && (
                    <div className="space-y-3 pt-5 border-t border-slate-100">
                      <div className="flex items-center gap-1.5">
                        <Sparkles className="w-4 h-4 text-[#D10043]" />
                        <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                          Candidate Evaluation
                        </h4>
                      </div>

                      {candidate.key_differentiator && (
                        <div className="rounded-xl bg-rose-50/50 border border-rose-200/70 p-3.5">
                          <span className="text-xs font-semibold text-[#B90038] block mb-1">
                            What Sets This Candidate Apart
                          </span>
                          <p className="text-xs sm:text-sm text-slate-800 leading-relaxed break-words">
                            {candidate.key_differentiator}
                          </p>
                        </div>
                      )}

                      {(candidate.ai_reasoning || candidate.ai_summary) && (
                        <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3.5 space-y-2">
                          <span className="text-xs font-semibold text-slate-600 block">
                            Why Ranked #{globalRankIdx + 1}
                          </span>
                          <p className="text-xs sm:text-sm text-slate-700 leading-relaxed break-words">
                            {candidate.ai_reasoning || candidate.ai_summary}
                          </p>
                          {showDistinctScoreExplanation && (
                            <p className="text-xs text-slate-600 leading-relaxed pt-2 border-t border-slate-200/70 break-words">
                              {candidate.score_breakdown_explanation}
                            </p>
                          )}
                        </div>
                      )}

                      {candidate.onboarding_note && (
                        <div className="rounded-xl bg-indigo-50/50 border border-indigo-200/70 p-3.5">
                          <span className="text-xs font-semibold text-indigo-800 block mb-1">
                            Onboarding Outlook
                          </span>
                          <p className="text-xs sm:text-sm text-slate-700 leading-relaxed break-words">
                            {candidate.onboarding_note}
                          </p>
                        </div>
                      )}
                    </div>
                  )}

                  {/* 4. Strengths & Gaps */}
                  <div className="space-y-4 pt-5 border-t border-slate-100">
                    <div>
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-emerald-700 mb-2.5">
                        Key Strengths
                      </h4>
                      {strengths.length > 0 ? (
                        <ul className="space-y-2">
                          {strengths.map((item, idx) => (
                            <li
                              key={idx}
                              className="flex items-start gap-2 text-xs sm:text-sm text-slate-700 leading-relaxed"
                            >
                              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                              <span className="break-words">{item}</span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-xs sm:text-sm text-slate-500">
                          No specific strengths recorded yet.
                        </p>
                      )}
                    </div>

                    <div>
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-amber-700 mb-2.5">
                        Gaps to Check
                      </h4>
                      {weaknesses.length > 0 ? (
                        <ul className="space-y-2">
                          {weaknesses.map((item, idx) => (
                            <li
                              key={idx}
                              className="flex items-start gap-2 text-xs sm:text-sm text-slate-700 leading-relaxed"
                            >
                              <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                              <span className="break-words">{item}</span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-xs sm:text-sm text-emerald-700 font-medium">
                          No major requirement gaps identified.
                        </p>
                      )}
                    </div>
                  </div>

                  {/* 5. Suggested Interview Questions */}
                  {interviewQuestions.length > 0 && (
                    <div className="space-y-2.5 pt-5 border-t border-slate-100">
                      <div className="flex items-center gap-1.5">
                        <MessageSquareText className="w-4 h-4 text-indigo-600" />
                        <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                          Suggested Interview Questions
                        </h4>
                      </div>
                      <ol className="space-y-2.5">
                        {interviewQuestions.map((question, idx) => (
                          <li
                            key={idx}
                            className="flex items-start gap-2.5 rounded-xl bg-slate-50 border border-slate-200/70 p-3 text-xs sm:text-sm text-slate-700 leading-relaxed"
                          >
                            <span className="w-5 h-5 rounded-full bg-indigo-100 text-indigo-700 text-xs font-bold inline-flex items-center justify-center shrink-0 mt-0.5">
                              {idx + 1}
                            </span>
                            <span className="break-words">{question}</span>
                          </li>
                        ))}
                      </ol>
                    </div>
                  )}

                  {/* 6. Skills, Education & Certifications */}
                  <div className="space-y-4 pt-5 border-t border-slate-100">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                      Skills and Credentials
                    </h4>

                    {/* Matched Skills */}
                    <div>
                      <span className="text-xs font-semibold text-emerald-800 block mb-2">
                        Matched Required Skills ({matchedSkills.length})
                      </span>
                      {matchedSkills.length > 0 ? (
                        <div className="space-y-2">
                          <div className="flex flex-wrap gap-1.5">
                            {visibleMatchedSkills.map((skill, idx) => (
                              <span
                                key={idx}
                                className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200/80 text-emerald-800 text-xs font-semibold"
                              >
                                {skill}
                              </span>
                            ))}
                          </div>
                          {matchedSkills.length > 8 && (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedSkillsMap((prev) => ({
                                  ...prev,
                                  [candidate.id]: !prev[candidate.id],
                                }))
                              }
                              className="text-xs font-semibold text-[#D10043] hover:underline cursor-pointer"
                            >
                              {isSkillsExpanded
                                ? 'Show fewer skills'
                                : `Show all ${matchedSkills.length} matched skills`}
                            </button>
                          )}
                        </div>
                      ) : (
                        <p className="text-xs text-slate-500">No direct required skill matches found.</p>
                      )}
                    </div>

                    {/* Missing Skills */}
                    <div>
                      <span className="text-xs font-semibold text-rose-800 block mb-2">
                        Missing Required Skills ({missingSkills.length})
                      </span>
                      {missingSkills.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {missingSkills.map((skill, idx) => (
                            <span
                              key={idx}
                              className="px-2.5 py-1 rounded-lg bg-rose-50 border border-rose-200/80 text-rose-800 text-xs font-semibold"
                            >
                              {skill}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <p className="text-xs font-semibold text-emerald-700">
                          All required skills are covered.
                        </p>
                      )}
                    </div>

                    {/* Transferable Skills */}
                    {transferableSkills.length > 0 && (
                      <div>
                        <span className="text-xs font-semibold text-indigo-800 block mb-2">
                          Transferable Skills ({transferableSkills.length})
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {transferableSkills.map((skill, idx) => (
                            <span
                              key={idx}
                              className="px-2.5 py-1 rounded-lg bg-indigo-50 border border-indigo-200/80 text-indigo-800 text-xs font-semibold"
                            >
                              {skill}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Education & Certifications Summary */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                      <div className="rounded-xl bg-slate-50 border border-slate-200/70 p-3.5 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-500">Education</span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                              getCriterionStatusBadgeStyle(eduStatus).badgeClass
                            }`}
                          >
                            {eduStatus}
                          </span>
                        </div>
                        <p className="text-xs sm:text-sm font-semibold text-slate-900 break-words">
                          {!isNoValueRequirement(
                            candidate.candidate_degree ||
                              candidate.highest_educational_attainment ||
                              candidate.degree
                          )
                            ? candidate.candidate_degree ||
                              candidate.highest_educational_attainment ||
                              candidate.degree
                            : 'Not specified'}
                        </p>
                      </div>

                      <div className="rounded-xl bg-slate-50 border border-slate-200/70 p-3.5 space-y-1.5">
                        <span className="text-xs font-semibold text-slate-500 block">
                          Certifications
                        </span>
                        <p className="text-xs sm:text-sm font-semibold text-slate-900 break-words">
                          {!isNoValueRequirement(
                            candidate.candidate_certifications || candidate.certifications
                          )
                            ? candidate.candidate_certifications || candidate.certifications
                            : 'No certifications listed'}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 border border-slate-200/70 px-3.5 py-2.5 text-xs">
                      <span className="font-semibold text-slate-600 flex items-center gap-1.5">
                        <FileText className="w-3.5 h-3.5 text-slate-500" />
                        <span>Resume Completeness</span>
                      </span>
                      <span className="font-semibold text-slate-900 tabular-nums">
                        {candidate.completeness_score ?? 100}% ({candidate.completeness_status || 'Complete'})
                      </span>
                    </div>

                    {candidate.requirement_evaluations && candidate.requirement_evaluations.length > 0 && (
                      <RequirementEvidence
                        items={candidate.requirement_evaluations}
                        clarificationResponses={candidate.clarification_responses}
                        confirmedAt={candidate.created_at || candidate.date}
                      />
                    )}
                  </div>

                  {/* 7. HR Shortlisting Notes */}
                  <div className="space-y-2.5 pt-5 border-t border-slate-100 print:hidden">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor={`hr-note-card-${candidate.id}`}
                        className="text-xs font-semibold uppercase tracking-wider text-slate-500"
                      >
                        HR Shortlisting Notes
                      </label>
                      {savedSuccess[candidate.id] && (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                          <Check className="w-3.5 h-3.5" />
                          <span>Saved</span>
                        </span>
                      )}
                    </div>
                    <textarea
                      id={`hr-note-card-${candidate.id}`}
                      rows={3}
                      value={noteValue}
                      onChange={(e) => onNoteChange(candidate.id, e.target.value)}
                      placeholder="Write interview feedback or hiring notes for this candidate"
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 focus:bg-white px-3.5 py-2.5 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-[#D10043] resize-y"
                    />
                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={Boolean(savingNotes[candidate.id])}
                        onClick={() => onSaveNote(candidate.id)}
                        className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-[#D10043] disabled:bg-slate-300 text-white text-xs font-semibold transition-colors cursor-pointer"
                      >
                        <Save className="w-3.5 h-3.5" />
                        <span>{savingNotes[candidate.id] ? 'Saving note' : 'Save Note'}</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Contact Footer */}
                <div className="px-4 sm:px-6 py-4 bg-slate-50 border-t border-slate-200/80 space-y-1.5 text-xs text-slate-600">
                  <div className="flex items-center gap-2 min-w-0">
                    <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span className="break-all font-medium text-slate-700">
                      {cleanDisplayText(candidate.email, 'Email not provided')}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                    <span className="inline-flex items-center gap-1.5">
                      <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span>{cleanDisplayText(candidate.phone, 'Phone not provided')}</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span>{cleanDisplayText(candidate.location, 'Location not specified')}</span>
                    </span>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* VIEW 2: CLEAN COMPARISON MATRIX TABLE */}
      {compareViewMode === 'table' && (
        <div className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
          <div className="xl:hidden px-4 py-2.5 bg-slate-50 border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 print:hidden">
            <span className="font-medium">Swipe horizontally to compare every candidate column</span>
            <button
              type="button"
              onClick={() => onCompareViewModeChange('cards')}
              className="font-semibold text-[#D10043] hover:underline cursor-pointer"
            >
              Switch to Side-by-Side Cards
            </button>
          </div>
          <div className={styles.matrixScroll}>
            <table className={styles.matrix}>
              <thead>
                <tr>
                  <th className="sm:sticky sm:left-0 sm:z-20 w-[140px] min-w-[140px] sm:w-[200px] sm:min-w-[200px] lg:w-[220px] lg:min-w-[220px] p-3.5 sm:p-5 text-left text-xs font-semibold uppercase tracking-wider text-slate-600 bg-slate-50 border-b border-r border-slate-200">
                    Comparison Criteria
                  </th>
                  {selectedCandidatesData.map((candidate, idx) => {
                    const isTop = idx === 0 && !isAllZero;
                    return (
                      <th
                        key={candidate.id}
                        className={`min-w-[250px] sm:min-w-[300px] lg:min-w-[320px] p-3.5 sm:p-5 text-left border-b border-slate-200 ${
                          isTop ? 'bg-rose-50/45' : 'bg-slate-50/70'
                        }`}
                      >
                        <div className="flex items-start gap-3.5">
                          <CompareAvatar
                            src={resolveCandidateAvatarSrc(candidate)}
                            name={candidate.name}
                            size="md"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5 mb-1">
                              <span
                                className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                                  isTop
                                    ? 'bg-[#D10043] text-white'
                                    : 'bg-slate-200 text-slate-800'
                                }`}
                              >
                                {getRankLabel(idx, hasTiedWinner && idx <= 1)}
                              </span>
                              <span className="px-2 py-0.5 rounded-full bg-white border border-slate-200 text-xs font-bold text-slate-900 tabular-nums">
                                {candidate.matchScore || 0}%
                              </span>
                            </div>
                            <p className="text-sm sm:text-base font-semibold text-slate-900 leading-snug break-words">
                              {candidate.name}
                            </p>
                            <p className="text-xs text-slate-600 font-medium mt-0.5 break-words">
                              {cleanDisplayText(
                                candidate.applied_job_title || candidate.preferredJob,
                                'Position not specified'
                              )}
                            </p>
                          </div>
                        </div>
                      </th>
                    );
                  })}
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-200 text-sm">
                {/* Overall Match & Verdict */}
                <tr>
                  <td className="sm:sticky sm:left-0 sm:z-10 p-3.5 sm:p-4 font-semibold text-slate-800 bg-slate-50 border-r border-slate-200">
                    Overall Match and Fit Verdict
                  </td>
                  {selectedCandidatesData.map((c) => (
                    <td key={c.id} className="p-4">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xl font-semibold text-slate-900 tabular-nums">
                          {c.matchScore || 0}%
                        </span>
                        {c.fit_verdict && (
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border ${getVerdictBadgeStyle(
                              c.fit_verdict
                            )}`}
                          >
                            {c.fit_verdict}
                          </span>
                        )}
                      </div>
                    </td>
                  ))}
                </tr>

                {/* Category Scores */}
                <tr>
                  <td className="sm:sticky sm:left-0 sm:z-10 p-3.5 sm:p-4 font-semibold text-slate-800 bg-slate-50 border-r border-slate-200">
                    Category Score Breakdown
                  </td>
                  {selectedCandidatesData.map((c) => (
                    <td key={c.id} className="p-4">
                      <div className="grid grid-cols-2 gap-2 text-xs">
                        <div className="rounded-lg bg-blue-50/70 border border-blue-100 p-2.5">
                          <span className="text-slate-600 block">Skills</span>
                          <strong className="text-sm text-blue-800 tabular-nums">{c.skillsScore || 0}%</strong>
                        </div>
                        <div className="rounded-lg bg-violet-50/70 border border-violet-100 p-2.5">
                          <span className="text-slate-600 block">Work Experience</span>
                          <strong className="text-sm text-violet-800 tabular-nums">
                            {c.experienceScore || 0}%
                          </strong>
                        </div>
                        <div className="rounded-lg bg-emerald-50/70 border border-emerald-100 p-2.5">
                          <span className="text-slate-600 block">Education</span>
                          <strong className="text-sm text-emerald-800 tabular-nums">
                            {c.education_score ?? c.educationScore ?? 0}%
                          </strong>
                        </div>
                        <div className="rounded-lg bg-amber-50/70 border border-amber-100 p-2.5">
                          <span className="text-slate-600 block">Certifications</span>
                          <strong className="text-sm text-amber-800 tabular-nums">
                            {c.certificationsScore || 0}%
                          </strong>
                        </div>
                      </div>
                    </td>
                  ))}
                </tr>

                {/* Key Differentiator */}
                <tr>
                  <td className="sm:sticky sm:left-0 sm:z-10 p-3.5 sm:p-4 font-semibold text-slate-800 bg-slate-50 border-r border-slate-200">
                    What Sets Them Apart
                  </td>
                  {selectedCandidatesData.map((c) => (
                    <td key={c.id} className="p-4 text-xs sm:text-sm text-slate-700 leading-relaxed">
                      {cleanDisplayText(c.key_differentiator, 'Review strengths and category scores below.')}
                    </td>
                  ))}
                </tr>

                {/* Ranking Explanation */}
                <tr>
                  <td className="sm:sticky sm:left-0 sm:z-10 p-3.5 sm:p-4 font-semibold text-slate-800 bg-slate-50 border-r border-slate-200">
                    Ranking Explanation
                  </td>
                  {selectedCandidatesData.map((c) => (
                    <td key={c.id} className="p-4 text-xs sm:text-sm text-slate-700 leading-relaxed">
                      {cleanDisplayText(c.ai_reasoning || c.ai_summary, 'No detailed reasoning available.')}
                    </td>
                  ))}
                </tr>

                {/* Onboarding Outlook */}
                <tr>
                  <td className="sm:sticky sm:left-0 sm:z-10 p-3.5 sm:p-4 font-semibold text-slate-800 bg-slate-50 border-r border-slate-200">
                    Onboarding Outlook
                  </td>
                  {selectedCandidatesData.map((c) => (
                    <td key={c.id} className="p-4 text-xs sm:text-sm text-slate-700 leading-relaxed">
                      {cleanDisplayText(c.onboarding_note, 'Standard role onboarding expected.')}
                    </td>
                  ))}
                </tr>

                {/* Strengths */}
                <tr>
                  <td className="sm:sticky sm:left-0 sm:z-10 p-3.5 sm:p-4 font-semibold text-slate-800 bg-slate-50 border-r border-slate-200">
                    Key Strengths
                  </td>
                  {selectedCandidatesData.map((c) => (
                    <td key={c.id} className="p-4">
                      {Array.isArray(c.strengths) && c.strengths.length > 0 ? (
                        <ul className="space-y-1.5 text-xs sm:text-sm text-slate-700">
                          {c.strengths.map((s, idx) => (
                            <li key={idx} className="flex items-start gap-2">
                              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                              <span>{s}</span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <span className="text-xs text-slate-500">No strengths listed</span>
                      )}
                    </td>
                  ))}
                </tr>

                {/* Gaps */}
                <tr>
                  <td className="sm:sticky sm:left-0 sm:z-10 p-3.5 sm:p-4 font-semibold text-slate-800 bg-slate-50 border-r border-slate-200">
                    Gaps to Check
                  </td>
                  {selectedCandidatesData.map((c) => (
                    <td key={c.id} className="p-4">
                      {Array.isArray(c.weaknesses) && c.weaknesses.length > 0 ? (
                        <ul className="space-y-1.5 text-xs sm:text-sm text-slate-700">
                          {c.weaknesses.map((w, idx) => (
                            <li key={idx} className="flex items-start gap-2">
                              <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                              <span>{w}</span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <span className="text-xs font-semibold text-emerald-700">No major gaps identified</span>
                      )}
                    </td>
                  ))}
                </tr>

                {/* Matched Skills */}
                <tr>
                  <td className="sm:sticky sm:left-0 sm:z-10 p-3.5 sm:p-4 font-semibold text-slate-800 bg-slate-50 border-r border-slate-200">
                    Matched Required Skills
                  </td>
                  {selectedCandidatesData.map((c) => (
                    <td key={c.id} className="p-4">
                      {c.matched_skills && c.matched_skills.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {c.matched_skills.map((skill, idx) => (
                            <span
                              key={idx}
                              className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold"
                            >
                              {skill}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <span className="text-xs text-slate-500">No direct matches</span>
                      )}
                    </td>
                  ))}
                </tr>

                {/* Missing Skills */}
                <tr>
                  <td className="sm:sticky sm:left-0 sm:z-10 p-3.5 sm:p-4 font-semibold text-slate-800 bg-slate-50 border-r border-slate-200">
                    Missing Required Skills
                  </td>
                  {selectedCandidatesData.map((c) => (
                    <td key={c.id} className="p-4">
                      {c.missing_skills && c.missing_skills.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {c.missing_skills.map((skill, idx) => (
                            <span
                              key={idx}
                              className="px-2 py-0.5 rounded-md bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold"
                            >
                              {skill}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <span className="text-xs font-semibold text-emerald-700">All required skills met</span>
                      )}
                    </td>
                  ))}
                </tr>

                {/* Education & Certifications */}
                <tr>
                  <td className="sm:sticky sm:left-0 sm:z-10 p-3.5 sm:p-4 font-semibold text-slate-800 bg-slate-50 border-r border-slate-200">
                    Education and Certifications
                  </td>
                  {selectedCandidatesData.map((c) => (
                    <td key={c.id} className="p-4 space-y-2 text-xs sm:text-sm text-slate-700">
                      <div>
                        <span className="text-xs font-semibold text-slate-500 block">Education</span>
                        <span className="font-semibold text-slate-900">
                          {!isNoValueRequirement(c.candidate_degree || c.highest_educational_attainment || c.degree)
                            ? c.candidate_degree || c.highest_educational_attainment || c.degree
                            : 'Not specified'}
                        </span>
                      </div>
                      <div>
                        <span className="text-xs font-semibold text-slate-500 block">Certifications</span>
                        <span className="font-semibold text-slate-900">
                          {!isNoValueRequirement(c.candidate_certifications || c.certifications)
                            ? c.candidate_certifications || c.certifications
                            : 'No certifications listed'}
                        </span>
                      </div>
                    </td>
                  ))}
                </tr>

                {/* Suggested Interview Questions */}
                <tr>
                  <td className="sm:sticky sm:left-0 sm:z-10 p-3.5 sm:p-4 font-semibold text-slate-800 bg-slate-50 border-r border-slate-200">
                    Suggested Interview Questions
                  </td>
                  {selectedCandidatesData.map((c) => (
                    <td key={c.id} className="p-4">
                      {Array.isArray(c.interview_questions) && c.interview_questions.length > 0 ? (
                        <ol className="space-y-2 text-xs sm:text-sm text-slate-700 list-decimal pl-4">
                          {c.interview_questions.map((q, idx) => (
                            <li key={idx} className="leading-relaxed">
                              {q}
                            </li>
                          ))}
                        </ol>
                      ) : (
                        <span className="text-xs text-slate-500">No interview questions generated</span>
                      )}
                    </td>
                  ))}
                </tr>

                {/* Contact Info */}
                <tr>
                  <td className="sm:sticky sm:left-0 sm:z-10 p-3.5 sm:p-4 font-semibold text-slate-800 bg-slate-50 border-r border-slate-200">
                    Contact Details
                  </td>
                  {selectedCandidatesData.map((c) => (
                    <td key={c.id} className="p-4 space-y-1 text-xs text-slate-700">
                      <p className="break-all font-medium">{cleanDisplayText(c.email, 'Email not provided')}</p>
                      <p>{cleanDisplayText(c.phone, 'Phone not provided')}</p>
                      <p>{cleanDisplayText(c.location, 'Location not specified')}</p>
                    </td>
                  ))}
                </tr>

                {/* HR Shortlisting Notes */}
                <tr className="print:hidden">
                  <td className="sm:sticky sm:left-0 sm:z-10 p-3.5 sm:p-4 font-semibold text-slate-800 bg-slate-50 border-r border-slate-200">
                    HR Shortlisting Notes
                  </td>
                  {selectedCandidatesData.map((c) => (
                    <td key={c.id} className="p-4 space-y-2">
                      <textarea
                        rows={3}
                        aria-label={`HR shortlisting notes for ${c.name}`}
                        value={candidateNotes[c.id] ?? c.hr_shortlist_notes ?? ''}
                        onChange={(e) => onNoteChange(c.id, e.target.value)}
                        placeholder="Add interview feedback or hiring notes"
                        className="w-full rounded-xl border border-slate-200 bg-slate-50 focus:bg-white px-3 py-2 text-xs sm:text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-[#D10043]"
                      />
                      <div className="flex items-center justify-between gap-2">
                        {savedSuccess[c.id] ? (
                          <span className="text-xs font-semibold text-emerald-700 inline-flex items-center gap-1">
                            <Check className="w-3.5 h-3.5" />
                            <span>Saved</span>
                          </span>
                        ) : (
                          <span />
                        )}
                        <button
                          type="button"
                          disabled={Boolean(savingNotes[c.id])}
                          onClick={() => onSaveNote(c.id)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-[#D10043] disabled:bg-slate-300 text-white text-xs font-semibold transition-colors cursor-pointer"
                        >
                          <Save className="w-3.5 h-3.5" />
                          <span>{savingNotes[c.id] ? 'Saving note' : 'Save Note'}</span>
                        </button>
                      </div>
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Bottom Footer Action Bar */}
      <div className="pt-4 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-3 print:hidden">
        <button
          type="button"
          onClick={onBackToSelection}
          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-white border border-slate-200 text-slate-700 hover:text-[#D10043] hover:border-rose-200 text-sm font-semibold shadow-2xs transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Candidate Selection</span>
        </button>
        <p className="text-xs sm:text-sm text-slate-500 font-medium">
          Showing {selectedCandidatesData.length} candidates evaluated for {targetJobTitle}
        </p>
      </div>
    </div>
  );
};

export default CompareResultsView;
