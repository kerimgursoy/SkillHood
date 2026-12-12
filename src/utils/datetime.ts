/**
 * Date helpers. The server stores and sends everything as UTC ISO strings; these functions
 * turn them into the device's local time for display. Never slice an ISO string for display:
 * that shows UTC and can even show the wrong calendar day.
 */

const valid = (d: Date) => !Number.isNaN(d.getTime());

/** "Sat, Dec 13, 1:00 PM" in the device's time zone. */
export function formatDateTime(iso: string | Date): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  if (!valid(d)) return '';
  return d.toLocaleString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

/** "Dec 13, 2026" in the device's time zone. */
export function formatDate(iso: string | Date): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  if (!valid(d)) return '';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

const formatTime = (d: Date, withZone = false): string =>
  d.toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
    ...(withZone ? { timeZoneName: 'short' as const } : {}),
  });

/** "Sat, Dec 13 • 1:00 PM – 2:00 PM GMT+3" (or includes end day when crossing midnight). */
export function formatRange(startIso: string, endIso: string): string {
  const start = new Date(startIso);
  const end = new Date(endIso);
  if (!valid(start) || !valid(end)) return '';
  const startDay = start.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  if (sameLocalDay(start, end)) {
    return `${startDay} • ${formatTime(start)} – ${formatTime(end, true)}`;
  }
  const endDay = end.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  return `${startDay} • ${formatTime(start)} – ${endDay}, ${formatTime(end, true)}`;
}

/** Like formatDateTime plus the time zone, for places where the zone matters (session cards). */
export function formatDateTimeWithZone(iso: string): string {
  const d = new Date(iso);
  if (!valid(d)) return '';
  const day = d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  return `${day} • ${formatTime(d, true)}`;
}

/** "5 min ago", "3 h ago", "2 d ago", then the date. For the notification list. */
export function formatRelative(iso: string, now: number = Date.now()): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return '';
  const mins = Math.round((now - t) / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days} d ago`;
  return formatDate(iso);
}

/** Same calendar day check in local time. */
export const sameLocalDay = (a: Date, b: Date): boolean =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/** Next full hour, `daysAhead` days from now, in local time. Handy default for pickers. */
export function nextFullHour(daysAhead = 0): Date {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  d.setMinutes(0, 0, 0);
  d.setHours(d.getHours() + 1);
  return d;
}
