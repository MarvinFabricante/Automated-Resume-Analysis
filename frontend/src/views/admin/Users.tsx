import React, { useState, useMemo, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Helmet } from 'react-helmet-async';
import {
  Search,
  UserPlus,
  MoreVertical,
  Mail,
  ShieldCheck,
  UserCheck,
  UserX,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Clock,
  Archive,
  RotateCcw,
  X,
  Trash2,
  Edit,
  User as UserIcon,
  Eye,
  Download,
  CheckCircle2,
  AlertTriangle,
  Phone,
  MapPin,
  Briefcase,
} from 'lucide-react';
import Header from '../../components/layout/Header';
import Sidebar from '../../components/layout/Sidebar';
import {
  useGetUsersQuery,
  useArchiveUserMutation,
  useUnarchiveUserMutation,
  useChangeUserRoleMutation,
  useCreateUserMutation,
  useUpdateUserMutation,
  useDeleteUserMutation,
} from '../../redux/api/apiSlice';
import { useSelector } from 'react-redux';
import { RootState } from '../../redux/store';
import {
  AdminManagedUser,
  AdminUserFormData,
  ConfirmDrawerState,
  ConfirmUserActionDrawer,
  UserAccountFormDrawer,
  ViewUserAccountDrawer,
  formatLastActive,
  renderAdminRoleBadge,
} from '../../components/modals/admin/UserAccountDrawers';

interface ToastState {
  message: string;
  type: 'success' | 'error';
}

interface RowMenuState {
  user: AdminManagedUser;
  top: number;
  left: number;
  openUpward: boolean;
}

const UsersPage: React.FC = () => {
  const { data: usersData = [], isLoading } = useGetUsersQuery();
  const users = useMemo(
    () => (usersData as AdminManagedUser[]).filter((u) => (u.role || '').toUpperCase() !== 'ADMIN'),
    [usersData]
  );

  const [archiveUser] = useArchiveUserMutation();
  const [unarchiveUser] = useUnarchiveUserMutation();
  const [createUser] = useCreateUserMutation();
  const [updateUser] = useUpdateUserMutation();
  const [deleteUser] = useDeleteUserMutation();
  const [changeUserRole] = useChangeUserRoleMutation();

  const currentUser = useSelector((state: RootState) => state.auth.user);
  const currentUserEmail =
    typeof currentUser === 'string'
      ? currentUser
      : (currentUser as any)?.email || '';

  // Filter & Search States
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [roleFilter, setRoleFilter] = useState<string>('ALL'); // ALL, HR, CANDIDATE
  const [statusFilter, setStatusFilter] = useState<string>('ALL'); // ALL, ACTIVE, ARCHIVED
  const [sortBy, setSortBy] = useState<string>('RECENT'); // RECENT, NAME_ASC, NAME_DESC, ROLE

  // Portal Row Action Menu (never clips inside overflow containers)
  const [rowMenu, setRowMenu] = useState<RowMenuState | null>(null);
  const rowMenuRef = useRef<HTMLDivElement | null>(null);

  // Pagination State
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [itemsPerPage, setItemsPerPage] = useState<number>(10);

  // Right-Side Slide-Over Drawer States
  const [viewingUser, setViewingUser] = useState<AdminManagedUser | null>(null);
  const [isViewDrawerOpen, setIsViewDrawerOpen] = useState<boolean>(false);

  const [formDrawerMode, setFormDrawerMode] = useState<'create' | 'edit'>('create');
  const [isFormDrawerOpen, setIsFormDrawerOpen] = useState<boolean>(false);
  const [editUserData, setEditUserData] = useState<AdminManagedUser | null>(null);
  const [formData, setFormData] = useState<AdminUserFormData>({
    fullname: '',
    email: '',
    role: 'HR',
    password: '',
  });
  const [formSubmitting, setFormSubmitting] = useState<boolean>(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Toast Notification State (with timer cleanup)
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // Confirmation Right-Side Drawer State
  const [confirmDrawer, setConfirmDrawer] = useState<ConfirmDrawerState>({
    isOpen: false,
    title: '',
    subtitle: '',
    message: '',
    consequence: '',
    targetUser: null,
    confirmText: 'Confirm',
    confirmType: 'primary',
    onConfirm: null,
  });

  const showToast = (message: string, type: 'success' | 'error' = 'success') => {
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast({ message, type });
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 4500);
  };

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  // Close portal row menu on outside click, Escape, scroll, or resize
  useEffect(() => {
    if (!rowMenu) return;

    const handlePointerDown = (e: PointerEvent) => {
      if (rowMenuRef.current && rowMenuRef.current.contains(e.target as Node)) {
        return;
      }
      setRowMenu(null);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setRowMenu(null);
    };
    const handleDismiss = () => setRowMenu(null);

    document.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', handleDismiss, true);
    window.addEventListener('resize', handleDismiss);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', handleDismiss, true);
      window.removeEventListener('resize', handleDismiss);
    };
  }, [rowMenu]);

  // Reset pagination when filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, roleFilter, statusFilter, sortBy]);

  // Derived metrics for KPI cards
  const metrics = useMemo(() => {
    const total = users.length;
    const active = users.filter((u) => !u.is_archived).length;
    const archived = users.filter((u) => u.is_archived).length;
    const hr = users.filter((u) => (u.role || '').toUpperCase() === 'HR').length;
    const candidates = users.filter((u) => (u.role || '').toUpperCase() === 'CANDIDATE').length;
    const online = users.filter((u) => u.is_online && !u.is_archived).length;
    return { total, active, archived, hr, candidates, online };
  }, [users]);

  // Filtering & Sorting
  const filteredUsers = useMemo(() => {
    const result = users.filter((user) => {
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const nameMatch = user.fullname?.toLowerCase().includes(q);
        const emailMatch = user.email?.toLowerCase().includes(q);
        const roleMatch = user.role?.toLowerCase().includes(q);
        const phoneMatch = user.phone?.toLowerCase().includes(q);
        const locMatch = user.location?.toLowerCase().includes(q);
        if (!nameMatch && !emailMatch && !roleMatch && !phoneMatch && !locMatch) {
          return false;
        }
      }

      if (roleFilter !== 'ALL' && (user.role || '').toUpperCase() !== roleFilter) {
        return false;
      }

      if (statusFilter === 'ACTIVE' && user.is_archived) return false;
      if (statusFilter === 'ARCHIVED' && !user.is_archived) return false;

      return true;
    });

    result.sort((a, b) => {
      if (sortBy === 'NAME_ASC') {
        return (a.fullname || '').localeCompare(b.fullname || '');
      }
      if (sortBy === 'NAME_DESC') {
        return (b.fullname || '').localeCompare(a.fullname || '');
      }
      if (sortBy === 'ROLE') {
        return (a.role || '').localeCompare(b.role || '');
      }
      if (a.is_online && !b.is_online) return -1;
      if (!a.is_online && b.is_online) return 1;
      const dateA = a.last_active ? new Date(a.last_active).getTime() : 0;
      const dateB = b.last_active ? new Date(b.last_active).getTime() : 0;
      if (dateA !== dateB) return dateB - dateA;
      return (b.id || 0) - (a.id || 0);
    });

    return result;
  }, [users, searchQuery, roleFilter, statusFilter, sortBy]);

  // Hidden suspended matches banner when viewing Active only
  const hiddenArchivedMatchCount = useMemo(() => {
    if (!searchQuery.trim() || statusFilter !== 'ACTIVE') return 0;
    const q = searchQuery.toLowerCase().trim();
    return users.filter(
      (u) =>
        u.is_archived &&
        (u.fullname?.toLowerCase().includes(q) ||
          u.email?.toLowerCase().includes(q) ||
          u.role?.toLowerCase().includes(q))
    ).length;
  }, [users, searchQuery, statusFilter]);

  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    roleFilter !== 'ALL' ||
    statusFilter !== 'ALL' ||
    sortBy !== 'RECENT';

  const resetAllFilters = () => {
    setSearchQuery('');
    setRoleFilter('ALL');
    setStatusFilter('ALL');
    setSortBy('RECENT');
  };

  // Pagination
  const totalPages = Math.max(1, Math.ceil(filteredUsers.length / itemsPerPage));
  const paginatedUsers = useMemo(() => {
    const start = (currentPage - 1) * itemsPerPage;
    return filteredUsers.slice(start, start + itemsPerPage);
  }, [filteredUsers, currentPage, itemsPerPage]);

  // Open View User Drawer
  const openViewDrawer = (user: AdminManagedUser) => {
    setRowMenu(null);
    setViewingUser(user);
    setIsViewDrawerOpen(true);
  };

  // Open Create Account Drawer
  const openCreateDrawer = () => {
    setRowMenu(null);
    setFormDrawerMode('create');
    setEditUserData(null);
    setFormData({ fullname: '', email: '', role: 'HR', password: '' });
    setFormError(null);
    setIsFormDrawerOpen(true);
  };

  // Open Edit Account Drawer
  const openEditDrawer = (user: AdminManagedUser) => {
    setRowMenu(null);
    setFormDrawerMode('edit');
    setEditUserData(user);
    setFormData({
      fullname: user.fullname || '',
      email: user.email || '',
      role: (user.role || 'CANDIDATE').toUpperCase(),
      password: '',
    });
    setFormError(null);
    setIsFormDrawerOpen(true);
  };

  // Open Row Actions Popover Menu positioned safely within viewport
  const openRowActionsMenu = (
    e: React.MouseEvent<HTMLButtonElement>,
    user: AdminManagedUser
  ) => {
    e.stopPropagation();
    if (rowMenu?.user.id === user.id) {
      setRowMenu(null);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const menuWidth = 248;
    const estimatedMenuHeight = 290;
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUpward = spaceBelow < estimatedMenuHeight && rect.top > estimatedMenuHeight;
    const left = Math.max(
      12,
      Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - 12)
    );
    const top = openUpward ? rect.top - 8 : rect.bottom + 8;

    setRowMenu({ user, top, left, openUpward });
  };

  // Confirmation Drawer Triggers
  const handleArchiveConfirm = (user: AdminManagedUser) => {
    setConfirmDrawer({
      isOpen: true,
      title: 'Suspend User Account',
      subtitle: 'Disable sign-in access for this account',
      message: `Are you sure you want to suspend ${user.fullname}? They will be blocked from signing in until an administrator restores their access.`,
      consequence:
        'Their profile history and past records will remain saved, and you can restore access at any time.',
      targetUser: user,
      confirmText: 'Suspend Account',
      confirmType: 'warning',
      onConfirm: async () => {
        try {
          await archiveUser(user.id).unwrap();
          showToast(`Account access suspended for ${user.fullname}.`, 'success');
          if (viewingUser?.id === user.id) {
            setViewingUser((prev) => (prev ? { ...prev, is_archived: true } : null));
          }
        } catch (err: any) {
          showToast(
            err.data?.detail || err.error || err.message || 'Could not suspend account.',
            'error'
          );
        }
      },
    });
  };

  const handleUnarchiveConfirm = (user: AdminManagedUser) => {
    setConfirmDrawer({
      isOpen: true,
      title: 'Restore User Account',
      subtitle: 'Re-enable portal sign-in access',
      message: `Restore active access for ${user.fullname}? They will immediately be able to sign in again with their credentials.`,
      consequence:
        'Their existing role and saved profile details will remain unchanged.',
      targetUser: user,
      confirmText: 'Restore Account',
      confirmType: 'success',
      onConfirm: async () => {
        try {
          await unarchiveUser(user.id).unwrap();
          showToast(`Account access restored for ${user.fullname}.`, 'success');
          if (viewingUser?.id === user.id) {
            setViewingUser((prev) => (prev ? { ...prev, is_archived: false } : null));
          }
        } catch (err: any) {
          showToast(
            err.data?.detail || err.error || err.message || 'Could not restore account.',
            'error'
          );
        }
      },
    });
  };

  const handleRoleChangeConfirm = (user: AdminManagedUser, newRole: string) => {
    const newRoleLabel = newRole === 'HR' ? 'HR Staff' : 'Candidate';
    setConfirmDrawer({
      isOpen: true,
      title: 'Change Account Role',
      subtitle: 'Update portal access and permissions',
      message: `Change ${user.fullname}\u2019s account role to ${newRoleLabel}?`,
      consequence:
        newRole === 'HR'
          ? 'This account will gain access to the HR Portal, including job postings, applicant screening, and interview scheduling.'
          : 'This account will be limited to the Candidate Portal for browsing jobs and tracking personal applications.',
      targetUser: user,
      confirmText: `Set as ${newRoleLabel}`,
      confirmType: 'primary',
      onConfirm: async () => {
        try {
          await changeUserRole({ userId: user.id, role: newRole }).unwrap();
          showToast(`${user.fullname} is now assigned as ${newRoleLabel}.`, 'success');
          if (viewingUser?.id === user.id) {
            setViewingUser((prev) => (prev ? { ...prev, role: newRole } : null));
          }
        } catch (err: any) {
          showToast(
            err.data?.detail || err.error || err.message || 'Could not change account role.',
            'error'
          );
        }
      },
    });
  };

  const handleDeleteConfirm = (user: AdminManagedUser) => {
    setConfirmDrawer({
      isOpen: true,
      title: 'Delete Account Permanently',
      subtitle: 'Permanent removal from User Accounts',
      message: `Are you sure you want to permanently delete ${user.fullname} (${user.email})?`,
      consequence:
        'This action cannot be undone and permanently removes this account record from the system.',
      targetUser: user,
      confirmText: 'Delete Permanently',
      confirmType: 'danger',
      onConfirm: async () => {
        try {
          await deleteUser(user.id).unwrap();
          showToast(`Account for ${user.fullname} was permanently deleted.`, 'success');
          if (viewingUser?.id === user.id) {
            setIsViewDrawerOpen(false);
            setViewingUser(null);
          }
        } catch (err: any) {
          showToast(
            err.data?.detail || err.error || err.message || 'Could not delete account.',
            'error'
          );
        }
      },
    });
  };

  // Unified Create / Edit Submit Handler with Validation
  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const trimmedName = formData.fullname.trim();
    const trimmedEmail = formData.email.trim();
    const passwordValue = formData.password || '';

    if (!trimmedName) {
      setFormError('Please enter the user\u2019s full name.');
      return;
    }
    if (!trimmedEmail) {
      setFormError('Please enter a valid email address.');
      return;
    }
    if (formDrawerMode === 'create' && passwordValue.length < 8) {
      setFormError('Temporary password must be at least 8 characters long.');
      return;
    }
    if (formDrawerMode === 'edit' && passwordValue.length > 0 && passwordValue.length < 8) {
      setFormError('New password must be at least 8 characters long, or leave it blank to keep the current password.');
      return;
    }

    setFormSubmitting(true);
    try {
      if (formDrawerMode === 'create') {
        await createUser({
          fullname: trimmedName,
          email: trimmedEmail,
          role: formData.role,
          password: passwordValue,
        }).unwrap();
        setIsFormDrawerOpen(false);
        setFormData({ fullname: '', email: '', role: 'HR', password: '' });
        showToast(`Account created for ${trimmedName}.`, 'success');
      } else if (editUserData) {
        const updatePayload: Partial<AdminUserFormData> = {
          fullname: trimmedName,
          email: trimmedEmail,
          role: formData.role,
        };
        if (passwordValue) {
          updatePayload.password = passwordValue;
        }
        await updateUser({ userId: editUserData.id, body: updatePayload }).unwrap();
        setIsFormDrawerOpen(false);
        if (viewingUser?.id === editUserData.id) {
          setViewingUser((prev) =>
            prev
              ? {
                  ...prev,
                  fullname: trimmedName,
                  email: trimmedEmail,
                  role: formData.role,
                }
              : null
          );
        }
        setEditUserData(null);
        showToast(`Account details updated for ${trimmedName}.`, 'success');
      }
    } catch (err: any) {
      const msg =
        err.data?.detail ||
        err.error ||
        err.message ||
        (formDrawerMode === 'create'
          ? 'Could not create user account. Please check the fields and try again.'
          : 'Could not save account changes. Please try again.');
      setFormError(msg);
    } finally {
      setFormSubmitting(false);
    }
  };

  // CSV Export utility
  const handleExportCSV = () => {
    if (filteredUsers.length === 0) {
      showToast('No accounts match your current filters to export.', 'error');
      return;
    }
    const headers = [
      'ID',
      'Full Name',
      'Email',
      'Role',
      'Status',
      'Phone',
      'Location',
      'Last Active',
    ];
    const rows = filteredUsers.map((u) => [
      u.id,
      `"${(u.fullname || '').replace(/"/g, '""')}"`,
      `"${(u.email || '').replace(/"/g, '""')}"`,
      u.role,
      u.is_archived ? 'Suspended' : u.is_online ? 'Active Now' : 'Offline',
      `"${(u.phone || '').replace(/"/g, '""')}"`,
      `"${(u.location || '').replace(/"/g, '""')}"`,
      u.last_active ? new Date(u.last_active).toLocaleString() : 'Never',
    ]);
    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `user_accounts_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showToast(`Exported ${filteredUsers.length} account records to CSV.`, 'success');
  };

  const handleRowClick = (
    e: React.MouseEvent<HTMLElement>,
    user: AdminManagedUser
  ) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, a, input, select')) return;
    if (typeof window !== 'undefined' && window.getSelection()?.toString()) return;
    openViewDrawer(user);
  };

  return (
    <div className="bg-slate-50 text-slate-900 antialiased min-h-screen font-['Inter',_sans-serif] flex flex-col overflow-x-clip">
      <Helmet>
        <title>User Accounts | Mariwasa Recruitment Admin Portal</title>
      </Helmet>

      <Header />

      {/* Top-Layer Toast Notification (z-[90] so it is never hidden behind drawers) */}
      {toast && (
        <div
          role="status"
          className={`fixed top-20 left-4 right-4 sm:left-auto sm:right-5 z-[90] sm:max-w-md flex items-start gap-3 px-4 py-3.5 rounded-xl shadow-xl border text-xs sm:text-sm font-medium animate-in fade-in slide-in-from-top-3 duration-200 ${
            toast.type === 'success'
              ? 'bg-white border-emerald-200 text-slate-900'
              : 'bg-white border-rose-200 text-slate-900'
          }`}
        >
          {toast.type === 'success' ? (
            <CheckCircle2 className="text-emerald-600 shrink-0 mt-0.5" size={18} />
          ) : (
            <AlertTriangle className="text-rose-600 shrink-0 mt-0.5" size={18} />
          )}
          <span className="leading-relaxed break-words flex-1">{toast.message}</span>
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={() => setToast(null)}
            className="text-slate-400 hover:text-slate-700 p-0.5 rounded-lg transition-colors cursor-pointer shrink-0"
          >
            <X size={15} />
          </button>
        </div>
      )}

      <div className="flex flex-1 min-w-0">
        <Sidebar />

        <main className="flex-1 min-w-0 w-full overflow-x-clip">
          {/* Executive Page Header */}
          <section className="bg-white border-b border-slate-200 px-4 sm:px-6 xl:px-8 py-5 sm:py-6">
            <div className="w-full max-w-none flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
              <div className="space-y-1">
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-rose-50 border border-rose-100 text-xs font-semibold text-[#D10043]">
                  <ShieldCheck size={13} />
                  <span>Account Management</span>
                </div>
                <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-slate-950">
                  User Accounts
                </h1>
                <p className="text-xs sm:text-sm text-slate-600 max-w-2xl leading-relaxed">
                  View and manage HR staff and candidate accounts. Select any row to inspect full account details in the side panel, update credentials, or manage access.
                </p>
              </div>

              <div className="grid grid-cols-1 min-[380px]:grid-cols-2 md:flex items-center gap-2.5 w-full md:w-auto shrink-0">
                <button
                  type="button"
                  onClick={handleExportCSV}
                  className="w-full md:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
                  title="Download the filtered user list as a CSV spreadsheet"
                >
                  <Download size={15} className="text-slate-500 shrink-0" />
                  <span>Export CSV</span>
                </button>

                <button
                  type="button"
                  onClick={openCreateDrawer}
                  className="w-full md:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#D10043] hover:bg-[#b00038] text-white text-xs sm:text-sm font-semibold shadow-2xs transition-colors cursor-pointer whitespace-nowrap"
                >
                  <UserPlus size={15} className="shrink-0" />
                  <span>Create Account</span>
                </button>
              </div>
            </div>
          </section>

          {/* Page Content */}
          <section className="w-full max-w-none px-4 sm:px-6 xl:px-8 py-5 sm:py-6 space-y-5 sm:space-y-6">
            {/* Interactive KPI Filter Cards (5-Up) */}
            <div className="grid grid-cols-1 min-[420px]:grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-3 sm:gap-4">
              {/* Total Accounts */}
              <button
                type="button"
                onClick={() => {
                  setRoleFilter('ALL');
                  setStatusFilter('ALL');
                }}
                className={`text-left p-4 rounded-2xl border transition-all cursor-pointer ${
                  roleFilter === 'ALL' && statusFilter === 'ALL'
                    ? 'bg-white border-[#D10043] ring-2 ring-[#D10043]/15 shadow-xs'
                    : 'bg-white border-slate-200/90 hover:border-slate-300 shadow-2xs'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-2.5">
                  <span className="text-xs font-semibold text-slate-600">Total Accounts</span>
                  <span className="w-8 h-8 rounded-lg bg-slate-100 text-slate-600 flex items-center justify-center shrink-0">
                    <UserIcon size={15} />
                  </span>
                </div>
                <p className="text-2xl font-semibold text-slate-950 tabular-nums">
                  {isLoading ? '—' : metrics.total.toLocaleString()}
                </p>
                <p className="text-xs text-slate-500 mt-1">All HR and candidate accounts</p>
              </button>

              {/* Active Accounts */}
              <button
                type="button"
                onClick={() => {
                  setStatusFilter('ACTIVE');
                  setRoleFilter('ALL');
                }}
                className={`text-left p-4 rounded-2xl border transition-all cursor-pointer ${
                  statusFilter === 'ACTIVE' && roleFilter === 'ALL'
                    ? 'bg-white border-emerald-500 ring-2 ring-emerald-500/15 shadow-xs'
                    : 'bg-white border-slate-200/90 hover:border-slate-300 shadow-2xs'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-2.5">
                  <span className="text-xs font-semibold text-emerald-700">Active Accounts</span>
                  <span className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                    <UserCheck size={15} />
                  </span>
                </div>
                <p className="text-2xl font-semibold text-slate-950 tabular-nums">
                  {isLoading ? '—' : metrics.active.toLocaleString()}
                </p>
                <p className="text-xs text-emerald-700 font-medium mt-1 inline-flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                  {metrics.online} online now
                </p>
              </button>

              {/* HR Staff */}
              <button
                type="button"
                onClick={() => {
                  setRoleFilter('HR');
                  setStatusFilter('ALL');
                }}
                className={`text-left p-4 rounded-2xl border transition-all cursor-pointer ${
                  roleFilter === 'HR'
                    ? 'bg-white border-blue-500 ring-2 ring-blue-500/15 shadow-xs'
                    : 'bg-white border-slate-200/90 hover:border-slate-300 shadow-2xs'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-2.5">
                  <span className="text-xs font-semibold text-blue-700">HR Staff</span>
                  <span className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                    <Briefcase size={15} />
                  </span>
                </div>
                <p className="text-2xl font-semibold text-slate-950 tabular-nums">
                  {isLoading ? '—' : metrics.hr.toLocaleString()}
                </p>
                <p className="text-xs text-slate-500 mt-1">Recruiters and hiring team</p>
              </button>

              {/* Candidates */}
              <button
                type="button"
                onClick={() => {
                  setRoleFilter('CANDIDATE');
                  setStatusFilter('ALL');
                }}
                className={`text-left p-4 rounded-2xl border transition-all cursor-pointer ${
                  roleFilter === 'CANDIDATE'
                    ? 'bg-white border-slate-700 ring-2 ring-slate-500/15 shadow-xs'
                    : 'bg-white border-slate-200/90 hover:border-slate-300 shadow-2xs'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-2.5">
                  <span className="text-xs font-semibold text-slate-700">Candidates</span>
                  <span className="w-8 h-8 rounded-lg bg-slate-100 text-slate-600 flex items-center justify-center shrink-0">
                    <UserIcon size={15} />
                  </span>
                </div>
                <p className="text-2xl font-semibold text-slate-950 tabular-nums">
                  {isLoading ? '—' : metrics.candidates.toLocaleString()}
                </p>
                <p className="text-xs text-slate-500 mt-1">Registered applicants</p>
              </button>

              {/* Suspended Accounts */}
              <button
                type="button"
                onClick={() => {
                  setStatusFilter('ARCHIVED');
                  setRoleFilter('ALL');
                }}
                className={`min-[420px]:col-span-2 sm:col-span-1 text-left p-4 rounded-2xl border transition-all cursor-pointer ${
                  statusFilter === 'ARCHIVED'
                    ? 'bg-white border-amber-500 ring-2 ring-amber-500/15 shadow-xs'
                    : 'bg-white border-slate-200/90 hover:border-slate-300 shadow-2xs'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-2.5">
                  <span className="text-xs font-semibold text-amber-800">Suspended</span>
                  <span className="w-8 h-8 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
                    <UserX size={15} />
                  </span>
                </div>
                <p className="text-2xl font-semibold text-slate-950 tabular-nums">
                  {isLoading ? '—' : metrics.archived.toLocaleString()}
                </p>
                <p className="text-xs text-slate-500 mt-1">Sign-in access disabled</p>
              </button>
            </div>

            {/* Search & Filter Toolbar (Explicitly Labeled Controls) */}
            <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/90 shadow-2xs space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-12 gap-4 items-end">
                {/* Search Input */}
                <div className="xl:col-span-5 space-y-1.5">
                  <label
                    htmlFor="admin-users-search"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Search Accounts
                  </label>
                  <div className="relative">
                    <Search
                      className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                      size={16}
                    />
                    <input
                      id="admin-users-search"
                      type="text"
                      placeholder="Search by name, email, phone, or location"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="w-full h-10 bg-white border border-slate-300 rounded-xl pl-10 pr-9 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#D10043] focus:ring-4 focus:ring-[#D10043]/10 transition-all"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        aria-label="Clear search"
                        onClick={() => setSearchQuery('')}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 rounded-lg transition-colors cursor-pointer"
                      >
                        <X size={14} />
                      </button>
                    )}
                  </div>
                </div>

                {/* Role Filter */}
                <div className="xl:col-span-2 space-y-1.5">
                  <label
                    htmlFor="admin-users-role"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Account Role
                  </label>
                  <div className="relative">
                    <select
                      id="admin-users-role"
                      value={roleFilter}
                      onChange={(e) => setRoleFilter(e.target.value)}
                      className="w-full h-10 bg-white border border-slate-300 text-slate-800 text-sm rounded-xl pl-3.5 pr-9 outline-none focus:border-[#D10043] focus:ring-4 focus:ring-[#D10043]/10 transition-all cursor-pointer appearance-none"
                    >
                      <option value="ALL">All Roles ({metrics.total})</option>
                      <option value="HR">HR Staff ({metrics.hr})</option>
                      <option value="CANDIDATE">Candidates ({metrics.candidates})</option>
                    </select>
                    <ChevronDown
                      size={15}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                    />
                  </div>
                </div>

                {/* Account Status Filter */}
                <div className="xl:col-span-3 space-y-1.5">
                  <span className="block text-xs font-semibold text-slate-700">
                    Account Status
                  </span>
                  <div className="grid grid-cols-3 bg-slate-100 p-1 rounded-xl border border-slate-200/80 h-10">
                    {[
                      { value: 'ALL', label: 'All' },
                      { value: 'ACTIVE', label: 'Active' },
                      { value: 'ARCHIVED', label: 'Suspended' },
                    ].map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setStatusFilter(opt.value)}
                        className={`rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                          statusFilter === opt.value
                            ? 'bg-white text-slate-950 shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Sort Selector */}
                <div className="xl:col-span-2 space-y-1.5">
                  <label
                    htmlFor="admin-users-sort"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Sort By
                  </label>
                  <div className="relative">
                    <select
                      id="admin-users-sort"
                      value={sortBy}
                      onChange={(e) => setSortBy(e.target.value)}
                      className="w-full h-10 bg-white border border-slate-300 text-slate-800 text-sm rounded-xl pl-3.5 pr-9 outline-none focus:border-[#D10043] focus:ring-4 focus:ring-[#D10043]/10 transition-all cursor-pointer appearance-none"
                    >
                      <option value="RECENT">Recent Activity</option>
                      <option value="NAME_ASC">Name (A–Z)</option>
                      <option value="NAME_DESC">Name (Z–A)</option>
                      <option value="ROLE">Account Role</option>
                    </select>
                    <ChevronDown
                      size={15}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                    />
                  </div>
                </div>
              </div>

              {/* Active Filters Summary Row */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100 text-xs text-slate-600">
                <span>
                  Showing{' '}
                  <strong className="font-semibold text-slate-900 tabular-nums">
                    {filteredUsers.length}
                  </strong>{' '}
                  {filteredUsers.length === 1 ? 'account' : 'accounts'} matching current filters
                </span>
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={resetAllFilters}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#D10043] hover:bg-rose-50 px-2.5 py-1 rounded-lg transition-colors cursor-pointer"
                  >
                    <RotateCcw size={13} />
                    <span>Reset all filters</span>
                  </button>
                )}
              </div>
            </div>

            {/* Suspended Search Match Notice */}
            {hiddenArchivedMatchCount > 0 && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 bg-amber-50 border border-amber-200 rounded-2xl text-xs sm:text-sm text-amber-950">
                <div className="flex items-start gap-2.5">
                  <Archive size={17} className="text-amber-600 shrink-0 mt-0.5" />
                  <span className="leading-relaxed">
                    Found{' '}
                    <strong className="font-semibold">{hiddenArchivedMatchCount}</strong>{' '}
                    suspended {hiddenArchivedMatchCount === 1 ? 'account' : 'accounts'} matching your search while viewing Active accounts only.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setStatusFilter('ARCHIVED')}
                  className="self-start sm:self-auto px-3.5 py-2 bg-amber-600 hover:bg-amber-700 text-white font-semibold rounded-xl text-xs transition-colors cursor-pointer shrink-0"
                >
                  Show Suspended Accounts
                </button>
              </div>
            )}

            {/* Main User Directory Container */}
            <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs flex flex-col overflow-hidden">
              {/* Mobile / Tablet / Small-Laptop Responsive Card List (< xl) */}
              <div className="xl:hidden divide-y divide-slate-100">
                {isLoading ? (
                  <div className="px-5 py-14 text-center flex flex-col items-center justify-center">
                    <div className="relative w-9 h-9 mb-3">
                      <div className="absolute inset-0 border-2 border-[#D10043]/20 rounded-full" />
                      <div className="absolute inset-0 border-2 border-[#D10043] rounded-full border-t-transparent animate-spin" />
                    </div>
                    <p className="text-sm font-semibold text-slate-800">Loading user accounts</p>
                    <p className="text-xs text-slate-500 mt-1">
                      Fetching account records and sign-in status
                    </p>
                  </div>
                ) : paginatedUsers.length > 0 ? (
                  paginatedUsers.map((user) => {
                    const isCurrentUser = user.email === currentUserEmail;
                    const roleUpper = (user.role || '').toUpperCase();

                    return (
                      <article
                        key={user.id}
                        onClick={(e) => handleRowClick(e, user)}
                        className={`p-4 sm:p-5 space-y-3.5 hover:bg-slate-50/80 transition-colors cursor-pointer ${
                          user.is_archived ? 'bg-amber-50/25' : 'bg-white'
                        }`}
                      >
                        {/* Top Row: Identity + Role */}
                        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                          <div className="flex items-start gap-3 min-w-0 flex-1">
                            <div className="relative shrink-0 mt-0.5">
                              <div
                                className={`w-10 h-10 rounded-xl flex items-center justify-center overflow-hidden border text-sm font-semibold ${
                                  user.profile_image_url
                                    ? 'border-slate-200 bg-slate-50'
                                    : user.is_archived
                                      ? 'bg-amber-50 text-amber-700 border-amber-200'
                                      : roleUpper === 'HR'
                                        ? 'bg-blue-50 text-blue-700 border-blue-200'
                                        : 'bg-rose-50 text-[#D10043] border-rose-200'
                                }`}
                              >
                                {user.profile_image_url ? (
                                  <img
                                    src={user.profile_image_url}
                                    alt={user.fullname}
                                    className="w-full h-full object-cover"
                                  />
                                ) : (
                                  user.fullname?.charAt(0).toUpperCase() || 'U'
                                )}
                              </div>
                              {user.is_online && !user.is_archived && (
                                <span
                                  className="absolute -bottom-0.5 -right-0.5 w-3 h-3 bg-emerald-500 border-2 border-white rounded-full"
                                  title="Online now"
                                />
                              )}
                            </div>

                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-sm font-semibold text-slate-950 leading-snug break-words">
                                  {user.fullname || 'Unnamed Account'}
                                </span>
                                <span className="text-[11px] font-mono text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded">
                                  #{user.id}
                                </span>
                                {isCurrentUser && (
                                  <span className="text-[11px] font-semibold bg-slate-100 text-slate-700 px-2 py-0.5 rounded-md border border-slate-200">
                                    You
                                  </span>
                                )}
                              </div>
                              <div className="flex items-start gap-1.5 text-xs text-slate-600">
                                <Mail size={12} className="text-slate-400 shrink-0 mt-0.5" />
                                <span className="break-all leading-snug">{user.email}</span>
                              </div>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 shrink-0 sm:justify-end">
                            {renderAdminRoleBadge(user.role)}
                            {user.is_archived ? (
                              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200 whitespace-nowrap">
                                <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                                Access Suspended
                              </span>
                            ) : user.is_online ? (
                              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                                Active Now
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-100 text-slate-700 border border-slate-200 whitespace-nowrap">
                                <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                                Offline
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Metadata Grid: Contact, Location & Last Active */}
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 p-3 rounded-xl bg-slate-50/85 border border-slate-200/75 text-xs text-slate-600">
                          <div className="flex items-start gap-1.5 min-w-0">
                            <Phone size={12} className="text-slate-400 shrink-0 mt-0.5" />
                            <span className="break-words leading-snug">
                              {user.phone || <span className="text-slate-400">No phone added</span>}
                            </span>
                          </div>
                          <div className="flex items-start gap-1.5 min-w-0">
                            <MapPin size={12} className="text-slate-400 shrink-0 mt-0.5" />
                            <span className="break-words leading-snug">
                              {user.location || (
                                <span className="text-slate-400">No location added</span>
                              )}
                            </span>
                          </div>
                          <div className="flex items-start gap-1.5 min-w-0">
                            <Clock size={12} className="text-slate-400 shrink-0 mt-0.5" />
                            <span className="break-words leading-snug">
                              {formatLastActive(user.last_active)}
                            </span>
                          </div>
                        </div>

                        {/* Card Action Row */}
                        <div className="flex items-center gap-2 pt-0.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openViewDrawer(user);
                            }}
                            className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors cursor-pointer"
                          >
                            <Eye size={13} className="text-slate-500" />
                            <span>View</span>
                          </button>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openEditDrawer(user);
                            }}
                            className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors cursor-pointer"
                          >
                            <Edit size={13} className="text-slate-500" />
                            <span>Edit</span>
                          </button>

                          <button
                            type="button"
                            onClick={(e) => openRowActionsMenu(e, user)}
                            aria-haspopup="menu"
                            aria-expanded={rowMenu?.user.id === user.id}
                            aria-label={`More actions for ${user.fullname}`}
                            className={`h-9 w-9 inline-flex items-center justify-center rounded-xl border transition-colors cursor-pointer shrink-0 ${
                              rowMenu?.user.id === user.id
                                ? 'bg-slate-900 text-white border-slate-900'
                                : 'bg-white text-slate-500 border-slate-200 hover:bg-slate-50 hover:text-slate-800'
                            }`}
                          >
                            <MoreVertical size={15} />
                          </button>
                        </div>
                      </article>
                    );
                  })
                ) : (
                  <div className="px-5 py-14 text-center flex flex-col items-center justify-center max-w-md mx-auto">
                    <div className="w-12 h-12 bg-slate-100 rounded-xl flex items-center justify-center mb-3 text-slate-400">
                      <Search size={20} />
                    </div>
                    <p className="text-base font-semibold text-slate-900">
                      No accounts match your filters
                    </p>
                    <p className="text-xs sm:text-sm text-slate-500 mt-1 leading-relaxed">
                      {searchQuery ? (
                        <span>
                          No accounts found for{' '}
                          <strong className="font-semibold text-slate-700">
                            &ldquo;{searchQuery}&rdquo;
                          </strong>
                          . Clear your search or reset filters to see all accounts.
                        </span>
                      ) : (
                        <span>No user accounts found under the selected filter criteria.</span>
                      )}
                    </p>
                    <button
                      type="button"
                      onClick={resetAllFilters}
                      className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 text-xs font-semibold rounded-xl transition-colors cursor-pointer"
                    >
                      <RotateCcw size={13} />
                      <span>Reset all filters</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Desktop Multi-Column Table (xl+) */}
              <div className="hidden xl:block overflow-x-auto rounded-t-2xl">
                <table className="w-full text-left border-collapse min-w-[920px]">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/90">
                      <th className="px-5 py-3.5 text-xs font-semibold text-slate-600">
                        Account Holder
                      </th>
                      <th className="px-5 py-3.5 text-xs font-semibold text-slate-600">
                        Contact &amp; Location
                      </th>
                      <th className="px-5 py-3.5 text-xs font-semibold text-slate-600">
                        Account Role
                      </th>
                      <th className="px-5 py-3.5 text-xs font-semibold text-slate-600">
                        Status &amp; Last Signed In
                      </th>
                      <th className="px-5 py-3.5 text-xs font-semibold text-slate-600 text-right">
                        Actions
                      </th>
                    </tr>
                  </thead>

                  <tbody className="divide-y divide-slate-100">
                    {isLoading ? (
                      <tr>
                        <td colSpan={5} className="px-6 py-16 text-center">
                          <div className="flex flex-col items-center justify-center">
                            <div className="relative w-9 h-9 mb-3">
                              <div className="absolute inset-0 border-2 border-[#D10043]/20 rounded-full" />
                              <div className="absolute inset-0 border-2 border-[#D10043] rounded-full border-t-transparent animate-spin" />
                            </div>
                            <p className="text-sm font-semibold text-slate-800">
                              Loading user accounts
                            </p>
                            <p className="text-xs text-slate-500 mt-1">
                              Fetching account records and sign-in status
                            </p>
                          </div>
                        </td>
                      </tr>
                    ) : paginatedUsers.length > 0 ? (
                      paginatedUsers.map((user) => {
                        const isCurrentUser = user.email === currentUserEmail;
                        const roleUpper = (user.role || '').toUpperCase();

                        return (
                          <tr
                            key={user.id}
                            onClick={(e) => handleRowClick(e, user)}
                            className={`group hover:bg-slate-50/80 transition-colors cursor-pointer ${
                              user.is_archived ? 'bg-amber-50/25' : ''
                            }`}
                          >
                            {/* Col 1: Account Holder (Full name & full email, zero truncation) */}
                            <td className="px-5 py-4 align-top">
                              <div className="flex items-start gap-3.5">
                                <div className="relative shrink-0 mt-0.5">
                                  <div
                                    className={`w-10 h-10 rounded-xl flex items-center justify-center overflow-hidden border text-sm font-semibold ${
                                      user.profile_image_url
                                        ? 'border-slate-200 bg-slate-50'
                                        : user.is_archived
                                          ? 'bg-amber-50 text-amber-700 border-amber-200'
                                          : roleUpper === 'HR'
                                            ? 'bg-blue-50 text-blue-700 border-blue-200'
                                            : 'bg-rose-50 text-[#D10043] border-rose-200'
                                    }`}
                                  >
                                    {user.profile_image_url ? (
                                      <img
                                        src={user.profile_image_url}
                                        alt={user.fullname}
                                        className="w-full h-full object-cover"
                                      />
                                    ) : (
                                      user.fullname?.charAt(0).toUpperCase() || 'U'
                                    )}
                                  </div>
                                  {user.is_online && !user.is_archived && (
                                    <span
                                      className="absolute -bottom-0.5 -right-0.5 w-3 h-3 bg-emerald-500 border-2 border-white rounded-full"
                                      title="Online now"
                                    />
                                  )}
                                </div>

                                <div className="min-w-0 flex-1 space-y-1">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="text-sm font-semibold text-slate-950 group-hover:text-[#D10043] transition-colors leading-snug break-words">
                                      {user.fullname || 'Unnamed Account'}
                                    </span>
                                    <span className="text-[11px] font-mono text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded">
                                      #{user.id}
                                    </span>
                                    {isCurrentUser && (
                                      <span className="text-[11px] font-semibold bg-slate-100 text-slate-700 px-2 py-0.5 rounded-md border border-slate-200">
                                        You
                                      </span>
                                    )}
                                  </div>
                                  <div className="flex items-start gap-1.5 text-xs text-slate-600">
                                    <Mail size={12} className="text-slate-400 shrink-0 mt-0.5" />
                                    <span className="break-all leading-snug">{user.email}</span>
                                  </div>
                                </div>
                              </div>
                            </td>

                            {/* Col 2: Contact & Location */}
                            <td className="px-5 py-4 align-top">
                              <div className="space-y-1.5 text-xs text-slate-600">
                                <div className="flex items-start gap-1.5">
                                  <Phone size={12} className="text-slate-400 shrink-0 mt-0.5" />
                                  <span className="break-words leading-snug">
                                    {user.phone || (
                                      <span className="text-slate-400">No phone added</span>
                                    )}
                                  </span>
                                </div>
                                <div className="flex items-start gap-1.5">
                                  <MapPin size={12} className="text-slate-400 shrink-0 mt-0.5" />
                                  <span className="break-words leading-snug">
                                    {user.location || (
                                      <span className="text-slate-400">No location added</span>
                                    )}
                                  </span>
                                </div>
                              </div>
                            </td>

                            {/* Col 3: Role */}
                            <td className="px-5 py-4 align-top">
                              {renderAdminRoleBadge(user.role)}
                            </td>

                            {/* Col 4: Status & Last Signed In */}
                            <td className="px-5 py-4 align-top">
                              <div className="space-y-1.5">
                                {user.is_archived ? (
                                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200 whitespace-nowrap">
                                    <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                                    Access Suspended
                                  </span>
                                ) : user.is_online ? (
                                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap">
                                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                                    Active Now
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-700 border border-slate-200 whitespace-nowrap">
                                    <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                                    Offline
                                  </span>
                                )}

                                <p className="text-xs text-slate-500 flex items-center gap-1.5 leading-snug">
                                  <Clock size={12} className="text-slate-400 shrink-0" />
                                  <span>{formatLastActive(user.last_active)}</span>
                                </p>
                              </div>
                            </td>

                            {/* Col 5: Clear Labeled Row Actions */}
                            <td className="px-5 py-4 align-top text-right">
                              <div className="inline-flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openViewDrawer(user);
                                  }}
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors cursor-pointer"
                                >
                                  <Eye size={13} className="text-slate-500" />
                                  <span>View</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openEditDrawer(user);
                                  }}
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors cursor-pointer"
                                >
                                  <Edit size={13} className="text-slate-500" />
                                  <span>Edit</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={(e) => openRowActionsMenu(e, user)}
                                  aria-haspopup="menu"
                                  aria-expanded={rowMenu?.user.id === user.id}
                                  aria-label={`More actions for ${user.fullname}`}
                                  className={`p-1.5 rounded-lg border transition-colors cursor-pointer ${
                                    rowMenu?.user.id === user.id
                                      ? 'bg-slate-900 text-white border-slate-900'
                                      : 'bg-white text-slate-500 border-slate-200 hover:bg-slate-50 hover:text-slate-800'
                                  }`}
                                >
                                  <MoreVertical size={15} />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    ) : (
                      <tr>
                        <td colSpan={5} className="px-6 py-16 text-center">
                          <div className="flex flex-col items-center justify-center max-w-md mx-auto">
                            <div className="w-12 h-12 bg-slate-100 rounded-xl flex items-center justify-center mb-3 text-slate-400">
                              <Search size={20} />
                            </div>
                            <p className="text-base font-semibold text-slate-900">
                              No accounts match your filters
                            </p>
                            <p className="text-xs sm:text-sm text-slate-500 mt-1 leading-relaxed">
                              {searchQuery ? (
                                <span>
                                  No accounts found for{' '}
                                  <strong className="font-semibold text-slate-700">
                                    &ldquo;{searchQuery}&rdquo;
                                  </strong>
                                  . Clear your search or reset filters to see all accounts.
                                </span>
                              ) : (
                                <span>No user accounts found under the selected filter criteria.</span>
                              )}
                            </p>
                            <button
                              type="button"
                              onClick={resetAllFilters}
                              className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 text-xs font-semibold rounded-xl transition-colors cursor-pointer"
                            >
                              <RotateCcw size={13} />
                              <span>Reset all filters</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {/* Clean Pagination Footer (Zero "..." ellipses) */}
              <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-t border-slate-200 bg-slate-50/70 rounded-b-2xl flex flex-col sm:flex-row items-center justify-between gap-3.5">
                <div className="flex flex-wrap items-center justify-center sm:justify-start gap-x-4 gap-y-2 text-xs text-slate-600">
                  <span>
                    Showing{' '}
                    <strong className="font-semibold text-slate-900 tabular-nums">
                      {filteredUsers.length === 0 ? 0 : (currentPage - 1) * itemsPerPage + 1}
                    </strong>{' '}
                    to{' '}
                    <strong className="font-semibold text-slate-900 tabular-nums">
                      {Math.min(currentPage * itemsPerPage, filteredUsers.length)}
                    </strong>{' '}
                    of{' '}
                    <strong className="font-semibold text-slate-900 tabular-nums">
                      {filteredUsers.length}
                    </strong>{' '}
                    accounts
                  </span>

                  <div className="flex items-center gap-2">
                    <label htmlFor="admin-users-per-page" className="text-slate-500">
                      Rows per page:
                    </label>
                    <select
                      id="admin-users-per-page"
                      value={itemsPerPage}
                      onChange={(e) => {
                        setItemsPerPage(Number(e.target.value));
                        setCurrentPage(1);
                      }}
                      className="bg-white border border-slate-300 rounded-lg px-2 py-1 text-xs font-semibold text-slate-800 outline-none cursor-pointer focus:border-[#D10043]"
                    >
                      <option value={10}>10</option>
                      <option value={20}>20</option>
                      <option value={50}>50</option>
                    </select>
                  </div>
                </div>

                {totalPages > 1 && (
                  <div className="flex items-center justify-between sm:justify-end gap-2.5 w-full sm:w-auto">
                    <button
                      type="button"
                      onClick={() => setCurrentPage((prev) => Math.max(1, prev - 1))}
                      disabled={currentPage === 1}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 text-xs font-semibold disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                    >
                      <ChevronLeft size={14} />
                      <span>Previous</span>
                    </button>

                    <span className="text-xs font-semibold text-slate-700 tabular-nums px-1">
                      Page {currentPage} of {totalPages}
                    </span>

                    <button
                      type="button"
                      onClick={() => setCurrentPage((prev) => Math.min(totalPages, prev + 1))}
                      disabled={currentPage === totalPages}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                    >
                      <span>Next</span>
                      <ChevronRight size={14} />
                    </button>
                  </div>
                )}
              </div>
            </div>
          </section>
        </main>
      </div>

      {/* Viewport-Safe Portal Row Actions Menu */}
      {rowMenu &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={rowMenuRef}
            role="menu"
            style={{
              position: 'fixed',
              top: rowMenu.top,
              left: rowMenu.left,
              transform: rowMenu.openUpward ? 'translateY(-100%)' : undefined,
            }}
            className="z-[65] w-[248px] bg-white rounded-2xl shadow-xl border border-slate-200/90 py-2 text-left animate-in fade-in zoom-in-95 duration-150"
          >
            <div className="px-3.5 py-2 border-b border-slate-100 mb-1">
              <p className="text-xs font-semibold text-slate-900 leading-snug break-words">
                {rowMenu.user.fullname}
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">Account actions</p>
            </div>

            <div className="px-1.5 space-y-0.5">
              <button
                type="button"
                role="menuitem"
                onClick={() => openViewDrawer(rowMenu.user)}
                className="w-full px-3 py-2 rounded-xl text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-950 flex items-center gap-2.5 transition-colors cursor-pointer"
              >
                <Eye size={14} className="text-slate-400 shrink-0" />
                <span>View Account Details</span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => openEditDrawer(rowMenu.user)}
                className="w-full px-3 py-2 rounded-xl text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-950 flex items-center gap-2.5 transition-colors cursor-pointer"
              >
                <Edit size={14} className="text-slate-400 shrink-0" />
                <span>Edit Account Details</span>
              </button>
            </div>

            <div className="border-t border-slate-100 my-1.5" />
            <div className="px-3.5 py-1 text-[11px] font-semibold text-slate-500">
              Change Role
            </div>
            <div className="px-1.5 space-y-0.5">
              {(['HR', 'CANDIDATE'] as const).map(
                (role) =>
                  (rowMenu.user.role || '').toUpperCase() !== role && (
                    <button
                      key={role}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        const target = rowMenu.user;
                        setRowMenu(null);
                        handleRoleChangeConfirm(target, role);
                      }}
                      className="w-full px-3 py-2 rounded-xl text-xs font-medium text-slate-700 hover:bg-blue-50 hover:text-blue-700 flex items-center gap-2.5 transition-colors cursor-pointer"
                    >
                      <ShieldCheck size={14} className="text-blue-500 shrink-0" />
                      <span>Set as {role === 'HR' ? 'HR Staff' : 'Candidate'}</span>
                    </button>
                  )
              )}
            </div>

            <div className="border-t border-slate-100 my-1.5" />
            <div className="px-1.5 space-y-0.5">
              {rowMenu.user.email !== currentUserEmail ? (
                <>
                  {rowMenu.user.is_archived ? (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        const target = rowMenu.user;
                        setRowMenu(null);
                        handleUnarchiveConfirm(target);
                      }}
                      className="w-full px-3 py-2 rounded-xl text-xs font-semibold text-emerald-700 hover:bg-emerald-50 flex items-center gap-2.5 transition-colors cursor-pointer"
                    >
                      <RotateCcw size={14} className="shrink-0" />
                      <span>Restore Account Access</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        const target = rowMenu.user;
                        setRowMenu(null);
                        handleArchiveConfirm(target);
                      }}
                      className="w-full px-3 py-2 rounded-xl text-xs font-semibold text-amber-700 hover:bg-amber-50 flex items-center gap-2.5 transition-colors cursor-pointer"
                    >
                      <Archive size={14} className="shrink-0" />
                      <span>Suspend Account Access</span>
                    </button>
                  )}

                  {(rowMenu.user.role || '').toUpperCase() !== 'CANDIDATE' && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        const target = rowMenu.user;
                        setRowMenu(null);
                        handleDeleteConfirm(target);
                      }}
                      className="w-full px-3 py-2 rounded-xl text-xs font-semibold text-rose-600 hover:bg-rose-50 flex items-center gap-2.5 transition-colors cursor-pointer"
                    >
                      <Trash2 size={14} className="shrink-0" />
                      <span>Delete Permanently</span>
                    </button>
                  )}
                </>
              ) : (
                <div className="px-3 py-2 text-xs text-slate-400">
                  Cannot modify your own access here
                </div>
              )}
            </div>
          </div>,
          document.body
        )}

      {/* RIGHT-SIDE SLIDE-OVER DRAWER 1: VIEW USER DETAILS */}
      <ViewUserAccountDrawer
        isOpen={isViewDrawerOpen}
        user={viewingUser}
        currentUserEmail={currentUserEmail}
        onClose={() => {
          setIsViewDrawerOpen(false);
          setViewingUser(null);
        }}
        onEdit={openEditDrawer}
        onRoleChange={handleRoleChangeConfirm}
        onSuspend={handleArchiveConfirm}
        onRestore={handleUnarchiveConfirm}
        onDelete={handleDeleteConfirm}
      />

      {/* RIGHT-SIDE SLIDE-OVER DRAWER 2: CREATE / EDIT ACCOUNT */}
      <UserAccountFormDrawer
        isOpen={isFormDrawerOpen}
        mode={formDrawerMode}
        editingUser={editUserData}
        formData={formData}
        onChange={setFormData}
        onSubmit={handleFormSubmit}
        onClose={() => {
          setIsFormDrawerOpen(false);
          setFormError(null);
        }}
        isSubmitting={formSubmitting}
        errorMessage={formError}
      />

      {/* RIGHT-SIDE SLIDE-OVER DRAWER 3: CONFIRM ACTION */}
      <ConfirmUserActionDrawer
        state={confirmDrawer}
        onClose={() => setConfirmDrawer((prev) => ({ ...prev, isOpen: false }))}
      />
    </div>
  );
};

export default UsersPage;
