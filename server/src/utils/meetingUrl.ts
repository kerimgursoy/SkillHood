/**
 * Meeting links are shown to the other participant and opened with one tap, so we only
 * accept links to the two services the product supports (Google Meet and Zoom) over https.
 * To support another provider, add its host to ALLOWED_MEETING_HOSTS.
 */
const ALLOWED_MEETING_HOSTS = ['meet.google.com', 'zoom.us'];

export const MEETING_URL_HELP =
  'Paste a full Google Meet or Zoom link (for example https://meet.google.com/abc-defg-hij).';

/** Returns the cleaned link, or null when it is not a usable Google Meet / Zoom link. */
export function normalizeMeetingUrl(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:') return null;
  if (url.username || url.password) return null; // https://meet.google.com@evil.com tricks
  const host = url.hostname.toLowerCase();
  const allowed = ALLOWED_MEETING_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
  if (!allowed) return null;
  // A bare "https://zoom.us" is not a meeting.
  if (url.pathname.replace(/\//g, '') === '') return null;
  return url.toString();
}
