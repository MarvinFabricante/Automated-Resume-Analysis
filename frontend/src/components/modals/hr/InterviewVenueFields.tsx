import React, { useId, useMemo } from 'react';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import {
  detectMeetingPlatform,
  resolveMeetingPlatform,
  validMeetingLink,
} from '../../../utils/meetingPlatform';
import { SelectWithOther } from '../../common/SelectWithOther';
import { MARIWASA_INTERVIEW_LOCATIONS, OptionGroup } from '../../../data/formOptions';

export { validMeetingLink };

export interface InterviewVenue {
  interviewType: string;
  location: string;
  meetingLink: string;
  instructions: string;
  platform: string;
}

export const emptyInterviewVenue: InterviewVenue = {
  interviewType: '',
  location: '',
  meetingLink: '',
  instructions: '',
  platform: '',
};

export function validInterviewVenue(value: InterviewVenue): boolean {
  return value.interviewType === 'Onsite'
    ? !!value.location.trim()
    : value.interviewType === 'Online' && validMeetingLink(value.meetingLink);
}

export function getInterviewVenueError(value: InterviewVenue): string | null {
  if (!value.interviewType) {
    return 'Choose an interview type (Onsite or Online).';
  }
  if (value.interviewType === 'Onsite') {
    return value.location.trim() ? null : 'Select the interview location.';
  }
  if (value.interviewType === 'Online') {
    return validMeetingLink(value.meetingLink)
      ? null
      : 'Enter a valid meeting URL starting with https://.';
  }
  return 'Choose an interview type (Onsite or Online).';
}

export function venuePayload(value: InterviewVenue) {
  const autoPlatform =
    value.interviewType === 'Online'
      ? resolveMeetingPlatform(value.meetingLink, value.platform)
      : null;

  return {
    interview_type: value.interviewType,
    location: value.interviewType === 'Onsite' ? value.location.trim() : null,
    meeting_link: value.interviewType === 'Online' ? value.meetingLink.trim() : null,
    instructions: value.instructions.trim() || null,
    platform: autoPlatform,
  };
}

export default function InterviewVenueFields({
  value,
  onChange,
  companyAddress = '',
}: {
  value: InterviewVenue;
  onChange: (value: InterviewVenue) => void;
  companyAddress?: string;
}) {
  const id = useId();

  const locationOptions = useMemo<OptionGroup[]>(() => {
    const trimmedCompanyAddr = (companyAddress || '').trim();
    if (!trimmedCompanyAddr) return MARIWASA_INTERVIEW_LOCATIONS;
    const exists = MARIWASA_INTERVIEW_LOCATIONS.some((grp) =>
      grp.options.some((opt) => opt.toLowerCase() === trimmedCompanyAddr.toLowerCase())
    );
    if (exists) return MARIWASA_INTERVIEW_LOCATIONS;
    return [
      {
        group: 'Configured Company Address',
        options: [trimmedCompanyAddr],
      },
      ...MARIWASA_INTERVIEW_LOCATIONS,
    ];
  }, [companyAddress]);

  const field =
    'w-full px-4 py-2.5 border border-slate-300 rounded-xl text-sm text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-[#D10043]/20 focus:border-[#D10043] transition-all';
  const error = 'text-xs text-red-700 mt-1';

  const isOnline = value.interviewType === 'Online';
  const hasLinkText = Boolean(value.meetingLink && value.meetingLink.trim());
  const isValidLink = hasLinkText && validMeetingLink(value.meetingLink);
  const detectedPlatform = hasLinkText ? detectMeetingPlatform(value.meetingLink) : null;

  const handleLinkChange = (nextLink: string) => {
    const autoPlatform = detectMeetingPlatform(nextLink) || '';
    onChange({
      ...value,
      meetingLink: nextLink,
      platform: autoPlatform,
    });
  };

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <div className={isOnline ? 'sm:col-span-2' : ''}>
        <label htmlFor={`${id}-type`} className="block text-sm font-semibold mb-1">
          Interview type *
        </label>
        <select
          id={`${id}-type`}
          className={field}
          required
          value={value.interviewType}
          aria-describedby={`${id}-type-error`}
          aria-invalid={!value.interviewType}
          onChange={(e) =>
            onChange({
              ...value,
              interviewType: e.target.value,
              location: value.location || companyAddress,
            })
          }
        >
          <option value="">Choose interview type</option>
          <option>Onsite</option>
          <option>Online</option>
        </select>
        {!value.interviewType && (
          <p id={`${id}-type-error`} className={error}>
            Choose Onsite or Online.
          </p>
        )}
      </div>

      {value.interviewType === 'Onsite' && (
        <>
          <div>
            <label htmlFor={`${id}-location`} className="block text-sm font-semibold mb-1">
              Location *
            </label>
            <SelectWithOther
              id={`${id}-location`}
              value={value.location}
              onChange={(nextLocation) => onChange({ ...value, location: nextLocation })}
              options={locationOptions}
              emptyLabel="Select Mariwasa location..."
              otherPlaceholder="Enter custom interview location..."
              required
              selectClassName={`${field} appearance-none pr-10 cursor-pointer ${
                !value.location.trim() ? 'border-rose-400 focus:border-[#D10043]' : ''
              }`}
            />
            {!value.location.trim() && (
              <p id={`${id}-location-error`} className={error}>
                Select the interview location.
              </p>
            )}
          </div>
          <div className="sm:col-span-2">
            <label htmlFor={`${id}-instructions`} className="block text-sm font-semibold mb-1">
              Extra instructions (optional)
            </label>
            <textarea
              id={`${id}-instructions`}
              className={field}
              value={value.instructions}
              placeholder="Which gate, who to look for, or what to bring"
              onChange={(e) => onChange({ ...value, instructions: e.target.value })}
            />
          </div>
        </>
      )}

      {isOnline && (
        <div className="sm:col-span-2">
          <label htmlFor={`${id}-link`} className="block text-sm font-semibold mb-1">
            Meeting link *
          </label>
          <input
            id={`${id}-link`}
            type="url"
            className={`${field} ${
              hasLinkText && !isValidLink
                ? 'border-red-400 focus:border-red-500 focus:ring-red-200'
                : isValidLink
                  ? 'border-emerald-400 focus:border-emerald-500 focus:ring-emerald-200'
                  : ''
            }`}
            required
            value={value.meetingLink}
            placeholder="https://meet.google.com/... or https://zoom.us/j/..."
            aria-invalid={hasLinkText && !isValidLink}
            aria-describedby={`${id}-link-feedback`}
            onChange={(e) => handleLinkChange(e.target.value)}
          />

          {hasLinkText && !isValidLink && (
            <p
              id={`${id}-link-feedback`}
              role="alert"
              className="mt-1.5 text-xs text-red-700 font-medium flex items-center gap-1.5"
            >
              <AlertCircle size={14} className="shrink-0" />
              <span>Enter a valid meeting URL starting with https://.</span>
            </p>
          )}

          {isValidLink && (
            <p
              id={`${id}-link-feedback`}
              className="mt-1.5 text-xs text-emerald-700 font-medium flex items-center gap-1.5"
            >
              <CheckCircle2 size={14} className="shrink-0" />
              <span>
                {detectedPlatform && detectedPlatform !== 'Other'
                  ? `Valid ${detectedPlatform} link.`
                  : 'Valid meeting link.'}
              </span>
            </p>
          )}
        </div>
      )}
    </div>
  );
}
