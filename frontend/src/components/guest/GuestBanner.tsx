'use client';

import React, { useState } from 'react';
import { Clock, Info, Trash2, Loader2 } from 'lucide-react';

interface GuestBannerProps {
  ttlHours?: number;
  onDiscard: () => Promise<void> | void;
  discarding?: boolean;
}

const GuestBanner: React.FC<GuestBannerProps> = ({
  ttlHours = 24,
  onDiscard,
  discarding = false,
}) => {
  const [confirming, setConfirming] = useState(false);

  return (
    <div className="rounded-2xl border border-rose-200 bg-rose-50/75 px-3.5 sm:px-4 py-3.5 text-slate-800">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <Info className="w-4 h-4 text-[#D10043] shrink-0 mt-0.5" />
          <div className="text-xs sm:text-sm space-y-1 min-w-0">
            <p className="font-semibold text-slate-900 leading-snug">
              You can explore without an account. You&apos;ll need to sign in or sign up to submit your application.
            </p>
            <p className="text-xs text-slate-600 flex items-start gap-1.5 leading-relaxed">
              <Clock className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" />
              <span>
                Your temporary draft is kept for {ttlHours} hours of inactivity and is not shared with HR until you submit.
              </span>
            </p>
          </div>
        </div>

        <div className="shrink-0 w-full md:w-auto flex items-center gap-2">
          {!confirming ? (
            <button
              type="button"
              disabled={discarding}
              onClick={() => setConfirming(true)}
              className="w-full md:w-auto inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-300 bg-white px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100/60 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5 shrink-0" />
              <span>Discard Guest Draft</span>
            </button>
          ) : (
            <div className="w-full md:w-auto flex flex-wrap items-center justify-between sm:justify-end gap-2 bg-white border border-rose-300 rounded-xl px-3 py-2">
              <span className="text-xs font-semibold text-slate-700">Delete temporary draft?</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={discarding}
                  onClick={async () => {
                    await onDiscard();
                    setConfirming(false);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700 disabled:opacity-60 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  {discarding && <Loader2 className="w-3 h-3 animate-spin" />}
                  <span>Yes, Discard</span>
                </button>
                <button
                  type="button"
                  disabled={discarding}
                  onClick={() => setConfirming(false)}
                  className="px-2.5 py-1 rounded-lg border border-slate-200 text-slate-600 text-xs font-medium hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default GuestBanner;
