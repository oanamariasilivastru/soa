/**
 * Contract between the shell and the micro frontends. They never import each other: the shell
 * passes the session to each custom element and everything else travels as window events.
 */
export type Role = 'PATIENT' | 'DOCTOR' | 'ADMIN';

export interface User {
  id: string;
  name: string;
  email: string;
  role: Role;
}

export interface Session {
  token: string;
  user: User;
}

/** Every micro frontend is a custom element; the shell sets `session` before mounting it. */
export interface MicroFrontendElement extends HTMLElement {
  session?: Session;
}

export const EVENTS = {
  /** shell -> MFEs: a server-side notification arrived over the WebSocket */
  notification: 'clinic:notification',
  /** shell -> MFEs: live statistics (admins only), produced by reporting-service from Kafka */
  stats: 'clinic:stats',
  /** shell -> MFEs: WebSocket connection state */
  realtime: 'clinic:realtime',
  /** MFE -> MFEs: an appointment was booked or cancelled from the UI */
  appointmentsChanged: 'clinic:appointments-changed',
  /** MFE -> shell: show a toast */
  toast: 'clinic:toast',
  /** MFE -> shell: the API answered 401, the session expired */
  unauthorized: 'clinic:unauthorized',
} as const;

export interface EventMap {
  [EVENTS.notification]: Notification;
  [EVENTS.stats]: ReportSummary;
  [EVENTS.realtime]: { connected: boolean };
  [EVENTS.appointmentsChanged]: { appointmentId?: string };
  [EVENTS.toast]: { message: string; kind?: 'info' | 'error' | 'live' };
  [EVENTS.unauthorized]: Record<string, never>;
}

export function emit<K extends keyof EventMap>(name: K, detail: EventMap[K]): void {
  window.dispatchEvent(new CustomEvent(name, { detail }));
}

/** Subscribes to a contract event; returns the unsubscribe function. */
export function on<K extends keyof EventMap>(name: K, handler: (detail: EventMap[K]) => void): () => void {
  const listener = (event: Event) => handler((event as CustomEvent<EventMap[K]>).detail);
  window.addEventListener(name, listener);
  return () => window.removeEventListener(name, listener);
}

// ---- REST API data transfer objects ----

export interface Notification {
  id: string;
  type: string;
  title: string;
  message: string;
  appointmentId: string | null;
  read: boolean;
  createdAt: string;
}

export interface Schedule {
  workingDays: number[];
  dayStart: string;
  dayEnd: string;
  slotMinutes: number;
}

export interface Doctor {
  id: string;
  userId: string;
  name: string;
  specialty: string;
  bio: string;
  schedule: Schedule;
}

export interface Slot {
  start: string;
  end: string;
  available: boolean;
}

export interface DaySlots {
  doctorId: string;
  date: string;
  timezone: string;
  slotMinutes: number;
  slots: Slot[];
}

export interface Appointment {
  id: string;
  patient: { id: string; name: string };
  doctor: { id: string; userId: string; name: string; specialty: string };
  start: string;
  end: string;
  reason: string;
  status: 'BOOKED' | 'CANCELLED';
  cancelledBy: string | null;
  cancelledAt: string | null;
  createdAt: string;
}

export interface ReportSummary {
  totals: { booked: number; cancelled: number; active: number };
  bySpecialty: { specialty: string; booked: number; cancelled: number }[];
  byDoctor: { doctorId: string; doctorName: string; specialty: string; booked: number; cancelled: number }[];
  upcomingByDay: { date: string; count: number }[];
  recentEvents: { eventId: string; type: string; occurredAt: string; partition?: number; offset?: string; summary: string }[];
  stream: {
    eventsProcessed: number;
    duplicatesSkipped: number;
    partitions: Record<string, string>;
    lastEventAt: string | null;
    topic?: string;
    consumerGroup?: string;
  };
}
