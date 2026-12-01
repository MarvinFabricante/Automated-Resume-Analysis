'use client';

import { useEffect } from 'react';
import { useNavigate } from '@/utils/navigation';

export default function CandidateSmartMatchesRedirect() {
  const navigate = useNavigate();
  useEffect(() => {
    navigate('/candidate/apply?stage=recommendations', { replace: true });
  }, [navigate]);
  return null;
}
