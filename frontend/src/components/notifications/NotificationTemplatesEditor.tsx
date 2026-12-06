import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Eye,
  Mail,
  MapPin,
  MessageSquare,
  RotateCcw,
  Save,
  Smartphone,
  Sparkles,
  User,
} from 'lucide-react';
import toast from 'react-hot-toast';
import {
  useGetNotificationTemplatesQuery,
  useUpdateNotificationTemplatesMutation,
  useResetNotificationTemplatesMutation,
} from '../../redux/api/apiSlice';
import {
  DEFAULT_NOTIFICATION_TEMPLATES,
  NotificationTemplateItem,
  renderNotificationTemplate,
} from '../../utils/notificationTemplates';

const SAMPLE_CONTEXT: Record<string, string> = {
  candidate_name: 'Juan Dela Cruz',
  candidate_email: 'juan.delacruz@gmail.com',
  job_title: 'Quality Control Engineer',
  interview_title: 'Technical Interview',
  date: 'Tuesday, Nov 24, 2026',
  start_time: '10:00 AM',
  end_time: '11:00 AM',
  time_range: '10:00 AM – 11:00 AM',
  interviewer_name: 'Maria Santos (HR)',
  interviewer_email: 'maria.hr@mariwasa.com',
  location: 'Mariwasa HR Office, Sta. Maria, Bulacan',
  meeting_link: 'https://meet.google.com/abc-defg-hij',
  location_line: ' Venue: Mariwasa HR Office, Sta. Maria, Bulacan | Meeting Link: https://meet.google.com/abc-defg-hij.',
  notes: 'Please bring an updated copy of your resume and portfolio.',
  notes_line: ' Notes: Please bring an updated copy of your resume and portfolio.',
  reason: 'Panelist requested a schedule adjustment.',
  reason_line: ' Reason: Panelist requested a schedule adjustment.',
  email_note: ' Full details sent to juan.delacruz@gmail.com.',
  status: 'Shortlisted',
  company_name: 'Mariwasa Siam Ceramics, Inc.',
};

const PLACEHOLDER_LABELS: Record<string, string> = {
  candidate_name: 'Candidate Name',
  candidate_email: 'Candidate Email',
  job_title: 'Job Position',
  interview_title: 'Interview Title',
  date: 'Interview Date',
  start_time: 'Start Time',
  end_time: 'End Time',
  time_range: 'Time Range',
  interviewer_name: 'HR Panelist',
  interviewer_email: 'Panelist Email',
  location: 'Onsite Venue',
  meeting_link: 'Meeting Link',
  location_line: 'Venue / Link Line',
  notes: 'Schedule Notes',
  notes_line: 'Notes Line',
  reason: 'Cancellation Reason',
  reason_line: 'Reason Line',
  email_note: 'Email Confirmation Note',
  status: 'Application Stage',
  company_name: 'Company Name',
};

const COMMON_PLACEHOLDERS = new Set([
  'candidate_name',
  'job_title',
  'interview_title',
  'date',
  'time_range',
  'interviewer_name',
  'location_line',
  'company_name',
  'status',
  'notes',
]);

const FIELD_DISPLAY_NAMES: Record<'email_subject' | 'email_message' | 'sms_message', string> = {
  email_subject: 'Email subject',
  email_message: 'Email body message',
  sms_message: 'SMS text message',
};

interface NotificationTemplatesEditorProps {
  compact?: boolean;
  layout?: 'drawer' | 'embedded';
  onClose?: () => void;
}

const NotificationTemplatesEditor: React.FC<NotificationTemplatesEditorProps> = ({
  compact = false,
  layout,
  onClose,
}) => {
  const isDrawer = layout === 'drawer' || (layout === undefined && compact);

  const { data: serverTemplates, isLoading } = useGetNotificationTemplatesQuery();
  const [updateTemplates, { isLoading: isSaving }] = useUpdateNotificationTemplatesMutation();
  const [resetTemplates, { isLoading: isResetting }] = useResetNotificationTemplatesMutation();

  const [savedSnapshot, setSavedSnapshot] = useState<Record<string, NotificationTemplateItem>>(
    () => ({ ...DEFAULT_NOTIFICATION_TEMPLATES })
  );
  const [drafts, setDrafts] = useState<Record<string, NotificationTemplateItem>>(
    () => ({ ...DEFAULT_NOTIFICATION_TEMPLATES })
  );
  const [activeKey, setActiveKey] = useState<string>('interview_scheduled');
  const [focusedField, setFocusedField] = useState<'email_subject' | 'email_message' | 'sms_message'>('email_message');
  const [showAllVariables, setShowAllVariables] = useState<boolean>(false);

  const subjectInputRef = useRef<HTMLInputElement>(null);
  const emailTextareaRef = useRef<HTMLTextAreaElement>(null);
  const smsTextareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (serverTemplates && Object.keys(serverTemplates).length > 0) {
      const merged: Record<string, NotificationTemplateItem> = {};
      for (const [k, def] of Object.entries(DEFAULT_NOTIFICATION_TEMPLATES)) {
        merged[k] = {
          ...def,
          ...(serverTemplates[k] || {}),
        };
      }
      setDrafts(merged);
      setSavedSnapshot(merged);
    }
  }, [serverTemplates]);

  const activeTemplate = drafts[activeKey] || DEFAULT_NOTIFICATION_TEMPLATES.interview_scheduled;

  const isTemplateDirty = (key: string): boolean => {
    const cur = drafts[key];
    const orig = savedSnapshot[key];
    if (!cur || !orig) return false;
    return (
      (cur.email_subject || '') !== (orig.email_subject || '') ||
      (cur.email_message || '') !== (orig.email_message || '') ||
      (cur.sms_message || '') !== (orig.sms_message || '')
    );
  };

  const dirtyKeys = useMemo(
    () => Object.keys(drafts).filter((k) => isTemplateDirty(k)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [drafts, savedSnapshot]
  );
  const hasUnsavedChanges = dirtyKeys.length > 0;

  const groupedTemplates = useMemo(() => {
    const all = Object.values(drafts);
    return {
      interview: all.filter((item) => item.supports_sms),
      application: all.filter((item) => !item.supports_sms),
    };
  }, [drafts]);

  const handleFieldChange = (
    field: 'email_subject' | 'email_message' | 'sms_message',
    value: string
  ) => {
    setDrafts((prev) => ({
      ...prev,
      [activeKey]: {
        ...prev[activeKey],
        [field]: value,
      },
    }));
  };

  const handleInsertPlaceholder = (placeholder: string) => {
    const token = `{${placeholder}}`;
    const targetField: 'email_subject' | 'email_message' | 'sms_message' =
      focusedField === 'sms_message' && !activeTemplate.supports_sms
        ? 'email_message'
        : focusedField;

    const el =
      targetField === 'email_subject'
        ? subjectInputRef.current
        : targetField === 'email_message'
          ? emailTextareaRef.current
          : smsTextareaRef.current;

    const current = activeTemplate[targetField] || '';
    if (el && typeof el.selectionStart === 'number' && typeof el.selectionEnd === 'number') {
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const before = current.slice(0, start);
      const after = current.slice(end);
      const needsLeadingSpace = before.length > 0 && !/\s$/.test(before);
      const inserted = `${needsLeadingSpace ? ' ' : ''}${token}`;
      const nextVal = `${before}${inserted}${after}`;
      handleFieldChange(targetField, nextVal);

      requestAnimationFrame(() => {
        el.focus();
        const cursorPos = start + inserted.length;
        el.setSelectionRange(cursorPos, cursorPos);
      });
      return;
    }

    const nextVal = `${current}${current && !current.endsWith(' ') ? ' ' : ''}${token}`;
    handleFieldChange(targetField, nextVal);
  };

  const handleSave = async () => {
    try {
      const payload: Record<string, { email_subject?: string; email_message?: string; sms_message?: string }> = {};
      for (const [k, item] of Object.entries(drafts)) {
        payload[k] = {
          email_subject: item.email_subject,
          email_message: item.email_message,
          sms_message: item.sms_message,
        };
      }
      await updateTemplates(payload).unwrap();
      setSavedSnapshot(drafts);
      toast.success('Email & SMS notification templates saved.');
    } catch (err: any) {
      toast.error(err?.data?.detail || 'Failed to save notification templates.');
    }
  };

  const handleResetCurrent = async () => {
    try {
      await resetTemplates({ template_key: activeKey }).unwrap();
      const def = DEFAULT_NOTIFICATION_TEMPLATES[activeKey];
      if (def) {
        setDrafts((prev) => ({ ...prev, [activeKey]: { ...def } }));
        setSavedSnapshot((prev) => ({ ...prev, [activeKey]: { ...def } }));
      }
      toast.success(`Restored "${activeTemplate.label}" to default wording.`);
    } catch (err: any) {
      toast.error(err?.data?.detail || 'Failed to reset template.');
    }
  };

  const previewSubject = useMemo(
    () => renderNotificationTemplate(activeTemplate.email_subject, SAMPLE_CONTEXT),
    [activeTemplate.email_subject]
  );
  const previewEmail = useMemo(
    () => renderNotificationTemplate(activeTemplate.email_message, SAMPLE_CONTEXT),
    [activeTemplate.email_message]
  );
  const previewSms = useMemo(
    () => renderNotificationTemplate(activeTemplate.sms_message, SAMPLE_CONTEXT),
    [activeTemplate.sms_message]
  );

  const smsSegments = useMemo(() => {
    const len = previewSms.length;
    if (len === 0) return 0;
    if (len <= 160) return 1;
    return Math.ceil(len / 153);
  }, [previewSms.length]);

  const allPlaceholders = activeTemplate.placeholders || [];
  const commonPlaceholders = allPlaceholders.filter((ph) => COMMON_PLACEHOLDERS.has(ph));
  const extraPlaceholdersCount = Math.max(0, allPlaceholders.length - commonPlaceholders.length);
  const displayedPlaceholders =
    showAllVariables || extraPlaceholdersCount === 0 ? allPlaceholders : commonPlaceholders;

  const effectiveTargetField: 'email_subject' | 'email_message' | 'sms_message' =
    focusedField === 'sms_message' && !activeTemplate.supports_sms ? 'email_message' : focusedField;

  if (isLoading) {
    return (
      <div className="py-16 text-center flex flex-col items-center justify-center flex-1">
        <div className="w-8 h-8 border-2 border-[#D10043] border-t-transparent rounded-full animate-spin mb-3" />
        <p className="text-sm font-medium text-slate-600">Loading message templates...</p>
      </div>
    );
  }

  const renderSidebarGroup = (heading: string, items: NotificationTemplateItem[]) => (
    <div className="space-y-2">
      <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-400 px-1.5">
        {heading}
      </p>
      <div className="space-y-1.5">
        {items.map((item) => {
          const isActive = item.key === activeKey;
          const isDirty = isTemplateDirty(item.key);
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => {
                setActiveKey(item.key);
                setShowAllVariables(false);
                if (!item.supports_sms && focusedField === 'sms_message') {
                  setFocusedField('email_message');
                }
              }}
              className={`w-full text-left p-3.5 rounded-xl border transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D10043]/30 ${
                isActive
                  ? 'bg-white border-rose-200 shadow-xs ring-1 ring-rose-100'
                  : 'bg-white/60 hover:bg-white border-transparent hover:border-slate-200/90'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <span
                  className={`text-[13px] font-semibold leading-snug break-words ${
                    isActive ? 'text-[#D10043]' : 'text-slate-900'
                  }`}
                >
                  {item.label}
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  {isDirty && (
                    <span
                      className="w-2 h-2 rounded-full bg-amber-500"
                      title="Unsaved changes in this template"
                    />
                  )}
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-medium border whitespace-nowrap ${
                      item.supports_sms
                        ? 'bg-indigo-50/90 text-indigo-700 border-indigo-200/80'
                        : 'bg-sky-50/90 text-sky-700 border-sky-200/80'
                    }`}
                  >
                    {item.supports_sms ? 'Email + SMS' : 'Email'}
                  </span>
                </div>
              </div>
              <p className="text-xs text-slate-500 mt-1.5 leading-relaxed break-words">
                {item.description}
              </p>
            </button>
          );
        })}
      </div>
    </div>
  );

  const editorContent = (
    <>
      {/* Active Template Overview Bar */}
      <div className="bg-white border border-slate-200/85 rounded-2xl p-4 sm:p-5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h3 className="text-base font-semibold text-slate-950 tracking-tight leading-snug">
              {activeTemplate.label}
            </h3>
            <span
              className={`px-2.5 py-0.5 rounded-full text-xs font-medium border whitespace-nowrap ${
                activeTemplate.supports_sms
                  ? 'bg-indigo-50 text-indigo-700 border-indigo-200/80'
                  : 'bg-sky-50 text-sky-700 border-sky-200/80'
              }`}
            >
              {activeTemplate.supports_sms ? 'Email & SMS delivery' : 'Email delivery only'}
            </span>
          </div>
          <p className="text-[13px] text-slate-500 leading-relaxed">{activeTemplate.description}</p>
        </div>

        <button
          type="button"
          onClick={handleResetCurrent}
          disabled={isResetting}
          className="w-full sm:w-auto h-9 px-3.5 bg-white hover:bg-slate-50 border border-slate-200 hover:border-slate-300 rounded-xl text-xs font-semibold text-slate-700 hover:text-slate-950 shadow-2xs transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0 sm:self-auto whitespace-nowrap"
        >
          <RotateCcw size={13} className={isResetting ? 'animate-spin' : ''} />
          <span>{isResetting ? 'Restoring...' : 'Restore Default'}</span>
        </button>
      </div>

      {/* Template Composer Card */}
      <div className="bg-white border border-slate-200/85 rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.04)] overflow-hidden">
        {/* Dynamic Variables Picker */}
        <div className="px-4 sm:px-5 py-4 bg-slate-50/70 border-b border-slate-100 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5">
                <Sparkles size={13} className="text-[#D10043]" />
                Insert dynamic field
              </span>
              <span className="text-xs text-slate-500">
                into{' '}
                <strong className="font-semibold text-slate-800">
                  {FIELD_DISPLAY_NAMES[effectiveTargetField]}
                </strong>
              </span>
            </div>

            {extraPlaceholdersCount > 0 && (
              <button
                type="button"
                onClick={() => setShowAllVariables((prev) => !prev)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#D10043] hover:text-[#b00038] cursor-pointer"
              >
                <span>
                  {showAllVariables
                    ? 'Show common fields'
                    : `Show all ${allPlaceholders.length} fields`}
                </span>
                {showAllVariables ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
              </button>
            )}
          </div>

          <div className="flex flex-wrap gap-1.5">
            {displayedPlaceholders.map((ph) => {
              const friendlyLabel = PLACEHOLDER_LABELS[ph] || ph.replace(/_/g, ' ');
              const sampleVal = SAMPLE_CONTEXT[ph];
              return (
                <button
                  key={ph}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handleInsertPlaceholder(ph)}
                  title={sampleVal ? `Inserts {${ph}} — Example: "${sampleVal.trim()}"` : `Inserts {${ph}}`}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white hover:bg-rose-50 border border-slate-200/90 hover:border-rose-200 text-xs transition-colors cursor-pointer group"
                >
                  <span className="font-medium text-slate-700 group-hover:text-[#D10043]">
                    {friendlyLabel}
                  </span>
                  <span className="font-mono text-[11px] text-slate-400 group-hover:text-rose-500">
                    {`{${ph}}`}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Form Inputs */}
        <div className="p-4 sm:p-5 space-y-5">
          {/* Email Subject */}
          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label
                htmlFor="template-email-subject"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700"
              >
                <Mail size={13} className="text-[#D10043]" />
                <span>Email subject line</span>
              </label>
              {effectiveTargetField === 'email_subject' && (
                <span className="text-[11px] font-medium text-[#D10043]">Active insert target</span>
              )}
            </div>
            <input
              ref={subjectInputRef}
              id="template-email-subject"
              type="text"
              value={activeTemplate.email_subject}
              onFocus={() => setFocusedField('email_subject')}
              onChange={(e) => handleFieldChange('email_subject', e.target.value)}
              placeholder="Enter email subject..."
              className="w-full h-10 px-3.5 bg-white border border-slate-200/90 rounded-xl text-[13.5px] font-medium text-slate-900 shadow-2xs hover:border-slate-300 focus:outline-none focus:border-[#D10043] focus:ring-3 focus:ring-[#D10043]/10 transition-all"
            />
          </div>

          {/* Email Message Body */}
          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label
                htmlFor="template-email-body"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700"
              >
                <Mail size={13} className="text-[#D10043]" />
                <span>Email body message</span>
              </label>
              {effectiveTargetField === 'email_message' && (
                <span className="text-[11px] font-medium text-[#D10043]">Active insert target</span>
              )}
            </div>
            <textarea
              ref={emailTextareaRef}
              id="template-email-body"
              rows={4}
              value={activeTemplate.email_message}
              onFocus={() => setFocusedField('email_message')}
              onChange={(e) => handleFieldChange('email_message', e.target.value)}
              placeholder="Write the email introduction sent to the candidate..."
              className="w-full px-3.5 py-3 bg-white border border-slate-200/90 rounded-xl text-[13.5px] text-slate-900 leading-relaxed shadow-2xs hover:border-slate-300 focus:outline-none focus:border-[#D10043] focus:ring-3 focus:ring-[#D10043]/10 resize-y transition-all"
            />
            {activeTemplate.supports_sms && (
              <p className="text-xs text-slate-500 mt-1.5 leading-relaxed">
                Structured schedule details (Date, Time Range, Assigned Panelist, Venue or Meeting Link, and Notes) are automatically formatted in an email summary card below this message.
              </p>
            )}
          </div>

          {/* SMS Message */}
          {activeTemplate.supports_sms && (
            <div className="pt-1 border-t border-slate-100">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5 pt-3">
                <label
                  htmlFor="template-sms-body"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700"
                >
                  <Smartphone size={13} className="text-indigo-600" />
                  <span>SMS text message</span>
                </label>
                <div className="flex items-center gap-2.5 text-xs">
                  {effectiveTargetField === 'sms_message' && (
                    <span className="text-[11px] font-medium text-indigo-600">Active insert target</span>
                  )}
                  <span className="text-slate-500 font-medium tabular-nums">
                    {previewSms.length} chars · {smsSegments} {smsSegments === 1 ? 'SMS segment' : 'SMS segments'}
                  </span>
                </div>
              </div>
              <textarea
                ref={smsTextareaRef}
                id="template-sms-body"
                rows={4}
                value={activeTemplate.sms_message}
                onFocus={() => setFocusedField('sms_message')}
                onChange={(e) => handleFieldChange('sms_message', e.target.value)}
                placeholder="Write the SMS text message..."
                className="w-full px-3.5 py-3 bg-white border border-slate-200/90 rounded-xl text-[13.5px] text-slate-900 leading-relaxed shadow-2xs hover:border-slate-300 focus:outline-none focus:border-indigo-500 focus:ring-3 focus:ring-indigo-500/10 resize-y transition-all"
              />
            </div>
          )}
        </div>
      </div>

      {/* Live Candidate Preview Card */}
      <div className="bg-white border border-slate-200/85 rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.04)] overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 bg-slate-50/60 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Eye size={15} className="text-[#D10043]" />
            <h4 className="text-sm font-semibold text-slate-900">Live Candidate Preview</h4>
          </div>
          <span className="text-xs text-slate-500 font-medium">
            Sample candidate: <strong className="font-semibold text-slate-700">Juan Dela Cruz</strong>
          </span>
        </div>

        <div className="p-4 sm:p-5 space-y-5">
          {/* Realistic Email Preview */}
          <div className="rounded-xl border border-slate-200/90 overflow-hidden bg-white">
            <div className="px-4 py-3 bg-slate-50/80 border-b border-slate-200/80 space-y-1 text-xs">
              <div className="flex items-center gap-2 text-slate-500">
                <span className="font-medium w-14 shrink-0">To:</span>
                <span className="text-slate-800 font-medium break-all">
                  Juan Dela Cruz &lt;juan.delacruz@gmail.com&gt;
                </span>
              </div>
              <div className="flex items-start gap-2 text-slate-500">
                <span className="font-medium w-14 shrink-0">Subject:</span>
                <span className="text-slate-950 font-semibold break-words leading-snug">
                  {previewSubject || '(No subject)'}
                </span>
              </div>
            </div>

            <div className="p-4 space-y-4">
              <p className="text-[13px] text-slate-700 leading-relaxed whitespace-pre-wrap break-words">
                {previewEmail || '(Email message is empty)'}
              </p>

              {/* Auto-attached Schedule Card illustration for interview emails */}
              {activeTemplate.supports_sms && (
                <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3.5 space-y-2">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-400">
                    Automatically attached schedule summary
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-slate-700">
                    <span className="inline-flex items-center gap-1.5">
                      <Calendar size={12} className="text-[#D10043] shrink-0" />
                      <span>{SAMPLE_CONTEXT.date}</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <Clock size={12} className="text-[#D10043] shrink-0" />
                      <span>{SAMPLE_CONTEXT.time_range}</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <User size={12} className="text-slate-400 shrink-0" />
                      <span>{SAMPLE_CONTEXT.interviewer_name}</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <MapPin size={12} className="text-slate-400 shrink-0" />
                      <span className="break-words">{SAMPLE_CONTEXT.location}</span>
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Realistic SMS Message Preview */}
          {activeTemplate.supports_sms && (
            <div className="rounded-xl border border-slate-200/90 bg-slate-50/70 p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                  <MessageSquare size={13} className="text-indigo-600" />
                  <span>SMS Preview · Mariwasa HR</span>
                </span>
                <span className="text-slate-500 font-medium tabular-nums">
                  {previewSms.length} chars ({smsSegments} {smsSegments === 1 ? 'segment' : 'segments'})
                </span>
              </div>
              <div className="bg-white border border-slate-200/90 rounded-2xl rounded-tl-sm px-4 py-3 text-[13px] text-slate-800 leading-relaxed shadow-2xs break-words">
                {previewSms || '(SMS message is empty)'}
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );

  const footerBar = (
    <div
      className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
        isDrawer
          ? 'px-4 sm:px-6 py-3.5 sm:py-4 border-t border-slate-200/80 bg-white shrink-0'
          : 'pt-5 mt-5 border-t border-slate-200/80'
      }`}
    >
      <div className="flex items-center gap-2 text-xs font-medium">
        {hasUnsavedChanges ? (
          <>
            <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
            <span className="text-amber-700 font-semibold">
              Unsaved changes in {dirtyKeys.length} {dirtyKeys.length === 1 ? 'template' : 'templates'}
            </span>
          </>
        ) : (
          <>
            <CheckCircle2 size={15} className="text-emerald-600 shrink-0" />
            <span className="text-slate-600">All templates are saved and active</span>
          </>
        )}
      </div>

      <div className="flex items-center gap-2.5 w-full sm:w-auto shrink-0">
        {isDrawer && onClose && (
          <button
            type="button"
            onClick={onClose}
            className="flex-1 sm:flex-none h-10 px-4 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 hover:border-slate-300 text-slate-700 text-[13px] font-semibold transition-colors cursor-pointer text-center"
          >
            Close
          </button>
        )}
        <button
          type="button"
          onClick={handleSave}
          disabled={isSaving}
          className="flex-1 sm:flex-none h-10 px-5 bg-[#D10043] hover:bg-[#b5003a] text-white rounded-xl text-[13px] font-semibold shadow-xs transition-colors inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 whitespace-nowrap"
        >
          <Save size={15} className="shrink-0" />
          <span>{isSaving ? 'Saving...' : 'Save Templates'}</span>
        </button>
      </div>
    </div>
  );

  // Full-height split-pane layout inside Right-Side Drawer
  if (isDrawer) {
    return (
      <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
          {/* Left Event Rail */}
          <aside className="w-full lg:w-[300px] xl:w-[320px] shrink-0 bg-slate-50/80 border-b lg:border-b-0 lg:border-r border-slate-200/80 overflow-y-auto overscroll-contain p-4 space-y-5 max-h-[240px] lg:max-h-none">
            {renderSidebarGroup('Interview Scheduling', groupedTemplates.interview)}
            {renderSidebarGroup('Application Status Updates', groupedTemplates.application)}
          </aside>

          {/* Right Editor & Live Preview Scrollable Pane */}
          <div className="flex-1 min-w-0 overflow-y-auto overscroll-contain p-4 sm:p-6 space-y-5 bg-[#F8FAFC]/60">
            {editorContent}
          </div>
        </div>

        {/* Sticky Drawer Footer */}
        {footerBar}
      </div>
    );
  }

  // Embedded layout inside Admin System Settings
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 sm:gap-6 items-start">
        <aside className="xl:col-span-4 min-w-0 bg-slate-50/75 border border-slate-200/80 rounded-2xl p-3.5 sm:p-4 space-y-5">
          {renderSidebarGroup('Interview Scheduling', groupedTemplates.interview)}
          {renderSidebarGroup('Application Status Updates', groupedTemplates.application)}
        </aside>

        <div className="xl:col-span-8 min-w-0 space-y-5">{editorContent}</div>
      </div>

      {footerBar}
    </div>
  );
};

export default NotificationTemplatesEditor;
