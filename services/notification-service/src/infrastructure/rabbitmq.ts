import amqp from 'amqplib';
import type { Logger } from 'pino';
import type { NotificationConfig } from '../config.js';
import type { EmailJob } from '../domain/notifications.js';

type ChannelModel = Awaited<ReturnType<typeof amqp.connect>>;
type ConfirmChannel = Awaited<ReturnType<ChannelModel['createConfirmChannel']>>;

/** RabbitMQ topology for e-mail commands (shared contract with the FaaS consumer). */
export const EMAIL_TOPOLOGY = {
  exchange: 'clinic.commands',
  queue: 'email.send',
  routingKey: 'email.send',
  deadLetterExchange: 'clinic.dlx',
  deadLetterQueue: 'email.send.dlq',
} as const;

/**
 * Publishes commands to RabbitMQ over a confirm channel (the broker acknowledges every message
 * once it is safely stored). Reconnects lazily after a connection loss.
 */
export class RabbitPublisher {
  private connection?: ChannelModel;
  private channel?: ConfirmChannel;
  private connecting?: Promise<ConfirmChannel>;

  constructor(
    private readonly target: NotificationConfig['rabbitmq'],
    private readonly logger: Logger,
  ) {}

  async publish(body: EmailJob, messageId: string): Promise<void> {
    const channel = await this.getChannel();
    const { exchange, routingKey } = EMAIL_TOPOLOGY;
    channel.publish(exchange, routingKey, Buffer.from(JSON.stringify(body)), {
      persistent: true,
      contentType: 'application/json',
      messageId,
      type: body.template,
    });
    await channel.waitForConfirms();
  }

  async close(): Promise<void> {
    await this.connection?.close().catch(() => undefined);
  }

  /** Connects and declares the topology; called at startup so the queue exists before consumers start. */
  getChannel(): Promise<ConfirmChannel> {
    if (this.channel) return Promise.resolve(this.channel);
    this.connecting ??= this.connect().finally(() => {
      this.connecting = undefined;
    });
    return this.connecting;
  }

  private async connect(): Promise<ConfirmChannel> {
    const connection = await amqp.connect(this.target);
    const reset = () => {
      this.connection = undefined;
      this.channel = undefined;
    };
    connection.on('close', reset);
    connection.on('error', (err) => this.logger.error({ err }, 'RabbitMQ connection error'));

    const channel = await connection.createConfirmChannel();
    channel.on('error', (err) => this.logger.error({ err }, 'RabbitMQ channel error'));
    channel.on('close', reset);

    const t = EMAIL_TOPOLOGY;
    // Messages rejected by the consumer after its retries are dead-lettered into email.send.dlq.
    await channel.assertExchange(t.deadLetterExchange, 'direct', { durable: true });
    await channel.assertQueue(t.deadLetterQueue, { durable: true });
    await channel.bindQueue(t.deadLetterQueue, t.deadLetterExchange, t.routingKey);
    await channel.assertExchange(t.exchange, 'direct', { durable: true });
    await channel.assertQueue(t.queue, {
      durable: true,
      arguments: { 'x-dead-letter-exchange': t.deadLetterExchange, 'x-dead-letter-routing-key': t.routingKey },
    });
    await channel.bindQueue(t.queue, t.exchange, t.routingKey);

    this.connection = connection;
    this.channel = channel;
    this.logger.info({ exchange: t.exchange, queue: t.queue, dlq: t.deadLetterQueue }, 'Connected to RabbitMQ, topology ready');
    return channel;
  }
}
