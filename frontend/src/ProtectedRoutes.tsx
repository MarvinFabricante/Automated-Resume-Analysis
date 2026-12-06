'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, Outlet } from './utils/navigation';
import {
  isTokenExpired,
  handleSessionExpired,
  hasLoggedOutSessionMarker,
} from './utils/token';
import AuthLoadingScreen from './components/auth/AuthLoadingScreen';

interface ProtectedRouteProps {
  allowedRole?: string;
  children?: React.ReactNode;
}

const ProtectedRoute: React.FC<ProtectedRouteProps> = ({ allowedRole, children }) => {
  const navigate = useNavigate();
  const [isAuthorized, setIsAuthorized] = useState<boolean | null>(null);

  const verifySession = useCallback(
    (opts?: { redirectIfMissing?: boolean }) => {
      const redirectIfMissing = opts?.redirectIfMissing !== false;
      const token = typeof localStorage !== 'undefined' ? localStorage.getItem('token') : null;
      const userRole = typeof localStorage !== 'undefined' ? localStorage.getItem('role') : null;

      // If user signed out in this tab, never allow re-entering a protected route via Back/BFCache;
      // always stay on the default main page ('/').
      if (!token && hasLoggedOutSessionMarker()) {
        setIsAuthorized(false);
        if (redirectIfMissing && typeof window !== 'undefined') {
          window.location.replace('/');
        }
        return false;
      }

      // Genuine session expiration: token exists in storage but is past the 1-hour expiration time
      if (token && isTokenExpired(token)) {
        setIsAuthorized(false);
        handleSessionExpired();
        return false;
      }

      // Unauthenticated direct access (fresh tab without prior logout)
      if (!token) {
        setIsAuthorized(false);
        if (redirectIfMissing) {
          const currentPath = typeof window !== 'undefined' ? window.location.pathname : '';
          navigate(
            currentPath === '/candidate/apply' ||
              currentPath.startsWith('/candidate/apply/') ||
              currentPath.startsWith('/candidate/assessment/')
              ? `/login?redirect=${encodeURIComponent(currentPath)}`
              : '/login',
            { replace: true }
          );
        }
        return false;
      }

      if (allowedRole && (userRole || '').toUpperCase() !== allowedRole.toUpperCase()) {
        setIsAuthorized(false);
        if (redirectIfMissing) {
          navigate('/login?session_switched=1', { replace: true });
        }
        return false;
      }

      setIsAuthorized(true);
      return true;
    },
    [allowedRole, navigate]
  );

  useEffect(() => {
    verifySession();

    if (typeof window === 'undefined') return;

    // Re-validate immediately if restored from browser BFCache (Back/Forward button)
    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted || !localStorage.getItem('token')) {
        verifySession();
      }
    };

    const handlePopState = () => {
      verifySession();
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        verifySession();
      }
    };

    // Hide protected DOM immediately on in-tab logout without interrupting server revocation
    const handleAuthLogout = () => {
      setIsAuthorized(false);
    };

    const handleStorage = (e: StorageEvent) => {
      if (e.key === 'token' || e.key === 'role' || e.key === 'auth_logout_broadcast') {
        verifySession();
      }
    };

    window.addEventListener('pageshow', handlePageShow);
    window.addEventListener('popstate', handlePopState);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('auth:logout', handleAuthLogout);
    window.addEventListener('storage', handleStorage);

    return () => {
      window.removeEventListener('pageshow', handlePageShow);
      window.removeEventListener('popstate', handlePopState);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('auth:logout', handleAuthLogout);
      window.removeEventListener('storage', handleStorage);
    };
  }, [verifySession]);

  if (isAuthorized === null) {
    return <AuthLoadingScreen stage="verifying_session" role={allowedRole} />;
  }

  if (!isAuthorized) {
    return null;
  }

  return children ? <>{children}</> : <Outlet />;
};

export default ProtectedRoute;
