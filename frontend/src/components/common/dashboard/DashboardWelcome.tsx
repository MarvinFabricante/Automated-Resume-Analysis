import React from 'react';
import { Calendar, Sparkles } from 'lucide-react';

interface DashboardWelcomeProps {
  name: string;
  description: string;
  status: React.ReactNode;
  actions: React.ReactNode;
}

/** The Candidate welcome card is the shared visual reference for both portals. */
export default function DashboardWelcome({ name, description, status, actions }: DashboardWelcomeProps) {
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const today = new Intl.DateTimeFormat('en-US', {
    weekday: 'short', month: 'short', day: 'numeric', year: 'numeric',
  }).format(new Date());
  const initials = name.split(' ').filter(Boolean).slice(0, 2).map(word => word[0].toUpperCase()).join('');

  return (
    <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 mb-6">
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-5">
        <div className="flex items-start sm:items-center gap-4 min-w-0">
          <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-xl bg-slate-900 text-white font-semibold text-sm sm:text-base flex items-center justify-center shrink-0" aria-hidden="true">
            {initials}
          </div>
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-medium bg-slate-100 text-slate-700 border border-slate-200">
                <Sparkles size={11} className="text-[#D10043]" /> Mariwasa Recruitment
              </span>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-medium text-slate-500 bg-slate-50 border border-slate-200">
                <Calendar size={11} className="text-slate-400" /> {today}
              </span>
            </div>
            <h1 className="text-xl sm:text-2xl font-semibold text-slate-900 leading-tight break-words">{greeting}, {name}</h1>
            <p className="text-slate-600 text-sm leading-relaxed max-w-xl">{description}</p>
            <div className="flex flex-wrap items-center gap-2 pt-1">{status}</div>
          </div>
        </div>
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0 pt-3 xl:pt-0 border-t xl:border-t-0 border-slate-200">
          {actions}
        </div>
      </div>
    </section>
  );
}
