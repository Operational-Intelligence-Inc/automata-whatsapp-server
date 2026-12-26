import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { chatType } from '../src/utils/chat-type';

describe('chatType (#130)', () => {
  it('names the kind of chat without identifying it', () => {
    assert.equal(chatType('5511999999999@s.whatsapp.net'), '@s.whatsapp.net');
    assert.equal(chatType('123456789:12@lid'), '@lid');
    assert.equal(chatType('120363000000000000@g.us'), '@g.us');
    assert.equal(chatType('1800000000000000@bot'), '@bot');
  });

  it('never returns a JID it cannot split', () => {
    assert.equal(chatType('5511999999999'), 'unknown');
    assert.equal(chatType(''), 'unknown');
    assert.equal(chatType(null), 'unknown');
    assert.equal(chatType(undefined), 'unknown');
  });
});
