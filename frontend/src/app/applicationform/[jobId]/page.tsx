'use client';

import { useEffect } from 'react';
import { useNavigate, useParams } from '@/utils/navigation';

export default function LegacyApplicationFormRedirect() {
  const navigate = useNavigate();
  const { jobId } = useParams<{ jobId?: string }>();

  useEffect(() => {
    if (!jobId || jobId === 'smart') {
      navigate('/candidate/smart-upload', { replace: true });
      return;
    }
    const targetPath = `/candidate/apply/${jobId}`;
    const token = typeof localStorage !== 'undefined' ? localStorage.getItem('token') : null;
    const role = typeof localStorage !== 'undefined' ? localStorage.getItem('role') : null;
    if (token && (role || '').toUpperCase() === 'CANDIDATE') {
      navigate(targetPath, { replace: true });
    } else {
      navigate(`/login?redirect=${encodeURIComponent(targetPath)}`, { replace: true });
    }
  }, [jobId, navigate]);

  return null;
}
