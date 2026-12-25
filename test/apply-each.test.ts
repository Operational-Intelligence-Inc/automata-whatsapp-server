import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { applyEach } from '../src/api/integrations/channel/whatsapp/apply-each';

describe('applyEach', () => {
  it('applies the items after one that fails, and reports the failure', async () => {
    const applied: number[] = [];
    const failed: [string, number][] = [];

    await applyEach(
      [1, 2, 3],
      async (item) => {
        if (item === 1) {
          throw new Error('no chat');
        }
        applied.push(item);
      },
      (error, item) => failed.push([error.message, item]),
    );

    assert.deepEqual(applied, [2, 3]);
    assert.deepEqual(failed, [['no chat', 1]]);
  });

  it('applies one item at a time, in order', async () => {
    const events: string[] = [];

    await applyEach(
      [20, 1],
      async (ms) => {
        events.push(`start ${ms}`);
        await new Promise((resolve) => setTimeout(resolve, ms));
        events.push(`end ${ms}`);
      },
      () => assert.fail('nothing should fail'),
    );

    assert.deepEqual(events, ['start 20', 'end 20', 'start 1', 'end 1']);
  });
});
