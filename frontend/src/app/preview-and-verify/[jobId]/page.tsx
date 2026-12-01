'use client';

import { useEffect } from 'react';
import { useNavigate, useParams } from '@/utils/navigation';

export default function LegacyPreviewVerifyRedirect() {
  const navigate = useNavigate();
  const { jobId } = useParams<{ jobId?: string }>();

  useEffect(() => {
    const targetPath = jobId ? `/candidate/apply/${jobId}` : '/careerspage';
    const token = typeof localStorage !== 'undefined' ? localStorage.getItem('token') : null;
    const role = typeof localStorage !== 'undefined' ? localStorage.getItem('role') : null;
    if (token && (role || '').toUpperCase() === 'CANDIDATE') {
      navigate(targetPath, { replace: true });
    } else if (jobId) {
      navigate(`/login?redirect=${encodeURIComponent(targetPath)}`, { replace: true });
    } else {
      navigate('/careerspage', { replace: true });
    }
  }, [jobId, navigate]);

  return null;
}
