export const CLINIC_TIME_ZONE = 'Europe/Bucharest';
export const DAY_NAMES = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const fmt = (options: Intl.DateTimeFormatOptions, timeZone = CLINIC_TIME_ZONE) =>
  new Intl.DateTimeFormat('en-GB', { timeZone, ...options });

const dateTime = fmt({ weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const time = fmt({ hour: '2-digit', minute: '2-digit' });
const longDate = fmt({ weekday: 'long', day: 'numeric', month: 'long' });
const today = fmt({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const hour = fmt({ hour: '2-digit', hourCycle: 'h23' });
const partDay = fmt({ day: 'numeric' });
const partMonth = fmt({ month: 'short' });
const partWeekday = fmt({ weekday: 'short' });
const utcWeekday = fmt({ weekday: 'short' }, 'UTC');
const utcMonth = fmt({ month: 'short' }, 'UTC');

export const formatDateTime = (iso: string) => dateTime.format(new Date(iso));
export const formatTime = (iso: string) => time.format(new Date(iso));
export const formatLongDate = (iso: string) => longDate.format(new Date(iso));
export const formatToday = (now = new Date()) => today.format(now);
export const hourOf = (iso: string) => Number(hour.format(new Date(iso)));

/** YYYY-MM-DD of a moment, in the clinic's time zone. */
export const localDate = (date: Date) => date.toLocaleDateString('en-CA', { timeZone: CLINIC_TIME_ZONE });

/** Day / month / weekday of an instant, in the clinic's time zone (for date badges). */
export function dateParts(iso: string) {
  const d = new Date(iso);
  return { day: partDay.format(d), month: partMonth.format(d), weekday: partWeekday.format(d) };
}

/** Calendar info of a local date string (YYYY-MM-DD), independent of the browser's time zone. */
export function dayInfo(date: string) {
  const d = new Date(`${date}T12:00:00Z`);
  const js = d.getUTCDay();
  return { isoWeekday: js === 0 ? 7 : js, weekday: utcWeekday.format(d), day: String(d.getUTCDate()), month: utcMonth.format(d) };
}

export function relativeTime(iso: string, now = Date.now()): string {
  const seconds = Math.round((now - Date.parse(iso)) / 1000);
  if (seconds < 45) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return formatDateTime(iso);
}

export function greeting(now = new Date()): string {
  const h = Number(hour.format(now));
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

/** "Dr. Andrei Popescu" -> "AP". */
export function initials(name: string): string {
  const words = name.replace(/^Dr\.?\s+/i, '').split(/\s+/).filter(Boolean);
  const first = words[0]?.[0] ?? '';
  const last = words.length > 1 ? words[words.length - 1][0] : '';
  return (first + last).toUpperCase() || '?';
}

/** [1,2,3,4,5] -> "Mon–Fri", [1,3,5] -> "Mon, Wed, Fri". */
export function formatWorkingDays(days: number[]): string {
  const sorted = [...days].sort((a, b) => a - b);
  const consecutive = sorted.length > 2 && sorted.every((d, i) => i === 0 || d === sorted[i - 1] + 1);
  return consecutive ? `${DAY_NAMES[sorted[0]]}–${DAY_NAMES[sorted[sorted.length - 1]]}` : sorted.map((d) => DAY_NAMES[d]).join(', ');
}
