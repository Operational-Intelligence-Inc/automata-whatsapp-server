import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { sendsReadReceipt } from '../src/utils/read-receipts';

describe('sendsReadReceipt (#2418)', () => {
  it('sends receipts in LID chats, which used to be dropped', () => {
    assert.equal(sendsReadReceipt('123456789012345@lid'), true);
    assert.equal(sendsReadReceipt('123456789012345@hosted.lid'), true);
  });

  it('still sends them in phone-number chats and groups', () => {
    assert.equal(sendsReadReceipt('5511999999999@s.whatsapp.net'), true);
    assert.equal(sendsReadReceipt('5511999999999@hosted'), true);
    assert.equal(sendsReadReceipt('120363000000000000@g.us'), true);
  });

  it('sends none for broadcast lists, status, channels or a missing chat', () => {
    assert.equal(sendsReadReceipt('status@broadcast'), false);
    assert.equal(sendsReadReceipt('1234567890@broadcast'), false);
    assert.equal(sendsReadReceipt('120363000000000000@newsletter'), false);
    assert.equal(sendsReadReceipt(undefined), false);
    assert.equal(sendsReadReceipt(''), false);
  });
});
