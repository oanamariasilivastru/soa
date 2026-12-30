export interface OutboxRelay {
  start(): void;
  stop(): void;
  kick(): void;
}

// Coalesce kicks received during a flush without losing work committed while it ran.
export function createOutboxRelay(intervalMs: number, flush: () => Promise<void>, onError: (err: unknown) => void): OutboxRelay {
  let timer: NodeJS.Timeout | undefined;
  let running = false;
  let rerun = false;

  function kick() {
    if (running) {
      rerun = true;
      return;
    }
    running = true;
    flush().catch(onError).finally(() => {
      running = false;
      if (rerun) {
        rerun = false;
        kick();
      }
    });
  }

  return {
    start() {
      timer = setInterval(kick, intervalMs);
      kick();
    },
    stop() {
      clearInterval(timer);
    },
    kick,
  };
}
