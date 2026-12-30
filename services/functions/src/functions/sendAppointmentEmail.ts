import { app, trigger, type InvocationContext } from '@azure/functions';
import { parseEmailJob, renderEmail } from '../lib/email.js';
import { buildIcs } from '../lib/ics.js';
import { sendMail } from '../lib/mailer.js';

const timeZone = process.env.CLINIC_TIMEZONE ?? 'Europe/Bucharest';

/**
 * Event-driven function: the Functions host invokes it for every message on the RabbitMQ queue
 * "email.send". If it throws, the host re-publishes the message (up to 5 attempts) and then
 * rejects it, so RabbitMQ dead-letters it into "email.send.dlq".
 */
app.generic('sendAppointmentEmail', {
  trigger: trigger.generic({
    type: 'rabbitMQTrigger',
    queueName: 'email.send',
    connectionStringSetting: 'RabbitMQConnection',
  }),
  handler: async (message: unknown, context: InvocationContext): Promise<void> => {
    const job = parseEmailJob(message);
    const email = renderEmail(job, timeZone);
    const ics = buildIcs(
      { ...job.appointment, status: job.template === 'APPOINTMENT_CANCELLED' ? 'CANCELLED' : 'BOOKED' },
      { method: email.calendarMethod },
    );

    const info = await sendMail({
      to: job.to,
      subject: email.subject,
      text: email.text,
      html: email.html,
      icalEvent: { method: email.calendarMethod, filename: `appointment-${job.appointment.id}.ics`, content: ics },
    });
    context.log(`Sent ${job.template} e-mail for appointment ${job.appointment.id} to ${job.to} (${info.messageId})`);
  },
});
