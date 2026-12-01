'use client';

import { useEffect } from 'react';
import { useNavigate } from '@/utils/navigation';
import { isTokenExpired } from '../../utils/token';

export default function PublicSmartUploadRedirect() {
  const navigate = useNavigate();
  useEffect(() => {
    const token = typeof localStorage !== 'undefined' ? localStorage.getItem('token') : null;
    const role = typeof localStorage !== 'undefined' ? (localStorage.getItem('role') || '').toUpperCase() : '';
    if (token && !isTokenExpired(token) && role === 'CANDIDATE') {
      navigate('/candidate/apply', { replace: true });
    } else {
      navigate(`/login?redirect=${encodeURIComponent('/candidate/apply')}`, { replace: true });
    }
  }, [navigate]);
  return null;
}
