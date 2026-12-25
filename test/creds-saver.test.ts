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

  it('reports a failed save and carries on with the next', async () => {
    const errors: string[] = [];
    const saver = new CredsSaver((error) => errors.push(error.message));
    let saved = false;

    saver.save(() => {
      throw new Error('store down');
    });
    await saver.settled();
    saver.save(() => {
      saved = true;
    });
    await saver.settled();

    assert.deepEqual(errors, ['store down']);
    assert.equal(saved, true);
  });

  it('does not let a save that hangs block the socket or later saves', async () => {
    const errors: string[] = [];
    const saver = new CredsSaver((error) => errors.push(error.message), 20);
    let saved = false;

    saver.save(() => new Promise(() => {}));
    await tick();
    saver.save(() => {
      saved = true;
    });
    await saver.settled();

    assert.deepEqual(errors, ['saving the credentials took over 20 ms']);
    assert.equal(saved, true);
  });

  it('has nothing to wait for when no save was requested', async () => {
    await new CredsSaver(assert.fail).settled();
  });
});
