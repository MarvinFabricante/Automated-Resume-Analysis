import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Mail, MessageSquare, RotateCcw } from 'lucide-react';
import { useGetNotificationTemplatesQuery } from '../../redux/api/apiSlice';
import {
  buildInterviewTemplateContext,
  DEFAULT_NOTIFICATION_TEMPLATES,
  renderNotificationTemplate,
} from '../../utils/notificationTemplates';

export interface CustomMessageValues {
  customEmailSubject: string;
  customEmailMessage: string;
  customSmsMessage: string;
  isCustomized: boolean;
}

interface CustomMessagePreviewSectionProps {
  templateKey: 'interview_scheduled' | 'interview_rescheduled' | 'interview_canceled';
  candidateName?: string;
  candidateEmail?: string;
  jobTitle?: string;
  interviewTitle?: string;
  startTime?: string | Date;
  endTime?: string | Date;
  interviewerName?: string;
  interviewerEmail?: string;
  location?: string;
  meetingLink?: string;
  notes?: string;
  reason?: string;
  /** Kept for backwards compatibility; section is always expanded and non-collapsible. */
  defaultExpanded?: boolean;
  onChange: (values: CustomMessageValues) => void;
}

const resizeTextareaToContent = (el: HTMLTextAreaElement | null, minHeightPx: number) => {
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = `${Math.max(minHeightPx, el.scrollHeight + 4)}px`;
};

const CustomMessagePreviewSection: React.FC<CustomMessagePreviewSectionProps> = ({
  templateKey,
  candidateName,
  candidateEmail,
  jobTitle,
  interviewTitle,
  startTime,
  endTime,
  interviewerName,
  interviewerEmail,
  location,
  meetingLink,
  notes,
  reason,
  onChange,
}) => {
  const { data: savedTemplates } = useGetNotificationTemplatesQuery();
  const [isCustomized, setIsCustomized] = useState<boolean>(false);
  const emailTextareaRef = useRef<HTMLTextAreaElement>(null);
  const smsTextareaRef = useRef<HTMLTextAreaElement>(null);

  const templateDef = useMemo(() => {
    const def = DEFAULT_NOTIFICATION_TEMPLATES[templateKey];
    const saved = savedTemplates?.[templateKey];
    return {
      ...def,
      ...(saved || {}),
    };
  }, [savedTemplates, templateKey]);

  const renderedDefaults = useMemo(() => {
    const ctx = buildInterviewTemplateContext({
      candidateName,
      candidateEmail,
      jobTitle,
      interviewTitle,
      startTime,
      endTime,
      interviewerName,
      interviewerEmail,
      location,
      meetingLink,
      notes,
      reason,
    });
    return {
      subject: renderNotificationTemplate(templateDef.email_subject, ctx),
      email: renderNotificationTemplate(templateDef.email_message, ctx),
      sms: renderNotificationTemplate(templateDef.sms_message, ctx),
    };
  }, [
    templateDef,
    candidateName,
    candidateEmail,
    jobTitle,
    interviewTitle,
    startTime,
    endTime,
    interviewerName,
    interviewerEmail,
    location,
    meetingLink,
    notes,
    reason,
  ]);

  const [subject, setSubject] = useState<string>(renderedDefaults.subject);
  const [emailBody, setEmailBody] = useState<string>(renderedDefaults.email);
  const [smsBody, setSmsBody] = useState<string>(renderedDefaults.sms);

  useEffect(() => {
    if (!isCustomized) {
      setSubject(renderedDefaults.subject);
      setEmailBody(renderedDefaults.email);
      setSmsBody(renderedDefaults.sms);
      onChange({
        customEmailSubject: '',
        customEmailMessage: '',
        customSmsMessage: '',
        isCustomized: false,
      });
    }
  }, [renderedDefaults, isCustomized, onChange]);

  useLayoutEffect(() => {
    resizeTextareaToContent(emailTextareaRef.current, 150);
  }, [emailBody]);

  useLayoutEffect(() => {
    resizeTextareaToContent(smsTextareaRef.current, 110);
  }, [smsBody]);

  const handleEdit = (field: 'subject' | 'email' | 'sms', value: string) => {
    const nextSubject = field === 'subject' ? value : subject;
    const nextEmail = field === 'email' ? value : emailBody;
    const nextSms = field === 'sms' ? value : smsBody;

    if (field === 'subject') setSubject(value);
    if (field === 'email') setEmailBody(value);
    if (field === 'sms') setSmsBody(value);

    setIsCustomized(true);
    onChange({
      customEmailSubject: nextSubject,
      customEmailMessage: nextEmail,
      customSmsMessage: nextSms,
      isCustomized: true,
    });
  };

  const handleReset = () => {
    setIsCustomized(false);
    setSubject(renderedDefaults.subject);
    setEmailBody(renderedDefaults.email);
    setSmsBody(renderedDefaults.sms);
    onChange({
      customEmailSubject: '',
      customEmailMessage: '',
      customSmsMessage: '',
      isCustomized: false,
    });
  };

  const smsSegments = Math.max(1, Math.ceil(smsBody.length / 160));

  return (
    <section
      aria-label="Editable Email and SMS Notification Message"
      className="border border-slate-200/90 rounded-2xl bg-white shadow-2xs overflow-hidden"
    >
      {/* Always-Visible Static Header (Non-Collapsible) */}
      <div className="px-4 sm:px-5 py-3.5 bg-slate-50/80 border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-rose-50 text-[#D10043] border border-rose-100 flex items-center justify-center shrink-0">
            <MessageSquare size={15} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h4 className="text-[13px] font-semibold text-slate-900 leading-snug">
                Editable Email &amp; SMS Notification Message
              </h4>
              {isCustomized ? (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wide bg-amber-50 text-amber-800 border border-amber-200">
                  Customized
                </span>
              ) : (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wide bg-emerald-50 text-emerald-700 border border-emerald-200">
                  Auto-Synced
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-0.5 leading-snug">
              Pre-filled with live schedule details — edit directly below before sending to the candidate.
            </p>
          </div>
        </div>

        {isCustomized && (
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-[#D10043] bg-rose-50 hover:bg-rose-100 border border-rose-200/80 transition-colors cursor-pointer shrink-0"
          >
            <RotateCcw size={12} />
            <span>Reset to Template</span>
          </button>
        )}
      </div>

      {/* Spacious Always-Visible Editor Body */}
      <div className="p-4 sm:p-5 space-y-4 bg-white">
        {/* Email Subject */}
        <div className="space-y-1.5">
          <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
            <Mail size={13} className="text-[#D10043] shrink-0" />
            <span>Email Subject</span>
          </label>
          <input
            type="text"
            value={subject}
            onChange={(e) => handleEdit('subject', e.target.value)}
            placeholder="Enter email subject line..."
            className="w-full px-3.5 py-2.5 bg-slate-50/70 focus:bg-white border border-slate-200 rounded-xl text-[13px] font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#D10043]/20 focus:border-[#D10043] transition-colors"
          />
        </div>

        {/* Email Message — Auto-Growing Spacious Textarea */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
              <Mail size={13} className="text-[#D10043] shrink-0" />
              <span>Email Message</span>
            </label>
            <span className="text-[11px] font-medium text-slate-400">
              Expands automatically as you type
            </span>
          </div>
          <textarea
            ref={emailTextareaRef}
            rows={6}
            value={emailBody}
            onChange={(e) => handleEdit('email', e.target.value)}
            placeholder="Write the email notification body..."
            className="w-full min-h-[150px] px-3.5 py-3 bg-slate-50/70 focus:bg-white border border-slate-200 rounded-xl text-[13px] leading-relaxed font-normal text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#D10043]/20 focus:border-[#D10043] transition-colors overflow-hidden resize-y"
          />
        </div>

        {/* SMS Message — Auto-Growing Spacious Textarea */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
              <MessageSquare size={13} className="text-indigo-600 shrink-0" />
              <span>SMS Message</span>
            </label>
            <span className="text-[11px] font-medium text-slate-500 tabular-nums">
              {smsBody.length} chars · {smsSegments} SMS
            </span>
          </div>
          <textarea
            ref={smsTextareaRef}
            rows={4}
            value={smsBody}
            onChange={(e) => handleEdit('sms', e.target.value)}
            placeholder="Write the SMS notification message..."
            className="w-full min-h-[110px] px-3.5 py-3 bg-slate-50/70 focus:bg-white border border-slate-200 rounded-xl text-[13px] leading-relaxed font-normal text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-colors overflow-hidden resize-y"
          />
        </div>
      </div>
    </section>
  );
};

export default CustomMessagePreviewSection;
