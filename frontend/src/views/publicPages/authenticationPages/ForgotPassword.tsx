import React, { useState } from 'react';
import authService from '../../../services/authService';
import { Helmet } from 'react-helmet-async';
import {
  Loader2,
  CheckCircle2,
  XCircle,
  ArrowLeft
} from 'lucide-react';
import { useNavigate } from '@/utils/navigation';
import logo from '../../../assets/logo.png';

interface ModalState {
  isOpen: boolean;
  type: 'success' | 'error';
  title: string;
  message: string;
}

const ForgotPassword: React.FC = () => {
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [modalState, setModalState] = useState<ModalState>({
    isOpen: false,
    type: 'success',
    title: '',
    message: ''
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);

    try {
      await authService.forgotPassword(email);

      setModalState({
        isOpen: true,
        type: 'success',
        title: 'Recovery Email Sent',
        message: `If an account exists for ${email}, a password reset link has been sent. Please check your inbox and spam folder.`
      });
    } catch (err: any) {
      setModalState({
        isOpen: true,
        type: 'error',
        title: 'Error',
        message: err.response?.data?.detail || "Could not send reset email. Please try again."
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen supports-[min-height:100dvh]:min-h-[100dvh] flex flex-col items-center justify-center px-3.5 sm:px-6 py-6 sm:py-8 bg-[#F0F4F9] font-sans antialiased text-gray-800 overflow-x-clip">
      <Helmet>
        <title>Account Recovery - Mariwasa Portal</title>
      </Helmet>

      {modalState.isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-gray-900/40 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-sm p-8 transform transition-all animate-in zoom-in-95 duration-200">
            <div className="flex flex-col items-center text-center">
              <div className={`w-16 h-16 rounded-full flex items-center justify-center mb-5 ${modalState.type === 'success' ? 'bg-green-50' : 'bg-red-50'}`}>
                {modalState.type === 'success' ? (
                  <CheckCircle2 className="w-8 h-8 text-green-500" />
                ) : (
                  <XCircle className="w-8 h-8 text-red-500" />
                )}
              </div>
              <h3 className="text-xl font-normal text-gray-900 mb-2 tracking-tight">
                {modalState.title}
              </h3>
              <p className="text-sm text-gray-600 mb-8 px-2 leading-relaxed">
                {modalState.message}
              </p>
              <button
                type="button"
                onClick={() => {
                  if (modalState.type === 'success') {
                    navigate('/login');
                  } else {
                    setModalState({ ...modalState, isOpen: false });
                  }
                }}
                className={`w-full min-h-[44px] font-medium py-2.5 px-4 rounded-full transition-all duration-200 text-sm cursor-pointer touch-manipulation ${modalState.type === 'success'
                  ? 'bg-[#D60041] hover:bg-[#b50037] text-white'
                  : 'bg-gray-100 hover:bg-gray-200 text-gray-800'
                  }`}
              >
                {modalState.type === 'success' ? 'Back to Login' : 'Try Again'}
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="bg-white rounded-2xl sm:rounded-[28px] shadow-sm border border-slate-200/70 w-full max-w-[1040px] flex flex-col md:flex-row overflow-hidden md:min-h-[400px]">
        <div className="w-full md:w-[45%] p-5 sm:p-10 md:p-14 flex flex-col justify-start border-b md:border-b-0 md:border-r border-slate-100 bg-gradient-to-b from-white to-slate-50/60">
          <div className="mb-4 sm:mb-6 flex items-center gap-3">
            <img src={(logo as any)?.src || logo} alt="Mariwasa Logo" className="h-9 w-9 sm:h-10 sm:w-10 object-contain shrink-0" />
            <span className="text-xs font-bold tracking-wider uppercase text-slate-500">Mariwasa Portal</span>
          </div>
          <h1 className="text-2xl sm:text-[34px] sm:leading-[42px] font-semibold sm:font-normal tracking-tight text-slate-900 mb-2.5 sm:mb-4">
            Account Recovery
          </h1>
          <p className="text-xs sm:text-base font-normal text-slate-600 mb-2 md:mb-0 leading-relaxed">
            Enter the email address associated with your Mariwasa account and we&apos;ll send you a secure link to reset your password.
          </p>
        </div>

        <div className="w-full md:w-[55%] p-5 sm:p-10 md:p-14 flex flex-col justify-center">
          <form onSubmit={handleSubmit} className="w-full max-w-[400px] mx-auto md:mx-0 md:ml-auto">

            <div className="mb-6 sm:mb-8">
              <div className="relative">
                <input
                  type="email"
                  id="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="peer w-full px-3.5 sm:px-4 py-3.5 border border-slate-400 rounded-lg text-sm sm:text-base text-slate-900 focus:outline-none focus:border-[#D60041] focus:border-2 focus:py-[13px] focus:px-[13px] sm:focus:px-[15px] transition-all placeholder-transparent bg-transparent"
                  placeholder="Email Address"
                />
                <label
                  htmlFor="email"
                  className="absolute left-3 -top-2.5 bg-white px-1 text-xs font-medium text-slate-600 peer-placeholder-shown:text-sm sm:peer-placeholder-shown:text-base peer-placeholder-shown:text-slate-500 peer-placeholder-shown:top-3.5 peer-focus:-top-2.5 peer-focus:text-xs peer-focus:text-[#D60041] transition-all cursor-text pointer-events-none"
                >
                  Email Address
                </label>
              </div>
            </div>

            <p className="text-xs sm:text-sm text-slate-600 mb-6 sm:mb-8 leading-relaxed">
              Make sure you have access to this email inbox. If you no longer have access to your registered email, please contact HR support.
            </p>

            <div className="flex flex-col-reverse sm:flex-row justify-between items-center gap-3 sm:gap-4 mt-6">
              <button
                type="button"
                onClick={() => navigate('/login')}
                className="min-h-[44px] flex items-center gap-2 text-sm font-semibold text-[#D60041] hover:bg-rose-50 px-4 py-2 rounded-full transition-colors w-full sm:w-auto justify-center sm:justify-start cursor-pointer touch-manipulation"
              >
                <ArrowLeft size={16} />
                <span>Back to Sign In</span>
              </button>
              <button
                type="submit"
                disabled={loading}
                className="w-full sm:w-auto min-h-[44px] bg-[#D60041] hover:bg-[#b50037] text-white text-sm font-semibold px-7 py-2.5 rounded-full transition-colors disabled:opacity-70 disabled:cursor-not-allowed flex items-center justify-center min-w-[140px] cursor-pointer touch-manipulation"
              >
                {loading ? <Loader2 className="animate-spin h-5 w-5" /> : "Send Reset Link"}
              </button>
            </div>
          </form>
        </div>
      </div>

      <div className="w-full max-w-[1040px] mt-4 flex flex-col sm:flex-row justify-between items-center text-xs text-gray-600 px-2">
        <div className="mb-2 sm:mb-0">
          <select className="min-h-[44px] bg-transparent border-none focus:ring-0 cursor-pointer touch-manipulation outline-none hover:bg-gray-200 py-2 px-3 rounded-md transition-colors">
            <option>English (United States)</option>
            <option>Filipino</option>
          </select>
        </div>
        <div className="flex gap-2">
          <a href="#" className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] hover:bg-gray-200 px-3 py-2 rounded-md transition-colors cursor-pointer touch-manipulation">Help</a>
          <a href="#" className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] hover:bg-gray-200 px-3 py-2 rounded-md transition-colors cursor-pointer touch-manipulation">Privacy</a>
          <a href="#" className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] hover:bg-gray-200 px-3 py-2 rounded-md transition-colors cursor-pointer touch-manipulation">Terms</a>
        </div>
      </div>
    </div>
  );
};

export default ForgotPassword;
