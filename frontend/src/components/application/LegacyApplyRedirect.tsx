'use client';

import React, { useEffect } from 'react';
import { useParams, useNavigate } from '@/utils/navigation';
import { Loader2 } from 'lucide-react';

interface LegacyApplyRedirectProps {
  mode: 'specific' | 'general';
}

const LegacyApplyRedirect: React.FC<LegacyApplyRedirectProps> = ({ mode }) => {
  const { jobId } = useParams<{ jobId?: string }>();
  const navigate = useNavigate();

  useEffect(() => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    const role = (typeof window !== 'undefined' ? localStorage.getItem('role') : '')?.toUpperCase();

    const target =
      mode === 'specific' && jobId && jobId !== 'smart'
        ? `/candidate/apply/${encodeURIComponent(jobId)}`
        : '/candidate/general-apply';

    if (!token || role !== 'CANDIDATE') {
      navigate(`/login?redirect=${encodeURIComponent(target)}`, { replace: true });
      return;
    }

    navigate(target, { replace: true });
  }, [mode, jobId, navigate]);

  return (
    <div className="min-h-[50vh] flex flex-col items-center justify-center gap-3 text-slate-600 p-8">
      <Loader2 className="w-7 h-7 animate-spin text-[#D60041]" />
      <p className="text-sm font-medium">Redirecting to application flow...</p>
    </div>
  );
};

export default LegacyApplyRedirect;
