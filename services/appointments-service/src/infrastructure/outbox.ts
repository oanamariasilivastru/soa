import type { AppointmentEvent } from '@clinic/shared/contracts';
import { withTransaction, type Pool } from '@clinic/shared/db';
import { createOutboxRelay } from '@clinic/shared/outbox';
import type { Producer } from 'kafkajs';
import type { Logger } from 'pino';

interface OutboxRow {
  id: string;
  type: AppointmentEvent['type'];
  payload: AppointmentEvent['payload'];
  created_at: Date;
}

export function createAppointmentOutbox(pool: Pool, producer: Producer, topic: string, logger: Logger, intervalMs: number) {
  async function flush() {
    await withTransaction(pool, async (client) => {
      const { rows } = await client.query<OutboxRow>(
        `SELECT id, type, payload, created_at FROM outbox
          WHERE published_at IS NULL ORDER BY id LIMIT 100 FOR UPDATE SKIP LOCKED`,
      );
      if (!rows.length) return;
      await producer.send({
        topic,
        acks: -1,
        messages: rows.map((row) => ({
          // One partition per doctor preserves ordering; the stable ID enables deduplication.
          key: row.payload.doctorId ?? null,
          value: JSON.stringify({
            eventId: `appointments-${row.id}`,
            type: row.type,
            occurredAt: row.created_at.toISOString(),
            payload: row.payload,
          } satisfies AppointmentEvent),
          headers: { 'event-type': row.type },
        })),
      });
      await client.query('UPDATE outbox SET published_at = now() WHERE id = ANY($1::bigint[])', [rows.map((r) => r.id)]);
      logger.info({ count: rows.length, topic }, 'Published outbox events to Kafka');
    });
  }

  return createOutboxRelay(intervalMs, flush, (err) => logger.error({ err }, 'Outbox relay failed; will retry'));
}
