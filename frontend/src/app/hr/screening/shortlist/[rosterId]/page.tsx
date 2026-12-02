'use client';

import React, { useState } from 'react';
import { useParams } from 'next/navigation';
import { Helmet } from 'react-helmet-async';
import { useNavigate } from '@/utils/navigation';
import Header from '@/components/layout/Header';
import Sidebar from '@/components/layout/Sidebar';
import RosterPipelineModal from '@/components/hr/screening/RosterPipelineModal';
import ScheduleInterviewModal from '@/components/modals/hr/ScheduleInterviewModal';
import ViewCandidateDetailsModal from '@/components/modals/hr/ViewCandidateDetailsModal';
import { portalPageClassName } from '@/styles/portal';
import { useGetApplicationsQuery, useUpdateApplicationStatusMutation } from '@/redux/api/apiSlice';

export default function ShortlistRosterFullPage() {
  const params = useParams<{ rosterId: string }>();
  const navigate = useNavigate();
  const rosterId = params?.rosterId || '';

  const { refetch } = useGetApplicationsQuery();
  const [updateStatus] = useUpdateApplicationStatusMutation();

  const [selectedCandidate, setSelectedCandidate] = useState<any | null>(null);
  const [interviewModalOpen, setInterviewModalOpen] = useState<boolean>(false);
  const [detailsModalOpen, setDetailsModalOpen] = useState<boolean>(false);

  return (
    <div className={portalPageClassName}>
      <Helmet>
        <title>Shortlist Roster Pipeline - Mariwasa HR</title>
      </Helmet>

      <Header />

      <div className="flex flex-1">
        <Sidebar />

        <main className="flex-1 min-w-0 px-4 sm:px-6 lg:px-8 py-6 max-w-[1680px] mx-auto w-full flex flex-col">
          <RosterPipelineModal
            rosterId={rosterId}
            isOpen={Boolean(rosterId)}
            fullPage={true}
            onClose={() => navigate('/hr/screeningportal?tab=shortlists')}
            onScheduleInterview={(c) => {
              setSelectedCandidate(c);
              setInterviewModalOpen(true);
            }}
            onOpenDetails={(c) => {
              setSelectedCandidate(c);
              setDetailsModalOpen(true);
            }}
          />
        </main>
      </div>

      <ScheduleInterviewModal
        isOpen={interviewModalOpen}
        onClose={() => setInterviewModalOpen(false)}
        candidate={selectedCandidate}
        onScheduled={() => {
          if (selectedCandidate) {
            setSelectedCandidate((prev: any) => ({ ...prev, status: 'Interview Scheduled' }));
          }
          refetch();
        }}
      />

      <ViewCandidateDetailsModal
        isOpen={detailsModalOpen}
        onClose={() => setDetailsModalOpen(false)}
        candidate={selectedCandidate}
        onOpenInterview={(c) => {
          setSelectedCandidate(c);
          setInterviewModalOpen(true);
        }}
        onUpdateStatus={async (id, status) => {
          await updateStatus({ id, status }).unwrap();
          refetch();
        }}
      />
    </div>
  );
}
