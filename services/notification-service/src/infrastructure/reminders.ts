import cron from 'node-cron';
import type { Logger } from 'pino';
import type { NotificationConfig } from '../config.js';

export function startReminderJob(cfg: NotificationConfig, sendDueReminders: () => Promise<number>, logger: Logger): () => void {
  let running = false;
  const task = cron.schedule(cfg.reminderCron, async () => {
    if (running) return;
    running = true;
    try {
      const count = await sendDueReminders();
      if (count > 0) logger.info({ count }, 'Reminders sent');
    } catch (err) {
      logger.error({ err }, 'Reminder job failed');
    } finally {
      running = false;
    }
  });

  logger.info({ cron: cfg.reminderCron, leadMinutes: cfg.reminderLeadMinutes }, 'Reminder job scheduled');
  return () => void task.stop();
}
