/** Gap between two automatic connection starts: at most 20 a second. */
export const CONNECTION_START_GAP_MS = 50;

/**
 * Spaces out the connections the server starts by itself (startup and reconnects), across all instances.
 *
 * Starting hundreds in the same tick blocks the event loop past Node's connection timeout. They then all fail with
 * ETIMEDOUT, wait out the same backoff and retry in the same tick again. Each start schedules the next one, so when
 * the event loop is busy the starts slow down with it instead of piling up.
 */
export class ConnectionPacer {
  private readonly queue = new Set<{ start: () => void }>();
  private timer?: NodeJS.Timeout;

  constructor(private readonly gapMs = CONNECTION_START_GAP_MS) {}

  /**
   * Runs `start` at once if none ran within the last gap, otherwise in turn. `start` must handle its own errors.
   * Returns a function that takes it out of the queue; it does nothing once `start` has run.
   */
  public schedule(start: () => void): () => void {
    const entry = { start };
    this.queue.add(entry);
    if (!this.timer) {
      this.next();
    }
    return () => void this.queue.delete(entry);
  }

  private next() {
    this.timer = undefined;
    const [entry] = this.queue;
    if (!entry) {
      return;
    }

    this.queue.delete(entry);
    // Before start(), so a start that schedules another one waits its turn.
    this.timer = setTimeout(() => this.next(), this.gapMs);
    entry.start();
  }
}

/** Shared by every instance of the process. */
export const connectionPacer = new ConnectionPacer();
