import React, { useEffect, useState } from 'react';
import { ArrowLeft, CheckCircle2, Sparkles, Scale } from 'lucide-react';
import CompareAvatar from './CompareAvatar';

export interface LoaderCandidatePreview {
  id: number;
  name: string;
  role: string;
  profileImage?: string | null;
}

interface CompareAnalysisLoaderProps {
  candidates: LoaderCandidatePreview[];
  targetJobTitle?: string;
  onCancel: () => void;
}

const ANALYSIS_STEPS = [
  {
    title: 'Reading candidate profiles and resumes',
    detail: 'Gathering skills, work history, education, and certifications for every selected applicant',
  },
  {
    title: 'Scoring against job requirements',
    detail: 'Checking required skills, years of experience, degree alignment, and credentials',
  },
  {
    title: 'Evaluating head-to-head role fit',
    detail: 'Comparing strengths, gaps, and day-one readiness across every category',
  },
  {
    title: 'Preparing your comparison report',
    detail: 'Organizing candidate rankings, takeaways, next steps, and interview questions',
  },
];

const CompareAnalysisLoader: React.FC<CompareAnalysisLoaderProps> = ({
  candidates,
  targetJobTitle,
  onCancel,
}) => {
  const [activeStep, setActiveStep] = useState(0);
  const [progressPercent, setProgressPercent] = useState(14);

  useEffect(() => {
    setActiveStep(0);
    setProgressPercent(14);

    const stepTimers = [
      window.setTimeout(() => {
        setActiveStep(1);
        setProgressPercent(42);
      }, 650),
      window.setTimeout(() => {
        setActiveStep(2);
        setProgressPercent(70);
      }, 1500),
      window.setTimeout(() => {
        setActiveStep(3);
        setProgressPercent(88);
      }, 2800),
    ];

    const creepInterval = window.setInterval(() => {
      setProgressPercent((prev) => (prev < 95 ? prev + 1 : prev));
    }, 900);

    return () => {
      stepTimers.forEach((t) => window.clearTimeout(t));
      window.clearInterval(creepInterval);
    };
  }, [candidates.map((c) => c.id).join(','), targetJobTitle]);

  return (
    <div className="w-full pb-16" role="status" aria-live="polite" aria-busy="true">
      <div className="mb-5">
        <button
          type="button"
          onClick={onCancel}
          className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold text-slate-600 hover:text-[#D10043] transition-colors cursor-pointer"
        >
          <span className="p-1.5 rounded-lg bg-white border border-slate-200 shadow-2xs">
            <ArrowLeft className="w-4 h-4" />
          </span>
          <span>Back to Candidate Selection</span>
        </button>
      </div>

      <section className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
        {/* Animated Top Accent Progress Strip */}
        <div className="h-1.5 w-full bg-slate-100 overflow-hidden">
          <div
            className="h-full bg-gradient-to-r from-[#D10043] via-rose-500 to-indigo-600 transition-all duration-700 ease-out"
            style={{ width: `${progressPercent}%` }}
          />
        </div>

        <div className="p-4 sm:p-10 lg:p-12">
          <div className="max-w-4xl mx-auto">
            {/* Status Pill & Heading */}
            <div className="flex flex-col items-center text-center">
              <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-rose-50 border border-rose-200/80 text-[#B90038] text-xs font-semibold mb-4">
                <span className="relative flex h-2.5 w-2.5">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#D10043] opacity-75" />
                  <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[#D10043]" />
                </span>
                <Sparkles className="w-3.5 h-3.5" />
                <span>Candidate Comparison in Progress</span>
              </div>

              <h1 className="text-xl sm:text-2xl font-semibold text-slate-900 tracking-tight">
                Evaluating your selected candidates
              </h1>
              <p className="mt-2 text-sm text-slate-600 max-w-2xl leading-relaxed">
                {targetJobTitle
                  ? `Running a detailed side-by-side evaluation of ${candidates.length} candidates for ${targetJobTitle}.`
                  : `Running a detailed side-by-side evaluation of ${candidates.length} candidates against the target job requirements.`}
              </p>
            </div>

            {/* Selected Candidates Lineup with Real Profile Pictures */}
            {candidates.length > 0 && (
              <div className="mt-6 sm:mt-8 grid grid-cols-1 sm:flex sm:flex-wrap sm:items-stretch sm:justify-center gap-3 sm:gap-4">
                {candidates.map((cand, index) => (
                  <React.Fragment key={cand.id}>
                    <div className="flex items-center gap-3.5 px-3.5 sm:px-4 py-3 sm:py-3.5 rounded-xl border border-slate-200 bg-slate-50/70 w-full sm:w-auto sm:min-w-[220px] sm:max-w-[300px] sm:flex-1">
                      <div className="relative shrink-0">
                        <CompareAvatar
                          src={cand.profileImage}
                          name={cand.name}
                          size="lg"
                        />
                        <span className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-white border border-slate-200 flex items-center justify-center shadow-2xs">
                          <span className="w-2 h-2 rounded-full bg-[#D10043] animate-pulse" />
                        </span>
                      </div>
                      <div className="min-w-0 flex-1 text-left">
                        <p className="text-sm font-semibold text-slate-900 leading-snug break-words">
                          {cand.name}
                        </p>
                        <p className="text-xs text-slate-500 font-medium mt-0.5 leading-snug break-words">
                          {cand.role || 'Candidate profile'}
                        </p>
                      </div>
                    </div>

                    {index < candidates.length - 1 && (
                      <div
                        className="hidden sm:flex items-center justify-center self-center shrink-0"
                        aria-hidden="true"
                      >
                        <span className="w-8 h-8 rounded-full bg-rose-50 border border-rose-200 text-[#B90038] text-[11px] font-bold flex items-center justify-center">
                          VS
                        </span>
                      </div>
                    )}
                  </React.Fragment>
                ))}
              </div>
            )}

            {/* Progress Percentage Bar */}
            <div className="mt-6 sm:mt-8 bg-slate-50 border border-slate-200/80 rounded-2xl p-4 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2.5 mb-3">
                <div className="flex items-center gap-2 text-xs sm:text-sm font-semibold text-slate-800">
                  <Scale className="w-4 h-4 text-[#D10043]" />
                  <span>Live analysis checklist</span>
                </div>
                <span className="text-xs font-semibold text-[#B90038] tabular-nums bg-rose-50 border border-rose-200/80 px-2.5 py-0.5 rounded-full">
                  {progressPercent}% complete
                </span>
              </div>

              <div className="h-2 w-full rounded-full bg-slate-200/80 overflow-hidden mb-5">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#D10043] via-rose-500 to-indigo-600 transition-all duration-700 ease-out"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>

              {/* 4-Step Live Checklist */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {ANALYSIS_STEPS.map((step, idx) => {
                  const isDone = idx < activeStep;
                  const isCurrent = idx === activeStep;
                  return (
                    <div
                      key={step.title}
                      className={`flex items-start gap-3 p-3.5 rounded-xl border transition-all duration-300 ${
                        isDone
                          ? 'bg-emerald-50/50 border-emerald-200/80'
                          : isCurrent
                            ? 'bg-white border-rose-300 shadow-2xs ring-2 ring-rose-500/10'
                            : 'bg-white/60 border-slate-200/70 opacity-70'
                      }`}
                    >
                      <div className="shrink-0 mt-0.5">
                        {isDone ? (
                          <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                        ) : isCurrent ? (
                          <span className="flex w-5 h-5 items-center justify-center">
                            <span className="w-4 h-4 rounded-full border-2 border-rose-200 border-t-[#D10043] animate-spin" />
                          </span>
                        ) : (
                          <span className="w-5 h-5 rounded-full border border-slate-300 text-slate-500 text-[11px] font-semibold inline-flex items-center justify-center">
                            {idx + 1}
                          </span>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center justify-between gap-1.5 sm:gap-2">
                          <p
                            className={`text-xs sm:text-sm font-semibold leading-snug ${
                              isDone
                                ? 'text-emerald-950'
                                : isCurrent
                                  ? 'text-slate-900'
                                  : 'text-slate-600'
                            }`}
                          >
                            {step.title}
                          </p>
                          <span
                            className={`text-[11px] font-semibold shrink-0 px-2 py-0.5 rounded-full ${
                              isDone
                                ? 'bg-emerald-100 text-emerald-800'
                                : isCurrent
                                  ? 'bg-rose-50 text-[#B90038]'
                                  : 'bg-slate-100 text-slate-500'
                            }`}
                          >
                            {isDone ? 'Done' : isCurrent ? 'Working' : 'Queued'}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                          {step.detail}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};

export default CompareAnalysisLoader;
