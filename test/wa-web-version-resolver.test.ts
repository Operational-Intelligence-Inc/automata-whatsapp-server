import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { createWaWebVersionResolver } from '../src/utils/wa-web-version-resolver';

const SW = 'self.__x={"client_revision":1031234567,"other":1}';
const EMBEDDED: [number, number, number] = [2, 3000, 1];

function setup(overrides: Partial<Parameters<typeof createWaWebVersionResolver>[0]> = {}) {
  let time = 0;
  const calls = { sw: 0, baileys: 0 };
  const resolve = createWaWebVersionResolver({
    fetchServiceWorker: async () => {
      calls.sw++;
      return SW;
    },
    fetchBaileysVersion: async () => {
      calls.baileys++;
      return { version: [2, 3000, 999] };
    },
    embeddedVersion: EMBEDDED,
    timeoutMs: 50,
    ttlMs: 1000,
    retryAfterFailureMs: 100,
    now: () => time,
    ...overrides,
  });
  return { resolve, calls, advance: (ms: number) => (time += ms) };
}

describe('createWaWebVersionResolver (#2831)', () => {
  it('reads the version from sw.js', async () => {
    const { resolve } = setup();

    assert.deepEqual(await resolve(), { version: [2, 3000, 1031234567], isLatest: true });
  });

  it('keeps it for the TTL instead of fetching on every call (GET / is unauthenticated)', async () => {
    const { resolve, calls, advance } = setup();

    await resolve();
    await resolve();
    advance(999);
    await resolve();
    assert.equal(calls.sw, 1);

    advance(1);
    await resolve();
    assert.equal(calls.sw, 2);
  });

  it('shares one request between concurrent callers', async () => {
    const { resolve, calls } = setup();

    await Promise.all([resolve(), resolve(), resolve()]);
    assert.equal(calls.sw, 1);
  });

  it('gives up on a hung request and falls back', async () => {
    const { resolve } = setup({ fetchServiceWorker: () => new Promise(() => {}) });

    const result = await resolve();
    assert.deepEqual(result.version, [2, 3000, 999]);
    assert.equal(result.isLatest, false);
    assert.match(String((result.error as Error).message), /Timed out/);
  });

  it('after a failure, uses the last version read from sw.js and waits before trying again', async () => {
    let fail = false;
    const { resolve, calls, advance } = setup({
      fetchServiceWorker: async () => {
        calls.sw++;
        if (fail) throw new Error('unreachable');
        return SW;
      },
    });

    await resolve();
    fail = true;
    advance(1000);
    assert.deepEqual(await resolve(), {
      version: [2, 3000, 1031234567],
      isLatest: false,
      error: new Error('unreachable'),
    });
    assert.equal(calls.sw, 2);
    assert.equal(calls.baileys, 0);

    await resolve();
    assert.equal(calls.sw, 2, 'no retry inside the retry window');
    advance(100);
    await resolve();
    assert.equal(calls.sw, 3);
  });

  it("uses Baileys' version when sw.js has no revision, and the embedded one when that fails too", async () => {
    const noRevision = setup({ fetchServiceWorker: async () => 'nothing here' });
    assert.deepEqual((await noRevision.resolve()).version, [2, 3000, 999]);

    const bothFail = setup({
      fetchServiceWorker: async () => {
        throw new Error('down');
      },
      fetchBaileysVersion: async () => {
        throw new Error('down too');
      },
    });
    assert.deepEqual((await bothFail.resolve()).version, EMBEDDED);
  });
});
