'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useDispatch } from 'react-redux';
import toast from 'react-hot-toast';
import { Loader2, Mail, Lock, User, KeyRound, X, ArrowRight } from 'lucide-react';
import authService from '../../services/authService';
import guestFlowService from '../../services/guestFlowService';
import { API_BASE_URL } from '../../services/api';
import { setCredentials } from '../../redux/slices/authSlice';
import { apiSlice } from '../../redux/api/apiSlice';
import { broadcastAuthLogin } from '../../utils/token';
import { Role } from '../../types';

interface GuestAuthSubmitModalProps {
  open: boolean;
  onClose: () => void;
  onAuthenticated: () => void;
  defaultEmail?: string;
  defaultFullName?: string;
}

type AuthTab = 'signup' | 'login';

const GuestAuthSubmitModal: React.FC<GuestAuthSubmitModalProps> = ({
  open,
  onClose,
  onAuthenticated,
  defaultEmail = '',
  defaultFullName = '',
}) => {
  const dispatch = useDispatch();
  const dialogRef = useRef<HTMLDivElement>(null);

  const [tab, setTab] = useState<AuthTab>('signup');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Sign in state
  const [loginEmail, setLoginEmail] = useState(defaultEmail);
  const [loginPassword, setLoginPassword] = useState('');

  // Email OTP Sign up state
  const [signupName, setSignupName] = useState(defaultFullName);
  const [signupEmail, setSignupEmail] = useState(defaultEmail);
  const [signupPassword, setSignupPassword] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');

  useEffect(() => {
    if (open) {
      setErrorMsg(null);
      if (defaultEmail && !loginEmail) setLoginEmail(defaultEmail);
      if (defaultEmail && !signupEmail) setSignupEmail(defaultEmail);
      if (defaultFullName && !signupName) setSignupName(defaultFullName);
    }
  }, [open, defaultEmail, defaultFullName, loginEmail, signupEmail, signupName]);

  useEffect(() => {
    if (!open) return;
    const prevFocused = document.activeElement as HTMLElement | null;
    const focusTimer = window.setTimeout(() => {
      const container = dialogRef.current;
      if (!container) return;
      const first = container.querySelector<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      );
      first?.focus();
    }, 0);

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        onClose();
        return;
      }
      if (e.key === 'Tab' && dialogRef.current) {
        const focusables = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
          )
        ).filter((el) => el.offsetParent !== null);
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', onKey);
      prevFocused?.focus?.();
    };
  }, [open, busy, onClose]);

  if (!open) return null;

  const completeLoginSession = (tokenPayload: any, emailUsed: string) => {
    const { access_token, role, fullname, user_id, profile_image_url } = tokenPayload;
    dispatch(apiSlice.util.resetApiState());
    localStorage.setItem('token', access_token);
    localStorage.setItem('role', role);
    localStorage.setItem('fullname', fullname || '');
    localStorage.setItem('user_id', String(user_id));
    localStorage.setItem('saved_email', emailUsed);
    if (profile_image_url) {
      localStorage.setItem('profile_image_url', profile_image_url);
    } else {
      localStorage.removeItem('profile_image_url');
    }
    dispatch(
      setCredentials({
        user: emailUsed,
        role: role as Role,
        userId: user_id,
        profileImageUrl: profile_image_url || null,
      })
    );
    broadcastAuthLogin(user_id, emailUsed, role);
    onAuthenticated();
  };

  const handleGoogleSignIn = () => {
    if (typeof window === 'undefined') return;
    try {
      sessionStorage.setItem('post_auth_redirect', '/candidate/guest-attach');
    } catch {
      // ignore
    }
    const clientOrigin = window.location.origin;
    const hintEmail = (signupEmail || loginEmail || defaultEmail || '').trim().toLowerCase();
    const hintParam = hintEmail && hintEmail.includes('@') ? `&login_hint=${encodeURIComponent(hintEmail)}` : '';
    window.location.href = `${API_BASE_URL}/auth/google/candidate-register?origin=${encodeURIComponent(
      clientOrigin
    )}&return_to=${encodeURIComponent('/candidate/guest-attach')}${hintParam}`;
  };

  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const cleanEmail = signupEmail.trim().toLowerCase();
    if (!signupName.trim()) {
      setErrorMsg('Please enter your full name.');
      return;
    }
    if (!cleanEmail) {
      setErrorMsg('Please enter your email address.');
      return;
    }
    if (signupPassword.length < 8) {
      setErrorMsg('Password must be at least 8 characters long.');
      return;
    }

    setBusy(true);
    try {
      await guestFlowService.requestSignupOtp(cleanEmail);
      setOtpSent(true);
      toast.success('Verification code sent! Check your email.');
    } catch (err: any) {
      const detail = err?.response?.data?.detail;
      const msg =
        typeof detail === 'string'
          ? detail
          : detail?.message || 'Could not send verification code. Please try again.';
      setErrorMsg(msg);
      if (err?.response?.status === 409) {
        setLoginEmail(cleanEmail);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOtpAndRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const cleanEmail = signupEmail.trim().toLowerCase();
    if (!otpCode.trim()) {
      setErrorMsg('Please enter the 6-digit verification code sent to your email.');
      return;
    }

    setBusy(true);
    try {
      const res = await guestFlowService.verifySignupOtpAndRegister({
        fullname: signupName.trim(),
        email: cleanEmail,
        password: signupPassword,
        otp_code: otpCode.trim(),
      });
      completeLoginSession(res.data, cleanEmail);
    } catch (err: any) {
      const detail = err?.response?.data?.detail;
      setErrorMsg(
        typeof detail === 'string'
          ? detail
          : detail?.message || 'Verification failed. Please check the code and try again.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const cleanEmail = loginEmail.trim().toLowerCase();
    if (!cleanEmail || !loginPassword) {
      setErrorMsg('Please enter both your email and password.');
      return;
    }
    setBusy(true);
    try {
      const res = await authService.login(cleanEmail, loginPassword);
      if (String(res.data?.role || '').toUpperCase() !== 'CANDIDATE') {
        setErrorMsg('Please sign in with a candidate account to submit an application.');
        setBusy(false);
        return;
      }
      completeLoginSession(res.data, cleanEmail);
    } catch (err: any) {
      const detail = err?.response?.data?.detail;
      setErrorMsg(
        typeof detail === 'string'
          ? detail
          : detail?.message || 'Invalid email or password.'
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-4"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="guest-auth-title"
        className="w-full max-w-md max-h-[90vh] supports-[max-height:90dvh]:max-h-[90dvh] rounded-2xl bg-white border border-slate-200 shadow-xl overflow-hidden flex flex-col"
      >
        <div className="flex items-start justify-between gap-3 px-4 sm:px-6 pt-4 sm:pt-5 pb-3.5 sm:pb-4 border-b border-slate-200 shrink-0">
          <div className="min-w-0">
            <h2 id="guest-auth-title" className="text-sm sm:text-base font-semibold text-slate-900 leading-snug">
              Sign in or create an account to send your application. Your answers are saved.
            </h2>
            <p className="text-xs text-slate-600 mt-1">
              After signing in, you&apos;ll review your saved details before sending.
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="Close"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-6 space-y-4 overflow-y-auto overscroll-contain flex-1">
          <button
            type="button"
            disabled={busy}
            onClick={handleGoogleSignIn}
            className="w-full flex items-center justify-center gap-2.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 hover:bg-slate-50 transition-colors cursor-pointer"
          >
            <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
              />
              <path
                fill="#FBBC05"
                d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
              />
              <path
                fill="#EA4335"
                d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
              />
            </svg>
            Continue with Google
          </button>

          <div className="flex items-center gap-3">
            <div className="h-px flex-1 bg-slate-200" />
            <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400">or with email</span>
            <div className="h-px flex-1 bg-slate-200" />
          </div>

          <div className="grid grid-cols-2 rounded-lg bg-slate-100 p-1 text-xs font-medium">
            <button
              type="button"
              onClick={() => {
                setTab('signup');
                setErrorMsg(null);
              }}
              className={`py-1.5 rounded-md transition-colors cursor-pointer ${
                tab === 'signup' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Create account (OTP)
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('login');
                setErrorMsg(null);
              }}
              className={`py-1.5 rounded-md transition-colors cursor-pointer ${
                tab === 'login' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Sign in
            </button>
          </div>

          {errorMsg && (
            <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
              {errorMsg}
            </div>
          )}

          {tab === 'signup' ? (
            !otpSent ? (
              <form onSubmit={handleRequestOtp} className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
                  <div className="relative">
                    <User className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      type="text"
                      required
                      value={signupName}
                      onChange={(e) => setSignupName(e.target.value)}
                      placeholder="Juan Dela Cruz"
                      className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-sm focus:border-slate-900 focus:outline-none"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Email Address</label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      type="email"
                      required
                      value={signupEmail}
                      onChange={(e) => setSignupEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-sm focus:border-slate-900 focus:outline-none"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Password (8+ characters)</label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={signupPassword}
                      onChange={(e) => setSignupPassword(e.target.value)}
                      placeholder="Create a password"
                      className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-sm focus:border-slate-900 focus:outline-none"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full rounded-xl bg-[#D10043] hover:bg-[#b00038] text-white text-sm font-medium py-2.5 px-4 inline-flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
                >
                  {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                  Send email verification code
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>
            ) : (
              <form onSubmit={handleVerifyOtpAndRegister} className="space-y-3">
                <p className="text-xs text-slate-600">
                  Enter the 6-digit code sent to <strong>{signupEmail}</strong>.
                </p>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">6-Digit Verification Code</label>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      required
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="123456"
                      className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-sm tracking-widest font-semibold focus:border-slate-900 focus:outline-none"
                    />
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setOtpSent(false)}
                    className="text-xs text-slate-600 hover:text-slate-900 underline"
                  >
                    Change email
                  </button>
                  <button
                    type="submit"
                    disabled={busy || otpCode.length !== 6}
                    className="rounded-xl bg-[#D10043] hover:bg-[#b00038] text-white text-sm font-medium py-2 px-4 inline-flex items-center gap-2 disabled:opacity-60 cursor-pointer"
                  >
                    {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                    Verify &amp; Continue
                  </button>
                </div>
              </form>
            )
          ) : (
            <form onSubmit={handleLoginSubmit} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Email Address</label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="email"
                    required
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-sm focus:border-slate-900 focus:outline-none"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Password</label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="password"
                    required
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-sm focus:border-slate-900 focus:outline-none"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium py-2.5 px-4 inline-flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
              >
                {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                Sign in &amp; Continue
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};

export default GuestAuthSubmitModal;
