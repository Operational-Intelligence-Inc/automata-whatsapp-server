import type { WAVersion } from 'baileys';

export type WaWebVersion = { version: WAVersion; isLatest: boolean; error?: unknown };

type ResolverOptions = {
  /** The text of web.whatsapp.com/sw.js. Gets the timeout so the request itself can be aborted. */
  fetchServiceWorker: (timeoutMs: number) => Promise<unknown>;
  /** Baileys' own idea of the latest version, used when sw.js fails and no version has been seen yet. */
  fetchBaileysVersion: () => Promise<{ version: unknown }>;
  /** The version Baileys ships with, the last resort. */
  embeddedVersion: WAVersion;
  timeoutMs?: number;
  ttlMs?: number;
  retryAfterFailureMs?: number;
  now?: () => number;
};

const REVISION = /\\?"client_revision\\?":\s*(\d+)/;

function isVersion(version: unknown): version is WAVersion {
  return (
    Array.isArray(version) && version.length === 3 && version.every((part) => Number.isSafeInteger(part) && part >= 0)
  );
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Timed out after ${ms} ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/**
 * Resolves the WhatsApp Web version that sockets announce (upstream #2831, kept in memory instead of Redis).
 *
 * It used to fetch web.whatsapp.com/sw.js with no timeout on every socket creation and on every unauthenticated
 * `GET /`, so anyone could make the server send requests, and one hung response held up a socket creation. Now:
 * - a version read from sw.js is kept for `ttlMs`;
 * - concurrent callers share one lookup;
 * - each request gives up after `timeoutMs`;
 * - after a failure, the result is kept for `retryAfterFailureMs`, and it is the last version read from sw.js when
 *   there is one, then Baileys' version, then the one Baileys ships with.
 */
export function createWaWebVersionResolver({
  fetchServiceWorker,
  fetchBaileysVersion,
  embeddedVersion,
  timeoutMs = 10_000,
  ttlMs = 60 * 60_000,
  retryAfterFailureMs = 60_000,
  now = Date.now,
}: ResolverOptions) {
  let current: { result: WaWebVersion; until: number } | undefined;
  let lastGood: WAVersion | undefined;
  let inFlight: Promise<WaWebVersion> | undefined;

  const keep = (result: WaWebVersion, forMs: number) => {
    current = { result, until: now() + forMs };
    return result;
  };

  async function fallback(error: unknown): Promise<WaWebVersion> {
    if (lastGood) {
      return { version: lastGood, isLatest: false, error };
    }
    try {
      const { version } = await withTimeout(fetchBaileysVersion(), timeoutMs);
      return { version: isVersion(version) ? version : embeddedVersion, isLatest: false, error };
    } catch {
      return { version: embeddedVersion, isLatest: false, error };
    }
  }

  async function lookup(): Promise<WaWebVersion> {
    let error: unknown = new Error('Could not find client revision in the fetched content');
    try {
      const sw = await withTimeout(fetchServiceWorker(timeoutMs), timeoutMs);
      const revision = typeof sw === 'string' ? Number(sw.match(REVISION)?.[1]) : NaN;
      const version = [2, 3000, revision];
      if (isVersion(version) && revision > 0) {
        lastGood = version;
        return keep({ version, isLatest: true }, ttlMs);
      }
    } catch (fetchError) {
      error = fetchError;
    }

    return keep(await fallback(error), retryAfterFailureMs);
  }

  return function resolveWaWebVersion(): Promise<WaWebVersion> {
    if (current && now() < current.until) {
      return Promise.resolve(current.result);
    }
    inFlight ??= lookup().finally(() => {
      inFlight = undefined;
    });
    return inFlight;
  };
}
