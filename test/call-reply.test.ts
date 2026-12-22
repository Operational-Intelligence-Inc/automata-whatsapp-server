import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { callReplyJid } from '../src/api/integrations/channel/whatsapp/call-reply';

const never = async (): Promise<string> => {
  throw new Error('lookup should not run');
};

describe('callReplyJid (#2847)', () => {
  it('answers a phone-number caller where they called from', async () => {
    assert.equal(await callReplyJid({ from: '5511999999999@s.whatsapp.net' }, never), '5511999999999@s.whatsapp.net');
  });

  it('answers a LID caller on the phone number sent with the offer, without a lookup', async () => {
    assert.equal(
      await callReplyJid({ from: '123@lid', callerPn: '5511999999999@s.whatsapp.net' }, never),
      '5511999999999@s.whatsapp.net',
    );
  });

  it('answers a LID caller on their mapped phone number', async () => {
    assert.equal(
      await callReplyJid({ from: '123@lid' }, async () => '5511999999999@s.whatsapp.net'),
      '5511999999999@s.whatsapp.net',
    );
  });

  it('falls back to the LID when there is no mapping, instead of sending to null', async () => {
    assert.equal(await callReplyJid({ from: '123@lid' }, async () => null), '123@lid');
    assert.equal(await callReplyJid({ from: '123@lid' }, async () => undefined), '123@lid');
  });

  it('falls back to the LID when the lookup fails', async () => {
    assert.equal(
      await callReplyJid({ from: '123@lid' }, async () => {
        throw new Error('store unavailable');
      }),
      '123@lid',
    );
  });
});
