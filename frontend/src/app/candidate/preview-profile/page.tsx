'use client';

import { useEffect } from 'react';
import { useNavigate } from '@/utils/navigation';

export default function CandidatePreviewProfilePageRoute() {
  const navigate = useNavigate();
  useEffect(() => {
    navigate('/candidate/apply', { replace: true });
  }, [navigate]);
  return null;
}
