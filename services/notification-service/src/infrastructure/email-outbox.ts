import { withTransaction, type Pool } from '@clinic/shared/db';
import { createOutboxRelay } from '@clinic/shared/outbox';
import type { Logger } from 'pino';
import type { EmailJob } from '../domain/notifications.js';
import type { RabbitPublisher } from './rabbitmq.js';

interface OutboxRow {
  id: string;
  dedupe_key: string;
  payload: EmailJob;
}

export function createEmailOutbox(pool: Pool, publisher: RabbitPublisher, logger: Logger, intervalMs: number) {
  async function flush() {
    await withTransaction(pool, async (client) => {
      const { rows } = await client.query<OutboxRow>(
        `SELECT id, dedupe_key, payload FROM email_outbox
          WHERE published_at IS NULL ORDER BY id LIMIT 50 FOR UPDATE SKIP LOCKED`,
      );
      if (!rows.length) return;
      for (const row of rows) await publisher.publish(row.payload, row.dedupe_key);
      await client.query('UPDATE email_outbox SET published_at = now() WHERE id = ANY($1::bigint[])', [rows.map((r) => r.id)]);
      logger.info({ count: rows.length }, 'Published e-mail commands to RabbitMQ');
    });
  }

  return createOutboxRelay(intervalMs, flush, (err) => logger.error({ err }, 'E-mail outbox relay failed; will retry'));
}
