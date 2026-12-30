import type { AppointmentEvent } from '@clinic/shared/contracts';
import { ApplicationError } from '@clinic/shared/errors';
import {
  appointmentNotifications, emailJob, reminderNotification,
  type EmailJob, type NewNotification, type Notification, type Reminder,
} from '../domain/notifications.js';

interface Delivery {
  userId: string;
  notification: Notification;
}

export interface NotificationTransaction {
  insert(notification: NewNotification): Promise<Delivery | undefined>;
  enqueueEmail(key: string, job: EmailJob): Promise<void>;
  scheduleReminder(reminder: Reminder & { remindAt: Date }): Promise<void>;
  cancelReminders(appointmentId: string): Promise<void>;
  claimDueReminders(): Promise<(Reminder & { id: string })[]>;
}

export interface NotificationRepository {
  list(userId: string): Promise<Notification[]>;
  markRead(id: string, userId: string): Promise<Notification | undefined>;
  transaction<T>(work: (tx: NotificationTransaction) => Promise<T>): Promise<T>;
}

export function createNotificationService(deps: {
  repository: NotificationRepository;
  timezone: string;
  reminderLeadMinutes: number;
  push: (userId: string, notification: Notification) => void;
  onEmailQueued: () => void;
}) {
  const { repository, timezone, reminderLeadMinutes, push, onEmailQueued } = deps;

  return {
    list: (userId: string) => repository.list(userId),

    async markRead(id: string, userId: string) {
      const notification = await repository.markRead(id, userId);
      if (!notification) throw new ApplicationError('notFound', 'Notification not found');
      return notification;
    },

    async handle(event: AppointmentEvent) {
      const { eventId, payload: a } = event;
      const drafts = appointmentNotifications(event, timezone);
      const deliveries = await repository.transaction(async (tx) => {
        const created: Delivery[] = [];
        for (const draft of drafts) {
          const delivery = await tx.insert(draft);
          if (delivery) created.push(delivery);
        }
        if (event.type === 'appointment.created') {
          const confirmation = emailJob('APPOINTMENT_CONFIRMED', a);
          if (confirmation) await tx.enqueueEmail(`${eventId}:confirmation`, confirmation);
          await tx.scheduleReminder({
            appointmentId: a.appointmentId,
            userId: a.patientId,
            doctorName: a.doctorName,
            start: a.start,
            remindAt: new Date(Date.parse(a.start) - reminderLeadMinutes * 60_000),
            emailJob: emailJob('APPOINTMENT_REMINDER', a),
          });
        } else {
          const cancellation = emailJob('APPOINTMENT_CANCELLED', a);
          if (cancellation) await tx.enqueueEmail(`${eventId}:cancellation`, cancellation);
          await tx.cancelReminders(a.appointmentId);
        }
        return created;
      });

      // A redelivered event returns no new rows. Never push speculative or duplicate notifications.
      for (const { userId, notification } of deliveries) push(userId, notification);
      onEmailQueued();
      return deliveries.length;
    },

    async sendDueReminders() {
      const deliveries = await repository.transaction(async (tx) => {
        const due = await tx.claimDueReminders();
        const created: Delivery[] = [];
        for (const reminder of due) {
          const draft = reminderNotification(reminder, timezone);
          const delivery = await tx.insert(draft);
          if (delivery) created.push(delivery);
          if (reminder.emailJob) await tx.enqueueEmail(draft.eventId, reminder.emailJob);
        }
        return created;
      });
      for (const { userId, notification } of deliveries) push(userId, notification);
      if (deliveries.length > 0) onEmailQueued();
      return deliveries.length;
    },
  };
}

export type NotificationService = ReturnType<typeof createNotificationService>;
