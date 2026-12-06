import React from 'react';
import { Briefcase, FileUp, TrendingUp, MessageSquare, ChevronRight } from 'lucide-react';
import { useNavigate } from '@/utils/navigation';

const QuickActions: React.FC = () => {
  const navigate = useNavigate();

  const ACTIONS = [
    {
      icon: Briefcase,
      label: 'Open Positions',
      desc: 'Active job openings',
      path: '/candidate/findjobs',
      iconColor: 'text-blue-600',
      iconBg: 'bg-blue-50 border-blue-100',
      hoverBorder: 'hover:border-blue-200'
    },
    {
      icon: FileUp,
      label: 'Find Job Suggestions',
      desc: 'Explore AI-suggested roles',
      path: '/candidate/apply',
      iconColor: 'text-[#D10043]',
      iconBg: 'bg-rose-50 border-rose-100',
      hoverBorder: 'hover:border-rose-200'
    },
    {
      icon: TrendingUp,
      label: 'My Applications',
      desc: 'Track your application status',
      path: '/candidate/applicationtracking',
      iconColor: 'text-emerald-600',
      iconBg: 'bg-emerald-50 border-emerald-100',
      hoverBorder: 'hover:border-emerald-200'
    },
    {
      icon: MessageSquare,
      label: 'Messages',
      desc: 'Messages from HR',
      path: '/candidate/messages',
      iconColor: 'text-purple-600',
      iconBg: 'bg-purple-50 border-purple-100',
      hoverBorder: 'hover:border-purple-200'
    }
  ];

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-4">
      <div className="flex items-center justify-between pb-3 border-b border-slate-200">
        <div>
          <h3 className="text-base font-semibold text-slate-900">Quick Actions</h3>
          <p className="text-xs text-slate-500 mt-0.5">Direct access to candidate tools</p>
        </div>
      </div>

      <div className="grid grid-cols-1 min-[400px]:grid-cols-2 gap-2.5 sm:gap-3">
        {ACTIONS.map((action, i) => {
          const Icon = action.icon;
          return (
            <button
              key={i}
              type="button"
              onClick={() => navigate(action.path)}
              className={`flex flex-col justify-between p-3.5 rounded-xl border border-slate-200 bg-slate-50/50 hover:bg-white ${action.hoverBorder} transition-colors group text-left cursor-pointer min-w-0`}
            >
              <div className="flex items-center justify-between w-full mb-2">
                <div className={`w-8 h-8 rounded-lg ${action.iconBg} ${action.iconColor} border flex items-center justify-center shrink-0`}>
                  <Icon size={16} />
                </div>
                <ChevronRight size={14} className="text-slate-400 group-hover:text-slate-700 transition-colors shrink-0" />
              </div>

              <div className="min-w-0">
                <p className="text-xs sm:text-sm font-semibold text-slate-900 group-hover:text-[#D10043] transition-colors leading-snug break-words">
                  {action.label}
                </p>
                <p className="text-[11px] text-slate-500 leading-snug break-words mt-0.5">
                  {action.desc}
                </p>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};

export default QuickActions;
