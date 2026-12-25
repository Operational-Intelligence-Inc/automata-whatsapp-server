import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  bestNamesByJid,
  cleanChatName,
  cleanContactName,
  CONTACT_NAME_MAX,
  fallbackContactName,
  isPlaceholderContactName,
  isEmptyContactUpdate,
  pickContactName,
  pickMessageContactName,
  resolveContactName,
  shouldReplaceContactName,
} from '../src/api/integrations/channel/whatsapp/contact-names';

const LID = '123456789012345@lid';

describe('cleanContactName', () => {
  it('drops NUL characters and trims', () => {
    assert.equal(cleanContactName('  An\u0000a '), 'Ana');
  });

  it('returns undefined for empty or non-string values', () => {
    assert.equal(cleanContactName(''), undefined);
    assert.equal(cleanContactName(' \u0000 '), undefined);
    assert.equal(cleanContactName(undefined), undefined);
    assert.equal(cleanContactName(null), undefined);
    assert.equal(cleanContactName(42), undefined);
  });

  it('cuts to the column length by code point, never splitting a surrogate pair', () => {
    const long = '😀'.repeat(CONTACT_NAME_MAX + 5);
    const cleaned = cleanContactName(long);
    assert.equal(Array.from(cleaned).length, CONTACT_NAME_MAX);
    assert.equal(cleaned, '😀'.repeat(CONTACT_NAME_MAX));
  });
});

describe('cleanChatName', () => {
  it('fits a long or NUL-bearing name into Chat.name (VARCHAR(100))', () => {
    const cleaned = cleanChatName(`Gr\u0000oup ${'x'.repeat(150)}`);
    assert.equal(Array.from(cleaned).length, CONTACT_NAME_MAX);
    assert.ok(!cleaned.includes('\u0000'));
    assert.ok(cleaned.startsWith('Group '));
  });

  it('leaves no name for a missing or blank one', () => {
    assert.equal(cleanChatName(undefined), undefined);
    assert.equal(cleanChatName('   '), undefined);
  });
});

describe('isPlaceholderContactName', () => {
  it('treats no name, digits, and the JID local part as placeholders', () => {
    assert.equal(isPlaceholderContactName(null), true);
    assert.equal(isPlaceholderContactName(''), true);
    assert.equal(isPlaceholderContactName('123456789012345'), true);
    assert.equal(isPlaceholderContactName('5511999-1600000000', '5511999-1600000000@g.us'), true);
  });

  it('keeps real names', () => {
    assert.equal(isPlaceholderContactName('~ Ana', LID), false);
    assert.equal(isPlaceholderContactName('Ana 2', LID), false);
  });
});

describe('pickContactName', () => {
  it('prefers address-book name, then push name, then business name', () => {
    assert.deepEqual(pickContactName({ id: LID, name: 'Ana Silva', notify: '~ Ana', verifiedName: 'Ana Co' }), {
      name: 'Ana Silva',
      source: 'name',
    });
    assert.deepEqual(pickContactName({ id: LID, notify: '~ Ana', verifiedName: 'Ana Co' }), {
      name: '~ Ana',
      source: 'notify',
    });
    assert.deepEqual(pickContactName({ id: LID, verifiedName: 'Ana Co' }), { name: 'Ana Co', source: 'verifiedName' });
  });

  it('skips names that are only digits', () => {
    assert.deepEqual(pickContactName({ id: LID, name: '123456789012345', notify: '~ Ana' }), {
      name: '~ Ana',
      source: 'notify',
    });
    assert.equal(pickContactName({ id: LID, notify: '5511999999999' }), undefined);
    assert.equal(pickContactName({ id: LID }), undefined);
  });
});

describe('shouldReplaceContactName', () => {
  const pushName = { name: '~ Ana', source: 'notify' as const };
  const bookName = { name: 'Ana Silva', source: 'name' as const };

  it('lets a push name replace only a placeholder', () => {
    assert.equal(shouldReplaceContactName(null, pushName, LID), true);
    assert.equal(shouldReplaceContactName(fallbackContactName(LID), pushName, LID), true);
    assert.equal(shouldReplaceContactName('Ana Silva', pushName, LID), false);
    assert.equal(shouldReplaceContactName('~ Old', pushName, LID), false);
  });

  it('lets an address-book name replace any other name', () => {
    assert.equal(shouldReplaceContactName('~ Ana', bookName, LID), true);
    assert.equal(shouldReplaceContactName(fallbackContactName(LID), bookName, LID), true);
  });

  it('does nothing without a name, or when the name is unchanged', () => {
    assert.equal(shouldReplaceContactName(null, undefined, LID), false);
    assert.equal(shouldReplaceContactName('Ana Silva', bookName, LID), false);
  });
});

describe('bestNamesByJid', () => {
  it('keeps the highest-precedence name per JID and skips nameless contacts', () => {
    const names = bestNamesByJid([
      { id: LID, name: 'Ana Silva' },
      { id: LID, notify: '~ Ana' },
      { id: 'b@lid', notify: '~ Bia' },
      { id: 'c@lid' },
    ]);
    assert.deepEqual(Object.fromEntries(names), {
      [LID]: { name: 'Ana Silva', source: 'name' },
      'b@lid': { name: '~ Bia', source: 'notify' },
    });
  });
});

describe('isEmptyContactUpdate', () => {
  it('is true for the updates Baileys emits when it learns a username', () => {
    assert.equal(isEmptyContactUpdate({ id: LID, username: 'ana.silva' }), true);
    // a removed username is an explicit undefined
    assert.equal(isEmptyContactUpdate({ id: LID, username: undefined }), true);
  });

  it('is true for the update Baileys emits when the contact is deleted on another device', () => {
    assert.equal(isEmptyContactUpdate({ id: LID, name: undefined, notify: undefined }), true);
  });

  it('is false for an update that carries anything else', () => {
    assert.equal(isEmptyContactUpdate({ id: LID, notify: '~ Ana' }), false);
    assert.equal(isEmptyContactUpdate({ id: LID, username: 'ana.silva', notify: '~ Ana' }), false);
    assert.equal(isEmptyContactUpdate({ id: LID, imgUrl: 'changed' }), false);
  });
});

describe('pickMessageContactName', () => {
  const PN = '5511999999999@s.whatsapp.net';

  it('takes the push name of a received 1:1 message', () => {
    for (const remoteJid of [PN, LID]) {
      assert.deepEqual(pickMessageContactName({ remoteJid, fromMe: false }, '~ Ana'), {
        name: '~ Ana',
        source: 'notify',
      });
    }
  });

  it('takes no name from a message we sent, or one whose direction is unknown', () => {
    assert.equal(pickMessageContactName({ remoteJid: PN, fromMe: true }, 'Me'), undefined);
    assert.equal(pickMessageContactName({ remoteJid: PN }, 'Me'), undefined);
  });

  it('never names a group, broadcast list or channel after a sender', () => {
    for (const remoteJid of ['120363000000000000@g.us', '1700000000@broadcast', '120363000000000001@newsletter']) {
      assert.equal(pickMessageContactName({ remoteJid, fromMe: false }, '~ Ana'), undefined);
    }
  });

  it('takes no name when the push name is missing or a placeholder', () => {
    assert.equal(pickMessageContactName({ remoteJid: PN, fromMe: false }, undefined), undefined);
    assert.equal(pickMessageContactName({ remoteJid: PN, fromMe: false }, '5511999999999'), undefined);
  });
});

describe('resolveContactName', () => {
  const push = { name: '~ Ana', source: 'notify' } as const;

  it('keeps a stored name when a message brings another push name or none', () => {
    assert.equal(resolveContactName({ pushName: 'Ana Silva' }, push, LID), 'Ana Silva');
    assert.equal(resolveContactName({ pushName: 'Ana Silva' }, undefined, LID), 'Ana Silva');
  });

  it('replaces an erased or digits-only name', () => {
    assert.equal(resolveContactName({ pushName: '' }, push, LID), '~ Ana');
    assert.equal(resolveContactName({ pushName: '123456789012345' }, push, LID), '~ Ana');
  });

  it('names a new contact by its push name, or its digits', () => {
    assert.equal(resolveContactName(null, push, LID), '~ Ana');
    assert.equal(resolveContactName(null, undefined, LID), '123456789012345');
  });

  it('reports no name for an existing row that has none', () => {
    assert.equal(resolveContactName({ pushName: '' }, undefined, LID), undefined);
  });
});
