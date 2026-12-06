import React, { useEffect, useState } from 'react';
import { getAssetUrl } from '../../../services/api';

export type CompareAvatarSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

interface CompareAvatarProps {
  src?: string | null;
  name: string;
  size?: CompareAvatarSize;
  shape?: 'rounded' | 'circle';
  className?: string;
}

const SIZE_CLASSES: Record<CompareAvatarSize, string> = {
  xs: 'w-6 h-6 text-[10px]',
  sm: 'w-9 h-9 text-xs',
  md: 'w-11 h-11 text-sm',
  lg: 'w-14 h-14 text-base',
  xl: 'w-16 h-16 sm:w-18 sm:h-18 text-lg',
};

const PALETTES = [
  'bg-rose-50 text-[#B90038] border-rose-200/80',
  'bg-indigo-50 text-indigo-700 border-indigo-200/80',
  'bg-emerald-50 text-emerald-700 border-emerald-200/80',
  'bg-amber-50 text-amber-800 border-amber-200/80',
  'bg-sky-50 text-sky-700 border-sky-200/80',
  'bg-violet-50 text-violet-700 border-violet-200/80',
];

const getInitials = (name: string): string => {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'CN';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
};

const getPaletteClass = (name: string): string => {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) % PALETTES.length;
  }
  return PALETTES[Math.abs(hash) % PALETTES.length];
};

const CompareAvatar: React.FC<CompareAvatarProps> = ({
  src,
  name,
  size = 'md',
  shape = 'rounded',
  className = '',
}) => {
  const [failed, setFailed] = useState(false);
  const trimmedSrc = (src || '').trim();
  const resolvedUrl = trimmedSrc ? getAssetUrl(trimmedSrc) : '';

  useEffect(() => {
    setFailed(false);
  }, [resolvedUrl]);

  const shapeClass = shape === 'circle' ? 'rounded-full' : 'rounded-xl';
  const sizeClass = SIZE_CLASSES[size];

  if (resolvedUrl && !failed) {
    return (
      <div
        className={`${sizeClass} ${shapeClass} overflow-hidden border border-slate-200 bg-slate-100 shrink-0 shadow-2xs ${className}`}
      >
        <img
          src={resolvedUrl}
          alt={name}
          className="w-full h-full object-cover"
          loading="lazy"
          onError={() => setFailed(true)}
        />
      </div>
    );
  }

  return (
    <div
      aria-label={name}
      className={`${sizeClass} ${shapeClass} border font-semibold inline-flex items-center justify-center shrink-0 select-none tracking-tight ${getPaletteClass(
        name
      )} ${className}`}
    >
      {getInitials(name)}
    </div>
  );
};

export default CompareAvatar;
