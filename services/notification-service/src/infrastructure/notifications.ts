import { withTransaction, type Pool, type PoolClient } from '@clinic/shared/db';
import type { NotificationRepository, NotificationTransaction } from '../application/notifications.js';
import type { EmailJob, Notification } from '../domain/notifications.js';

interface NotificationRow {
  id: string;
  user_id: string;
  type: string;
  title: string;
  message: string;
  appointment_id: string | null;
  read_at: Date | null;
  created_at: Date;
}

interface ReminderRow {
  id: string;
  appointment_id: string;
  user_id: string;
  doctor_name: string;
  start_time: Date;
  email_job: EmailJob | null;
}

const toNotification = (r: NotificationRow): Notification => ({
  id: r.id,
  type: r.type,
  title: r.title,
  message: r.message,
  appointmentId: r.appointment_id,
  read: r.read_at !== null,
  createdAt: r.created_at.toISOString(),
});

function writes(client: PoolClient): NotificationTransaction {
  return {
    async insert(n) {
      const { rows: [row] } = await client.query<NotificationRow>(
        `INSERT INTO notifications (user_id, event_id, type, title, message, appointment_id)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (event_id, user_id) DO NOTHING
         RETURNING *`,
        [n.userId, n.eventId, n.type, n.title, n.message, n.appointmentId],
      );
      return row && { userId: row.user_id, notification: toNotification(row) };
    },

    async enqueueEmail(key, job) {
      await client.query(
        `INSERT INTO email_outbox (dedupe_key, payload) VALUES ($1, $2) ON CONFLICT (dedupe_key) DO NOTHING`,
        [key, job],
      );
    },

    async scheduleReminder(r) {
      await client.query(
        `INSERT INTO reminders (appointment_id, user_id, doctor_name, start_time, remind_at, email_job)
         VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (appointment_id, user_id) DO NOTHING`,
        [r.appointmentId, r.userId, r.doctorName, r.start, r.remindAt, r.emailJob ?? null],
      );
    },

    async cancelReminders(appointmentId) {
      await client.query('UPDATE reminders SET cancelled_at = now() WHERE appointment_id = $1 AND sent_at IS NULL', [appointmentId]);
    },

    async claimDueReminders() {
      const { rows } = await client.query<ReminderRow>(
        `WITH due AS (
           SELECT id FROM reminders
            WHERE sent_at IS NULL AND cancelled_at IS NULL AND remind_at <= now() AND start_time > now()
            ORDER BY remind_at
            LIMIT 100
            FOR UPDATE SKIP LOCKED
         )
         UPDATE reminders r SET sent_at = now() FROM due WHERE r.id = due.id
         RETURNING r.id, r.appointment_id, r.user_id, r.doctor_name, r.start_time, r.email_job`,
      );
      return rows.map((r) => ({
        id: r.id,
        appointmentId: r.appointment_id,
        userId: r.user_id,
        doctorName: r.doctor_name,
        start: r.start_time.toISOString(),
        emailJob: r.email_job ?? undefined,
      }));
    },
  };
}

export function postgresNotifications(pool: Pool): NotificationRepository {
  return {
    async list(userId) {
      const { rows } = await pool.query<NotificationRow>(
        'SELECT * FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50',
        [userId],
      );
      return rows.map(toNotification);
    },

    async markRead(id, userId) {
      const { rows: [row] } = await pool.query<NotificationRow>(
        'UPDATE notifications SET read_at = COALESCE(read_at, now()) WHERE id = $1 AND user_id = $2 RETURNING *',
        [id, userId],
      );
      return row && toNotification(row);
    },

    transaction: (work) => withTransaction(pool, (client) => work(writes(client))),
  };
}
