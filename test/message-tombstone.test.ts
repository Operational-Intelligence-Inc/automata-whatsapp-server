import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  applyRevokesToBatch,
  dualUploadParentIdOf,
  editTargetIdOf,
  mayRevoke,
  PendingRevokes,
  protocolKindOf,
  protocolMessageOf,
  relatedRowsQuery,
  Revoke,
  revokeOf,
  TOMBSTONE_MESSAGE,
  tombstoneRow,
  withoutEditContent,
} from '../src/api/integrations/channel/whatsapp/message-tombstone';

const CHAT = '5511999999999@s.whatsapp.net';
const GROUP = '120363000000000000@g.us';

const text = (sql: { text: string }) => sql.text.replace(/\s+/g, ' ').trim();

const row = (id: string, message: any, extra: any = {}) => ({
  key: { remoteJid: CHAT, id, fromMe: false, ...(extra.key ?? {}) },
  message,
  contextInfo: extra.contextInfo,
  status: extra.status ?? 'DELIVERY_ACK',
  messageType: extra.messageType ?? 'conversation',
  pushName: 'Ana',
});

const revokeRow = (id: string, targetId: string, extra: any = {}) =>
  row(
    id,
    { protocolMessage: { key: { remoteJid: CHAT, id: targetId, fromMe: true } } },
    {
      messageType: 'protocolMessage',
      ...extra,
    },
  );

const editRow = (id: string, targetId: string) =>
  row(id, {
    protocolMessage: { key: { id: targetId }, type: 14, editedMessage: { conversation: 'new secret text' } },
  });

const allow = { authorize: () => true };

describe('protocolMessageOf / protocolKindOf', () => {
  it('finds the protocol message at the top or inside a wrapper', () => {
    const pm = { key: { id: 'A' }, type: 14 };
    assert.equal(protocolMessageOf({ protocolMessage: pm }), pm);
    assert.equal(protocolMessageOf({ editedMessage: { message: { protocolMessage: pm } } }), pm);
    assert.equal(protocolMessageOf({ associatedChildMessage: { message: { protocolMessage: pm } } }), pm);
    assert.equal(protocolMessageOf({ conversation: 'hi' }), undefined);
    assert.equal(protocolMessageOf(null), undefined);
  });

  it('reads an absent type as REVOKE, and accepts enum names', () => {
    assert.equal(protocolKindOf({ key: { id: 'A' } }), 'revoke');
    assert.equal(protocolKindOf({ key: { id: 'A' }, type: 0 }), 'revoke');
    assert.equal(protocolKindOf({ key: { id: 'A' }, type: 'REVOKE' }), 'revoke');
    assert.equal(protocolKindOf({ key: { id: 'A' }, type: 14 }), 'edit');
    assert.equal(protocolKindOf({ key: { id: 'A' }, type: 'MESSAGE_EDIT' }), 'edit');
    assert.equal(protocolKindOf({ key: { id: 'A' }, type: 3 }), undefined);
    assert.equal(protocolKindOf({ type: 0 }), undefined, 'a protocol message without a target names nothing');
  });
});

describe('revokeOf', () => {
  it('resolves the target in the chat and direction of the outer key', () => {
    const revoke = revokeOf(revokeRow('R1', 'T1'));
    assert.deepEqual(revoke.target, { remoteJid: CHAT, remoteJidAlt: undefined, id: 'T1', fromMe: false });
  });

  it('ignores edits and ordinary messages', () => {
    assert.equal(revokeOf(editRow('E1', 'T1')), undefined);
    assert.equal(revokeOf(row('M1', { conversation: 'hi' })), undefined);
  });
});

describe('dualUploadParentIdOf', () => {
  it('finds the original of an HD video copy (association on the message)', () => {
    const message = {
      videoMessage: { url: 'x' },
      messageContextInfo: { messageAssociation: { associationType: 5, parentMessageKey: { id: 'P1' } } },
    };
    assert.equal(dualUploadParentIdOf(message), 'P1');
  });

  it('finds the original of an HD image copy (wrapped in associatedChildMessage)', () => {
    const message = {
      associatedChildMessage: { message: { imageMessage: { url: 'x' } } },
      messageContextInfo: {
        messageAssociation: { associationType: 'HD_IMAGE_DUAL_UPLOAD', parentMessageKey: { id: 'P2' } },
      },
    };
    assert.equal(dualUploadParentIdOf(message), 'P2');
  });

  it('ignores other associations, such as album members', () => {
    const message = {
      imageMessage: {},
      messageContextInfo: { messageAssociation: { associationType: 1, parentMessageKey: { id: 'P3' } } },
    };
    assert.equal(dualUploadParentIdOf(message), undefined);
  });
});

describe('tombstoneRow / withoutEditContent', () => {
  it('keeps the row but none of its content', () => {
    const stored = row(
      'M1',
      { imageMessage: { caption: 'secret', mediaKey: 'k', url: 'u' }, mediaUrl: 'https://s3/x' },
      { contextInfo: { quotedMessage: { conversation: 'quoted' } } },
    );
    const tomb = tombstoneRow(stored);
    assert.deepEqual(tomb.message, TOMBSTONE_MESSAGE);
    assert.equal('contextInfo' in tomb, false);
    assert.equal(tomb.status, 'DELETED');
    assert.equal(tomb.key.deleted, true);
    assert.equal(tomb.key.id, 'M1');
    assert.equal(tomb.pushName, 'Ana');
    assert.equal(tomb.messageType, 'conversation');
  });

  it('removes an edit’s new content but keeps its key, type and Buffers elsewhere', () => {
    const secret = Buffer.from('secret');
    const message = {
      editedMessage: {
        message: { protocolMessage: { key: { id: 'T1' }, type: 14, editedMessage: { conversation: 'new text' } } },
      },
      messageContextInfo: { messageSecret: secret },
    };
    const stripped = withoutEditContent(message) as any;
    assert.deepEqual(stripped.editedMessage.message.protocolMessage, { key: { id: 'T1' }, type: 14 });
    assert.equal(stripped.messageContextInfo.messageSecret, secret);
    assert.equal(
      message.editedMessage.message.protocolMessage.editedMessage.conversation,
      'new text',
      'input untouched',
    );
    assert.equal(editTargetIdOf(stripped), 'T1');
  });
});

describe('mayRevoke', () => {
  const groupRevoke = (participant: string): Revoke => ({
    sender: { remoteJid: GROUP, id: 'R', fromMe: false, participant },
    target: { remoteJid: GROUP, id: 'T', fromMe: false },
  });
  const target = {
    remoteJid: GROUP,
    id: 'T',
    fromMe: false,
    participant: '111@lid',
    participantAlt: '5511111@s.whatsapp.net',
  };

  it('accepts our own revokes and revokes in 1:1 chats', () => {
    const own: Revoke = { sender: { remoteJid: GROUP, id: 'R', fromMe: true }, target: { ...target, fromMe: true } };
    assert.equal(mayRevoke(own, { ...target, fromMe: true }), true);
    const direct: Revoke = {
      sender: { remoteJid: CHAT, id: 'R', fromMe: false },
      target: { remoteJid: CHAT, id: 'T' },
    };
    assert.equal(mayRevoke(direct, { remoteJid: CHAT, id: 'T', fromMe: false }), true);
  });

  it('accepts the author in a group, in either JID form', () => {
    assert.equal(mayRevoke(groupRevoke('111:3@lid'), target), true);
    assert.equal(mayRevoke(groupRevoke('5511111@s.whatsapp.net'), target), true);
  });

  it('refuses another member unless they are an admin', () => {
    assert.equal(mayRevoke(groupRevoke('222@lid'), target), false);
    assert.equal(mayRevoke(groupRevoke('222@lid'), target, new Set(['222@lid'])), true);
    assert.equal(mayRevoke({ ...groupRevoke('222@lid'), senderIsAdmin: true }, target), true);
  });

  it('refuses a direction mismatch', () => {
    const own: Revoke = { sender: { remoteJid: CHAT, id: 'R', fromMe: true }, target: { remoteJid: CHAT, id: 'T' } };
    assert.equal(mayRevoke(own, { remoteJid: CHAT, id: 'T', fromMe: false }), false);
  });
});

describe('applyRevokesToBatch', () => {
  it('stores a message revoked in the same batch as a tombstone, whatever the order', () => {
    const rows = [revokeRow('R1', 'T1'), row('T1', { conversation: 'secret' }), row('M2', { conversation: 'kept' })];
    const result = applyRevokesToBatch(rows, allow);
    assert.deepEqual(result.rows[1].message, TOMBSTONE_MESSAGE);
    assert.equal(result.rows[1].status, 'DELETED');
    assert.deepEqual(result.rows[2].message, { conversation: 'kept' });
    assert.deepEqual(result.rows[0], rows[0], 'the revoke itself carries no content and is stored as is');
    assert.equal(result.deleted, 1);
    assert.deepEqual(result.unresolved, []);
  });

  it('returns revokes whose message is not in the batch', () => {
    const result = applyRevokesToBatch([revokeRow('R1', 'T9')], allow);
    assert.equal(result.unresolved.length, 1);
    assert.equal(result.unresolved[0].target.id, 'T9');
  });

  it('does not match a message with the same id in another chat or direction', () => {
    const rows = [
      revokeRow('R1', 'T1'),
      row('T1', { conversation: 'other chat' }, { key: { remoteJid: '5511888888888@s.whatsapp.net' } }),
      row('T1', { conversation: 'mine' }, { key: { fromMe: true } }),
    ];
    const result = applyRevokesToBatch(rows, allow);
    assert.equal(result.deleted, 0);
    assert.equal(result.unresolved.length, 1);
  });

  it('wipes HD copies and edits of the deleted message', () => {
    const rows = [
      row('T1', { videoMessage: { caption: 'secret' } }),
      row('HD1', {
        videoMessage: { caption: 'secret' },
        messageContextInfo: { messageAssociation: { associationType: 5, parentMessageKey: { id: 'T1' } } },
      }),
      editRow('E1', 'T1'),
      revokeRow('R1', 'T1'),
    ];
    const result = applyRevokesToBatch(rows, allow);
    assert.deepEqual(result.rows[0].message, TOMBSTONE_MESSAGE);
    assert.deepEqual(result.rows[1].message, TOMBSTONE_MESSAGE);
    assert.deepEqual((result.rows[2].message as any).protocolMessage, { key: { id: 'T1' }, type: 14 });
    assert.notEqual(result.rows[2].status, 'DELETED', 'an edit row is not a deleted message');
    assert.equal(result.deleted, 2);
  });

  it('applies a pending revoke to its message when it arrives', () => {
    const pending = new PendingRevokes();
    pending.add(revokeOf(revokeRow('R1', 'T1')));
    const result = applyRevokesToBatch([row('T1', { conversation: 'secret' })], {
      ...allow,
      pendingFor: (key) => pending.find(key),
    });
    assert.deepEqual(result.rows[0].message, TOMBSTONE_MESSAGE);
  });

  it('keeps the content when the sender may not delete the message', () => {
    const rows = [revokeRow('R1', 'T1'), row('T1', { conversation: 'kept' })];
    const result = applyRevokesToBatch(rows, { authorize: () => false });
    assert.deepEqual(result.rows[1].message, { conversation: 'kept' });
    assert.equal(result.rejected, 1);
    assert.deepEqual(result.unresolved, []);
  });
});

describe('relatedRowsQuery', () => {
  it('stays in the chat, so the unique index serves it, and leaves the target out', () => {
    const sql = relatedRowsQuery('inst-1', { id: 'row-1', key: { remoteJid: CHAT, id: 'T1', fromMe: false } });
    assert.match(text(sql), /"instanceId" = \$1 AND "key"->>'remoteJid' = ANY\(\$2::text\[\]\) AND "id" <> \$3/);
    assert.deepEqual(sql.values.slice(0, 3), ['inst-1', [CHAT], 'row-1']);
    assert.ok(sql.values.slice(3).every((value) => value === 'T1'));
  });

  it('looks a day either side of the message when its timestamp is known', () => {
    const sql = relatedRowsQuery('inst-1', {
      id: 'row-1',
      key: { remoteJid: CHAT, id: 'T1', fromMe: false },
      messageTimestamp: 1_000_000,
    });
    assert.match(text(sql), /"id" <> \$3 AND "messageTimestamp" BETWEEN \$4 AND \$5 AND \(/);
    assert.deepEqual(sql.values.slice(3, 5), [1_000_000 - 86_400, 1_000_000 + 86_400]);
  });
});

describe('PendingRevokes', () => {
  const revoke = (id: string) => revokeOf(revokeRow(`R-${id}`, id));

  it('finds a revoke by its target, in its chat only, until forgotten', () => {
    const pending = new PendingRevokes();
    pending.add(revoke('T1'));
    assert.ok(pending.find({ remoteJid: CHAT, id: 'T1', fromMe: false }));
    assert.equal(pending.find({ remoteJid: '5511888888888@s.whatsapp.net', id: 'T1', fromMe: false }), undefined);
    assert.equal(pending.find({ remoteJid: CHAT, id: 'T1', fromMe: true }), undefined);
    pending.forget({ remoteJid: CHAT, id: 'T1', fromMe: false });
    assert.equal(pending.size, 0);
  });

  it('expires entries and drops the oldest past the cap', () => {
    let now = 0;
    const pending = new PendingRevokes({ ttlMs: 100, maxEntries: 2, now: () => now });
    pending.add(revoke('T1'));
    pending.add(revoke('T2'));
    pending.add(revoke('T3'));
    assert.equal(pending.size, 2);
    assert.equal(pending.find({ remoteJid: CHAT, id: 'T1', fromMe: false }), undefined);
    now = 150;
    assert.equal(pending.size, 0);
  });
});
