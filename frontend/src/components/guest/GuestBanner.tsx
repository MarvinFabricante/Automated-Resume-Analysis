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
    <div className="rounded-xl border border-rose-200 bg-rose-50/70 px-4 py-3 text-slate-800">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <Info className="w-4 h-4 text-[#D10043] shrink-0 mt-0.5" />
          <div className="text-xs sm:text-sm space-y-0.5">
            <p className="font-semibold text-slate-900">
              You can explore without an account. You&apos;ll need to sign in or sign up to submit your application.
            </p>
            <p className="text-xs text-slate-600 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              <span>
                Your temporary draft is kept for {ttlHours} hours of inactivity and is not shared with HR until you submit.
              </span>
            </p>
          </div>
        </div>

        <div className="shrink-0 flex items-center gap-2">
          {!confirming ? (
            <button
              type="button"
              disabled={discarding}
              onClick={() => setConfirming(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100/60 transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Discard my data
            </button>
          ) : (
            <div className="flex items-center gap-1.5 bg-white border border-rose-300 rounded-lg px-2.5 py-1">
              <span className="text-[11px] font-medium text-slate-700">Delete temporary draft?</span>
              <button
                type="button"
                disabled={discarding}
                onClick={async () => {
                  await onDiscard();
                  setConfirming(false);
                }}
                className="px-2 py-0.5 rounded bg-rose-600 text-white text-[11px] font-semibold hover:bg-rose-700 disabled:opacity-60 inline-flex items-center gap-1 cursor-pointer"
              >
                {discarding && <Loader2 className="w-3 h-3 animate-spin" />}
                Yes, discard
              </button>
              <button
                type="button"
                disabled={discarding}
                onClick={() => setConfirming(false)}
                className="px-2 py-0.5 rounded border border-slate-200 text-slate-600 text-[11px] hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default GuestBanner;
