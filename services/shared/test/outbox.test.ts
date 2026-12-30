import { expect, it, vi } from 'vitest';
import { createOutboxRelay } from '../src/outbox.js';

it('coalesces work committed during an in-flight flush without running parallel flushes', async () => {
  const flush = vi.fn(async () => {});
  const relay = createOutboxRelay(1000, flush, vi.fn());
  relay.kick();
  relay.kick();
  relay.kick();
  expect(flush).toHaveBeenCalledTimes(1);
  await vi.waitFor(() => expect(flush).toHaveBeenCalledTimes(2));
});
