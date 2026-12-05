import React, { useState, useEffect } from 'react';
import profileService from '../../services/profileService';
import { Helmet } from 'react-helmet-async';
import { useNavigate } from '@/utils/navigation';
import {
  User,
  Mail,
  MapPin,
  Briefcase,
  ShieldCheck,
  Edit3,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  TrendingUp,
  Globe,
  Award,
  Clock,
  FileText,
  Users,
  Building2,
  Phone,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Lock,
  MessageSquare,
  Sliders,
  FileUp,
  Sparkles,
} from 'lucide-react';
import Header from '../../components/layout/Header';
import Sidebar from '../../components/layout/Sidebar';
import { useDispatch, useSelector } from 'react-redux';
import { updateProfileImage } from '../../redux/slices/authSlice';
import { RootState } from '../../redux/store';

interface UserProfileData {
  id?: number;
  fullname?: string;
  email?: string;
  current_job_title?: string;
  position?: string;
  location?: string;
  address?: string;
  bio?: string;
  phone?: string;
  profile_image_url?: string;
  resume_url?: string;
  skills?: string[];
  highest_degree?: string;
  university?: string;
  experience_years?: number;
  company_name?: string;
  current_company?: string;
  department?: string;
  managed_region?: string;
  applications_count?: number | string;
  interviews_count?: number | string;
  offers_count?: number | string;
  screened_count?: number | string;
  job_posts_count?: number | string;
  reports_count?: number | string;
  users_count?: number | string;
  jobs_count?: number | string;
  audits_count?: number | string;
  governance_scope?: string;
  resumes_count?: number | string;
  active_hr_count?: number | string;
  active_candidates_count?: number | string;
}

const INITIAL_VISIBLE_SKILLS = 10;

const ViewProfile: React.FC = () => {
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const {
    user: authEmail,
    role: authRole,
    profileImageUrl: reduxProfileImageUrl,
  } = useSelector((state: RootState) => state.auth);

  const [profile, setProfile] = useState<UserProfileData | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [skillsExpanded, setSkillsExpanded] = useState<boolean>(false);

  const storedEmail =
    typeof window !== 'undefined' ? localStorage.getItem('saved_email') : null;
  const storedRole =
    typeof window !== 'undefined' ? localStorage.getItem('role') : null;
  const userId =
    typeof window !== 'undefined' ? localStorage.getItem('user_id') : null;

  const userEmail = profile?.email || authEmail || storedEmail || 'Not added yet';
  const userRole = (authRole || storedRole || 'CANDIDATE').toUpperCase();

  useEffect(() => {
    const fetchProfile = async () => {
      if (!userId) {
        setLoading(false);
        return;
      }
      try {
        const response = await profileService.getProfile(userRole, userId);
        const data = response.data;
        if (data.id === parseInt(userId, 10) && data.profile_image_url) {
          dispatch(updateProfileImage(data.profile_image_url));
        }
        setProfile(data);
      } catch (err) {
        console.error('Failed to fetch profile:', err);
      } finally {
        setLoading(false);
      }
    };
    fetchProfile();
  }, [userRole, userId, dispatch]);

  const isCandidate = userRole === 'CANDIDATE';
  const isHR = userRole === 'HR';
  const isAdmin = userRole === 'ADMIN';

  const roleLabel = isAdmin ? 'Admin' : isHR ? 'HR Staff' : 'Candidate';
  const portalLabel = isAdmin
    ? 'Admin Portal'
    : isHR
      ? 'HR Portal'
      : 'Candidate Portal';
  const settingsPath = isAdmin
    ? '/admin/settings'
    : isHR
      ? '/hr/settings'
      : '/candidate/settings';
  const displayAvatar = profile?.profile_image_url || reduxProfileImageUrl || '';

  const displayName =
    profile?.fullname ||
    (isCandidate ? 'Candidate Account' : isHR ? 'HR Recruiter' : 'Company Administrator');
  const displayTitle =
    profile?.position ||
    profile?.current_job_title ||
    (isCandidate ? 'Applicant' : isHR ? 'HR Recruiter' : 'Company Administrator');
  const displayLocation =
    profile?.location ||
    (isAdmin ? 'Sto. Tomas Plant and Head Office, Batangas' : 'Not added yet');
  const displayBio =
    profile?.bio ||
    (isCandidate
      ? 'No summary added yet. Go to Account Settings to add a short introduction, your work background, and your skills.'
      : isHR
        ? 'Manages open job postings, reviews candidate resumes, and schedules interviews for Mariwasa Siam Ceramics.'
        : 'Manages staff and candidate accounts, job postings, and resume scoring settings for Mariwasa Siam Ceramics.');

  const stats = isCandidate
    ? [
        {
          label: 'Applications',
          value: profile?.applications_count ?? 0,
          icon: <FileText size={18} />,
          iconBg: 'bg-rose-50 text-[#D10043] border-rose-100',
        },
        {
          label: 'Interviews',
          value: profile?.interviews_count ?? 0,
          icon: <Calendar size={18} />,
          iconBg: 'bg-violet-50 text-violet-600 border-violet-100',
        },
        {
          label: 'Job Offers',
          value: profile?.offers_count ?? 0,
          icon: <Award size={18} />,
          iconBg: 'bg-emerald-50 text-emerald-600 border-emerald-100',
        },
      ]
    : isHR
      ? [
          {
            label: 'Applicants Screened',
            value: profile?.screened_count ?? 0,
            icon: <Users size={18} />,
            iconBg: 'bg-rose-50 text-[#D10043] border-rose-100',
          },
          {
            label: 'Job Postings',
            value: profile?.job_posts_count ?? 0,
            icon: <Briefcase size={18} />,
            iconBg: 'bg-blue-50 text-blue-600 border-blue-100',
          },
          {
            label: 'Interviews Scheduled',
            value: profile?.reports_count ?? 0,
            icon: <Calendar size={18} />,
            iconBg: 'bg-emerald-50 text-emerald-600 border-emerald-100',
          },
        ]
      : [
          {
            label: 'User Accounts',
            value: profile?.users_count ?? 0,
            icon: <Users size={18} />,
            iconBg: 'bg-rose-50 text-[#D10043] border-rose-100',
          },
          {
            label: 'Job Postings',
            value: profile?.jobs_count ?? 0,
            icon: <Briefcase size={18} />,
            iconBg: 'bg-blue-50 text-blue-600 border-blue-100',
          },
          {
            label: 'Resumes Received',
            value: profile?.resumes_count ?? 0,
            icon: <FileText size={18} />,
            iconBg: 'bg-emerald-50 text-emerald-600 border-emerald-100',
          },
        ];

  const experienceDisplay =
    profile?.experience_years !== undefined && profile?.experience_years !== null
      ? profile.experience_years === 0
        ? 'Entry level (0 years)'
        : `${profile.experience_years} ${profile.experience_years === 1 ? 'year' : 'years'}`
      : 'Not added yet';

  const educationDisplay = profile?.highest_degree
    ? profile?.university
      ? `${profile.highest_degree} — ${profile.university}`
      : profile.highest_degree
    : profile?.university || 'Not added yet';

  const detailsGrid = isCandidate
    ? [
        {
          label: 'Work Experience',
          value: experienceDisplay,
          icon: <Clock size={15} />,
        },
        {
          label: 'Education',
          value: educationDisplay,
          icon: <Award size={15} />,
        },
        {
          label: 'Current or Previous Company',
          value: profile?.current_company || 'Not added yet',
          icon: <Building2 size={15} />,
        },
      ]
    : isHR
      ? [
          {
            label: 'Department',
            value: profile?.department || 'Human Resources',
            icon: <Briefcase size={15} />,
          },
          {
            label: 'Company',
            value: profile?.company_name || 'Mariwasa Siam Ceramics',
            icon: <Building2 size={15} />,
          },
          {
            label: 'Job Title',
            value: profile?.position || 'HR Recruiter',
            icon: <ShieldCheck size={15} />,
          },
        ]
      : [
          {
            label: 'Office / Branch',
            value: profile?.managed_region || 'Main Plant and Head Office',
            icon: <Building2 size={15} />,
          },
          {
            label: 'Department',
            value: profile?.department || 'Administration',
            icon: <Briefcase size={15} />,
          },
          {
            label: 'Main Focus',
            value: profile?.governance_scope || 'All Admin Areas',
            icon: <ShieldCheck size={15} />,
          },
        ];

  const quickLinks = isCandidate
    ? [
        {
          title: 'Open Positions',
          desc: 'Browse active jobs and read full role details.',
          path: '/candidate/findjobs',
          icon: <Briefcase size={17} />,
        },
        {
          title: 'My Applications',
          desc: 'Check your application status and interview dates.',
          path: '/candidate/applicationtracking',
          icon: <FileText size={17} />,
        },
        {
          title: 'Find Job Suggestions',
          desc: 'Upload your resume to see jobs that match your skills.',
          path: '/candidate/apply',
          icon: <FileUp size={17} />,
        },
        {
          title: 'Messages',
          desc: 'Read and reply to messages from the hiring team.',
          path: '/candidate/messages',
          icon: <MessageSquare size={17} />,
        },
      ]
    : isHR
      ? [
          {
            title: 'Screening Portal',
            desc: 'Review applicants, match scores, and shortlists.',
            path: '/hr/screeningportal',
            icon: <Users size={17} />,
          },
          {
            title: 'Interview Scheduling',
            desc: 'Set interview times and manage your schedule.',
            path: '/hr/scheduling',
            icon: <Calendar size={17} />,
          },
          {
            title: 'Job Postings',
            desc: 'Create, update, and close open job positions.',
            path: '/hr/jobs',
            icon: <Briefcase size={17} />,
          },
          {
            title: 'Applicants',
            desc: 'View all candidates who submitted applications.',
            path: '/hr/applicants',
            icon: <FileText size={17} />,
          },
        ]
      : [
          {
            title: 'User Directory',
            desc: 'Manage HR staff and candidate accounts.',
            path: '/admin/users',
            icon: <Users size={17} />,
          },
          {
            title: 'Job Oversight',
            desc: 'Review and manage job postings across departments.',
            path: '/admin/jobmanagement',
            icon: <Briefcase size={17} />,
          },
          {
            title: 'System Config',
            desc: 'Update resume scoring rules and hiring settings.',
            path: '/admin/system-config',
            icon: <Sliders size={17} />,
          },
          {
            title: 'Admin Dashboard',
            desc: 'Check hiring numbers and recent activity.',
            path: '/admin/dashboard',
            icon: <TrendingUp size={17} />,
          },
        ];

  const candidateSkills = Array.isArray(profile?.skills)
    ? profile.skills.filter((s) => typeof s === 'string' && s.trim() !== '')
    : [];
  const hasMoreSkills = candidateSkills.length > INITIAL_VISIBLE_SKILLS;
  const visibleSkills = skillsExpanded
    ? candidateSkills
    : candidateSkills.slice(0, INITIAL_VISIBLE_SKILLS);
  const hiddenSkillCount = Math.max(0, candidateSkills.length - INITIAL_VISIBLE_SKILLS);

  return (
    <div className="bg-slate-50 text-slate-900 antialiased min-h-screen font-['Inter',_sans-serif] flex flex-col">
      <Helmet>
        <title>My Profile | Mariwasa Recruitment</title>
      </Helmet>

      <Header />

      <div className="flex flex-1">
        <Sidebar />

        <main className="flex-grow min-w-0 w-full">
          {/* Clean Executive Page Header */}
          <section className="bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8 py-5 sm:py-6">
            <div className="max-w-[1280px] mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => navigate(-1)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 hover:text-slate-900 text-xs font-medium transition-colors cursor-pointer"
                  >
                    <ArrowLeft size={13} />
                    <span>Back</span>
                  </button>
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-rose-50 text-[#D10043] border border-rose-100">
                    {roleLabel} Profile
                  </span>
                </div>
                <h1 className="text-xl sm:text-2xl font-semibold text-slate-950 tracking-tight pt-0.5">
                  My Profile
                </h1>
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                  Review your personal details, contact information, and account overview.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={() => navigate(`${settingsPath}?tab=security`)}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
                >
                  <Lock size={14} className="text-slate-500" />
                  <span>Password &amp; Sign-In</span>
                </button>
                <button
                  type="button"
                  onClick={() => navigate(settingsPath)}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#D10043] hover:bg-[#b00038] text-white text-xs sm:text-sm font-semibold transition-colors shadow-2xs cursor-pointer"
                >
                  <Edit3 size={14} />
                  <span>Edit Profile</span>
                </button>
              </div>
            </div>
          </section>

          {/* Main Content Container */}
          <section className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
            {loading ? (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 animate-pulse">
                <div className="lg:col-span-4 space-y-6">
                  <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
                    <div className="w-20 h-20 rounded-2xl bg-slate-200 mx-auto" />
                    <div className="h-5 bg-slate-200 rounded w-1/2 mx-auto" />
                    <div className="h-4 bg-slate-100 rounded w-2/3 mx-auto" />
                    <div className="h-10 bg-slate-100 rounded-xl" />
                  </div>
                  <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
                    <div className="h-4 bg-slate-200 rounded w-1/3" />
                    <div className="h-10 bg-slate-100 rounded-xl" />
                    <div className="h-10 bg-slate-100 rounded-xl" />
                  </div>
                </div>
                <div className="lg:col-span-8 space-y-6">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    {[1, 2, 3].map((n) => (
                      <div key={n} className="bg-white border border-slate-200 rounded-2xl p-5 h-24" />
                    ))}
                  </div>
                  <div className="bg-white border border-slate-200 rounded-2xl p-6 h-56" />
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                {/* LEFT COLUMN: Identity Card + Contact Details */}
                <div className="lg:col-span-4 space-y-6">
                  {/* Profile Identity Card */}
                  <div className="bg-white border border-slate-200/90 rounded-2xl p-6 shadow-2xs">
                    <div className="flex flex-col items-center text-center">
                      <div className="relative mb-4">
                        <div className="w-24 h-24 rounded-2xl bg-slate-100 border border-slate-200 overflow-hidden flex items-center justify-center text-slate-400">
                          {displayAvatar ? (
                            <img
                              src={displayAvatar}
                              alt={displayName}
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
                              displayAvatar ? 'hidden' : 'flex'
                            }`}
                          >
                            {isCandidate ? (
                              <User size={38} className="text-slate-400" />
                            ) : (
                              <ShieldCheck size={38} className="text-slate-400" />
                            )}
                          </div>
                        </div>
                        <span
                          title="Active Account"
                          className="absolute -bottom-1.5 -right-1.5 w-7 h-7 rounded-xl bg-emerald-500 border-2 border-white flex items-center justify-center shadow-xs"
                        >
                          <CheckCircle2 size={14} className="text-white" strokeWidth={2.5} />
                        </span>
                      </div>

                      <h2 className="text-lg sm:text-xl font-semibold text-slate-950 tracking-tight break-words">
                        {displayName}
                      </h2>
                      <p className="text-sm font-medium text-[#D10043] mt-0.5 break-words">
                        {displayTitle}
                      </p>

                      <div className="mt-3 inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-slate-50 border border-slate-200/80 text-xs font-medium text-slate-600 max-w-full">
                        <MapPin size={13} className="text-slate-400 shrink-0" />
                        <span className="break-words text-left">{displayLocation}</span>
                      </div>
                    </div>

                    <div className="mt-5 pt-5 border-t border-slate-100 space-y-3">
                      <div className="flex items-center justify-between gap-3 text-xs sm:text-[13px]">
                        <span className="text-slate-500 font-medium">Account Type</span>
                        <span className="font-semibold text-slate-900 text-right">{roleLabel}</span>
                      </div>
                      <div className="flex items-center justify-between gap-3 text-xs sm:text-[13px]">
                        <span className="text-slate-500 font-medium">Account Status</span>
                        <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                          Active
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-3 text-xs sm:text-[13px]">
                        <span className="text-slate-500 font-medium">Portal</span>
                        <span className="font-semibold text-slate-900 text-right">{portalLabel}</span>
                      </div>
                    </div>

                    <div className="mt-5 pt-5 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => navigate(settingsPath)}
                        className="w-full py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-semibold transition-colors flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <Edit3 size={14} />
                        <span>Update Profile Details</span>
                      </button>
                    </div>
                  </div>

                  {/* Contact Information Card */}
                  <div className="bg-white border border-slate-200/90 rounded-2xl p-6 shadow-2xs space-y-4">
                    <div>
                      <h3 className="text-sm sm:text-base font-semibold text-slate-950">
                        Contact Information
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Details linked to your account
                      </p>
                    </div>

                    <div className="space-y-3.5 pt-1">
                      <div className="flex items-start gap-3">
                        <div className="w-9 h-9 rounded-xl bg-slate-50 border border-slate-200/80 text-slate-600 flex items-center justify-center shrink-0 mt-0.5">
                          <Mail size={15} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-medium text-slate-500">Email Address</p>
                          <p className="text-xs sm:text-sm font-semibold text-slate-900 break-all mt-0.5 leading-snug">
                            {userEmail}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-start gap-3">
                        <div className="w-9 h-9 rounded-xl bg-slate-50 border border-slate-200/80 text-slate-600 flex items-center justify-center shrink-0 mt-0.5">
                          <Phone size={15} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-medium text-slate-500">Phone Number</p>
                          <p className="text-xs sm:text-sm font-semibold text-slate-900 break-words mt-0.5 leading-snug">
                            {profile?.phone || 'Not added yet'}
                          </p>
                        </div>
                      </div>

                      {isCandidate && profile?.address && (
                        <div className="flex items-start gap-3">
                          <div className="w-9 h-9 rounded-xl bg-slate-50 border border-slate-200/80 text-slate-600 flex items-center justify-center shrink-0 mt-0.5">
                            <MapPin size={15} />
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-medium text-slate-500">Complete Address</p>
                            <p className="text-xs sm:text-sm font-semibold text-slate-900 break-words mt-0.5 leading-snug">
                              {profile.address}
                            </p>
                          </div>
                        </div>
                      )}

                      <div className="flex items-start gap-3">
                        <div className="w-9 h-9 rounded-xl bg-slate-50 border border-slate-200/80 text-slate-600 flex items-center justify-center shrink-0 mt-0.5">
                          <Globe size={15} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-medium text-slate-500">Time Zone</p>
                          <p className="text-xs sm:text-sm font-semibold text-slate-900 mt-0.5 leading-snug">
                            Philippine Time (GMT+8)
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* RIGHT COLUMN: Stats, About & Role Details, Skills / Duties, Quick Links */}
                <div className="lg:col-span-8 space-y-6">
                  {/* Activity Metrics */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    {stats.map((stat, idx) => (
                      <div
                        key={idx}
                        className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-2xs flex items-center gap-4"
                      >
                        <div
                          className={`w-11 h-11 rounded-xl border flex items-center justify-center shrink-0 ${stat.iconBg}`}
                        >
                          {stat.icon}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-2xl font-semibold text-slate-950 tabular-nums leading-tight">
                            {stat.value}
                          </p>
                          <p className="text-xs font-medium text-slate-600 mt-0.5 leading-snug break-words">
                            {stat.label}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* About & Role Details Card */}
                  <div className="bg-white border border-slate-200/90 rounded-2xl p-6 shadow-2xs space-y-5">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-slate-100">
                      <div>
                        <h3 className="text-base font-semibold text-slate-950">
                          {isCandidate ? 'About Me' : 'Role Summary'}
                        </h3>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {isCandidate
                            ? 'Your personal summary and background details'
                            : 'Your role, department, and office information'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => navigate(settingsPath)}
                        className="self-start sm:self-auto text-xs font-semibold text-[#D10043] hover:text-[#a80036] hover:underline cursor-pointer"
                      >
                        Edit details
                      </button>
                    </div>

                    <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line break-words">
                      {displayBio}
                    </p>

                    {/* Structured Key Details */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 pt-1">
                      {detailsGrid.map((item, idx) => (
                        <div
                          key={idx}
                          className="rounded-xl bg-slate-50/90 border border-slate-200/80 p-4 space-y-1.5"
                        >
                          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
                            <span className="text-[#D10043] shrink-0">{item.icon}</span>
                            <span>{item.label}</span>
                          </div>
                          <p className="text-sm font-semibold text-slate-900 leading-snug break-words">
                            {item.value}
                          </p>
                        </div>
                      ))}
                    </div>

                    {/* Candidate Skills Section */}
                    {isCandidate && (
                      <div className="pt-5 border-t border-slate-100 space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <Sparkles size={15} className="text-[#D10043]" />
                            <h4 className="text-sm font-semibold text-slate-900">
                              My Skills
                            </h4>
                            <span className="px-2 py-0.5 rounded-md bg-slate-100 text-xs font-semibold text-slate-700 tabular-nums">
                              {candidateSkills.length}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => navigate(settingsPath)}
                            className="text-xs font-semibold text-[#D10043] hover:underline cursor-pointer"
                          >
                            Manage skills
                          </button>
                        </div>

                        {candidateSkills.length === 0 ? (
                          <p className="text-xs sm:text-sm text-slate-500 bg-slate-50 border border-slate-200/80 rounded-xl px-4 py-3">
                            No skills added yet. Add your skills in Account Settings to get better job suggestions.
                          </p>
                        ) : (
                          <div className="flex flex-wrap items-center gap-2">
                            {visibleSkills.map((skill) => (
                              <span
                                key={skill}
                                className="px-3 py-1.5 rounded-lg text-xs sm:text-[13px] font-medium bg-slate-50 border border-slate-200 text-slate-800 break-words"
                              >
                                {skill}
                              </span>
                            ))}
                            {hasMoreSkills && (
                              <button
                                type="button"
                                aria-expanded={skillsExpanded}
                                onClick={() => setSkillsExpanded((prev) => !prev)}
                                className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                                  skillsExpanded
                                    ? 'bg-slate-900 text-white border-slate-900 hover:bg-slate-800'
                                    : 'bg-rose-50 text-[#D10043] border-rose-200 hover:bg-rose-100'
                                }`}
                              >
                                <span>
                                  {skillsExpanded ? 'Show less' : `+${hiddenSkillCount} more`}
                                </span>
                                {skillsExpanded ? (
                                  <ChevronUp size={13} />
                                ) : (
                                  <ChevronDown size={13} />
                                )}
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Admin Main Duties */}
                    {isAdmin && (
                      <div className="pt-5 border-t border-slate-100 space-y-3">
                        <h4 className="text-sm font-semibold text-slate-900">
                          Main Admin Duties
                        </h4>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div className="p-3.5 bg-slate-50/90 border border-slate-200/80 rounded-xl flex items-start gap-3">
                            <div className="w-8 h-8 rounded-lg bg-rose-50 text-[#D10043] border border-rose-100 flex items-center justify-center shrink-0 mt-0.5">
                              <Users size={15} />
                            </div>
                            <div className="min-w-0">
                              <p className="text-xs sm:text-sm font-semibold text-slate-900">
                                User Accounts
                              </p>
                              <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                                Add accounts, assign roles, and turn access on or off.
                              </p>
                            </div>
                          </div>

                          <div className="p-3.5 bg-slate-50/90 border border-slate-200/80 rounded-xl flex items-start gap-3">
                            <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 border border-blue-100 flex items-center justify-center shrink-0 mt-0.5">
                              <Briefcase size={15} />
                            </div>
                            <div className="min-w-0">
                              <p className="text-xs sm:text-sm font-semibold text-slate-900">
                                Job Postings
                              </p>
                              <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                                Create, update, and close open job listings.
                              </p>
                            </div>
                          </div>

                          <div className="p-3.5 bg-slate-50/90 border border-slate-200/80 rounded-xl flex items-start gap-3">
                            <div className="w-8 h-8 rounded-lg bg-violet-50 text-violet-600 border border-violet-100 flex items-center justify-center shrink-0 mt-0.5">
                              <Sliders size={15} />
                            </div>
                            <div className="min-w-0">
                              <p className="text-xs sm:text-sm font-semibold text-slate-900">
                                Resume Scoring
                              </p>
                              <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                                Set how candidate resumes are scored and matched to jobs.
                              </p>
                            </div>
                          </div>

                          <div className="p-3.5 bg-slate-50/90 border border-slate-200/80 rounded-xl flex items-start gap-3">
                            <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 border border-emerald-100 flex items-center justify-center shrink-0 mt-0.5">
                              <TrendingUp size={15} />
                            </div>
                            <div className="min-w-0">
                              <p className="text-xs sm:text-sm font-semibold text-slate-900">
                                Reports &amp; History
                              </p>
                              <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                                Check hiring counts and recent changes made in the portal.
                              </p>
                            </div>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Quick Links Card */}
                  <div className="bg-white border border-slate-200/90 rounded-2xl p-6 shadow-2xs space-y-4">
                    <div>
                      <h3 className="text-base font-semibold text-slate-950">Quick Links</h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Open the main pages for your {roleLabel.toLowerCase()} account
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {quickLinks.map((link) => (
                        <button
                          key={link.path}
                          type="button"
                          onClick={() => navigate(link.path)}
                          className="group text-left p-4 rounded-xl bg-slate-50/80 hover:bg-white border border-slate-200/80 hover:border-slate-300 hover:shadow-xs transition-all flex items-start justify-between gap-3 cursor-pointer"
                        >
                          <div className="flex items-start gap-3 min-w-0">
                            <div className="w-9 h-9 rounded-lg bg-white group-hover:bg-rose-50 border border-slate-200/90 group-hover:border-rose-200 text-slate-600 group-hover:text-[#D10043] flex items-center justify-center shrink-0 transition-colors">
                              {link.icon}
                            </div>
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-slate-900 group-hover:text-[#D10043] transition-colors">
                                {link.title}
                              </p>
                              <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                                {link.desc}
                              </p>
                            </div>
                          </div>
                          <ChevronRight
                            size={16}
                            className="text-slate-400 group-hover:text-[#D10043] group-hover:translate-x-0.5 transition-all shrink-0 mt-1"
                          />
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </section>
        </main>
      </div>
    </div>
  );
};

export default ViewProfile;
