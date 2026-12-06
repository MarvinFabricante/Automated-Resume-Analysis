import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import type { ApplicationThreadItem, ThreadCandidateProfile } from '../../services/chatService';

interface ApplicantConversationProfileProps {
  thread: ApplicationThreadItem;
  profile: ThreadCandidateProfile | null;
  isExpanded: boolean;
}

export default function ApplicantConversationProfile({
  thread,
  profile,
  isExpanded,
}: ApplicantConversationProfileProps) {
  const details = [
    { label: 'Email', value: thread.candidate_email },
    { label: 'Phone', value: profile?.phone },
    { label: 'Location', value: profile?.location },
    { label: 'Current job title', value: profile?.current_job_title },
    { label: 'Current company', value: profile?.current_company },
  ].filter(({ value }) => value?.trim());
  // Account email also resolves older applications that were linked by email alone.
  const profileIdentifier = thread.candidate_email || thread.candidate_id;

  return (
    <aside
      id="conversation-applicant-profile"
      aria-labelledby="conversation-profile-heading"
      className={`${isExpanded ? 'block' : 'hidden'} max-h-60 sm:max-h-64 shrink-0 overflow-y-auto border-b border-slate-200 bg-white p-3.5 sm:p-4 xl:order-last xl:block xl:max-h-none xl:w-56 xl:border-b-0 xl:border-l 2xl:w-64 2xl:p-5`}
    >
      <h3 id="conversation-profile-heading" className="text-sm font-semibold text-slate-900">
        Applicant profile
      </h3>
      {details.length > 0 && (
        <dl className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-1">
          {details.map(({ label, value }) => (
            <div key={label} className="min-w-0">
              <dt className="text-xs font-medium text-slate-500">{label}</dt>
              <dd className="mt-1 text-sm [overflow-wrap:anywhere] text-slate-800">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {profile?.bio?.trim() && (
        <div className="mt-4 border-t border-slate-200 pt-4">
          <h4 className="text-xs font-medium text-slate-500">About</h4>
          <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed [overflow-wrap:anywhere] text-slate-800">
            {profile.bio}
          </p>
        </div>
      )}
      {profileIdentifier && (
        <Link
          href={`/hr/applicant/${encodeURIComponent(profileIdentifier)}`}
          className="mt-5 inline-flex items-center gap-1.5 rounded text-sm font-semibold text-[#D10043] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D10043]"
        >
          View applicant record
          <ArrowUpRight size={14} aria-hidden="true" />
        </Link>
      )}
    </aside>
  );
}
