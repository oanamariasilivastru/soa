import type { Slot } from '@clinic/shared/contracts';
import { DateTime } from 'luxon';

export interface Schedule {
  /** ISO weekdays: 1 = Monday ... 7 = Sunday */
  workingDays: number[];
  /** Local clinic time, HH:MM */
  dayStart: string;
  dayEnd: string;
  slotMinutes: number;
}

export function bookingWindow(date: string, zone: string, maxDaysAhead: number, now = new Date()) {
  const first = DateTime.fromJSDate(now, { zone }).startOf('day');
  const last = first.plus({ days: maxDaysAhead });
  const day = DateTime.fromISO(date, { zone });
  return { first: first.toISODate(), last: last.toISODate(), includesDay: day >= first && day <= last };
}

/**
 * Builds the appointment slots of one local calendar day (in the clinic's time zone) and
 * returns them as UTC ISO timestamps. Slots that already started are left out.
 */
export function generateSlots(schedule: Schedule, date: string, zone: string, now: Date = new Date()): Slot[] {
  const day = DateTime.fromISO(date, { zone });
  if (!day.isValid) throw new RangeError(`Invalid date: ${date}`);
  if (!schedule.workingDays.includes(day.weekday)) return [];

  const at = (hhmm: string) => {
    const [hour, minute] = hhmm.split(':').map(Number);
    return day.set({ hour, minute, second: 0, millisecond: 0 });
  };

  const end = at(schedule.dayEnd);
  const slots: Slot[] = [];
  for (let cursor = at(schedule.dayStart); ; ) {
    const next = cursor.plus({ minutes: schedule.slotMinutes });
    if (next > end) break;
    if (cursor.toMillis() > now.getTime()) {
      slots.push({ start: cursor.toUTC().toISO()!, end: next.toUTC().toISO()! });
    }
    cursor = next;
  }
  return slots;
}

/** Local calendar date (YYYY-MM-DD) of an instant, in the given zone. */
export function localDateOf(instant: string, zone: string): string | null {
  const dt = DateTime.fromISO(instant, { zone });
  return dt.isValid ? dt.toISODate() : null;
}
