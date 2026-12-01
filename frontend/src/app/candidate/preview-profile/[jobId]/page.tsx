'use client';

import { useEffect } from 'react';
import { useNavigate, useParams } from '@/utils/navigation';

export default function LegacyCandidatePreviewProfileWithJobRedirect() {
  const navigate = useNavigate();
  const { jobId } = useParams<{ jobId?: string }>();

  useEffect(() => {
    navigate(jobId ? `/candidate/apply/${jobId}` : '/candidate/findjobs', { replace: true });
  }, [jobId, navigate]);

  return null;
}
