import React, { useState } from 'react';
import {
  Briefcase,
  Building2,
  Calendar,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  FileText,
  Globe,
  Layers,
  Mail,
  MapPin,
  Phone,
} from 'lucide-react';
import { getAssetUrl } from '../../../services/api';
import { getStatusBadgeMeta } from '../../../utils/applicationTracker';
import { parseNotificationDate } from '../../../utils/notificationUtils';

export interface ApplicantPosition {
  id: number;
  job_id: number;
  job_title: string;
  department?: string;
  location?: string;
  status: string;
  match_score?: number | null;
  applied_date: string;
  source: string;
  import_origin?: string;
  skills: string[];
}

export interface GroupedApplicant {
  personKey: string;
  userId?: number;
  email: string;
  allEmails: string[];
  name: string;
  phone?: string;
  location?: string;
  profileImage?: string;
  skills: string[];
  positions: ApplicantPosition[];
  latestStatus: string;
  primaryMatchScore: number | null;
  latestAppliedDate: string;
  source: string;
  import_origin?: string;
}

export interface ApplicantItemProps {
  applicant: GroupedApplicant;
  primaryPos?: ApplicantPosition;
  onOpenProfile: (email: string) => void;
}

const TABLE_INITIAL_SKILLS = 4;
const CARD_INITIAL_SKILLS = 6;

export function normalizeSkillsList(raw: unknown): string[] {
  const list = Array.isArray(raw)
    ? raw
    : typeof raw === 'string'
      ? raw.split(/[,;\n•]+/)
      : [];
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const item of list) {
    const val = String(item || '').trim();
    if (!val) continue;
    const lower = val.toLowerCase();
    if (lower === 'n/a' || lower === 'none' || lower === '-') continue;
    if (!seen.has(lower)) {
      seen.add(lower);
      cleaned.push(val);
    }
  }
  return cleaned;
}

export function formatDirectoryDate(dateStr?: string): string {
  if (!dateStr) return '—';
  try {
    const d = parseNotificationDate(dateStr);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  } catch {
    return '—';
  }
}

export function formatRelativeApplied(dateStr?: string): string {
  if (!dateStr) return '';
  try {
    const d = parseNotificationDate(dateStr);
    if (Number.isNaN(d.getTime())) return '';
    const diffMs = Date.now() - d.getTime();
    if (diffMs < 0) return 'Just now';
    const diffMins = Math.floor(diffMs / 60000);
    const diffHrs = Math.floor(diffMs / 3600000);
    const diffDays = Math.floor(diffHrs / 24);
    if (diffMins < 5) return 'Just now';
    if (diffMins < 60) return `${diffMins}m ago`;
    if (diffHrs < 24) return `${diffHrs}h ago`;
    if (diffDays === 1) return 'Yesterday';
    if (diffDays < 30) return `${diffDays}d ago`;
    return '';
  } catch {
    return '';
  }
}

function getInitials(name: string): string {
  const parts = (name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'AP';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function getScoreMeta(score: number | null) {
  if (score === null) {
    return {
      rounded: null as number | null,
      tier: 'Pending',
      textClass: 'text-slate-500',
      barClass: 'bg-slate-300',
      badgeClass: 'bg-slate-100 text-slate-600 border-slate-200',
    };
  }
  const rounded = Math.max(0, Math.min(100, Math.round(score)));
  if (rounded >= 80) {
    return {
      rounded,
      tier: 'High Match',
      textClass: 'text-emerald-700',
      barClass: 'bg-emerald-500',
      badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200/80',
    };
  }
  if (rounded >= 60) {
    return {
      rounded,
      tier: 'Moderate',
      textClass: 'text-amber-700',
      barClass: 'bg-amber-400',
      badgeClass: 'bg-amber-50 text-amber-700 border-amber-200/80',
    };
  }
  return {
    rounded,
    tier: 'Basic',
    textClass: 'text-slate-700',
    barClass: 'bg-slate-400',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
  };
}

function getDisplaySkills(applicant: GroupedApplicant, primaryPos?: ApplicantPosition): string[] {
  const seen = new Set<string>();
  const merged: string[] = [];
  const addAll = (items?: string[]) => {
    if (!items) return;
    for (const s of items) {
      const key = s.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        merged.push(s);
      }
    }
  };
  addAll(primaryPos?.skills);
  addAll(applicant.skills);
  return merged;
}

export const ApplicantAvatar: React.FC<{ name: string; profileImage?: string; size?: 'sm' | 'md' }> = ({
  name,
  profileImage,
  size = 'md',
}) => {
  const [imgError, setImgError] = useState(false);
  const sizeClass = size === 'md' ? 'w-10 h-10 rounded-xl text-xs' : 'w-9 h-9 rounded-xl text-xs';

  if (profileImage && !imgError) {
    return (
      <div
        className={`${sizeClass} overflow-hidden shrink-0 border border-slate-200/90 bg-slate-100 shadow-2xs`}
      >
        <img
          src={getAssetUrl(profileImage)}
          alt=""
          onError={() => setImgError(true)}
          className="w-full h-full object-cover"
        />
      </div>
    );
  }

  return (
    <div
      className={`${sizeClass} bg-gradient-to-br from-rose-50 to-slate-100 text-[#D10043] font-semibold flex items-center justify-center shrink-0 border border-rose-200/70 shadow-2xs`}
    >
      {getInitials(name)}
    </div>
  );
};

export const ApplicantDirectoryRow: React.FC<ApplicantItemProps> = ({
  applicant,
  primaryPos,
  onOpenProfile,
}) => {
  const [skillsExpanded, setSkillsExpanded] = useState(false);
  const [positionsExpanded, setPositionsExpanded] = useState(false);

  const displayJobTitle = primaryPos?.job_title || 'General Position';
  const displayDepartment = primaryPos?.department;
  const displayStatus = primaryPos?.status || applicant.latestStatus;
  const displayMatchScore = primaryPos ? primaryPos.match_score ?? null : applicant.primaryMatchScore;
  const displayDate = primaryPos?.applied_date || applicant.latestAppliedDate;
  const displaySource = primaryPos?.source || applicant.source || 'Online';
  const displayOrigin = primaryPos?.import_origin || applicant.import_origin;
  const isImported = !displaySource.toLowerCase().includes('online');

  const otherPositions = applicant.positions.filter((p) => p.id !== primaryPos?.id);
  const statusMeta = getStatusBadgeMeta(displayStatus);
  const scoreMeta = getScoreMeta(displayMatchScore);
  const relativeApplied = formatRelativeApplied(displayDate);

  const skillsList = getDisplaySkills(applicant, primaryPos);
  const hasExtraSkills = skillsList.length > TABLE_INITIAL_SKILLS;
  const visibleSkills = skillsExpanded ? skillsList : skillsList.slice(0, TABLE_INITIAL_SKILLS);
  const hiddenSkillsCount = Math.max(0, skillsList.length - TABLE_INITIAL_SKILLS);

  return (
    <tr
      onClick={() => onOpenProfile(applicant.email)}
      className="hover:bg-slate-50/80 transition-colors cursor-pointer group align-top"
    >
      {/* Column 1: Applicant Identity */}
      <td className="py-4 px-5 min-w-[240px]">
        <div className="flex items-start gap-3">
          <ApplicantAvatar name={applicant.name} profileImage={applicant.profileImage} />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-slate-900 group-hover:text-[#D10043] transition-colors leading-snug break-words">
              {applicant.name}
            </p>
            <p className="text-xs text-slate-500 mt-0.5 break-all leading-relaxed">
              {applicant.email}
            </p>
            {(applicant.phone || applicant.location) && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-1.5 text-[11px] text-slate-500">
                {applicant.phone && (
                  <span className="inline-flex items-center gap-1 whitespace-nowrap">
                    <Phone size={11} className="text-slate-400 shrink-0" />
                    <span>{applicant.phone}</span>
                  </span>
                )}
                {applicant.location && (
                  <span className="inline-flex items-center gap-1">
                    <MapPin size={11} className="text-slate-400 shrink-0" />
                    <span>{applicant.location}</span>
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
      </td>

      {/* Column 2: Role, Multi-Position Expansion & Expandable Skills */}
      <td className="py-4 px-5 min-w-[300px]">
        <div className="space-y-2.5">
          {/* Primary Role + Multi-role Toggle */}
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold text-slate-900 leading-snug">
                {displayJobTitle}
              </span>
              {otherPositions.length > 0 && (
                <button
                  type="button"
                  data-testid="toggle-applicant-positions"
                  aria-expanded={positionsExpanded}
                  onClick={(e) => {
                    e.stopPropagation();
                    setPositionsExpanded((prev) => !prev);
                  }}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                    positionsExpanded
                      ? 'bg-violet-600 text-white border-violet-600'
                      : 'bg-violet-50 hover:bg-violet-100 text-violet-700 border-violet-200/90'
                  }`}
                >
                  <Layers size={11} />
                  <span>
                    {positionsExpanded
                      ? 'Hide other roles'
                      : `+${otherPositions.length} more ${otherPositions.length === 1 ? 'role' : 'roles'}`}
                  </span>
                  {positionsExpanded ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
                </button>
              )}
            </div>

            {displayDepartment && (
              <p className="inline-flex items-center gap-1 text-xs text-slate-500 mt-0.5">
                <Building2 size={11} className="text-slate-400 shrink-0" />
                <span>{displayDepartment}</span>
              </p>
            )}

            {/* Expanded Additional Positions Tray */}
            {positionsExpanded && otherPositions.length > 0 && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="mt-2 rounded-xl border border-violet-200/80 bg-violet-50/40 divide-y divide-violet-200/50 overflow-hidden"
              >
                {otherPositions.map((pos) => {
                  const posStatus = getStatusBadgeMeta(pos.status);
                  const posScore = getScoreMeta(pos.match_score ?? null);
                  return (
                    <div
                      key={pos.id}
                      className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-800 leading-snug">{pos.job_title}</p>
                        <p className="text-[11px] text-slate-500">
                          Applied {formatDirectoryDate(pos.applied_date)}
                          {pos.department ? ` · ${pos.department}` : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {posScore.rounded !== null && (
                          <span
                            className={`px-1.5 py-0.5 rounded-md border text-[11px] font-semibold tabular-nums ${posScore.badgeClass}`}
                          >
                            {posScore.rounded}%
                          </span>
                        )}
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border whitespace-nowrap ${posStatus.badgeClass}`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${posStatus.dotClass}`} />
                          <span>{posStatus.label}</span>
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Expandable Candidate Skills */}
          {skillsList.length > 0 && (
            <div
              onClick={(e) => {
                if (skillsExpanded) e.stopPropagation();
              }}
              className={
                skillsExpanded
                  ? 'p-2.5 rounded-xl bg-slate-50 border border-slate-200/80 max-h-36 overflow-y-auto'
                  : ''
              }
            >
              <div className="flex flex-wrap items-center gap-1.5">
                {visibleSkills.map((skill) => (
                  <span
                    key={skill}
                    className="inline-flex items-center px-2 py-0.5 rounded-md bg-white border border-slate-200/90 text-[11px] font-medium text-slate-700 leading-snug"
                  >
                    {skill}
                  </span>
                ))}

                {hasExtraSkills && (
                  <button
                    type="button"
                    data-testid="toggle-applicant-skills"
                    aria-expanded={skillsExpanded}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSkillsExpanded((prev) => !prev);
                    }}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                      skillsExpanded
                        ? 'bg-slate-800 text-white border-slate-800 hover:bg-slate-900'
                        : 'bg-rose-50/80 hover:bg-rose-100 text-[#D10043] border-rose-200/80'
                    }`}
                  >
                    <span>{skillsExpanded ? 'Show less' : `+${hiddenSkillsCount} more`}</span>
                    {skillsExpanded ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </td>

      {/* Column 3: ATS Match */}
      <td className="py-4 px-5 w-[140px]">
        {scoreMeta.rounded !== null ? (
          <div className="space-y-1.5">
            <div className="flex items-baseline justify-between gap-2">
              <span className={`text-sm font-bold tabular-nums ${scoreMeta.textClass}`}>
                {scoreMeta.rounded}%
              </span>
              <span className="text-[11px] font-medium text-slate-500 whitespace-nowrap">
                {scoreMeta.tier}
              </span>
            </div>
            <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
              <div
                className={`h-full rounded-full ${scoreMeta.barClass}`}
                style={{ width: `${scoreMeta.rounded}%` }}
              />
            </div>
          </div>
        ) : (
          <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs font-medium text-slate-500 whitespace-nowrap">
            Not Scored
          </span>
        )}
      </td>

      {/* Column 4: Status */}
      <td className="py-4 px-5 w-[165px]">
        <span
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border whitespace-nowrap ${statusMeta.badgeClass}`}
        >
          <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${statusMeta.dotClass}`} />
          <span>{statusMeta.label}</span>
        </span>
      </td>

      {/* Column 5: Source & Date Applied */}
      <td className="py-4 px-5 w-[180px]">
        <div className="space-y-1.5">
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border whitespace-nowrap ${
              isImported
                ? 'bg-amber-50 text-amber-800 border-amber-200/90'
                : 'bg-slate-100/90 text-slate-700 border-slate-200/90'
            }`}
            title={isImported ? `Imported: ${displayOrigin || 'Walk-in'}` : 'Online portal application'}
          >
            {isImported ? (
              <FileText size={11} className="text-amber-600 shrink-0" />
            ) : (
              <Globe size={11} className="text-slate-500 shrink-0" />
            )}
            <span>{isImported ? 'Imported' : 'Online'}</span>
            {isImported && displayOrigin && <span className="opacity-80">· {displayOrigin}</span>}
          </span>
          <div className="text-xs text-slate-600 font-medium tabular-nums whitespace-nowrap">
            {formatDirectoryDate(displayDate)}
            {relativeApplied && (
              <span className="text-[11px] font-normal text-slate-400 ml-1.5">
                ({relativeApplied})
              </span>
            )}
          </div>
        </div>
      </td>

      {/* Column 6: Actions */}
      <td className="py-4 px-5 text-right w-[135px]">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onOpenProfile(applicant.email);
          }}
          className="inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-xl bg-white hover:bg-[#D10043] text-slate-700 hover:text-white border border-slate-200 hover:border-[#D10043] shadow-2xs text-xs font-semibold transition-all cursor-pointer whitespace-nowrap"
        >
          <span>View Profile</span>
          <ExternalLink size={12} />
        </button>
      </td>
    </tr>
  );
};

export const ApplicantDirectoryCard: React.FC<ApplicantItemProps> = ({
  applicant,
  primaryPos,
  onOpenProfile,
}) => {
  const [skillsExpanded, setSkillsExpanded] = useState(false);
  const [positionsExpanded, setPositionsExpanded] = useState(false);

  const displayJobTitle = primaryPos?.job_title || 'General Position';
  const displayDepartment = primaryPos?.department;
  const displayStatus = primaryPos?.status || applicant.latestStatus;
  const displayMatchScore = primaryPos ? primaryPos.match_score ?? null : applicant.primaryMatchScore;
  const displayDate = primaryPos?.applied_date || applicant.latestAppliedDate;
  const displaySource = primaryPos?.source || applicant.source || 'Online';
  const displayOrigin = primaryPos?.import_origin || applicant.import_origin;
  const isImported = !displaySource.toLowerCase().includes('online');

  const otherPositions = applicant.positions.filter((p) => p.id !== primaryPos?.id);
  const statusMeta = getStatusBadgeMeta(displayStatus);
  const scoreMeta = getScoreMeta(displayMatchScore);
  const relativeApplied = formatRelativeApplied(displayDate);

  const skillsList = getDisplaySkills(applicant, primaryPos);
  const hasExtraSkills = skillsList.length > CARD_INITIAL_SKILLS;
  const visibleSkills = skillsExpanded ? skillsList : skillsList.slice(0, CARD_INITIAL_SKILLS);
  const hiddenSkillsCount = Math.max(0, skillsList.length - CARD_INITIAL_SKILLS);

  return (
    <article
      onClick={() => onOpenProfile(applicant.email)}
      className="group relative bg-white rounded-2xl border border-slate-200/85 shadow-[0_1px_3px_rgba(15,23,42,0.04)] hover:border-slate-300 hover:shadow-[0_10px_28px_-12px_rgba(15,23,42,0.12)] transition-all duration-200 overflow-hidden flex flex-col cursor-pointer"
    >
      {/* Subtle Top Hover Accent */}
      <div className="h-[3px] w-full bg-slate-100 group-hover:bg-[#D10043] transition-colors" />

      {/* Band 1: Header (Applicant Identity + ATS Match Score Box) */}
      <div className="p-5 pb-4 flex items-start justify-between gap-4">
        <div className="flex items-start gap-3.5 min-w-0 flex-1">
          <ApplicantAvatar name={applicant.name} profileImage={applicant.profileImage} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 mb-1">
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border whitespace-nowrap ${statusMeta.badgeClass}`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${statusMeta.dotClass}`} />
                <span>{statusMeta.label}</span>
              </span>
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border whitespace-nowrap ${
                  isImported
                    ? 'bg-amber-50 text-amber-800 border-amber-200/90'
                    : 'bg-slate-100 text-slate-700 border-slate-200/90'
                }`}
              >
                {isImported ? (
                  <FileText size={10} className="text-amber-600" />
                ) : (
                  <Globe size={10} className="text-slate-500" />
                )}
                <span>
                  {isImported ? `Imported${displayOrigin ? ` · ${displayOrigin}` : ''}` : 'Online'}
                </span>
              </span>
            </div>

            <h3 className="text-base font-semibold text-slate-950 group-hover:text-[#D10043] transition-colors leading-snug break-words">
              {applicant.name}
            </h3>

            <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 mt-1 text-xs text-slate-500">
              <span className="inline-flex items-center gap-1.5 break-all">
                <Mail size={12} className="text-slate-400 shrink-0" />
                <span>{applicant.email}</span>
              </span>
              {applicant.phone && (
                <span className="inline-flex items-center gap-1 whitespace-nowrap">
                  <Phone size={12} className="text-slate-400 shrink-0" />
                  <span>{applicant.phone}</span>
                </span>
              )}
              {applicant.location && (
                <span className="inline-flex items-center gap-1">
                  <MapPin size={12} className="text-slate-400 shrink-0" />
                  <span>{applicant.location}</span>
                </span>
              )}
            </div>
          </div>
        </div>

        {/* ATS Match Box */}
        <div className="shrink-0 w-[108px] rounded-xl border border-slate-200/80 bg-slate-50/75 px-3 py-2.5 text-center">
          <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            ATS Match
          </span>
          {scoreMeta.rounded !== null ? (
            <>
              <span className={`block text-xl font-bold tabular-nums leading-tight mt-0.5 ${scoreMeta.textClass}`}>
                {scoreMeta.rounded}%
              </span>
              <div className="w-full h-1.5 rounded-full bg-slate-200/80 overflow-hidden mt-1.5">
                <div
                  className={`h-full rounded-full ${scoreMeta.barClass}`}
                  style={{ width: `${scoreMeta.rounded}%` }}
                />
              </div>
              <span className="block text-[10px] font-medium text-slate-500 mt-1">
                {scoreMeta.tier}
              </span>
            </>
          ) : (
            <span className="block text-xs font-semibold text-slate-400 mt-1.5">Not Scored</span>
          )}
        </div>
      </div>

      {/* Band 2: Applied Role(s) & Expandable Skills */}
      <div className="px-5 pb-4 space-y-3.5 flex-1">
        {/* Applied Position Card */}
        <div className="rounded-xl border border-slate-200/75 bg-slate-50/60 p-3.5 space-y-2">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 block">
                Primary Position Applied
              </span>
              <div className="flex items-center gap-1.5 mt-0.5">
                <Briefcase size={13} className="text-[#D10043] shrink-0" />
                <span className="text-sm font-semibold text-slate-900 leading-snug">
                  {displayJobTitle}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-1 text-xs text-slate-500">
                {displayDepartment && (
                  <span className="inline-flex items-center gap-1">
                    <Building2 size={11} className="text-slate-400" />
                    <span>{displayDepartment}</span>
                  </span>
                )}
                <span className="inline-flex items-center gap-1 tabular-nums">
                  <Calendar size={11} className="text-slate-400" />
                  <span>
                    Applied {formatDirectoryDate(displayDate)}
                    {relativeApplied ? ` (${relativeApplied})` : ''}
                  </span>
                </span>
              </div>
            </div>

            {otherPositions.length > 0 && (
              <button
                type="button"
                data-testid="toggle-applicant-positions"
                aria-expanded={positionsExpanded}
                onClick={(e) => {
                  e.stopPropagation();
                  setPositionsExpanded((prev) => !prev);
                }}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                  positionsExpanded
                    ? 'bg-violet-600 text-white border-violet-600'
                    : 'bg-violet-50 hover:bg-violet-100 text-violet-700 border-violet-200/90'
                }`}
              >
                <Layers size={12} />
                <span>
                  {positionsExpanded
                    ? 'Show less'
                    : `+${otherPositions.length} more ${otherPositions.length === 1 ? 'role' : 'roles'}`}
                </span>
                {positionsExpanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
              </button>
            )}
          </div>

          {positionsExpanded && otherPositions.length > 0 && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="mt-2 pt-2 border-t border-slate-200/80 space-y-1.5"
            >
              {otherPositions.map((pos) => {
                const posStatus = getStatusBadgeMeta(pos.status);
                const posScore = getScoreMeta(pos.match_score ?? null);
                return (
                  <div
                    key={pos.id}
                    className="rounded-lg bg-white border border-slate-200/80 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-800">{pos.job_title}</p>
                      <p className="text-[11px] text-slate-500">
                        Applied {formatDirectoryDate(pos.applied_date)}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {posScore.rounded !== null && (
                        <span
                          className={`px-1.5 py-0.5 rounded-md border text-[11px] font-semibold tabular-nums ${posScore.badgeClass}`}
                        >
                          {posScore.rounded}%
                        </span>
                      )}
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border whitespace-nowrap ${posStatus.badgeClass}`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${posStatus.dotClass}`} />
                        <span>{posStatus.label}</span>
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Candidate Skills with Expandable +N More */}
        {skillsList.length > 0 && (
          <div>
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Candidate Skills
              </span>
              <span className="text-[11px] font-medium text-slate-400 tabular-nums">
                {skillsList.length} {skillsList.length === 1 ? 'skill' : 'skills'}
              </span>
            </div>

            <div
              onClick={(e) => {
                if (skillsExpanded) e.stopPropagation();
              }}
              className={
                skillsExpanded
                  ? 'p-2.5 rounded-xl bg-slate-50 border border-slate-200/80 max-h-40 overflow-y-auto'
                  : ''
              }
            >
              <div className="flex flex-wrap items-center gap-1.5">
                {visibleSkills.map((skill) => (
                  <span
                    key={skill}
                    className="inline-flex items-center px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200/90 text-xs font-medium text-slate-700 leading-none"
                  >
                    {skill}
                  </span>
                ))}

                {hasExtraSkills && (
                  <button
                    type="button"
                    data-testid="toggle-applicant-skills"
                    aria-expanded={skillsExpanded}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSkillsExpanded((prev) => !prev);
                    }}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap leading-none ${
                      skillsExpanded
                        ? 'bg-slate-800 text-white border-slate-800 hover:bg-slate-900'
                        : 'bg-rose-50 hover:bg-rose-100 text-[#D10043] border-rose-200/90'
                    }`}
                  >
                    <span>{skillsExpanded ? 'Show less' : `+${hiddenSkillsCount} more`}</span>
                    {skillsExpanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Band 3: Calm Footer Action Bar */}
      <div className="px-5 py-3 bg-slate-50/75 border-t border-slate-100 flex items-center justify-between gap-3">
        <span className="text-xs font-medium text-slate-500">
          {applicant.positions.length}{' '}
          {applicant.positions.length === 1 ? 'application on file' : 'applications on file'}
        </span>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onOpenProfile(applicant.email);
          }}
          className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-xl bg-white hover:bg-[#D10043] text-slate-700 hover:text-white border border-slate-200 hover:border-[#D10043] shadow-2xs text-xs font-semibold transition-all cursor-pointer whitespace-nowrap"
        >
          <span>View Full Profile</span>
          <ExternalLink size={12} />
        </button>
      </div>
    </article>
  );
};
