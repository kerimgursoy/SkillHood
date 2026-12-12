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

/** Extracts a readable file label for uploaded deliverables, or returns the URL for external links. */
export function friendlyDeliverableLabel(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.pathname.includes('/uploads/deliverables/')) {
      const raw = decodeURIComponent(parsed.pathname.split('/').pop() ?? url);
      // Strip "--<8-char-uuid>" added by the backend so the user sees their original filename.
      return raw.replace(/--[a-f0-9]{8}(\.[^.]+)$/i, '$1');
    }
  } catch {
    // Fall through to raw URL
  }
  return url;
}

export const isUploadedDeliverableUrl = (url: string): boolean =>
  url.includes('/uploads/deliverables/');
