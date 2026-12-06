/**
 * JWT & Session Token Utilities
 * Enforces strict 1-hour session expiration and multi-account logout.
 */

export interface DecodedToken {
  sub?: string;
  role?: string;
  id?: number;
  exp?: number;
  iat?: number;
  [key: string]: any;
}

export const decodeToken = (token?: string | null): DecodedToken | null => {
  if (!token || typeof token !== 'string') return null;
  try {
    const parts = token.split('.');
    if (parts.length < 2) return null;
    const base64Url = parts[1];
    const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
    const jsonPayload = decodeURIComponent(
      atob(base64)
        .split('')
        .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
        .join('')
    );
    return JSON.parse(jsonPayload);
  } catch (e) {
    return null;
  }
};

export const getTokenRemainingTimeMs = (token?: string | null): number => {
  const decoded = decodeToken(token);
  if (!decoded || !decoded.exp) return 0;
  const expMs = decoded.exp * 1000;
  const remaining = expMs - Date.now();
  return remaining > 0 ? remaining : 0;
};

export const isTokenExpired = (token?: string | null): boolean => {
  if (!token) return true;
  const decoded = decodeToken(token);
  if (!decoded || !decoded.exp) return true;
  return Date.now() >= decoded.exp * 1000;
};

export interface AuthBroadcastPayload {
  type: 'LOGIN' | 'LOGOUT';
  userId?: number;
  email?: string;
  role?: string;
  timestamp: number;
}

export const LOGGED_OUT_SESSION_KEY = 'logged_out_session';

const resolveLogoutApiBase = (): string => {
  if (typeof process !== 'undefined' && process.env && process.env.NEXT_PUBLIC_API_URL) {
    return process.env.NEXT_PUBLIC_API_URL;
  }
  if (typeof process !== 'undefined' && process.env && (process.env as any).VITE_API_URL) {
    return (process.env as any).VITE_API_URL;
  }
  if (typeof window !== 'undefined') {
    if (window.location.port === '5173' || window.location.port === '3000') {
      return 'http://localhost:8000';
    }
    return '/api';
  }
  return '/api';
};

export const isProtectedPortalPath = (pathname?: string | null): boolean => {
  const p = (pathname || '').toLowerCase();
  return (
    p === '/candidate' ||
    p.startsWith('/candidate/') ||
    p === '/hr' ||
    p.startsWith('/hr/') ||
    p === '/admin' ||
    p.startsWith('/admin/')
  );
};

export const markLoggedOutSession = (): void => {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.setItem(LOGGED_OUT_SESSION_KEY, '1');
    sessionStorage.removeItem('post_auth_redirect');
    sessionStorage.removeItem('mariwasa_pending_general_extracted');
    sessionStorage.removeItem('voluntary_logout');
  } catch {
    // ignore
  }
};

export const clearLoggedOutSessionMarker = (): void => {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.removeItem(LOGGED_OUT_SESSION_KEY);
    sessionStorage.removeItem('voluntary_logout');
  } catch {
    // ignore
  }
};

export const hasLoggedOutSessionMarker = (): boolean => {
  if (typeof window === 'undefined') return false;
  try {
    return (
      sessionStorage.getItem(LOGGED_OUT_SESSION_KEY) === '1' ||
      sessionStorage.getItem('voluntary_logout') === '1'
    );
  } catch {
    return false;
  }
};

export const broadcastAuthLogin = (
  userId?: number | string | null,
  email?: string | null,
  role?: string | null
): void => {
  if (typeof window === 'undefined') return;
  clearLoggedOutSessionMarker();
  const parsedId = userId ? Number(userId) : undefined;
  const payload: AuthBroadcastPayload = {
    type: 'LOGIN',
    userId: parsedId && !isNaN(parsedId) ? parsedId : undefined,
    email: (email || '').trim().toLowerCase(),
    role: (role || '').toUpperCase(),
    timestamp: Date.now(),
  };
  try {
    if ('BroadcastChannel' in window) {
      const channel = new BroadcastChannel('mariwasa_auth_channel');
      channel.postMessage(payload);
      channel.close();
    }
  } catch (e) {
    // BroadcastChannel unsupported or blocked
  }
  try {
    localStorage.setItem('auth_login_broadcast', JSON.stringify(payload));
  } catch (e) {
    // localStorage quota or private mode
  }
};

export const broadcastAuthLogout = (): void => {
  if (typeof window === 'undefined') return;
  const payload: AuthBroadcastPayload = {
    type: 'LOGOUT',
    timestamp: Date.now(),
  };
  try {
    if ('BroadcastChannel' in window) {
      const channel = new BroadcastChannel('mariwasa_auth_channel');
      channel.postMessage(payload);
      channel.close();
    }
  } catch (e) {
    // ignore
  }
  try {
    localStorage.setItem('auth_logout_broadcast', Date.now().toString());
    window.dispatchEvent(new CustomEvent('auth:logout'));
  } catch (e) {
    // ignore
  }
};

export const clearLocalAuthStorageOnly = (): void => {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem('token');
    localStorage.removeItem('role');
    localStorage.removeItem('user_id');
    localStorage.removeItem('saved_email');
    localStorage.removeItem('fullname');
    localStorage.removeItem('profile_image_url');
    localStorage.removeItem('candidate_bookmarked_jobs');
    window.dispatchEvent(new CustomEvent('auth:logout'));
  } catch (e) {
    console.error('Failed to clear local session storage:', e);
  }
};

export const clearAllAuthSessions = (): void => {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem('token');
    localStorage.removeItem('role');
    localStorage.removeItem('user_id');
    localStorage.removeItem('saved_email');
    localStorage.removeItem('fullname');
    localStorage.removeItem('profile_image_url');
    localStorage.removeItem('candidate_bookmarked_jobs');
    // Notify other windows/tabs to log out immediately
    broadcastAuthLogout();
  } catch (e) {
    console.error('Failed to clear local session storage:', e);
  }
};

/**
 * Handles intentional user logout from any dashboard or portal.
 * Revokes the JWT server-side (bumping token_version), wipes all client session state,
 * marks the tab as signed out so browser Back stays on the default main page ('/'),
 * and replaces the current history entry with '/'.
 */
export const performUserLogout = async (): Promise<void> => {
  if (typeof window === 'undefined') return;
  const activeToken = (() => {
    try {
      return localStorage.getItem('token');
    } catch {
      return null;
    }
  })();

  markLoggedOutSession();

  // Fire server-side session revocation with keepalive BEFORE navigating away
  let revokePromise: Promise<unknown> | null = null;
  try {
    const headers: Record<string, string> = {};
    if (activeToken) {
      headers['Authorization'] = `Bearer ${activeToken}`;
    }
    revokePromise = fetch(`${resolveLogoutApiBase()}/auth/logout`, {
      method: 'POST',
      headers,
      credentials: 'include',
      keepalive: true,
    }).catch(() => {});
  } catch {
    revokePromise = null;
  }

  clearAllAuthSessions();

  if (revokePromise) {
    await Promise.race([
      revokePromise,
      new Promise((resolve) => window.setTimeout(resolve, 400)),
    ]);
  }

  // Replace current history entry so browser Back does not bounce into the signed-out page
  window.location.replace('/');
};

/**
 * Handles genuine session expiration (1-hour limit passed).
 * Clears session and redirects to /login?session_expired=1 to inform the user.
 */
export const handleSessionExpired = (): void => {
  clearAllAuthSessions();
  if (typeof window !== 'undefined') {
    const currentPath = window.location.pathname;
    // Don't create an infinite redirect loop if already on login or public pages
    if (!currentPath.startsWith('/login')) {
      window.location.href = '/login?session_expired=1';
    }
  }
};

export const handleSessionSwitched = (): void => {
  if (typeof window !== 'undefined') {
    const currentPath = window.location.pathname;
    if (!currentPath.startsWith('/login')) {
      window.location.href = '/login?session_switched=1';
    }
  }
};

