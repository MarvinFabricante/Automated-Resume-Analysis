'use client';

import { useEffect } from 'react';
import { useNavigate } from '@/utils/navigation';

export default function CandidateSmartUploadRedirect() {
  const navigate = useNavigate();
  useEffect(() => {
    navigate('/candidate/apply', { replace: true });
  }, [navigate]);
  return null;
}
