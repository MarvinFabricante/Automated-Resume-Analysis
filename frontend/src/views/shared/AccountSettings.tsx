import React, { useState, useEffect } from 'react';
import profileService from '../../services/profileService';
import authService from '../../services/authService';
import api, { API_BASE_URL } from '../../services/api';
import { Helmet } from 'react-helmet-async';
import {
  User,
  Lock,
  Bell,
  Camera,
  ChevronRight,
  Check,
  Save,
  Zap,
  Shield,
  ShieldCheck,
  Eye,
  EyeOff,
  Building2,
  Info,
  Plus,
  X,
  RefreshCw,
  Laptop,
  KeyRound,
  Sparkles,
  Trash2,
  ArrowLeft
} from 'lucide-react';
import Header from '../../components/layout/Header';
import Sidebar from '../../components/layout/Sidebar';
import { updateProfileImage } from '../../redux/slices/authSlice';
import { useDispatch } from 'react-redux';
import { useLocation, useNavigate } from '@/utils/navigation';

const POPULAR_SKILLS = [
  'React', 'JavaScript', 'TypeScript', 'Node.js', 'Python',
  'FastAPI', 'PostgreSQL', 'SQL', 'Docker', 'Git',
  'Tailwind CSS', 'HTML5/CSS3', 'REST APIs', 'UI/UX Design', 'Agile'
];

const getDeviceAndBrowser = () => {
  if (typeof window === 'undefined' || !navigator.userAgent) {
    return { device: 'Desktop Computer', browser: 'Web Browser' };
  }
  const ua = navigator.userAgent;
  let browser = 'Web Browser';
  let device = 'Desktop Device';

  if (ua.includes('Firefox/')) {
    browser = 'Mozilla Firefox';
  } else if (ua.includes('Edg/')) {
    browser = 'Microsoft Edge';
  } else if (ua.includes('Chrome/')) {
    browser = 'Google Chrome';
  } else if (ua.includes('Safari/') && !ua.includes('Chrome/')) {
    browser = 'Apple Safari';
  }

  if (ua.includes('iPhone')) {
    device = 'Apple iPhone';
  } else if (ua.includes('iPad')) {
    device = 'Apple iPad';
  } else if (ua.includes('Android')) {
    device = 'Android Device';
  } else if (ua.includes('Macintosh') || ua.includes('Mac OS')) {
    device = 'Apple Mac';
  } else if (ua.includes('Windows')) {
    device = 'Windows PC';
  } else if (ua.includes('Linux')) {
    device = 'Linux PC';
  }

  return { device, browser };
};

interface StatusMessage {
  type: 'success' | 'error';
  text: string;
}

interface SecurityStatus {
  is_google_linked: boolean;
  google_email: string | null;
  has_calendar_sync: boolean;
  has_forms_sync?: boolean;
  has_custom_password?: boolean;
  last_active: string | null;
}

interface AccountFormData {
  fullname: string;
  email: string;
  phone: string;
  location: string;
  address: string;
  current_job_title: string;
  current_company: string;
  bio: string;
  highest_degree: string;
  university: string;
  experience_years: number;
  skills: string[];
  profile_image_url: string;
  department: string;
  managed_region: string;
  position: string;
  company_name: string;
  governance_scope?: string;
}

const AccountSettings: React.FC = () => {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const location = useLocation();

  const [activeTab, setActiveTab] = useState<'profile' | 'security' | 'notifications'>('profile');

  // Password state & mode
  const [passwordMode, setPasswordMode] = useState<'change' | 'set'>('change');
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [passwordLoading, setPasswordLoading] = useState(false);
  const [showDeleteAccountModal, setShowDeleteAccountModal] = useState(false);
  const [deleteVerifyMethod, setDeleteVerifyMethod] = useState<'password' | 'otp'>('password');
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteOtp, setDeleteOtp] = useState('');
  const [deleteReason, setDeleteReason] = useState('');
  const [deleteOtpSent, setDeleteOtpSent] = useState(false);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<StatusMessage | null>(null);

  const [passwordData, setPasswordData] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: ''
  });

  // Security / Google status state
  const [securityStatus, setSecurityStatus] = useState<SecurityStatus>({
    is_google_linked: false,
    google_email: null,
    has_calendar_sync: false,
    has_custom_password: true,
    last_active: null
  });
  const [googleLoading, setGoogleLoading] = useState(false);

  const userRole = (localStorage.getItem('role') || 'CANDIDATE').toUpperCase();
  const userId = localStorage.getItem('user_id');
  const userEmail = localStorage.getItem('saved_email') || 'user@system.com';

  const [formData, setFormData] = useState<AccountFormData>({
    fullname: '',
    email: '',
    phone: '',
    location: '',
    address: '',
    current_job_title: '',
    current_company: '',
    bio: '',
    highest_degree: '',
    university: '',
    experience_years: 0,
    skills: [],
    profile_image_url: '',
    department: '',
    managed_region: '',
    position: '',
    company_name: ''
  });

  const [initialData, setInitialData] = useState<AccountFormData | null>(null);
  const [newSkillInput, setNewSkillInput] = useState('');
  const [selectedImage, setSelectedImage] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);

  // Read URL query params on mount
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const tabParam = params.get('tab');
    if (tabParam && ['profile', 'security', 'notifications'].includes(tabParam)) {
      setActiveTab(tabParam as 'profile' | 'security' | 'notifications');
    }
    const googleLinked = params.get('google_linked');
    if (googleLinked === 'success') {
      setStatusMessage({
        type: 'success',
        text: 'Google account has been successfully linked to your profile!'
      });
      setActiveTab('security');
      window.history.replaceState({}, document.title, window.location.pathname);
    } else if (googleLinked === 'error' || googleLinked === 'not_found') {
      setStatusMessage({
        type: 'error',
        text: 'Failed to link Google account. Please ensure your account credentials match.'
      });
      setActiveTab('security');
      window.history.replaceState({}, document.title, window.location.pathname);
    }
  }, [location.search]);

  // Fetch Profile data
  const fetchProfile = async () => {
    if (!userId) return;
    try {
      const response = await profileService.getProfile(userRole, userId);
      const data = response.data;
      const normalized: AccountFormData = {
        fullname: data.fullname || '',
        email: data.email || userEmail || '',
        phone: data.phone || '',
        location: data.location || '',
        address: data.address || '',
        current_job_title: data.current_job_title || data.position || '',
        current_company: data.current_company || data.company_name || '',
        bio: data.bio || '',
        highest_degree: data.highest_degree || '',
        university: data.university || '',
        experience_years: data.experience_years !== undefined ? data.experience_years : 0,
        skills: Array.isArray(data.skills) ? data.skills : [],
        profile_image_url: data.profile_image_url || '',
        department: data.department || '',
        managed_region: data.managed_region || '',
        position: data.position || data.current_job_title || '',
        company_name: data.company_name || data.current_company || '',
        governance_scope: data.governance_scope || ''
      };
      setFormData(normalized);
      setInitialData(normalized);
      if (normalized.profile_image_url) {
        setImagePreview(normalized.profile_image_url);
      }
    } catch (err) {
      console.error("Failed to fetch profile:", err);
    }
  };

  // Fetch Security status
  const fetchSecurityStatus = async () => {
    try {
      const res = await authService.getSecurityStatus(userId);
      if (res.data) {
        const sec = {
          is_google_linked: !!res.data.is_google_linked,
          google_email: res.data.google_email || null,
          has_calendar_sync: !!res.data.has_calendar_sync,
          has_forms_sync: !!res.data.has_forms_sync,
          has_custom_password: res.data.has_custom_password !== undefined ? !!res.data.has_custom_password : true,
          last_active: res.data.last_active || null
        };
        setSecurityStatus(sec);
        if (sec.has_custom_password === false) {
          setPasswordMode('set');
        }
      }
    } catch (err) {
      console.error("Failed to fetch security status:", err);
    }
  };

  useEffect(() => {
    fetchProfile();
    fetchSecurityStatus();
  }, [userRole, userId]);

  useEffect(() => {
    if (formData.profile_image_url && !selectedImage) {
      setImagePreview(formData.profile_image_url);
    }
  }, [formData.profile_image_url, selectedImage]);

  const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (file.size > 2 * 1024 * 1024) {
        alert("Image file size exceeds 2MB limit. Please choose a smaller image.");
        return;
      }
      setSelectedImage(file);
      setImagePreview(URL.createObjectURL(file));
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  const handleAddSkill = (skillToAdd?: string) => {
    const skill = (skillToAdd || newSkillInput).trim();
    if (!skill) return;
    if (formData.skills.includes(skill)) {
      setNewSkillInput('');
      return;
    }
    setFormData(prev => ({
      ...prev,
      skills: [...prev.skills, skill]
    }));
    setNewSkillInput('');
  };

  const handleRemoveSkill = (skillToRemove: string) => {
    setFormData(prev => ({
      ...prev,
      skills: prev.skills.filter(s => s !== skillToRemove)
    }));
  };

  const handleReset = () => {
    if (initialData) {
      setFormData({ ...initialData });
      setSelectedImage(null);
      setImagePreview(initialData.profile_image_url || null);
    }
  };

  const handleSave = async () => {
    if (!userId) {
      alert("User ID not found. Please log in again.");
      return;
    }

    if (!formData.fullname.trim()) {
      alert("Full Name is required.");
      return;
    }

    setLoading(true);
    setStatusMessage(null);

    try {
      let currentImageUrl = formData.profile_image_url;

      // Upload image if selected
      if (selectedImage) {
        const uploadResponse = await profileService.uploadProfileImage(userRole, userId, selectedImage);
        currentImageUrl = uploadResponse.data.image_url;
        setSelectedImage(null);
      }

      // Prepare payload tailored for role
      let updatePayload: any = {
        fullname: formData.fullname.trim(),
        email: formData.email.trim(),
        phone: formData.phone.trim(),
        location: formData.location.trim(),
        bio: formData.bio.trim(),
        profile_image_url: currentImageUrl
      };

      if (userRole === 'CANDIDATE') {
        updatePayload = {
          ...updatePayload,
          address: formData.address.trim(),
          current_job_title: formData.current_job_title.trim(),
          current_company: formData.current_company.trim(),
          highest_degree: formData.highest_degree.trim(),
          university: formData.university.trim(),
          experience_years: parseInt(String(formData.experience_years), 10) || 0,
          skills: formData.skills
        };
      } else if (userRole === 'HR') {
        updatePayload = {
          ...updatePayload,
          company_name: (formData.company_name || formData.current_company).trim() || 'Mariwasa Siam Ceramics, Inc.',
          department: formData.department.trim(),
          position: (formData.position || formData.current_job_title).trim()
        };
      } else if (userRole === 'ADMIN') {
        updatePayload = {
          ...updatePayload,
          managed_region: formData.managed_region.trim(),
          department: formData.department.trim(),
          position: (formData.position || formData.current_job_title).trim(),
          governance_scope: (formData.governance_scope || '').trim()
        };
      }

      const response = await profileService.updateProfile(userRole, userId, updatePayload);
      const updatedData = response.data;

      const refreshed: AccountFormData = {
        ...formData,
        ...updatedData,
        current_job_title: updatedData.current_job_title || updatedData.position || formData.current_job_title,
        current_company: updatedData.current_company || updatedData.company_name || formData.current_company,
        position: updatedData.position || formData.position,
        department: updatedData.department || formData.department,
        managed_region: updatedData.managed_region || formData.managed_region,
        governance_scope: updatedData.governance_scope || formData.governance_scope,
        company_name: updatedData.company_name || formData.company_name,
        profile_image_url: updatedData.profile_image_url || currentImageUrl
      };

      setFormData(refreshed);
      setInitialData(refreshed);

      if (refreshed.profile_image_url) {
        dispatch(updateProfileImage(refreshed.profile_image_url));
        localStorage.setItem('profile_image_url', refreshed.profile_image_url);
      }
      if (refreshed.fullname) {
        localStorage.setItem('fullname', refreshed.fullname);
      }
      if (refreshed.email) {
        localStorage.setItem('saved_email', refreshed.email);
      }

      setStatusMessage({
        type: 'success',
        text: 'Profile details successfully updated!'
      });
    } catch (err: any) {
      console.error("Failed to update profile:", err);
      const errDetail = err.response?.data?.detail || "Failed to update profile. Please check the fields and try again.";
      setStatusMessage({
        type: 'error',
        text: errDetail
      });
    } finally {
      setLoading(false);
    }
  };

  const handlePasswordChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setPasswordData(prev => ({ ...prev, [name]: value }));
  };

  // Change existing password (requires Current Password)
  const handleUpdatePassword = async () => {
    if (!passwordData.currentPassword || !passwordData.newPassword || !passwordData.confirmPassword) {
      setStatusMessage({
        type: 'error',
        text: "All password fields are required to change your existing password."
      });
      return;
    }
    if (passwordData.newPassword !== passwordData.confirmPassword) {
      setStatusMessage({
        type: 'error',
        text: "New password and confirm password do not match."
      });
      return;
    }
    if (passwordData.newPassword.length < 8) {
      setStatusMessage({
        type: 'error',
        text: "New password must be at least 8 characters long."
      });
      return;
    }

    setPasswordLoading(true);
    setStatusMessage(null);

    try {
      await authService.changePassword(passwordData.currentPassword, passwordData.newPassword);
      setStatusMessage({
        type: 'success',
        text: "Password successfully updated! Use your new password on your next login."
      });
      setPasswordData({ currentPassword: '', newPassword: '', confirmPassword: '' });
      fetchSecurityStatus();
    } catch (err: any) {
      console.error("Failed to update password:", err);
      const errorMessage = err.response?.data?.detail || "Failed to update password. Please check your current password.";
      setStatusMessage({
        type: 'error',
        text: errorMessage
      });
    } finally {
      setPasswordLoading(false);
    }
  };

  // Set initial or direct account password (no current password needed)
  const handleSetPassword = async () => {
    if (!passwordData.newPassword || !passwordData.confirmPassword) {
      setStatusMessage({
        type: 'error',
        text: "Please enter and confirm your new password."
      });
      return;
    }
    if (passwordData.newPassword !== passwordData.confirmPassword) {
      setStatusMessage({
        type: 'error',
        text: "New password and confirm password do not match."
      });
      return;
    }
    if (passwordData.newPassword.length < 8) {
      setStatusMessage({
        type: 'error',
        text: "Password must be at least 8 characters long."
      });
      return;
    }

    setPasswordLoading(true);
    setStatusMessage(null);

    try {
      await authService.setPassword(passwordData.newPassword);
      setStatusMessage({
        type: 'success',
        text: "Account password established successfully! You can now log in using this password."
      });
      setPasswordData({ currentPassword: '', newPassword: '', confirmPassword: '' });
      fetchSecurityStatus();
    } catch (err: any) {
      console.error("Failed to establish password:", err);
      const errorMessage = err.response?.data?.detail || "Failed to establish password. Please try again.";
      setStatusMessage({
        type: 'error',
        text: errorMessage
      });
    } finally {
      setPasswordLoading(false);
    }
  };

  const handleConnectGoogle = () => {
    const clientOrigin = typeof window !== 'undefined' ? window.location.origin : '';
    const flowRole = userRole.toLowerCase();
    const userIdParam = userId ? `&user_id=${encodeURIComponent(userId)}` : '';
    window.location.href = `${API_BASE_URL}/auth/google/login?origin=${encodeURIComponent(clientOrigin)}&flow=link_account${userIdParam}&role=${flowRole}`;
  };

  const handleDisconnectGoogle = async () => {
    const confirmed = window.confirm(
      "Are you sure you want to disconnect your Google account? You will need to use your email and password to log in."
    );
    if (!confirmed) return;

    setGoogleLoading(true);
    setStatusMessage(null);
    try {
      await authService.disconnectGoogle(userId);
      setSecurityStatus(prev => ({
        ...prev,
        is_google_linked: false,
        google_email: null,
        has_calendar_sync: false
      }));
      setStatusMessage({
        type: 'success',
        text: 'Google account disconnected successfully.'
      });
    } catch (err) {
      console.error("Failed to disconnect Google account:", err);
      setStatusMessage({
        type: 'error',
        text: 'Failed to disconnect Google account. Please try again.'
      });
    } finally {
      setGoogleLoading(false);
    }
  };

  const clientSession = getDeviceAndBrowser();
  const profileViewPath = userRole === 'ADMIN' ? '/admin/profile' : userRole === 'HR' ? '/hr/profile' : '/candidate/profile';

  const TABS: Array<{ id: 'profile' | 'security' | 'notifications'; label: string; icon: React.ReactNode }> = [
    { id: 'profile', label: 'Profile Details', icon: <User size={17} /> },
    { id: 'security', label: 'Password & Google Sign-In', icon: <Lock size={17} /> },
    { id: 'notifications', label: 'Notifications', icon: <Bell size={17} /> },
  ];

  return (
    <div className="bg-[#F8FAFC] text-slate-900 antialiased min-h-screen font-['Inter',_sans-serif] flex flex-col">
      <Helmet>
        <title>Mariwasa - {userRole.charAt(0) + userRole.slice(1).toLowerCase()} Settings</title>
      </Helmet>

      <Header />

      <div className="flex flex-1">
        <Sidebar />
        <main className="max-w-[1400px] mx-auto px-3.5 sm:px-6 md:px-8 py-5 sm:py-6 md:py-8 w-full flex-grow">

          {/* Page Header */}
          <div className="mb-5 sm:mb-8 animate-in fade-in slide-in-from-top-4 duration-700">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-2 sm:mb-3">
              <div className="flex items-center gap-2 bg-[#D10043]/5 text-[#D10043] px-2.5 sm:px-3 py-1 rounded-md text-[10px] font-black uppercase tracking-[0.2em] border border-[#D10043]/10">
                <Zap size={12} className="animate-pulse" />
                {userRole === 'ADMIN' ? 'Admin' : userRole === 'HR' ? 'HR Staff' : 'Candidate'} Account
              </div>
              <button
                onClick={() => navigate(profileViewPath)}
                className="inline-flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-slate-500 hover:text-[#D10043] transition-colors cursor-pointer"
              >
                <ArrowLeft size={14} /> View My Profile
              </button>
            </div>
            <h2 className="text-2xl sm:text-3xl md:text-4xl font-black tracking-tight text-slate-900 leading-tight">
              {userRole === 'HR' ? 'HR Staff' : userRole === 'ADMIN' ? 'Admin' : 'Candidate'} <span className="text-[#D10043]">Settings</span>
            </h2>
            <p className="text-slate-400 font-bold text-xs sm:text-sm mt-1 sm:mt-1.5 uppercase tracking-wider">
              Update your personal details, password, Google sign-in, and notification preferences.
            </p>
          </div>

          {/* Status Message Banner */}
          {statusMessage && (
            <div
              className={`mb-5 sm:mb-7 p-3.5 sm:p-4 rounded-xl sm:rounded-2xl flex items-center justify-between gap-3 text-xs sm:text-sm font-semibold transition-all shadow-sm ${
                statusMessage.type === 'success'
                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                  : 'bg-red-50 text-red-800 border border-red-200'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                {statusMessage.type === 'success' ? (
                  <Check size={18} className="text-emerald-600 shrink-0" />
                ) : (
                  <Info size={18} className="text-red-600 shrink-0" />
                )}
                <span className="truncate">{statusMessage.text}</span>
              </div>
              <button
                onClick={() => setStatusMessage(null)}
                className="text-slate-400 hover:text-slate-700 p-1 rounded-lg transition-colors shrink-0 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>
          )}

          {/* Mobile Profile Summary & Horizontal Scrollable Tabs (Visible on < lg screens) */}
          <div className="lg:hidden w-full mb-5 space-y-3">
            <div className="bg-white border border-slate-100 rounded-2xl p-3 sm:p-4 shadow-sm flex items-center justify-between">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl bg-slate-50 border border-slate-200 overflow-hidden flex items-center justify-center shrink-0">
                  {imagePreview ? (
                    <img
                      src={imagePreview}
                      alt="Profile"
                      className="w-full h-full object-cover"
                      onError={(e) => {
                        (e.target as HTMLImageElement).style.display = 'none';
                        const next = (e.target as HTMLImageElement).nextSibling as HTMLElement;
                        if (next) next.style.display = 'flex';
                      }}
                    />
                  ) : null}
                  <div className={`items-center justify-center w-full h-full ${imagePreview ? 'hidden' : 'flex'}`}>
                    {userRole === 'CANDIDATE' ? <User size={20} className="text-slate-400" /> : <Shield size={20} className="text-slate-400" />}
                  </div>
                </div>
                <div className="min-w-0">
                  <h3 className="text-xs sm:text-sm font-black text-slate-900 truncate">
                    {formData.fullname || 'Your Name'}
                  </h3>
                  <p className="text-[10px] font-black text-[#D10043] uppercase tracking-wider">
                    {userRole} • Active
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 bg-emerald-50 text-emerald-700 px-2.5 py-1 rounded-full text-[9px] font-black uppercase tracking-wider shrink-0 border border-emerald-200">
                <div className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                <span>Online</span>
              </div>
            </div>

            {/* Horizontal Tabs for Mobile */}
            <div className="flex overflow-x-auto no-scrollbar gap-2 pb-1">
              {TABS.map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => {
                    setActiveTab(tab.id);
                    setStatusMessage(null);
                  }}
                  className={`flex items-center gap-2 px-3.5 sm:px-4 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider shrink-0 transition-all cursor-pointer ${
                    activeTab === tab.id
                      ? 'bg-slate-900 text-white shadow-md'
                      : 'bg-white text-slate-600 border border-slate-100 hover:bg-slate-50'
                  }`}
                >
                  <div className={activeTab === tab.id ? 'text-[#D10043]' : 'text-slate-400'}>
                    {tab.icon}
                  </div>
                  <span>{tab.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col lg:flex-row gap-5 lg:gap-8">

            {/* Desktop Left Sidebar Navigation Card (Visible on lg+ screens) */}
            <div className="hidden lg:block w-72 xl:w-80 shrink-0 animate-in fade-in slide-in-from-left-6 duration-700">
              <div className="bg-white border border-slate-100 rounded-3xl p-6 shadow-xl shadow-slate-200/40 sticky top-28">
                <div className="flex flex-col items-center mb-6 pb-6 border-b border-slate-50">
                  <div className="w-20 h-20 xl:w-24 xl:h-24 rounded-2xl xl:rounded-3xl bg-slate-50 border-4 border-white shadow-lg overflow-hidden mb-3.5 flex items-center justify-center text-slate-200 relative">
                    {imagePreview ? (
                      <img
                        src={imagePreview}
                        alt="Profile"
                        className="w-full h-full object-cover"
                        onError={(e) => {
                          (e.target as HTMLImageElement).style.display = 'none';
                          const next = (e.target as HTMLImageElement).nextSibling as HTMLElement;
                          if (next) next.style.display = 'flex';
                        }}
                      />
                    ) : null}
                    <div className={`items-center justify-center w-full h-full ${imagePreview ? 'hidden' : 'flex'}`}>
                      {userRole === 'CANDIDATE' ? <User size={36} /> : <Shield size={36} />}
                    </div>
                  </div>
                  <h3 className="text-sm font-black text-slate-900 truncate w-full text-center px-2">
                    {formData.fullname || 'Your Name'}
                  </h3>
                  <p className="text-[10px] font-black text-[#D10043] uppercase tracking-[0.2em] mt-1">
                    {userRole} Account
                  </p>
                </div>

                <div className="space-y-1.5">
                  {TABS.map((tab) => (
                    <button
                      key={tab.id}
                      onClick={() => {
                        setActiveTab(tab.id);
                        setStatusMessage(null);
                      }}
                      className={`w-full flex items-center gap-3.5 px-4 xl:px-5 py-3.5 rounded-2xl transition-all duration-200 group cursor-pointer ${
                        activeTab === tab.id
                          ? 'bg-slate-900 text-white shadow-md'
                          : 'bg-transparent text-slate-500 hover:bg-slate-50 hover:text-slate-900'
                      }`}
                    >
                      <div className={`${activeTab === tab.id ? 'text-[#D10043]' : 'text-slate-400 group-hover:text-slate-600'} transition-colors`}>
                        {tab.icon}
                      </div>
                      <span className="text-xs font-black uppercase tracking-wider">{tab.label}</span>
                      {activeTab === tab.id && <ChevronRight size={14} className="ml-auto text-[#D10043]" />}
                    </button>
                  ))}
                </div>

                <div className="mt-8 pt-6 border-t border-slate-50 px-2 text-center">
                  <p className="text-[10px] font-black text-slate-400 uppercase tracking-wider">Signed in as</p>
                  <p className="text-xs font-black text-slate-900 truncate mt-0.5">
                    {formData.email || userEmail}
                  </p>
                  <div className="mt-3 flex items-center justify-center gap-1.5">
                    <div className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                    <span className="text-[9px] font-black text-slate-400 uppercase tracking-wider">
                      Signed In
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Right Content Area */}
            <div className="flex-grow min-w-0 animate-in fade-in slide-in-from-right-6 duration-700">

              {/* TAB 1: IDENTITY & PROFILE */}
              {activeTab === 'profile' && (
                <div className="space-y-6 sm:space-y-8">
                  <div className="bg-white border border-slate-100 rounded-2xl sm:rounded-3xl p-5 sm:p-7 md:p-8 shadow-xl shadow-slate-200/40">
                    <h3 className="text-base sm:text-lg font-black text-slate-900 tracking-tight mb-5 sm:mb-7 flex items-center gap-2.5">
                      {userRole === 'CANDIDATE' ? <User size={20} className="text-[#D10043]" /> : <Building2 size={20} className="text-[#D10043]" />}
                      {userRole === 'CANDIDATE' ? 'Candidate Profile & Professional Details' : userRole === 'HR' ? 'HR Staff Profile & Department' : 'Admin Profile & Role Details'}
                    </h3>

                    <div className="space-y-5 sm:space-y-8">
                      {/* Avatar Upload */}
                      <div className="flex flex-col sm:flex-row items-center gap-4 sm:gap-6 pb-5 sm:pb-8 border-b border-slate-50 text-center sm:text-left">
                        <div className="relative group shrink-0">
                          <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-2xl sm:rounded-3xl bg-slate-50 border-4 border-white shadow-lg overflow-hidden flex items-center justify-center text-slate-200 mx-auto">
                            {imagePreview ? (
                              <img
                                src={imagePreview}
                                alt="Profile Preview"
                                className="w-full h-full object-cover"
                                onError={(e) => {
                                  (e.target as HTMLImageElement).style.display = 'none';
                                  const next = (e.target as HTMLImageElement).nextSibling as HTMLElement;
                                  if (next) next.style.display = 'flex';
                                }}
                              />
                            ) : null}
                            <div className={`items-center justify-center w-full h-full ${imagePreview ? 'hidden' : 'flex'}`}>
                              <User size={36} className="text-slate-300" />
                            </div>
                          </div>
                          <label className="absolute -bottom-1 -right-1 p-2 sm:p-2.5 bg-slate-900 text-white rounded-xl shadow-lg hover:bg-[#D10043] transition-colors cursor-pointer">
                            <Camera size={14} />
                            <input type="file" className="hidden" accept="image/*" onChange={handleImageChange} />
                          </label>
                        </div>
                        <div className="text-center sm:text-left min-w-0">
                          <h4 className="text-sm sm:text-base font-black text-slate-900 mb-0.5">
                            Profile Photo
                          </h4>
                          <p className="text-[11px] sm:text-xs text-slate-400 font-bold uppercase tracking-wider leading-relaxed mb-2.5">
                            JPG, PNG or GIF (Max file size: 2MB).
                          </p>
                          {selectedImage && (
                            <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-pink-50 border border-pink-200 rounded-lg text-[10px] text-[#D10043] font-black uppercase tracking-wider animate-pulse">
                              <Sparkles size={12} /> New photo selected. Save Changes to apply.
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Profile Inputs Grid */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
                        {/* Full Name */}
                        <div className="space-y-1.5 sm:space-y-2">
                          <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider ml-1">
                            Full Name <span className="text-[#D10043]">*</span>
                          </label>
                          <input
                            type="text"
                            name="fullname"
                            value={formData.fullname}
                            onChange={handleInputChange}
                            placeholder="Enter your full name"
                            className="w-full px-4 py-3 bg-slate-50 border border-slate-100 rounded-xl text-xs sm:text-sm font-bold text-slate-900 focus:outline-none focus:ring-4 focus:ring-[#D10043]/10 focus:border-[#D10043] transition-all"
                          />
                        </div>

                        {/* Email Address */}
                        <div className="space-y-1.5 sm:space-y-2">
                          <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider ml-1">
                            Email Address <span className="text-[#D10043]">*</span>
                          </label>
                          <input
                            type="email"
                            name="email"
                            value={formData.email}
                            onChange={handleInputChange}
                            placeholder="user@example.com"
                            className="w-full px-4 py-3 bg-slate-50 border border-slate-100 rounded-xl text-xs sm:text-sm font-bold text-slate-900 focus:outline-none focus:ring-4 focus:ring-[#D10043]/10 focus:border-[#D10043] transition-all"
                          />
                        </div>

                        {/* Phone Number */}
                        <div className="space-y-1.5 sm:space-y-2">
                          <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider ml-1">
                            Phone Number
                          </label>
                          <input
                            type="tel"
                            name="phone"
                            value={formData.phone}
                            onChange={handleInputChange}
                            placeholder="+63 912 345 6789"
                            className="w-full px-4 py-3 bg-slate-50 border border-slate-100 rounded-xl text-xs sm:text-sm font-bold text-slate-900 focus:outline-none focus:ring-4 focus:ring-[#D10043]/10 focus:border-[#D10043] transition-all"
                          />
                        </div>

                        {/* Location */}
                        <div className="space-y-1.5 sm:space-y-2">
                          <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider ml-1">
                            City / Province
                          </label>
                          <input
                            type="text"
                            name="location"
                            value={formData.location}
                            onChange={handleInputChange}
                            placeholder="e.g. Sto. Tomas, Batangas"
                            className="w-full px-4 py-3 bg-slate-50 border border-slate-100 rounded-xl text-xs sm:text-sm font-bold text-slate-900 focus:outline-none focus:ring-4 focus:ring-[#D10043]/10 focus:border-[#D10043] transition-all"
                          />
                        </div>

                        {/* Complete Address (Candidate) */}
                        {userRole === 'CANDIDATE' && (
                          <div className="space-y-1.5 sm:space-y-2 sm:col-span-2">
                            <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider ml-1">
                              Complete Address
                            </label>
                            <input
                              type="text"
                              name="address"
                              value={formData.address}
                              onChange={handleInputChange}
                              placeholder="House/Unit No., Street, Barangay, City/Municipality, Province"
                              className="w-full px-4 py-3 bg-slate-50 border border-slate-100 rounded-xl text-xs sm:text-sm font-bold text-slate-900 focus:outline-none focus:ring-4 focus:ring-[#D10043]/10 focus:border-[#D10043] transition-all"
                            />
                          </div>
                        )}

                        {/* ROLE-SPECIFIC FIELDS: CANDIDATE */}
                        {userRole === 'CANDIDATE' && (
                          <>
                            <div className="space-y-1.5 sm:space-y-2">
                              <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider ml-1">
                                Professional Title / Desired Role
                              </label>
                              <input
                                type="text"
                                name="current_job_title"
                                value={formData.current_job_title}
                                onChange={handleInputChange}
                                placeholder="e.g. Production Supervisor, Frontend Engineer"
                                className="w-full px-4 py-3 bg-slate-50 border border-slate-100 rounded-xl text-xs sm:text-sm font-bold text-slate-900 focus:outline-none focus:ring-4 focus:ring-[#D10043]/10 focus:border-[#D10043] transition-all"
                              />
                            </div>

                            <div className="space-y-1.5 sm:space-y-2">
                              <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider ml-1">
                                Current / Previous Employer
                              </label>
                              <input
                                type="text"
                                name="current_company"
                                value={formData.current_company}
                                onChange={handleInputChange}
                                placeholder="e.g. Tech Solutions Inc."
                                className="w-full px-4 py-3 bg-slate-50 border border-slate-100 rounded-xl text-xs sm:text-sm font-bold text-slate-900 focus:outline-none focus:ring-4 focus:ring-[#D10043]/10 focus:border-[#D10043] transition-all"
                              />
                            </div>

                            <div className="space-y-1.5 sm:space-y-2">
                              <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider ml-1">
                                Years of Experience
                              </label>
                              <input
                                type="number"
                                name="experience_years"
                                min="0"
                                max="50"
                                value={formData.experience_years}
                                onChange={handleInputChange}
                                placeholder="0"
                                className="w-full px-4 py-3 bg-slate-50 border border-slate-100 rounded-xl text-xs sm:text-sm font-bold text-slate-900 focus:outline-none focus:ring-4 focus:ring-[#D10043]/10 focus:border-[#D10043] transition-all"
                              />
                            </div>

                            <div className="space-y-1.5 sm:space-y-2">
                              <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider ml-1">
                                Highest Educational Degree
                              </label>
                              <input
                                type="text"
                                name="highest_degree"
                                value={formData.highest_degree}
                                onChange={handleInputChange}
                                placeholder="e.g. BS in Ceramic Engineering, Computer Science"
                                className="w-full px-4 py-3 bg-slate-50 border border-slate-100 rounded-xl text-xs sm:text-sm font-bold text-slate-900 focus:outline-none focus:ring-4 focus:ring-[#D10043]/10 focus:border-[#D10043] transition-all"
                              />
                            </div>

                            <div className="space-y-1.5 sm:space-y-2 md:col-span-2">
                              <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider ml-1">
                                University / College Attended
                              </label>
                              <input
                                type="text"
                                name="university"
                                value={formData.university}
                                onChange={handleInputChange}
                                placeholder="e.g. University of the Philippines"
                                className="w-full px-4 py-3 bg-slate-50 border border-slate-100 rounded-xl text-xs sm:text-sm font-bold text-slate-900 focus:outline-none focus:ring-4 focus:ring-[#D10043]/10 focus:border-[#D10043] transition-all"
                              />
                            </div>

                            {/* Skills Interactive Manager */}
                            <div className="col-span-full space-y-2.5 pt-1">
                              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                                <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider ml-1 flex items-center gap-1.5">
                                  <Sparkles size={14} className="text-[#D10043]" />
                                  Core Skills & Technologies ({formData.skills.length})
                                </label>
                                <span className="text-[10px] font-bold text-slate-400">
                                  Press Enter to add skill
                                </span>
                              </div>

                              <div className="flex flex-col sm:flex-row gap-2">
                                <input
                                  type="text"
                                  value={newSkillInput}
                                  onChange={(e) => setNewSkillInput(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.preventDefault();
                                      handleAddSkill();
                                    }
                                  }}
                                  placeholder="Type a skill (e.g. CAD, Lean Manufacturing, Python)..."
                                  className="flex-grow px-4 py-3 bg-slate-50 border border-slate-100 rounded-xl text-xs sm:text-sm font-bold text-slate-900 focus:outline-none focus:ring-4 focus:ring-[#D10043]/10 focus:border-[#D10043] transition-all"
                                />
                                <button
                                  type="button"
                                  onClick={() => handleAddSkill()}
                                  className="px-5 py-3 bg-slate-900 hover:bg-[#D10043] text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center justify-center gap-1.5 shrink-0 min-h-[44px] cursor-pointer"
                                >
                                  <Plus size={15} /> Add
                                </button>
                              </div>

                              {/* Skills chips */}
                              <div className="flex flex-wrap gap-1.5 min-h-[40px] p-2.5 sm:p-3 bg-slate-50/70 rounded-xl border border-slate-100">
                                {formData.skills.length === 0 ? (
                                  <p className="text-xs text-slate-400 italic py-1">
                                    No skills added yet. Add your key skills above to improve job matching accuracy.
                                  </p>
                                ) : (
                                  formData.skills.map((skill, index) => (
                                    <span
                                      key={index}
                                      className="inline-flex items-center gap-1.5 px-3 py-1 bg-white border border-slate-200 rounded-lg text-xs font-bold text-slate-800 shadow-xs"
                                    >
                                      <span>{skill}</span>
                                      <button
                                        type="button"
                                        onClick={() => handleRemoveSkill(skill)}
                                        className="text-slate-400 hover:text-[#D10043] transition-colors p-0.5 cursor-pointer"
                                      >
                                        <X size={13} />
                                      </button>
                                    </span>
                                  ))
                                )}
                              </div>

                              {/* Quick Suggestions */}
                              <div className="pt-1">
                                <p className="text-[10px] font-black text-slate-400 uppercase tracking-wider mb-1.5">
                                  Quick Suggestions:
                                </p>
                                <div className="flex flex-wrap gap-1.5">
                                  {POPULAR_SKILLS.filter(s => !formData.skills.includes(s)).slice(0, 8).map((s) => (
                                    <button
                                      key={s}
                                      type="button"
                                      onClick={() => handleAddSkill(s)}
                                      className="text-[10px] sm:text-[11px] font-bold px-2.5 py-1 bg-white hover:bg-[#D10043] hover:text-white text-slate-600 rounded-lg border border-slate-200 transition-all cursor-pointer"
                                    >
                                      + {s}
                                    </button>
                                  ))}
                                </div>
                              </div>
                            </div>
                          </>
                        )}

                        {/* ROLE-SPECIFIC FIELDS: HR */}
                        {userRole === 'HR' && (
                          <>
                            <div className="space-y-1.5 sm:space-y-2">
                              <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider ml-1">
                                Position / Title
                              </label>
                              <input
                                type="text"
                                name="position"
                                value={formData.position}
                                onChange={handleInputChange}
                                placeholder="e.g. Talent Acquisition Officer"
                                className="w-full px-4 py-3 bg-slate-50 border border-slate-100 rounded-xl text-xs sm:text-sm font-bold text-slate-900 focus:outline-none focus:ring-4 focus:ring-[#D10043]/10 focus:border-[#D10043] transition-all"
                              />
                            </div>

                            <div className="space-y-1.5 sm:space-y-2">
                              <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider ml-1">
                                Company Name
                              </label>
                              <input
                                type="text"
                                name="company_name"
                                value={formData.company_name}
                                onChange={handleInputChange}
                                placeholder="Mariwasa Siam Ceramics, Inc."
                                className="w-full px-4 py-3 bg-slate-50 border border-slate-100 rounded-xl text-xs sm:text-sm font-bold text-slate-900 focus:outline-none focus:ring-4 focus:ring-[#D10043]/10 focus:border-[#D10043] transition-all"
                              />
                            </div>

                            <div className="space-y-1.5 sm:space-y-2 md:col-span-2">
                              <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider ml-1">
                                Department / Division
                              </label>
                              <input
                                type="text"
                                name="department"
                                value={formData.department}
                                onChange={handleInputChange}
                                placeholder="e.g. Human Resources & Talent Management"
                                className="w-full px-4 py-3 bg-slate-50 border border-slate-100 rounded-xl text-xs sm:text-sm font-bold text-slate-900 focus:outline-none focus:ring-4 focus:ring-[#D10043]/10 focus:border-[#D10043] transition-all"
                              />
                            </div>
                          </>
                        )}

                        {/* ROLE-SPECIFIC FIELDS: ADMIN */}
                        {userRole === 'ADMIN' && (
                          <>
                            {/* System Role Title / Designation */}
                            <div className="space-y-1.5 sm:space-y-2">
                              <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider ml-1">
                                Job Title / Position
                              </label>
                              <input
                                type="text"
                                name="position"
                                value={formData.position || formData.current_job_title}
                                onChange={(e) => setFormData({ ...formData, position: e.target.value, current_job_title: e.target.value })}
                                placeholder="e.g. Company Administrator / Operations Head"
                                className="w-full px-4 py-3 bg-slate-50 border border-slate-100 rounded-xl text-xs sm:text-sm font-bold text-slate-900 focus:outline-none focus:ring-4 focus:ring-[#D10043]/10 focus:border-[#D10043] transition-all"
                              />
                            </div>

                            {/* Administrative Department */}
                            <div className="space-y-1.5 sm:space-y-2">
                              <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider ml-1">
                                Department
                              </label>
                              <input
                                type="text"
                                name="department"
                                value={formData.department}
                                onChange={handleInputChange}
                                placeholder="e.g. Human Resources & Administration"
                                className="w-full px-4 py-3 bg-slate-50 border border-slate-100 rounded-xl text-xs sm:text-sm font-bold text-slate-900 focus:outline-none focus:ring-4 focus:ring-[#D10043]/10 focus:border-[#D10043] transition-all"
                              />
                            </div>

                            {/* Managed Region / Facility */}
                            <div className="space-y-1.5 sm:space-y-2">
                              <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider ml-1">
                                Office / Plant Location
                              </label>
                              <input
                                type="text"
                                name="managed_region"
                                value={formData.managed_region}
                                onChange={handleInputChange}
                                placeholder="e.g. Sto. Tomas Plant & Head Office, Batangas"
                                className="w-full px-4 py-3 bg-slate-50 border border-slate-100 rounded-xl text-xs sm:text-sm font-bold text-slate-900 focus:outline-none focus:ring-4 focus:ring-[#D10043]/10 focus:border-[#D10043] transition-all"
                              />
                            </div>

                            {/* Governance Domain */}
                            <div className="space-y-1.5 sm:space-y-2">
                              <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider ml-1">
                                Primary Responsibility
                              </label>
                              <div className="relative">
                                <select
                                  name="governance_scope"
                                  value={formData.governance_scope || "All Admin Areas"}
                                  onChange={handleInputChange}
                                  className="w-full px-4 py-3 bg-slate-50 border border-slate-100 rounded-xl text-xs sm:text-sm font-bold text-slate-900 focus:outline-none focus:ring-4 focus:ring-[#D10043]/10 focus:border-[#D10043] transition-all appearance-none cursor-pointer"
                                >
                                  <option value="All Admin Areas">All Admin Areas</option>
                                  <option value="Job Scoring & Qualification Settings">Job Scoring & Qualification Settings</option>
                                  <option value="Staff & Candidate Accounts">Staff & Candidate Accounts</option>
                                  <option value="Job Postings & Hiring">Job Postings & Hiring</option>
                                  <option value="Reports & Activity History">Reports & Activity History</option>
                                </select>
                                <ChevronRight className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 rotate-90 pointer-events-none" size={16} />
                              </div>
                            </div>
                          </>
                        )}

                        {/* Bio / Operational Summary */}
                        <div className="col-span-full space-y-1.5 sm:space-y-2">
                          <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider ml-1">
                            {userRole === 'CANDIDATE' ? 'Professional Bio & Career Objective' : userRole === 'HR' ? 'Role Focus & Responsibilities' : 'Role Summary & Notes'}
                          </label>
                          <textarea
                            rows={3}
                            name="bio"
                            value={formData.bio}
                            onChange={handleInputChange}
                            placeholder={
                              userRole === 'CANDIDATE'
                                ? "Describe your background, technical expertise, and career aspirations..."
                                : userRole === 'HR'
                                ? "Describe your recruitment focus, department initiatives, and team oversight..."
                                : "Describe your main duties, departments you oversee, or brief role notes..."
                            }
                            className="w-full px-4 py-3 bg-slate-50 border border-slate-100 rounded-xl text-xs sm:text-sm font-medium text-slate-900 focus:outline-none focus:ring-4 focus:ring-[#D10043]/10 focus:border-[#D10043] transition-all resize-none"
                          />
                        </div>
                      </div>

                      {/* Action Buttons */}
                      <div className="flex flex-col-reverse sm:flex-row justify-end gap-2.5 pt-4 border-t border-slate-50">
                        <button
                          type="button"
                          onClick={handleReset}
                          className="w-full sm:w-auto px-6 py-3 bg-slate-50 text-slate-500 rounded-xl text-xs font-black uppercase tracking-wider hover:bg-slate-100 transition-all text-center min-h-[44px] cursor-pointer"
                        >
                          Reset
                        </button>
                        <button
                          type="button"
                          onClick={handleSave}
                          disabled={loading}
                          className="w-full sm:w-auto px-7 py-3 bg-[#D10043] text-white rounded-xl text-xs font-black uppercase tracking-wider hover:bg-slate-900 transition-all shadow-md flex items-center justify-center gap-2 disabled:opacity-50 min-h-[44px] cursor-pointer"
                        >
                          <Save size={15} /> {loading ? 'Saving Changes...' : 'Save Changes'}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 2: SECURITY & CREDENTIALS */}
              {activeTab === 'security' && (
                <div className="space-y-6 sm:space-y-8">

                  {/* GOOGLE ACCOUNT INTEGRATION CARD */}
                  <div className="bg-white border border-slate-100 rounded-2xl sm:rounded-3xl p-5 sm:p-7 md:p-8 shadow-xl shadow-slate-200/40">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5 sm:mb-7">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-slate-50 flex items-center justify-center border border-slate-100 shadow-xs shrink-0">
                          {/* Official Google 'G' icon */}
                          <svg className="w-5 h-5" viewBox="0 0 24 24">
                            <path
                              fill="#4285F4"
                              d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                            />
                            <path
                              fill="#34A853"
                              d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                            />
                            <path
                              fill="#FBBC05"
                              d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                            />
                            <path
                              fill="#EA4335"
                              d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                            />
                          </svg>
                        </div>
                        <div>
                          <h3 className="text-base sm:text-lg font-black text-slate-900 tracking-tight leading-tight">
                            Google Account Sign-In
                          </h3>
                          <p className="text-[10px] sm:text-xs text-slate-400 font-bold uppercase tracking-wider mt-0.5">
                            Link your Google account so you can sign in with one click
                          </p>
                        </div>
                      </div>

                      <span
                        className={`text-[10px] font-black uppercase tracking-wider px-3 py-1 rounded-full border w-fit ${
                          securityStatus.is_google_linked
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-slate-50 text-slate-500 border-slate-200'
                        }`}
                      >
                        {securityStatus.is_google_linked ? '● Google Connected' : '○ Not Connected'}
                      </span>
                    </div>

                    <div className="p-4 sm:p-6 bg-slate-50/70 rounded-xl sm:rounded-2xl border border-slate-100 mb-5">
                      {securityStatus.is_google_linked ? (
                        <div className="space-y-3">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                            <div>
                              <p className="text-[10px] font-black text-slate-400 uppercase tracking-wider">
                                Registered Google Account
                              </p>
                              <p className="text-xs sm:text-sm font-black text-slate-900 mt-0.5 truncate">
                                {securityStatus.google_email || formData.email || userEmail}
                              </p>
                            </div>
                            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-emerald-100/70 text-emerald-800 rounded-lg text-xs font-bold w-fit">
                              <Check size={14} className="text-emerald-600" />
                              Google Account Linked
                            </div>
                          </div>

                          <div className="pt-2.5 border-t border-slate-200/60 text-xs text-slate-500 font-medium space-y-1">
                            <p>• This {userRole === 'ADMIN' ? 'Admin' : userRole === 'HR' ? 'HR' : 'Candidate'} account is registered to a Google account for 1-click Google Sign-In.</p>
                            {userRole === 'HR' && (
                              <>
                                {securityStatus.has_calendar_sync ? (
                                  <p>• Google Calendar scheduling integration active for automated interview bookings.</p>
                                ) : (
                                  <p className="text-amber-700 font-semibold">• Google Calendar sync is currently inactive or expired. Click &ldquo;Connect Google Calendar &amp; Forms&rdquo; below to enable live sync.</p>
                                )}
                                {securityStatus.has_forms_sync ? (
                                  <p>• Google Forms API integration active for automated assessment response syncing.</p>
                                ) : (
                                  <p className="text-amber-700 font-semibold">• Google Forms API sync is currently inactive or expired. Click &ldquo;Connect Google Calendar &amp; Forms&rdquo; below to enable live sync.</p>
                                )}
                              </>
                            )}
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-2">
                          <p className="text-xs sm:text-sm font-bold text-slate-800">
                            Your account is not currently linked to a Google account.
                          </p>
                          <p className="text-xs text-slate-500 font-medium leading-relaxed">
                            Connecting your Google account lets you sign in with one click instead of entering your password.
                            {userRole === 'HR' && ' For HR staff, connecting also enables Google Calendar scheduling for candidate interviews.'}
                          </p>
                        </div>
                      )}
                    </div>

                    {/* Google Action Buttons */}
                    <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center justify-end gap-2.5">
                      {securityStatus.is_google_linked ? (
                        <>
                          <button
                            type="button"
                            onClick={handleConnectGoogle}
                            className="w-full sm:w-auto px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center justify-center gap-2 min-h-[44px] cursor-pointer"
                          >
                            <RefreshCw size={14} />{' '}
                            {userRole === 'HR' && (!securityStatus.has_calendar_sync || !securityStatus.has_forms_sync)
                              ? 'Connect Google Calendar & Forms'
                              : 'Reconnect / Switch Account'}
                          </button>
                          <button
                            type="button"
                            onClick={handleDisconnectGoogle}
                            disabled={googleLoading}
                            className="w-full sm:w-auto px-4 py-2.5 bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center justify-center gap-2 disabled:opacity-50 min-h-[44px] cursor-pointer"
                          >
                            <Trash2 size={14} /> {googleLoading ? 'Disconnecting...' : 'Disconnect Google'}
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={handleConnectGoogle}
                          className="w-full sm:w-auto px-6 py-3 bg-slate-900 hover:bg-[#D10043] text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all shadow-md flex items-center justify-center gap-2.5 min-h-[44px] cursor-pointer"
                        >
                          <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24">
                            <path
                              fill="#4285F4"
                              d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                            />
                            <path
                              fill="#34A853"
                              d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                            />
                            <path
                              fill="#FBBC05"
                              d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                            />
                            <path
                              fill="#EA4335"
                              d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                            />
                          </svg>
                          Connect Google Account
                        </button>
                      )}
                    </div>
                  </div>

                  {/* STREAMLINED PASSWORD MANAGEMENT CARD */}
                  <div className="bg-white border border-slate-100 rounded-2xl sm:rounded-3xl p-5 sm:p-7 md:p-8 shadow-xl shadow-slate-200/40">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5 sm:mb-7">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-pink-50 flex items-center justify-center text-[#D10043] border border-pink-100 shadow-xs shrink-0">
                          <KeyRound size={18} />
                        </div>
                        <div>
                          <h3 className="text-base sm:text-lg font-black text-slate-900 tracking-tight leading-tight">
                            Password
                          </h3>
                          <p className="text-[10px] sm:text-xs text-slate-400 font-bold uppercase tracking-wider mt-0.5">
                            {passwordMode === 'change' ? 'Change your current password' : 'Create a password for your account'}
                          </p>
                        </div>
                      </div>

                      {/* Clean Mode Switcher Tabs */}
                      <div className="flex bg-slate-100 p-1 rounded-xl w-fit">
                        <button
                          type="button"
                          onClick={() => {
                            setPasswordMode('change');
                            setStatusMessage(null);
                          }}
                          className={`px-3 py-1.5 rounded-lg text-xs font-black uppercase tracking-wider transition-all cursor-pointer ${
                            passwordMode === 'change' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-800'
                          }`}
                        >
                          Change Password
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setPasswordMode('set');
                            setStatusMessage(null);
                          }}
                          className={`px-3 py-1.5 rounded-lg text-xs font-black uppercase tracking-wider transition-all cursor-pointer ${
                            passwordMode === 'set' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-800'
                          }`}
                        >
                          Set / Establish Password
                        </button>
                      </div>
                    </div>

                    <div className="space-y-4 sm:space-y-6">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">

                        {/* Current Password (ONLY needed in Change mode) */}
                        {passwordMode === 'change' && (
                          <div className="space-y-1.5 sm:space-y-2 md:col-span-2">
                            <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider ml-1">
                              Current Password <span className="text-[#D10043]">*</span>
                            </label>
                            <div className="relative group">
                              <input
                                type={showCurrentPassword ? 'text' : 'password'}
                                name="currentPassword"
                                value={passwordData.currentPassword}
                                onChange={handlePasswordChange}
                                className="w-full px-4 py-3 bg-slate-50 border border-slate-100 rounded-xl text-xs sm:text-sm font-bold text-slate-900 focus:outline-none focus:ring-4 focus:ring-[#D10043]/10 focus:border-[#D10043] transition-all pr-12"
                                placeholder="Enter current password"
                              />
                              <button
                                type="button"
                                onClick={() => setShowCurrentPassword(!showCurrentPassword)}
                                className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 transition-colors p-1 cursor-pointer"
                              >
                                {showCurrentPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                              </button>
                            </div>
                          </div>
                        )}

                        {/* New Password */}
                        <div className="space-y-1.5 sm:space-y-2">
                          <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider ml-1">
                            New Password <span className="text-[#D10043]">*</span>
                          </label>
                          <div className="relative group">
                            <input
                              type={showNewPassword ? 'text' : 'password'}
                              name="newPassword"
                              value={passwordData.newPassword}
                              onChange={handlePasswordChange}
                              className="w-full px-4 py-3 bg-slate-50 border border-slate-100 rounded-xl text-xs sm:text-sm font-bold text-slate-900 focus:outline-none focus:ring-4 focus:ring-[#D10043]/10 focus:border-[#D10043] transition-all pr-12"
                              placeholder="Minimum 8 characters"
                            />
                            <button
                              type="button"
                              onClick={() => setShowNewPassword(!showNewPassword)}
                              className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 transition-colors p-1 cursor-pointer"
                            >
                              {showNewPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                            </button>
                          </div>
                        </div>

                        {/* Confirm New Password */}
                        <div className="space-y-1.5 sm:space-y-2">
                          <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider ml-1">
                            Confirm New Password <span className="text-[#D10043]">*</span>
                          </label>
                          <div className="relative group">
                            <input
                              type={showConfirmPassword ? 'text' : 'password'}
                              name="confirmPassword"
                              value={passwordData.confirmPassword}
                              onChange={handlePasswordChange}
                              className="w-full px-4 py-3 bg-slate-50 border border-slate-100 rounded-xl text-xs sm:text-sm font-bold text-slate-900 focus:outline-none focus:ring-4 focus:ring-[#D10043]/10 focus:border-[#D10043] transition-all pr-12"
                              placeholder="Repeat new password"
                            />
                            <button
                              type="button"
                              onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                              className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 transition-colors p-1 cursor-pointer"
                            >
                              {showConfirmPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                            </button>
                          </div>
                        </div>
                      </div>

                      {/* Password Requirements Hint */}
                      <div className="flex items-center gap-2 text-xs text-slate-500 font-medium bg-slate-50 p-3 rounded-xl border border-slate-100">
                        <Info size={15} className="text-slate-400 shrink-0" />
                        <span>Password must contain at least 8 characters. Must match confirmation.</span>
                      </div>

                      {/* Submit Button */}
                      <div className="flex justify-end pt-3 border-t border-slate-50">
                        <button
                          type="button"
                          onClick={passwordMode === 'change' ? handleUpdatePassword : handleSetPassword}
                          disabled={passwordLoading}
                          className="w-full sm:w-auto px-7 py-3 bg-slate-900 text-white rounded-xl text-xs font-black uppercase tracking-wider hover:bg-[#D10043] transition-all shadow-md flex items-center justify-center gap-2 disabled:opacity-50 min-h-[44px] cursor-pointer"
                        >
                          <ShieldCheck size={15} />{' '}
                          {passwordLoading
                            ? 'Processing...'
                            : passwordMode === 'change'
                            ? 'Update Password'
                            : 'Set New Password'}
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* ACTIVE SESSION & DEVICE CARD */}
                  <div className="bg-white border border-slate-100 rounded-2xl sm:rounded-3xl p-5 sm:p-7 md:p-8 shadow-xl shadow-slate-200/40">
                    <div className="flex items-center gap-3 mb-4 sm:mb-6">
                      <div className="w-10 h-10 rounded-xl bg-emerald-50 flex items-center justify-center text-emerald-600 border border-emerald-100 shadow-xs shrink-0">
                        <Laptop size={18} />
                      </div>
                      <div>
                        <h3 className="text-base sm:text-lg font-black text-slate-900 tracking-tight leading-tight">
                          Current Signed-In Device
                        </h3>
                        <p className="text-[10px] sm:text-xs text-slate-400 font-bold uppercase tracking-wider mt-0.5">
                          Device and browser currently logged into this account
                        </p>
                      </div>
                    </div>

                    <div className="p-4 sm:p-6 rounded-xl sm:rounded-2xl border border-slate-100 bg-slate-50/50 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-11 h-11 bg-white rounded-xl flex items-center justify-center text-slate-600 shadow-xs border border-slate-100 shrink-0">
                          <Laptop size={20} />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h4 className="text-xs sm:text-sm font-black text-slate-900 truncate">
                              {clientSession.device}
                            </h4>
                            <span className="inline-flex items-center gap-1.5 text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-100/70 text-emerald-800 border border-emerald-200">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" /> Active Now
                            </span>
                          </div>
                          <p className="text-[11px] sm:text-xs text-slate-500 font-bold mt-0.5 truncate">
                            {clientSession.browser} • Signed in as {formData.email || userEmail}
                          </p>
                        </div>
                      </div>

                      <div className="text-left sm:text-right shrink-0">
                        <p className="text-[10px] font-black text-slate-400 uppercase tracking-wider">
                          Sign-In Method
                        </p>
                        <p className="text-xs font-black text-slate-700 mt-0.5">
                          Standard Secure Login
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* APPLICANT SELF-SERVICE ACCOUNT DELETION */}
                  {userRole.toUpperCase() === 'CANDIDATE' && (
                    <div className="bg-white border border-rose-200/80 rounded-2xl sm:rounded-3xl p-5 sm:p-7 md:p-8 shadow-xl shadow-rose-100/30">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div className="space-y-1">
                          <h3 className="text-base sm:text-lg font-black text-rose-900 tracking-tight">
                            Delete Account
                          </h3>
                          <p className="text-xs text-slate-600 leading-relaxed max-w-xl">
                            Requesting account deletion immediately deactivates your account, signs you out on all devices, withdraws all active applications, cancels scheduled interviews, and notifies HR. You may reactivate via email OTP before the retention window ends.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setDeleteError(null);
                            setDeletePassword('');
                            setDeleteOtp('');
                            setDeleteOtpSent(false);
                            setShowDeleteAccountModal(true);
                          }}
                          className="px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black uppercase tracking-wider shrink-0 cursor-pointer"
                        >
                          Request Account Deletion
                        </button>
                      </div>
                    </div>
                  )}

                  {showDeleteAccountModal && (
                    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
                      <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4">
                        <h3 className="text-lg font-black text-rose-900">Confirm Account Deletion</h3>
                        <p className="text-xs text-slate-600 leading-relaxed">
                          Confirm using your password or a 6-digit email verification code. All active applications will be set to <strong>Withdrawn by applicant</strong> and scheduled interviews will be cancelled.
                        </p>

                        <div className="flex gap-2 bg-slate-100 p-1 rounded-xl text-xs font-bold">
                          <button
                            type="button"
                            onClick={() => {
                              setDeleteVerifyMethod('password');
                              setDeleteError(null);
                            }}
                            className={`flex-1 py-1.5 rounded-lg cursor-pointer ${deleteVerifyMethod === 'password' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500'}`}
                          >
                            Confirm with Password
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setDeleteVerifyMethod('otp');
                              setDeleteError(null);
                            }}
                            className={`flex-1 py-1.5 rounded-lg cursor-pointer ${deleteVerifyMethod === 'otp' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500'}`}
                          >
                            Confirm with Email OTP
                          </button>
                        </div>

                        {deleteVerifyMethod === 'password' ? (
                          <input
                            type="password"
                            value={deletePassword}
                            onChange={(e) => setDeletePassword(e.target.value)}
                            placeholder="Enter your account password"
                            className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium outline-none focus:border-rose-500"
                          />
                        ) : (
                          <div className="space-y-2">
                            <button
                              type="button"
                              disabled={deleteLoading}
                              onClick={async () => {
                                setDeleteLoading(true);
                                setDeleteError(null);
                                try {
                                  await api.post('/auth/account/request-delete-otp');
                                  setDeleteOtpSent(true);
                                } catch (err: any) {
                                  setDeleteError(err?.response?.data?.detail || 'Failed to send verification code.');
                                } finally {
                                  setDeleteLoading(false);
                                }
                              }}
                              className="w-full py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
                            >
                              {deleteOtpSent ? 'Resend 6-Digit OTP to Email' : 'Send 6-Digit OTP to Email'}
                            </button>
                            <input
                              type="text"
                              maxLength={6}
                              value={deleteOtp}
                              onChange={(e) => setDeleteOtp(e.target.value.replace(/\D/g, ''))}
                              placeholder="Enter 6-digit email OTP"
                              className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-mono font-bold tracking-widest text-center outline-none focus:border-rose-500"
                            />
                          </div>
                        )}

                        <textarea
                          value={deleteReason}
                          onChange={(e) => setDeleteReason(e.target.value)}
                          placeholder="Optional reason..."
                          rows={2}
                          className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-none focus:border-rose-500"
                        />

                        {deleteError && (
                          <p className="text-xs font-semibold text-rose-600 bg-rose-50 border border-rose-200 rounded-xl p-2.5">
                            {deleteError}
                          </p>
                        )}

                        <div className="flex justify-end gap-2 pt-2">
                          <button
                            type="button"
                            onClick={() => setShowDeleteAccountModal(false)}
                            className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={deleteLoading}
                            onClick={async () => {
                              setDeleteLoading(true);
                              setDeleteError(null);
                              try {
                                await api.post('/auth/account/delete', {
                                  password: deleteVerifyMethod === 'password' ? deletePassword : undefined,
                                  otp_code: deleteVerifyMethod === 'otp' ? deleteOtp : undefined,
                                  reason: deleteReason.trim() || undefined,
                                });
                                localStorage.clear();
                                window.location.href = '/login';
                              } catch (err: any) {
                                setDeleteError(err?.response?.data?.detail || 'Could not confirm account deletion.');
                              } finally {
                                setDeleteLoading(false);
                              }
                            }}
                            className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
                          >
                            {deleteLoading ? 'Deactivating...' : 'Confirm & Delete Account'}
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                </div>
              )}

              {/* TAB 3: NOTIFICATIONS */}
              {activeTab === 'notifications' && (
                <div className="space-y-6">
                  <div className="bg-white border border-slate-100 rounded-2xl sm:rounded-3xl p-5 sm:p-7 md:p-8 shadow-xl shadow-slate-200/40">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
                      <h3 className="text-base sm:text-lg font-black text-slate-900 tracking-tight flex items-center gap-2.5">
                        <Bell size={20} className="text-[#D10043]" />
                        System Notification Preferences
                      </h3>
                      <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-100 border border-slate-200 text-slate-700 text-[10px] font-black uppercase tracking-wider w-fit">
                        <Info size={12} className="text-slate-500" />
                        Managed by System
                      </div>
                    </div>

                    <div className="p-3.5 mb-5 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center gap-3 text-slate-700">
                      <Info size={16} className="text-slate-500 shrink-0" />
                      <p className="text-xs font-semibold leading-relaxed">
                        System notifications and alerts are delivered directly to your application dashboard header and registered email address.
                      </p>
                    </div>

                    <div className="space-y-3">
                      {[
                        {
                          title: userRole === 'CANDIDATE' ? "Application Progress & Status Updates" : "Applicant Screening Alerts",
                          desc: userRole === 'CANDIDATE'
                            ? "Get notified when recruiters review or update your submitted job applications."
                            : "Instant notifications when candidates apply or complete screening.",
                          active: true
                        },
                        {
                          title: "Interview Schedules & Calendars",
                          desc: "Real-time alerts for scheduled interviews and calendar meeting bookings.",
                          active: true
                        },
                        {
                          title: "System Alerts & Security Notices",
                          desc: "Security alerts when password changes or logins occur.",
                          active: true
                        }
                      ].map((item, i) => (
                        <div
                          key={i}
                          className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 p-4 bg-slate-50/70 hover:bg-slate-50 rounded-xl transition-all border border-slate-100"
                        >
                          <div>
                            <h4 className="text-xs sm:text-sm font-black text-slate-900 leading-tight">
                              {item.title}
                            </h4>
                            <p className="text-xs text-slate-500 font-medium mt-1 leading-relaxed">
                              {item.desc}
                            </p>
                          </div>
                          <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-full text-[10px] font-black uppercase tracking-wider shrink-0">
                            <Check size={12} /> Active
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

            </div>
          </div>
        </main>
      </div>
    </div>
  );
};

export default AccountSettings;
