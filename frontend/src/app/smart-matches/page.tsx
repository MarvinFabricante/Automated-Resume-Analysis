'use client';

import { useEffect } from 'react';
import { useNavigate } from '@/utils/navigation';
import { isTokenExpired } from '../../utils/token';

export default function PublicSmartMatchesRedirect() {
  const navigate = useNavigate();
  useEffect(() => {
    const token = typeof localStorage !== 'undefined' ? localStorage.getItem('token') : null;
    const role = typeof localStorage !== 'undefined' ? (localStorage.getItem('role') || '').toUpperCase() : '';
    const target = '/candidate/apply?stage=recommendations';
    if (token && !isTokenExpired(token) && role === 'CANDIDATE') {
      navigate(target, { replace: true });
    } else {
      navigate(`/login?redirect=${encodeURIComponent(target)}`, { replace: true });
    }
  }, [navigate]);
  return null;
}
