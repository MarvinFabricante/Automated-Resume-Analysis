import { API_BASE_URL, getAssetUrl } from '../services/api';

export interface ProtectedBlobResult {
  blob: Blob;
  blobUrl: string;
  mimeType: string;
  filename?: string;
}

function getAuthToken(): string | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    return localStorage.getItem('token');
  } catch {
    return null;
  }
}

export function isBackendProtectedUrl(rawUrl?: string | null): boolean {
  if (!rawUrl) return false;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.startsWith('blob:') || trimmed.startsWith('data:')) {
    return false;
  }
  const normalized = getAssetUrl(trimmed);
  if (normalized.startsWith('/')) {
    return true;
  }
  if (typeof window !== 'undefined') {
    try {
      const parsed = new URL(normalized, window.location.origin);
      if (parsed.origin === window.location.origin) {
        return true;
      }
      if (API_BASE_URL.startsWith('http')) {
        const apiOrigin = new URL(API_BASE_URL).origin;
        if (parsed.origin === apiOrigin) {
          return true;
        }
      }
    } catch {
      return false;
    }
  }
  return false;
}

export function resolveBackendRequestUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (trimmed.startsWith('blob:') || trimmed.startsWith('data:')) {
    return trimmed;
  }
  const normalized = getAssetUrl(trimmed);
  if (normalized.startsWith('http://') || normalized.startsWith('https://')) {
    return normalized;
  }

  // Handle /uploads/* (proxied directly by nginx in production, served from :8000 in local dev)
  if (normalized.startsWith('/uploads/')) {
    if (API_BASE_URL.startsWith('http://') || API_BASE_URL.startsWith('https://')) {
      return `${API_BASE_URL.replace(/\/+$/, '')}${normalized}`;
    }
    return normalized;
  }

  // Handle already-prefixed /api/*
  if (normalized.startsWith('/api/')) {
    if (API_BASE_URL.startsWith('http://') || API_BASE_URL.startsWith('https://')) {
      return `${API_BASE_URL.replace(/\/+$/, '')}${normalized.replace(/^\/api/, '')}`;
    }
    return normalized;
  }

  // Handle backend API-relative paths (e.g. /hr/physical-resumes/9/view)
  const cleanBase = API_BASE_URL.replace(/\/+$/, '');
  const cleanPath = normalized.startsWith('/') ? normalized : `/${normalized}`;
  return `${cleanBase}${cleanPath}`;
}

function parseContentDispositionFilename(headerVal: string | null): string | undefined {
  if (!headerVal) return undefined;
  const utf8Match = headerVal.match(/filename\*\s*=\s*UTF-8''([^;]+)/i);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1].trim().replace(/^["']|["']$/g, ''));
    } catch {
      // fall through
    }
  }
  const plainMatch = headerVal.match(/filename\s*=\s*"?([^";]+)"?/i);
  if (plainMatch?.[1]) {
    return plainMatch[1].trim();
  }
  return undefined;
}

async function extractErrorMessage(res: Response): Promise<string> {
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  if (ct.includes('application/json')) {
    try {
      const payload = await res.json();
      if (typeof payload?.detail === 'string' && payload.detail.trim()) {
        return payload.detail.trim();
      }
      if (typeof payload?.message === 'string' && payload.message.trim()) {
        return payload.message.trim();
      }
    } catch {
      // ignore parse failure
    }
  }
  if (res.status === 401 || res.status === 403) {
    return 'Unable to access this document. Please refresh your session or sign in again.';
  }
  if (res.status === 404) {
    return 'Resume document file could not be found in storage.';
  }
  return `Failed to load document (HTTP ${res.status}).`;
}

/**
 * Fetch a backend-protected file using the authenticated Bearer token
 * and return an object URL safe for <iframe>, <img>, printing, or download.
 */
export async function fetchProtectedFileBlob(
  url: string,
  options?: { signal?: AbortSignal; expectedMimeFallback?: string }
): Promise<ProtectedBlobResult> {
  const requestUrl = resolveBackendRequestUrl(url);
  const protectedTarget = isBackendProtectedUrl(url);
  const headers: Record<string, string> = {};

  if (protectedTarget) {
    const token = getAuthToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  }

  const res = await fetch(requestUrl, {
    method: 'GET',
    headers,
    credentials: protectedTarget ? 'include' : 'omit',
    signal: options?.signal,
  });

  if (!res.ok) {
    throw new Error(await extractErrorMessage(res));
  }

  const rawContentType = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (rawContentType === 'application/json') {
    // Guard against any proxy/middleware unexpectedly returning JSON on a 200 response
    throw new Error(await extractErrorMessage(res));
  }

  const rawBlob = await res.blob();
  const mimeType =
    rawContentType && rawContentType !== 'application/octet-stream'
      ? rawContentType
      : rawBlob.type || options?.expectedMimeFallback || 'application/octet-stream';

  const typedBlob =
    rawBlob.type === mimeType ? rawBlob : new Blob([rawBlob], { type: mimeType });
  const blobUrl = URL.createObjectURL(typedBlob);
  const filename = parseContentDispositionFilename(res.headers.get('content-disposition'));

  return {
    blob: typedBlob,
    blobUrl,
    mimeType,
    filename,
  };
}

/**
 * Download a resume or document cleanly with authentication when targeting the backend.
 */
export async function downloadProtectedFile(
  url: string,
  fallbackFilename?: string
): Promise<void> {
  if (!url) return;

  if (!isBackendProtectedUrl(url)) {
    const cleanExternal = getAssetUrl(url);
    try {
      const res = await fetch(cleanExternal, { method: 'GET', credentials: 'omit' });
      if (res.ok) {
        const blob = await res.blob();
        const blobUrl = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = blobUrl;
        link.download = fallbackFilename || 'resume_document.pdf';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        window.setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);
        return;
      }
    } catch {
      // External CORS fallback: open in new tab cleanly
    }
    const link = document.createElement('a');
    link.href = cleanExternal;
    if (fallbackFilename) link.setAttribute('download', fallbackFilename);
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    return;
  }

  const { blobUrl, filename } = await fetchProtectedFileBlob(url);
  try {
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = filename || fallbackFilename || 'resume_document.pdf';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);
  }
}

/**
 * Open a resume or document in a new tab cleanly:
 * - External public URLs open directly.
 * - Backend-protected URLs are fetched with Bearer auth into a Blob URL so
 *   stale guest cookies can never trigger GUEST_FORBIDDEN.
 */
export async function openProtectedFileInNewTab(
  url: string,
  fallbackFilename?: string
): Promise<void> {
  if (!url) return;

  if (!isBackendProtectedUrl(url)) {
    window.open(getAssetUrl(url), '_blank', 'noopener,noreferrer');
    return;
  }

  // Open a blank window synchronously inside the click gesture to avoid popup blockers
  const previewTab = window.open('', '_blank');
  try {
    const { blobUrl } = await fetchProtectedFileBlob(url);
    if (previewTab && !previewTab.closed) {
      previewTab.location.href = blobUrl;
    } else {
      const opened = window.open(blobUrl, '_blank');
      if (!opened) {
        const link = document.createElement('a');
        link.href = blobUrl;
        link.download = fallbackFilename || 'resume_document.pdf';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
      }
    }
    window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
  } catch (err) {
    if (previewTab && !previewTab.closed) {
      previewTab.close();
    }
    throw err;
  }
}
