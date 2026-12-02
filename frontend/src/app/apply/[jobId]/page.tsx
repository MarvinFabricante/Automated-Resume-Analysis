'use client';

import { useEffect } from 'react';
import { useNavigate, useParams } from '@/utils/navigation';

export default function LegacyPublicApplyRedirect() {
  const navigate = useNavigate();
  const { jobId } = useParams<{ jobId?: string }>();

  useEffect(() => {
    const token = typeof localStorage !== 'undefined' ? localStorage.getItem('token') : null;
    const role = typeof localStorage !== 'undefined' ? localStorage.getItem('role') : null;
    if (token && (role || '').toUpperCase() === 'CANDIDATE' && jobId) {
      navigate(`/candidate/apply/${jobId}`, { replace: true });
    } else if (jobId) {
      navigate(`/guest/apply/${jobId}`, { replace: true });
    } else {
      navigate('/careerspage', { replace: true });
    }
  }, [jobId, navigate]);

  return null;
}
