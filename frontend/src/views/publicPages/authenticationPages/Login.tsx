import React, { useState, useEffect } from 'react';
import authService from '../../../services/authService';
import AccountRecoveryDialog, { isDeactivatedAccount } from '../../../components/auth/AccountRecoveryDialog';
import AuthLoadingScreen, { AuthLoadingStage } from '../../../components/auth/AuthLoadingScreen';
import { API_BASE_URL } from '../../../services/api';
import { useDispatch } from 'react-redux';
import { setCredentials, logout as logoutAction } from '../../../redux/slices/authSlice';
import { Helmet } from 'react-helmet-async';
import {
  Eye,
  EyeOff,
  Loader2,
  CheckCircle2,
  XCircle,
  ArrowLeft,
  Sparkles
} from 'lucide-react';
import logo from '../../../assets/logo.png';
import { Role } from '../../../types';
import { isTokenExpired, clearAllAuthSessions, clearLocalAuthStorageOnly, decodeToken, broadcastAuthLogin } from '../../../utils/token';
import { apiSlice } from '../../../redux/api/apiSlice';
import HelpTooltip from '../../../components/common/HelpTooltip';

interface DetectedRoleInfo {
  role: string;
  roleName: string;
  exists: boolean;
  isAuthorizedStaff: boolean;
}

interface ModalState {
  isOpen: boolean;
  type: 'success' | 'error';
  title: string;
  message: string;
}

const GENERIC_LOGIN_ERROR_MESSAGE = "We couldn't sign you in right now. Please try again in a few minutes.";

const TECHNICAL_ERROR_PATTERN =
  /sql|sqlalchemy|asyncpg|psycopg|postgres|sqlite|undefinedtable|undefinedcolumn|programmingerror|operationalerror|interfaceerror|integrityerror|relation\s+"|column\s+"|does\s+not\s+exist|syntax\s+error|traceback|exception|select\s+.*\s+from|insert\s+into|update\s+.*\s+set|delete\s+from|connection\s+refused|econnrefused|etimedout|socket|network\s+error|internal\s+server\s+error|bad\s+gateway|service\s+unavailable|invalid_grant|code\s+verifier|oauthlib|http\s*5\d\d|database\s+error/i;

const sanitizeLoginErrorMessage = (rawMessage: string, status?: number, hasResponse = true): string => {
  const trimmed = (rawMessage || '').trim();
  const looksTechnical =
    !hasResponse ||
    (typeof status === 'number' && status >= 500) ||
    TECHNICAL_ERROR_PATTERN.test(trimmed);

  if (looksTechnical) {
    return GENERIC_LOGIN_ERROR_MESSAGE;
  }
  if (trimmed) {
    return trimmed;
  }
  return status === 401 ? 'Invalid email or password' : GENERIC_LOGIN_ERROR_MESSAGE;
};

const getSafeCandidateRedirect = (raw?: string | null): string => {
  const val = (raw || '').trim();
  return val.startsWith('/candidate/') && !val.startsWith('//') ? val : '';
};

const Login: React.FC = () => {
  const [email, setEmail] = useState<string>(() => {
    const token = localStorage.getItem('token');
    return token && !isTokenExpired(token) ? (localStorage.getItem('saved_email') || '') : '';
  });
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [authTransition, setAuthTransition] = useState<{
    stage: AuthLoadingStage;
    role?: string | null;
    userName?: string | null;
    userEmail?: string | null;
  } | null>(null);
  const [detectedRoleInfo, setDetectedRoleInfo] = useState<DetectedRoleInfo | null>(null);
  const [isDetectingRole, setIsDetectingRole] = useState(false);
  const [existingSession, setExistingSession] = useState<{
    fullname: string;
    role: string;
    token: string;
  } | null>(null);
  const dispatch = useDispatch();

  const [modalState, setModalState] = useState<ModalState>({
    isOpen: false,
    type: 'success',
    title: '',
    message: ''
  });
  const [unregisteredGoogleModal, setUnregisteredGoogleModal] = useState<{
    isOpen: boolean;
    email: string;
  }>({ isOpen: false, email: '' });
  const [pendingRedirect, setPendingRedirect] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    const fromUrl = getSafeCandidateRedirect(new URLSearchParams(window.location.search).get('redirect'));
    const fromStorage = getSafeCandidateRedirect(sessionStorage.getItem('post_auth_redirect'));
    return fromUrl || fromStorage;
  });
  const [verifiedUserRole, setVerifiedUserRole] = useState<string>('');

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const redirectFromUrl = getSafeCandidateRedirect(params.get('redirect'));
    if (redirectFromUrl) {
      sessionStorage.setItem('post_auth_redirect', redirectFromUrl);
      setPendingRedirect(redirectFromUrl);
    }

    const codeParam = params.get('code');
    const errorParam = params.get('error');
    const nextUrl = redirectFromUrl
      ? `${window.location.pathname}?redirect=${encodeURIComponent(redirectFromUrl)}`
      : window.location.pathname;

    if (codeParam === 'ACCOUNT_DEACTIVATED' || isDeactivatedAccount(errorParam)) {
      setRecoveryOpen(true);
      window.history.replaceState({}, document.title, nextUrl);
      return;
    }
    if (codeParam === 'GOOGLE_ACCOUNT_NOT_REGISTERED') {
      const unregisteredEmail = (params.get('email') || '').trim();
      const normUnreg = unregisteredEmail.toLowerCase();
      // If localStorage still holds a stale token for this deleted/unregistered account, wipe it immediately
      const storedToken = localStorage.getItem('token');
      const storedEmail = (localStorage.getItem('saved_email') || decodeToken(storedToken)?.sub || '').trim().toLowerCase();
      if (storedToken && (isTokenExpired(storedToken) || (normUnreg && storedEmail === normUnreg))) {
        clearLocalAuthStorageOnly();
        dispatch(logoutAction());
        dispatch(apiSlice.util.resetApiState());
        setExistingSession(null);
      }
      setUnregisteredGoogleModal({
        isOpen: true,
        email: unregisteredEmail,
      });
      window.history.replaceState({}, document.title, nextUrl);
      return;
    }
    if (errorParam) {
      let decodedError = errorParam;
      try {
        decodedError = decodeURIComponent(errorParam);
      } catch {
        decodedError = errorParam;
      }
      setModalState({
        isOpen: true,
        type: 'error',
        title: 'Authentication Error',
        message: sanitizeLoginErrorMessage(decodedError)
      });
      window.history.replaceState({}, document.title, nextUrl);
    }
  }, []);

  useEffect(() => {
    // Check if redirected due to session switched on another window
    if (typeof window !== 'undefined' && window.location.search.includes('session_switched=1')) {
      setModalState({
        isOpen: true,
        type: 'error',
        title: 'Session Disconnected',
        message: 'You have been automatically logged out because another account signed in on another window.'
      });
      try {
        window.history.replaceState({}, '', window.location.pathname);
      } catch (e) {
        // ignore
      }
      return;
    }

    // Check if redirected due to 1-hour session expiration
    if (typeof window !== 'undefined' && window.location.search.includes('session_expired=1')) {
      clearAllAuthSessions();
      setModalState({
        isOpen: true,
        type: 'error',
        title: 'Session Expired',
        message: 'Your 1-hour session has expired. You have been automatically logged out for security. Please sign in again.'
      });
      try {
        window.history.replaceState({}, '', window.location.pathname);
      } catch (e) {
        // ignore
      }
      return;
    }

    const syncExistingSession = () => {
      const token = localStorage.getItem('token');
      const role = localStorage.getItem('role');
      const fullname = localStorage.getItem('fullname') || '';

      if (token && isTokenExpired(token)) {
        clearAllAuthSessions();
        setExistingSession(null);
        return;
      }

      if (token && role) {
        setExistingSession({
          token,
          role,
          fullname,
        });
      } else {
        setExistingSession(null);
      }
    };

    syncExistingSession();
    window.addEventListener('storage', syncExistingSession);
    return () => window.removeEventListener('storage', syncExistingSession);
  }, []);

  // Intelligent Role Auto-Detection from typed email
  useEffect(() => {
    const cleanEmail = email.trim();
    if (!cleanEmail || !cleanEmail.includes('@') || cleanEmail.length < 5) {
      setDetectedRoleInfo(null);
      setIsDetectingRole(false);
      return;
    }

    setIsDetectingRole(true);
    const timer = setTimeout(async () => {
      try {
        const response = await authService.checkRole(cleanEmail);
        const data = response.data;
        if (data && data.role) {
          const roleKey = data.role.toLowerCase();
          setDetectedRoleInfo({
            role: roleKey,
            roleName: data.role,
            exists: data.exists,
            isAuthorizedStaff: data.is_authorized_staff
          });
        }
      } catch (err) {
        // Silently keep default
      } finally {
        setIsDetectingRole(false);
      }
    }, 400);

    return () => clearTimeout(timer);
  }, [email]);

  const handleGoogleLogin = () => {
    const existingToken = localStorage.getItem('token');
    if (existingToken && isTokenExpired(existingToken)) {
      clearAllAuthSessions();
    } else if (!existingToken) {
      localStorage.removeItem('saved_email');
    }

    // Universal Google login (requests Calendar scopes immediately if HR role was detected)
    const clientOrigin = typeof window !== 'undefined' ? window.location.origin : '';
    const roleParam = detectedRoleInfo?.role === 'hr' ? '&role=hr' : '';
    const hintParam = email.trim() && email.includes('@') ? `&login_hint=${encodeURIComponent(email.trim())}` : '';
    const effectiveRedirect =
      pendingRedirect ||
      getSafeCandidateRedirect(new URLSearchParams(window.location.search).get('redirect')) ||
      getSafeCandidateRedirect(sessionStorage.getItem('post_auth_redirect'));
    const returnToParam =
      effectiveRedirect && detectedRoleInfo?.role !== 'hr'
        ? `&return_to=${encodeURIComponent(effectiveRedirect)}`
        : '';
    setAuthTransition({
      stage: 'google_redirect',
      role: detectedRoleInfo?.roleName || null,
      userEmail: email.trim() || null,
    });
    window.location.href = `${API_BASE_URL}/auth/google/login?origin=${encodeURIComponent(clientOrigin)}${roleParam}${hintParam}${returnToParam}`;
  };

  const handleEmailChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setEmail(e.target.value);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const existingToken = localStorage.getItem('token');
    if (existingToken && isTokenExpired(existingToken)) {
      clearAllAuthSessions();
    }

    setLoading(true);

    const normalizedEmail = email.trim().toLowerCase();
    setAuthTransition({
      stage: 'authenticating',
      role: detectedRoleInfo?.roleName || null,
      userEmail: normalizedEmail,
    });
    let navigatingAway = false;

    try {
      const response = await authService.login(normalizedEmail, password);

      const {
        access_token,
        role: verifiedRole,
        fullname,
        user_id,
        profile_image_url,
        has_guest_session,
      } = response.data;

      // Invalidate old query cache so new user gets fresh state
      dispatch(apiSlice.util.resetApiState());

      // Update Redux state
      dispatch(setCredentials({
        user: normalizedEmail,
        role: verifiedRole as Role,
        userId: user_id,
        profileImageUrl: profile_image_url
      }));

      // Store in localStorage
      localStorage.setItem('token', access_token);
      localStorage.setItem('role', verifiedRole);
      localStorage.setItem('fullname', fullname || '');
      localStorage.setItem('user_id', String(user_id));
      localStorage.setItem('saved_email', normalizedEmail);
      if (profile_image_url) {
        localStorage.setItem('profile_image_url', profile_image_url);
      } else {
        localStorage.removeItem('profile_image_url');
      }

      // Broadcast login to all other open windows/tabs so they automatically logout
      broadcastAuthLogin(user_id, normalizedEmail, verifiedRole);

      setVerifiedUserRole(verifiedRole);

      navigatingAway = true;
      setAuthTransition({
        stage: 'opening_portal',
        role: verifiedRole,
        userName: fullname || null,
        userEmail: normalizedEmail,
      });
      handleRedirect(verifiedRole, Boolean(has_guest_session));

    } catch (err: any) {
      setAuthTransition(null);
      const status = err?.response?.status;
      const detail = err?.response?.data?.detail;
      if (isDeactivatedAccount(detail)) { setRecoveryOpen(true); return; }
      const rawMessage =
        typeof detail === 'string'
          ? detail
          : typeof detail?.message === 'string'
            ? detail.message
            : '';

      const message = sanitizeLoginErrorMessage(rawMessage, status, Boolean(err?.response));

      setModalState({
        isOpen: true,
        type: 'error',
        title: 'Login Failed',
        message,
      });
    } finally {
      if (!navigatingAway) {
        setLoading(false);
      }
    }
  };

  const handleRedirect = (roleToUse?: string, hasGuestSession = false) => {
    const targetRole = roleToUse || verifiedUserRole || localStorage.getItem('role') || '';
    const norm = targetRole.toUpperCase();
    if (norm === 'ADMIN') {
      sessionStorage.removeItem('post_auth_redirect');
      window.location.href = '/admin/dashboard';
    } else if (norm === 'HR') {
      sessionStorage.removeItem('post_auth_redirect');
      window.location.href = '/hr/dashboard';
    } else {
      // Only same-origin candidate paths are honored (prevents open redirects)
      const redirectParam =
        typeof window !== 'undefined'
          ? new URLSearchParams(window.location.search).get('redirect') || ''
          : '';
      const safeRedirect =
        getSafeCandidateRedirect(redirectParam) ||
        pendingRedirect ||
        getSafeCandidateRedirect(typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('post_auth_redirect') : '') ||
        (hasGuestSession ? '/candidate/guest-attach' : '/candidate/dashboard');
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.removeItem('post_auth_redirect');
      }
      window.location.href = safeRedirect;
    }
  };

  if (authTransition) {
    return (
      <>
        <Helmet>
          <title>Signing in - Mariwasa Recruitment</title>
        </Helmet>
        <AuthLoadingScreen
          stage={authTransition.stage}
          role={authTransition.role}
          userName={authTransition.userName}
          userEmail={authTransition.userEmail}
        />
      </>
    );
  }

  return (
    <div className="relative min-h-screen supports-[min-height:100dvh]:min-h-[100dvh] flex flex-col items-center justify-center px-3.5 sm:px-6 py-5 sm:py-8 md:pt-24 bg-[#F0F4F9] font-sans antialiased text-gray-800 overflow-x-clip">
      <Helmet>
        <title>Sign in - Mariwasa Recruitment</title>
      </Helmet>

      <div className="w-full max-w-[1060px] mb-3.5 md:mb-0 md:w-auto md:absolute md:top-6 md:left-6 z-20 flex justify-start">
        <a
          href="/"
          className="min-h-[42px] inline-flex items-center gap-2 text-slate-700 hover:text-[#D60041] transition-all group font-semibold text-xs uppercase tracking-wider bg-white/90 backdrop-blur-sm py-2 px-3.5 sm:py-2.5 sm:px-5 rounded-xl sm:rounded-2xl border border-slate-200 hover:border-rose-200 hover:shadow-md active:scale-95 shadow-2xs cursor-pointer touch-manipulation"
        >
          <ArrowLeft size={15} className="group-hover:-translate-x-0.5 transition-transform shrink-0" />
          <span>Back to Home</span>
        </a>
      </div>

      {recoveryOpen && <AccountRecoveryDialog email={email} onClose={() => setRecoveryOpen(false)} />}

      {unregisteredGoogleModal.isOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="unregistered-google-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-gray-900/40 backdrop-blur-sm animate-in fade-in duration-200"
        >
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-sm p-6 sm:p-8 transform transition-all animate-in zoom-in-95 duration-200">
            <div className="flex flex-col items-center text-center">
              <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-amber-50 flex items-center justify-center mb-4 sm:mb-5">
                <XCircle className="w-7 h-7 sm:w-8 sm:h-8 text-amber-500" />
              </div>
              <h3 id="unregistered-google-title" className="text-lg sm:text-xl font-medium text-gray-900 mb-2 tracking-tight">
                Create a Candidate Account First
              </h3>
              <p className="text-xs sm:text-sm text-gray-600 mb-6 px-2 leading-relaxed">
                No candidate account was found for{' '}
                <span className="font-semibold text-gray-900">
                  {unregisteredGoogleModal.email || 'this Google account'}
                </span>
                . You need to create a candidate account first before signing in with Google.
              </p>
              <div className="w-full space-y-2.5">
                <button
                  type="button"
                  onClick={() => {
                    // Always clear any stale/deleted local session before moving to account creation
                    clearLocalAuthStorageOnly();
                    dispatch(logoutAction());
                    dispatch(apiSlice.util.resetApiState());
                    const regParams = new URLSearchParams();
                    regParams.set('create', '1');
                    if (unregisteredGoogleModal.email) {
                      regParams.set('email', unregisteredGoogleModal.email);
                    }
                    const effectiveRedirect =
                      pendingRedirect ||
                      getSafeCandidateRedirect(typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('post_auth_redirect') : '');
                    if (effectiveRedirect) {
                      regParams.set('redirect', effectiveRedirect);
                    }
                    const qs = regParams.toString();
                    window.location.href = qs ? `/register?${qs}` : '/register';
                  }}
                  className="w-full min-h-[44px] font-medium py-2.5 px-4 rounded-full transition-all duration-200 text-xs sm:text-sm cursor-pointer touch-manipulation bg-[#D60041] hover:bg-[#b50037] text-white"
                >
                  Create Candidate Account
                </button>
                <button
                  type="button"
                  onClick={() => setUnregisteredGoogleModal({ isOpen: false, email: '' })}
                  className="w-full min-h-[44px] font-medium py-2.5 px-4 rounded-full transition-all duration-200 text-xs sm:text-sm cursor-pointer touch-manipulation bg-gray-100 hover:bg-gray-200 text-gray-800"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {modalState.isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-gray-900/40 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-sm p-6 sm:p-8 transform transition-all animate-in zoom-in-95 duration-200">
            <div className="flex flex-col items-center text-center">
              <div className={`w-14 h-14 sm:w-16 sm:h-16 rounded-full flex items-center justify-center mb-4 sm:mb-5 ${modalState.type === 'success' ? 'bg-green-50' : 'bg-red-50'}`}>
                {modalState.type === 'success' ? (
                  <CheckCircle2 className="w-7 h-7 sm:w-8 sm:h-8 text-green-500" />
                ) : (
                  <XCircle className="w-7 h-7 sm:w-8 sm:h-8 text-red-500" />
                )}
              </div>
              <h3 className="text-lg sm:text-xl font-normal text-gray-900 mb-2 tracking-tight">
                {modalState.title}
              </h3>
              <p className="text-xs sm:text-sm text-gray-600 mb-6 sm:mb-8 px-2 leading-relaxed">
                {modalState.message}
              </p>
              <button
                type="button"
                onClick={() => {
                  if (modalState.type === 'success') {
                    handleRedirect();
                  } else {
                    setModalState({ ...modalState, isOpen: false });
                  }
                }}
                className={`w-full min-h-[44px] font-medium py-2.5 px-4 rounded-full transition-all duration-200 text-xs sm:text-sm cursor-pointer touch-manipulation ${modalState.type === 'success'
                  ? 'bg-[#D60041] hover:bg-[#b50037] text-white'
                  : 'bg-gray-100 hover:bg-gray-200 text-gray-800'
                  }`}
              >
                {modalState.type === 'success' ? 'Continue' : 'Try Again'}
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="bg-white rounded-2xl sm:rounded-[28px] shadow-sm border border-slate-200/70 w-full max-w-[1060px] flex flex-col md:flex-row overflow-hidden md:min-h-[460px]">

        {/* Left Portal Info Banner */}
        <div className="w-full md:w-[42%] p-5 sm:p-10 md:p-12 flex flex-col justify-between border-b md:border-b-0 md:border-r border-slate-100 bg-gradient-to-b from-white to-slate-50/60">
          <div>
            <div className="mb-4 sm:mb-6 flex items-center gap-3">
              <img src={(logo as any)?.src || logo} alt="Mariwasa Logo" className="h-9 w-9 sm:h-10 sm:w-10 object-contain shrink-0" />
              <span className="text-xs font-bold tracking-wider uppercase text-slate-500">Mariwasa Recruitment Portal</span>
            </div>

            <h1 className="text-2xl sm:text-[34px] sm:leading-[42px] font-semibold sm:font-normal tracking-tight text-slate-900 mb-2.5 sm:mb-4">
              Sign in to your account
            </h1>

            <p className="text-xs sm:text-base font-normal text-slate-600 leading-relaxed mb-2 md:mb-6">
              Access your Mariwasa account to browse open positions, track your applications, or manage hiring and recruitment workflows.
            </p>
          </div>
        </div>

        {/* Right Form Container */}
        <div className="w-full md:w-[58%] p-5 sm:p-10 md:p-12 flex flex-col justify-center">
          <div className="w-full max-w-[420px] mx-auto md:mx-0 md:ml-auto">

            {/* Active Session Indicator & Quick Switch */}
            {existingSession && (
              <div className="mb-5 p-3.5 bg-amber-50/90 border border-amber-200/90 rounded-2xl flex flex-col min-[420px]:flex-row min-[420px]:items-center justify-between gap-2.5 text-xs text-amber-900 shadow-2xs animate-in fade-in duration-200">
                <div className="flex items-start min-[420px]:items-center gap-2 min-w-0">
                  <div className="w-2.5 h-2.5 rounded-full bg-amber-500 animate-pulse shrink-0 mt-1 min-[420px]:mt-0" />
                  <span className="leading-snug break-words">
                    Active session: <strong className="font-semibold">{existingSession.fullname || existingSession.role}</strong> ({existingSession.role})
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setAuthTransition({
                      stage: 'opening_portal',
                      role: existingSession.role,
                      userName: existingSession.fullname || null,
                    });
                    handleRedirect(existingSession.role);
                  }}
                  className="w-full min-[420px]:w-auto px-3.5 py-2 min-h-[38px] inline-flex items-center justify-center text-xs font-semibold text-amber-950 bg-amber-200/80 hover:bg-amber-200 rounded-xl transition-colors whitespace-nowrap cursor-pointer touch-manipulation shrink-0"
                >
                  Open Dashboard →
                </button>
              </div>
            )}

            {/* Google OAuth Login Button */}
            <div className="mb-5">
              <button
                type="button"
                onClick={handleGoogleLogin}
                className="w-full min-h-[44px] flex items-center justify-center gap-3 bg-white border border-slate-300 hover:bg-slate-50 hover:border-slate-400 text-slate-800 text-sm font-semibold px-4 sm:px-5 py-3 rounded-full transition-all shadow-2xs hover:shadow active:scale-[0.99] group cursor-pointer touch-manipulation"
              >
                <img src="https://www.gstatic.com/firebasejs/ui/2.0.0/images/auth/google.svg" alt="Google Logo" className="w-5 h-5 group-hover:scale-105 transition-transform shrink-0" />
                <span>Sign in with Google</span>
              </button>
            </div>

            {/* Clean Flex Divider (Zero horizontal clipping on narrow screens) */}
            <div className="flex items-center gap-3 my-5">
              <div className="h-px flex-1 bg-slate-200" />
              <span className="text-[11px] sm:text-xs text-slate-500 uppercase tracking-wider font-medium text-center leading-snug">
                or sign in with email &amp; password
              </span>
              <div className="h-px flex-1 bg-slate-200" />
            </div>

            <form onSubmit={handleSubmit} className="w-full">
              <div className="space-y-4 mb-2">
                <div className="relative">
                  <input
                    type="email"
                    id="email"
                    required
                    value={email}
                    onChange={handleEmailChange}
                    className="peer w-full px-3.5 sm:px-4 py-3.5 border border-slate-400 rounded-lg text-sm sm:text-base text-slate-900 focus:outline-none focus:border-[#D60041] focus:border-2 focus:py-[13px] focus:px-[13px] sm:focus:px-[15px] transition-all placeholder-transparent bg-transparent"
                    placeholder="Email address"
                  />
                  <label
                    htmlFor="email"
                    className="absolute left-3 -top-2.5 bg-white px-1 text-xs font-medium text-slate-600 peer-placeholder-shown:text-sm sm:peer-placeholder-shown:text-base peer-placeholder-shown:text-slate-500 peer-placeholder-shown:top-3.5 peer-focus:-top-2.5 peer-focus:text-xs peer-focus:text-[#D60041] transition-all cursor-text pointer-events-none flex items-center gap-1 max-w-[calc(100%-24px)]"
                  >
                    <span>Email Address</span>
                    {isDetectingRole && <Loader2 size={10} className="animate-spin text-[#D60041] shrink-0" />}
                  </label>
                </div>

                <div className="relative">
                  <input
                    type={showPassword ? "text" : "password"}
                    id="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="peer w-full pl-3.5 sm:pl-4 pr-12 py-3.5 border border-slate-400 rounded-lg text-sm sm:text-base text-slate-900 focus:outline-none focus:border-[#D60041] focus:border-2 focus:py-[13px] focus:pl-[13px] sm:focus:pl-[15px] transition-all placeholder-transparent bg-transparent"
                    placeholder="Enter your password"
                  />
                  <label
                    htmlFor="password"
                    className="absolute left-3 -top-2.5 bg-white px-1 text-xs font-medium text-slate-600 peer-placeholder-shown:text-sm sm:peer-placeholder-shown:text-base peer-placeholder-shown:text-slate-500 peer-placeholder-shown:top-3.5 peer-focus:-top-2.5 peer-focus:text-xs peer-focus:text-[#D60041] transition-all cursor-text pointer-events-none"
                  >
                    Password
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[42px] min-h-[42px] flex items-center justify-center text-slate-500 hover:text-slate-900 rounded-full hover:bg-slate-100 transition-colors cursor-pointer touch-manipulation"
                  >
                    {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </div>

              <div className="mb-4 mt-1.5 flex items-center justify-between">
                <a href="/forgot-password" className="text-xs font-semibold text-[#D60041] hover:underline transition-colors inline-flex items-center min-h-[40px] cursor-pointer touch-manipulation">
                  Forgot password?
                </a>
              </div>

              <div className="flex flex-col-reverse sm:flex-row justify-between items-center gap-3 sm:gap-4 mt-4 sm:mt-6">
                <a
                  href={pendingRedirect ? `/register?create=1&redirect=${encodeURIComponent(pendingRedirect)}` : '/register?create=1'}
                  onClick={() => {
                    clearLocalAuthStorageOnly();
                    dispatch(logoutAction());
                    dispatch(apiSlice.util.resetApiState());
                  }}
                  className="inline-flex items-center justify-center min-h-[44px] text-sm font-semibold text-[#D60041] hover:bg-rose-50 px-4 py-2 rounded-full transition-colors w-full sm:w-auto text-center cursor-pointer touch-manipulation"
                >
                  Create Candidate Account
                </a>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full sm:w-auto min-h-[44px] bg-[#D60041] hover:bg-[#b50037] text-white text-sm font-semibold px-7 py-2.5 rounded-full transition-colors disabled:opacity-70 disabled:cursor-not-allowed flex items-center justify-center min-w-[116px] shadow-sm cursor-pointer touch-manipulation"
                >
                  {loading ? <Loader2 className="animate-spin h-5 w-5" /> : "Sign In"}
                </button>
              </div>

              {/* Subtle Account Routing Note */}
              <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-center gap-1.5 text-xs text-slate-500 text-center leading-relaxed">
                <span>You&apos;ll be directed to your assigned portal automatically after sign in.</span>
                <HelpTooltip text="You'll be taken to the right page based on your account (Candidate Portal, HR Workspace, or Admin Portal)." />
              </div>
            </form>
          </div>
        </div>
      </div>

      <div className="w-full max-w-[1060px] mt-4 flex flex-col sm:flex-row justify-between items-center gap-2 text-xs text-slate-600 px-1 sm:px-2">
        <div>
          <select aria-label="Language" className="min-h-[40px] bg-transparent border-none focus:ring-0 cursor-pointer touch-manipulation outline-none hover:bg-slate-200/70 py-1.5 px-3 rounded-lg transition-colors">
            <option>English (United States)</option>
            <option>Filipino</option>
          </select>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-1 sm:gap-2">
          <a href="#" className="inline-flex items-center justify-center min-w-[44px] min-h-[40px] hover:bg-slate-200/70 px-3 py-1.5 rounded-lg transition-colors cursor-pointer touch-manipulation">Help</a>
          <a href="#" className="inline-flex items-center justify-center min-w-[44px] min-h-[40px] hover:bg-slate-200/70 px-3 py-1.5 rounded-lg transition-colors cursor-pointer touch-manipulation">Privacy</a>
          <a href="#" className="inline-flex items-center justify-center min-w-[44px] min-h-[40px] hover:bg-slate-200/70 px-3 py-1.5 rounded-lg transition-colors cursor-pointer touch-manipulation">Terms</a>
        </div>
      </div>
    </div>
  );
};

export default Login;
