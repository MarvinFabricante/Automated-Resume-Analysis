'use client';

const ATS_BROADCAST_CHANNEL = 'mariwasa_ats_updates';

export type AtsTag =
  | 'Dashboard'
  | 'Jobs'
  | 'Candidates'
  | 'Applications'
  | 'Users'
  | 'Interviews'
  | 'CalendarEvents'
  | 'PhysicalResumes'
  | 'Shortlists'
  | 'StatusHistory';

export const REALTIME_UPDATE_EVENT = 'mariwasa:realtime-update';

export function getTagsForRealtimeEvent(eventType?: string): AtsTag[] {
  const norm = String(eventType || '').toLowerCase();
  if (
    norm === 'schedule' ||
    norm === 'interview' ||
    norm.startsWith('interview_')
  ) {
    return ['Applications', 'Dashboard', 'Interviews', 'CalendarEvents', 'Shortlists', 'StatusHistory'];
  }
  if (
    norm === 'application' ||
    norm === 'application_update' ||
    norm === 'applications_updated' ||
    norm === 'status_update' ||
    norm === 'upload'
  ) {
    return ['Applications', 'Dashboard', 'Candidates', 'Interviews', 'CalendarEvents', 'Shortlists', 'StatusHistory'];
  }
  if (norm === 'job_creation' || norm === 'job_update') {
    return ['Jobs', 'Dashboard'];
  }
  if (norm === 'registration') {
    return ['Candidates', 'Dashboard', 'Users'];
  }
  if (norm === 'physical_resume') {
    return ['PhysicalResumes', 'Dashboard'];
  }
  return ['Applications', 'Dashboard', 'Candidates', 'Interviews', 'CalendarEvents'];
}

export function emitRealtimeUpdate(detail: { type?: string; [key: string]: any } = {}): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent(REALTIME_UPDATE_EVENT, { detail }));
  } catch {
    // ignore event dispatch failure
  }
}

export function subscribeRealtimeUpdates(
  handler: (detail: { type?: string; [key: string]: any }) => void
): () => void {
  if (typeof window === 'undefined') return () => {};
  const onWindowEvent = (ev: Event) => {
    const customEv = ev as CustomEvent;
    handler(customEv?.detail || {});
  };
  window.addEventListener(REALTIME_UPDATE_EVENT, onWindowEvent);
  const unsubBroadcast = subscribeAtsUpdates((eventType) => {
    handler({ type: eventType });
  });
  return () => {
    window.removeEventListener(REALTIME_UPDATE_EVENT, onWindowEvent);
    unsubBroadcast();
  };
}

export function broadcastAtsUpdate(eventType: string = 'applications_updated'): void {
  if (typeof window === 'undefined' || !('BroadcastChannel' in window)) return;
  try {
    const channel = new BroadcastChannel(ATS_BROADCAST_CHANNEL);
    channel.postMessage({ type: eventType, ts: Date.now() });
    channel.close();
  } catch {
    // BroadcastChannel unavailable or restricted
  }
}

export function subscribeAtsUpdates(onEvent: (eventType: string) => void): () => void {
  if (typeof window === 'undefined' || !('BroadcastChannel' in window)) {
    return () => {};
  }
  let channel: BroadcastChannel | null = null;
  try {
    channel = new BroadcastChannel(ATS_BROADCAST_CHANNEL);
    channel.onmessage = (ev: MessageEvent) => {
      onEvent(ev?.data?.type || 'applications_updated');
    };
  } catch {
    channel = null;
  }
  return () => {
    try {
      channel?.close();
    } catch {
      // ignore close errors
    }
  };
}

