import { ROLES, type AppointmentEvent } from '@clinic/shared/contracts';
import type { Consumer, Kafka } from 'kafkajs';
import type { Logger } from 'pino';
import { z } from 'zod';

const envelope = z.object({
  eventId: z.string().min(1),
  type: z.string().min(1),
  occurredAt: z.string(),
  payload: z.unknown(),
});
const appointment = z.object({
  appointmentId: z.string(),
  patientId: z.string(),
  patientName: z.string(),
  patientEmail: z.string().optional(),
  doctorId: z.string(),
  doctorUserId: z.string(),
  doctorName: z.string(),
  specialty: z.string(),
  start: z.string(),
  end: z.string(),
  reason: z.string(),
  cancelledBy: z.string().optional(),
  cancelledByRole: z.enum(ROLES).optional(),
});

export async function startEventConsumer(opts: {
  kafka: Kafka;
  topic: string;
  groupId: string;
  handle: (event: AppointmentEvent) => Promise<number>;
  logger: Logger;
}): Promise<Consumer> {
  const { kafka, topic, groupId, handle, logger } = opts;
  const consumer = kafka.consumer({ groupId });
  consumer.on(consumer.events.CRASH, (e) => logger.error({ err: e.payload.error }, 'Kafka consumer crashed (it restarts automatically)'));
  await consumer.connect();
  await consumer.subscribe({ topic, fromBeginning: true });
  await consumer.run({
    eachMessage: async ({ partition, message }) => {
      let event: AppointmentEvent;
      try {
        const { eventId, type, occurredAt, payload } = envelope.parse(JSON.parse(message.value?.toString() ?? ''));
        if (type !== 'appointment.created' && type !== 'appointment.cancelled') {
          logger.warn({ type }, 'Ignoring unknown event type');
          return;
        }
        event = { eventId, type, occurredAt, payload: appointment.parse(payload) };
      } catch (err) {
        logger.error({ err, partition, offset: message.offset }, 'Skipping malformed event');
        return;
      }
      // Let processing failures reach Kafka so it does not commit the offset.
      const delivered = await handle(event);
      logger.info({ eventId: event.eventId, type: event.type, delivered }, 'Event handled');
    },
  });
  logger.info({ topic, groupId }, 'Kafka consumer running');
  return consumer;
}
