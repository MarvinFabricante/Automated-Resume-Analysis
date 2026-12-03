import React from 'react';
import { Helmet } from 'react-helmet-async';
import {
  X, Briefcase, MapPin, Building2, DollarSign,
  ListChecks, FileText, Clock, CheckCircle2,
  AlertCircle, Globe, Wallet, GraduationCap, Trophy, Award, Sliders, Edit3, LucideIcon
} from 'lucide-react';
import { Job, DEFAULT_JOB_SCORING_WEIGHTS } from '../../../types';
import { WEIGHT_FIELDS } from './JobScoringWeightsEditor';

interface DetailCardProps {
  icon: LucideIcon;
  label: string;
  value?: string | number | null;
  colorClass?: string;
}

const DetailCard: React.FC<DetailCardProps> = ({ icon: Icon, label, value, colorClass = "text-slate-400" }) => (
  <div className="group p-4 rounded-xl bg-slate-50/70 border border-slate-200/70 hover:bg-white hover:border-slate-300 hover:shadow-sm transition-all duration-200 flex items-center gap-3.5">
    <div className={`w-11 h-11 rounded-xl bg-white border border-slate-200/80 flex items-center justify-center shadow-2xs shrink-0 ${colorClass}`}>
      <Icon className="w-5 h-5" />
    </div>
    <div className="min-w-0">
      <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-0.5">{label}</p>
      <p className="text-sm sm:text-base font-semibold text-slate-900 truncate">{value || 'N/A'}</p>
    </div>
  </div>
);

interface ViewJobDetailsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onEdit?: (job: Job) => void;
  job: (Job & { [key: string]: any }) | null;
}

const ViewJobDetailsModal: React.FC<ViewJobDetailsModalProps> = ({ isOpen, onClose, onEdit, job }) => {
  if (!isOpen || !job) return null;

  const skillsArray = typeof job.skills_requirements === 'string'
    ? job.skills_requirements.split(',').map((s: string) => s.trim())
    : Array.isArray(job.skills_requirements) ? job.skills_requirements : [];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-md transition-opacity duration-300">
      <Helmet>
        <title>{job.job_title || job.title} | Job Details</title>
      </Helmet>
      <div className="bg-white w-full max-w-6xl rounded-xl sm:rounded-xl shadow-lg overflow-hidden animate-in fade-in zoom-in-95 duration-200 max-h-[92vh] sm:max-h-[90vh] flex flex-col relative border border-slate-200/80">

        {/* Modal Header */}
        <div className="px-4 sm:px-8 md:px-10 py-4 sm:py-6 md:py-8 border-b border-slate-50 flex justify-between items-center bg-white/80 backdrop-blur-md sticky top-0 z-10">
          <div className="min-w-0 pr-2">
            <div className="flex items-center gap-2 mb-1 sm:mb-1.5 flex-wrap">
              <div className="w-6 sm:w-8 h-1 sm:h-1.5 bg-[#D10043] rounded-full" />
              <span className="text-xs sm:text-xs font-semibold uppercase tracking-[0.2em] text-[#D10043]">Job Portal</span>
              <span className="mx-1 sm:mx-2 w-1 h-1 rounded-full bg-slate-300" />
              <span className="text-xs sm:text-xs font-semibold text-slate-400 uppercase tracking-widest">Preview Mode</span>
            </div>
            <div className="flex flex-wrap items-center gap-2 sm:gap-3">
              <h2 className="text-xl sm:text-2xl md:text-2xl font-semibold text-slate-900 tracking-tight truncate">{job.job_title || job.title}</h2>
              <span className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-0.5 sm:py-1 rounded-full text-xs sm:text-xs font-semibold uppercase border tracking-tighter shrink-0 ${job.is_active
                  ? 'bg-emerald-50 text-emerald-600 border-emerald-100'
                  : 'bg-slate-50 text-slate-400 border-slate-100'
                }`}>
                <div className={`w-1.5 h-1.5 rounded-full ${job.is_active ? 'bg-emerald-500 animate-pulse' : 'bg-slate-300'}`} />
                {job.is_active ? 'Active Posting' : 'Inactive'}
              </span>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {onEdit && (
              <button
                type="button"
                onClick={() => onEdit(job)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-black text-white text-xs font-semibold transition-all active:scale-95 cursor-pointer"
              >
                <Edit3 size={14} />
                <span className="hidden sm:inline">Edit Position</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close job preview"
              className="group p-2 sm:p-3 hover:bg-red-50 rounded-lg sm:rounded-lg transition-all duration-300 text-slate-400 hover:text-red-500 shrink-0 cursor-pointer"
            >
              <X size={20} className="sm:w-6 sm:h-6 group-hover:rotate-90 transition-transform duration-300" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto custom-scrollbar">
          <div className="p-4 sm:p-6 md:p-10 space-y-6 sm:space-y-10">

            {/* Quick Stats Grid - 2x2 Layout for prominence */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 sm:gap-6">
              <DetailCard icon={Building2} label="Department" value={job.department} colorClass="text-blue-500" />
              <DetailCard icon={Clock} label="Job Type" value={job.job_type} colorClass="text-orange-500" />
              <DetailCard icon={MapPin} label="Location" value={job.location} colorClass="text-emerald-500" />
              <DetailCard icon={Wallet} label="Salary" value={job.salary_range} colorClass="text-[#D10043]" />
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 sm:gap-10">
              {/* Left Column: Main Content */}
              <div className="lg:col-span-2 space-y-8 sm:space-y-12">
                <section>
                  <div className="flex items-center gap-2.5 sm:gap-3 mb-3 sm:mb-4">
                    <div className="p-2 sm:p-2.5 rounded-xl bg-rose-50 text-[#D10043]">
                      <FileText size={18} />
                    </div>
                    <h3 className="text-base sm:text-lg font-semibold text-slate-900">Position Description</h3>
                  </div>
                  <div className="relative">
                    <div className="hidden sm:block absolute -left-6 top-0 bottom-0 w-1 bg-slate-50 rounded-full" />
                    <p className="text-sm sm:text-base text-slate-600 leading-relaxed whitespace-pre-line sm:pl-2">
                      {job.description || "No description provided for this position."}
                    </p>
                  </div>
                </section>

                <section className="p-5 sm:p-8 rounded-xl sm:rounded-xl bg-slate-900 text-white shadow-sm relative overflow-hidden group">
                  <div className="absolute top-0 right-0 w-32 h-32 bg-[#D10043]/10 rounded-full blur-3xl -mr-16 -mt-16 group-hover:scale-150 transition-transform duration-700" />
                  <div className="relative z-10">
                    <div className="flex items-center gap-2.5 sm:gap-3 mb-4 sm:mb-6">
                      <ListChecks size={20} className="text-[#D10043]" />
                      <h3 className="text-xs sm:text-sm font-semibold uppercase tracking-widest">Key Requirements</h3>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {skillsArray.length > 0 ? (
                        skillsArray.map((skill: string, idx: number) => (
                          <span
                            key={idx}
                            className="px-2.5 sm:px-3 py-1 sm:py-1.5 bg-white/10 border border-white/10 text-white text-xs font-semibold rounded-lg hover:bg-[#D10043] hover:border-[#D10043] transition-colors cursor-default"
                          >
                            {skill}
                          </span>
                        ))
                      ) : (
                        <p className="text-xs text-slate-500 italic">No specific skills listed.</p>
                      )}
                    </div>
                  </div>
                </section>
              </div>

              {/* Right Column: Sidebar Info */}
              <div className="space-y-4 sm:space-y-8">
                <div className="p-4 sm:p-6 rounded-xl sm:rounded-xl border-2 border-dashed border-slate-100 text-center">
                  <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1.5">Internal Reference</p>
                  <code className="text-xs sm:text-sm font-mono font-semibold text-slate-800">{job.job_id}</code>
                </div>

                <div className="p-4 sm:p-6 rounded-xl sm:rounded-xl bg-blue-50/50 border border-blue-100/50">
                  <div className="flex items-center gap-2 mb-2 text-blue-700">
                    <GraduationCap size={16} />
                    <span className="text-xs font-semibold uppercase tracking-wider">Education Needed</span>
                  </div>
                  <p className="text-xs sm:text-sm text-slate-800 font-semibold leading-normal">
                    {!job.education_requirements || /^(?:none|n\/?a|not required|not applicable|wala|-+)$/i.test(String(job.education_requirements).trim())
                      ? 'Not required'
                      : job.education_requirements}
                  </p>
                </div>

                <div className="p-4 sm:p-6 rounded-xl sm:rounded-xl bg-orange-50/50 border border-orange-100/50">
                  <div className="flex items-center gap-2 mb-2 text-orange-700">
                    <Trophy size={16} />
                    <span className="text-xs font-semibold uppercase tracking-wider">Experience Needed</span>
                  </div>
                  <p className="text-xs sm:text-sm text-slate-800 font-semibold leading-normal">
                    {!job.experience_requirements || /^(?:none|n\/?a|not required|not applicable|wala|-+)$/i.test(String(job.experience_requirements).trim())
                      ? 'Not required'
                      : job.experience_requirements}
                  </p>
                </div>

                <div className="p-4 sm:p-6 rounded-xl sm:rounded-xl bg-purple-50/50 border border-purple-100/50">
                  <div className="flex items-center gap-2 mb-2 text-purple-700">
                    <Award size={16} />
                    <span className="text-xs font-semibold uppercase tracking-wider">Certifications</span>
                  </div>
                  <p className="text-xs sm:text-sm text-slate-800 font-semibold leading-normal">
                    {!job.certifications_requirements || /^(?:none|n\/?a|not required|not applicable|wala|-+)$/i.test(String(job.certifications_requirements).trim())
                      ? 'Not required'
                      : job.certifications_requirements}
                  </p>
                </div>

                {(() => {
                  const activeWeights = job.scoring_weights || DEFAULT_JOB_SCORING_WEIGHTS;
                  return (
                    <div className="p-4 sm:p-6 rounded-xl sm:rounded-xl bg-slate-50 border border-slate-200/70">
                      <div className="flex items-center justify-between gap-2 mb-3">
                        <div className="flex items-center gap-2 text-slate-700">
                          <Sliders size={16} className="text-[#D10043]" />
                          <span className="text-xs font-semibold uppercase tracking-wider">Scoring Priorities</span>
                        </div>
                        <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-600">
                          {job.scoring_weights ? 'Job-Specific' : 'Global Default'}
                        </span>
                      </div>
                      <div className="bg-slate-200/80 h-2 rounded-full overflow-hidden flex mb-3" aria-hidden="true">
                        {WEIGHT_FIELDS.map((field) => {
                          const pct = Math.round((activeWeights[field.key] ?? 0) * 100);
                          return (
                            <div
                              key={field.key}
                              style={{ width: `${pct}%` }}
                              className={`${field.color} h-full`}
                              title={`${field.label}: ${pct}%`}
                            />
                          );
                        })}
                      </div>
                      <div className="space-y-2">
                        {WEIGHT_FIELDS.map((field) => {
                          const pct = Math.round((activeWeights[field.key] ?? 0) * 100);
                          return (
                            <div key={field.key} className="flex items-center justify-between text-xs">
                              <span className="text-slate-600 font-medium flex items-center gap-1.5">
                                <span className={`w-2 h-2 rounded-full ${field.color}`} />
                                {field.label}
                              </span>
                              <span className="font-semibold text-slate-900">{pct}%</span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}

                    <div className="p-4 sm:p-6 rounded-xl sm:rounded-xl bg-rose-50 border border-rose-100/50">
                      <div className="flex items-center gap-2 mb-2 text-[#D10043]">
                        <FileText size={16} />
                        <span className="text-xs font-semibold uppercase tracking-wider">Resume / CV Upload</span>
                      </div>
                      <p className="text-xs sm:text-sm text-slate-800 font-semibold leading-normal">
                        {job.require_resume_upload ? 'Required for applicants' : 'Not required'}
                      </p>
                    </div>

                <div className="p-4 sm:p-6 rounded-xl sm:rounded-xl bg-rose-50 border border-rose-100/50">
                  <div className="flex items-center gap-2 mb-2 sm:mb-3 text-[#D10043]">
                    <CheckCircle2 size={16} />
                    <span className="text-xs font-semibold uppercase tracking-wider">Verified Role</span>
                  </div>
                  <p className="text-xs text-slate-600 font-medium leading-relaxed">
                    This position has been verified by the HR department and is currently open for applications.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-8 md:px-10 py-3.5 sm:py-6 md:py-8 border-t border-slate-50 bg-slate-50/30 flex justify-end items-center sticky bottom-0 z-10 backdrop-blur-md">
          <button
            onClick={onClose}
            className="w-full sm:w-auto px-6 sm:px-10 py-3 sm:py-4 bg-slate-900 text-white rounded-lg sm:rounded-lg text-xs sm:text-sm font-semibold hover:bg-black transition-all shadow-lg active:scale-95 cursor-pointer text-center"
          >
            Close Preview
          </button>
        </div>
      </div>

      <style>{`
        .custom-scrollbar::-webkit-scrollbar {
          width: 6px;
        }
        .custom-scrollbar::-webkit-scrollbar-track {
          background: transparent;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb {
          background: #f1f1f1;
          border-radius: 10px;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover {
          background: #e5e5e5;
        }
      `}</style>
    </div>
  );
};

export default ViewJobDetailsModal;
