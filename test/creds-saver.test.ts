import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { CredsSaver } from '../src/api/integrations/channel/whatsapp/creds-saver';

const tick = () => new Promise((resolve) => setImmediate(resolve));

/** A store whose writes finish only when released, holding what the last finished write stored. */
function slowStore() {
  const releases: (() => void)[] = [];
  const store = {
    stored: 'unpaired',
    started: 0,
    write: async (value: string) => {
      store.started++;
      await new Promise<void>((resolve) => releases.push(resolve));
      store.stored = value;
    },
    release: () => releases.shift()(),
  };
  return store;
}

describe('CredsSaver', () => {
  it('makes a reconnect wait for the credentials of the scan that caused it (#62)', async () => {
    const store = slowStore();
    const saver = new CredsSaver(assert.fail);
    let loaded: string;

    saver.save(() => store.write('paired'));
    const reconnect = saver.settled().then(() => (loaded = store.stored));

    await tick();
    assert.equal(loaded, undefined);

    store.release();
    await reconnect;
    assert.equal(loaded, 'paired');
  });

  it('never runs two saves at once, and saves the latest credentials last', async () => {
    const store = slowStore();
    const saver = new CredsSaver(assert.fail);
    let creds = 'unpaired';
    const save = () => saver.save(() => store.write(creds));

    save();
    await tick();
    creds = 'paired';
    save();
    save();
    await tick();
    assert.equal(store.started, 1);

    store.release();
    await tick();
    assert.equal(store.started, 2);

    store.release();
    await saver.settled();
    assert.equal(store.stored, 'paired');
    assert.equal(store.started, 2);
  });

  it('retries a failed save until it is stored, with the credentials as they are by then (#172)', async () => {
    const errors: string[] = [];
    const saver = new CredsSaver((error) => errors.push(error.message), 1_000, [1]);
    let creds = 'paired';
    let stored = 'unpaired';
    let attempts = 0;

    saver.save(() => {
      if (++attempts < 3) throw new Error('store down');
      stored = creds;
    });
    await tick();
    creds = 'paired, updated';
    await saver.settled();

    assert.equal(stored, 'paired, updated');
    assert.equal(attempts, 3);
    assert.deepEqual(errors, ['store down', 'store down']);
  });

  it('waits longer after each failed save, and replaces it with a newer one', async () => {
    const saver = new CredsSaver(() => {}, 1_000, [5, 60]);
    const starts: number[] = [];
    let stored: string;

    const failing = () => {
      starts.push(performance.now());
      throw new Error('store down');
    };
    saver.save(failing);
    while (starts.length < 2) await tick();
    saver.save(() => {
      starts.push(performance.now());
      stored = 'newer';
    });
    while (!stored) await tick();

    assert.equal(starts.length, 3);
    // A new save does not cut the wait short, or a busy session would hammer a database that is down.
    assert.ok(starts[2] - starts[1] >= 55, `retried after ${starts[2] - starts[1]} ms`);
  });

  it('retries at once when a socket is waiting', async () => {
    const saver = new CredsSaver(() => {}, 1_000, [60_000]);
    let attempts = 0;

    saver.save(() => {
      if (++attempts === 1) throw new Error('store down');
    });
    await tick();
    await tick();
    await saver.settled();

    assert.equal(attempts, 2);
  });

  it('never lets a save that timed out overwrite a newer one, nor a socket read what it has not replaced', async () => {
    const errors: string[] = [];
    const store = slowStore();
    const saver = new CredsSaver((error) => errors.push(error.message), 20);

    saver.save(() => store.write('old'));
    await assert.rejects(saver.settled(), /not saved within 20 ms/);
    assert.deepEqual(errors, ['saving the credentials took over 20 ms']);

    saver.save(() => store.write('new'));
    await assert.rejects(saver.settled(), /not saved within 20 ms/);
    // The old write may still land, so the new one must not have started.
    assert.equal(store.started, 1);

    store.release();
    await tick();
    assert.equal(store.stored, 'old');
    assert.equal(store.started, 2);

    store.release();
    await saver.settled();
    assert.equal(store.stored, 'new');
  });

  it('stops retrying once the session is discarded, and saves again for the next one', async () => {
    const saver = new CredsSaver(() => {}, 1_000, [1]);
    const store = slowStore();
    let attempts = 0;

    // Waiting for a retry.
    saver.save(() => {
      attempts++;
      throw new Error('store down');
    });
    await tick();
    saver.discard();
    await saver.settled();
    const before = attempts;
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(attempts, before);

    // Failing while discarded: the write is waited for, not repeated.
    saver.save(() => store.write('logged out').then(() => assert.fail()));
    await tick();
    saver.discard();
    store.release();
    await saver.settled();
    assert.equal(store.started, 1);

    saver.save(() => store.write('next session'));
    await tick();
    store.release();
    await saver.settled();
    assert.equal(store.stored, 'next session');
  });

  it('has nothing to wait for when no save was requested', async () => {
    await new CredsSaver(assert.fail).settled();
  });
});
