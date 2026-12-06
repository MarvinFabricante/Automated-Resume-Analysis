import React, { useState, useEffect, useRef } from 'react';
import { useDispatch } from 'react-redux';
import authService from '../../../services/authService';
import AccountRecoveryDialog, { isDeactivatedAccount } from '../../../components/auth/AccountRecoveryDialog';
import { API_BASE_URL } from '../../../services/api';
import { Users, Eye, EyeOff, Loader2, CheckCircle2, XCircle, ArrowLeft } from 'lucide-react';
import { Helmet } from 'react-helmet-async';
import logo from '../../../assets/logo.png';
import { Role } from '../../../types';
import { setCredentials, logout as logoutAction } from '../../../redux/slices/authSlice';
import { apiSlice } from '../../../redux/api/apiSlice';
import { isTokenExpired, clearAllAuthSessions, clearLocalAuthStorageOnly, decodeToken, broadcastAuthLogin } from '../../../utils/token';

interface ModalState {
  isOpen: boolean;
  type: 'success' | 'exists' | 'error';
  title: string;
  message: string;
}

const getSafeCandidateRedirect = (raw?: string | null): string => {
  const val = (raw || '').trim();
  return val.startsWith('/candidate/') && !val.startsWith('//') ? val : '';
};

const Register: React.FC = () => {
  const dispatch = useDispatch();
  const justRegisteredRef = useRef(false);
  const [autoLoggedIn, setAutoLoggedIn] = useState(false);
  const [pendingRedirect, setPendingRedirect] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    const fromUrl = getSafeCandidateRedirect(new URLSearchParams(window.location.search).get('redirect'));
    const fromStorage = getSafeCandidateRedirect(sessionStorage.getItem('post_auth_redirect'));
    return fromUrl || fromStorage;
  });
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [formData, setFormData] = useState({
    fullName: '',
    email: '',
    password: '',
    confirmPassword: '',
  });

  const [agreedToTerms, setAgreedToTerms] = useState(false);
  const [showTermsModal, setShowTermsModal] = useState(false);
  const [deactivatedModalOpen, setDeactivatedModalOpen] = useState(false);
  const [modalState, setModalState] = useState<ModalState>({
    isOpen: false,
    type: 'success',
    title: '',
    message: ''
  });

  const explicitCreateIntentRef = useRef<boolean>((() => {
    if (typeof window === 'undefined') return false;
    const p = new URLSearchParams(window.location.search);
    return p.get('create') === '1' || p.get('fresh_start') === '1' || Boolean((p.get('email') || '').trim());
  })());

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const redirectFromUrl = getSafeCandidateRedirect(params.get('redirect'));
    if (redirectFromUrl) {
      sessionStorage.setItem('post_auth_redirect', redirectFromUrl);
      setPendingRedirect(redirectFromUrl);
    }

    const emailFromUrl = (params.get('email') || '').trim();
    if (emailFromUrl) {
      setFormData(previous => ({ ...previous, email: emailFromUrl }));
    }

    if (params.get('create') === '1' || params.get('fresh_start') === '1' || emailFromUrl) {
      explicitCreateIntentRef.current = true;
      // Clear any stale/deleted session so the user can cleanly create a new account without bouncing
      if (localStorage.getItem('token')) {
        clearLocalAuthStorageOnly();
        dispatch(logoutAction());
        dispatch(apiSlice.util.resetApiState());
      }
    }

    if (params.get('fresh_start')) {
      setFormData(previous => ({ ...previous, email: sessionStorage.getItem('recovery_email') || emailFromUrl || '' }));
      sessionStorage.removeItem('recovery_email');
    }
    const nextUrl = redirectFromUrl
      ? `${window.location.pathname}?redirect=${encodeURIComponent(redirectFromUrl)}`
      : window.location.pathname;
    const errorParam = params.get('error');
    if (params.get('code') === 'ACCOUNT_DEACTIVATED' || isDeactivatedAccount(errorParam)) {
      setDeactivatedModalOpen(true);
      window.history.replaceState({}, document.title, nextUrl);
      return;
    }
    if (errorParam) {
      const decoded = errorParam;
      const isExisting = decoded.toLowerCase().includes('already') || decoded.toLowerCase().includes('exists') || decoded.toLowerCase().includes('registered');
      setModalState({
        isOpen: true,
        type: isExisting ? 'exists' : 'error',
        title: isExisting ? 'Account Already Exists' : 'Registration Error',
        message: decoded
      });
      window.history.replaceState({}, document.title, nextUrl);
    }
  }, [dispatch]);

  useEffect(() => {
    const checkExistingSession = () => {
      if (justRegisteredRef.current || explicitCreateIntentRef.current) return;
      const token = localStorage.getItem('token');
      const role = localStorage.getItem('role');

      if (token && isTokenExpired(token)) {
        clearAllAuthSessions();
        return;
      }

      if (token && role) {
        if (role.toUpperCase() === 'ADMIN') {
          window.location.href = '/admin/dashboard';
        } else if (role.toUpperCase() === 'HR') {
          window.location.href = '/hr/dashboard';
        } else {
          const target =
            pendingRedirect ||
            getSafeCandidateRedirect(sessionStorage.getItem('post_auth_redirect')) ||
            '/candidate/dashboard';
          sessionStorage.removeItem('post_auth_redirect');
          window.location.href = target;
        }
      }
    };

    checkExistingSession();
    window.addEventListener('storage', checkExistingSession);
    return () => window.removeEventListener('storage', checkExistingSession);
  }, [pendingRedirect]);

  const handleGoogleRegister = () => {
    const existingToken = localStorage.getItem('token');
    const existingRole = localStorage.getItem('role');
    const storedEmail = (localStorage.getItem('saved_email') || decodeToken(existingToken)?.sub || '').trim().toLowerCase();
    const typedEmail = formData.email.trim().toLowerCase();

    if (
      existingToken &&
      (isTokenExpired(existingToken) ||
        explicitCreateIntentRef.current ||
        (typedEmail && storedEmail === typedEmail))
    ) {
      clearLocalAuthStorageOnly();
      dispatch(logoutAction());
    } else if (existingToken && existingRole) {
      setModalState({
        isOpen: true,
        type: 'error',
        title: 'Already Logged In',
        message: `An account (${existingRole.toLowerCase()}) is already logged in on this browser. Please log out first if you want to switch accounts.`
      });
      return;
    }

    const clientOrigin = typeof window !== 'undefined' ? window.location.origin : '';
    const effectiveRedirect =
      pendingRedirect ||
      getSafeCandidateRedirect(new URLSearchParams(window.location.search).get('redirect')) ||
      getSafeCandidateRedirect(sessionStorage.getItem('post_auth_redirect'));
    const returnToParam = effectiveRedirect
      ? `&return_to=${encodeURIComponent(effectiveRedirect)}`
      : '';
    const hintParam =
      typedEmail && typedEmail.includes('@')
        ? `&login_hint=${encodeURIComponent(typedEmail)}`
        : '';
    window.location.href = `${API_BASE_URL}/auth/google/candidate-register?origin=${encodeURIComponent(clientOrigin)}${returnToParam}${hintParam}`;
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const existingToken = localStorage.getItem('token');
    const existingRole = localStorage.getItem('role');
    const storedEmail = (localStorage.getItem('saved_email') || decodeToken(existingToken)?.sub || '').trim().toLowerCase();
    const typedEmail = formData.email.trim().toLowerCase();

    if (
      existingToken &&
      (isTokenExpired(existingToken) ||
        explicitCreateIntentRef.current ||
        (typedEmail && storedEmail === typedEmail))
    ) {
      clearLocalAuthStorageOnly();
      dispatch(logoutAction());
    } else if (existingToken && existingRole) {
      setModalState({
        isOpen: true,
        type: 'error',
        title: 'Already Logged In',
        message: `An account (${existingRole.toLowerCase()}) is already logged in on this browser. Please log out first if you want to switch accounts.`
      });
      return;
    }

    if (!agreedToTerms) {
      setModalState({
        isOpen: true,
        type: 'error',
        title: 'Registration Error',
        message: 'You must agree to the Terms and Conditions to register.'
      });
      return;
    }

    if (formData.password !== formData.confirmPassword) {
      setModalState({
        isOpen: true,
        type: 'error',
        title: 'Registration Error',
        message: 'Passwords do not match!'
      });
      return;
    }

    setLoading(true);

    const payload = {
      fullname: formData.fullName,
      email: formData.email.trim().toLowerCase(),
      password: formData.password,
      resume_url: null,
      experience_years: 0,
    };

    try {
      const response = await authService.register(payload);

      if (response.status === 200 || response.status === 201) {
        let signedIn = false;
        let detectedGuestSession = false;
        try {
          justRegisteredRef.current = true;
          const loginRes = await authService.login(payload.email, payload.password);
          const {
            access_token,
            role: verifiedRole,
            fullname,
            user_id,
            profile_image_url,
            has_guest_session,
          } = loginRes.data;
          detectedGuestSession = Boolean(has_guest_session);
          dispatch(apiSlice.util.resetApiState());
          dispatch(setCredentials({
            user: payload.email,
            role: verifiedRole as Role,
            userId: user_id,
            profileImageUrl: profile_image_url,
          }));
          localStorage.setItem('token', access_token);
          localStorage.setItem('role', verifiedRole);
          localStorage.setItem('fullname', fullname || payload.fullname || '');
          localStorage.setItem('user_id', String(user_id));
          localStorage.setItem('saved_email', payload.email);
          if (profile_image_url) {
            localStorage.setItem('profile_image_url', profile_image_url);
          } else {
            localStorage.removeItem('profile_image_url');
          }
          broadcastAuthLogin(user_id, payload.email, verifiedRole);
          signedIn = true;
          if (detectedGuestSession && !pendingRedirect) {
            setPendingRedirect('/candidate/guest-attach');
            try {
              sessionStorage.setItem('post_auth_redirect', '/candidate/guest-attach');
            } catch {
              // ignore
            }
          }
        } catch {
          justRegisteredRef.current = false;
        }
        setAutoLoggedIn(signedIn);
        setModalState({
          isOpen: true,
          type: 'success',
          title: 'Account Created!',
          message: signedIn && (pendingRedirect || detectedGuestSession)
            ? 'Your Candidate account has been created! Click continue to review your saved application details.'
            : 'Your Candidate account has been registered successfully.'
        });
      }
    } catch (error: any) {
      const errorData = error.response?.data?.detail;
      if (isDeactivatedAccount(errorData)) {
        setDeactivatedModalOpen(true);
        return;
      }

      let errorMessage = "Registration failed. Please try again.";

      if (typeof errorData === 'string') {
        errorMessage = errorData;
      } else if (Array.isArray(errorData)) {
        errorMessage = errorData[0]?.msg || errorMessage;
      } else if (errorData && typeof errorData === 'object' && errorData.message) {
        errorMessage = errorData.message;
      }

      if (!error.response || error.response.status >= 500 || /sql|traceback|exception|constraint/i.test(errorMessage)) {
        errorMessage = "We couldn't create your account right now. Please try again in a moment.";
      } else if (error.response.status === 429) {
        errorMessage = 'Too many attempts. Please wait a minute and try again.';
      }
      const isExistingAccount = errorMessage.toLowerCase().includes('already') ||
        errorMessage.toLowerCase().includes('exists') ||
        errorMessage.toLowerCase().includes('registered');

      if (isExistingAccount) {
        setModalState({
          isOpen: true,
          type: 'exists',
          title: 'Account Already Exists',
          message: 'It looks like an account with this email is already registered. Please sign in instead.'
        });
      } else {
        setModalState({
          isOpen: true,
          type: 'error',
          title: 'Registration Failed',
          message: errorMessage
        });
      }
      console.error("Registration Error:", error);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen supports-[min-height:100dvh]:min-h-[100dvh] flex flex-col items-center justify-center px-3.5 sm:px-6 py-5 sm:py-8 md:pt-24 bg-[#F0F4F9] font-sans antialiased text-gray-800 relative overflow-x-clip">
      <Helmet>
        <title>Candidate Registration | Mariwasa Recruitment</title>
      </Helmet>

      {deactivatedModalOpen && <AccountRecoveryDialog
        email={formData.email}
        registration={formData.fullName && formData.password && agreedToTerms ? { fullname: formData.fullName, password: formData.password } : undefined}
        onClose={() => setDeactivatedModalOpen(false)}
      />}

      <div className="w-full max-w-[1040px] mb-3.5 md:mb-0 md:w-auto md:absolute md:top-6 md:left-6 z-20 flex justify-start">
        <a
          href="/"
          className="min-h-[42px] inline-flex items-center gap-2 text-slate-700 hover:text-[#D60041] transition-all group font-semibold text-xs uppercase tracking-wider bg-white/90 backdrop-blur-sm py-2 px-3.5 sm:py-2.5 sm:px-5 rounded-xl sm:rounded-2xl border border-slate-200 hover:border-rose-200 hover:shadow-md active:scale-95 shadow-2xs cursor-pointer touch-manipulation"
        >
          <ArrowLeft size={15} className="group-hover:-translate-x-0.5 transition-transform shrink-0" />
          <span>Back to Home</span>
        </a>
      </div>

      {modalState.isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-gray-900/40 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-sm p-6 sm:p-8 transform transition-all animate-in zoom-in-95 duration-200">
            <div className="flex flex-col items-center text-center">
              <div className={`w-14 h-14 sm:w-16 sm:h-16 rounded-full flex items-center justify-center mb-4 sm:mb-5 ${modalState.type === 'success' ? 'bg-green-50' :
                modalState.type === 'exists' ? 'bg-blue-50' : 'bg-red-50'
                }`}>
                {modalState.type === 'success' ? (
                  <CheckCircle2 className="w-7 h-7 sm:w-8 sm:h-8 text-green-500" />
                ) : modalState.type === 'exists' ? (
                  <Users className="w-7 h-7 sm:w-8 sm:h-8 text-blue-500" />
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
                  const effectiveRedirect =
                    pendingRedirect ||
                    getSafeCandidateRedirect(typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('post_auth_redirect') : '');
                  if (modalState.type === 'success' && autoLoggedIn) {
                    if (typeof sessionStorage !== 'undefined') {
                      sessionStorage.removeItem('post_auth_redirect');
                    }
                    window.location.href = effectiveRedirect || '/candidate/dashboard';
                  } else if (modalState.type === 'success' || modalState.type === 'exists') {
                    window.location.href = effectiveRedirect
                      ? `/login?redirect=${encodeURIComponent(effectiveRedirect)}`
                      : '/login';
                  } else {
                    setModalState({ ...modalState, isOpen: false });
                  }
                }}
                className={`w-full min-h-[44px] font-medium py-2.5 px-4 rounded-full transition-all duration-200 text-xs sm:text-sm cursor-pointer touch-manipulation ${modalState.type === 'success' ? 'bg-[#D60041] hover:bg-[#b50037] text-white' :
                  modalState.type === 'exists' ? 'bg-blue-600 hover:bg-blue-700 text-white' :
                    'bg-gray-100 hover:bg-gray-200 text-gray-800'
                  }`}
              >
                {modalState.type === 'success'
                  ? autoLoggedIn
                    ? pendingRedirect
                      ? 'Continue to Job Application'
                      : 'Continue to Dashboard'
                    : 'Continue to Login'
                  : modalState.type === 'exists'
                    ? 'Go to Login'
                    : 'Try Again'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showTermsModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-gray-900/40 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white rounded-2xl sm:rounded-[28px] shadow-2xl w-full max-w-lg p-5 sm:p-8 transform transition-all animate-in zoom-in-95 duration-200 relative overflow-hidden flex flex-col max-h-[85vh] supports-[max-height:85dvh]:max-h-[85dvh]">
            <div className="flex justify-between items-center gap-3 mb-4 sm:mb-6 shrink-0">
              <h3 className="text-lg sm:text-2xl font-semibold tracking-tight text-slate-900">Terms and Conditions</h3>
              <button
                type="button"
                aria-label="Close terms"
                onClick={() => setShowTermsModal(false)}
                className="min-w-[40px] min-h-[40px] flex items-center justify-center text-slate-400 hover:bg-slate-100 p-1.5 rounded-full transition cursor-pointer touch-manipulation shrink-0"
              >
                <XCircle className="w-5 h-5 sm:w-6 sm:h-6" />
              </button>
            </div>
            <div className="overflow-y-auto overscroll-contain pr-2 text-xs sm:text-sm text-slate-700 space-y-4 mb-4 sm:mb-6 font-normal leading-relaxed">
              <p>Welcome to Mariwasa Recruitment. By registering an account, you agree to comply with our terms and conditions.</p>
              <h4 className="font-semibold text-slate-900 mt-2">1. Data Privacy</h4>
              <p>We collect and process your personal and professional data strictly for recruitment and analytical purposes. We adhere to data protection regulations and ensure your data is kept secure.</p>
              <h4 className="font-semibold text-slate-900 mt-2">2. Account Responsibilities</h4>
              <p>You are responsible for maintaining the confidentiality of your account credentials. Any activities that occur under your account are your responsibility.</p>
              <h4 className="font-semibold text-slate-900 mt-2">3. System Usage</h4>
              <p>The system is to be used exclusively for applying to, or managing, job positions at Mariwasa. Any misuse, unauthorized access attempts, or submission of false information may result in account termination.</p>
            </div>
            <div className="mt-auto shrink-0 pt-4 sm:pt-6 border-t border-slate-100 grid grid-cols-2 sm:flex sm:justify-end gap-2.5 sm:gap-3">
              <button
                type="button"
                onClick={() => setShowTermsModal(false)}
                className="min-h-[44px] px-4 sm:px-6 py-2.5 rounded-full font-semibold text-xs sm:text-sm text-slate-700 border border-slate-200 sm:border-transparent hover:bg-slate-100 transition cursor-pointer touch-manipulation text-center"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  setAgreedToTerms(true);
                  setShowTermsModal(false);
                }}
                className="min-h-[44px] px-4 sm:px-6 py-2.5 rounded-full font-semibold text-xs sm:text-sm bg-[#D60041] hover:bg-[#b50037] text-white transition shadow-sm cursor-pointer touch-manipulation text-center"
              >
                I Agree
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="bg-white rounded-2xl sm:rounded-[28px] shadow-sm border border-slate-200/70 w-full max-w-[1040px] flex flex-col md:flex-row overflow-hidden md:min-h-[500px]">

        <div className="w-full md:w-[44%] p-5 sm:p-10 md:p-14 flex flex-col justify-start border-b md:border-b-0 md:border-r border-slate-100 bg-gradient-to-b from-white to-slate-50/60">
          <div className="mb-4 sm:mb-6 flex items-center gap-3">
            <img src={(logo as any)?.src || logo} alt="Mariwasa Logo" className="h-9 w-9 sm:h-10 sm:w-10 object-contain shrink-0" />
            <span className="text-xs font-bold tracking-wider uppercase text-slate-500">Mariwasa Careers Portal</span>
          </div>
          <h1 className="text-2xl sm:text-[34px] sm:leading-[42px] font-semibold sm:font-normal tracking-tight text-slate-900 mb-2.5 sm:mb-4">
            Candidate Registration
          </h1>
          <p className="text-xs sm:text-base font-normal text-slate-600 leading-relaxed">
            Create an applicant account to apply for open positions and track your hiring status at Mariwasa. Register with Google or enter your email address and password below.
          </p>
          <div className="mt-4 sm:mt-5 p-3 sm:p-3.5 bg-rose-50/80 border border-rose-100 rounded-xl text-xs text-rose-900 leading-relaxed">
            <span className="font-semibold">Candidate Accounts Only:</span> Public registration is exclusively for job applicants. HR staff and Administrator accounts are provisioned by the system administrator.
          </div>
        </div>

        <div className="w-full md:w-[56%] p-5 sm:p-10 md:p-14 flex flex-col justify-center">
          <div className="w-full max-w-[420px] mx-auto md:mx-0 md:ml-auto">
            {/* Google OAuth Register - Candidate Only */}
            <div className="mb-5">
              <button
                type="button"
                onClick={handleGoogleRegister}
                className="w-full min-h-[44px] flex items-center justify-center gap-3 bg-white border border-slate-300 hover:bg-slate-50 hover:border-slate-400 text-slate-800 text-sm font-semibold px-4 sm:px-6 py-3 rounded-full transition-all shadow-2xs hover:shadow active:scale-[0.99] group cursor-pointer touch-manipulation"
              >
                <img src="https://www.gstatic.com/firebasejs/ui/2.0.0/images/auth/google.svg" alt="Google Logo" className="w-5 h-5 group-hover:scale-105 transition-transform shrink-0" />
                <span>Register with Google</span>
              </button>
              <p className="text-center text-[11px] text-slate-500 mt-2 font-medium">
                Quick registration for Candidate accounts using your Google account
              </p>
            </div>

            {/* Clean Flex Divider (Never overflows narrow screens) */}
            <div className="flex items-center gap-3 my-5">
              <div className="h-px flex-1 bg-slate-200" />
              <span className="text-[11px] sm:text-xs text-slate-500 uppercase tracking-wider font-medium text-center leading-snug">
                or register with email &amp; password
              </span>
              <div className="h-px flex-1 bg-slate-200" />
            </div>

            <form onSubmit={handleSubmit} className="w-full">

              <div className="space-y-4 mb-5">

                <div className="relative">
                  <input
                    type="text"
                    id="fullName"
                    name="fullName"
                    required
                    value={formData.fullName}
                    onChange={handleChange}
                    className="peer w-full px-3.5 sm:px-4 py-3.5 border border-slate-400 rounded-lg text-sm sm:text-base text-slate-900 focus:outline-none focus:border-[#D60041] focus:border-2 focus:py-[13px] focus:px-[13px] sm:focus:px-[15px] transition-all placeholder-transparent bg-transparent"
                    placeholder="Full Name"
                  />
                  <label htmlFor="fullName" className="absolute left-3 -top-2.5 bg-white px-1 text-xs font-medium text-slate-600 peer-placeholder-shown:text-sm sm:peer-placeholder-shown:text-base peer-placeholder-shown:text-slate-500 peer-placeholder-shown:top-3.5 peer-focus:-top-2.5 peer-focus:text-xs peer-focus:text-[#D60041] transition-all cursor-text pointer-events-none">
                    Full Name
                  </label>
                </div>

                <div className="relative">
                  <input
                    type="email"
                    id="email"
                    name="email"
                    required
                    value={formData.email}
                    onChange={handleChange}
                    className="peer w-full px-3.5 sm:px-4 py-3.5 border border-slate-400 rounded-lg text-sm sm:text-base text-slate-900 focus:outline-none focus:border-[#D60041] focus:border-2 focus:py-[13px] focus:px-[13px] sm:focus:px-[15px] transition-all placeholder-transparent bg-transparent"
                    placeholder="Email Address (Gmail or Personal)"
                  />
                  <label htmlFor="email" className="absolute left-3 -top-2.5 bg-white px-1 text-xs font-medium text-slate-600 peer-placeholder-shown:text-sm sm:peer-placeholder-shown:text-base peer-placeholder-shown:text-slate-500 peer-placeholder-shown:top-3.5 peer-focus:-top-2.5 peer-focus:text-xs peer-focus:text-[#D60041] transition-all cursor-text pointer-events-none max-w-[calc(100%-24px)]">
                    Email Address (Gmail or Personal)
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="relative">
                    <input
                      type={showPassword ? "text" : "password"}
                      id="password"
                      name="password"
                      required
                      value={formData.password}
                      onChange={handleChange}
                      className="peer w-full pl-3.5 sm:pl-4 pr-12 py-3.5 border border-slate-400 rounded-lg text-sm sm:text-base text-slate-900 focus:outline-none focus:border-[#D60041] focus:border-2 focus:py-[13px] focus:pl-[13px] sm:focus:pl-[15px] transition-all placeholder-transparent bg-transparent"
                      placeholder="Password"
                    />
                    <label htmlFor="password" className="absolute left-3 -top-2.5 bg-white px-1 text-xs font-medium text-slate-600 peer-placeholder-shown:text-sm sm:peer-placeholder-shown:text-base peer-placeholder-shown:text-slate-500 peer-placeholder-shown:top-3.5 peer-focus:-top-2.5 peer-focus:text-xs peer-focus:text-[#D60041] transition-all cursor-text pointer-events-none z-10">
                      Password
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[42px] min-h-[42px] flex items-center justify-center text-slate-500 hover:text-slate-900 rounded-full hover:bg-slate-100 transition-colors z-20 cursor-pointer touch-manipulation"
                    >
                      {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                    </button>
                  </div>

                  <div className="relative">
                    <input
                      type={showConfirmPassword ? "text" : "password"}
                      id="confirmPassword"
                      name="confirmPassword"
                      required
                      value={formData.confirmPassword}
                      onChange={handleChange}
                      className="peer w-full pl-3.5 sm:pl-4 pr-12 py-3.5 border border-slate-400 rounded-lg text-sm sm:text-base text-slate-900 focus:outline-none focus:border-[#D60041] focus:border-2 focus:py-[13px] focus:pl-[13px] sm:focus:pl-[15px] transition-all placeholder-transparent bg-transparent"
                      placeholder="Confirm Password"
                    />
                    <label htmlFor="confirmPassword" className="absolute left-3 -top-2.5 bg-white px-1 text-xs font-medium text-slate-600 peer-placeholder-shown:text-sm sm:peer-placeholder-shown:text-base peer-placeholder-shown:text-slate-500 peer-placeholder-shown:top-3.5 peer-focus:-top-2.5 peer-focus:text-xs peer-focus:text-[#D60041] transition-all cursor-text pointer-events-none z-10">
                      Confirm Password
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                      aria-label={showConfirmPassword ? "Hide confirm password" : "Show confirm password"}
                      className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[42px] min-h-[42px] flex items-center justify-center text-slate-500 hover:text-slate-900 rounded-full hover:bg-slate-100 transition-colors z-20 cursor-pointer touch-manipulation"
                    >
                      {showConfirmPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                    </button>
                  </div>
                </div>
                <p className="text-xs text-slate-500 ml-0.5 leading-relaxed">
                  Use 8 or more characters with a mix of letters and numbers.
                </p>
              </div>

              <div className="flex items-start gap-3 mt-5 mb-7 sm:mt-6 sm:mb-8">
                <div className="flex items-center h-5 mt-0.5 shrink-0">
                  <input
                    id="terms"
                    type="checkbox"
                    checked={agreedToTerms}
                    onChange={(e) => setAgreedToTerms(e.target.checked)}
                    className="w-4 h-4 border-slate-400 rounded accent-[#D60041] focus:ring-[#D60041] cursor-pointer"
                    required
                  />
                </div>
                <div className="text-xs sm:text-sm leading-relaxed">
                  <label htmlFor="terms" className="font-normal text-slate-700 cursor-pointer select-none">
                    I agree to the Mariwasa{' '}
                    <button
                      type="button"
                      onClick={(e) => { e.preventDefault(); setShowTermsModal(true); }}
                      className="text-[#D60041] font-semibold hover:underline focus:outline-none inline py-0.5 cursor-pointer touch-manipulation"
                    >
                      Terms and Conditions
                    </button>
                  </label>
                </div>
              </div>

              <div className="flex flex-col-reverse sm:flex-row justify-between items-center gap-3 sm:gap-4 mt-6">
                <a
                  href={pendingRedirect ? `/login?redirect=${encodeURIComponent(pendingRedirect)}` : '/login'}
                  className="inline-flex items-center justify-center min-h-[44px] text-sm font-semibold text-[#D60041] hover:bg-rose-50 px-4 py-2 rounded-full transition-colors w-full sm:w-auto text-center cursor-pointer touch-manipulation"
                >
                  Sign In Instead
                </a>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full sm:w-auto min-h-[44px] bg-[#D60041] hover:bg-[#b50037] text-white text-sm font-semibold px-7 py-2.5 rounded-full transition-colors disabled:opacity-70 disabled:cursor-not-allowed flex items-center justify-center min-w-[140px] shadow-sm cursor-pointer touch-manipulation"
                >
                  {loading ? <Loader2 className="animate-spin h-5 w-5" /> : "Create Account"}
                </button>
              </div>
            </form>
          </div>
        </div>
      </div>

      <div className="w-full max-w-[1040px] mt-4 flex flex-col sm:flex-row justify-between items-center gap-2 text-xs text-slate-600 px-1 sm:px-2">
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

export default Register;
