import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Search,
  Send,
  ArrowLeft,
  X,
  Lock,
  CheckCheck,
  Check,
  MessageSquare,
  Archive,
  ArchiveRestore,
  Trash2,
  AlertTriangle,
  Paperclip,
  FileText,
  Download,
  Flag,
  Briefcase,
  Users,
  UserRound,
} from 'lucide-react';
import toast from 'react-hot-toast';
import chatService, {
  ApplicationThreadItem,
  HRMessageTemplate,
  ThreadCandidateProfile,
  ThreadMessageItem,
} from '../../services/chatService';
import { useDispatch } from 'react-redux';
import { WS_BASE_URL } from '../../services/api';
import { setUnreadMessagesCount } from '../../redux/slices/notificationSlice';
import { ChatContactItem, ChatMessageItem } from '../layout/ChatWidget';
import { decodeToken } from '../../utils/token';
import { getStatusBadgeMeta } from '../../utils/applicationTracker';
import { ApplicantAvatar } from '../hr/applicants/ApplicantDirectoryItems';
import ApplicantConversationProfile from './ApplicantConversationProfile';

interface ChatLayoutProps {
  showApplicantProfiles?: boolean;
}

const MAX_MSG_LEN = 2000;
const MAX_ATT_BYTES = 5 * 1024 * 1024;
const ALLOWED_EXTS = ['pdf', 'png', 'jpg', 'jpeg'];

const formatStaffRole = (role?: string) => {
  switch (role?.toUpperCase()) {
    case 'HR': return 'Human Resources';
    case 'ADMIN': return 'Administrator';
    case 'SUPERADMIN': return 'Super Administrator';
    default: return 'Team member';
  }
};

const formatMessageTime = (dateStr?: string | null) => {
  if (!dateStr) return '';
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
};

const formatContactDate = (dateStr?: string | null) => {
  if (!dateStr) return '';
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return '';
    const now = new Date();
    if (d.toDateString() === now.toDateString()) {
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }
    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    if (d.toDateString() === yesterday.toDateString()) {
      return 'Yesterday';
    }
    return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
  } catch {
    return '';
  }
};

const getMessageDateGroup = (dateStr?: string | null) => {
  if (!dateStr) return 'Today';
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return 'Today';
    const now = new Date();
    if (d.toDateString() === now.toDateString()) return 'Today';
    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
    return d.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
  } catch {
    return 'Today';
  }
};

const ChatLayout: React.FC<ChatLayoutProps> = ({ showApplicantProfiles = false }) => {
  const dispatch = useDispatch();

  const token = typeof localStorage !== 'undefined' ? localStorage.getItem('token') : null;
  const decodedToken = decodeToken(token);
  const currentUserId =
    typeof localStorage !== 'undefined'
      ? parseInt(localStorage.getItem('user_id') || '0', 10) || decodedToken?.id || 0
      : decodedToken?.id || 0;
  const currentUserRole = (
    (typeof localStorage !== 'undefined' ? localStorage.getItem('role') : '') ||
    decodedToken?.role ||
    'Guest'
  ).toUpperCase();
  const isCandidate = currentUserRole === 'CANDIDATE';
  const isStaff = currentUserRole === 'HR' || currentUserRole === 'ADMIN' || currentUserRole === 'SUPERADMIN';

  // Mode: Applicants only ever use 'threads' (HR-started application threads).
  // HR / Admin can switch between 'threads' (Application Threads) and 'team' (Internal HR/Admin chat).
  const [inboxMode, setInboxMode] = useState<'threads' | 'team'>('threads');
  const [view, setView] = useState<'list' | 'chat'>('list');
  const [activeTab, setActiveTab] = useState<'all' | 'archived'>('all');
  const [search, setSearch] = useState('');
  const [threadsState, setThreadsState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [teamState, setTeamState] = useState<'loading' | 'ready' | 'error'>('loading');

  // Application threads state
  const [threads, setThreads] = useState<ApplicationThreadItem[]>([]);
  const [activeThread, setActiveThread] = useState<ApplicationThreadItem | null>(null);
  const [candidateProfile, setCandidateProfile] = useState<ThreadCandidateProfile | null>(null);
  const [isProfileExpanded, setIsProfileExpanded] = useState(false);
  const [threadMessages, setThreadMessages] = useState<ThreadMessageItem[]>([]);
  const [threadStatus, setThreadStatus] = useState<{
    is_closed: boolean;
    can_reply: boolean;
    reason?: string | null;
    closes_at?: string | null;
  }>({ is_closed: false, can_reply: true, reason: null, closes_at: null });
  const [templates, setTemplates] = useState<HRMessageTemplate[]>([]);

  // Legacy team contacts state (HR / Admin internal chat only)
  const [teamContacts, setTeamContacts] = useState<ChatContactItem[]>([]);
  const [activeContact, setActiveContact] = useState<ChatContactItem | null>(null);
  const [teamMessages, setTeamMessages] = useState<ChatMessageItem[]>([]);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  // Composer state
  const [inputMessage, setInputMessage] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [loading, setLoading] = useState(false);
  const [messageLoadError, setMessageLoadError] = useState(false);

  // Report modal (for applicants)
  const [reportTarget, setReportTarget] = useState<ThreadMessageItem | null>(null);
  const [reportReason, setReportReason] = useState('');
  const [isReporting, setIsReporting] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const messageListRef = useRef<HTMLDivElement>(null);
  const activeThreadRef = useRef<ApplicationThreadItem | null>(null);
  const activeContactRef = useRef<ChatContactItem | null>(null);
  const autoOpenedKeyRef = useRef<string | null>(null);
  const conversationRequestRef = useRef(0);
  const threadsRequestRef = useRef(0);
  const contactsRequestRef = useRef(0);

  useEffect(() => {
    const messageList = messageListRef.current;
    if (view === 'chat' && messageList) messageList.scrollTop = messageList.scrollHeight;
  }, [loading, threadMessages.length, teamMessages.length, view]);

  const fetchThreads = useCallback(async () => {
    if (!token) return;
    const request = ++threadsRequestRef.current;
    try {
      const res = await chatService.getThreads(token, search);
      if (request !== threadsRequestRef.current) return;
      const list: ApplicationThreadItem[] = res.data?.threads || [];
      setThreads(list);
      setThreadsState('ready');
      const totalUnread = Number(res.data?.total_unread ?? list.reduce((a, t) => a + (t.unread_count || 0), 0));
      dispatch(setUnreadMessagesCount(totalUnread));

      // Auto-open thread if navigated with ?thread=<id> or ?application=<appId>
      if (typeof window !== 'undefined' && !activeThreadRef.current && !activeContactRef.current) {
        const params = new URLSearchParams(window.location.search);
        const threadParam = (params.get('thread') || '').trim();
        const appParam = (params.get('application') || '').trim();
        const lookupKey = threadParam ? `t:${threadParam}` : appParam ? `a:${appParam}` : '';
        if (lookupKey && autoOpenedKeyRef.current !== lookupKey) {
          const matched = threadParam
            ? list.find((t) => String(t.id) === threadParam)
            : list.find((t) => String(t.application_id) === appParam);
          if (matched) {
            autoOpenedKeyRef.current = lookupKey;
            openThread(matched);
          } else if (appParam && isStaff) {
            autoOpenedKeyRef.current = lookupKey;
            try {
              const detailRes = await chatService.getApplicationThread(appParam, token, true);
              if (detailRes.data?.thread && !activeThreadRef.current && !activeContactRef.current) {
                openThread(detailRes.data.thread);
              }
            } catch {
              // ignore
            }
          }
        }
      }
    } catch (error) {
      if (request === threadsRequestRef.current) setThreadsState('error');
      console.error('Failed to fetch application threads:', error);
    }
  }, [token, search, dispatch, isStaff]);

  const fetchTeamContacts = useCallback(async () => {
    if (!token || !isStaff) return;
    const request = ++contactsRequestRef.current;
    try {
      const res = await chatService.getContacts(token, search);
      if (request !== contactsRequestRef.current) return;
      const users: ChatContactItem[] = (res.data?.users || []).filter(
        (u: ChatContactItem) => (u.role || '').toUpperCase() !== 'CANDIDATE'
      );
      setTeamContacts(users);
      setTeamState('ready');
    } catch (error) {
      if (request === contactsRequestRef.current) setTeamState('error');
      console.error('Failed to fetch team contacts:', error);
    }
  }, [token, isStaff, search]);

  useEffect(() => {
    fetchThreads();
    if (isStaff) fetchTeamContacts();
  }, [fetchThreads, fetchTeamContacts, isStaff]);

  // Load templates for HR when active thread changes
  useEffect(() => {
    if (!isStaff || !token || !activeThread) return;
    let active = true;
    chatService
      .getTemplates(activeThread.candidate_name, activeThread.job_title, token)
      .then((res) => {
        if (active && Array.isArray(res.data)) setTemplates(res.data);
      })
      .catch(() => {});
    return () => { active = false; };
  }, [isStaff, token, activeThread?.id, activeThread?.candidate_name, activeThread?.job_title]);

  // Keep latest fetch helpers in refs so typing in search never tears down & reconnects the WebSocket
  const fetchThreadsRef = useRef(fetchThreads);
  const fetchTeamContactsRef = useRef(fetchTeamContacts);
  useEffect(() => {
    fetchThreadsRef.current = fetchThreads;
  }, [fetchThreads]);
  useEffect(() => {
    fetchTeamContactsRef.current = fetchTeamContacts;
  }, [fetchTeamContacts]);

  // WebSocket live updates
  useEffect(() => {
    if (!token) return;
    let shouldReconnect = true;
    let reconnectTimer: any = null;

    const connectWebSocket = () => {
      if (!shouldReconnect) return;
      const ws = new WebSocket(`${WS_BASE_URL}/chat/ws?token=${encodeURIComponent(token)}`);
      wsRef.current = ws;

      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          if (data.type === 'new_message') {
            if (data.thread_id || data.application_id) {
              const cur = activeThreadRef.current;
              if (
                cur &&
                (String(cur.id) === String(data.thread_id) ||
                  String(cur.application_id) === String(data.application_id))
              ) {
                setThreadMessages((prev) => {
                  if (prev.some((m) => String(m.id) === String(data.id))) return prev;
                  return [...prev, data];
                });
              }
              fetchThreadsRef.current();
            } else {
              const curContact = activeContactRef.current;
              if (
                curContact &&
                (data.sender_id === curContact.id || data.receiver_id === curContact.id)
              ) {
                setTeamMessages((prev) => {
                  if (prev.some((m) => String(m.id) === String(data.id))) return prev;
                  return [...prev, data];
                });
              }
              if (isStaff) fetchTeamContactsRef.current();
            }
          } else if (data.type === 'messages_seen') {
            const seenIds = new Set((data.message_ids || []).map((id: any) => String(id)));
            setThreadMessages((prev) =>
              prev.map((m) =>
                seenIds.has(String(m.id))
                  ? { ...m, is_read: true, read_at: data.read_at || new Date().toISOString() }
                  : m
              )
            );
          } else if (data.type === 'conversation_closed' || data.type === 'error') {
            if (data.detail) toast.error(data.detail);
          } else if (data.type === 'status') {
            setTeamContacts((prev) =>
              prev.map((c) => (c.id === data.user_id ? { ...c, is_online: data.is_online } : c))
            );
          }
        } catch {
          // ignore
        }
      };

      ws.onclose = () => {
        if (shouldReconnect) {
          reconnectTimer = setTimeout(connectWebSocket, 5000);
        }
      };
    };

    connectWebSocket();

    return () => {
      shouldReconnect = false;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (wsRef.current) {
        try {
          wsRef.current.close();
        } catch {
          // ignore
        }
      }
    };
  }, [token, isStaff]);

  const switchInbox = (mode: 'threads' | 'team') => {
    if (inboxMode === mode) return;
    ++conversationRequestRef.current;
    activeThreadRef.current = null;
    activeContactRef.current = null;
    setActiveThread(null);
    setActiveContact(null);
    setInboxMode(mode);
    setView('list');
  };

  const openThread = async (thread: ApplicationThreadItem) => {
    const request = ++conversationRequestRef.current;
    const changedThread = activeThreadRef.current?.id !== thread.id;
    activeThreadRef.current = thread;
    activeContactRef.current = null;
    setInboxMode('threads');
    setActiveContact(null);
    setActiveThread(thread);
    setView('chat');
    setLoading(true);
    setMessageLoadError(false);
    if (changedThread) {
      setThreadMessages([]);
      setCandidateProfile(null);
      setTemplates([]);
      setIsProfileExpanded(false);
      setInputMessage('');
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
    try {
      const res = await chatService.getThreadMessages(thread.id, token, true);
      if (request !== conversationRequestRef.current) return;
      const data = res.data;
      if (data?.thread) {
        activeThreadRef.current = data.thread;
        setActiveThread(data.thread);
      }
      setCandidateProfile(data?.candidate_profile ?? null);
      const messages: ThreadMessageItem[] = Array.isArray(data?.messages) ? data.messages : [];
      const loadedIds = new Set(messages.map((message) => message.id));
      setThreadMessages((current) => [...messages, ...current.filter((message) => !loadedIds.has(message.id))]);
      if (data?.thread_status) {
        setThreadStatus(data.thread_status);
      } else {
        setThreadStatus({
          is_closed: thread.is_closed,
          can_reply: thread.can_reply,
          reason: thread.closure_reason,
          closes_at: thread.closes_at,
        });
      }
      setThreads((prev) => prev.map((t) => (t.id === thread.id ? { ...t, unread_count: 0 } : t)));
      fetchThreadsRef.current();
    } catch (error) {
      if (request !== conversationRequestRef.current) return;
      console.error('Failed to load thread messages:', error);
      setMessageLoadError(true);
    } finally {
      if (request === conversationRequestRef.current) setLoading(false);
    }
  };

  const openTeamChat = async (contact: ChatContactItem) => {
    const request = ++conversationRequestRef.current;
    const changedContact = activeContactRef.current?.id !== contact.id;
    activeThreadRef.current = null;
    activeContactRef.current = contact;
    setActiveThread(null);
    setActiveContact(contact);
    setView('chat');
    setLoading(true);
    setMessageLoadError(false);
    if (changedContact) {
      setTeamMessages([]);
      setInputMessage('');
      setSelectedFile(null);
    }
    try {
      const res = await chatService.getMessages(contact.id, token);
      if (request !== conversationRequestRef.current) return;
      const messages: ChatMessageItem[] = Array.isArray(res.data) ? res.data : [];
      const loadedIds = new Set(messages.map((message) => message.id));
      setTeamMessages((current) => [...messages, ...current.filter((message) => !loadedIds.has(message.id))]);
      setTeamContacts((prev) =>
        prev.map((c) => (c.id === contact.id ? { ...c, unread_count: 0 } : c))
      );
    } catch (error) {
      if (request !== conversationRequestRef.current) return;
      console.error('Failed to fetch team messages:', error);
      setMessageLoadError(true);
    } finally {
      if (request === conversationRequestRef.current) setLoading(false);
    }
  };

  const handleToggleArchiveThread = async (thread: ApplicationThreadItem) => {
    const nextArchived = !thread.is_archived;
    setThreads((prev) =>
      prev.map((t) => (t.id === thread.id ? { ...t, is_archived: nextArchived } : t))
    );
    if (activeThread?.id === thread.id) {
      setActiveThread((prev) => (prev ? { ...prev, is_archived: nextArchived } : null));
    }
    try {
      if (nextArchived) {
        await chatService.archiveThread(thread.id, token);
        toast.success('Conversation archived');
      } else {
        await chatService.unarchiveThread(thread.id, token);
        toast.success('Conversation moved to Inbox');
      }
    } catch {
      setThreads((prev) =>
        prev.map((t) => t.id === thread.id ? { ...t, is_archived: thread.is_archived } : t)
      );
      setActiveThread((prev) =>
        prev?.id === thread.id ? { ...prev, is_archived: thread.is_archived } : prev
      );
      toast.error('Could not update archive status');
      fetchThreadsRef.current();
    }
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    if (!ALLOWED_EXTS.includes(ext)) {
      toast.error('Only PDF, PNG, and JPG attachments are allowed.');
      e.target.value = '';
      return;
    }
    if (file.size > MAX_ATT_BYTES) {
      toast.error('Attachment exceeds the 5 MB limit.');
      e.target.value = '';
      return;
    }
    setSelectedFile(file);
  };

  const handleSend = async () => {
    const trimmed = inputMessage.trim();
    if (isSending || loading || messageLoadError) return;

    if (inboxMode === 'threads' && activeThread) {
      if (!trimmed && !selectedFile) return;
      if (trimmed.length > MAX_MSG_LEN) {
        toast.error(`Message must be ${MAX_MSG_LEN.toLocaleString()} characters or fewer.`);
        return;
      }
      setIsSending(true);
      try {
        const res = await chatService.sendThreadMessage(
          activeThread.id,
          trimmed,
          selectedFile,
          'general',
          token
        );
        const created: ThreadMessageItem = res.data;
        if (activeThreadRef.current?.id === activeThread.id) {
          setThreadMessages((prev) =>
            prev.some((m) => String(m.id) === String(created.id)) ? prev : [...prev, created]
          );
          setInputMessage('');
          setSelectedFile(null);
          if (fileInputRef.current) fileInputRef.current.value = '';
        }
        fetchThreadsRef.current();
      } catch (err: any) {
        const detail = err?.response?.data?.detail || 'Could not send message.';
        toast.error(detail);
        if (activeThreadRef.current?.id === activeThread.id && err?.response?.status === 403 && detail.toLowerCase().includes('closed')) {
          setThreadStatus({ is_closed: true, can_reply: false, reason: detail, closes_at: null });
        }
      } finally {
        setIsSending(false);
      }
    } else if (inboxMode === 'team' && activeContact) {
      if (!trimmed) return;
      setIsSending(true);
      try {
        const res = await chatService.sendMessage(activeContact.id, trimmed, token);
        if (activeContactRef.current?.id === activeContact.id) {
          setTeamMessages((prev) =>
            prev.some((m) => String(m.id) === String(res.data?.id)) ? prev : [...prev, res.data]
          );
          setInputMessage('');
        }
        fetchTeamContactsRef.current();
      } catch (err: any) {
        toast.error(err?.response?.data?.detail || 'Could not send message.');
      } finally {
        setIsSending(false);
      }
    }
  };

  const handleDownloadAttachment = async (msg: ThreadMessageItem) => {
    if (!msg.id) return;
    try {
      const res = await chatService.downloadAttachment(msg.id, token);
      const blob = new Blob([res.data], { type: msg.attachment_type || 'application/octet-stream' });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = msg.attachment_name || 'attachment';
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch {
      toast.error('Could not download attachment.');
    }
  };

  const handleSubmitReport = async () => {
    if (!reportTarget?.id || reportReason.trim().length < 3) {
      toast.error('Please enter a short reason.');
      return;
    }
    setIsReporting(true);
    try {
      const res = await chatService.reportMessage(reportTarget.id, reportReason.trim(), token);
      setThreadMessages((prev) =>
        prev.map((m) => (String(m.id) === String(reportTarget.id) ? { ...m, is_reported: true } : m))
      );
      toast.success(res.data?.detail || 'Message reported.');
      setReportTarget(null);
      setReportReason('');
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || 'Could not report message.');
    } finally {
      setIsReporting(false);
    }
  };

  const handleDeleteTeamConversation = async () => {
    if (!activeContact) return;
    setIsDeleting(true);
    try {
      await chatService.deleteConversation(activeContact.id, token);
      setTeamMessages([]);
      setShowDeleteModal(false);
      toast.success('Conversation deleted');
      fetchTeamContacts();
    } catch {
      toast.error('Failed to delete conversation');
    } finally {
      setIsDeleting(false);
    }
  };

  const filteredThreads = threads.filter((thread) =>
    activeTab === 'archived' ? thread.is_archived : !thread.is_archived
  );
  const listState = inboxMode === 'threads' ? threadsState : teamState;
  const status = activeThread ? getStatusBadgeMeta(activeThread.application_status) : null;
  const tabClass = 'inline-flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-[#D10043]';
  const actionClass = 'inline-flex min-h-9 min-w-9 sm:min-h-10 sm:min-w-10 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2 sm:px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-[#D10043] cursor-pointer';

  return (
    <div className="flex h-[calc(100dvh-190px)] min-h-[26rem] w-full overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm sm:h-[calc(100dvh-230px)] lg:h-[calc(100dvh-240px)] lg:min-h-[32rem]">
      <aside
        aria-label="Conversation list"
        className={`w-full shrink-0 flex-col border-slate-200 md:w-64 md:border-r lg:w-64 xl:w-72 2xl:w-80 ${view === 'chat' ? 'hidden md:flex' : 'flex'}`}
      >
        <div className="space-y-3 border-b border-slate-200 p-3.5 sm:p-4">
          <h2 className="text-sm font-semibold text-slate-900">Conversations</h2>

          {isStaff && (
            <div role="group" aria-label="Conversation type" className="flex gap-1 rounded-xl border border-slate-200 bg-slate-100/80 p-1">
              <button
                type="button"
                aria-pressed={inboxMode === 'threads'}
                onClick={() => switchInbox('threads')}
                className={`${tabClass} ${inboxMode === 'threads' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'}`}
              >
                <Briefcase size={14} aria-hidden="true" />
                Applicants
              </button>
              <button
                type="button"
                aria-pressed={inboxMode === 'team'}
                onClick={() => switchInbox('team')}
                className={`${tabClass} ${inboxMode === 'team' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'}`}
              >
                <Users size={14} aria-hidden="true" />
                Team
              </button>
            </div>
          )}

          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
            <input
              type="text"
              aria-label={inboxMode === 'team' ? 'Search team members' : 'Search applicant conversations'}
              placeholder={inboxMode === 'team' ? 'Search team members' : isCandidate ? 'Search position or message' : 'Search applicant or position'}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-8 text-sm text-slate-900 outline-none placeholder:text-slate-500 focus:border-[#D10043] focus:bg-white focus:ring-2 focus:ring-rose-100"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute inset-y-0 right-1 grid w-8 place-items-center rounded-lg text-slate-500 hover:text-slate-900"
                aria-label="Clear search"
              >
                <X size={14} />
              </button>
            )}
          </div>

          {inboxMode === 'threads' && (
            <div role="group" aria-label="Conversation folder" className="flex gap-1">
              {(['all', 'archived'] as const).map((folder) => (
                <button
                  key={folder}
                  type="button"
                  onClick={() => setActiveTab(folder)}
                  aria-pressed={activeTab === folder}
                  className={`${tabClass} ${activeTab === folder ? 'bg-rose-50 text-[#D10043]' : 'text-slate-600 hover:bg-slate-50'}`}
                >
                  {folder === 'all' ? 'Inbox' : 'Archived'}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {listState === 'loading' ? (
            <p role="status" className="p-5 text-center text-sm text-slate-600">Loading conversations…</p>
          ) : listState === 'error' ? (
            <div className="space-y-3 p-5 text-center">
              <p role="status" className="text-sm text-slate-600">Could not load conversations.</p>
              <button type="button" className={actionClass} onClick={inboxMode === 'threads' ? fetchThreads : fetchTeamContacts}>Try again</button>
            </div>
          ) : inboxMode === 'threads' && filteredThreads.length > 0 ? (
            <ul className="divide-y divide-slate-100">
              {filteredThreads.map((thread) => {
                const selected = activeThread?.id === thread.id;
                const archiveLabel = thread.is_archived ? 'Move to inbox' : 'Archive conversation';
                return (
                  <li key={thread.id} className={`relative ${selected ? 'bg-rose-50/70' : 'hover:bg-slate-50'}`}>
                    <button
                      type="button"
                      aria-current={selected || undefined}
                      onClick={() => openThread(thread)}
                      className={`flex w-full items-start gap-3 border-l-2 py-3.5 pl-3.5 pr-4 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#D10043] ${selected ? 'border-[#D10043]' : 'border-transparent'}`}
                    >
                      {isCandidate ? (
                        <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-slate-200 bg-slate-50 text-slate-600">
                          <Briefcase size={17} aria-hidden="true" />
                        </span>
                      ) : (
                        <ApplicantAvatar key={thread.candidate_profile_image_url} name={thread.candidate_name} profileImage={thread.candidate_profile_image_url} />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="truncate text-sm font-semibold text-slate-900">
                            {isCandidate ? thread.job_title : thread.candidate_name}
                          </span>
                          {thread.last_message_time && (
                            <time dateTime={thread.last_message_time} className="shrink-0 text-xs text-slate-500">
                              {formatContactDate(thread.last_message_time)}
                            </time>
                          )}
                        </div>
                        <p className="mt-0.5 truncate pr-7 text-xs text-slate-600">
                          {isCandidate ? 'Recruitment team' : thread.job_title}{thread.is_closed && ' · Closed'}
                        </p>
                        <div className="mt-1.5 flex min-h-5 items-center gap-2 pr-7">
                          <p className={`min-w-0 flex-1 truncate text-xs ${thread.unread_count > 0 ? 'font-semibold text-slate-900' : 'text-slate-500'}`}>
                            {thread.last_sender_name && `${thread.last_sender_name}: `}
                            {thread.last_message || 'No messages yet'}
                          </p>
                          {thread.unread_count > 0 && (
                            <span aria-label={`${thread.unread_count} unread messages`} className="shrink-0 rounded-full bg-[#D10043] px-1.5 py-0.5 text-[11px] font-semibold leading-none text-white">
                              {thread.unread_count}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleArchiveThread(thread)}
                      aria-label={`${archiveLabel} — ${isCandidate ? thread.job_title : thread.candidate_name}`}
                      title={archiveLabel}
                      className="absolute bottom-2.5 right-2 grid size-9 place-items-center rounded-lg text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-[#D10043]"
                    >
                      {thread.is_archived ? <ArchiveRestore size={15} /> : <Archive size={15} />}
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : inboxMode === 'team' && teamContacts.length > 0 ? (
            <ul className="divide-y divide-slate-100">
              {teamContacts.map((contact) => {
                const selected = activeContact?.id === contact.id;
                return (
                  <li key={contact.id}>
                    <button
                      type="button"
                      aria-current={selected || undefined}
                      onClick={() => openTeamChat(contact)}
                      className={`flex w-full items-center gap-3 border-l-2 p-3.5 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#D10043] ${selected ? 'border-[#D10043] bg-rose-50/70' : 'border-transparent hover:bg-slate-50'}`}
                    >
                      <ApplicantAvatar key={contact.profile_image_url} name={contact.fullname} profileImage={contact.profile_image_url} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-slate-900">{contact.fullname}</p>
                        <p className="mt-0.5 truncate text-xs text-slate-600">{contact.last_message || formatStaffRole(contact.role)}</p>
                      </div>
                      {contact.last_message_time && (
                        <time dateTime={contact.last_message_time} className="shrink-0 text-xs text-slate-500">
                          {formatContactDate(contact.last_message_time)}
                        </time>
                      )}
                      {!!contact.unread_count && (
                        <span aria-label={`${contact.unread_count} unread messages`} className="shrink-0 rounded-full bg-[#D10043] px-1.5 py-0.5 text-[11px] font-semibold leading-none text-white">
                          {contact.unread_count}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="space-y-1.5 px-5 py-8 text-center">
              <p role="status" className="text-sm font-semibold text-slate-800">
                {search.trim()
                  ? 'No results found'
                  : inboxMode === 'team'
                    ? 'No team members found'
                    : activeTab === 'archived'
                      ? 'No archived conversations'
                      : isCandidate ? 'No messages from HR yet' : 'No applicant conversations'}
              </p>
              {!search.trim() && inboxMode === 'threads' && activeTab === 'all' && !isCandidate && (
                <p className="text-sm leading-relaxed text-slate-600">
                  Use <span className="font-medium">Message applicant</span> on an applicant record to start a conversation.
                </p>
              )}
            </div>
          )}
        </div>
      </aside>

      {/* Right Main Chat Area */}
      <div
        className={`min-h-0 min-w-0 flex-1 flex-col bg-slate-50/70 ${
          view === 'list' ? 'hidden md:flex' : 'flex'
        }`}
      >
        {inboxMode === 'threads' && activeThread ? (
          <>
            <header className="flex shrink-0 items-center justify-between gap-2 sm:gap-3 border-b border-slate-200 bg-white px-3 py-2.5 sm:px-5 sm:py-3">
              <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-2.5">
                <button
                  type="button"
                  onClick={() => setView('list')}
                  className={`${actionClass} shrink-0 md:hidden`}
                  aria-label="Back to conversations"
                >
                  <ArrowLeft size={16} />
                </button>
                {!isCandidate && (
                  <div className="hidden min-[380px]:block shrink-0">
                    <ApplicantAvatar
                      key={activeThread.candidate_profile_image_url}
                      name={activeThread.candidate_name}
                      profileImage={activeThread.candidate_profile_image_url}
                    />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <h2 className="truncate text-sm sm:text-base font-semibold text-slate-950 leading-snug">
                    {isCandidate ? activeThread.job_title : activeThread.candidate_name}
                  </h2>
                  <p className="mt-0.5 truncate text-xs sm:text-sm text-slate-600">
                    {isCandidate ? 'Recruitment team' : activeThread.job_title}
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
                {showApplicantProfiles && isStaff && (
                  <button
                    type="button"
                    onClick={() => setIsProfileExpanded((expanded) => !expanded)}
                    aria-controls="conversation-applicant-profile"
                    aria-expanded={isProfileExpanded}
                    aria-label="Applicant profile"
                    className={`${actionClass} xl:hidden`}
                  >
                    <UserRound size={16} />
                    <span className="hidden sm:inline">Profile</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleToggleArchiveThread(activeThread)}
                  aria-label={activeThread.is_archived ? 'Move to inbox' : 'Archive conversation'}
                  title={activeThread.is_archived ? 'Move to inbox' : 'Archive conversation'}
                  className={actionClass}
                >
                  {activeThread.is_archived ? <ArchiveRestore size={16} /> : <Archive size={16} />}
                  <span className="hidden sm:inline">{activeThread.is_archived ? 'Move to inbox' : 'Archive'}</span>
                </button>
              </div>
            </header>

            <div className="flex min-h-0 flex-1 flex-col xl:flex-row">
              {showApplicantProfiles && isStaff && (
                <ApplicantConversationProfile
                  thread={activeThread}
                  profile={candidateProfile}
                  isExpanded={isProfileExpanded}
                />
              )}
              <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                <div className="flex shrink-0 flex-wrap items-center gap-x-2.5 gap-y-1.5 border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-600 sm:px-5">
                  <span>Application #{activeThread.application_id}</span>
                  {status && (
                    <span className={`rounded-md border px-2 py-0.5 font-semibold ${status.badgeClass}`}>
                      {status.label}
                    </span>
                  )}
                  {!loading && !messageLoadError && threadStatus.is_closed && (
                    <span className="font-medium">Conversation closed</span>
                  )}
                </div>
                <div ref={messageListRef} className="min-h-0 flex-1 space-y-4 overflow-y-auto bg-slate-50/70 p-4 sm:p-5">
                  {loading ? (
                    <p role="status" className="py-8 text-center text-sm text-slate-600">Loading messages…</p>
                  ) : messageLoadError ? (
                    <div className="space-y-3 py-8 text-center">
                      <p role="status" className="text-sm text-slate-600">Could not load messages.</p>
                      <button type="button" className={actionClass} onClick={() => openThread(activeThread)}>Try again</button>
                    </div>
                  ) : threadMessages.length === 0 ? (
                    <p className="py-8 text-center text-sm text-slate-600">No messages in this conversation yet.</p>
                  ) : (
                    threadMessages.map((msg, idx) => {
                      const isMe = msg.sender_id === currentUserId;
                      const senderRole = (msg.sender_role || '').toUpperCase();
                      const isFromHR = senderRole === 'HR' || senderRole === 'ADMIN' || senderRole === 'SUPERADMIN';
                      const prev = idx > 0 ? threadMessages[idx - 1] : null;
                      const currentGroup = getMessageDateGroup(msg.timestamp);
                      const prevGroup = prev ? getMessageDateGroup(prev.timestamp) : null;
                      const showDateDivider = !prev || currentGroup !== prevGroup;

                      return (
                        <React.Fragment key={msg.id || msg.client_id || idx}>
                          {showDateDivider && (
                            <div className="flex justify-center my-3">
                              <span className="px-3 py-1 bg-white border border-slate-200 rounded-full text-[11px] font-semibold text-slate-500">
                                {currentGroup}
                              </span>
                            </div>
                          )}
                          <div className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}>
                            {(isFromHR || !isMe) && msg.sender_name && (
                              <span className="text-[11px] font-bold text-slate-600 mb-1 px-1">
                                {msg.sender_name}
                              </span>
                            )}
                            <div
                              className={`max-w-[85%] sm:max-w-[72%] px-4 py-2.5 rounded-xl text-sm leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere] ${
                                isMe
                                  ? 'bg-[#D10043] text-white rounded-br-sm'
                                  : 'bg-white text-slate-800 border border-slate-200/80 rounded-bl-sm'
                              }`}
                            >
                              {msg.content && <div>{msg.content}</div>}
                              {msg.attachment_name && (
                                <button
                                  type="button"
                                  onClick={() => handleDownloadAttachment(msg)}
                                  className={`mt-2 flex max-w-full items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-semibold border cursor-pointer ${
                                    isMe
                                      ? 'bg-white/15 border-white/25 text-white hover:bg-white/25'
                                      : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                                  }`}
                                >
                                  <FileText size={13} className="shrink-0" />
                                  <span className="truncate max-w-[160px] sm:max-w-[200px]">{msg.attachment_name}</span>
                                  <Download size={12} className="shrink-0" />
                                </button>
                              )}
                            </div>
                            <div className="flex items-center gap-2 mt-1 px-1 text-[10px] text-slate-400 font-medium">
                              <span>{formatMessageTime(msg.timestamp)}</span>
                              {isMe && (
                                msg.is_read ? (
                                  <span className="inline-flex items-center gap-0.5 text-emerald-600 font-semibold">
                                    <CheckCheck size={12} /> Seen
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-0.5">
                                    <Check size={11} /> Sent
                                  </span>
                                )
                              )}
                              {isCandidate && !isMe && msg.id && (
                                msg.is_reported ? (
                                  <span className="text-amber-600 font-semibold">Reported</span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setReportTarget(msg);
                                      setReportReason('');
                                    }}
                                    className="inline-flex items-center gap-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                                  >
                                    <Flag size={10} />
                                    <span>Report</span>
                                  </button>
                                )
                              )}
                            </div>
                          </div>
                        </React.Fragment>
                      );
                    })
                  )}
                </div>

                {/* Thread Composer or Closed Notice */}
                {!loading && !messageLoadError && (!threadStatus.is_closed && threadStatus.can_reply ? (
                  <div className="shrink-0 space-y-2.5 sm:space-y-3 border-t border-slate-200 bg-white p-2.5 sm:p-4">
                    {isStaff && templates.length > 0 && (
                      <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 sm:flex-wrap sm:overflow-visible sm:pb-0">
                        <span className="mr-1 text-xs font-medium text-slate-600 whitespace-nowrap shrink-0">Message templates</span>
                        {templates.map((tpl) => (
                          <button
                            key={tpl.key}
                            type="button"
                            onClick={() => setInputMessage(tpl.body)}
                            className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-slate-50 hover:bg-rose-50 text-slate-700 hover:text-[#D10043] border border-slate-200 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                          >
                            {tpl.label}
                          </button>
                        ))}
                      </div>
                    )}

                    {threadStatus.closes_at && (
                      <p className="text-[11px] text-slate-400">
                        Messaging stays open until {new Date(threadStatus.closes_at).toLocaleDateString()}.
                      </p>
                    )}

                    {selectedFile && (
                      <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700">
                        <span className="flex items-center gap-1.5 truncate">
                          <FileText size={13} className="text-[#D10043]" />
                          <span className="truncate font-semibold">{selectedFile.name}</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedFile(null);
                            if (fileInputRef.current) fileInputRef.current.value = '';
                          }}
                          aria-label="Remove attachment"
                          className="text-slate-500 hover:text-slate-700 cursor-pointer"
                        >
                          <X size={13} />
                        </button>
                      </div>
                    )}

                    <div className="flex items-center gap-2 bg-slate-50 rounded-xl p-1.5 border border-slate-200/80 focus-within:bg-white focus-within:border-[#D10043] focus-within:ring-2 focus-within:ring-rose-100/50 transition-all">
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept=".pdf,.png,.jpg,.jpeg"
                        className="hidden"
                        onChange={handleFileSelect}
                      />
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        aria-label="Attach a file"
                        title="Attach PDF, PNG, or JPG (max 5 MB)"
                        className="p-2 text-slate-500 hover:text-slate-800 rounded-xl hover:bg-slate-100 cursor-pointer shrink-0"
                      >
                        <Paperclip size={16} />
                      </button>
                      <input
                        type="text"
                        value={inputMessage}
                        maxLength={MAX_MSG_LEN}
                        onChange={(e) => setInputMessage(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault();
                            handleSend();
                          }
                        }}
                        aria-label="Reply to conversation"
                        placeholder="Write a reply…"
                        className="flex-1 bg-transparent py-2 px-2 text-sm outline-none font-medium text-slate-900 placeholder:text-slate-400 min-w-0"
                      />
                      <button
                        type="button"
                        onClick={handleSend}
                        aria-label="Send message"
                        disabled={isSending || (!inputMessage.trim() && !selectedFile)}
                        className="p-2.5 bg-[#D10043] hover:bg-[#b5003a] text-white rounded-xl transition-all shadow-sm disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer shrink-0"
                      >
                        <Send size={16} />
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="p-4 bg-slate-50/80 border-t border-slate-100 flex items-center justify-center">
                    <div className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white border border-slate-200 text-slate-600">
                      <Lock size={14} className="text-[#D10043] shrink-0" />
                      <span className="text-xs sm:text-sm font-semibold">
                        {threadStatus.reason || 'This conversation is closed'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </>
        ) : inboxMode === 'team' && activeContact ? (
          <>
            <header className="flex shrink-0 items-center justify-between gap-2 sm:gap-3 border-b border-slate-200 bg-white px-3 py-2.5 sm:px-5 sm:py-3">
              <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-2.5">
                <button
                  type="button"
                  onClick={() => setView('list')}
                  className={`${actionClass} shrink-0 md:hidden`}
                  aria-label="Back to conversations"
                >
                  <ArrowLeft size={16} />
                </button>
                <div className="hidden min-[380px]:block shrink-0">
                  <ApplicantAvatar key={activeContact.profile_image_url} name={activeContact.fullname} profileImage={activeContact.profile_image_url} />
                </div>
                <div className="min-w-0 flex-1">
                  <h2 className="truncate text-sm sm:text-base font-semibold text-slate-950">{activeContact.fullname}</h2>
                  <p className="mt-0.5 truncate text-xs sm:text-sm text-slate-600">{formatStaffRole(activeContact.role)}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowDeleteModal(true)}
                className={actionClass}
                aria-label="Delete team conversation"
                title="Delete team conversation"
              >
                <Trash2 size={16} />
              </button>
            </header>

            <div ref={messageListRef} className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
              {loading ? (
                <p role="status" className="py-8 text-center text-sm text-slate-600">Loading messages…</p>
              ) : messageLoadError ? (
                <div className="space-y-3 py-8 text-center">
                  <p role="status" className="text-sm text-slate-600">Could not load messages.</p>
                  <button type="button" className={actionClass} onClick={() => openTeamChat(activeContact)}>Try again</button>
                </div>
              ) : teamMessages.length > 0 ? teamMessages.map((message, index) => {
                const isMe = message.sender_id === currentUserId;
                return (
                  <div key={message.id || index} className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}>
                    <div className={`max-w-[85%] whitespace-pre-wrap rounded-xl px-4 py-2.5 text-sm leading-relaxed [overflow-wrap:anywhere] sm:max-w-[72%] ${isMe ? 'rounded-br-sm bg-[#D10043] text-white' : 'rounded-bl-sm border border-slate-200 bg-white text-slate-800'}`}>
                      {message.content}
                    </div>
                    <time dateTime={message.timestamp} className="mt-1 px-1 text-xs text-slate-500">
                      {formatMessageTime(message.timestamp)}
                    </time>
                  </div>
                );
              }) : (
                <p className="py-8 text-center text-sm text-slate-600">No messages in this conversation yet.</p>
              )}
            </div>

            {!loading && !messageLoadError && (
              <form
                className="shrink-0 border-t border-slate-200 bg-white p-3 sm:p-4"
                onSubmit={(event) => {
                  event.preventDefault();
                  handleSend();
                }}
              >
                <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-1.5 focus-within:border-[#D10043] focus-within:bg-white focus-within:ring-2 focus-within:ring-rose-100">
                  <input
                    type="text"
                    value={inputMessage}
                    maxLength={MAX_MSG_LEN}
                    onChange={(event) => setInputMessage(event.target.value)}
                    placeholder="Write a message…"
                    aria-label="Write a team message"
                    className="min-w-0 flex-1 bg-transparent px-3 py-2 text-sm text-slate-900 outline-none placeholder:text-slate-500"
                  />
                  <button
                    type="submit"
                    disabled={!inputMessage.trim() || isSending}
                    className="shrink-0 rounded-lg bg-[#D10043] p-2.5 text-white hover:bg-[#b5003a] disabled:cursor-not-allowed disabled:opacity-40"
                    aria-label="Send message"
                  >
                    <Send size={16} />
                  </button>
                </div>
              </form>
            )}
          </>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
            <div className="mb-4 grid size-12 place-items-center rounded-xl border border-slate-200 bg-white text-slate-500">
              <MessageSquare size={22} aria-hidden="true" />
            </div>
            <h2 className="text-base font-semibold text-slate-900">Select a conversation</h2>
            <p className="mt-1 text-sm leading-relaxed text-slate-600">
              {inboxMode === 'team' ? 'Choose a team member to open their messages.' : 'Choose a conversation to read and reply to messages.'}
            </p>
          </div>
        )}
      </div>

      {/* Report Message Modal (Applicants) */}
      {reportTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-sm w-full p-5 shadow-xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                <Flag size={15} className="text-rose-600" />
                Report Message
              </h4>
              <button
                type="button"
                onClick={() => setReportTarget(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>
            <p className="text-xs text-slate-600">
              Tell our administrators why you are reporting this message.
            </p>
            <textarea
              rows={3}
              maxLength={500}
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              placeholder="Briefly describe the issue..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs text-slate-900 focus:bg-white focus:border-[#D10043] outline-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReportTarget(null)}
                className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isReporting || reportReason.trim().length < 3}
                onClick={handleSubmitReport}
                className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
              >
                {isReporting ? 'Submitting...' : 'Submit Report'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Team Conversation Modal */}
      {showDeleteModal && activeContact && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs">
          <div className="bg-white rounded-xl max-w-sm w-full p-6 shadow-2xl border border-slate-100 text-center space-y-4">
            <div className="w-12 h-12 rounded-xl bg-red-50 flex items-center justify-center text-red-600 mx-auto">
              <AlertTriangle size={24} />
            </div>
            <div>
              <h3 className="text-base font-semibold text-slate-900">Delete Team Conversation?</h3>
              <p className="text-xs text-slate-500 mt-1">
                This will remove all team messages with {activeContact.fullname}.
              </p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setShowDeleteModal(false)}
                className="flex-1 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={handleDeleteTeamConversation}
                className="flex-1 py-2 rounded-xl bg-red-600 text-white text-xs font-bold cursor-pointer"
              >
                {isDeleting ? 'Deleting...' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ChatLayout;
