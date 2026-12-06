import axios, { AxiosInstance, InternalAxiosRequestConfig } from 'axios';

const getApiBaseUrl = (): string => {
  // If explicitly provided via build args or env (e.g., '/api')
  if (typeof process !== 'undefined' && process.env && process.env.NEXT_PUBLIC_API_URL) {
    return process.env.NEXT_PUBLIC_API_URL;
  }
  if (typeof process !== 'undefined' && process.env && (process.env as any).VITE_API_URL) {
    return (process.env as any).VITE_API_URL;
  }
  // When running in the browser
  if (typeof window !== 'undefined') {
    // Only local dev servers (port 5173 or 3000) connect directly to localhost:8000
    if (window.location.port === '5173' || window.location.port === '3000') {
      return 'http://localhost:8000';
    }
    // In production, docker container (port 8080/80), Cloudflare tunnel, etc.,
    // always use the reverse proxy path '/api' to avoid CORS and mixed-content issues
    return '/api';
  }
  return '/api';
};

export const API_BASE_URL: string = getApiBaseUrl();

const getWsBaseUrl = (): string => {
  if (typeof process !== 'undefined' && process.env && process.env.NEXT_PUBLIC_WS_URL) {
    return process.env.NEXT_PUBLIC_WS_URL;
  }
  if (typeof process !== 'undefined' && process.env && (process.env as any).VITE_WS_URL) {
    return (process.env as any).VITE_WS_URL;
  }
  if (typeof window !== 'undefined') {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    if (window.location.port === '5173' || window.location.port === '3000') {
      return 'ws://localhost:8000';
    }
    return `${protocol}//${window.location.host}`;
  }
  return 'ws://localhost:8000';
};

export const WS_BASE_URL: string = getWsBaseUrl();

export const getAssetUrl = (path?: string | null): string => {
  if (!path) return '';
  let cleanPath = path.trim();

  // Strip localhost / 127.0.0.1 domain so backend assets route through local reverse-proxy relative URLs
  cleanPath = cleanPath.replace(/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?/i, '');

  if (cleanPath.startsWith('http://') || cleanPath.startsWith('https://') || cleanPath.startsWith('data:')) {
    // If running in browser over HTTPS, automatically upgrade insecure external http:// to https://
    if (typeof window !== 'undefined' && window.location.protocol === 'https:' && cleanPath.startsWith('http://')) {
      return cleanPath.replace(/^http:\/\//i, 'https://');
    }
    return cleanPath;
  }
  const normalizedPath = cleanPath.startsWith('/') ? cleanPath : `/${cleanPath}`;
  return normalizedPath;
};

import { isTokenExpired, clearAllAuthSessions, handleSessionExpired, handleSessionSwitched } from '../utils/token';

const api: AxiosInstance = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true,
});

// Automatically attach Authorization Bearer token for all outgoing axios requests
// and enforce strict 1-hour expiration
api.interceptors.request.use(
  (config: InternalAxiosRequestConfig) => {
    if (typeof localStorage !== 'undefined') {
      const token = localStorage.getItem('token');
      if (token) {
        if (isTokenExpired(token)) {
          handleSessionExpired();
          return Promise.reject(new axios.Cancel('Session expired: 1-hour expiration limit reached.'));
        }
        if (!config.headers.Authorization) {
          config.headers.Authorization = `Bearer ${token}`;
        }
      }
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Response interceptor: handle 401/403 without creating infinite redirect loops for deleted/invalidated accounts
api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response && (error.response.status === 401 || error.response.status === 403)) {
      const url = error.config?.url || '';
      // Don't auto-logout on password change, set-password, login validation, or guest flow routes
      if (
        !url.includes('/auth/login') &&
        !url.includes('/auth/change-password') &&
        !url.includes('/auth/set-password') &&
        !url.includes('/guest/')
      ) {
        if (typeof localStorage !== 'undefined') {
          const currentToken = localStorage.getItem('token');
          const rawAuthHeader =
            (error.config?.headers?.Authorization as string | undefined) ||
            (error.config?.headers?.authorization as string | undefined) ||
            '';
          const sentToken = rawAuthHeader.startsWith('Bearer ')
            ? rawAuthHeader.slice(7).trim()
            : '';
          const status = error.response.status;

          if (currentToken && isTokenExpired(currentToken)) {
            handleSessionExpired();
          } else if (status === 401 && currentToken) {
            if (sentToken && sentToken !== currentToken) {
              // Another window genuinely replaced the stored token mid-request — don't wipe the new session
              handleSessionSwitched();
            } else {
              // The CURRENT stored token itself was rejected with 401 (e.g. account deleted,
              // deactivated, or invalidated). Clear it immediately so it cannot loop!
              clearAllAuthSessions();
              const currentPath = typeof window !== 'undefined' ? window.location.pathname : '';
              if (!currentPath.startsWith('/login') && !currentPath.startsWith('/register')) {
                window.location.href = '/login?session_expired=1';
              }
            }
          } else if (status === 403 && currentToken && sentToken && sentToken !== currentToken) {
            // Only treat 403 as a session switch when another window replaced the stored token
            handleSessionSwitched();
          }
        }
      }
    }
    return Promise.reject(error);
  }
);

export default api;
