import React from 'react';
import { useNavigate } from '@/utils/navigation';
import { Search, ArrowRight, FileText } from 'lucide-react';
import DashboardWelcome from '../../common/dashboard/DashboardWelcome';

interface WelcomeHeaderProps {
  applicationCount?: number;
  interviewCount?: number;
}

const WelcomeHeader: React.FC<WelcomeHeaderProps> = ({ applicationCount = 0, interviewCount = 0 }) => {
  const navigate = useNavigate();
  const fullname = typeof localStorage !== 'undefined' ? (localStorage.getItem('fullname') || 'Candidate') : 'Candidate';
  return (
    <DashboardWelcome
      name={fullname}
      description="Track your applications, review interview updates, and explore opportunities at Mariwasa Siam Ceramics."
      status={<>
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 bg-slate-100 border border-slate-200 px-2.5 py-1 rounded-md">
                <span className={`w-2 h-2 rounded-full ${applicationCount > 0 ? 'bg-emerald-500' : 'bg-slate-400'}`} />
                <strong className="text-slate-900 font-semibold">{applicationCount}</strong>{' '}
                Active {applicationCount === 1 ? 'Application' : 'Applications'}
              </span>

              {interviewCount > 0 ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#D10043] bg-rose-50 border border-rose-200 px-2.5 py-1 rounded-md">
                  <span className="w-2 h-2 rounded-full bg-[#D10043]" />
                  <strong className="font-semibold">{interviewCount}</strong> Interview Scheduled
                </span>
              ) : (
                <span className="text-xs text-slate-500 hidden sm:inline-block">
                  • Profile ready for review
                </span>
              )}
      </>}
      actions={<>
          <button
            type="button"
            onClick={() => navigate('/candidate/findjobs')}
            className="px-4 py-2 rounded-lg bg-[#D10043] hover:bg-[#b00038] text-white font-medium text-xs sm:text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <Search size={14} />
            <span>Browse Open Roles</span>
            <ArrowRight size={14} />
          </button>

          <button
            type="button"
            onClick={() => navigate('/candidate/applicationtracking')}
            className="px-4 py-2 rounded-lg bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 font-medium text-xs sm:text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <FileText size={14} className="text-slate-500" />
            <span>Track Applications</span>
          </button>
      </>}
    />
  );
};
export default WelcomeHeader;
