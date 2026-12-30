import type { AppointmentPayload } from '@clinic/shared/contracts';

export interface StreamEvent {
  eventId: string;
  type: string;
  occurredAt: string;
  payload: Pick<AppointmentPayload, 'appointmentId' | 'doctorId' | 'doctorName' | 'specialty' | 'patientName' | 'start' | 'cancelledByRole'>;
}

export interface StreamPosition {
  partition: number;
  offset: string;
}

interface Counter {
  booked: number;
  cancelled: number;
}

interface RecentEvent extends Partial<StreamPosition> {
  eventId: string;
  type: string;
  occurredAt: string;
  summary: string;
}

const RECENT_LIMIT = 15;

/**
 * Event-sourced read model: state is derived only from the event stream, so it can be thrown
 * away and rebuilt at any time by replaying the topic from offset 0.
 */
export class ReportProjection {
  private readonly seen = new Set<string>();
  private readonly appointments = new Map<string, { start: string; status: 'BOOKED' | 'CANCELLED' }>();
  private readonly bySpecialty = new Map<string, Counter>();
  private readonly byDoctor = new Map<string, Counter & { doctorName: string; specialty: string }>();
  private readonly offsets = new Map<number, string>();
  private readonly recent: RecentEvent[] = [];
  private readonly totals: Counter = { booked: 0, cancelled: 0 };
  private processed = 0;
  private duplicates = 0;
  private lastEventAt: string | null = null;

  /** Returns true when the event changed the read model (false for duplicates / unknown types). */
  apply(event: StreamEvent, position?: StreamPosition): boolean {
    if (position) this.offsets.set(position.partition, position.offset);
    if (this.seen.has(event.eventId)) {
      this.duplicates++;
      return false;
    }
    const p = event.payload;
    const isCreated = event.type === 'appointment.created';
    if (!isCreated && event.type !== 'appointment.cancelled') return false;
    this.seen.add(event.eventId);
    this.processed++;

    const field: keyof Counter = isCreated ? 'booked' : 'cancelled';
    this.totals[field]++;
    this.counterFor(this.bySpecialty, p.specialty, () => ({ booked: 0, cancelled: 0 }))[field]++;
    this.counterFor(this.byDoctor, p.doctorId, () => ({ booked: 0, cancelled: 0, doctorName: p.doctorName, specialty: p.specialty }))[field]++;
    this.appointments.set(p.appointmentId, { start: p.start, status: isCreated ? 'BOOKED' : 'CANCELLED' });

    this.recent.unshift({
      eventId: event.eventId,
      type: event.type,
      occurredAt: event.occurredAt,
      ...position,
      summary: isCreated
        ? `${p.patientName} booked ${p.doctorName}`
        : `${p.patientName} / ${p.doctorName} cancelled${p.cancelledByRole ? ` by ${p.cancelledByRole.toLowerCase()}` : ''}`,
    });
    this.recent.length = Math.min(this.recent.length, RECENT_LIMIT);
    this.lastEventAt = event.occurredAt;
    return true;
  }

  summary(timeZone: string, now: Date = new Date()) {
    const upcoming = new Map<string, number>();
    let active = 0;
    for (const a of this.appointments.values()) {
      if (a.status !== 'BOOKED') continue;
      active++;
      if (Date.parse(a.start) > now.getTime()) {
        const day = new Date(a.start).toLocaleDateString('en-CA', { timeZone });
        upcoming.set(day, (upcoming.get(day) ?? 0) + 1);
      }
    }
    return {
      totals: { ...this.totals, active },
      bySpecialty: [...this.bySpecialty].map(([specialty, c]) => ({ specialty, ...c })).sort((a, b) => b.booked - a.booked),
      byDoctor: [...this.byDoctor].map(([doctorId, c]) => ({ doctorId, ...c })).sort((a, b) => b.booked - a.booked),
      upcomingByDay: [...upcoming].map(([date, count]) => ({ date, count })).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 14),
      recentEvents: [...this.recent],
      stream: {
        eventsProcessed: this.processed,
        duplicatesSkipped: this.duplicates,
        partitions: Object.fromEntries([...this.offsets].sort(([a], [b]) => a - b)),
        lastEventAt: this.lastEventAt,
      },
    };
  }

  private counterFor<T>(map: Map<string, T>, key: string, create: () => T): T {
    let value = map.get(key);
    if (!value) {
      value = create();
      map.set(key, value);
    }
    return value;
  }
}

export type ReportSummary = ReturnType<ReportProjection['summary']> & {
  stream: { topic: string; consumerGroup: string };
};
