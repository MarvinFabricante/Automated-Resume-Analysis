'use client';

import { useEffect } from 'react';
import { useNavigate, useParams } from '@/utils/navigation';

export default function LegacyCandidateUpdateProfileWithJobRedirect() {
  const navigate = useNavigate();
  const { jobId } = useParams<{ jobId?: string }>();

  useEffect(() => {
    navigate(jobId ? `/candidate/apply/${jobId}` : '/candidate/update-profile', { replace: true });
  }, [jobId, navigate]);

  return null;
}
