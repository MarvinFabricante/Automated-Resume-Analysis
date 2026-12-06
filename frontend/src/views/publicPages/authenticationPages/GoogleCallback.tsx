import React, { useEffect, useState } from 'react';
import { useSearchParams } from '@/utils/navigation';
import { useDispatch } from 'react-redux';
import { setCredentials } from '../../../redux/slices/authSlice';
import { AlertCircle, ArrowLeft, LogIn } from 'lucide-react';
import { Role } from '../../../types';
import { isTokenExpired, clearAllAuthSessions, broadcastAuthLogin } from '../../../utils/token';
import { apiSlice } from '../../../redux/api/apiSlice';
import AuthLoadingScreen from '../../../components/auth/AuthLoadingScreen';
import logo from '../../../assets/logo.png';

const GoogleCallback: React.FC = () => {
  const [searchParams] = useSearchParams();
  const dispatch = useDispatch();
  const [error] = useState<string | null>(() => {
    const err = searchParams.get('error');
    return err ? decodeURIComponent(err) : null;
  });

  const callbackRole = searchParams.get('role');
  const callbackName = searchParams.get('fullname');
  const callbackEmail = searchParams.get('email');

  useEffect(() => {
    if (error) return;

    const token = searchParams.get('token');
    const role = searchParams.get('role');
    const email = searchParams.get('email');
    const fullname = searchParams.get('fullname');
    const userId = searchParams.get('user_id');
    const picture = searchParams.get('picture');

    if (token && role) {
      // Clear previous query state
      dispatch(apiSlice.util.resetApiState());

      // Store new credentials in localStorage
      localStorage.setItem('token', token);
      localStorage.setItem('role', role);
      localStorage.setItem('saved_email', email || '');
      localStorage.setItem('fullname', fullname || '');
      localStorage.setItem('user_id', userId || '');
      if (picture) {
        localStorage.setItem('profile_image_url', picture);
      } else {
        localStorage.removeItem('profile_image_url');
      }

      dispatch(setCredentials({
        user: email || fullname || 'Google User',
        role: role as Role,
        userId: userId ? Number(userId) : null,
        profileImageUrl: picture || null,
      }));

      // Broadcast login to notify all other open windows/tabs to log out immediately
      broadcastAuthLogin(userId ? Number(userId) : null, email || '', role);

      // Redirect based on return_to (or saved post_auth_redirect for candidates) or role
      const normRole = (role || '').toUpperCase();
      const storedRedirect =
        typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('post_auth_redirect') : null;
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.removeItem('post_auth_redirect');
      }

      const guestAttachParam = searchParams.get('guest_attach');
      const rawReturnTo =
        searchParams.get('return_to') ||
        (normRole === 'CANDIDATE'
          ? guestAttachParam === '1'
            ? '/candidate/guest-attach'
            : storedRedirect
          : null);
      if (rawReturnTo && rawReturnTo.startsWith('/') && !rawReturnTo.startsWith('//')) {
        if (normRole !== 'CANDIDATE' || rawReturnTo.startsWith('/candidate/')) {
          window.location.href = rawReturnTo;
          return;
        }
      }

      if (normRole === 'ADMIN') {
        window.location.href = '/admin/dashboard';
      } else if (normRole === 'HR') {
        window.location.href = '/hr/dashboard';
      } else {
        window.location.href = '/candidate/dashboard';
      }
    } else {
      // Direct access with no token: if already authenticated, go to dashboard, else login
      const existingToken = localStorage.getItem('token');
      const existingRole = (localStorage.getItem('role') || '').toUpperCase();
      if (existingToken && !isTokenExpired(existingToken) && existingRole) {
        if (existingRole === 'ADMIN') window.location.href = '/admin/dashboard';
        else if (existingRole === 'HR') window.location.href = '/hr/dashboard';
        else window.location.href = '/candidate/dashboard';
      } else {
        clearAllAuthSessions();
        window.location.href = '/login';
      }
    }
  }, [searchParams, dispatch, error]);

  if (error) {
    return (
      <div className="min-h-screen supports-[min-height:100dvh]:min-h-[100dvh] flex flex-col items-center justify-center bg-[#F8FAFC] px-4 py-10 antialiased">
        <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xl shadow-slate-900/[0.06] w-full max-w-[440px] overflow-hidden animate-in fade-in zoom-in-[0.98] duration-200">
          <div className="h-1 w-full bg-gradient-to-r from-[#D60041] to-rose-400" />
          <div className="p-7 sm:p-8">
            <div className="flex items-center gap-2.5 mb-6">
              <div className="w-8 h-8 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-center p-1">
                <img
                  src={(logo as any)?.src || logo}
                  alt="Mariwasa Logo"
                  className="w-full h-full object-contain"
                />
              </div>
              <span className="text-xs font-bold text-slate-800">Mariwasa Portal</span>
            </div>

            <div className="flex items-start gap-3.5 mb-6">
              <div className="w-11 h-11 rounded-xl bg-rose-50 border border-rose-200/80 text-[#D60041] flex items-center justify-center shrink-0 mt-0.5">
                <AlertCircle size={22} />
              </div>
              <div className="min-w-0">
                <h1 className="text-lg font-bold text-slate-950 tracking-tight">
                  Sign-In Could Not Be Completed
                </h1>
                <p className="text-sm text-slate-600 mt-1.5 leading-relaxed break-words">
                  {error}
                </p>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5">
              <button
                type="button"
                onClick={() => (window.location.href = '/login')}
                className="flex-1 bg-[#D60041] hover:bg-[#b50037] text-white font-semibold py-2.5 px-4 rounded-xl transition-colors text-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <LogIn size={15} />
                <span>Back to Sign In</span>
              </button>
              <button
                type="button"
                onClick={() => (window.location.href = '/')}
                className="flex-1 bg-slate-100 hover:bg-slate-200/80 text-slate-800 font-semibold py-2.5 px-4 rounded-xl transition-colors text-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <ArrowLeft size={15} />
                <span>Back to Home</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <AuthLoadingScreen
      stage="google_callback"
      role={callbackRole}
      userName={callbackName}
      userEmail={callbackEmail}
    />
  );
};

export default GoogleCallback;
