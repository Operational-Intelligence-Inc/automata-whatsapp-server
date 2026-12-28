import { CredsStoreError } from '@utils/creds-store';

/** How long a save may take before it is reported, and how long a socket waits for the credentials to be saved. */
export const CREDS_SAVE_TIMEOUT_MS = 10_000;

/** Wait before each retry of a failed save; the last value repeats. */
export const CREDS_RETRY_DELAYS_MS = [1_000, 2_000, 5_000, 15_000, 30_000];

/**
 * Saves an instance's credentials one at a time, until they are stored (see #62, #172).
 *
 * A QR scan is accepted with new credentials and, right after, a 515 close. The reconnect reads the credentials back
 * from the store, so it has to wait for their save (settled()), or it starts unpaired and asks for a new QR code.
 *
 * A save only starts once the one before it has ended, however long that takes: a slow write can't be cancelled, and
 * one that finished after a newer write would put the old credentials back. Nobody waits for it without limit though:
 * settled() gives up after the timeout.
 *
 * Each attempt writes the credentials as they are when it starts, so requests made while one runs share one follow-up
 * save, and a retry never writes older credentials than the store has.
 */
export class CredsSaver {
  private next?: () => unknown;
  private running?: Promise<void>;
  private discards = 0;
  private endBackoff?: () => void;

  constructor(
    private readonly onError: (error: any) => void,
    private readonly timeoutMs = CREDS_SAVE_TIMEOUT_MS,
    private readonly retryDelaysMs = CREDS_RETRY_DELAYS_MS,
  ) {}

  public save(write: () => unknown): void {
    this.next = write;
    this.running ??= this.drain();
  }

  /** Drops the waiting save and the retries: the session is being removed. A write already running can't be stopped. */
  public discard(): void {
    this.discards++;
    this.next = undefined;
    this.endBackoff?.();
  }

  /**
   * Resolves once the latest credentials are stored. Rejects when they still aren't after the timeout: what the store
   * holds is then out of date and must not be used. A failed save waiting for its next retry is retried at once.
   */
  public async settled(): Promise<void> {
    if (!this.running) {
      return;
    }

    this.endBackoff?.();

    let timer: NodeJS.Timeout;
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new CredsStoreError(`the latest credentials were not saved within ${this.timeoutMs} ms`)),
        this.timeoutMs,
      );
    });

    try {
      await Promise.race([this.running, deadline]);
    } finally {
      clearTimeout(timer);
    }
  }

  private async drain(): Promise<void> {
    let failures = 0;

    while (this.next) {
      const write = this.next;
      const discards = this.discards;
      this.next = undefined;

      if (await this.attempt(write)) {
        failures = 0;
        continue;
      }

      if (discards === this.discards) {
        this.next ??= write;
      }
      if (this.next) {
        await this.backoff(this.retryDelaysMs[Math.min(failures++, this.retryDelaysMs.length - 1)]);
      }
    }

    this.running = undefined;
  }

  private async attempt(write: () => unknown): Promise<boolean> {
    const overdue = setTimeout(
      () => this.onError(new CredsStoreError(`saving the credentials took over ${this.timeoutMs} ms`)),
      this.timeoutMs,
    );

    try {
      await Promise.resolve().then(write);
      return true;
    } catch (error) {
      this.onError(error);
      return false;
    } finally {
      clearTimeout(overdue);
    }
  }

  private async backoff(delayMs: number): Promise<void> {
    let timer: NodeJS.Timeout;
    await new Promise<void>((resolve) => {
      timer = setTimeout(resolve, delayMs);
      this.endBackoff = resolve;
    });
    clearTimeout(timer);
    this.endBackoff = undefined;
  }
}
