import type { Consumer, Kafka } from 'kafkajs';
import type { Logger } from 'pino';
import type { StreamEvent, StreamPosition } from '../application/projection.js';

/**
 * Replays the whole topic on every start: a brand-new consumer group (and no offset commits)
 * means Kafka delivers every retained event from offset 0, rebuilding the in-memory read model.
 * This is what event streaming adds on top of a message queue: the log is durable and re-readable.
 */
export async function startReplay(opts: {
  kafka: Kafka;
  topic: string;
  instanceId: string;
  onEvent: (event: StreamEvent, position: StreamPosition) => void;
  logger: Logger;
}): Promise<{ consumer: Consumer; groupId: string }> {
  const { kafka, topic, instanceId, onEvent, logger } = opts;
  const groupId = `reporting-${instanceId}-${Date.now()}`;
  const consumer = kafka.consumer({ groupId });
  await consumer.connect();
  await consumer.subscribe({ topic, fromBeginning: true });
  await consumer.run({
    autoCommit: false,
    eachMessage: async ({ partition, message }) => {
      try {
        const event = JSON.parse(message.value?.toString() ?? '') as StreamEvent;
        onEvent(event, { partition, offset: message.offset });
      } catch (err) {
        logger.error({ err, partition, offset: message.offset }, 'Skipping malformed event');
      }
    },
  });
  logger.info({ topic, groupId }, 'Replaying event stream from the beginning');
  return { consumer, groupId };
}
