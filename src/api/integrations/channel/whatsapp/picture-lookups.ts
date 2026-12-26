/** How long one picture lookup may take. Baileys waits 60 s for each query of a lookup, and a lookup can make two. */
export const PICTURE_LOOKUP_TIMEOUT_MS = 10_000;
/** How long a contact whose lookup got no answer is not asked about again. */
export const PICTURE_RETRY_AFTER_MS = 10 * 60_000;
const PICTURE_LOOKUP_CONCURRENCY = 10;

/** A picture URL, null when WhatsApp says there is none to show, undefined when it gave no answer. */
export type PictureUrl = string | null | undefined;

/**
 * Profile picture lookups for contact rows, bounded in time and number.
 *
 * WhatsApp leaves some picture queries unanswered. Each one held the event queue for 60 s or more, and every message
 * and socket event behind it waited.
 */
export class PictureLookups {
  private readonly unansweredUntil = new Map<string, number>();
  private background: Promise<void> = Promise.resolve();

  constructor(
    private readonly lookup: (jid: string) => Promise<string | undefined>,
    private readonly onError: (error: any) => void,
    private readonly timeoutMs = PICTURE_LOOKUP_TIMEOUT_MS,
  ) {}

  public async one(jid: string): Promise<PictureUrl> {
    const now = Date.now();
    if (this.unansweredUntil.get(jid) > now) return undefined;
    this.unansweredUntil.delete(jid);

    let timer: NodeJS.Timeout;
    const deadline = new Promise<undefined>((resolve) => {
      timer = setTimeout(() => {
        this.markUnanswered(jid);
        resolve(undefined);
      }, this.timeoutMs);
    });

    // Baileys puts WhatsApp's error code in `data` (404 no picture, 401 hidden). Anything else, such as a closed
    // socket, is not an answer about the picture.
    const answer = Promise.resolve()
      .then(() => this.lookup(jid))
      .then(
        (url) => url ?? null,
        (error) => (typeof error?.data === 'number' ? null : undefined),
      );

    try {
      return await Promise.race([answer, deadline]);
    } finally {
      clearTimeout(timer);
    }
  }

  public async many(jids: string[]): Promise<Map<string, PictureUrl>> {
    const found = new Map<string, PictureUrl>();
    const waiting = [...new Set(jids)];

    const worker = async () => {
      while (waiting.length > 0) {
        const jid = waiting.shift();
        found.set(jid, await this.one(jid));
      }
    };
    await Promise.all(Array.from({ length: PICTURE_LOOKUP_CONCURRENCY }, worker));

    return found;
  }

  /** Looks `jids` up without holding the caller, one batch after another, and hands each batch's result to `apply`. */
  public inBackground(jids: string[], apply: (pictures: Map<string, PictureUrl>) => Promise<void>): void {
    this.background = this.background.then(async () => {
      try {
        await apply(await this.many(jids));
      } catch (error) {
        this.onError(error);
      }
    });
  }

  private markUnanswered(jid: string) {
    const now = Date.now();
    for (const [key, until] of this.unansweredUntil) {
      if (until <= now) this.unansweredUntil.delete(key);
    }
    this.unansweredUntil.set(jid, now + PICTURE_RETRY_AFTER_MS);
  }
}
