import React from 'react';
import { Helmet } from 'react-helmet-async';
import { ChevronRight, MessageSquare } from 'lucide-react';
import { portalPageClassName } from '@/styles/portal';
import Header from '../../components/layout/Header';
import Sidebar from '../../components/layout/Sidebar';
import ChatLayout from '../../components/chat/ChatLayout';

interface MessagesPageProps {
  showApplicantProfiles?: boolean;
}

const MessagesPage: React.FC<MessagesPageProps> = ({ showApplicantProfiles = false }) => (
  <div className="min-h-screen bg-[#F8FAFC] text-slate-900 antialiased font-['Inter',_sans-serif] flex flex-col overflow-x-clip">
    <Helmet>
      <title>{showApplicantProfiles ? 'Communication Center' : 'Messages'} | Mariwasa Recruitment</title>
    </Helmet>

    <Header />

    <div className="flex flex-1 min-w-0">
      <Sidebar />
      <main className={`${portalPageClassName} min-w-0 space-y-4 sm:space-y-6 overflow-x-clip`}>
        <header className="border-b border-slate-200 pb-3.5 sm:pb-5">
          {showApplicantProfiles && (
            <div className="mb-2 sm:mb-3 flex flex-wrap items-center gap-2 text-xs font-medium text-slate-600">
              <MessageSquare size={14} className="text-[#D10043] shrink-0" aria-hidden="true" />
              <span>Talent Acquisition</span>
              <ChevronRight size={12} className="text-slate-400 shrink-0" aria-hidden="true" />
              <span className="font-semibold text-slate-900">Messages</span>
            </div>
          )}
          <h1 className="text-xl font-semibold leading-tight tracking-tight text-slate-950 sm:text-3xl">
            {showApplicantProfiles ? 'Communication Center' : 'Messages'}
          </h1>
          {showApplicantProfiles && (
            <p className="mt-1 sm:mt-1.5 text-xs sm:text-sm leading-relaxed text-slate-600">
              Manage applicant conversations and internal team messages.
            </p>
          )}
        </header>

        <ChatLayout showApplicantProfiles={showApplicantProfiles} />
      </main>
    </div>
  </div>
);

export default MessagesPage;
