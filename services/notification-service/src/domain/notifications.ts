import type { AppointmentEvent, AppointmentPayload, Role, Slot } from '@clinic/shared/contracts';

interface Message {
  type: string;
  title: string;
  message: string;
}

export interface Notification extends Message {
  id: string;
  appointmentId: string | null;
  read: boolean;
  createdAt: string;
}

export interface NewNotification extends Message {
  userId: string;
  eventId: string;
  appointmentId: string;
}

export interface EmailJob {
  template: 'APPOINTMENT_CONFIRMED' | 'APPOINTMENT_CANCELLED' | 'APPOINTMENT_REMINDER';
  to: string;
  patientName: string;
  appointment: Slot & { id: string; doctorName: string; specialty: string; reason: string };
  cancelledBy?: Role;
}

export interface Reminder {
  appointmentId: string;
  userId: string;
  doctorName: string;
  start: string;
  emailJob?: EmailJob;
}

function formatWhen(instant: string, timeZone: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(instant));
}

export function emailJob(template: EmailJob['template'], a: AppointmentPayload): EmailJob | undefined {
  if (!a.patientEmail) return undefined;
  return {
    template,
    to: a.patientEmail,
    patientName: a.patientName,
    appointment: { id: a.appointmentId, doctorName: a.doctorName, specialty: a.specialty, start: a.start, end: a.end, reason: a.reason },
    cancelledBy: a.cancelledByRole,
  };
}

export function appointmentNotifications(event: AppointmentEvent, timezone: string): NewNotification[] {
  const { eventId, payload: a } = event;
  const { appointmentId } = a;
  const when = formatWhen(a.start, timezone);
  if (event.type === 'appointment.created') {
    return [
      {
        userId: a.doctorUserId, eventId, appointmentId,
        type: 'APPOINTMENT_BOOKED',
        title: 'New appointment',
        message: `${a.patientName} booked an appointment on ${when}${a.reason ? ` (${a.reason})` : ''}.`,
      },
      {
        userId: a.patientId, eventId, appointmentId,
        type: 'APPOINTMENT_CONFIRMED',
        title: 'Appointment confirmed',
        message: `Your appointment with ${a.doctorName} (${a.specialty}) is confirmed for ${when}.`,
      },
    ];
  }

  const by = a.cancelledByRole;
  const notifications: NewNotification[] = [];
  if (by !== 'DOCTOR') {
    notifications.push({
      userId: a.doctorUserId, eventId, appointmentId,
      type: 'APPOINTMENT_CANCELLED',
      title: 'Appointment cancelled',
      message: `The appointment with ${a.patientName} on ${when} was cancelled by ${by === 'ADMIN' ? 'the clinic' : 'the patient'}.`,
    });
  }
  if (by !== 'PATIENT') {
    notifications.push({
      userId: a.patientId, eventId, appointmentId,
      type: 'APPOINTMENT_CANCELLED',
      title: 'Appointment cancelled',
      message: `Your appointment with ${a.doctorName} on ${when} was cancelled by ${by === 'ADMIN' ? 'the clinic' : 'the doctor'}.`,
    });
  }
  return notifications;
}

export function reminderNotification(reminder: Reminder & { id: string }, timezone: string): NewNotification {
  return {
    userId: reminder.userId,
    eventId: `reminder-${reminder.id}`,
    type: 'APPOINTMENT_REMINDER',
    title: 'Appointment reminder',
    message: `Reminder: you have an appointment with ${reminder.doctorName} on ${formatWhen(reminder.start, timezone)}.`,
    appointmentId: reminder.appointmentId,
  };
}
