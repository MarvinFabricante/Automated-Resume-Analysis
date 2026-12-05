import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  XCircle,
} from 'lucide-react';
import { isNoValueRequirement } from '../../../utils/criterionStatus';

export const getFitTier = (score: number) => {
  if (score >= 80) {
    return {
      label: 'Strong Match',
      tier: 'High Alignment',
      badgeBg: 'bg-emerald-50',
      badgeText: 'text-emerald-700',
      badgeBorder: 'border-emerald-200',
      accentColor: '#10b981',
      barColor: 'bg-emerald-500',
      description: 'Candidate exhibits high alignment with core job requirements.',
    };
  }
  if (score >= 65) {
    return {
      label: 'Good Match',
      tier: 'Moderate Alignment',
      badgeBg: 'bg-blue-50',
      badgeText: 'text-blue-700',
      badgeBorder: 'border-blue-200',
      accentColor: '#3b82f6',
      barColor: 'bg-blue-500',
      description: 'Solid candidate qualifications with manageable gaps in preferred criteria.',
    };
  }
  if (score >= 45) {
    return {
      label: 'Fair Match',
      tier: 'Partial Alignment',
      badgeBg: 'bg-amber-50',
      badgeText: 'text-amber-700',
      badgeBorder: 'border-amber-200',
      accentColor: '#f59e0b',
      barColor: 'bg-amber-400',
      description: 'Partially meets criteria; review skill gaps and experience relevance.',
    };
  }
  return {
    label: 'Low Match',
    tier: 'Significant Gaps',
    badgeBg: 'bg-rose-50',
    badgeText: 'text-rose-700',
    badgeBorder: 'border-rose-200',
    accentColor: '#ef4444',
    barColor: 'bg-rose-500',
    description: 'Extracted resume data reflects notable divergence from required qualifications.',
  };
};

export const getInitials = (name?: string): string => {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'CA';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
};

export const formatMonths = (months?: number): string | null => {
  if (!months || months <= 0) return null;
  const years = Math.floor(months / 12);
  const remainingMonths = months % 12;
  if (years > 0 && remainingMonths > 0) {
    return `${years} yr${years > 1 ? 's' : ''} ${remainingMonths} mo${remainingMonths > 1 ? 's' : ''}`;
  }
  if (years > 0) {
    return `${years} year${years > 1 ? 's' : ''}`;
  }
  return `${months} month${months > 1 ? 's' : ''}`;
};

export const formatInterviewSlot = (startStr?: string, endStr?: string): string => {
  if (!startStr) return 'TBD';
  const start = new Date(startStr);
  if (Number.isNaN(start.getTime())) return String(startStr);
  const dateLabel = start.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  const startTime = start.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
  if (!endStr) return `${dateLabel} · ${startTime}`;
  const end = new Date(endStr);
  const endTime = Number.isNaN(end.getTime())
    ? ''
    : end.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });
  return endTime ? `${dateLabel} · ${startTime} – ${endTime}` : `${dateLabel} · ${startTime}`;
};

export const getEmpTypeBadge = (type?: string) => {
  const t = (type || 'Full-time').toLowerCase();
  if (t.includes('ojt') || t.includes('intern') || t.includes('practicum') || t.includes('trainee')) {
    return { bg: 'bg-orange-50 text-orange-700 border-orange-200', label: type || 'OJT / Internship' };
  }
  if (t.includes('contract') || t.includes('endo') || t.includes('agency')) {
    return { bg: 'bg-amber-50 text-amber-700 border-amber-200', label: type || 'Contractual' };
  }
  if (t.includes('part-time') || t.includes('part time')) {
    return { bg: 'bg-blue-50 text-blue-700 border-blue-200', label: type || 'Part-time' };
  }
  if (t.includes('seasonal')) {
    return { bg: 'bg-violet-50 text-violet-700 border-violet-200', label: type || 'Seasonal' };
  }
  return { bg: 'bg-emerald-50 text-emerald-700 border-emerald-200', label: type || 'Full-time' };
};

export const getEduLevelBadge = (level?: string) => {
  const l = (level || '').toLowerCase();
  if (l.includes('postgraduate') || l.includes('master') || l.includes('doctor')) {
    return { bg: 'bg-violet-50 text-violet-700 border-violet-200', label: level || 'Postgraduate' };
  }
  if (l.includes('tertiary') || l.includes('college') || l.includes('bachelor')) {
    return { bg: 'bg-blue-50 text-blue-700 border-blue-200', label: level || 'Tertiary / College' };
  }
  if (l.includes('vocational') || l.includes('tesda') || l.includes('technical')) {
    return { bg: 'bg-teal-50 text-teal-700 border-teal-200', label: level || 'Vocational / TESDA' };
  }
  if (l.includes('senior high') || l.includes('shs')) {
    return { bg: 'bg-orange-50 text-orange-700 border-orange-200', label: level || 'Senior High School' };
  }
  if (l.includes('secondary') || l.includes('junior high') || l.includes('high school')) {
    return { bg: 'bg-slate-100 text-slate-700 border-slate-200', label: level || 'Secondary / High School' };
  }
  return { bg: 'bg-slate-100 text-slate-700 border-slate-200', label: level || 'Education' };
};

export const getEduStatusBadge = (status?: string) => {
  const s = (status || '').toLowerCase();
  if (s.includes('undergrad') || s.includes('college level')) {
    return { bg: 'bg-amber-50 text-amber-700 border-amber-200', label: status || 'College Level' };
  }
  if (s.includes('ongoing') || s.includes('enrolled')) {
    return { bg: 'bg-blue-50 text-blue-700 border-blue-200', label: status || 'Ongoing' };
  }
  if (s.includes('completed') || s.includes('completer')) {
    return { bg: 'bg-teal-50 text-teal-700 border-teal-200', label: status || 'Completed' };
  }
  return { bg: 'bg-emerald-50 text-emerald-700 border-emerald-200', label: status || 'Graduated' };
};

export const getCertCategoryBadge = (category?: string) => {
  const c = (category || '').toLowerCase();
  if (c.includes('prc') || c.includes('government') || c.includes('license')) {
    return { bg: 'bg-rose-50 text-rose-700 border-rose-200', label: category || 'PRC / Government License' };
  }
  if (c.includes('tesda') || c.includes('nc') || c.includes('vocational')) {
    return { bg: 'bg-teal-50 text-teal-700 border-teal-200', label: category || 'TESDA National Certificate' };
  }
  if (c.includes('safety') || c.includes('dole') || c.includes('oshc') || c.includes('first aid') || c.includes('bls') || c.includes('bosh')) {
    return { bg: 'bg-orange-50 text-orange-700 border-orange-200', label: category || 'Safety & Compliance' };
  }
  if (c.includes('it') || c.includes('tech') || c.includes('aws') || c.includes('cisco') || c.includes('microsoft')) {
    return { bg: 'bg-blue-50 text-blue-700 border-blue-200', label: category || 'IT & Technical Certification' };
  }
  return { bg: 'bg-violet-50 text-violet-700 border-violet-200', label: category || 'Professional Certification' };
};

export const extractCandidateCertifications = (candidate: any) => {
  if (candidate?.certifications_details?.certifications?.length > 0) {
    return candidate.certifications_details.certifications.filter((c: any) => {
      const label = typeof c === 'object' && c !== null ? c.canonical_name || c.name || '' : c;
      return !isNoValueRequirement(label);
    });
  }
  const raw = candidate?.certifications || candidate?.candidate_certifications || '';
  if (!raw || isNoValueRequirement(raw)) return [];
  const list =
    typeof raw === 'string'
      ? raw
          .split(/[|,\n;•]/)
          .map((s: string) => s.trim())
          .filter((s: string) => !isNoValueRequirement(s))
      : Array.isArray(raw)
        ? raw.filter(
            (item: any) =>
              !isNoValueRequirement(
                typeof item === 'object' && item !== null ? item.canonical_name || item.name : item
              )
          )
        : [];

  return list.map((item: any) => {
    if (typeof item === 'object' && item !== null) return item;
    const name = String(item).trim();
    const lower = name.toLowerCase();
    let category = 'Professional Certification';
    let issuer = 'Accredited Body';

    if (
      lower.includes('prc') ||
      lower.includes('registered engineer') ||
      lower.includes('cpa') ||
      lower.includes('lpt') ||
      lower.includes('master plumber') ||
      lower.includes('registered')
    ) {
      category = 'PRC / Government License';
      issuer = 'PRC';
    } else if (
      lower.includes('tesda') ||
      lower.includes('nc iv') ||
      lower.includes('nc iii') ||
      lower.includes('nc ii') ||
      lower.includes('nc i')
    ) {
      category = 'TESDA National Certificate';
      issuer = 'TESDA';
    } else if (
      lower.includes('bosh') ||
      lower.includes('cosh') ||
      lower.includes('dole') ||
      lower.includes('first aid') ||
      lower.includes('bls')
    ) {
      category = 'Safety & Compliance';
      issuer = lower.includes('red cross') ? 'Philippine Red Cross' : 'DOLE-OSHC';
    } else if (lower.includes('driver') || lower.includes('lto')) {
      category = 'Government License';
      issuer = 'LTO';
    } else if (lower.includes('civil service') || lower.includes('csc')) {
      category = 'Civil Service Eligibility';
      issuer = 'CSC';
    }

    return {
      canonical_name: name,
      category,
      issuing_organization: issuer,
      status: 'Verified / Active',
    };
  });
};

export const CompactScoreRing: React.FC<{ score: number; size?: number }> = ({
  score,
  size = 76,
}) => {
  const strokeWidth = 5.5;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, score));
  const rounded = Math.round(clamped);
  const offset = circumference - (clamped / 100) * circumference;
  const tier = getFitTier(clamped);

  return (
    <div
      className="relative inline-flex items-center justify-center shrink-0"
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="#e2e8f0"
          strokeWidth={strokeWidth}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={tier.accentColor}
          strokeWidth={strokeWidth}
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          strokeLinecap="round"
          className="transition-all duration-700 ease-out"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span
          className={`${
            rounded >= 100 ? 'text-[15px]' : 'text-[17px]'
          } font-bold text-slate-950 tabular-nums leading-none`}
        >
          {rounded}
          <span className="text-[11px] font-semibold text-slate-400">%</span>
        </span>
        <span className="text-[9px] font-semibold uppercase tracking-wider text-slate-400 mt-0.5">
          Match
        </span>
      </div>
    </div>
  );
};

interface ExpandableSkillChipsProps {
  skills: string[];
  variant?: 'matched' | 'missing' | 'neutral' | 'highlighted';
  matchedSet?: Set<string>;
  initialCount?: number;
  emptyText?: string;
}

export const ExpandableSkillChips: React.FC<ExpandableSkillChipsProps> = ({
  skills,
  variant = 'neutral',
  matchedSet,
  initialCount = 10,
  emptyText,
}) => {
  const [expanded, setExpanded] = useState(false);

  const uniqueSkills = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const s of skills || []) {
      const val = String(s || '').trim();
      if (!val) continue;
      const lower = val.toLowerCase();
      if (!seen.has(lower)) {
        seen.add(lower);
        out.push(val);
      }
    }
    return out;
  }, [skills]);

  if (uniqueSkills.length === 0) {
    return emptyText ? <p className="text-xs text-slate-500">{emptyText}</p> : null;
  }

  const hasExtra = uniqueSkills.length > initialCount;
  const visible = expanded ? uniqueSkills : uniqueSkills.slice(0, initialCount);
  const hiddenCount = Math.max(0, uniqueSkills.length - initialCount);

  return (
    <div
      className={
        expanded
          ? 'p-3 rounded-xl bg-slate-50/90 border border-slate-200/80 max-h-48 overflow-y-auto'
          : ''
      }
    >
      <div className="flex flex-wrap items-center gap-1.5">
        {visible.map((skill) => {
          if (variant === 'matched') {
            return (
              <span
                key={skill}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium bg-emerald-50 text-emerald-800 border border-emerald-200/80"
              >
                <CheckCircle2 size={12} className="text-emerald-600 shrink-0" />
                <span>{skill}</span>
              </span>
            );
          }
          if (variant === 'missing') {
            return (
              <span
                key={skill}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium bg-rose-50 text-rose-700 border border-rose-200/80"
              >
                <XCircle size={12} className="text-rose-500 shrink-0" />
                <span>{skill}</span>
              </span>
            );
          }
          if (variant === 'highlighted') {
            const isMatched = matchedSet?.has(skill.toLowerCase());
            return (
              <span
                key={skill}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium border ${
                  isMatched
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200/80'
                    : 'bg-white text-slate-700 border-slate-200/90'
                }`}
              >
                {isMatched && <CheckCircle2 size={11} className="text-emerald-600 shrink-0" />}
                <span>{skill}</span>
              </span>
            );
          }
          return (
            <span
              key={skill}
              className="inline-flex items-center px-2.5 py-1 rounded-lg text-xs font-medium bg-white text-slate-700 border border-slate-200/90"
            >
              {skill}
            </span>
          );
        })}

        {hasExtra && (
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded((prev) => !prev)}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
              expanded
                ? 'bg-slate-800 text-white border-slate-800 hover:bg-slate-900'
                : 'bg-rose-50 hover:bg-rose-100 text-[#D10043] border-rose-200/80'
            }`}
          >
            <span>{expanded ? 'Show less' : `+${hiddenCount} more`}</span>
            {expanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
          </button>
        )}
      </div>
    </div>
  );
};
