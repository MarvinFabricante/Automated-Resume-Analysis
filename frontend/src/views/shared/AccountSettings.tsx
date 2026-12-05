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
  ChevronDown,
  Check,
  Save,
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
  ArrowLeft,
  RotateCcw,
  AlertTriangle,
  Upload,
} from 'lucide-react';
import Header from '../../components/layout/Header';
import Sidebar from '../../components/layout/Sidebar';
import { updateProfileImage } from '../../redux/slices/authSlice';
import { useDispatch, useSelector } from 'react-redux';
import { RootState } from '../../redux/store';
import { useLocation, useNavigate } from '@/utils/navigation';

const POPULAR_SKILLS = [
  'React',
  'JavaScript',
  'TypeScript',
  'Node.js',
  'Python',
  'FastAPI',
  'PostgreSQL',
  'SQL',
  'Docker',
  'Git',
  'Tailwind CSS',
  'HTML5/CSS3',
  'REST APIs',
  'UI/UX Design',
  'Agile',
];

const getDeviceAndBrowser = () => {
  if (typeof window === 'undefined' || !navigator.userAgent) {
    return { device: 'Desktop Computer', browser: 'Web Browser' };
  }
  const ua = navigator.userAgent;
  let browser = 'Web Browser';
  let device = 'Desktop Computer';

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

const INPUT_CLASS =
  'w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#D10043] focus:ring-4 focus:ring-[#D10043]/10 transition-all';

const LABEL_CLASS = 'block text-xs font-semibold text-slate-700';

const AccountSettings: React.FC = () => {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const { user: authEmail, role: authRole } = useSelector(
    (state: RootState) => state.auth
  );

  const [activeTab, setActiveTab] = useState<'profile' | 'security' | 'notifications'>(
    'profile'
  );

  // Password state & mode
  const [passwordMode, setPasswordMode] = useState<'change' | 'set'>('change');
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [passwordLoading, setPasswordLoading] = useState(false);

  // Google disconnect inline confirmation
  const [confirmDisconnectGoogle, setConfirmDisconnectGoogle] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);

  // Delete account modal (Candidate)
  const [showDeleteAccountModal, setShowDeleteAccountModal] = useState(false);
  const [deleteVerifyMethod, setDeleteVerifyMethod] = useState<'password' | 'otp'>(
    'password'
  );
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
    confirmPassword: '',
  });

  // Security / Google status state
  const [securityStatus, setSecurityStatus] = useState<SecurityStatus>({
    is_google_linked: false,
    google_email: null,
    has_calendar_sync: false,
    has_custom_password: true,
    last_active: null,
  });

  const storedRole =
    typeof window !== 'undefined' ? localStorage.getItem('role') : null;
  const userId =
    typeof window !== 'undefined' ? localStorage.getItem('user_id') : null;
  const storedEmail =
    typeof window !== 'undefined' ? localStorage.getItem('saved_email') : null;

  const userRole = (authRole || storedRole || 'CANDIDATE').toUpperCase();
  const userEmail = authEmail || storedEmail || 'user@system.com';

  const isCandidate = userRole === 'CANDIDATE';
  const isHR = userRole === 'HR';
  const isAdmin = userRole === 'ADMIN';
  const roleLabel = isAdmin ? 'Admin' : isHR ? 'HR Staff' : 'Candidate';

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
    company_name: '',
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
        text: 'Your Google account is now connected.',
      });
      setActiveTab('security');
      window.history.replaceState({}, document.title, window.location.pathname);
    } else if (googleLinked === 'error' || googleLinked === 'not_found') {
      setStatusMessage({
        type: 'error',
        text: 'Could not connect your Google account. Please check that your account email matches and try again.',
      });
      setActiveTab('security');
      window.history.replaceState({}, document.title, window.location.pathname);
    }
  }, [location.search]);

  // Close delete account modal on Escape
  useEffect(() => {
    if (!showDeleteAccountModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowDeleteAccountModal(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showDeleteAccountModal]);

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
        experience_years:
          data.experience_years !== undefined ? data.experience_years : 0,
        skills: Array.isArray(data.skills) ? data.skills : [],
        profile_image_url: data.profile_image_url || '',
        department: data.department || '',
        managed_region: data.managed_region || '',
        position: data.position || data.current_job_title || '',
        company_name: data.company_name || data.current_company || '',
        governance_scope: data.governance_scope || '',
      };
      setFormData(normalized);
      setInitialData(normalized);
      if (normalized.profile_image_url) {
        setImagePreview(normalized.profile_image_url);
      }
    } catch (err) {
      console.error('Failed to fetch profile:', err);
    }
  };

  // Fetch Security status
  const fetchSecurityStatus = async () => {
    try {
      const res = await authService.getSecurityStatus(userId);
      if (res.data) {
        const sec: SecurityStatus = {
          is_google_linked: !!res.data.is_google_linked,
          google_email: res.data.google_email || null,
          has_calendar_sync: !!res.data.has_calendar_sync,
          has_forms_sync: !!res.data.has_forms_sync,
          has_custom_password:
            res.data.has_custom_password !== undefined
              ? !!res.data.has_custom_password
              : true,
          last_active: res.data.last_active || null,
        };
        setSecurityStatus(sec);
        if (sec.has_custom_password === false) {
          setPasswordMode('set');
        }
      }
    } catch (err) {
      console.error('Failed to fetch security status:', err);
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

  const showBanner = (type: 'success' | 'error', text: string) => {
    setStatusMessage({ type, text });
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (file.size > 2 * 1024 * 1024) {
        showBanner('error', 'Image is larger than 2 MB. Please choose a smaller photo.');
        return;
      }
      setStatusMessage(null);
      setSelectedImage(file);
      setImagePreview(URL.createObjectURL(file));
    }
  };

  const handleInputChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>
  ) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handleAddSkill = (skillToAdd?: string) => {
    const skill = (skillToAdd || newSkillInput).trim();
    if (!skill) return;
    if (formData.skills.some((s) => s.toLowerCase() === skill.toLowerCase())) {
      setNewSkillInput('');
      return;
    }
    setFormData((prev) => ({
      ...prev,
      skills: [...prev.skills, skill],
    }));
    setNewSkillInput('');
  };

  const handleRemoveSkill = (skillToRemove: string) => {
    setFormData((prev) => ({
      ...prev,
      skills: prev.skills.filter((s) => s !== skillToRemove),
    }));
  };

  const handleReset = () => {
    if (initialData) {
      setFormData({ ...initialData });
      setSelectedImage(null);
      setImagePreview(initialData.profile_image_url || null);
      setStatusMessage(null);
    }
  };

  const handleSave = async () => {
    if (!userId) {
      showBanner('error', 'Your session expired. Please sign in again.');
      return;
    }

    if (!formData.fullname.trim()) {
      showBanner('error', 'Please enter your full name before saving.');
      return;
    }

    setLoading(true);
    setStatusMessage(null);

    try {
      let currentImageUrl = formData.profile_image_url;

      if (selectedImage) {
        const uploadResponse = await profileService.uploadProfileImage(
          userRole,
          userId,
          selectedImage
        );
        currentImageUrl = uploadResponse.data.image_url;
        setSelectedImage(null);
      }

      let updatePayload: any = {
        fullname: formData.fullname.trim(),
        email: formData.email.trim(),
        phone: formData.phone.trim(),
        location: formData.location.trim(),
        bio: formData.bio.trim(),
        profile_image_url: currentImageUrl,
      };

      if (isCandidate) {
        updatePayload = {
          ...updatePayload,
          address: formData.address.trim(),
          current_job_title: formData.current_job_title.trim(),
          current_company: formData.current_company.trim(),
          highest_degree: formData.highest_degree.trim(),
          university: formData.university.trim(),
          experience_years: parseInt(String(formData.experience_years), 10) || 0,
          skills: formData.skills,
        };
      } else if (isHR) {
        updatePayload = {
          ...updatePayload,
          company_name:
            (formData.company_name || formData.current_company).trim() ||
            'Mariwasa Siam Ceramics, Inc.',
          department: formData.department.trim(),
          position: (formData.position || formData.current_job_title).trim(),
        };
      } else if (isAdmin) {
        updatePayload = {
          ...updatePayload,
          managed_region: formData.managed_region.trim(),
          department: formData.department.trim(),
          position: (formData.position || formData.current_job_title).trim(),
          governance_scope: (formData.governance_scope || '').trim(),
        };
      }

      const response = await profileService.updateProfile(
        userRole,
        userId,
        updatePayload
      );
      const updatedData = response.data;

      const refreshed: AccountFormData = {
        ...formData,
        ...updatedData,
        current_job_title:
          updatedData.current_job_title ||
          updatedData.position ||
          formData.current_job_title,
        current_company:
          updatedData.current_company ||
          updatedData.company_name ||
          formData.current_company,
        position: updatedData.position || formData.position,
        department: updatedData.department || formData.department,
        managed_region: updatedData.managed_region || formData.managed_region,
        governance_scope: updatedData.governance_scope || formData.governance_scope,
        company_name: updatedData.company_name || formData.company_name,
        profile_image_url: updatedData.profile_image_url || currentImageUrl,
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

      showBanner('success', 'Your profile changes have been saved.');
    } catch (err: any) {
      console.error('Failed to update profile:', err);
      const errDetail =
        err.response?.data?.detail ||
        'Could not save your changes. Please check your details and try again.';
      showBanner('error', errDetail);
    } finally {
      setLoading(false);
    }
  };

  const handlePasswordChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setPasswordData((prev) => ({ ...prev, [name]: value }));
  };

  const handleUpdatePassword = async () => {
    if (
      !passwordData.currentPassword ||
      !passwordData.newPassword ||
      !passwordData.confirmPassword
    ) {
      showBanner('error', 'Please fill in all three password fields.');
      return;
    }
    if (passwordData.newPassword !== passwordData.confirmPassword) {
      showBanner('error', 'New password and confirmation do not match.');
      return;
    }
    if (passwordData.newPassword.length < 8) {
      showBanner('error', 'Your new password must be at least 8 characters long.');
      return;
    }

    setPasswordLoading(true);
    setStatusMessage(null);

    try {
      await authService.changePassword(
        passwordData.currentPassword,
        passwordData.newPassword
      );
      showBanner(
        'success',
        'Your password has been updated. Use your new password next time you sign in.'
      );
      setPasswordData({ currentPassword: '', newPassword: '', confirmPassword: '' });
      fetchSecurityStatus();
    } catch (err: any) {
      console.error('Failed to update password:', err);
      const errorMessage =
        err.response?.data?.detail ||
        'Could not update your password. Please check your current password.';
      showBanner('error', errorMessage);
    } finally {
      setPasswordLoading(false);
    }
  };

  const handleSetPassword = async () => {
    if (!passwordData.newPassword || !passwordData.confirmPassword) {
      showBanner('error', 'Please enter and confirm your new password.');
      return;
    }
    if (passwordData.newPassword !== passwordData.confirmPassword) {
      showBanner('error', 'New password and confirmation do not match.');
      return;
    }
    if (passwordData.newPassword.length < 8) {
      showBanner('error', 'Your password must be at least 8 characters long.');
      return;
    }

    setPasswordLoading(true);
    setStatusMessage(null);

    try {
      await authService.setPassword(passwordData.newPassword);
      showBanner(
        'success',
        'Your password has been created. You can now sign in with your email and password.'
      );
      setPasswordData({ currentPassword: '', newPassword: '', confirmPassword: '' });
      fetchSecurityStatus();
    } catch (err: any) {
      console.error('Failed to create password:', err);
      const errorMessage =
        err.response?.data?.detail ||
        'Could not create your password. Please try again.';
      showBanner('error', errorMessage);
    } finally {
      setPasswordLoading(false);
    }
  };

  const handleConnectGoogle = () => {
    const clientOrigin =
      typeof window !== 'undefined' ? window.location.origin : '';
    const flowRole = userRole.toLowerCase();
    const userIdParam = userId ? `&user_id=${encodeURIComponent(userId)}` : '';
    window.location.href = `${API_BASE_URL}/auth/google/login?origin=${encodeURIComponent(
      clientOrigin
    )}&flow=link_account${userIdParam}&role=${flowRole}`;
  };

  const handleDisconnectGoogle = async () => {
    setGoogleLoading(true);
    setStatusMessage(null);
    try {
      await authService.disconnectGoogle(userId);
      setSecurityStatus((prev) => ({
        ...prev,
        is_google_linked: false,
        google_email: null,
        has_calendar_sync: false,
        has_forms_sync: false,
      }));
      setConfirmDisconnectGoogle(false);
      showBanner('success', 'Your Google account has been disconnected.');
    } catch (err) {
      console.error('Failed to disconnect Google account:', err);
      showBanner('error', 'Could not disconnect your Google account. Please try again.');
    } finally {
      setGoogleLoading(false);
    }
  };

  const clientSession = getDeviceAndBrowser();
  const profileViewPath = isAdmin
    ? '/admin/profile'
    : isHR
      ? '/hr/profile'
      : '/candidate/profile';

  const TABS: Array<{
    id: 'profile' | 'security' | 'notifications';
    label: string;
    desc: string;
    icon: React.ReactNode;
  }> = [
    {
      id: 'profile',
      label: 'Profile Details',
      desc: 'Name, photo, and role info',
      icon: <User size={16} />,
    },
    {
      id: 'security',
      label: 'Password & Sign-In',
      desc: 'Password, Google, and device',
      icon: <Lock size={16} />,
    },
    {
      id: 'notifications',
      label: 'Notifications',
      desc: 'Email and portal alerts',
      icon: <Bell size={16} />,
    },
  ];

  const notificationItems = isCandidate
    ? [
        {
          title: 'Application Updates',
          desc: 'Get notified when HR reviews or updates the status of your job applications.',
        },
        {
          title: 'Interview Schedules',
          desc: 'Receive alerts when an interview is scheduled, updated, or coming up soon.',
        },
        {
          title: 'Account Security Alerts',
          desc: 'Receive important notices when your password or sign-in method changes.',
        },
      ]
    : isHR
      ? [
          {
            title: 'New Applicants & Screening Updates',
            desc: 'Get notified when candidates submit applications or finish assessments.',
          },
          {
            title: 'Interview Schedules',
            desc: 'Receive alerts for upcoming interviews and schedule changes.',
          },
          {
            title: 'Account Security Alerts',
            desc: 'Receive important notices when your password or Google connection changes.',
          },
        ]
      : [
          {
            title: 'User & Role Changes',
            desc: 'Get notified about new staff registrations and account status updates.',
          },
          {
            title: 'Job Posting Updates',
            desc: 'Receive alerts when job openings are published, updated, or closed.',
          },
          {
            title: 'Account Security Alerts',
            desc: 'Receive important notices when your password or sign-in method changes.',
          },
        ];

  return (
    <div className="bg-slate-50 text-slate-900 antialiased min-h-screen font-['Inter',_sans-serif] flex flex-col">
      <Helmet>
        <title>Account Settings | Mariwasa Recruitment</title>
      </Helmet>

      <Header />

      <div className="flex flex-1">
        <Sidebar />

        <main className="flex-grow min-w-0 w-full">
          {/* Clean Page Header */}
          <section className="bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8 py-5 sm:py-6">
            <div className="max-w-[1280px] mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-rose-50 text-[#D10043] border border-rose-100">
                    {roleLabel} Account
                  </span>
                </div>
                <h1 className="text-xl sm:text-2xl font-semibold text-slate-950 tracking-tight">
                  Account Settings
                </h1>
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                  Update your profile details, change your password, manage Google sign-in, and view your alerts.
                </p>
              </div>

              <button
                type="button"
                onClick={() => navigate(profileViewPath)}
                className="self-start sm:self-auto inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs sm:text-sm font-semibold transition-colors cursor-pointer shrink-0"
              >
                <ArrowLeft size={14} />
                <span>View My Profile</span>
              </button>
            </div>
          </section>

          {/* Main Settings Workspace */}
          <section className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
            {/* Inline Status Message Banner */}
            {statusMessage && (
              <div
                role="status"
                className={`mb-6 p-4 rounded-xl flex items-start justify-between gap-3 text-sm font-medium border ${
                  statusMessage.type === 'success'
                    ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
                    : 'bg-rose-50 text-rose-900 border-rose-200'
                }`}
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  {statusMessage.type === 'success' ? (
                    <Check size={18} className="text-emerald-600 shrink-0 mt-0.5" />
                  ) : (
                    <Info size={18} className="text-rose-600 shrink-0 mt-0.5" />
                  )}
                  <span className="leading-relaxed break-words">{statusMessage.text}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setStatusMessage(null)}
                  aria-label="Close message"
                  className="text-slate-400 hover:text-slate-700 p-1 rounded-lg transition-colors shrink-0 cursor-pointer"
                >
                  <X size={16} />
                </button>
              </div>
            )}

            {/* Mobile Tabs (< lg) */}
            <div className="lg:hidden mb-6 space-y-3">
              <div className="bg-white border border-slate-200/90 rounded-2xl p-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-11 h-11 rounded-xl bg-slate-100 border border-slate-200 overflow-hidden flex items-center justify-center shrink-0">
                    {imagePreview ? (
                      <img
                        src={imagePreview}
                        alt="Profile"
                        className="w-full h-full object-cover"
                        onError={(e) => {
                          (e.target as HTMLImageElement).style.display = 'none';
                          const next = (e.target as HTMLImageElement)
                            .nextSibling as HTMLElement | null;
                          if (next) next.style.display = 'flex';
                        }}
                      />
                    ) : null}
                    <div
                      className={`items-center justify-center w-full h-full ${
                        imagePreview ? 'hidden' : 'flex'
                      }`}
                    >
                      {isCandidate ? (
                        <User size={20} className="text-slate-400" />
                      ) : (
                        <Shield size={20} className="text-slate-400" />
                      )}
                    </div>
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-950 break-words leading-snug">
                      {formData.fullname || 'Your Name'}
                    </p>
                    <p className="text-xs text-slate-500 break-all leading-snug mt-0.5">
                      {formData.email || userEmail}
                    </p>
                  </div>
                </div>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-semibold shrink-0">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                  Active
                </span>
              </div>

              <div className="flex overflow-x-auto gap-2 pb-1">
                {TABS.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(tab.id);
                      setStatusMessage(null);
                    }}
                    className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold shrink-0 transition-colors cursor-pointer border ${
                      activeTab === tab.id
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <span className={activeTab === tab.id ? 'text-rose-300' : 'text-slate-400'}>
                      {tab.icon}
                    </span>
                    <span>{tab.label}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Desktop Left Settings Menu */}
              <aside className="hidden lg:block lg:col-span-4 xl:col-span-3">
                <div className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-2xs sticky top-24 space-y-5">
                  {/* Account Summary */}
                  <div className="flex items-start gap-3 pb-5 border-b border-slate-100">
                    <div className="w-12 h-12 rounded-xl bg-slate-100 border border-slate-200 overflow-hidden flex items-center justify-center shrink-0">
                      {imagePreview ? (
                        <img
                          src={imagePreview}
                          alt="Profile"
                          className="w-full h-full object-cover"
                          onError={(e) => {
                            (e.target as HTMLImageElement).style.display = 'none';
                            const next = (e.target as HTMLImageElement)
                              .nextSibling as HTMLElement | null;
                            if (next) next.style.display = 'flex';
                          }}
                        />
                      ) : null}
                      <div
                        className={`items-center justify-center w-full h-full ${
                          imagePreview ? 'hidden' : 'flex'
                        }`}
                      >
                        {isCandidate ? (
                          <User size={22} className="text-slate-400" />
                        ) : (
                          <Shield size={22} className="text-slate-400" />
                        )}
                      </div>
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-slate-950 leading-snug break-words">
                        {formData.fullname || 'Your Name'}
                      </p>
                      <p className="text-xs font-medium text-[#D10043] mt-0.5">
                        {roleLabel}
                      </p>
                      <p className="text-xs text-slate-500 break-all leading-snug mt-1">
                        {formData.email || userEmail}
                      </p>
                    </div>
                  </div>

                  {/* Section Tabs */}
                  <nav className="space-y-1.5" aria-label="Settings sections">
                    {TABS.map((tab) => {
                      const isActive = activeTab === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => {
                            setActiveTab(tab.id);
                            setStatusMessage(null);
                          }}
                          className={`w-full flex items-center gap-3 px-3.5 py-3 rounded-xl text-left transition-colors cursor-pointer border ${
                            isActive
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-700 border-transparent hover:bg-slate-50 hover:text-slate-950'
                          }`}
                        >
                          <div
                            className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                              isActive
                                ? 'bg-white/15 text-white'
                                : 'bg-slate-100 text-slate-500'
                            }`}
                          >
                            {tab.icon}
                          </div>
                          <div className="min-w-0 flex-1">
                            <span className="block text-sm font-semibold leading-snug">
                              {tab.label}
                            </span>
                            <span
                              className={`block text-xs mt-0.5 leading-snug ${
                                isActive ? 'text-slate-300' : 'text-slate-500'
                              }`}
                            >
                              {tab.desc}
                            </span>
                          </div>
                          {isActive && (
                            <ChevronRight size={15} className="text-rose-300 shrink-0" />
                          )}
                        </button>
                      );
                    })}
                  </nav>

                  {/* Account Status Footer */}
                  <div className="pt-4 border-t border-slate-100 flex items-center justify-between text-xs">
                    <span className="text-slate-500 font-medium">Session Status</span>
                    <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                      Signed In
                    </span>
                  </div>
                </div>
              </aside>

              {/* Right Content Panels */}
              <div className="lg:col-span-8 xl:col-span-9 min-w-0 space-y-6">
                {/* ─── TAB 1: PROFILE DETAILS ─── */}
                {activeTab === 'profile' && (
                  <div className="space-y-6">
                    {/* Profile Photo Card */}
                    <div className="bg-white border border-slate-200/90 rounded-2xl p-6 shadow-2xs">
                      <div className="flex flex-col sm:flex-row sm:items-center gap-5">
                        <div className="relative shrink-0 self-start">
                          <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl bg-slate-100 border border-slate-200 overflow-hidden flex items-center justify-center">
                            {imagePreview ? (
                              <img
                                src={imagePreview}
                                alt="Profile Preview"
                                className="w-full h-full object-cover"
                                onError={(e) => {
                                  (e.target as HTMLImageElement).style.display = 'none';
                                  const next = (e.target as HTMLImageElement)
                                    .nextSibling as HTMLElement | null;
                                  if (next) next.style.display = 'flex';
                                }}
                              />
                            ) : null}
                            <div
                              className={`items-center justify-center w-full h-full ${
                                imagePreview ? 'hidden' : 'flex'
                              }`}
                            >
                              <User size={34} className="text-slate-400" />
                            </div>
                          </div>
                          <label
                            title="Change profile photo"
                            className="absolute -bottom-1.5 -right-1.5 w-8 h-8 bg-slate-900 hover:bg-[#D10043] text-white rounded-xl border-2 border-white shadow-sm flex items-center justify-center transition-colors cursor-pointer"
                          >
                            <Camera size={14} />
                            <input
                              type="file"
                              className="hidden"
                              accept="image/*"
                              onChange={handleImageChange}
                            />
                          </label>
                        </div>

                        <div className="min-w-0 flex-1 space-y-2">
                          <div>
                            <h2 className="text-base font-semibold text-slate-950">
                              Profile Photo
                            </h2>
                            <p className="text-xs sm:text-sm text-slate-600 mt-0.5 leading-relaxed">
                              Upload a clear photo for your account. Accepted formats: JPG, PNG, or GIF (maximum size 2 MB).
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-3 pt-1">
                            <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors cursor-pointer">
                              <Upload size={14} />
                              <span>Choose Photo</span>
                              <input
                                type="file"
                                className="hidden"
                                accept="image/*"
                                onChange={handleImageChange}
                              />
                            </label>

                            {selectedImage && (
                              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-50 border border-rose-200 text-xs font-semibold text-[#D10043]">
                                <Check size={13} />
                                New photo ready. Click Save Changes below to apply.
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Basic Information Card */}
                    <div className="bg-white border border-slate-200/90 rounded-2xl p-6 shadow-2xs space-y-5">
                      <div className="pb-4 border-b border-slate-100">
                        <h2 className="text-base font-semibold text-slate-950">
                          Basic Information
                        </h2>
                        <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
                          Your name and contact details shown on your profile
                        </p>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                        <div className="space-y-1.5">
                          <label htmlFor="settings-fullname" className={LABEL_CLASS}>
                            Full Name <span className="text-[#D10043]">*</span>
                          </label>
                          <input
                            id="settings-fullname"
                            type="text"
                            name="fullname"
                            value={formData.fullname}
                            onChange={handleInputChange}
                            placeholder="Enter your full name"
                            className={INPUT_CLASS}
                          />
                        </div>

                        <div className="space-y-1.5">
                          <label htmlFor="settings-email" className={LABEL_CLASS}>
                            Email Address <span className="text-[#D10043]">*</span>
                          </label>
                          <input
                            id="settings-email"
                            type="email"
                            name="email"
                            value={formData.email}
                            onChange={handleInputChange}
                            placeholder="name@example.com"
                            className={INPUT_CLASS}
                          />
                        </div>

                        <div className="space-y-1.5">
                          <label htmlFor="settings-phone" className={LABEL_CLASS}>
                            Phone Number
                          </label>
                          <input
                            id="settings-phone"
                            type="tel"
                            name="phone"
                            value={formData.phone}
                            onChange={handleInputChange}
                            placeholder="+63 912 345 6789"
                            className={INPUT_CLASS}
                          />
                        </div>

                        <div className="space-y-1.5">
                          <label htmlFor="settings-location" className={LABEL_CLASS}>
                            City / Province
                          </label>
                          <input
                            id="settings-location"
                            type="text"
                            name="location"
                            value={formData.location}
                            onChange={handleInputChange}
                            placeholder="e.g. Sto. Tomas, Batangas"
                            className={INPUT_CLASS}
                          />
                        </div>

                        {isCandidate && (
                          <div className="space-y-1.5 md:col-span-2">
                            <label htmlFor="settings-address" className={LABEL_CLASS}>
                              Complete Address
                            </label>
                            <input
                              id="settings-address"
                              type="text"
                              name="address"
                              value={formData.address}
                              onChange={handleInputChange}
                              placeholder="House or unit number, street, barangay, city, province"
                              className={INPUT_CLASS}
                            />
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Work & Role Details Card */}
                    <div className="bg-white border border-slate-200/90 rounded-2xl p-6 shadow-2xs space-y-5">
                      <div className="pb-4 border-b border-slate-100 flex items-start gap-3">
                        <div className="w-9 h-9 rounded-xl bg-rose-50 text-[#D10043] border border-rose-100 flex items-center justify-center shrink-0 mt-0.5">
                          {isCandidate ? <User size={17} /> : <Building2 size={17} />}
                        </div>
                        <div>
                          <h2 className="text-base font-semibold text-slate-950">
                            {isCandidate
                              ? 'Work Background & Skills'
                              : isHR
                                ? 'Work & Department Details'
                                : 'Admin Role & Office Details'}
                          </h2>
                          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
                            {isCandidate
                              ? 'Keep your experience, education, and skills up to date for better job matches'
                              : isHR
                                ? 'Details about your position and team in Mariwasa'
                                : 'Details about your office location and main admin duties'}
                          </p>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                        {/* CANDIDATE FIELDS */}
                        {isCandidate && (
                          <>
                            <div className="space-y-1.5">
                              <label htmlFor="settings-job-title" className={LABEL_CLASS}>
                                Job Title
                              </label>
                              <input
                                id="settings-job-title"
                                type="text"
                                name="current_job_title"
                                value={formData.current_job_title}
                                onChange={handleInputChange}
                                placeholder="e.g. Production Supervisor or Software Developer"
                                className={INPUT_CLASS}
                              />
                            </div>

                            <div className="space-y-1.5">
                              <label htmlFor="settings-company" className={LABEL_CLASS}>
                                Current or Previous Company
                              </label>
                              <input
                                id="settings-company"
                                type="text"
                                name="current_company"
                                value={formData.current_company}
                                onChange={handleInputChange}
                                placeholder="e.g. Mariwasa Siam Ceramics"
                                className={INPUT_CLASS}
                              />
                            </div>

                            <div className="space-y-1.5">
                              <label htmlFor="settings-exp-years" className={LABEL_CLASS}>
                                Years of Work Experience
                              </label>
                              <input
                                id="settings-exp-years"
                                type="number"
                                name="experience_years"
                                min="0"
                                max="50"
                                value={formData.experience_years}
                                onChange={handleInputChange}
                                placeholder="0"
                                className={INPUT_CLASS}
                              />
                            </div>

                            <div className="space-y-1.5">
                              <label htmlFor="settings-degree" className={LABEL_CLASS}>
                                Highest Education
                              </label>
                              <input
                                id="settings-degree"
                                type="text"
                                name="highest_degree"
                                value={formData.highest_degree}
                                onChange={handleInputChange}
                                placeholder="e.g. Bachelor of Science in Engineering"
                                className={INPUT_CLASS}
                              />
                            </div>

                            <div className="space-y-1.5 md:col-span-2">
                              <label htmlFor="settings-university" className={LABEL_CLASS}>
                                School / University
                              </label>
                              <input
                                id="settings-university"
                                type="text"
                                name="university"
                                value={formData.university}
                                onChange={handleInputChange}
                                placeholder="e.g. Batangas State University"
                                className={INPUT_CLASS}
                              />
                            </div>

                            {/* Skills Manager */}
                            <div className="md:col-span-2 space-y-3 pt-1">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <label
                                  htmlFor="settings-skill-input"
                                  className="text-xs font-semibold text-slate-700 flex items-center gap-1.5"
                                >
                                  <Sparkles size={14} className="text-[#D10043]" />
                                  <span>Your Skills ({formData.skills.length})</span>
                                </label>
                                <span className="text-xs text-slate-500">
                                  Press Enter or click Add Skill
                                </span>
                              </div>

                              <div className="flex flex-col sm:flex-row gap-2.5">
                                <input
                                  id="settings-skill-input"
                                  type="text"
                                  value={newSkillInput}
                                  onChange={(e) => setNewSkillInput(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.preventDefault();
                                      handleAddSkill();
                                    }
                                  }}
                                  placeholder="Type a skill such as Quality Control, AutoCAD, or Excel"
                                  className={`${INPUT_CLASS} flex-1`}
                                />
                                <button
                                  type="button"
                                  onClick={() => handleAddSkill()}
                                  className="px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs sm:text-sm font-semibold transition-colors inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
                                >
                                  <Plus size={15} />
                                  <span>Add Skill</span>
                                </button>
                              </div>

                              {/* Current Skills */}
                              <div className="flex flex-wrap gap-2 min-h-[48px] p-3.5 bg-slate-50/90 rounded-xl border border-slate-200/80">
                                {formData.skills.length === 0 ? (
                                  <p className="text-xs text-slate-500 py-0.5">
                                    No skills added yet. Add your main skills above to help match your profile with open jobs.
                                  </p>
                                ) : (
                                  formData.skills.map((skill, index) => (
                                    <span
                                      key={`${skill}-${index}`}
                                      className="inline-flex items-center gap-1.5 px-3 py-1 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-800"
                                    >
                                      <span>{skill}</span>
                                      <button
                                        type="button"
                                        aria-label={`Remove ${skill}`}
                                        onClick={() => handleRemoveSkill(skill)}
                                        className="text-slate-400 hover:text-[#D10043] transition-colors p-0.5 cursor-pointer"
                                      >
                                        <X size={13} />
                                      </button>
                                    </span>
                                  ))
                                )}
                              </div>

                              {/* Suggested Skills */}
                              <div className="space-y-1.5">
                                <p className="text-xs font-medium text-slate-500">
                                  Quick suggestions:
                                </p>
                                <div className="flex flex-wrap gap-1.5">
                                  {POPULAR_SKILLS.filter(
                                    (s) =>
                                      !formData.skills.some(
                                        (existing) =>
                                          existing.toLowerCase() === s.toLowerCase()
                                      )
                                  )
                                    .slice(0, 8)
                                    .map((s) => (
                                      <button
                                        key={s}
                                        type="button"
                                        onClick={() => handleAddSkill(s)}
                                        className="text-xs font-medium px-2.5 py-1 bg-white hover:bg-rose-50 hover:text-[#D10043] hover:border-rose-200 text-slate-600 rounded-lg border border-slate-200 transition-colors cursor-pointer"
                                      >
                                        + {s}
                                      </button>
                                    ))}
                                </div>
                              </div>
                            </div>
                          </>
                        )}

                        {/* HR FIELDS */}
                        {isHR && (
                          <>
                            <div className="space-y-1.5">
                              <label htmlFor="settings-hr-position" className={LABEL_CLASS}>
                                Job Title
                              </label>
                              <input
                                id="settings-hr-position"
                                type="text"
                                name="position"
                                value={formData.position}
                                onChange={handleInputChange}
                                placeholder="e.g. HR Recruiter"
                                className={INPUT_CLASS}
                              />
                            </div>

                            <div className="space-y-1.5">
                              <label htmlFor="settings-hr-company" className={LABEL_CLASS}>
                                Company Name
                              </label>
                              <input
                                id="settings-hr-company"
                                type="text"
                                name="company_name"
                                value={formData.company_name}
                                onChange={handleInputChange}
                                placeholder="Mariwasa Siam Ceramics, Inc."
                                className={INPUT_CLASS}
                              />
                            </div>

                            <div className="space-y-1.5 md:col-span-2">
                              <label htmlFor="settings-hr-department" className={LABEL_CLASS}>
                                Department
                              </label>
                              <input
                                id="settings-hr-department"
                                type="text"
                                name="department"
                                value={formData.department}
                                onChange={handleInputChange}
                                placeholder="e.g. Human Resources"
                                className={INPUT_CLASS}
                              />
                            </div>
                          </>
                        )}

                        {/* ADMIN FIELDS */}
                        {isAdmin && (
                          <>
                            <div className="space-y-1.5">
                              <label htmlFor="settings-admin-position" className={LABEL_CLASS}>
                                Job Title
                              </label>
                              <input
                                id="settings-admin-position"
                                type="text"
                                name="position"
                                value={formData.position || formData.current_job_title}
                                onChange={(e) =>
                                  setFormData({
                                    ...formData,
                                    position: e.target.value,
                                    current_job_title: e.target.value,
                                  })
                                }
                                placeholder="e.g. Company Administrator"
                                className={INPUT_CLASS}
                              />
                            </div>

                            <div className="space-y-1.5">
                              <label htmlFor="settings-admin-dept" className={LABEL_CLASS}>
                                Department
                              </label>
                              <input
                                id="settings-admin-dept"
                                type="text"
                                name="department"
                                value={formData.department}
                                onChange={handleInputChange}
                                placeholder="e.g. Administration"
                                className={INPUT_CLASS}
                              />
                            </div>

                            <div className="space-y-1.5">
                              <label htmlFor="settings-admin-office" className={LABEL_CLASS}>
                                Office / Plant Location
                              </label>
                              <input
                                id="settings-admin-office"
                                type="text"
                                name="managed_region"
                                value={formData.managed_region}
                                onChange={handleInputChange}
                                placeholder="e.g. Sto. Tomas Plant and Head Office, Batangas"
                                className={INPUT_CLASS}
                              />
                            </div>

                            <div className="space-y-1.5">
                              <label htmlFor="settings-admin-scope" className={LABEL_CLASS}>
                                Main Focus
                              </label>
                              <div className="relative">
                                <select
                                  id="settings-admin-scope"
                                  name="governance_scope"
                                  value={formData.governance_scope || 'All Admin Areas'}
                                  onChange={handleInputChange}
                                  className={`${INPUT_CLASS} appearance-none pr-10 cursor-pointer`}
                                >
                                  <option value="All Admin Areas">All Admin Areas</option>
                                  <option value="Job Scoring & Qualification Settings">
                                    Job Scoring &amp; Qualification Settings
                                  </option>
                                  <option value="Staff & Candidate Accounts">
                                    Staff &amp; Candidate Accounts
                                  </option>
                                  <option value="Job Postings & Hiring">
                                    Job Postings &amp; Hiring
                                  </option>
                                  <option value="Reports & Activity History">
                                    Reports &amp; Activity History
                                  </option>
                                </select>
                                <ChevronDown
                                  size={16}
                                  className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                                />
                              </div>
                            </div>
                          </>
                        )}

                        {/* Short Summary / Bio */}
                        <div className="md:col-span-2 space-y-1.5">
                          <label htmlFor="settings-bio" className={LABEL_CLASS}>
                            {isCandidate ? 'About You' : 'About Your Role'}
                          </label>
                          <textarea
                            id="settings-bio"
                            rows={3}
                            name="bio"
                            value={formData.bio}
                            onChange={handleInputChange}
                            placeholder={
                              isCandidate
                                ? 'Write a short summary of your background, work experience, and career goals'
                                : isHR
                                  ? 'Write a short note about the roles, departments, or hiring tasks you handle'
                                  : 'Write a short note about your main responsibilities or departments you oversee'
                            }
                            className={`${INPUT_CLASS} resize-y min-h-[92px]`}
                          />
                        </div>
                      </div>

                      {/* Save / Reset Bar */}
                      <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2.5 pt-4 border-t border-slate-100">
                        <button
                          type="button"
                          onClick={handleReset}
                          className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold transition-colors cursor-pointer"
                        >
                          <RotateCcw size={14} />
                          <span>Reset Changes</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleSave}
                          disabled={loading}
                          className="inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-xl bg-[#D10043] hover:bg-[#b00038] text-white text-sm font-semibold transition-colors shadow-2xs disabled:opacity-50 cursor-pointer"
                        >
                          <Save size={15} />
                          <span>{loading ? 'Saving Changes' : 'Save Changes'}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* ─── TAB 2: PASSWORD & SIGN-IN ─── */}
                {activeTab === 'security' && (
                  <div className="space-y-6">
                    {/* Google Account Sign-In Card */}
                    <div className="bg-white border border-slate-200/90 rounded-2xl p-6 shadow-2xs space-y-5">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-start gap-3">
                          <div className="w-10 h-10 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center justify-center shrink-0">
                            <svg className="w-5 h-5" viewBox="0 0 24 24" aria-hidden="true">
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
                            <h2 className="text-base font-semibold text-slate-950">
                              Google Sign-In
                            </h2>
                            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
                              Connect your Google account so you can sign in with one click
                            </p>
                          </div>
                        </div>

                        <span
                          className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border w-fit ${
                            securityStatus.is_google_linked
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-slate-100 text-slate-600 border-slate-200'
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              securityStatus.is_google_linked
                                ? 'bg-emerald-500'
                                : 'bg-slate-400'
                            }`}
                          />
                          {securityStatus.is_google_linked ? 'Connected' : 'Not Connected'}
                        </span>
                      </div>

                      <div className="p-4 sm:p-5 bg-slate-50/90 rounded-xl border border-slate-200/80">
                        {securityStatus.is_google_linked ? (
                          <div className="space-y-3">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                              <div className="min-w-0">
                                <p className="text-xs font-medium text-slate-500">
                                  Connected Google Email
                                </p>
                                <p className="text-sm font-semibold text-slate-900 mt-0.5 break-all">
                                  {securityStatus.google_email || formData.email || userEmail}
                                </p>
                              </div>
                              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-lg text-xs font-semibold w-fit shrink-0">
                                <Check size={13} />
                                Ready for 1-click sign-in
                              </span>
                            </div>

                            <div className="pt-3 border-t border-slate-200/80 text-xs text-slate-600 space-y-1.5 leading-relaxed">
                              <p>
                                • You can sign in to your {roleLabel.toLowerCase()} account with Google.
                              </p>
                              {isHR && (
                                <>
                                  {securityStatus.has_calendar_sync ? (
                                    <p>
                                      • Google Calendar sync is active for booking candidate interviews.
                                    </p>
                                  ) : (
                                    <p className="text-amber-800 font-medium">
                                      • Google Calendar sync needs to be refreshed. Click Connect Google Calendar &amp; Forms below to turn it back on.
                                    </p>
                                  )}
                                  {securityStatus.has_forms_sync ? (
                                    <p>
                                      • Google Forms sync is active for checking candidate assessment answers.
                                    </p>
                                  ) : (
                                    <p className="text-amber-800 font-medium">
                                      • Google Forms sync needs to be refreshed. Click Connect Google Calendar &amp; Forms below to turn it back on.
                                    </p>
                                  )}
                                </>
                              )}
                            </div>
                          </div>
                        ) : (
                          <div className="space-y-1.5">
                            <p className="text-sm font-semibold text-slate-900">
                              No Google account connected yet
                            </p>
                            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                              Link your Google account to sign in faster without typing your password every time.
                              {isHR &&
                                ' For HR staff, connecting Google also turns on Google Calendar and Google Forms syncing.'}
                            </p>
                          </div>
                        )}
                      </div>

                      {confirmDisconnectGoogle ? (
                        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="text-xs sm:text-sm text-rose-900 leading-relaxed">
                            <span className="font-semibold block">Disconnect Google account?</span>
                            <span>
                              After disconnecting, you will sign in using your email and password.
                            </span>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => setConfirmDisconnectGoogle(false)}
                              className="px-3.5 py-2 rounded-lg bg-white border border-slate-300 text-slate-700 text-xs font-semibold hover:bg-slate-50 cursor-pointer"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              onClick={handleDisconnectGoogle}
                              disabled={googleLoading}
                              className="px-3.5 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                            >
                              {googleLoading ? 'Disconnecting' : 'Yes, Disconnect'}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center justify-end gap-2.5">
                          {securityStatus.is_google_linked ? (
                            <>
                              <button
                                type="button"
                                onClick={handleConnectGoogle}
                                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
                              >
                                <RefreshCw size={14} />
                                <span>
                                  {isHR &&
                                  (!securityStatus.has_calendar_sync ||
                                    !securityStatus.has_forms_sync)
                                    ? 'Connect Google Calendar & Forms'
                                    : 'Switch Google Account'}
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDisconnectGoogle(true)}
                                disabled={googleLoading}
                                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs sm:text-sm font-semibold transition-colors disabled:opacity-50 cursor-pointer"
                              >
                                <Trash2 size={14} />
                                <span>Disconnect Google</span>
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={handleConnectGoogle}
                              className="inline-flex items-center justify-center gap-2.5 px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
                            >
                              <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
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
                              <span>Connect Google Account</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Password Card */}
                    <div className="bg-white border border-slate-200/90 rounded-2xl p-6 shadow-2xs space-y-5">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
                        <div className="flex items-start gap-3">
                          <div className="w-10 h-10 rounded-xl bg-rose-50 text-[#D10043] border border-rose-100 flex items-center justify-center shrink-0">
                            <KeyRound size={17} />
                          </div>
                          <div>
                            <h2 className="text-base font-semibold text-slate-950">
                              Password
                            </h2>
                            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
                              {passwordMode === 'change'
                                ? 'Update your current account password'
                                : 'Create a password so you can sign in with email'}
                            </p>
                          </div>
                        </div>

                        <div className="inline-flex bg-slate-100 p-1 rounded-xl w-fit border border-slate-200/80">
                          <button
                            type="button"
                            onClick={() => {
                              setPasswordMode('change');
                              setStatusMessage(null);
                            }}
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                              passwordMode === 'change'
                                ? 'bg-white text-slate-950 shadow-2xs'
                                : 'text-slate-600 hover:text-slate-900'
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
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                              passwordMode === 'set'
                                ? 'bg-white text-slate-950 shadow-2xs'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            Create Password
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                        {passwordMode === 'change' && (
                          <div className="space-y-1.5 md:col-span-2">
                            <label htmlFor="settings-current-pw" className={LABEL_CLASS}>
                              Current Password <span className="text-[#D10043]">*</span>
                            </label>
                            <div className="relative">
                              <input
                                id="settings-current-pw"
                                type={showCurrentPassword ? 'text' : 'password'}
                                name="currentPassword"
                                value={passwordData.currentPassword}
                                onChange={handlePasswordChange}
                                className={`${INPUT_CLASS} pr-11`}
                                placeholder="Enter your current password"
                              />
                              <button
                                type="button"
                                aria-label={
                                  showCurrentPassword
                                    ? 'Hide current password'
                                    : 'Show current password'
                                }
                                onClick={() => setShowCurrentPassword(!showCurrentPassword)}
                                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1 cursor-pointer"
                              >
                                {showCurrentPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                              </button>
                            </div>
                          </div>
                        )}

                        <div className="space-y-1.5">
                          <label htmlFor="settings-new-pw" className={LABEL_CLASS}>
                            New Password <span className="text-[#D10043]">*</span>
                          </label>
                          <div className="relative">
                            <input
                              id="settings-new-pw"
                              type={showNewPassword ? 'text' : 'password'}
                              name="newPassword"
                              value={passwordData.newPassword}
                              onChange={handlePasswordChange}
                              className={`${INPUT_CLASS} pr-11`}
                              placeholder="At least 8 characters"
                            />
                            <button
                              type="button"
                              aria-label={
                                showNewPassword ? 'Hide new password' : 'Show new password'
                              }
                              onClick={() => setShowNewPassword(!showNewPassword)}
                              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1 cursor-pointer"
                            >
                              {showNewPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                            </button>
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <label htmlFor="settings-confirm-pw" className={LABEL_CLASS}>
                            Confirm New Password <span className="text-[#D10043]">*</span>
                          </label>
                          <div className="relative">
                            <input
                              id="settings-confirm-pw"
                              type={showConfirmPassword ? 'text' : 'password'}
                              name="confirmPassword"
                              value={passwordData.confirmPassword}
                              onChange={handlePasswordChange}
                              className={`${INPUT_CLASS} pr-11`}
                              placeholder="Type your new password again"
                            />
                            <button
                              type="button"
                              aria-label={
                                showConfirmPassword
                                  ? 'Hide confirm password'
                                  : 'Show confirm password'
                              }
                              onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1 cursor-pointer"
                            >
                              {showConfirmPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                            </button>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-start gap-2.5 text-xs text-slate-600 bg-slate-50 p-3.5 rounded-xl border border-slate-200/80">
                        <Info size={15} className="text-slate-400 shrink-0 mt-0.5" />
                        <span>
                          Use at least 8 characters. Both new password fields must match.
                        </span>
                      </div>

                      <div className="flex justify-end pt-3 border-t border-slate-100">
                        <button
                          type="button"
                          onClick={
                            passwordMode === 'change'
                              ? handleUpdatePassword
                              : handleSetPassword
                          }
                          disabled={passwordLoading}
                          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-xl bg-slate-900 hover:bg-[#D10043] text-white text-sm font-semibold transition-colors disabled:opacity-50 cursor-pointer"
                        >
                          <ShieldCheck size={15} />
                          <span>
                            {passwordLoading
                              ? 'Saving Password'
                              : passwordMode === 'change'
                                ? 'Update Password'
                                : 'Save Password'}
                          </span>
                        </button>
                      </div>
                    </div>

                    {/* Current Signed-In Device Card */}
                    <div className="bg-white border border-slate-200/90 rounded-2xl p-6 shadow-2xs space-y-4">
                      <div className="flex items-start gap-3">
                        <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 border border-emerald-100 flex items-center justify-center shrink-0">
                          <Laptop size={18} />
                        </div>
                        <div>
                          <h2 className="text-base font-semibold text-slate-950">
                            Current Device
                          </h2>
                          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
                            The device and browser currently signed in to your account
                          </p>
                        </div>
                      </div>

                      <div className="p-4 rounded-xl border border-slate-200/80 bg-slate-50/80 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div className="flex items-start gap-3 min-w-0">
                          <div className="w-10 h-10 bg-white rounded-xl flex items-center justify-center text-slate-600 border border-slate-200/80 shrink-0 mt-0.5">
                            <Laptop size={18} />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <h3 className="text-sm font-semibold text-slate-900 break-words">
                                {clientSession.device}
                              </h3>
                              <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                                Active Now
                              </span>
                            </div>
                            <p className="text-xs text-slate-600 mt-1 break-all leading-relaxed">
                              {clientSession.browser} • Signed in as {formData.email || userEmail}
                            </p>
                          </div>
                        </div>

                        <div className="text-left sm:text-right shrink-0">
                          <p className="text-xs font-medium text-slate-500">Sign-In Method</p>
                          <p className="text-xs sm:text-sm font-semibold text-slate-800 mt-0.5">
                            {securityStatus.is_google_linked
                              ? 'Email or Google Sign-In'
                              : 'Email and Password'}
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* Candidate Self-Service Account Deletion */}
                    {isCandidate && (
                      <div className="bg-white border border-rose-200 rounded-2xl p-6 shadow-2xs">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                          <div className="flex items-start gap-3">
                            <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 border border-rose-200 flex items-center justify-center shrink-0 mt-0.5">
                              <AlertTriangle size={18} />
                            </div>
                            <div className="space-y-1">
                              <h2 className="text-base font-semibold text-rose-950">
                                Delete Account
                              </h2>
                              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed max-w-xl">
                                Deleting your account signs you out on all devices, withdraws any active job applications, cancels scheduled interviews, and notifies HR. You can sign back in with an email code before your account is permanently removed.
                              </p>
                            </div>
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
                            className="px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs sm:text-sm font-semibold shrink-0 transition-colors cursor-pointer"
                          >
                            Delete My Account
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Confirm Account Deletion Modal */}
                    {showDeleteAccountModal && (
                      <div
                        className="fixed inset-0 z-[70] bg-slate-950/50 backdrop-blur-[2px] flex items-center justify-center p-4"
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="delete-account-modal-title"
                      >
                        <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4">
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <h3
                                id="delete-account-modal-title"
                                className="text-base sm:text-lg font-semibold text-rose-950"
                              >
                                Confirm Account Deletion
                              </h3>
                              <p className="text-xs sm:text-sm text-slate-600 mt-1 leading-relaxed">
                                Verify with your password or a 6-digit email code. Active applications will be marked as{' '}
                                <strong className="font-semibold text-slate-900">
                                  Withdrawn by applicant
                                </strong>{' '}
                                and scheduled interviews will be cancelled.
                              </p>
                            </div>
                            <button
                              type="button"
                              aria-label="Close modal"
                              onClick={() => setShowDeleteAccountModal(false)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer shrink-0"
                            >
                              <X size={16} />
                            </button>
                          </div>

                          <div className="flex gap-1.5 bg-slate-100 p-1 rounded-xl text-xs font-semibold border border-slate-200/80">
                            <button
                              type="button"
                              onClick={() => {
                                setDeleteVerifyMethod('password');
                                setDeleteError(null);
                              }}
                              className={`flex-1 py-2 rounded-lg transition-colors cursor-pointer ${
                                deleteVerifyMethod === 'password'
                                  ? 'bg-white text-slate-950 shadow-2xs'
                                  : 'text-slate-600'
                              }`}
                            >
                              Use Password
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setDeleteVerifyMethod('otp');
                                setDeleteError(null);
                              }}
                              className={`flex-1 py-2 rounded-lg transition-colors cursor-pointer ${
                                deleteVerifyMethod === 'otp'
                                  ? 'bg-white text-slate-950 shadow-2xs'
                                  : 'text-slate-600'
                              }`}
                            >
                              Use Email Code
                            </button>
                          </div>

                          {deleteVerifyMethod === 'password' ? (
                            <div className="space-y-1.5">
                              <label htmlFor="delete-account-pw" className={LABEL_CLASS}>
                                Account Password
                              </label>
                              <input
                                id="delete-account-pw"
                                type="password"
                                value={deletePassword}
                                onChange={(e) => setDeletePassword(e.target.value)}
                                placeholder="Enter your account password"
                                className={INPUT_CLASS}
                              />
                            </div>
                          ) : (
                            <div className="space-y-3">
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
                                    setDeleteError(
                                      err?.response?.data?.detail ||
                                        'Could not send the verification code.'
                                    );
                                  } finally {
                                    setDeleteLoading(false);
                                  }
                                }}
                                className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-semibold cursor-pointer disabled:opacity-50"
                              >
                                {deleteOtpSent
                                  ? 'Resend 6-Digit Email Code'
                                  : 'Send 6-Digit Code to My Email'}
                              </button>
                              <div className="space-y-1.5">
                                <label htmlFor="delete-account-otp" className={LABEL_CLASS}>
                                  6-Digit Email Code
                                </label>
                                <input
                                  id="delete-account-otp"
                                  type="text"
                                  maxLength={6}
                                  value={deleteOtp}
                                  onChange={(e) =>
                                    setDeleteOtp(e.target.value.replace(/\D/g, ''))
                                  }
                                  placeholder="Enter 6-digit code"
                                  className={`${INPUT_CLASS} font-mono font-semibold tracking-widest text-center`}
                                />
                              </div>
                            </div>
                          )}

                          <div className="space-y-1.5">
                            <label htmlFor="delete-account-reason" className={LABEL_CLASS}>
                              Reason (Optional)
                            </label>
                            <textarea
                              id="delete-account-reason"
                              value={deleteReason}
                              onChange={(e) => setDeleteReason(e.target.value)}
                              placeholder="Tell us why you are closing your account (optional)"
                              rows={2}
                              className={INPUT_CLASS}
                            />
                          </div>

                          {deleteError && (
                            <p className="text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-xl p-3">
                              {deleteError}
                            </p>
                          )}

                          <div className="flex justify-end gap-2.5 pt-2 border-t border-slate-100">
                            <button
                              type="button"
                              onClick={() => setShowDeleteAccountModal(false)}
                              className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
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
                                    password:
                                      deleteVerifyMethod === 'password'
                                        ? deletePassword
                                        : undefined,
                                    otp_code:
                                      deleteVerifyMethod === 'otp'
                                        ? deleteOtp
                                        : undefined,
                                    reason: deleteReason.trim() || undefined,
                                  });
                                  localStorage.clear();
                                  window.location.href = '/login';
                                } catch (err: any) {
                                  setDeleteError(
                                    err?.response?.data?.detail ||
                                      'Could not confirm account deletion.'
                                  );
                                } finally {
                                  setDeleteLoading(false);
                                }
                              }}
                              className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs sm:text-sm font-semibold disabled:opacity-50 cursor-pointer"
                            >
                              {deleteLoading ? 'Deleting Account' : 'Confirm Delete Account'}
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* ─── TAB 3: NOTIFICATIONS ─── */}
                {activeTab === 'notifications' && (
                  <div className="bg-white border border-slate-200/90 rounded-2xl p-6 shadow-2xs space-y-5">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
                      <div className="flex items-start gap-3">
                        <div className="w-10 h-10 rounded-xl bg-rose-50 text-[#D10043] border border-rose-100 flex items-center justify-center shrink-0">
                          <Bell size={18} />
                        </div>
                        <div>
                          <h2 className="text-base font-semibold text-slate-950">
                            Notifications
                          </h2>
                          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
                            Updates sent to your portal bell and email address
                          </p>
                        </div>
                      </div>
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-semibold w-fit">
                        <Check size={12} />
                        Always On
                      </span>
                    </div>

                    <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 flex items-start gap-3 text-slate-700">
                      <Info size={16} className="text-slate-500 shrink-0 mt-0.5" />
                      <p className="text-xs sm:text-sm leading-relaxed">
                        Important updates are always turned on so you do not miss messages, interview schedules, or account security notices. They appear in the top notification bell and are sent to{' '}
                        <span className="font-semibold text-slate-900 break-all">
                          {formData.email || userEmail}
                        </span>
                        .
                      </p>
                    </div>

                    <div className="space-y-3">
                      {notificationItems.map((item, i) => (
                        <div
                          key={i}
                          className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 p-4 bg-slate-50/80 rounded-xl border border-slate-200/80"
                        >
                          <div className="min-w-0">
                            <h3 className="text-sm font-semibold text-slate-900 leading-snug">
                              {item.title}
                            </h3>
                            <p className="text-xs sm:text-[13px] text-slate-600 mt-0.5 leading-relaxed">
                              {item.desc}
                            </p>
                          </div>
                          <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-full text-xs font-semibold shrink-0">
                            <Check size={12} />
                            On
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </section>
        </main>
      </div>
    </div>
  );
};

export default AccountSettings;
