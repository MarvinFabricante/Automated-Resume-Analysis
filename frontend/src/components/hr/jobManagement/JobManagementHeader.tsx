import React from 'react';
import { Briefcase, ChevronRight, Download, Plus } from 'lucide-react';

interface JobManagementHeaderProps {
  onCreateJob: () => void;
  onExportCsv?: () => void;
  canExport?: boolean;
}

const JobManagementHeader: React.FC<JobManagementHeaderProps> = ({
  onCreateJob,
  onExportCsv,
  canExport = false,
}) => {
  return (
    <header className="pb-5 border-b border-slate-200/80">
      <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-500 mb-3">
        <span className="inline-flex items-center gap-1.5 text-slate-600">
          <Briefcase size={14} className="text-[#D10043]" />
          <span>Talent Acquisition</span>
        </span>
        <ChevronRight size={12} className="text-slate-400" />
        <span className="text-slate-900 font-semibold">Job Management</span>
      </div>

      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-950 leading-tight">
            Job Management
          </h1>
          <p className="text-sm text-slate-500 mt-1.5 max-w-2xl leading-relaxed">
            Publish open positions, track applicant volume and deadlines, and tailor per-role AI matching weights.
          </p>
        </div>

        <div className="grid grid-cols-1 min-[420px]:grid-cols-2 sm:flex sm:flex-wrap items-center gap-2.5 w-full lg:w-auto shrink-0">
          {onExportCsv && (
            <button
              type="button"
              onClick={onExportCsv}
              disabled={!canExport}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 h-10 px-4 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 hover:border-slate-300 shadow-2xs text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
              title="Export filtered positions to CSV"
            >
              <Download size={15} className="text-slate-500" />
              <span>Export CSV</span>
            </button>
          )}

          <button
            type="button"
            onClick={onCreateJob}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 h-10 px-5 rounded-xl bg-[#D10043] hover:bg-[#b5003a] text-white text-sm font-semibold shadow-sm shadow-[#D10043]/20 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus size={16} />
            <span>Create Position</span>
          </button>
        </div>
      </div>
    </header>
  );
};

export default JobManagementHeader;
