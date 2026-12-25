/** How long one save may take before the saves behind it, and a socket waiting for them, go ahead without it. */
export const CREDS_SAVE_TIMEOUT_MS = 10_000;

/**
 * Saves an instance's credentials one at a time (see #62).
 *
 * A QR scan is accepted with new credentials and, right after, a 515 close. The reconnect reads the credentials back
 * from the store, so it has to wait for their save (settled()), or it starts unpaired and asks for a new QR code.
 * Overlapping saves are just as bad: an older one that finishes last overwrites the paired credentials.
 *
 * Each save writes the credentials as they are when it starts, so requests made while one runs share one follow-up save.
 */
export class CredsSaver {
  private next?: () => unknown;
  private running?: Promise<void>;

  constructor(
    private readonly onError: (error: any) => void,
    private readonly timeoutMs = CREDS_SAVE_TIMEOUT_MS,
  ) {}

  public save(write: () => unknown): void {
    this.next = write;
    this.running ??= this.drain();
  }

  /** Resolves once no save is running or waiting. Never rejects: a failed or timed-out save goes to onError. */
  public async settled(): Promise<void> {
    await this.running;
  }

  private async drain(): Promise<void> {
    while (this.next) {
      const write = this.next;
      this.next = undefined;

      let timer: NodeJS.Timeout;
      const deadline = new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`saving the credentials took over ${this.timeoutMs} ms`)),
          this.timeoutMs,
        );
      });

      try {
        await Promise.race([Promise.resolve().then(write), deadline]);
      } catch (error) {
        this.onError(error);
      } finally {
        clearTimeout(timer);
      }
    }

    this.running = undefined;
  }
}
