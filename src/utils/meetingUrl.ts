/**
 * Mirrors server/src/utils/meetingUrl.ts: only https links to Google Meet or Zoom.
 * The server checks again; this gives instant feedback and hides old placeholder links.
 */
const ALLOWED_HOSTS = ['meet.google.com', 'zoom.us'];

export const MEETING_URL_HELP =
  'Paste a full Google Meet or Zoom link (for example https://meet.google.com/abc-defg-hij).';

export function normalizeMeetingUrl(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password) return null;
  const host = url.hostname.toLowerCase();
  if (!ALLOWED_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))) return null;
  if (url.pathname.replace(/\//g, '') === '') return null;
  return url.toString();
}

export const meetingProviderName = (url: string): string =>
  /(^|\.)zoom\.us$/i.test(new URL(url).hostname) ? 'Zoom' : 'Google Meet';
