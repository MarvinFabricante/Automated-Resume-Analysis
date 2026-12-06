import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  UserPlus,
  Edit,
  Eye,
  EyeOff,
  ShieldCheck,
  UserCheck,
  User as UserIcon,
  Mail,
  Phone,
  MapPin,
  Clock,
  Archive,
  RotateCcw,
  Trash2,
  AlertTriangle,
  CheckCircle2,
  Briefcase,
  FileText,
  Info,
  KeyRound,
} from 'lucide-react';
import { useDrawerScrollLock, useDrawerTransition } from '../../../hooks/useDrawerScrollLock';
import { User } from '../../../types';

export interface AdminManagedUser extends Partial<User> {
  id: number;
  fullname: string;
  email: string;
  role: string;
  is_archived?: boolean;
  is_online?: boolean;
  last_active?: string;
  phone?: string;
  location?: string;
  bio?: string;
  profile_image_url?: string;
}

export interface AdminUserFormData {
  fullname: string;
  email: string;
  role: string;
  password: string;
}

export const renderAdminRoleBadge = (role: string) => {
  const upper = (role || '').toUpperCase();
  if (upper === 'ADMIN') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-lg bg-violet-50 text-violet-700 border border-violet-200/80 whitespace-nowrap">
        <ShieldCheck size={13} className="text-violet-600 shrink-0" />
        <span>Administrator</span>
      </span>
    );
  }
  if (upper === 'HR') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 border border-blue-200/80 whitespace-nowrap">
        <Briefcase size={13} className="text-blue-600 shrink-0" />
        <span>HR Staff</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 border border-slate-200 whitespace-nowrap">
      <UserIcon size={13} className="text-slate-500 shrink-0" />
      <span>Candidate</span>
    </span>
  );
};

export const formatLastActive = (dateStr?: string): string => {
  if (!dateStr) return 'Never signed in';
  const parsed = new Date(dateStr);
  if (Number.isNaN(parsed.getTime())) return 'Never signed in';
  return parsed.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
};

/* ───────────────────────────────────────────────────────────────────────────
 * 1. VIEW USER ACCOUNT DETAILS — RIGHT-SIDE SLIDE-OVER DRAWER
 * ─────────────────────────────────────────────────────────────────────────── */
interface ViewUserAccountDrawerProps {
  isOpen: boolean;
  user: AdminManagedUser | null;
  currentUserEmail: string;
  onClose: () => void;
  onEdit: (user: AdminManagedUser) => void;
  onRoleChange: (user: AdminManagedUser, newRole: string) => void;
  onSuspend: (user: AdminManagedUser) => void;
  onRestore: (user: AdminManagedUser) => void;
  onDelete: (user: AdminManagedUser) => void;
}

export const ViewUserAccountDrawer: React.FC<ViewUserAccountDrawerProps> = ({
  isOpen,
  user,
  currentUserEmail,
  onClose,
  onEdit,
  onRoleChange,
  onSuspend,
  onRestore,
  onDelete,
}) => {
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const scrollBodyRef = useRef<HTMLDivElement | null>(null);
  const lastUserRef = useRef<AdminManagedUser | null>(null);

  if (user) {
    lastUserRef.current = user;
  }

  const displayUser = user || lastUserRef.current;
  const activeOpen = Boolean(isOpen && user);

  const { shouldRender, isVisible } = useDrawerTransition(activeOpen, 300);

  useDrawerScrollLock({
    isOpen: activeOpen,
    isRendered: shouldRender,
    backdropRef,
    onEscape: onClose,
  });

  useEffect(() => {
    if (activeOpen && scrollBodyRef.current) {
      scrollBodyRef.current.scrollTop = 0;
    }
  }, [activeOpen, displayUser?.id]);

  if (!shouldRender || !displayUser || typeof document === 'undefined') {
    return null;
  }

  const isCurrentUser = displayUser.email === currentUserEmail;
  const roleUpper = (displayUser.role || '').toUpperCase();
  const alternateRole = roleUpper === 'HR' ? 'CANDIDATE' : 'HR';

  return createPortal(
    <div
      className={`fixed inset-0 z-[70] flex justify-end overflow-hidden ${
        isVisible ? 'pointer-events-auto' : 'pointer-events-none'
      }`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="view-user-drawer-title"
    >
      {/* Dimmed Backdrop */}
      <div
        ref={backdropRef}
        aria-hidden="true"
        onClick={onClose}
        className={`fixed inset-0 bg-slate-950/40 backdrop-blur-[2px] transition-opacity duration-300 ease-out touch-none overscroll-none ${
          isVisible ? 'opacity-100' : 'opacity-0'
        }`}
      />

      {/* Right-Side Slide-Over Panel */}
      <aside
        className={`relative z-10 w-full max-w-[600px] h-full bg-white shadow-[-16px_0_48px_rgba(15,23,42,0.16)] border-l border-slate-200/90 flex flex-col overflow-hidden overscroll-contain transform transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform ${
          isVisible ? 'translate-x-0' : 'translate-x-full'
        }`}
      >
        {/* Top Utility Bar */}
        <div className="shrink-0 px-5 sm:px-6 py-3.5 border-b border-slate-200/80 bg-white flex items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="inline-flex items-center px-2.5 py-1 rounded-md bg-slate-100 border border-slate-200/80 text-xs font-mono font-semibold text-slate-700">
              Account #{displayUser.id}
            </span>
            {displayUser.is_archived ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                Suspended
              </span>
            ) : displayUser.is_online ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                Active Now
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                Active Account (Offline)
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close user account drawer"
            title="Close (Esc)"
            className="h-9 w-9 inline-flex items-center justify-center rounded-lg border border-slate-200/80 text-slate-400 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
          >
            <X size={18} />
          </button>
        </div>

        {/* Identity Header */}
        <header className="shrink-0 px-5 sm:px-6 py-5 border-b border-slate-200/80 bg-white">
          <div className="flex items-start gap-4">
            <div className="relative shrink-0">
              <div
                className={`w-16 h-16 rounded-2xl flex items-center justify-center overflow-hidden border text-xl font-semibold ${
                  displayUser.profile_image_url
                    ? 'border-slate-200 bg-slate-50'
                    : displayUser.is_archived
                      ? 'bg-amber-50 text-amber-700 border-amber-200'
                      : roleUpper === 'HR'
                        ? 'bg-blue-50 text-blue-700 border-blue-200'
                        : 'bg-rose-50 text-[#D10043] border-rose-200'
                }`}
              >
                {displayUser.profile_image_url ? (
                  <img
                    src={displayUser.profile_image_url}
                    alt={displayUser.fullname}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  displayUser.fullname?.charAt(0).toUpperCase() || 'U'
                )}
              </div>
              {displayUser.is_online && !displayUser.is_archived && (
                <span
                  title="Online now"
                  className="absolute -bottom-1 -right-1 w-4 h-4 bg-emerald-500 border-2 border-white rounded-full"
                />
              )}
            </div>

            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  id="view-user-drawer-title"
                  className="text-lg sm:text-xl font-semibold text-slate-950 tracking-tight leading-snug break-words"
                >
                  {displayUser.fullname || 'Unnamed Account'}
                </h2>
                {isCurrentUser && (
                  <span className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-700">
                    Your Account
                  </span>
                )}
              </div>
              <p className="text-xs sm:text-sm text-slate-600 break-all leading-snug">
                {displayUser.email}
              </p>
              <div className="pt-0.5">{renderAdminRoleBadge(displayUser.role)}</div>
            </div>
          </div>
        </header>

        {/* Scrollable Content Body */}
        <div
          ref={scrollBodyRef}
          className="flex-1 overflow-y-auto overscroll-contain bg-[#F8FAFC] px-5 sm:px-6 py-5 space-y-5"
        >
          {/* Account Summary Facts */}
          <section className="rounded-xl bg-white border border-slate-200/85 p-5 shadow-2xs space-y-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Account Summary</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Core status, role, and recent sign-in activity
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-xl bg-slate-50/90 border border-slate-200/80 p-3.5">
                <span className="block text-xs font-medium text-slate-500">Account ID</span>
                <span className="block text-sm font-semibold text-slate-900 mt-1 font-mono">
                  #{displayUser.id}
                </span>
              </div>

              <div className="rounded-xl bg-slate-50/90 border border-slate-200/80 p-3.5">
                <span className="block text-xs font-medium text-slate-500">Account Role</span>
                <span className="block text-sm font-semibold text-slate-900 mt-1">
                  {roleUpper === 'HR'
                    ? 'HR Staff'
                    : roleUpper === 'ADMIN'
                      ? 'Administrator'
                      : 'Candidate'}
                </span>
              </div>

              <div className="rounded-xl bg-slate-50/90 border border-slate-200/80 p-3.5">
                <span className="block text-xs font-medium text-slate-500">Access Status</span>
                <span className="block text-sm font-semibold text-slate-900 mt-1">
                  {displayUser.is_archived
                    ? 'Access Suspended'
                    : displayUser.is_online
                      ? 'Online Now'
                      : 'Active (Currently Offline)'}
                </span>
              </div>

              <div className="rounded-xl bg-slate-50/90 border border-slate-200/80 p-3.5">
                <span className="block text-xs font-medium text-slate-500">Last Signed In</span>
                <span className="block text-sm font-semibold text-slate-900 mt-1 break-words">
                  {formatLastActive(displayUser.last_active)}
                </span>
              </div>
            </div>
          </section>

          {/* Contact & Profile Details */}
          <section className="rounded-xl bg-white border border-slate-200/85 p-5 shadow-2xs space-y-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Contact &amp; Profile Details</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Information saved on this person&apos;s account
              </p>
            </div>

            <div className="space-y-3">
              <div className="flex items-start gap-3 p-3.5 rounded-xl bg-slate-50/85 border border-slate-200/80">
                <div className="w-8 h-8 rounded-lg bg-white border border-slate-200 text-slate-500 flex items-center justify-center shrink-0 mt-0.5">
                  <Mail size={15} />
                </div>
                <div className="min-w-0 flex-1">
                  <span className="block text-xs font-medium text-slate-500">Email Address</span>
                  <span className="block text-sm font-semibold text-slate-900 mt-0.5 break-all leading-snug">
                    {displayUser.email}
                  </span>
                </div>
              </div>

              <div className="flex items-start gap-3 p-3.5 rounded-xl bg-slate-50/85 border border-slate-200/80">
                <div className="w-8 h-8 rounded-lg bg-white border border-slate-200 text-slate-500 flex items-center justify-center shrink-0 mt-0.5">
                  <Phone size={15} />
                </div>
                <div className="min-w-0 flex-1">
                  <span className="block text-xs font-medium text-slate-500">Phone Number</span>
                  <span className="block text-sm font-semibold text-slate-900 mt-0.5 break-words leading-snug">
                    {displayUser.phone || 'Not provided'}
                  </span>
                </div>
              </div>

              <div className="flex items-start gap-3 p-3.5 rounded-xl bg-slate-50/85 border border-slate-200/80">
                <div className="w-8 h-8 rounded-lg bg-white border border-slate-200 text-slate-500 flex items-center justify-center shrink-0 mt-0.5">
                  <MapPin size={15} />
                </div>
                <div className="min-w-0 flex-1">
                  <span className="block text-xs font-medium text-slate-500">Location</span>
                  <span className="block text-sm font-semibold text-slate-900 mt-0.5 break-words leading-snug">
                    {displayUser.location || 'Not provided'}
                  </span>
                </div>
              </div>

              {displayUser.bio && (
                <div className="flex items-start gap-3 p-3.5 rounded-xl bg-slate-50/85 border border-slate-200/80">
                  <div className="w-8 h-8 rounded-lg bg-white border border-slate-200 text-slate-500 flex items-center justify-center shrink-0 mt-0.5">
                    <FileText size={15} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <span className="block text-xs font-medium text-slate-500">Profile Summary</span>
                    <p className="text-sm text-slate-700 mt-1 leading-relaxed whitespace-pre-line break-words">
                      {displayUser.bio}
                    </p>
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* Role & Access Controls */}
          {!isCurrentUser && (
            <section className="rounded-xl bg-white border border-slate-200/85 p-5 shadow-2xs space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Role &amp; Access Controls</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Change portal role or turn account sign-in access on or off
                </p>
              </div>

              <div className="space-y-3">
                <div className="p-3.5 rounded-xl bg-slate-50/90 border border-slate-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="text-xs sm:text-sm font-semibold text-slate-900">
                      Switch Role to {alternateRole === 'HR' ? 'HR Staff' : 'Candidate'}
                    </p>
                    <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                      {alternateRole === 'HR'
                        ? 'Grants access to the HR screening, scheduling, and job management workspace.'
                        : 'Moves this account to the Candidate Portal with applicant-only permissions.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onRoleChange(displayUser, alternateRole)}
                    className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold shrink-0 transition-colors cursor-pointer"
                  >
                    Change Role
                  </button>
                </div>

                {roleUpper !== 'CANDIDATE' && (
                  <div className="p-3.5 rounded-xl bg-rose-50/60 border border-rose-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <p className="text-xs sm:text-sm font-semibold text-rose-950">
                        Delete Account Permanently
                      </p>
                      <p className="text-xs text-rose-800/80 mt-0.5 leading-relaxed">
                        Permanently removes this HR staff account. This action cannot be undone.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onDelete(displayUser)}
                      className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold shrink-0 transition-colors cursor-pointer"
                    >
                      <Trash2 size={13} />
                      <span>Delete Account</span>
                    </button>
                  </div>
                )}
              </div>
            </section>
          )}
        </div>

        {/* Sticky Drawer Footer */}
        <footer className="shrink-0 px-4 sm:px-6 py-3.5 sm:py-4 border-t border-slate-200/80 bg-white flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="w-full sm:w-auto px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs sm:text-sm font-semibold transition-colors cursor-pointer text-center"
          >
            Close
          </button>

          <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 w-full sm:w-auto">
            {!isCurrentUser &&
              (displayUser.is_archived ? (
                <button
                  type="button"
                  onClick={() => onRestore(displayUser)}
                  className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw size={14} />
                  <span>Restore Access</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onSuspend(displayUser)}
                  className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Archive size={14} />
                  <span>Suspend Access</span>
                </button>
              ))}

            <button
              type="button"
              onClick={() => {
                const target = displayUser;
                onClose();
                onEdit(target);
              }}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#D10043] hover:bg-[#b00038] text-white text-xs sm:text-sm font-semibold transition-colors shadow-2xs cursor-pointer whitespace-nowrap"
            >
              <Edit size={14} />
              <span>Edit Account</span>
            </button>
          </div>
        </footer>
      </aside>
    </div>,
    document.body
  );
};

/* ───────────────────────────────────────────────────────────────────────────
 * 2. CREATE / EDIT USER ACCOUNT — RIGHT-SIDE SLIDE-OVER DRAWER
 * ─────────────────────────────────────────────────────────────────────────── */
interface UserAccountFormDrawerProps {
  isOpen: boolean;
  mode: 'create' | 'edit';
  editingUser?: AdminManagedUser | null;
  formData: AdminUserFormData;
  onChange: (next: AdminUserFormData) => void;
  onSubmit: (e: React.FormEvent) => void;
  onClose: () => void;
  isSubmitting: boolean;
  errorMessage: string | null;
}

export const UserAccountFormDrawer: React.FC<UserAccountFormDrawerProps> = ({
  isOpen,
  mode,
  editingUser,
  formData,
  onChange,
  onSubmit,
  onClose,
  isSubmitting,
  errorMessage,
}) => {
  const [showPassword, setShowPassword] = useState(false);
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const scrollBodyRef = useRef<HTMLDivElement | null>(null);

  const { shouldRender, isVisible } = useDrawerTransition(isOpen, 300);

  useDrawerScrollLock({
    isOpen,
    isRendered: shouldRender,
    backdropRef,
    onEscape: onClose,
  });

  useEffect(() => {
    if (isOpen) {
      setShowPassword(false);
      if (scrollBodyRef.current) {
        scrollBodyRef.current.scrollTop = 0;
      }
    }
  }, [isOpen, mode, editingUser?.id]);

  if (!shouldRender || typeof document === 'undefined') {
    return null;
  }

  const isCreate = mode === 'create';

  return createPortal(
    <div
      className={`fixed inset-0 z-[70] flex justify-end overflow-hidden ${
        isVisible ? 'pointer-events-auto' : 'pointer-events-none'
      }`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="user-form-drawer-title"
    >
      {/* Dimmed Backdrop */}
      <div
        ref={backdropRef}
        aria-hidden="true"
        onClick={onClose}
        className={`fixed inset-0 bg-slate-950/40 backdrop-blur-[2px] transition-opacity duration-300 ease-out touch-none overscroll-none ${
          isVisible ? 'opacity-100' : 'opacity-0'
        }`}
      />

      {/* Right-Side Slide-Over Drawer */}
      <aside
        className={`relative z-10 w-full max-w-[540px] h-full bg-white shadow-[-16px_0_48px_rgba(15,23,42,0.16)] border-l border-slate-200/90 flex flex-col overflow-hidden overscroll-contain transform transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform ${
          isVisible ? 'translate-x-0' : 'translate-x-full'
        }`}
      >
        {/* Sticky Drawer Header */}
        <header className="shrink-0 px-5 sm:px-6 py-4 border-b border-slate-200/80 bg-white flex items-start justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <div
              className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 mt-0.5 ${
                isCreate
                  ? 'bg-rose-50 text-[#D10043] border-rose-100'
                  : 'bg-blue-50 text-blue-600 border-blue-100'
              }`}
            >
              {isCreate ? <UserPlus size={18} /> : <Edit size={18} />}
            </div>
            <div className="min-w-0">
              <h2
                id="user-form-drawer-title"
                className="text-base sm:text-lg font-semibold text-slate-950 tracking-tight leading-snug"
              >
                {isCreate ? 'Create User Account' : 'Edit User Account'}
              </h2>
              <p className="text-xs sm:text-[13px] text-slate-500 mt-0.5 leading-relaxed">
                {isCreate
                  ? 'Add a new HR staff member or candidate account to the portal.'
                  : `Update account details, role, or password for ${editingUser?.fullname || 'this account'}.`}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close form drawer"
            title="Close (Esc)"
            className="h-9 w-9 inline-flex items-center justify-center rounded-lg border border-slate-200/80 text-slate-400 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
          >
            <X size={18} />
          </button>
        </header>

        {/* Form Wrapping Body + Sticky Footer */}
        <form onSubmit={onSubmit} className="flex-1 min-h-0 flex flex-col overflow-hidden">
          <div
            ref={scrollBodyRef}
            className="flex-1 overflow-y-auto overscroll-contain bg-[#F8FAFC] px-5 sm:px-6 py-5 space-y-5"
          >
            {/* Inline Validation / Server Error Banner */}
            {errorMessage && (
              <div
                role="alert"
                className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs sm:text-sm text-rose-800 flex items-start gap-2.5"
              >
                <AlertTriangle size={16} className="text-rose-600 shrink-0 mt-0.5" />
                <span className="leading-relaxed break-words">{errorMessage}</span>
              </div>
            )}

            {/* Account Identity Section */}
            <section className="rounded-xl bg-white border border-slate-200/85 p-5 shadow-2xs space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Account Details</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Name and email address used to sign in
                </p>
              </div>

              <div className="space-y-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="drawer-user-fullname"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Full Name <span className="text-[#D10043]">*</span>
                  </label>
                  <input
                    id="drawer-user-fullname"
                    type="text"
                    required
                    value={formData.fullname}
                    onChange={(e) => onChange({ ...formData, fullname: e.target.value })}
                    placeholder="e.g. Maria Santos"
                    className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#D10043] focus:ring-4 focus:ring-[#D10043]/10 transition-all"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="drawer-user-email"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Email Address <span className="text-[#D10043]">*</span>
                  </label>
                  <input
                    id="drawer-user-email"
                    type="email"
                    required
                    value={formData.email}
                    onChange={(e) => onChange({ ...formData, email: e.target.value })}
                    placeholder="name@mariwasa.com"
                    className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#D10043] focus:ring-4 focus:ring-[#D10043]/10 transition-all"
                  />
                </div>
              </div>
            </section>

            {/* Password Section */}
            <section className="rounded-xl bg-white border border-slate-200/85 p-5 shadow-2xs space-y-4">
              <div className="flex items-start gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-slate-100 text-slate-600 flex items-center justify-center shrink-0 mt-0.5">
                  <KeyRound size={15} />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    {isCreate ? 'Temporary Password' : 'Reset Password (Optional)'}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                    {isCreate
                      ? 'Set an initial password of at least 8 characters. The user can change it later in Account Settings.'
                      : 'Leave this field blank to keep the user\u2019s existing password unchanged.'}
                  </p>
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="drawer-user-password"
                  className="block text-xs font-semibold text-slate-700"
                >
                  {isCreate ? 'Password' : 'New Password'}
                  {isCreate && <span className="text-[#D10043]"> *</span>}
                </label>
                <div className="relative">
                  <input
                    id="drawer-user-password"
                    type={showPassword ? 'text' : 'password'}
                    required={isCreate}
                    minLength={isCreate || formData.password ? 8 : undefined}
                    value={formData.password}
                    onChange={(e) => onChange({ ...formData, password: e.target.value })}
                    placeholder={
                      isCreate
                        ? 'Enter at least 8 characters'
                        : 'Enter new password (minimum 8 characters)'
                    }
                    className="w-full px-3.5 py-2.5 pr-11 bg-white border border-slate-300 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#D10043] focus:ring-4 focus:ring-[#D10043]/10 transition-all"
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>
            </section>

            {/* Account Role Selection Cards */}
            <section className="rounded-xl bg-white border border-slate-200/85 p-5 shadow-2xs space-y-3.5">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Account Role</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Choose which portal and tools this account can access
                </p>
              </div>

              <div className="space-y-2.5">
                {[
                  {
                    value: 'HR',
                    title: 'HR Staff',
                    desc: 'Can post jobs, screen resumes, shortlist applicants, schedule interviews, and message candidates.',
                    icon: <Briefcase size={16} />,
                  },
                  {
                    value: 'CANDIDATE',
                    title: 'Candidate',
                    desc: 'Can browse open positions, upload a resume, apply for jobs, and track application status.',
                    icon: <UserIcon size={16} />,
                  },
                ].map((opt) => {
                  const selected = formData.role === opt.value;
                  return (
                    <label
                      key={opt.value}
                      className={`flex items-start gap-3 p-3.5 rounded-xl border transition-all cursor-pointer ${
                        selected
                          ? 'bg-rose-50/50 border-[#D10043] ring-2 ring-[#D10043]/10'
                          : 'bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50/60'
                      }`}
                    >
                      <input
                        type="radio"
                        name="drawer-account-role"
                        value={opt.value}
                        checked={selected}
                        onChange={() => onChange({ ...formData, role: opt.value })}
                        className="mt-1 accent-[#D10043] cursor-pointer"
                      />
                      <div
                        className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                          selected
                            ? 'bg-[#D10043] text-white'
                            : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        {opt.icon}
                      </div>
                      <div className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold text-slate-900">
                          {opt.title}
                        </span>
                        <span className="block text-xs text-slate-600 mt-0.5 leading-relaxed">
                          {opt.desc}
                        </span>
                      </div>
                    </label>
                  );
                })}
              </div>
            </section>
          </div>

          {/* Sticky Footer */}
          <footer className="shrink-0 px-4 sm:px-6 py-3.5 sm:py-4 border-t border-slate-200/80 bg-white grid grid-cols-2 sm:flex items-center sm:justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs sm:text-sm font-semibold transition-colors cursor-pointer text-center"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-5 py-2.5 rounded-xl bg-[#D10043] hover:bg-[#b00038] text-white text-xs sm:text-sm font-semibold transition-colors shadow-2xs disabled:opacity-50 cursor-pointer text-center"
            >
              {isSubmitting
                ? isCreate
                  ? 'Creating Account'
                  : 'Saving Changes'
                : isCreate
                  ? 'Create Account'
                  : 'Save Changes'}
            </button>
          </footer>
        </form>
      </aside>
    </div>,
    document.body
  );
};

/* ───────────────────────────────────────────────────────────────────────────
 * 3. CONFIRM ACCOUNT ACTION — RIGHT-SIDE SLIDE-OVER DRAWER
 * ─────────────────────────────────────────────────────────────────────────── */
export interface ConfirmDrawerState {
  isOpen: boolean;
  title: string;
  subtitle: string;
  message: string;
  consequence: string;
  targetUser: AdminManagedUser | null;
  confirmText: string;
  confirmType: 'danger' | 'primary' | 'warning' | 'success';
  onConfirm: (() => Promise<void> | void) | null;
}

interface ConfirmUserActionDrawerProps {
  state: ConfirmDrawerState;
  onClose: () => void;
}

export const ConfirmUserActionDrawer: React.FC<ConfirmUserActionDrawerProps> = ({
  state,
  onClose,
}) => {
  const [isProcessing, setIsProcessing] = useState(false);
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const lastStateRef = useRef<ConfirmDrawerState>(state);

  if (state.isOpen) {
    lastStateRef.current = state;
  }

  const display = state.isOpen ? state : lastStateRef.current;
  const { shouldRender, isVisible } = useDrawerTransition(state.isOpen, 280);

  useDrawerScrollLock({
    isOpen: state.isOpen,
    isRendered: shouldRender,
    backdropRef,
    onEscape: isProcessing ? undefined : onClose,
    disableEscape: isProcessing,
  });

  if (!shouldRender || typeof document === 'undefined') {
    return null;
  }

  const toneConfig =
    display.confirmType === 'danger'
      ? {
          iconBg: 'bg-rose-50 text-rose-600 border-rose-200',
          icon: <Trash2 size={18} />,
          btnClass: 'bg-rose-600 hover:bg-rose-700 text-white',
          calloutBg: 'bg-rose-50/80 border-rose-200 text-rose-900',
        }
      : display.confirmType === 'warning'
        ? {
            iconBg: 'bg-amber-50 text-amber-600 border-amber-200',
            icon: <Archive size={18} />,
            btnClass: 'bg-amber-600 hover:bg-amber-700 text-white',
            calloutBg: 'bg-amber-50/80 border-amber-200 text-amber-900',
          }
        : display.confirmType === 'success'
          ? {
              iconBg: 'bg-emerald-50 text-emerald-600 border-emerald-200',
              icon: <RotateCcw size={18} />,
              btnClass: 'bg-emerald-600 hover:bg-emerald-700 text-white',
              calloutBg: 'bg-emerald-50/80 border-emerald-200 text-emerald-900',
            }
          : {
              iconBg: 'bg-blue-50 text-blue-600 border-blue-200',
              icon: <ShieldCheck size={18} />,
              btnClass: 'bg-[#D10043] hover:bg-[#b00038] text-white',
              calloutBg: 'bg-blue-50/80 border-blue-200 text-blue-900',
            };

  const handleConfirmClick = async () => {
    if (isProcessing) return;
    const action = display.onConfirm;
    setIsProcessing(true);
    try {
      if (action) await action();
      onClose();
    } finally {
      setIsProcessing(false);
    }
  };

  return createPortal(
    <div
      className={`fixed inset-0 z-[80] flex justify-end overflow-hidden ${
        isVisible ? 'pointer-events-auto' : 'pointer-events-none'
      }`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-action-drawer-title"
    >
      {/* Dimmed Backdrop */}
      <div
        ref={backdropRef}
        aria-hidden="true"
        onClick={isProcessing ? undefined : onClose}
        className={`fixed inset-0 bg-slate-950/45 backdrop-blur-[2px] transition-opacity duration-250 ease-out touch-none overscroll-none ${
          isVisible ? 'opacity-100' : 'opacity-0'
        }`}
      />

      {/* Right-Side Slide-Over Drawer */}
      <aside
        className={`relative z-10 w-full max-w-[460px] h-full bg-white shadow-[-16px_0_48px_rgba(15,23,42,0.2)] border-l border-slate-200/90 flex flex-col overflow-hidden overscroll-contain transform transition-transform duration-280 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform ${
          isVisible ? 'translate-x-0' : 'translate-x-full'
        }`}
      >
        <header className="shrink-0 px-5 sm:px-6 py-4 border-b border-slate-200/80 bg-white flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div
              className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 mt-0.5 ${toneConfig.iconBg}`}
            >
              {toneConfig.icon}
            </div>
            <div className="min-w-0">
              <h2
                id="confirm-action-drawer-title"
                className="text-base sm:text-lg font-semibold text-slate-950 tracking-tight leading-snug"
              >
                {display.title}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                {display.subtitle}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={isProcessing}
            onClick={onClose}
            aria-label="Close confirmation drawer"
            className="h-9 w-9 inline-flex items-center justify-center rounded-lg border border-slate-200/80 text-slate-400 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer disabled:opacity-40 shrink-0"
          >
            <X size={18} />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto overscroll-contain bg-[#F8FAFC] px-5 sm:px-6 py-5 space-y-4">
          {display.targetUser && (
            <div className="rounded-xl bg-white border border-slate-200/85 p-4 space-y-2">
              <span className="block text-xs font-medium text-slate-500">Selected Account</span>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-slate-950 break-words leading-snug">
                    {display.targetUser.fullname}
                  </p>
                  <p className="text-xs text-slate-600 break-all mt-0.5 leading-snug">
                    {display.targetUser.email}
                  </p>
                </div>
                {renderAdminRoleBadge(display.targetUser.role)}
              </div>
            </div>
          )}

          <div className="rounded-xl bg-white border border-slate-200/85 p-4 space-y-2">
            <h3 className="text-xs font-semibold text-slate-500">Action Summary</h3>
            <p className="text-sm text-slate-700 leading-relaxed break-words">
              {display.message}
            </p>
          </div>

          <div
            className={`rounded-xl border p-4 flex items-start gap-2.5 text-xs sm:text-[13px] leading-relaxed ${toneConfig.calloutBg}`}
          >
            <Info size={16} className="shrink-0 mt-0.5" />
            <span>{display.consequence}</span>
          </div>
        </div>

        <footer className="shrink-0 px-4 sm:px-6 py-3.5 sm:py-4 border-t border-slate-200/80 bg-white grid grid-cols-2 sm:flex items-center sm:justify-end gap-2.5">
          <button
            type="button"
            disabled={isProcessing}
            onClick={onClose}
            className="px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs sm:text-sm font-semibold transition-colors cursor-pointer disabled:opacity-40 text-center"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isProcessing}
            onClick={handleConfirmClick}
            className={`px-5 py-2.5 rounded-xl text-xs sm:text-sm font-semibold transition-colors shadow-2xs disabled:opacity-50 cursor-pointer text-center ${toneConfig.btnClass}`}
          >
            {isProcessing ? 'Processing' : display.confirmText}
          </button>
        </footer>
      </aside>
    </div>,
    document.body
  );
};
