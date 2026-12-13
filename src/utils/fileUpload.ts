import { API_URL } from '../api/client';

/**
 * Reads a local URI (blob:, data:, or file://) into a base64 string for JSON upload.
 * Works identically on Expo Web, iOS, and Android without FormData polyfill quirks.
 */
export async function uriToBase64(uri: string): Promise<{ base64: string; size: number }> {
  const res = await fetch(uri);
  const blob = await res.blob();
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Could not read selected file.'));
    };
    reader.onerror = () => reject(new Error('Could not read selected file.'));
    reader.readAsDataURL(blob);
  });
  const comma = dataUrl.indexOf(',');
  return {
    base64: comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl,
    size: blob.size,
  };
}

function getApiOrigin(): string | null {
  try {
    return new URL(API_URL).origin;
  } catch {
    return null;
  }
}

/**
 * Resolves local `/uploads/...` URLs (or `localhost` uploads viewed from a phone over LAN)
 * against the configured API origin. Firebase Storage and other remote URLs are returned as-is.
 */
export function resolveUploadUrl(url?: string | null): string | undefined {
  if (!url) return undefined;
  const trimmed = url.trim();
  if (!trimmed) return undefined;
  const apiOrigin = getApiOrigin();
  if (!apiOrigin) return trimmed;
  if (trimmed.startsWith('/uploads/')) {
    return `${apiOrigin}${trimmed}`;
  }
  try {
    const parsed = new URL(trimmed);
    const isLocalHost = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
    if (isLocalHost && parsed.pathname.startsWith('/uploads/')) {
      return `${apiOrigin}${parsed.pathname}${parsed.search}`;
    }
  } catch {
    return trimmed;
  }
  return trimmed;
}

/** Extracts a readable file label for uploaded deliverables, or returns the URL for external links. */
export function friendlyDeliverableLabel(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.pathname.includes('/uploads/deliverables/')) {
      const raw = decodeURIComponent(parsed.pathname.split('/').pop() ?? url);
      return raw.replace(/--[a-f0-9]{8}(\.[^.]+)$/i, '$1');
    }
    if (
      parsed.hostname === 'firebasestorage.googleapis.com' ||
      parsed.hostname === 'storage.googleapis.com'
    ) {
      const decodedPath = decodeURIComponent(parsed.pathname);
      if (decodedPath.includes('/deliverables/')) {
        const raw = decodedPath.split('/').pop() ?? url;
        return raw.replace(/--[a-f0-9]{8}(\.[^.]+)$/i, '$1');
      }
    }
  } catch {
    // Fall through to raw URL
  }
  return url;
}

export const isUploadedDeliverableUrl = (url: string): boolean => {
  if (url.includes('/uploads/deliverables/')) return true;
  try {
    const parsed = new URL(url);
    const isFirebaseHost =
      parsed.hostname === 'firebasestorage.googleapis.com' ||
      parsed.hostname === 'storage.googleapis.com';
    return isFirebaseHost && decodeURIComponent(parsed.pathname).includes('/deliverables/');
  } catch {
    return false;
  }
};
