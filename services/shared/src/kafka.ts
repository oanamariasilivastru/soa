import { Kafka, logLevel } from 'kafkajs';
import type { Logger } from 'pino';

interface StreamConfig {
  kafkaBrokers: string[];
  eventsTopic: string;
  topicPartitions: number;
}

// Every participant can create the retained topic, regardless of service startup order.
export async function connectKafka(clientId: string, cfg: StreamConfig, logger: Logger): Promise<Kafka> {
  const { kafkaBrokers: brokers, eventsTopic: topic, topicPartitions: numPartitions } = cfg;
  const kafka = new Kafka({ clientId, brokers, logLevel: logLevel.WARN, retry: { initialRetryTime: 300, retries: 10 } });
  const admin = kafka.admin();
  await admin.connect();
  try {
    const created = await admin.createTopics({
      waitForLeaders: true,
      topics: [{ topic, numPartitions, replicationFactor: 1, configEntries: [{ name: 'retention.ms', value: '-1' }] }],
    });
    logger.info({ topic, numPartitions, created }, created ? 'Kafka topic created' : 'Kafka topic already exists');
  } catch (err) {
    if (typeof err !== 'object' || !err || !('type' in err) || err.type !== 'TOPIC_ALREADY_EXISTS') throw err;
  } finally {
    await admin.disconnect();
  }
  return kafka;
}
