import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { PictureLookups } from '../src/api/integrations/channel/whatsapp/picture-lookups';

const never = () => new Promise<string>(() => undefined);
const fail = (error: any) => assert.fail(error);

describe('PictureLookups', () => {
  it('gives up on a query WhatsApp never answers, and does not ask again right away', async () => {
    let asked = 0;
    const pictures = new PictureLookups(
      () => {
        asked++;
        return never();
      },
      fail,
      20,
    );

    assert.equal(await pictures.one('a'), undefined);
    assert.equal(await pictures.one('a'), undefined);
    assert.equal(asked, 1);
  });

  it('tells "no picture" from "no answer"', async () => {
    const errors: Record<string, any> = {
      missing: Object.assign(new Error('item-not-found'), { data: 404 }),
      closed: Object.assign(new Error('Connection Closed'), { output: { statusCode: 428 } }),
    };
    const pictures = new PictureLookups(async (jid) => {
      if (errors[jid]) throw errors[jid];
      return jid === 'none' ? undefined : `url:${jid}`;
    }, fail);

    const found = await pictures.many(['x', 'missing', 'none', 'closed', 'x']);
    assert.deepEqual(
      [...found].sort(([a], [b]) => a.localeCompare(b)),
      [
        ['closed', undefined],
        ['missing', null],
        ['none', null],
        ['x', 'url:x'],
      ],
    );
  });

  it('bounds how many lookups run at once', async () => {
    let running = 0;
    let most = 0;
    const pictures = new PictureLookups(async (jid) => {
      most = Math.max(most, ++running);
      await new Promise((resolve) => setTimeout(resolve, 1));
      running--;
      return jid;
    }, fail);

    const found = await pictures.many(Array.from({ length: 100 }, (_, i) => String(i)));
    assert.equal(found.size, 100);
    assert.ok(most <= 10, `${most} at once`);
  });

  it('runs background batches in order without holding the caller, past one that fails', async () => {
    const applied: string[] = [];
    const errors: string[] = [];
    const pictures = new PictureLookups(
      async (jid) => jid,
      (error) => errors.push(error.message),
    );

    pictures.inBackground(['a'], async () => {
      throw new Error('db');
    });
    await new Promise<void>((resolve) => {
      pictures.inBackground(['b'], async (found) => {
        applied.push(found.get('b'));
        resolve();
      });
      assert.deepEqual(applied, []);
    });

    assert.deepEqual(applied, ['b']);
    assert.deepEqual(errors, ['db']);
  });
});
