'use client';

import React from 'react';
import { ShieldCheck } from 'lucide-react';

interface GuestPrivacyConsentBoxProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  ttlHours?: number;
  disabled?: boolean;
}

const GuestPrivacyConsentBox: React.FC<GuestPrivacyConsentBoxProps> = ({
  checked,
  onChange,
  ttlHours = 24,
  disabled = false,
}) => {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-3.5 space-y-2">
      <div className="flex items-start gap-2">
        <ShieldCheck className="w-4 h-4 text-[#D10043] shrink-0 mt-0.5" />
        <div className="text-xs text-slate-700 space-y-1 leading-relaxed">
          <p className="font-semibold text-slate-900">Privacy Notice for Guest Resume Processing</p>
          <p>
            When you upload a resume, our system and AI service (Google Gemini) extract your education,
            work experience, skills, and contact details so we can help fill your form and match open roles.
            Your file and answers are kept temporarily for <strong>{ttlHours} hours</strong> if you don&apos;t
            submit, then automatically deleted. <strong>Nothing is shared with HR until you sign in and submit your application.</strong>
          </p>
        </div>
      </div>

      <label className="flex items-start gap-2.5 pt-1 cursor-pointer">
        <input
          type="checkbox"
          checked={checked}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
          className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#D10043] focus:ring-[#D10043]"
        />
        <span className="text-xs font-medium text-slate-900">
          I agree to this temporary processing of my resume and application details (including by the AI service) for up to {ttlHours} hours.
        </span>
      </label>
    </div>
  );
};

export default GuestPrivacyConsentBox;
